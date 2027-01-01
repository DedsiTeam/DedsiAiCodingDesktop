use super::acp::home_dir;
use super::jsonrpc::{Incoming, RpcClient};
use super::*;
use crate::mcp::McpCatalog;
use anyhow::{anyhow, bail, Result};
use async_trait::async_trait;
use base64::Engine;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

pub fn find_executable() -> Option<PathBuf> {
    let name = if cfg!(windows) { "codex.exe" } else { "codex" };
    let on_path = std::env::var_os("PATH").and_then(|paths| {
        std::env::split_paths(&paths).map(|dir| dir.join(name)).find(|path| path.is_file())
    });
    on_path.or_else(|| {
        let root = PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("OpenAI").join("Codex").join("bin");
        std::fs::read_dir(root)
            .ok()?
            .flatten()
            .map(|entry| entry.path().join(name))
            .filter(|path| path.is_file())
            .max_by_key(|path| path.metadata().and_then(|meta| meta.modified()).ok())
    })
}

fn effort_name(id: &str) -> &str {
    match id {
        "none" => "None",
        "low" => "Low",
        "medium" => "Medium",
        "high" => "High",
        "xhigh" => "Extra",
        "max" => "Max",
        "ultra" => "Ultra",
        other => other,
    }
}

fn permission_choices() -> Vec<Choice> {
    vec![
        Choice::described(":read-only", "只读", "只查看文件，修改和命令需要确认"),
        Choice::described(":workspace", "工作区", "可以改当前项目，超出范围时询问"),
        Choice::described(":danger-full-access", "完全访问", "不限制文件和命令"),
    ]
}

fn mode_choices() -> Vec<Choice> {
    vec![Choice::new("default", "Agent"), Choice::new("plan", "Plan")]
}

fn approval_options() -> Vec<PermissionOption> {
    vec![
        PermissionOption { id: "accept".into(), name: "允许".into(), kind: "allow_once".into() },
        PermissionOption { id: "acceptForSession".into(), name: "本会话允许".into(), kind: "allow_always".into() },
        PermissionOption { id: "decline".into(), name: "拒绝".into(), kind: "reject_once".into() },
    ]
}

fn text_of(value: &Value) -> Option<String> {
    value.as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned)
}

fn approval_policy(permission: &str) -> &'static str {
    if permission == ":danger-full-access" { "never" } else { "on-request" }
}

fn collaboration(config: &SessionConfig) -> Value {
    json!({
        "mode": config.mode.as_deref().unwrap_or("default"),
        "settings": {
            "model": config.model.clone().unwrap_or_default(),
            "reasoning_effort": config.effort,
            "developer_instructions": null
        }
    })
}

enum Pending {
    Decision { rpc_id: Value, legacy: bool },
    Permissions { rpc_id: Value, requested: Value },
    Question { rpc_id: Value, ids: Vec<(String, String)> },
    /// Codex 调用 MCP 工具前会发来确认，不能直接拒绝。
    Elicit { rpc_id: Value },
}

struct Live {
    config: SessionConfig,
    turn_id: Option<String>,
}

#[derive(Default)]
struct State {
    sessions: HashMap<String, Live>,
    pending: HashMap<String, Pending>,
    next_req: u64,
    streamed: HashSet<String>,
    outputs: HashMap<String, String>,
}

struct Inner {
    sink: EventSink,
    conn: tokio::sync::Mutex<Option<Arc<RpcClient>>>,
    live: Mutex<Option<Arc<RpcClient>>>,
    state: Mutex<State>,
    defaults: tokio::sync::Mutex<Option<SessionConfig>>,
    mcp: Arc<McpCatalog>,
    projects: Mutex<HashMap<String, String>>,
}

pub struct CodexAdapter {
    inner: Arc<Inner>,
}

impl CodexAdapter {
    pub fn new(sink: EventSink, mcp: Arc<McpCatalog>) -> Self {
        Self {
            inner: Arc::new(Inner {
                sink,
                conn: tokio::sync::Mutex::new(None),
                live: Mutex::new(None),
                state: Mutex::new(State::default()),
                defaults: tokio::sync::Mutex::new(None),
                mcp,
                projects: Mutex::default(),
            }),
        }
    }
}

impl Inner {
    fn emit(&self, session_id: &str, event: AgentEvent) {
        (self.sink)(SessionEvent {
            agent: "codex".into(),
            session_id: session_id.to_owned(),
            event,
        });
    }

    fn request_key(&self) -> String {
        let mut state = self.state.lock().unwrap();
        state.next_req += 1;
        format!("codex-{}", state.next_req)
    }

    async fn rpc(self: &Arc<Self>) -> Result<Arc<RpcClient>> {
        let mut guard = self.conn.lock().await;
        if let Some(rpc) = guard.as_ref() {
            if rpc.is_alive() {
                return Ok(rpc.clone());
            }
        }
        *guard = None;
        self.state.lock().unwrap().sessions.clear();

        let exe = find_executable().ok_or_else(|| anyhow!("未找到 Codex CLI"))?;
        let weak: Weak<Inner> = Arc::downgrade(self);
        let rpc = RpcClient::spawn(&exe, &["app-server"], &home_dir(), move |message| {
            if let Some(inner) = weak.upgrade() {
                inner.handle(message);
            }
        })?;
        let init = tokio::time::timeout(
            Duration::from_secs(30),
            rpc.request(
                "initialize",
                json!({
                    "clientInfo": { "name": "DedsiAiCodingDesktop", "version": env!("CARGO_PKG_VERSION") },
                    "capabilities": { "experimentalApi": true, "requestAttestation": false }
                }),
            ),
        )
        .await
        .map_err(|_| anyhow!("连接 Codex 超时"))??;
        let _ = init;
        rpc.notify("initialized", json!({}))?;
        *self.live.lock().unwrap() = Some(rpc.clone());
        *guard = Some(rpc.clone());
        Ok(rpc)
    }

    async fn load_defaults(self: &Arc<Self>) -> Result<SessionConfig> {
        if let Some(cached) = self.defaults.lock().await.clone() {
            return Ok(cached);
        }
        let rpc = self.rpc().await?;
        let models = rpc.request("model/list", json!({ "limit": 50 })).await?;
        let config = rpc.request("config/read", json!({})).await.unwrap_or(Value::Null);
        let saved = &config["config"];

        let mut cfg = SessionConfig {
            modes: mode_choices(),
            permissions: permission_choices(),
            permission: Some(":workspace".into()),
            mode: Some("default".into()),
            ..SessionConfig::default()
        };
        for model in models["data"].as_array().into_iter().flatten() {
            if model["hidden"] == true {
                continue;
            }
            let Some(id) = model["id"].as_str() else { continue };
            let name = model["displayName"].as_str().unwrap_or(id);
            cfg.models.push(Choice::new(id, name));
            let efforts = model["supportedReasoningEfforts"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|effort| {
                    let id = effort["reasoningEffort"].as_str()?;
                    Some(Choice::new(id, effort_name(id)))
                })
                .collect::<Vec<_>>();
            cfg.model_efforts.insert(id.to_owned(), efforts);
            if model["isDefault"] == true && cfg.model.is_none() {
                cfg.model = Some(id.to_owned());
                cfg.effort = text_of(&model["defaultReasoningEffort"]);
            }
        }
        if let Some(model) = text_of(&saved["model"]) {
            if cfg.models.iter().any(|choice| choice.id == model) {
                cfg.model = Some(model);
            }
        }
        if let Some(model) = cfg.model.clone() {
            cfg.efforts = cfg.model_efforts.get(&model).cloned().unwrap_or_default();
        }
        if let Some(effort) = text_of(&saved["model_reasoning_effort"]) {
            if cfg.efforts.iter().any(|choice| choice.id == effort) {
                cfg.effort = Some(effort);
            }
        }
        if cfg.effort.is_none() {
            cfg.effort = cfg.efforts.iter().find(|choice| choice.id == "medium").or(cfg.efforts.first()).map(|choice| choice.id.clone());
        }
        *self.defaults.lock().await = Some(cfg.clone());
        Ok(cfg)
    }

    fn remember(&self, id: &str, config: SessionConfig) {
        self.state.lock().unwrap().sessions.insert(id.to_owned(), Live { config, turn_id: None });
    }

    fn config_of(&self, id: &str) -> Result<SessionConfig> {
        self.state
            .lock()
            .unwrap()
            .sessions
            .get(id)
            .map(|live| live.config.clone())
            .ok_or_else(|| anyhow!("会话未加载"))
    }

    async fn ensure(self: &Arc<Self>, id: &str, cwd: Option<&str>) -> Result<SessionConfig> {
        if let Ok(config) = self.config_of(id) {
            if self.rpc().await?.is_alive() {
                return Ok(config);
            }
        }
        let project = self.projects.lock().unwrap().get(id).cloned().unwrap_or_else(|| cwd.unwrap_or("").to_owned());
        let opened = self.resume(id, cwd.unwrap_or(""), &project).await?;
        Ok(opened.config)
    }

    async fn resume(self: &Arc<Self>, id: &str, cwd: &str, project: &str) -> Result<OpenedSession> {
        let rpc = self.rpc().await?;
        // 恢复会话时也要带上当前连接器，否则停用后的旧会话仍会连上。
        let mut params = json!({ "threadId": id, "config": self.mcp.codex_config(project) });
        if !cwd.is_empty() {
            params["cwd"] = json!(cwd);
        }
        let resumed = rpc.request("thread/resume", params).await?;
        let mut config = self.load_defaults().await?;
        if let Some(model) = text_of(&resumed["model"]).or_else(|| text_of(&resumed["thread"]["model"])) {
            config.model = Some(model.clone());
            config.efforts = config.model_efforts.get(&model).cloned().unwrap_or_default();
        }
        if let Some(effort) = text_of(&resumed["reasoningEffort"]).or_else(|| text_of(&resumed["thread"]["reasoningEffort"])) {
            config.effort = Some(effort);
        }
        if let Some(mode) = resumed["collaborationMode"]["mode"].as_str() {
            config.mode = Some(mode.to_owned());
        }
        if let Some(profile) = resumed["activePermissionProfile"]["id"].as_str() {
            if config.permissions.iter().any(|choice| choice.id == profile) {
                config.permission = Some(profile.to_owned());
            }
        }
        let history = history_of(&resumed["thread"]);
        self.projects.lock().unwrap().insert(id.to_owned(), project.to_owned());
        self.remember(id, config.clone());
        Ok(OpenedSession { id: id.to_owned(), config, history, commands: codex_commands() })
    }

    async fn apply_settings(self: &Arc<Self>, id: &str, mut config: SessionConfig) -> Result<SessionConfig> {
        let rpc = self.rpc().await?;
        let permission = config.permission.clone().unwrap_or_else(|| ":workspace".into());
        rpc.request(
            "thread/settings/update",
            json!({
                "threadId": id,
                "model": config.model,
                "effort": config.effort,
                "permissions": permission,
                "approvalPolicy": approval_policy(&permission),
                "collaborationMode": collaboration(&config),
            }),
        )
        .await?;
        if let Some(model) = config.model.clone() {
            config.efforts = config.model_efforts.get(&model).cloned().unwrap_or_default();
            if !config.efforts.iter().any(|choice| Some(&choice.id) == config.effort.as_ref()) {
                config.effort = config.efforts.first().map(|choice| choice.id.clone());
            }
        }
        if let Some(live) = self.state.lock().unwrap().sessions.get_mut(id) {
            live.config = config.clone();
        }
        self.emit(id, AgentEvent::Config { config: config.clone() });
        Ok(config)
    }

    fn handle(&self, message: Incoming) {
        match message {
            Incoming::Notification { method, params } => self.on_notification(&method, &params),
            Incoming::Request { id, method, params } => self.on_request(id, &method, &params),
            Incoming::Closed => {}
        }
    }

    fn on_notification(&self, method: &str, params: &Value) {
        let session_id = params["threadId"].as_str().unwrap_or_default();
        match method {
            "item/agentMessage/delta" => {
                if let (Some(item), Some(delta)) = (params["itemId"].as_str(), params["delta"].as_str()) {
                    self.state.lock().unwrap().streamed.insert(item.to_owned());
                    self.emit(session_id, AgentEvent::Text { text: delta.to_owned() });
                }
            }
            "item/reasoning/summaryTextDelta" | "item/reasoning/textDelta" => {
                if let (Some(item), Some(delta)) = (params["itemId"].as_str(), params["delta"].as_str()) {
                    self.state.lock().unwrap().streamed.insert(item.to_owned());
                    self.emit(session_id, AgentEvent::Thought { text: delta.to_owned() });
                }
            }
            "item/commandExecution/outputDelta" | "item/fileChange/outputDelta" => {
                if let (Some(item), Some(delta)) = (params["itemId"].as_str(), params["delta"].as_str()) {
                    let output = {
                        let mut state = self.state.lock().unwrap();
                        let buf = state.outputs.entry(item.to_owned()).or_default();
                        buf.push_str(delta);
                        buf.clone()
                    };
                    self.emit(
                        session_id,
                        AgentEvent::Tool {
                            id: item.to_owned(),
                            tool: None,
                            title: None,
                            status: Some("running".into()),
                            input: None,
                            output: Some(output),
                        },
                    );
                }
            }
            "item/started" => {
                if let Some(event) = special_item(&params["item"], true).or_else(|| tool_event(&params["item"], true)) {
                    self.emit(session_id, event);
                }
            }
            "item/completed" => self.on_item_completed(session_id, &params["item"]),
            "turn/started" => {
                if let Some(turn) = params["turn"]["id"].as_str() {
                    if let Some(live) = self.state.lock().unwrap().sessions.get_mut(session_id) {
                        live.turn_id = Some(turn.to_owned());
                    }
                }
            }
            "turn/plan/updated" => {
                let entries = params["plan"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|step| {
                        let content = step["step"].as_str()?.to_owned();
                        let status = match step["status"].as_str() {
                            Some("inProgress") => "in_progress",
                            Some(other) => other,
                            None => "pending",
                        };
                        Some(PlanEntry { content, status: status.to_owned() })
                    })
                    .collect();
                self.emit(session_id, AgentEvent::Plan { entries });
            }
            "turn/completed" => {
                let status = params["turn"]["status"].as_str().unwrap_or("completed");
                let error = text_of(&params["turn"]["error"]["message"]);
                if let Some(live) = self.state.lock().unwrap().sessions.get_mut(session_id) {
                    live.turn_id = None;
                }
                self.emit(
                    session_id,
                    AgentEvent::TurnEnd {
                        stop_reason: status.to_owned(),
                        error,
                    },
                );
            }
            "thread/name/updated" => {
                if let Some(title) = text_of(&params["name"]).or_else(|| text_of(&params["threadName"])) {
                    self.emit(session_id, AgentEvent::Title { title });
                }
            }
            "error" => {
                if params["willRetry"] != true {
                    if let Some(error) = text_of(&params["error"]["message"]) {
                        self.emit(session_id, AgentEvent::TurnEnd { stop_reason: "failed".into(), error: Some(error) });
                    }
                }
            }
            "serverRequest/resolved" => {
                let request_id = params["requestId"].as_str().map(str::to_owned).or_else(|| params["requestId"].as_i64().map(|id| id.to_string()));
                if let Some(request_id) = request_id {
                    self.emit(session_id, AgentEvent::PermissionResolved { request_id });
                }
            }
            _ => {}
        }
    }

    fn on_item_completed(&self, session_id: &str, item: &Value) {
        let id = item["id"].as_str().unwrap_or_default();
        let streamed = self.state.lock().unwrap().streamed.contains(id);
        match item["type"].as_str() {
            Some("agentMessage") if !streamed => {
                if let Some(text) = item["text"].as_str().filter(|text| !text.is_empty()) {
                    self.emit(session_id, AgentEvent::Text { text: text.to_owned() });
                }
            }
            Some("reasoning") if !streamed => {
                let text = reasoning_text(item);
                if !text.is_empty() {
                    self.emit(session_id, AgentEvent::Thought { text });
                }
            }
            Some("plan") => {
                if let Some(text) = item["text"].as_str() {
                    self.emit(
                        session_id,
                        AgentEvent::Plan {
                            entries: vec![PlanEntry { content: text.to_owned(), status: "completed".into() }],
                        },
                    );
                }
            }
            Some("exitedReviewMode") => {
                if let Some(text) = item["review"].as_str().filter(|text| !text.is_empty()) {
                    self.emit(session_id, AgentEvent::Text { text: text.to_owned() });
                }
                if let Some(event) = special_item(item, false) {
                    self.emit(session_id, event);
                }
            }
            _ => {
                if let Some(event) = special_item(item, false).or_else(|| tool_event(item, false)) {
                    self.emit(session_id, event);
                }
            }
        }
    }

    fn on_request(&self, rpc_id: Value, method: &str, params: &Value) {
        let session_id = params["threadId"]
            .as_str()
            .or_else(|| params["conversationId"].as_str())
            .unwrap_or_default()
            .to_owned();
        match method {
            "item/commandExecution/requestApproval" | "execCommandApproval" => {
                let request_id = self.request_key();
                let legacy = method == "execCommandApproval";
                let detail = params["command"]
                    .as_str()
                    .map(str::to_owned)
                    .or_else(|| params["command"].as_array().map(|parts| parts.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" ")))
                    .unwrap_or_default();
                let title = text_of(&params["reason"]).unwrap_or_else(|| "执行命令".into());
                self.state.lock().unwrap().pending.insert(request_id.clone(), Pending::Decision { rpc_id, legacy });
                self.emit(
                    &session_id,
                    AgentEvent::Permission { request_id, title, detail, options: approval_options() },
                );
            }
            "item/fileChange/requestApproval" | "applyPatchApproval" => {
                let request_id = self.request_key();
                let legacy = method == "applyPatchApproval";
                let detail = text_of(&params["reason"])
                    .or_else(|| text_of(&params["grantRoot"]))
                    .unwrap_or_else(|| "修改文件".into());
                self.state.lock().unwrap().pending.insert(request_id.clone(), Pending::Decision { rpc_id, legacy });
                self.emit(
                    &session_id,
                    AgentEvent::Permission {
                        request_id,
                        title: "修改文件".into(),
                        detail,
                        options: approval_options(),
                    },
                );
            }
            "item/permissions/requestApproval" => {
                let request_id = self.request_key();
                let detail = text_of(&params["reason"]).unwrap_or_else(|| params["permissions"].to_string());
                self.state.lock().unwrap().pending.insert(
                    request_id.clone(),
                    Pending::Permissions { rpc_id, requested: params["permissions"].clone() },
                );
                self.emit(
                    &session_id,
                    AgentEvent::Permission {
                        request_id,
                        title: "额外权限".into(),
                        detail,
                        options: approval_options(),
                    },
                );
            }
            "item/tool/requestUserInput" => {
                let request_id = self.request_key();
                let mut ids = Vec::new();
                let questions = params["questions"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|question| {
                        let id = question["id"].as_str().unwrap_or_default().to_owned();
                        let text = question["question"].as_str().unwrap_or("请选择").to_owned();
                        ids.push((id, text.clone()));
                        Question {
                            question: text,
                            multi_select: false,
                            options: question["options"]
                                .as_array()
                                .into_iter()
                                .flatten()
                                .filter_map(|option| {
                                    Some(QuestionOption {
                                        label: option["label"].as_str()?.to_owned(),
                                        description: option["description"].as_str().unwrap_or_default().to_owned(),
                                    })
                                })
                                .collect(),
                        }
                    })
                    .collect();
                self.state.lock().unwrap().pending.insert(request_id.clone(), Pending::Question { rpc_id, ids });
                self.emit(&session_id, AgentEvent::Question { request_id, questions });
            }
            "currentTime/read" => {
                let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
                let _ = self.respond(&rpc_id, json!({ "currentTimeAt": now }));
            }
            "mcpServer/elicitation/request" => {
                // 直接 decline 会让 MyWorkTodos 这类工具调用失败，改成弹出允许或拒绝。
                let request_id = self.request_key();
                let server = params["serverName"].as_str().unwrap_or("MCP");
                let tool = params["_meta"]["tool_name"].as_str().unwrap_or("");
                let title = if tool.is_empty() { format!("允许 {server}") } else { format!("允许 {server} · {tool}") };
                let detail = params["message"].as_str().unwrap_or("").to_owned();
                self.state.lock().unwrap().pending.insert(request_id.clone(), Pending::Elicit { rpc_id });
                self.emit(
                    &session_id,
                    AgentEvent::Permission { request_id, title, detail, options: approval_options() },
                );
            }
            "item/tool/call" => {
                let _ = self.respond(&rpc_id, json!({ "contentItems": [], "success": false }));
            }
            _ => {
                let _ = self.respond_error(&rpc_id, "暂不支持该请求");
            }
        }
    }

    fn respond(&self, id: &Value, result: Value) -> Result<()> {
        let rpc = self.live.lock().unwrap().clone().ok_or_else(|| anyhow!("Codex 未连接"))?;
        rpc.respond(id.clone(), result)
    }

    fn respond_error(&self, id: &Value, message: &str) -> Result<()> {
        let rpc = self.live.lock().unwrap().clone().ok_or_else(|| anyhow!("Codex 未连接"))?;
        rpc.respond_error(id.clone(), -32601, message)
    }
}

fn reasoning_text(item: &Value) -> String {
    let summary = item["summary"].as_array().into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>().join("\n");
    if !summary.is_empty() {
        return summary;
    }
    item["content"].as_array().into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>().join("\n")
}

fn special_item(item: &Value, started: bool) -> Option<AgentEvent> {
    let id = item["id"].as_str()?.to_owned();
    if item["type"] == "imageGeneration" {
        if started { return None; }
        return Some(AgentEvent::GeneratedImage {
            id,
            src: crate::images::generated(item["result"].as_str(), item["savedPath"].as_str()),
        });
    }
    let (title, input) = match item["type"].as_str()? {
        "contextCompaction" => ("压缩上下文", "压缩当前会话"),
        "enteredReviewMode" => ("代码审查", item["review"].as_str().unwrap_or("审查当前改动")),
        "exitedReviewMode" => ("代码审查", item["review"].as_str().unwrap_or("审查当前改动")),
        _ => return None,
    };
    Some(AgentEvent::Tool {
        id,
        tool: Some("other".into()),
        title: Some(title.into()),
        status: Some(if started { "running" } else { "done" }.into()),
        input: Some(input.to_owned()),
        output: None,
    })
}

fn tool_event(item: &Value, started: bool) -> Option<AgentEvent> {
    let id = item["id"].as_str()?.to_owned();
    let status = if started {
        "running"
    } else {
        match item["status"].as_str() {
            Some("failed" | "declined") => "error",
            _ => "done",
        }
    };
    let (tool, title, input, output) = match item["type"].as_str()? {
        "commandExecution" => (
            "run",
            item["command"].as_str().unwrap_or("执行命令").to_owned(),
            item["command"].as_str().unwrap_or_default().to_owned(),
            item["aggregatedOutput"].as_str().unwrap_or_default().to_owned(),
        ),
        "fileChange" => {
            let paths = item["changes"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|change| change["path"].as_str())
                .collect::<Vec<_>>()
                .join(", ");
            let diff = item["changes"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|change| {
                    let body = change["diff"].as_str()?;
                    let path = change["path"].as_str().unwrap_or_default();
                    Some(if path.is_empty() { body.to_owned() } else { format!("{path}\n{body}") })
                })
                .collect::<Vec<_>>()
                .join("\n\n");
            ("edit", if paths.is_empty() { "修改文件".into() } else { paths.clone() }, paths, diff)
        }
        "mcpToolCall" | "dynamicToolCall" => (
            "other",
            item["tool"].as_str().unwrap_or("工具调用").to_owned(),
            item["arguments"].to_string(),
            item["result"].to_string(),
        ),
        "webSearch" => (
            "search",
            "搜索".into(),
            item["query"].as_str().unwrap_or_default().to_owned(),
            String::new(),
        ),
        _ => return None,
    };
    Some(AgentEvent::Tool {
        id,
        tool: Some(tool.into()),
        title: Some(title),
        status: Some(status.into()),
        input: Some(input),
        output: (!output.is_empty()).then_some(output),
    })
}

fn history_of(thread: &Value) -> Vec<AgentEvent> {
    let mut history = Vec::new();
    for turn in thread["turns"].as_array().into_iter().flatten() {
        let turn_id = turn["id"].as_str().map(str::to_owned);
        for item in turn["items"].as_array().into_iter().flatten() {
            match item["type"].as_str() {
                Some("userMessage") => {
                    let mut text = String::new();
                    let mut images = Vec::new();
                    for part in item["content"].as_array().into_iter().flatten() {
                        match part["type"].as_str() {
                            Some("text") => {
                                if let Some(piece) = part["text"].as_str() {
                                    if !text.is_empty() {
                                        text.push('\n');
                                    }
                                    text.push_str(piece);
                                }
                            }
                            Some("image") => {
                                if let Some(url) = part["url"].as_str() {
                                    images.push(url.to_owned());
                                }
                            }
                            Some("localImage") => {
                                if let Some(image) = part["path"].as_str().and_then(read_image) {
                                    images.push(image);
                                }
                            }
                            _ => {}
                        }
                    }
                    if images.is_empty() {
                        history.push(AgentEvent::UserMessage {
                            text,
                            image: None,
                            message_id: item["id"].as_str().map(str::to_owned),
                            turn_id: turn_id.clone(),
                        });
                    } else {
                        for (index, image) in images.into_iter().enumerate() {
                            history.push(AgentEvent::UserMessage {
                                text: if index == 0 { text.clone() } else { String::new() },
                                image: Some(image),
                                message_id: item["id"].as_str().map(str::to_owned),
                                turn_id: turn_id.clone(),
                            });
                        }
                    }
                }
                Some("agentMessage") => {
                    if let Some(text) = item["text"].as_str().filter(|text| !text.is_empty()) {
                        history.push(AgentEvent::Text { text: text.to_owned() });
                    }
                }
                Some("reasoning") => {
                    let text = reasoning_text(item);
                    if !text.is_empty() {
                        history.push(AgentEvent::Thought { text });
                    }
                }
                Some("plan") => {
                    if let Some(text) = item["text"].as_str() {
                        history.push(AgentEvent::Plan {
                            entries: vec![PlanEntry { content: text.to_owned(), status: "completed".into() }],
                        });
                    }
                }
                Some("exitedReviewMode") => {
                    if let Some(text) = item["review"].as_str().filter(|text| !text.is_empty()) {
                        history.push(AgentEvent::Text { text: text.to_owned() });
                    }
                }
                _ => {
                    if let Some(event) = special_item(item, false).or_else(|| tool_event(item, false)) {
                        history.push(event);
                    }
                }
            }
        }
    }
    history
}

fn read_image(path: &str) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    if bytes.len() > 8_000_000 {
        return None;
    }
    let mime = match Path::new(path).extension().and_then(|ext| ext.to_str()).unwrap_or_default().to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => "image/png",
    };
    Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

fn write_image(image: &ImageInput) -> Result<PathBuf> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(image.data.as_bytes())
        .map_err(|e| anyhow!("图片无法读取: {e}"))?;
    let ext = match image.mime_type.as_str() {
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        _ => "png",
    };
    let dir = std::env::temp_dir().join("dedsi-codex");
    std::fs::create_dir_all(&dir)?;
    let path = dir.join(format!("{}.{}", uuid_like(), ext));
    std::fs::write(&path, bytes)?;
    Ok(path)
}

fn uuid_like() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("{nanos}-{}", std::process::id())
}

#[async_trait]
impl AgentAdapter for CodexAdapter {
    async fn defaults(&self) -> Result<SessionConfig> {
        self.inner.load_defaults().await
    }

    async fn list_sessions(&self, cwd: &str) -> Result<Vec<SessionSummary>> {
        let rpc = self.inner.rpc().await?;
        let mut cursor = None::<String>;
        let mut sessions = Vec::new();
        for _ in 0..20 {
            let mut params = json!({ "cwd": cwd, "limit": 50, "sortKey": "updated_at", "sortDirection": "desc" });
            if let Some(cursor) = &cursor {
                params["cursor"] = json!(cursor);
            }
            let page = rpc.request("thread/list", params).await?;
            for thread in page["data"].as_array().into_iter().flatten() {
                let Some(id) = thread["id"].as_str() else { continue };
                let title = text_of(&thread["name"])
                    .or_else(|| text_of(&thread["preview"]).map(|preview| preview.chars().take(40).collect()))
                    .unwrap_or_else(|| "未命名对话".into());
                let updated = thread["updatedAt"].as_i64().or_else(|| thread["recencyAt"].as_i64()).unwrap_or(0);
                sessions.push(SessionSummary { id: id.to_owned(), title, updated_at: updated.saturating_mul(1000) });
            }
            cursor = page["nextCursor"].as_str().map(str::to_owned);
            if cursor.is_none() {
                break;
            }
        }
        Ok(sessions)
    }

    async fn create_session(&self, cwd: &str, project: &str) -> Result<OpenedSession> {
        let rpc = self.inner.rpc().await?;
        let config = self.inner.load_defaults().await?;
        let permission = config.permission.clone().unwrap_or_else(|| ":workspace".into());
        let started = rpc
            .request(
                "thread/start",
                json!({
                    "cwd": cwd,
                    "model": config.model,
                    "permissions": permission,
                    "approvalPolicy": approval_policy(&permission),
                    // 用点号键只改本应用管理的服务，避免整表覆盖 Codex 自己的配置。
                    "config": self.inner.mcp.codex_config(project),
                }),
            )
            .await?;
        let id = started["thread"]["id"].as_str().ok_or_else(|| anyhow!("Codex 没有返回会话"))?.to_owned();
        self.inner.projects.lock().unwrap().insert(id.clone(), project.to_owned());
        let mut config = config;
        if let Some(model) = text_of(&started["model"]) {
            config.model = Some(model.clone());
            config.efforts = config.model_efforts.get(&model).cloned().unwrap_or_default();
        }
        if let Some(effort) = text_of(&started["reasoningEffort"]) {
            config.effort = Some(effort);
        }
        self.inner.remember(&id, config.clone());
        let config = self.inner.apply_settings(&id, config.clone()).await.unwrap_or(config);
        Ok(OpenedSession { id, config, history: Vec::new(), commands: codex_commands() })
    }

    async fn load_session(&self, id: &str, cwd: &str, project: &str) -> Result<OpenedSession> {
        self.inner.resume(id, cwd, project).await
    }

    async fn prompt(&self, id: &str, text: String, images: Vec<ImageInput>) -> Result<Option<String>> {
        let config = self.inner.ensure(id, None).await?;
        let rpc = self.inner.rpc().await?;
        let mut input = Vec::new();
        if !text.is_empty() {
            input.push(json!({ "type": "text", "text": text, "text_elements": [] }));
        }
        for image in &images {
            let path = write_image(image)?;
            input.push(json!({ "type": "localImage", "path": path }));
        }
        if input.is_empty() {
            bail!("消息是空的");
        }
        let permission = config.permission.clone().unwrap_or_else(|| ":workspace".into());
        let started = rpc
            .request(
                "turn/start",
                json!({
                    "threadId": id,
                    "input": input,
                    "model": config.model,
                    "effort": config.effort,
                    "permissions": permission,
                    "approvalPolicy": approval_policy(&permission),
                    "collaborationMode": collaboration(&config),
                }),
            )
            .await?;
        if let Some(turn) = started["turn"]["id"].as_str() {
            if let Some(live) = self.inner.state.lock().unwrap().sessions.get_mut(id) {
                live.turn_id = Some(turn.to_owned());
            }
        }
        Ok(text_of(&started["turn"]["id"]))
    }

    async fn revert_turn(&self, id: &str, turn: &str) -> Result<()> {
        let rpc = self.inner.rpc().await?;
        // Reverting also removes later turns. Only allow the exact latest prompt.
        let page = rpc.request("thread/turns/list", json!({
            "threadId": id, "limit": 1, "sortDirection": "desc", "itemsView": "notLoaded"
        })).await?;
        let last = &page["data"][0];
        if last["id"].as_str() != Some(turn) || last["status"] == "inProgress" {
            bail!("会话状态已变化，已保留历史记录");
        }
        rpc.request("thread/revert", json!({ "threadId": id, "beforeTurnId": turn })).await?;
        Ok(())
    }

    async fn cancel(&self, id: &str) -> Result<()> {
        let turn = self.inner.state.lock().unwrap().sessions.get(id).and_then(|live| live.turn_id.clone());
        let Some(turn) = turn else { return Ok(()) };
        let rpc = self.inner.rpc().await?;
        rpc.request("turn/interrupt", json!({ "threadId": id, "turnId": turn })).await?;
        Ok(())
    }

    async fn compact_session(&self, id: &str) -> Result<()> {
        self.inner.ensure(id, None).await?;
        let rpc = self.inner.rpc().await?;
        rpc.request("thread/compact/start", json!({ "threadId": id })).await?;
        Ok(())
    }

    async fn review_session(&self, id: &str, instructions: &str) -> Result<()> {
        self.inner.ensure(id, None).await?;
        let rpc = self.inner.rpc().await?;
        let target = if instructions.trim().is_empty() {
            json!({ "type": "uncommittedChanges" })
        } else {
            json!({ "type": "custom", "instructions": instructions.trim() })
        };
        rpc.request(
            "review/start",
            json!({ "threadId": id, "delivery": "inline", "target": target }),
        )
        .await?;
        Ok(())
    }

    async fn respond_permission(&self, request_id: &str, option_id: &str) -> Result<()> {
        let pending = self.inner.state.lock().unwrap().pending.remove(request_id).ok_or_else(|| anyhow!("该请求已处理"))?;
        match pending {
            Pending::Decision { rpc_id, legacy } => {
                let decision = if legacy {
                    match option_id {
                        "accept" => json!("approved"),
                        "acceptForSession" => json!("approved_for_session"),
                        _ => json!("abort"),
                    }
                } else {
                    json!(option_id)
                };
                self.inner.respond(&rpc_id, json!({ "decision": decision }))
            }
            Pending::Elicit { rpc_id } => {
                let accepted = option_id != "decline";
                self.inner.respond(
                    &rpc_id,
                    json!({
                        "action": if accepted { "accept" } else { "decline" },
                        "content": if accepted { json!({}) } else { Value::Null },
                    }),
                )
            }
            Pending::Permissions { rpc_id, requested } => {
                let (permissions, scope) = match option_id {
                    "acceptForSession" => (requested, "session"),
                    "accept" => (requested, "turn"),
                    _ => (json!({}), "turn"),
                };
                self.inner.respond(&rpc_id, json!({ "permissions": permissions, "scope": scope }))
            }
            other => {
                self.inner.state.lock().unwrap().pending.insert(request_id.to_owned(), other);
                bail!("该请求不是审批")
            }
        }
    }

    async fn respond_interaction(&self, request_id: &str, reply: InteractionReply) -> Result<()> {
        let pending = self.inner.state.lock().unwrap().pending.remove(request_id).ok_or_else(|| anyhow!("该请求已处理"))?;
        let Pending::Question { rpc_id, ids } = pending else {
            self.inner.state.lock().unwrap().pending.insert(request_id.to_owned(), pending);
            bail!("该请求不是提问");
        };
        let mut answers = serde_json::Map::new();
        if let InteractionReply::Answers { answers: given } = reply {
            for (id, question) in ids {
                let values = given.get(&question).cloned().unwrap_or_default();
                answers.insert(id, json!({ "answers": values }));
            }
        }
        self.inner.respond(&rpc_id, json!({ "answers": answers }))
    }

    async fn set_model(&self, id: &str, model: &str) -> Result<SessionConfig> {
        let mut config = self.inner.ensure(id, None).await?;
        if !config.models.iter().any(|choice| choice.id == model) {
            bail!("没有这个模型");
        }
        config.model = Some(model.to_owned());
        config.efforts = config.model_efforts.get(model).cloned().unwrap_or_default();
        if !config.efforts.iter().any(|choice| Some(&choice.id) == config.effort.as_ref()) {
            config.effort = config.efforts.iter().find(|choice| choice.id == "medium").or(config.efforts.first()).map(|choice| choice.id.clone());
        }
        self.inner.apply_settings(id, config).await
    }

    async fn set_mode(&self, id: &str, mode: &str) -> Result<SessionConfig> {
        let mut config = self.inner.ensure(id, None).await?;
        if !config.modes.iter().any(|choice| choice.id == mode) {
            bail!("没有这个模式");
        }
        config.mode = Some(mode.to_owned());
        self.inner.apply_settings(id, config).await
    }

    async fn set_effort(&self, id: &str, effort: &str) -> Result<SessionConfig> {
        let mut config = self.inner.ensure(id, None).await?;
        if !config.efforts.iter().any(|choice| choice.id == effort) {
            bail!("没有这个推理强度");
        }
        config.effort = Some(effort.to_owned());
        self.inner.apply_settings(id, config).await
    }

    async fn set_permission(&self, id: &str, permission: &str) -> Result<SessionConfig> {
        let mut config = self.inner.ensure(id, None).await?;
        if !config.permissions.iter().any(|choice| choice.id == permission) {
            bail!("没有这个权限");
        }
        config.permission = Some(permission.to_owned());
        self.inner.apply_settings(id, config).await
    }

    async fn rename_session(&self, id: &str, _cwd: &str, title: &str) -> Result<()> {
        let rpc = self.inner.rpc().await?;
        rpc.request("thread/name/set", json!({ "threadId": id, "name": title })).await?;
        Ok(())
    }

    async fn delete_session(&self, id: &str, _cwd: &str) -> Result<()> {
        let rpc = self.inner.rpc().await?;
        rpc.request("thread/delete", json!({ "threadId": id })).await?;
        self.inner.state.lock().unwrap().sessions.remove(id);
        Ok(())
    }

    fn shutdown(&self) {
        if let Some(rpc) = self.inner.live.lock().unwrap().take() {
            rpc.kill();
        }
    }
}

#[cfg(test)]
mod image_tests {
    use super::*;

    #[test]
    fn generated_image_is_preserved_live_and_in_history() {
        let item = json!({"type":"imageGeneration","id":"test","status":"completed","result":"iVBORw0KGgo="});
        assert!(special_item(&item, true).is_none());
        let live = special_item(&item, false).unwrap();
        let history = history_of(&json!({"turns":[{"items":[item]}]}));
        let expected = json!({"type":"generatedImage","id":"test","src":"data:image/png;base64,iVBORw0KGgo="});
        assert_eq!(serde_json::to_value(live).unwrap(), expected);
        assert_eq!(serde_json::to_value(history).unwrap(), json!([expected]));
    }
}
