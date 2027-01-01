use super::acp::{home_dir, AcpAdapter, AcpVendor, PermissionStore};
use crate::mcp::McpCatalog;
use super::jsonrpc::{hidden_command, RpcClient};
use super::*;
use anyhow::{anyhow, bail};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};

pub fn find_executable() -> Option<PathBuf> {
    let name = if cfg!(windows) { "agy.exe" } else { "agy" };
    let on_path = std::env::var_os("PATH")
        .and_then(|p| std::env::split_paths(&p).map(|d| d.join(name)).find(|p| p.is_file()));
    on_path.or_else(|| {
        let p = PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("agy").join("bin").join(name);
        p.is_file().then_some(p)
    })
}

fn data_dir() -> PathBuf {
    home_dir().join(".gemini").join("antigravity-cli")
}

fn check_id(id: &str) -> Result<()> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        bail!("无效的会话 ID");
    }
    Ok(())
}

struct Agy {
    cwd: PathBuf,
}

#[async_trait]
impl AcpVendor for Agy {
    fn agent(&self) -> &'static str {
        "agy"
    }

    fn command(&self) -> Result<(PathBuf, Vec<String>)> {
        let exe = find_executable().ok_or_else(|| anyhow!("未找到 Antigravity CLI"))?;
        // Isolated workers release a session's database on close, which deletion requires.
        Ok((exe, vec!["acp".into(), "--process-per-session".into()]))
    }

    fn process_cwd(&self) -> PathBuf {
        self.cwd.clone()
    }

    fn capabilities(&self) -> Value {
        json!({
            "fs": {"readTextFile": false, "writeTextFile": false},
            "terminal": false,
            "elicitation": {"form": {}}
        })
    }

    fn permissions(&self) -> Vec<Choice> {
        vec![
            Choice::described("default", "请求审查", "修改文件或执行命令前询问"),
            Choice::described("accept-edits", "接受编辑", "自动批准工作区内的文件修改"),
            Choice::described("auto", "自动", "自动批准修改和安全命令，不可逆操作前询问"),
            Choice::described("turbo", "极速", "自动批准所有操作"),
        ]
    }

    /// Antigravity folds permission levels into its session mode; split them apart for the UI.
    fn normalize(&self, cfg: &mut SessionConfig) {
        cfg.modes = vec![Choice::new("default", "Agent"), Choice::new("plan", "Plan")];
        if cfg.mode.as_deref() != Some("plan") {
            cfg.mode = Some("default".into());
        }
    }

    fn describe_models(&self, cfg: &mut SessionConfig, res: &Value) {
        const LEVELS: [(&str, &str); 6] =
            [("none", "None"), ("low", "Low"), ("medium", "Medium"), ("high", "High"), ("xhigh", "Extra"), ("max", "Max")];
        let ids: Vec<&str> = res["models"]["availableModels"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|m| m["modelId"].as_str())
            .collect();
        if ids.is_empty() {
            return;
        }
        cfg.model_efforts = cfg
            .models
            .iter()
            .map(|m| {
                let levels = LEVELS
                    .iter()
                    .filter(|(l, _)| ids.contains(&format!("{}-{l}", m.id).as_str()))
                    .map(|(l, n)| Choice::new(l, n))
                    .collect();
                (m.id.clone(), levels)
            })
            .collect();
    }

    fn raw_mode(&self, cfg: &SessionConfig, mode: &str) -> String {
        if mode == "plan" {
            return "plan".into();
        }
        permission_mode(cfg.permission.as_deref().unwrap_or("default")).into()
    }

    async fn set_permission(&self, rpc: &RpcClient, id: &str, cfg: &SessionConfig, permission: &str) -> Result<()> {
        if cfg.mode.as_deref() == Some("plan") {
            return Ok(());
        }
        rpc.request("session/set_mode", json!({"sessionId": id, "modeId": permission_mode(permission)})).await?;
        Ok(())
    }

    fn auto_approve(&self, cfg: &SessionConfig) -> bool {
        cfg.permission.as_deref() == Some("turbo") && cfg.mode.as_deref() != Some("plan")
    }

    /// Antigravity's ACP server has no rename method; it reads titles from annotation files.
    async fn rename(&self, _rpc: &RpcClient, id: &str, _cwd: &str, title: &str) -> Result<()> {
        check_id(id)?;
        let dir = data_dir().join("annotations");
        std::fs::create_dir_all(&dir)?;
        let file = dir.join(format!("{id}.pbtxt"));
        let current = std::fs::read_to_string(&file).unwrap_or_default();
        std::fs::write(&file, with_title(&current, title))?;
        Ok(())
    }

    async fn delete(&self, _rpc: &RpcClient, id: &str, _cwd: &str) -> Result<()> {
        check_id(id)?;
        let exe = find_executable().ok_or_else(|| anyhow!("未找到 Antigravity CLI"))?;
        let root = data_dir();
        let db = root.join("conversations").join(format!("{id}.db"));
        for attempt in 0..8 {
            if !db.exists() {
                break;
            }
            let out = hidden_command(&exe)
                .args(["conversations", "clean", "--yes", id])
                .current_dir(home_dir())
                .stdin(Stdio::null())
                .kill_on_drop(true)
                .output()
                .await?;
            if out.status.success() || !db.exists() {
                break;
            }
            if attempt == 7 {
                bail!("删除会话失败: {}", String::from_utf8_lossy(&out.stderr).trim());
            }
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        }
        purge_leftovers(&root, id);
        Ok(())
    }
}

fn permission_mode(permission: &str) -> &str {
    match permission {
        "accept-edits" | "auto" => permission,
        _ => "default",
    }
}

fn quote(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c.is_control() => {}
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// Replaces the `title` field of a protobuf text annotation, keeping other fields.
fn with_title(current: &str, title: &str) -> String {
    let mut out = format!("title:{}\n", quote(title));
    let mut rest = current;
    while let Some(start) = find_field(rest, "title") {
        out.push_str(&rest[..start]);
        rest = skip_string_field(&rest[start..]);
    }
    out.push_str(rest);
    out
}

fn find_field(s: &str, name: &str) -> Option<usize> {
    let mut in_str = false;
    let mut escaped = false;
    let bytes = s.as_bytes();
    for (i, &b) in bytes.iter().enumerate() {
        if in_str {
            if escaped {
                escaped = false;
            } else if b == b'\\' {
                escaped = true;
            } else if b == b'"' {
                in_str = false;
            }
            continue;
        }
        if b == b'"' {
            in_str = true;
            continue;
        }
        let boundary = i == 0 || !(bytes[i - 1].is_ascii_alphanumeric() || bytes[i - 1] == b'_');
        if boundary && bytes[i..].starts_with(name.as_bytes()) && s[i + name.len()..].trim_start().starts_with(':') {
            return Some(i);
        }
    }
    None
}

fn skip_string_field(s: &str) -> &str {
    let Some(open) = s.find('"') else { return "" };
    let mut escaped = false;
    for (i, c) in s[open + 1..].char_indices() {
        if escaped {
            escaped = false;
        } else if c == '\\' {
            escaped = true;
        } else if c == '"' {
            return s[open + 1 + i + 1..].trim_start();
        }
    }
    ""
}

/// ACP replay omits pasted images, so they are read back from the session transcript.
fn restore_images(brain: &Path, history: &mut Vec<AgentEvent>) {
    let uploads = brain.join(".user_uploaded");
    if !uploads.is_dir() || history.iter().any(|e| matches!(e, AgentEvent::UserMessage { image: Some(_), .. })) {
        return;
    }
    let Ok(log) = std::fs::read_to_string(brain.join(".system_generated").join("logs").join("transcript.jsonl")) else {
        return;
    };
    let turns: Vec<(String, Vec<String>)> = log
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .filter(|v| v["type"] == "USER_INPUT")
        .map(|v| {
            let content = v["content"].as_str().unwrap_or_default();
            let (request, meta) = content.split_once("</USER_REQUEST>").unwrap_or((content, ""));
            let request = request.trim_start().trim_start_matches("<USER_REQUEST>").trim().to_owned();
            let images = meta
                .lines()
                .filter_map(|l| l.split_once("/.user_uploaded/").map(|(_, name)| name.trim().to_owned()))
                .filter(|n| !n.is_empty() && !n.contains(['/', '\\']) && n != "..")
                .collect();
            (request, images)
        })
        .collect();
    if turns.iter().all(|(_, i)| i.is_empty()) {
        return;
    }
    let mut next = 0;
    let mut out = Vec::with_capacity(history.len());
    for event in history.drain(..) {
        let AgentEvent::UserMessage { text, image, turn_id, .. } = event else {
            out.push(event);
            continue;
        };
        let found = turns[next..].iter().position(|(r, _)| r == text.trim());
        let Some(offset) = found else {
            out.push(AgentEvent::UserMessage { text, image, message_id: None, turn_id });
            continue;
        };
        let index = next + offset;
        next = index + 1;
        let message_id = Some(format!("agy-{index}"));
        out.push(AgentEvent::UserMessage { text, image, message_id: message_id.clone(), turn_id: turn_id.clone() });
        for name in &turns[index].1 {
            if let Some(url) = image_data_url(&uploads.join(name)) {
                out.push(AgentEvent::UserMessage {
                    text: String::new(),
                    image: Some(url),
                    message_id: message_id.clone(),
                    turn_id: turn_id.clone(),
                });
            }
        }
    }
    *history = out;
}

fn image_data_url(path: &Path) -> Option<String> {
    let mime = match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => return None,
    };
    let bytes = std::fs::read(path).ok()?;
    Some(format!("data:{mime};base64,{}", base64(&bytes)))
}

fn base64(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= c.len() {
                out.push(T[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

fn remove_any(path: &Path) {
    if path.is_dir() {
        let _ = std::fs::remove_dir_all(path);
    } else if path.is_file() {
        let _ = std::fs::remove_file(path);
    }
}

fn purge_leftovers(root: &Path, id: &str) {
    remove_any(&root.join("brain").join(id));
    remove_any(&root.join("annotations").join(format!("{id}.pbtxt")));
    remove_any(&root.join("presence").join(format!("{id}.lock")));
    for entry in std::fs::read_dir(root.join("conversations")).into_iter().flatten().flatten() {
        if entry.file_name().to_string_lossy().starts_with(&format!("{id}.")) {
            remove_any(&entry.path());
        }
    }
    let cache = root.join("cache");
    edit_json(&cache.join("last_conversations.json"), |v| {
        if let Some(map) = v.as_object_mut() {
            map.retain(|_, x| x.as_str() != Some(id));
        }
    });
    edit_json(&cache.join("conversation_metadata.json"), |v| {
        if let Some(map) = v.get_mut("conversations").and_then(Value::as_object_mut) {
            map.remove(id);
        }
    });
}

fn edit_json(file: &Path, f: impl FnOnce(&mut Value)) {
    let Ok(raw) = std::fs::read_to_string(file) else { return };
    let Ok(mut v) = serde_json::from_str::<Value>(&raw) else { return };
    let before = v.clone();
    f(&mut v);
    if v != before {
        if let Ok(text) = serde_json::to_string_pretty(&v) {
            let _ = std::fs::write(file, text);
        }
    }
}

/// Runs one Antigravity process per project, because the process directory is
/// added to every session's workspace.
pub struct AgyAdapter {
    sink: EventSink,
    projects: Mutex<HashMap<String, Arc<AcpAdapter>>>,
    sessions: Mutex<HashMap<String, String>>,
    defaults: tokio::sync::Mutex<Option<SessionConfig>>,
    cache: PathBuf,
    /// Antigravity resets model, mode and effort when a session is reopened.
    saved: Arc<SavedStore>,
    permissions: Arc<PermissionStore>,
    mcp: Arc<McpCatalog>,
}

struct SavedStore {
    file: PathBuf,
    map: Mutex<HashMap<String, SavedConfig>>,
    restoring: Mutex<std::collections::HashSet<String>>,
}

impl SavedStore {
    fn update(&self, f: impl FnOnce(&mut HashMap<String, SavedConfig>) -> bool) {
        let mut map = self.map.lock().unwrap();
        if f(&mut map) {
            if let Ok(text) = serde_json::to_string(&*map) {
                let _ = std::fs::write(&self.file, text);
            }
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct SavedConfig {
    model: Option<String>,
    mode: Option<String>,
    effort: Option<String>,
}

impl From<&SessionConfig> for SavedConfig {
    fn from(cfg: &SessionConfig) -> Self {
        Self { model: cfg.model.clone(), mode: cfg.mode.clone(), effort: cfg.effort.clone() }
    }
}

fn key(cwd: &str) -> String {
    cwd.replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

impl AgyAdapter {
    pub fn new(sink: EventSink, cache: PathBuf, mcp: Arc<McpCatalog>) -> Self {
        let cached = std::fs::read_to_string(&cache).ok().and_then(|s| serde_json::from_str(&s).ok());
        let file = cache.with_file_name("agy-sessions.json");
        let map = std::fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        let permissions = PermissionStore::open(cache.with_file_name("agy-permissions.json"));
        Self {
            permissions,
            mcp,
            sink,
            projects: Mutex::default(),
            sessions: Mutex::default(),
            defaults: tokio::sync::Mutex::new(cached),
            cache,
            saved: Arc::new(SavedStore { file, map: Mutex::new(map), restoring: Mutex::default() }),
        }
    }

    fn remember(&self, id: &str, cfg: &SessionConfig) {
        self.saved.update(|m| {
            m.insert(id.to_owned(), SavedConfig::from(cfg));
            true
        });
    }

    async fn restore(&self, adapter: &AcpAdapter, id: &str, mut cfg: SessionConfig) -> SessionConfig {
        let Some(saved) = self.saved.map.lock().unwrap().get(id).cloned() else { return cfg };
        let has = |list: &[Choice], v: &str| list.iter().any(|c| c.id == v);
        if let Some(p) = saved.mode.as_deref().filter(|m| matches!(*m, "accept-edits" | "auto")) {
            if cfg.permission.as_deref() == Some("default") {
                if let Ok(c) = adapter.set_permission(id, p).await {
                    cfg = c;
                    self.saved.update(|m| m.get_mut(id).map(|s| s.mode = Some("default".into())).is_some());
                }
            }
        }
        if let Some(m) = saved.model.filter(|m| cfg.model.as_ref() != Some(m) && has(&cfg.models, m)) {
            if let Ok(c) = adapter.set_model(id, &m).await {
                cfg = c;
            }
        }
        if let Some(e) = saved.effort.filter(|e| cfg.effort.as_ref() != Some(e) && has(&cfg.efforts, e)) {
            if let Ok(c) = adapter.set_effort(id, &e).await {
                cfg = c;
            }
        }
        if let Some(m) = saved.mode.filter(|m| cfg.mode.as_ref() != Some(m) && has(&cfg.modes, m)) {
            if let Ok(c) = adapter.set_mode(id, &m).await {
                cfg = c;
            }
        }
        cfg
    }

    fn spawn(&self, k: &str, cwd: &Path) -> Arc<AcpAdapter> {
        let sink = self.sink.clone();
        let saved = self.saved.clone();
        let prefix = format!("{k}|");
        let routed: EventSink = Arc::new(move |mut e| {
            if let AgentEvent::Config { config } = &e.event {
                if !saved.restoring.lock().unwrap().contains(&e.session_id) {
                    saved.update(|m| match m.get_mut(&e.session_id) {
                        Some(s) => {
                            *s = SavedConfig::from(config);
                            true
                        }
                        None => false,
                    });
                }
            }
            match &mut e.event {
                AgentEvent::Permission { request_id, .. }
                | AgentEvent::Question { request_id, .. }
                | AgentEvent::PlanApproval { request_id, .. }
                | AgentEvent::PermissionResolved { request_id } => request_id.insert_str(0, &prefix),
                _ => {}
            }
            sink(e);
        });
        Arc::new(
            AcpAdapter::new(Agy { cwd: cwd.to_owned() }, routed)
                .with_permissions(self.permissions.clone())
                .with_mcp(self.mcp.clone()),
        )
    }

    fn project(&self, cwd: &str) -> (String, Arc<AcpAdapter>) {
        let k = key(cwd);
        let mut projects = self.projects.lock().unwrap();
        let adapter = projects.entry(k.clone()).or_insert_with(|| self.spawn(&k, Path::new(cwd)));
        (k, adapter.clone())
    }

    fn by_key(&self, k: &str) -> Result<Arc<AcpAdapter>> {
        self.projects.lock().unwrap().get(k).cloned().ok_or_else(|| anyhow!("会话未加载"))
    }

    fn session(&self, id: &str) -> Result<Arc<AcpAdapter>> {
        let k = self.sessions.lock().unwrap().get(id).cloned().ok_or_else(|| anyhow!("会话未加载"))?;
        self.by_key(&k)
    }

    fn request(&self, request_id: &str) -> Result<(Arc<AcpAdapter>, String)> {
        let (k, id) = request_id.rsplit_once('|').ok_or_else(|| anyhow!("该请求已处理"))?;
        Ok((self.by_key(k)?, id.to_owned()))
    }

    fn store_defaults(&self, cfg: &SessionConfig) {
        if let Ok(text) = serde_json::to_string(cfg) {
            let _ = std::fs::write(&self.cache, text);
        }
    }

    /// Reads the default model and mode list from a throwaway session.
    async fn probe_defaults(&self) -> Result<SessionConfig> {
        let dir = std::env::temp_dir().join("dedsi-agy-probe");
        std::fs::create_dir_all(&dir)?;
        let cwd = dir.to_string_lossy().into_owned();
        let adapter = AcpAdapter::new(Agy { cwd: dir.clone() }, Arc::new(|_| {}));
        let result = async {
            let opened = adapter.create_session(&cwd, &cwd).await?;
            let _ = adapter.delete_session(&opened.id, &cwd).await;
            Ok(opened.config)
        }
        .await;
        adapter.shutdown();
        for _ in 0..10 {
            if std::fs::remove_dir(&dir).is_ok() || !dir.exists() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        }
        result
    }
}

#[async_trait]
impl AgentAdapter for AgyAdapter {
    async fn defaults(&self) -> Result<SessionConfig> {
        let mut guard = self.defaults.lock().await;
        let mut cfg = match guard.as_ref().filter(|c| !c.model_efforts.is_empty()) {
            Some(cfg) => cfg.clone(),
            None => {
                let cfg = self.probe_defaults().await?;
                self.store_defaults(&cfg);
                *guard = Some(cfg.clone());
                cfg
            }
        };
        let vendor = Agy { cwd: PathBuf::new() };
        cfg.permissions = vendor.permissions();
        cfg.permission = cfg.permissions.first().map(|c| c.id.clone());
        vendor.normalize(&mut cfg);
        cfg.prefer("gemini-4-neon", "medium", "default");
        Ok(cfg)
    }

    async fn list_sessions(&self, cwd: &str) -> Result<Vec<SessionSummary>> {
        self.project(cwd).1.list_sessions(cwd).await
    }

    async fn create_session(&self, cwd: &str, project: &str) -> Result<OpenedSession> {
        let (k, adapter) = self.project(cwd);
        let opened = adapter.create_session(cwd, project).await?;
        self.sessions.lock().unwrap().insert(opened.id.clone(), k);
        self.store_defaults(&opened.config);
        *self.defaults.lock().await = Some(opened.config.clone());
        Ok(opened)
    }

    async fn load_session(&self, id: &str, cwd: &str, project: &str) -> Result<OpenedSession> {
        check_id(id)?;
        let (k, adapter) = self.project(cwd);
        self.saved.restoring.lock().unwrap().insert(id.to_owned());
        let result = adapter.load_session(id, cwd, project).await;
        let result = match result {
            Ok(mut opened) => {
                self.sessions.lock().unwrap().insert(id.to_owned(), k);
                opened.config = self.restore(&adapter, id, opened.config).await;
                restore_images(&data_dir().join("brain").join(id), &mut opened.history);
                Ok(opened)
            }
            Err(e) => Err(e),
        };
        self.saved.restoring.lock().unwrap().remove(id);
        result
    }

    async fn prompt(&self, id: &str, text: String, images: Vec<ImageInput>) -> Result<Option<String>> {
        self.session(id)?.prompt(id, text, images).await
    }

    async fn cancel(&self, id: &str) -> Result<()> {
        self.session(id)?.cancel(id).await
    }

    async fn respond_permission(&self, request_id: &str, option_id: &str) -> Result<()> {
        let (adapter, id) = self.request(request_id)?;
        adapter.respond_permission(&id, option_id).await
    }

    async fn respond_interaction(&self, request_id: &str, reply: InteractionReply) -> Result<()> {
        let (adapter, id) = self.request(request_id)?;
        adapter.respond_interaction(&id, reply).await
    }

    async fn set_model(&self, id: &str, model: &str) -> Result<SessionConfig> {
        let cfg = self.session(id)?.set_model(id, model).await?;
        self.remember(id, &cfg);
        Ok(cfg)
    }

    async fn set_mode(&self, id: &str, mode: &str) -> Result<SessionConfig> {
        let cfg = self.session(id)?.set_mode(id, mode).await?;
        self.remember(id, &cfg);
        Ok(cfg)
    }

    async fn set_effort(&self, id: &str, effort: &str) -> Result<SessionConfig> {
        let cfg = self.session(id)?.set_effort(id, effort).await?;
        self.remember(id, &cfg);
        Ok(cfg)
    }

    async fn set_permission(&self, id: &str, permission: &str) -> Result<SessionConfig> {
        self.session(id)?.set_permission(id, permission).await
    }

    async fn rename_session(&self, id: &str, cwd: &str, title: &str) -> Result<()> {
        self.project(cwd).1.rename_session(id, cwd, title).await
    }

    async fn delete_session(&self, id: &str, cwd: &str) -> Result<()> {
        self.project(cwd).1.delete_session(id, cwd).await?;
        self.sessions.lock().unwrap().remove(id);
        self.saved.update(|m| m.remove(id).is_some());
        Ok(())
    }

    fn shutdown(&self) {
        for adapter in self.projects.lock().unwrap().values() {
            adapter.shutdown();
        }
    }
}
