use super::jsonrpc::{Incoming, RpcClient};
use super::*;
use crate::mcp::McpCatalog;
use anyhow::{anyhow, bail};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

/// Vendor-specific behaviour layered on the shared ACP client.
#[async_trait]
pub trait AcpVendor: Send + Sync + 'static {
    fn agent(&self) -> &'static str;
    fn command(&self) -> Result<(PathBuf, Vec<String>)>;
    fn process_cwd(&self) -> PathBuf {
        home_dir()
    }
    fn capabilities(&self) -> Value {
        json!({"fs": {"readTextFile": false, "writeTextFile": false}, "terminal": false})
    }
    fn default_config(&self, _init: &Value) -> SessionConfig {
        SessionConfig::default()
    }
    async fn rename(&self, rpc: &RpcClient, id: &str, cwd: &str, title: &str) -> Result<()>;
    async fn delete(&self, rpc: &RpcClient, id: &str, cwd: &str) -> Result<()>;
    /// Parses a vendor-specific request that needs user input.
    fn interaction(&self, _method: &str, _params: &Value) -> Option<Interaction> {
        None
    }
    fn permissions(&self) -> Vec<Choice> {
        Vec::new()
    }
    /// Rewrites a freshly parsed config into the shape shown in the UI.
    fn normalize(&self, _cfg: &mut SessionConfig) {}
    /// Fills per-model effort levels from a session response.
    fn describe_models(&self, _cfg: &mut SessionConfig, _res: &Value) {}
    /// `_meta` attached when a session is opened.
    fn open_meta(&self, _permission: &str) -> Option<Value> {
        None
    }
    /// Maps a UI mode onto the agent's mode id.
    fn raw_mode(&self, cfg: &SessionConfig, mode: &str) -> String {
        let _ = cfg;
        mode.to_owned()
    }
    async fn set_permission(&self, _rpc: &RpcClient, _id: &str, _cfg: &SessionConfig, _permission: &str) -> Result<()> {
        Ok(())
    }
    /// Whether pending tool approvals are accepted automatically.
    fn auto_approve(&self, _cfg: &SessionConfig) -> bool {
        false
    }
}

/// Remembers each session's permission mode across restarts.
pub struct PermissionStore {
    file: PathBuf,
    map: Mutex<HashMap<String, String>>,
}

impl PermissionStore {
    pub fn open(file: PathBuf) -> Arc<Self> {
        let map = std::fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        Arc::new(Self { file, map: Mutex::new(map) })
    }

    fn get(&self, id: &str) -> Option<String> {
        self.map.lock().unwrap().get(id).cloned()
    }

    fn set(&self, id: &str, value: Option<&str>) {
        let mut map = self.map.lock().unwrap();
        let changed = match value {
            Some(v) => map.insert(id.to_owned(), v.to_owned()).as_deref() != Some(v),
            None => map.remove(id).is_some(),
        };
        if changed {
            if let Ok(text) = serde_json::to_string(&*map) {
                let _ = std::fs::write(&self.file, text);
            }
        }
    }
}

/// Encodes the user's reply to an interaction; `None` cancels it.
pub type ReplyEncoder = Box<dyn FnOnce(Option<InteractionReply>) -> Value + Send>;

pub struct Interaction {
    pub session_id: String,
    pub tool_call_id: Option<String>,
    pub event: Box<dyn FnOnce(String) -> AgentEvent>,
    pub reply: ReplyEncoder,
}

struct Connection {
    rpc: Arc<RpcClient>,
    init: Value,
}

struct PendingPermission {
    rpc_id: Value,
    session_id: String,
    tool_call_id: Option<String>,
    reply: Option<ReplyEncoder>,
}

#[derive(Default)]
struct State {
    loaded: HashSet<String>,
    running: HashSet<String>,
    replaying: HashMap<String, Vec<AgentEvent>>,
    configs: HashMap<String, SessionConfig>,
    commands: HashMap<String, Vec<SlashCommand>>,
    effort_ids: HashMap<String, String>,
    permissions: HashMap<String, PendingPermission>,
}

impl State {
    fn remember_effort(&mut self, sid: &str, options: &Value) {
        let id = options.as_array().into_iter().flatten().find_map(|o| {
            (o["category"] == "thought_level" || o["id"] == "thought_level").then(|| o["id"].as_str()).flatten()
        });
        if let Some(id) = id {
            self.effort_ids.insert(sid.to_owned(), id.to_owned());
        }
    }
}

struct Inner {
    vendor: Box<dyn AcpVendor>,
    sink: EventSink,
    conn: tokio::sync::Mutex<Option<Arc<Connection>>>,
    current: Mutex<Weak<Connection>>,
    state: Mutex<State>,
    seq: AtomicU64,
    cwds: Mutex<HashMap<String, String>>,
    projects: Mutex<HashMap<String, String>>,
    perms: Mutex<HashMap<String, String>>,
    store: Option<Arc<PermissionStore>>,
    mcp: Arc<McpCatalog>,
}

pub struct AcpAdapter {
    inner: Arc<Inner>,
}

const MAX_DETAIL: usize = 8000;

impl AcpAdapter {
    pub fn new(vendor: impl AcpVendor, sink: EventSink) -> Self {
        Self {
            inner: Arc::new(Inner {
                vendor: Box::new(vendor),
                sink,
                conn: tokio::sync::Mutex::new(None),
                current: Mutex::new(Weak::new()),
                state: Mutex::default(),
                seq: AtomicU64::new(1),
                cwds: Mutex::default(),
                projects: Mutex::default(),
                perms: Mutex::default(),
                store: None,
                mcp: Arc::new(McpCatalog::inert()),
            }),
        }
    }

    pub fn with_permissions(mut self, store: Arc<PermissionStore>) -> Self {
        Arc::get_mut(&mut self.inner).expect("adapter not shared yet").store = Some(store);
        self
    }

    pub fn with_mcp(mut self, mcp: Arc<McpCatalog>) -> Self {
        Arc::get_mut(&mut self.inner).expect("adapter not shared yet").mcp = mcp;
        self
    }
}

impl Inner {
    fn permission_of(&self, id: Option<&str>) -> Option<String> {
        let list = self.vendor.permissions();
        let saved = id.and_then(|id| {
            self.perms.lock().unwrap().get(id).cloned().or_else(|| self.store.as_ref()?.get(id))
        });
        saved.filter(|p| list.iter().any(|c| &c.id == p)).or_else(|| list.first().map(|c| c.id.clone()))
    }

    /// 打开会话时带上当前项目可用的 MCP。范围按项目路径判断，不按 worktree 目录判断。
    fn open_params(&self, id: Option<&str>, cwd: &str, project: &str, http: bool) -> Result<Value> {
        let servers = self.mcp.acp_servers(self.vendor.agent(), project, http)?;
        let mut params = json!({"cwd": cwd, "mcpServers": servers});
        if let Some(id) = id {
            params["sessionId"] = json!(id);
        }
        if let Some(meta) = self.permission_of(id).and_then(|p| self.vendor.open_meta(&p)) {
            params["_meta"] = meta;
        }
        Ok(params)
    }

    /// 会话恢复时还要按原来的项目重新注入 MCP。
    fn remember_project(&self, id: &str, cwd: &str, project: &str) {
        self.cwds.lock().unwrap().insert(id.to_owned(), cwd.to_owned());
        self.projects.lock().unwrap().insert(id.to_owned(), project.to_owned());
    }

    fn config_from(&self, id: &str, res: &Value) -> SessionConfig {
        let mut cfg = parse_config(res);
        cfg.permissions = self.vendor.permissions();
        cfg.permission = self.permission_of(Some(id));
        self.vendor.describe_models(&mut cfg, res);
        self.vendor.normalize(&mut cfg);
        cfg
    }

    /// Re-applies a remembered permission mode after a session is opened.
    async fn restore_permission(&self, conn: &Connection, id: &str, cfg: &SessionConfig) {
        let Some(p) = cfg.permission.as_deref() else { return };
        let _ = self.vendor.set_permission(&conn.rpc, id, cfg, p).await;
    }

    fn finish(&self, cfg: &mut SessionConfig) -> SessionConfig {
        if cfg.permissions.is_empty() {
            cfg.permissions = self.vendor.permissions();
            cfg.permission = cfg.permissions.first().map(|c| c.id.clone());
        }
        self.vendor.normalize(cfg);
        cfg.clone()
    }

    fn emit(&self, session_id: &str, event: AgentEvent) {
        {
            let mut st = self.state.lock().unwrap();
            if let Some(buf) = st.replaying.get_mut(session_id) {
                push_coalesced(buf, event);
                return;
            }
        }
        (self.sink)(SessionEvent {
            agent: self.vendor.agent().to_owned(),
            session_id: session_id.to_owned(),
            event,
        });
    }

    async fn connection(self: &Arc<Self>) -> Result<Arc<Connection>> {
        let mut guard = self.conn.lock().await;
        if let Some(c) = guard.as_ref() {
            if c.rpc.is_alive() {
                return Ok(c.clone());
            }
        }
        *guard = None;
        *self.state.lock().unwrap() = State::default();

        let (program, args) = self.vendor.command()?;
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        let cwd = self.vendor.process_cwd();
        let weak = Arc::downgrade(self);
        let rpc = RpcClient::spawn(&program, &args, &cwd, move |msg| {
            if let Some(inner) = weak.upgrade() {
                inner.handle(msg);
            }
        })?;

        let init = tokio::time::timeout(
            Duration::from_secs(60),
            rpc.request(
                "initialize",
                json!({
                    "protocolVersion": 1,
                    "clientCapabilities": self.vendor.capabilities(),
                    "clientInfo": {"name": "DedsiAiCodingDesktop", "version": env!("CARGO_PKG_VERSION")}
                }),
            ),
        )
        .await
        .map_err(|_| anyhow!("连接 Agent 超时"))??;

        let conn = Arc::new(Connection { rpc, init });
        *self.current.lock().unwrap() = Arc::downgrade(&conn);
        *guard = Some(conn.clone());
        Ok(conn)
    }

    fn handle(&self, msg: Incoming) {
        match msg {
            Incoming::Notification { method, params } => {
                let method = method.trim_start_matches('_');
                match method {
                    "session/update" => {
                        let Some(sid) = params["sessionId"].as_str() else { return };
                        self.on_update(sid, &params["update"]);
                    }
                    "x.ai/session_notification" => {
                        let update = &params["update"];
                        if update["sessionUpdate"] == "interaction_resolved" {
                            if let Some(tool) = update["tool_call_id"].as_str() {
                                self.resolve_by_tool(tool);
                            }
                        }
                        if update["sessionUpdate"] == "session_summary_generated" {
                            if let (Some(sid), Some(title)) =
                                (params["sessionId"].as_str(), update["session_summary"].as_str())
                            {
                                if !title.is_empty() {
                                    self.emit(sid, AgentEvent::Title { title: title.to_owned() });
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            Incoming::Request { id, method, params } => {
                if method == "session/request_permission" {
                    self.on_permission(id, &params);
                    return;
                }
                let interaction = if method == "elicitation/create" {
                    elicitation(&params)
                } else {
                    self.vendor.interaction(method.trim_start_matches('_'), &params)
                };
                if let Some(it) = interaction {
                    let request_id = format!("perm-{}", self.seq.fetch_add(1, Ordering::SeqCst));
                    self.state.lock().unwrap().permissions.insert(
                        request_id.clone(),
                        PendingPermission {
                            rpc_id: id,
                            session_id: it.session_id.clone(),
                            tool_call_id: it.tool_call_id,
                            reply: Some(it.reply),
                        },
                    );
                    self.emit(&it.session_id, (it.event)(request_id));
                } else if let Some(conn) = self.current.lock().unwrap().upgrade() {
                    let _ = conn.rpc.respond_error(id, -32601, "Method not found");
                }
            }
            Incoming::Closed => {
                let running: Vec<String> = {
                    let mut st = self.state.lock().unwrap();
                    let running = st.running.drain().collect();
                    *st = State::default();
                    running
                };
                for sid in running {
                    self.emit(
                        &sid,
                        AgentEvent::TurnEnd { stop_reason: "error".into(), error: Some("Agent 进程已退出".into()) },
                    );
                }
            }
        }
    }

    fn resolve_by_tool(&self, tool: &str) {
        let found = {
            let mut st = self.state.lock().unwrap();
            let key = st
                .permissions
                .iter()
                .find(|(_, p)| p.tool_call_id.as_deref() == Some(tool))
                .map(|(k, _)| k.clone());
            key.and_then(|k| st.permissions.remove(&k).map(|p| (k, p.session_id)))
        };
        if let Some((request_id, sid)) = found {
            self.emit(&sid, AgentEvent::PermissionResolved { request_id });
        }
    }

    fn on_permission(&self, rpc_id: Value, params: &Value) {
        let Some(sid) = params["sessionId"].as_str() else { return };
        let call = &params["toolCall"];
        let request_id = format!("perm-{}", self.seq.fetch_add(1, Ordering::SeqCst));
        let options = call_options(&params["options"]);
        let auto = self.state.lock().unwrap().configs.get(sid).is_some_and(|c| self.vendor.auto_approve(c));
        if auto {
            if let (Some(o), Some(conn)) =
                (options.iter().find(|o| o.kind == "allow_once"), self.current.lock().unwrap().upgrade())
            {
                let _ = conn.rpc.respond(rpc_id, json!({"outcome": {"outcome": "selected", "optionId": o.id}}));
                return;
            }
        }
        self.state.lock().unwrap().permissions.insert(
            request_id.clone(),
            PendingPermission {
                rpc_id,
                session_id: sid.to_owned(),
                tool_call_id: call["toolCallId"].as_str().map(str::to_owned),
                reply: None,
            },
        );
        self.emit(
            sid,
            AgentEvent::Permission {
                request_id,
                title: clean_title(call["title"].as_str().unwrap_or("请求执行操作")),
                detail: describe_input(&call["rawInput"]).unwrap_or_default(),
                options,
            },
        );
    }

    fn on_update(&self, sid: &str, u: &Value) {
        let kind = u["sessionUpdate"].as_str().unwrap_or_default();
        let event = match kind {
            "agent_message_chunk" => text_of(&u["content"]).map(|text| AgentEvent::Text { text }),
            "agent_thought_chunk" => text_of(&u["content"]).map(|text| AgentEvent::Thought { text }),
            "user_message_chunk" => {
                let c = &u["content"];
                let message_id = u["messageId"]
                    .as_str()
                    .or_else(|| u["_meta"]["messageId"].as_str())
                    .map(str::to_owned);
                if c["type"] == "image" {
                    let image = format!(
                        "data:{};base64,{}",
                        c["mimeType"].as_str().unwrap_or("image/png"),
                        c["data"].as_str().unwrap_or_default()
                    );
                    Some(AgentEvent::UserMessage { text: String::new(), image: Some(image), message_id, turn_id: None })
                } else {
                    text_of(c).map(|text| AgentEvent::UserMessage { text, image: None, message_id, turn_id: None })
                }
            }
            "tool_call" | "tool_call_update" => u["toolCallId"].as_str().map(|id| AgentEvent::Tool {
                id: id.to_owned(),
                tool: tool_kind(u),
                title: u["title"].as_str().map(clean_title),
                status: u["status"].as_str().map(|s| {
                    match s {
                        "completed" => "done",
                        "failed" => "failed",
                        _ => "running",
                    }
                    .to_owned()
                }),
                input: describe_input(&u["rawInput"]),
                output: describe_output(u),
            }),
            "plan" => Some(AgentEvent::Plan {
                entries: u["entries"]
                    .as_array()
                    .map(|a| {
                        a.iter()
                            .map(|e| PlanEntry {
                                content: e["content"].as_str().unwrap_or_default().to_owned(),
                                status: e["status"].as_str().unwrap_or("pending").to_owned(),
                            })
                            .collect()
                    })
                    .unwrap_or_default(),
            }),
            "session_info_update" => u["title"]
                .as_str()
                .filter(|t| !t.is_empty())
                .map(|t| AgentEvent::Title { title: t.to_owned() }),
            "current_mode_update" => u["currentModeId"].as_str().map(|m| {
                let mut st = self.state.lock().unwrap();
                let cfg = st.configs.entry(sid.to_owned()).or_default();
                cfg.mode = Some(m.to_owned());
                AgentEvent::Config { config: self.finish(cfg) }
            }),
            "config_option_update" => {
                let mut st = self.state.lock().unwrap();
                st.remember_effort(sid, &u["configOptions"]);
                let cfg = st.configs.entry(sid.to_owned()).or_default();
                apply_config_options(cfg, &u["configOptions"]);
                Some(AgentEvent::Config { config: self.finish(cfg) })
            }
            "available_commands_update" => {
                let commands = parse_commands(&u["availableCommands"]);
                self.state.lock().unwrap().commands.insert(sid.to_owned(), commands.clone());
                Some(AgentEvent::Commands { commands })
            }
            _ => None,
        };
        if let Some(event) = event {
            self.emit(sid, event);
        }
    }

    /// Re-attaches a session after the agent process was restarted.
    async fn ensure_loaded(&self, conn: &Connection, id: &str) -> Result<()> {
        if self.state.lock().unwrap().loaded.contains(id) {
            return Ok(());
        }
        let cwd = self.cwds.lock().unwrap().get(id).cloned().ok_or_else(|| anyhow!("会话未加载"))?;
        let project = self.projects.lock().unwrap().get(id).cloned().unwrap_or_else(|| cwd.clone());
        let http = http_mcp(&conn.init);
        let res = conn.rpc.request("session/resume", self.open_params(Some(id), &cwd, &project, http)?).await?;
        let cfg = self.config_from(id, &res);
        {
            let mut st = self.state.lock().unwrap();
            st.loaded.insert(id.to_owned());
            st.remember_effort(id, &res["configOptions"]);
            st.configs.insert(id.to_owned(), cfg.clone());
        }
        self.restore_permission(conn, id, &cfg).await;
        Ok(())
    }

    fn cancel_permissions(&self, rpc: &RpcClient, sid: &str) {
        let pending: Vec<(String, PendingPermission)> = {
            let mut st = self.state.lock().unwrap();
            let keys: Vec<String> = st
                .permissions
                .iter()
                .filter(|(_, p)| p.session_id == sid)
                .map(|(k, _)| k.clone())
                .collect();
            keys.into_iter()
                .filter_map(|k| st.permissions.remove(&k).map(|p| (k, p)))
                .collect()
        };
        for (request_id, p) in pending {
            let result = match p.reply {
                None => json!({"outcome": {"outcome": "cancelled"}}),
                Some(encode) => encode(None),
            };
            let _ = rpc.respond(p.rpc_id, result);
            self.emit(&sid, AgentEvent::PermissionResolved { request_id });
        }
    }
}

/// 只有 Agent 声明支持 HTTP MCP 时，才把 HTTP 连接器交给它。
fn http_mcp(init: &Value) -> bool {
    init["agentCapabilities"]["mcpCapabilities"]["http"] == true
        || init["agentCapabilities"]["mcp_capabilities"]["http"] == true
}

pub fn home_dir() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

struct ElicitField {
    key: String,
    question: String,
    multi: bool,
    /// (value, label)
    options: Vec<(String, String)>,
    other: Option<String>,
}

fn enum_options(v: &Value) -> Vec<(String, String)> {
    let titled = v["oneOf"].as_array().or(v["anyOf"].as_array());
    if let Some(list) = titled {
        return list
            .iter()
            .filter_map(|o| {
                let value = o["const"].as_str()?.to_owned();
                let label = o["title"].as_str().unwrap_or(&value).to_owned();
                Some((value, label))
            })
            .collect();
    }
    let names = v["enumNames"].as_array();
    v["enum"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .filter_map(|(i, e)| {
            let value = e.as_str()?.to_owned();
            let label = names.and_then(|n| n.get(i)?.as_str()).unwrap_or(&value).to_owned();
            Some((value, label))
        })
        .collect()
}

/// Maps an ACP form elicitation onto the question card.
fn elicitation(params: &Value) -> Option<Interaction> {
    if params["mode"] != "form" {
        return None;
    }
    let session_id = params["sessionId"].as_str()?.to_owned();
    let props = params["requestedSchema"]["properties"].as_object()?;
    let mut fields: Vec<ElicitField> = props
        .iter()
        .filter(|(k, _)| !k.strip_suffix("_other").is_some_and(|base| props.contains_key(base)))
        .filter_map(|(k, v)| {
            let multi = v["type"] == "array";
            if !multi && v["type"] != "string" {
                return None;
            }
            let other = format!("{k}_other");
            Some(ElicitField {
                key: k.clone(),
                question: v["title"].as_str().unwrap_or(k).to_owned(),
                multi,
                options: enum_options(if multi { &v["items"] } else { v }),
                other: props.contains_key(&other).then_some(other),
            })
        })
        .collect();
    if fields.is_empty() {
        return None;
    }
    fields.sort_by(|a, b| (a.key.len(), &a.key).cmp(&(b.key.len(), &b.key)));
    let questions = fields
        .iter()
        .map(|f| Question {
            question: f.question.clone(),
            multi_select: f.multi,
            options: f
                .options
                .iter()
                .map(|(_, label)| QuestionOption { label: label.clone(), description: String::new() })
                .collect(),
        })
        .collect();
    let reply: ReplyEncoder = Box::new(move |reply| {
        let Some(InteractionReply::Answers { answers }) = reply else {
            return json!({"action": "cancel"});
        };
        let mut content = serde_json::Map::new();
        for f in fields {
            let Some(picked) = answers.get(&f.question) else { continue };
            let mut values = Vec::new();
            let mut custom = Vec::new();
            for label in picked {
                match f.options.iter().find(|(_, l)| l == label) {
                    Some((v, _)) => values.push(v.clone()),
                    None => custom.push(label.clone()),
                }
            }
            if !values.is_empty() {
                content.insert(f.key.clone(), if f.multi { json!(values) } else { json!(values[0]) });
            }
            if !custom.is_empty() {
                let text = custom.join(", ");
                match f.other {
                    Some(k) => {
                        content.insert(k, json!(text));
                    }
                    None if f.options.is_empty() => {
                        content.insert(f.key, if f.multi { json!(custom) } else { json!(text) });
                    }
                    None => {}
                }
            }
        }
        json!({"action": "accept", "content": content})
    });
    Some(Interaction {
        session_id,
        tool_call_id: params["toolCallId"].as_str().map(str::to_owned),
        event: Box::new(move |request_id| AgentEvent::Question { request_id, questions }),
        reply,
    })
}

fn push_coalesced(buf: &mut Vec<AgentEvent>, event: AgentEvent) {
    match (buf.last_mut(), event) {
        (Some(AgentEvent::Text { text: a }), AgentEvent::Text { text: b }) => a.push_str(&b),
        (Some(AgentEvent::Thought { text: a }), AgentEvent::Thought { text: b }) => a.push_str(&b),
        (_, event) => buf.push(event),
    }
}

fn text_of(c: &Value) -> Option<String> {
    c["text"].as_str().filter(|t| !t.is_empty()).map(str::to_owned)
}

fn clean_title(t: &str) -> String {
    let t = t.replace('`', "");
    // Antigravity sometimes prefixes Windows drive paths with a slash.
    let b = t.as_bytes();
    for i in 0..b.len().saturating_sub(3) {
        if b[i] == b'/' && (i == 0 || b[i - 1] == b' ') && b[i + 1].is_ascii_alphabetic() && b[i + 2] == b':' && b[i + 3] == b'/' {
            return format!("{}{}", &t[..i], &t[i + 1..]);
        }
    }
    t
}

fn truncate(mut s: String) -> String {
    if s.len() > MAX_DETAIL {
        let mut end = MAX_DETAIL;
        while !s.is_char_boundary(end) {
            end -= 1;
        }
        s.truncate(end);
        s.push_str("\n…");
    }
    s
}

fn call_options(v: &Value) -> Vec<PermissionOption> {
    v.as_array()
        .map(|a| {
            a.iter()
                .filter_map(|o| {
                    Some(PermissionOption {
                        id: o["optionId"].as_str()?.to_owned(),
                        name: o["name"].as_str().unwrap_or_default().to_owned(),
                        kind: o["kind"].as_str().unwrap_or_default().to_owned(),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn tool_kind(u: &Value) -> Option<String> {
    let meta = u["_meta"]["x.ai/tool"]["kind"].as_str();
    let kind = u["kind"].as_str().filter(|k| *k != "other").or(meta).or(u["kind"].as_str())?;
    Some(
        match kind {
            "read" => "read",
            "edit" | "write" | "delete" | "move" => "edit",
            "execute" => "run",
            "search" | "list" | "list_dir" | "fetch" => "search",
            _ => "other",
        }
        .to_owned(),
    )
}

fn describe_input(v: &Value) -> Option<String> {
    if v.is_null() {
        return None;
    }
    if let Some(s) = v.as_str() {
        return Some(truncate(s.to_owned()));
    }
    let obj = v.as_object()?;
    for key in ["command", "cmd", "CommandLine"] {
        if let Some(c) = obj.get(key).and_then(Value::as_str) {
            return Some(truncate(c.to_owned()));
        }
    }
    let path = ["file_path", "target_file", "path", "target_directory", "Path", "AbsolutePath", "TargetFile", "DirectoryPath"]
        .iter()
        .find_map(|k| obj.get(*k).and_then(Value::as_str));
    if let Some(path) = path {
        if let Some(content) = ["content", "Content", "CodeContent"].iter().find_map(|k| obj.get(*k)?.as_str()) {
            return Some(truncate(format!("{path}\n\n{content}")));
        }
        let meaningful = obj.keys().filter(|k| *k != "variant" && *k != "toolSummary").count();
        if meaningful <= 1 {
            return Some(path.to_owned());
        }
    }
    if obj.is_empty() {
        return None;
    }
    let mut cleaned = obj.clone();
    cleaned.remove("variant");
    serde_json::to_string_pretty(&cleaned).ok().map(truncate)
}

fn describe_output(u: &Value) -> Option<String> {
    let mut parts = Vec::new();
    if let Some(items) = u["content"].as_array() {
        for item in items {
            match item["type"].as_str() {
                Some("content") => {
                    if let Some(t) = item["content"]["text"].as_str() {
                        parts.push(t.to_owned());
                    }
                }
                Some("diff") => {
                    let path = item["path"].as_str().unwrap_or_default();
                    let old = item["oldText"].as_str().unwrap_or_default();
                    let new = item["newText"].as_str().unwrap_or_default();
                    parts.push(format!("{path}\n{}", simple_diff(old, new)));
                }
                _ => {}
            }
        }
    }
    if parts.is_empty() {
        let raw = &u["rawOutput"];
        if let Some(s) = raw.as_str() {
            parts.push(s.to_owned());
        } else if let Some(s) = find_output(raw) {
            parts.push(s);
        }
    }
    let joined = parts.join("\n\n");
    (!joined.trim().is_empty()).then(|| truncate(joined))
}

fn find_output(v: &Value) -> Option<String> {
    let obj = v.as_object()?;
    for key in ["output", "stdout", "content", "text", "result"] {
        if let Some(s) = obj.get(key).and_then(Value::as_str) {
            return Some(s.to_owned());
        }
    }
    obj.values().find_map(find_output)
}

fn simple_diff(old: &str, new: &str) -> String {
    let a: Vec<&str> = old.lines().collect();
    let b: Vec<&str> = new.lines().collect();
    let prefix = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let suffix = a[prefix..]
        .iter()
        .rev()
        .zip(b[prefix..].iter().rev())
        .take_while(|(x, y)| x == y)
        .count();
    let mut out = String::new();
    for l in &a[prefix..a.len() - suffix] {
        out.push_str(&format!("- {l}\n"));
    }
    for l in &b[prefix..b.len() - suffix] {
        out.push_str(&format!("+ {l}\n"));
    }
    out
}

fn choices(v: &Value, id: &str) -> Vec<Choice> {
    let mut out = Vec::new();
    for o in v.as_array().into_iter().flatten() {
        if o["options"].is_array() {
            out.extend(choices(&o["options"], id));
        } else if let Some(i) = o[id].as_str() {
            out.push(Choice::new(i, o["name"].as_str().unwrap_or(i)));
        }
    }
    out
}

pub fn apply_models(cfg: &mut SessionConfig, models: &Value) {
    if models.is_object() {
        cfg.model = models["currentModelId"].as_str().map(str::to_owned);
        cfg.models = choices(&models["availableModels"], "modelId");
    }
}

fn apply_config_options(cfg: &mut SessionConfig, options: &Value) {
    if let Some(list) = options.as_array() {
        if !list.iter().any(|o| o["category"] == "thought_level" || o["id"] == "thought_level") {
            cfg.effort = None;
            cfg.efforts.clear();
        }
    }
    for o in options.as_array().into_iter().flatten() {
        let category = o["category"].as_str().or(o["id"].as_str()).unwrap_or_default();
        let current = o["currentValue"].as_str().map(str::to_owned);
        match category {
            "model" => {
                cfg.model = current;
                cfg.models = choices(&o["options"], "value");
            }
            "mode" => {
                cfg.mode = current;
                cfg.modes = choices(&o["options"], "value");
            }
            "thought_level" => {
                cfg.effort = current;
                cfg.efforts = choices(&o["options"], "value");
            }
            _ => {}
        }
    }
}

fn parse_config(res: &Value) -> SessionConfig {
    let mut cfg = SessionConfig::default();
    apply_models(&mut cfg, &res["models"]);
    if res["modes"].is_object() {
        cfg.mode = res["modes"]["currentModeId"].as_str().map(str::to_owned);
        cfg.modes = choices(&res["modes"]["availableModes"], "id");
    }
    apply_config_options(&mut cfg, &res["configOptions"]);
    cfg
}

fn parse_time(v: &Value) -> i64 {
    v.as_str()
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.timestamp_millis())
        .unwrap_or(0)
}

fn same_path(a: &str, b: &str) -> bool {
    let norm = |p: &str| p.replace('/', "\\").trim_end_matches('\\').to_lowercase();
    norm(a) == norm(b)
}

#[async_trait]
impl AgentAdapter for AcpAdapter {
    async fn defaults(&self) -> Result<SessionConfig> {
        let conn = self.inner.connection().await?;
        let mut cfg = self.inner.vendor.default_config(&conn.init);
        Ok(self.inner.finish(&mut cfg))
    }

    async fn list_sessions(&self, cwd: &str) -> Result<Vec<SessionSummary>> {
        let conn = self.inner.connection().await?;
        let mut out = Vec::new();
        let mut cursor: Option<String> = None;
        for _ in 0..10 {
            let mut params = json!({"cwd": cwd});
            if let Some(c) = &cursor {
                params["cursor"] = json!(c);
            }
            let res = conn.rpc.request("session/list", params).await?;
            for s in res["sessions"].as_array().into_iter().flatten() {
                let Some(id) = s["sessionId"].as_str() else { continue };
                if let Some(scwd) = s["cwd"].as_str() {
                    if !same_path(scwd, cwd) {
                        continue;
                    }
                }
                out.push(SessionSummary {
                    id: id.to_owned(),
                    title: s["title"].as_str().filter(|t| !t.is_empty()).unwrap_or("未命名会话").to_owned(),
                    updated_at: parse_time(&s["updatedAt"]),
                });
            }
            cursor = res["nextCursor"].as_str().map(str::to_owned);
            if cursor.is_none() {
                break;
            }
        }
        Ok(out)
    }

    async fn create_session(&self, cwd: &str, project: &str) -> Result<OpenedSession> {
        let conn = self.inner.connection().await?;
        let http = http_mcp(&conn.init);
        let res = conn.rpc.request("session/new", self.inner.open_params(None, cwd, project, http)?).await?;
        let id = res["sessionId"].as_str().ok_or_else(|| anyhow!("Agent 未返回会话 ID"))?.to_owned();
        let config = self.inner.config_from(&id, &res);
        self.inner.remember_project(&id, cwd, project);
        {
            let mut st = self.inner.state.lock().unwrap();
            st.loaded.insert(id.clone());
            st.remember_effort(&id, &res["configOptions"]);
            st.configs.insert(id.clone(), config.clone());
        }
        self.inner.restore_permission(&conn, &id, &config).await;
        let commands = parse_commands(&res["availableCommands"]);
        self.inner.state.lock().unwrap().commands.insert(id.clone(), commands.clone());
        Ok(OpenedSession { id, config, history: vec![], commands })
    }

    async fn load_session(&self, id: &str, cwd: &str, project: &str) -> Result<OpenedSession> {
        let conn = self.inner.connection().await?;
        {
            let mut st = self.inner.state.lock().unwrap();
            if st.running.contains(id) {
                bail!("会话正在运行");
            }
            st.replaying.insert(id.to_owned(), vec![]);
        }
        let http = http_mcp(&conn.init);
        let res = conn.rpc.request("session/load", self.inner.open_params(Some(id), cwd, project, http)?).await;
        let (config, history, commands) = {
            let mut st = self.inner.state.lock().unwrap();
            let mut history = st.replaying.remove(id).unwrap_or_default();
            let res = res?;
            let config = self.inner.config_from(id, &res);
            self.inner.remember_project(id, cwd, project);
            st.loaded.insert(id.to_owned());
            st.remember_effort(id, &res["configOptions"]);
            st.configs.insert(id.to_owned(), config.clone());
            let mut commands = parse_commands(&res["availableCommands"]);
            history.retain(|event| {
                if let AgentEvent::Commands { commands: next } = event {
                    commands = next.clone();
                    false
                } else {
                    true
                }
            });
            if commands.is_empty() {
                commands = st.commands.get(id).cloned().unwrap_or_default();
            }
            st.commands.insert(id.to_owned(), commands.clone());
            (config, history, commands)
        };
        self.inner.restore_permission(&conn, id, &config).await;
        Ok(OpenedSession { id: id.to_owned(), config, history, commands })
    }

    async fn prompt(&self, id: &str, text: String, images: Vec<ImageInput>) -> Result<Option<String>> {
        let conn = self.inner.connection().await?;
        self.inner.ensure_loaded(&conn, id).await?;
        {
            let mut st = self.inner.state.lock().unwrap();
            if !st.running.insert(id.to_owned()) {
                bail!("会话正在运行");
            }
        }
        let mut prompt = Vec::new();
        if !text.is_empty() {
            prompt.push(json!({"type": "text", "text": text}));
        }
        for img in images {
            prompt.push(json!({"type": "image", "mimeType": img.mime_type, "data": img.data}));
        }
        let inner = self.inner.clone();
        let sid = id.to_owned();
        tokio::spawn(async move {
            let res = conn.rpc.request("session/prompt", json!({"sessionId": sid, "prompt": prompt})).await;
            let was_running = inner.state.lock().unwrap().running.remove(&sid);
            if !was_running {
                return;
            }
            inner.cancel_permissions(&conn.rpc, &sid);
            let event = match res {
                Ok(v) => AgentEvent::TurnEnd {
                    stop_reason: v["stopReason"].as_str().unwrap_or("end_turn").to_owned(),
                    error: None,
                },
                Err(e) => AgentEvent::TurnEnd { stop_reason: "error".into(), error: Some(e.to_string()) },
            };
            inner.emit(&sid, event);
        });
        Ok(None)
    }

    async fn cancel(&self, id: &str) -> Result<()> {
        let conn = self.inner.connection().await?;
        self.inner.cancel_permissions(&conn.rpc, id);
        conn.rpc.notify("session/cancel", json!({"sessionId": id}))
    }

    async fn respond_permission(&self, request_id: &str, option_id: &str) -> Result<()> {
        let conn = self.inner.connection().await?;
        let pending = self.inner.state.lock().unwrap().permissions.remove(request_id);
        let Some(p) = pending else { bail!("该请求已处理") };
        conn.rpc
            .respond(p.rpc_id, json!({"outcome": {"outcome": "selected", "optionId": option_id}}))
    }

    async fn respond_interaction(&self, request_id: &str, reply: InteractionReply) -> Result<()> {
        let conn = self.inner.connection().await?;
        let pending = self.inner.state.lock().unwrap().permissions.remove(request_id);
        let Some(p) = pending else { bail!("该请求已处理") };
        let encode = p.reply.ok_or_else(|| anyhow!("请求类型不匹配"))?;
        conn.rpc.respond(p.rpc_id, encode(Some(reply)))
    }

    async fn set_effort(&self, id: &str, effort: &str) -> Result<SessionConfig> {
        let conn = self.inner.connection().await?;
        self.inner.ensure_loaded(&conn, id).await?;
        let config_id = self.inner.state.lock().unwrap().effort_ids.get(id).cloned().unwrap_or("thought_level".into());
        let res = conn
            .rpc
            .request("session/set_config_option", json!({"sessionId": id, "configId": config_id, "value": effort}))
            .await?;
        let mut st = self.inner.state.lock().unwrap();
        let cfg = st.configs.entry(id.to_owned()).or_default();
        apply_config_options(cfg, &res["configOptions"]);
        Ok(self.inner.finish(cfg))
    }

    async fn set_permission(&self, id: &str, permission: &str) -> Result<SessionConfig> {
        if !self.inner.vendor.permissions().iter().any(|c| c.id == permission) {
            bail!("不支持的权限模式");
        }
        let conn = self.inner.connection().await?;
        self.inner.ensure_loaded(&conn, id).await?;
        let current = self.inner.state.lock().unwrap().configs.get(id).cloned().unwrap_or_default();
        self.inner.vendor.set_permission(&conn.rpc, id, &current, permission).await?;
        self.inner.perms.lock().unwrap().insert(id.to_owned(), permission.to_owned());
        if let Some(store) = &self.inner.store {
            store.set(id, Some(permission));
        }
        let mut st = self.inner.state.lock().unwrap();
        let cfg = st.configs.entry(id.to_owned()).or_default();
        cfg.permission = Some(permission.to_owned());
        Ok(cfg.clone())
    }

    async fn set_model(&self, id: &str, model: &str) -> Result<SessionConfig> {
        let conn = self.inner.connection().await?;
        self.inner.ensure_loaded(&conn, id).await?;
        let res = conn
            .rpc
            .request("session/set_config_option", json!({"sessionId": id, "configId": "model", "value": model}))
            .await;
        let mut st = self.inner.state.lock().unwrap();
        if let Ok(v) = &res {
            st.remember_effort(id, &v["configOptions"]);
        }
        let cfg = st.configs.entry(id.to_owned()).or_default();
        match res {
            Ok(v) => {
                apply_config_options(cfg, &v["configOptions"]);
                cfg.model.get_or_insert_with(|| model.to_owned());
                Ok(self.inner.finish(cfg))
            }
            Err(e) => Err(e),
        }
    }

    async fn set_mode(&self, id: &str, mode: &str) -> Result<SessionConfig> {
        let conn = self.inner.connection().await?;
        self.inner.ensure_loaded(&conn, id).await?;
        let current = self.inner.state.lock().unwrap().configs.get(id).cloned().unwrap_or_default();
        let raw = self.inner.vendor.raw_mode(&current, mode);
        conn.rpc.request("session/set_mode", json!({"sessionId": id, "modeId": raw})).await?;
        let mut st = self.inner.state.lock().unwrap();
        let cfg = st.configs.entry(id.to_owned()).or_default();
        cfg.mode = Some(raw);
        Ok(self.inner.finish(cfg))
    }

    async fn rename_session(&self, id: &str, cwd: &str, title: &str) -> Result<()> {
        let conn = self.inner.connection().await?;
        self.inner.vendor.rename(&conn.rpc, id, cwd, title).await
    }

    async fn delete_session(&self, id: &str, cwd: &str) -> Result<()> {
        let conn = self.inner.connection().await?;
        let (running, loaded) = {
            let st = self.inner.state.lock().unwrap();
            (st.running.contains(id), st.loaded.contains(id))
        };
        if running {
            self.cancel(id).await?;
            for _ in 0..50 {
                if !self.inner.state.lock().unwrap().running.contains(id) {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        }
        if loaded {
            let _ = tokio::time::timeout(
                Duration::from_secs(10),
                conn.rpc.request("session/close", json!({"sessionId": id})),
            )
            .await;
            let mut st = self.inner.state.lock().unwrap();
            st.loaded.remove(id);
            st.running.remove(id);
            st.configs.remove(id);
        }
        self.inner.vendor.delete(&conn.rpc, id, cwd).await?;
        self.inner.cwds.lock().unwrap().remove(id);
        self.inner.perms.lock().unwrap().remove(id);
        if let Some(store) = &self.inner.store {
            store.set(id, None);
        }
        Ok(())
    }

    fn shutdown(&self) {
        if let Some(conn) = self.inner.current.lock().unwrap().upgrade() {
            conn.rpc.kill();
        }
    }
}
