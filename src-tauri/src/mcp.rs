use crate::agents::acp::home_dir;
use crate::storage::Storage;
use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

/// 默认连接器的固定名称，和本机 CLI 配置里的同名服务对应。
pub const BUILTIN_ID: &str = "my-work-todos";
/// MyWorkTodos 本机 MCP 地址，不能改。
pub const BUILTIN_URL: &str = "http://127.0.0.1:38765/mcp";
const STORE_KEY: &str = "mcp";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Pair {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct McpServer {
    pub id: String,
    /// 交给 Agent 的名称，必须唯一。
    pub name: String,
    /// 界面上显示的名称。
    pub title: String,
    #[serde(default)]
    pub builtin: bool,
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// 为空表示作用于全部项目。
    #[serde(default)]
    pub project_path: Option<String>,
    /// `http` 或 `stdio`。
    pub transport: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub headers: Vec<Pair>,
    #[serde(default)]
    pub command: Option<String>,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: Vec<Pair>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stored {
    #[serde(default)]
    servers: Vec<McpServer>,
    /// Antigravity 会忽略 disabled，关掉的条目先暂存在这里，重新打开时再写回。
    #[serde(default)]
    agy_held: HashMap<String, Value>,
    /// 记下 Grok 原来的 enabled，删除应用里的连接器时用来还原。
    #[serde(default)]
    grok_held: HashMap<String, bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpStatus {
    pub id: String,
    pub state: String,
    pub detail: String,
}

/// 应用级 MCP 列表。会话打开时从这里取当前项目可用的连接器。
pub struct McpCatalog {
    stored: Mutex<Stored>,
}

impl McpCatalog {
    /// 探测默认配置时使用，不注入任何连接器。
    pub fn inert() -> Self {
        Self { stored: Mutex::new(Stored::default()) }
    }

    /// 从本地库读取列表，并保证 MyWorkTodos 始终存在。
    pub fn load(storage: &Storage) -> Result<Self> {
        let mut stored = storage
            .get(STORE_KEY)?
            .and_then(|value| serde_json::from_value::<Stored>(value).ok())
            .unwrap_or_default();
        let before = stored.servers.clone();
        ensure_builtin(&mut stored.servers);
        if stored.servers != before || storage.get(STORE_KEY)?.is_none() {
            storage.set(STORE_KEY, &serde_json::to_value(&stored)?)?;
        }
        Ok(Self { stored: Mutex::new(stored) })
    }

    pub fn list(&self) -> Vec<McpServer> {
        self.stored.lock().unwrap().servers.clone()
    }

    /// 保存列表。MyWorkTodos 会被补回，并同步 Grok、Antigravity 配置里的同名服务。
    pub fn save(&self, storage: &Storage, servers: Vec<McpServer>) -> Result<Vec<McpServer>> {
        let mut next = normalize(servers)?;
        ensure_builtin(&mut next);
        let mut stored = self.stored.lock().unwrap();
        let previous = stored.servers.clone();
        sync_cli(&previous, &next, &mut stored)?;
        stored.servers = next.clone();
        storage.set(STORE_KEY, &serde_json::to_value(&*stored)?)?;
        Ok(next)
    }

    /// 本次会话要交给 ACP 的连接器。Agent 自己已经加载的同名或同地址服务不再重复注入。
    pub fn acp_servers(&self, agent: &str, project: &str, http: bool) -> Result<Vec<Value>> {
        let servers = self.stored.lock().unwrap().servers.clone();
        let owned = cli_owned(agent);
        let mut out = Vec::new();
        for server in servers.iter().filter(|server| applies(server, project) && server.enabled) {
            if owned.iter().any(|item| same_server(server, item)) {
                continue;
            }
            // Agent 没声明 HTTP 能力时，跳过 HTTP 连接器，避免会话创建失败。
            if server.transport == "http" && !http {
                continue;
            }
            out.push(acp_entry(server)?);
        }
        Ok(out)
    }

    /// 给当前 Codex 会话的覆盖配置。停用或不属于这个项目的连接器只在本会话关闭，不改全局配置。
    pub fn codex_config(&self, project: &str) -> Value {
        let servers = self.stored.lock().unwrap().servers.clone();
        let mut config = Map::new();
        for server in &servers {
            let key = format!("mcp_servers.{}", server.name);
            if applies(server, project) && server.enabled {
                if let Ok(value) = codex_entry(server) {
                    config.insert(key, value);
                }
            } else {
                // Codex 在检查 enabled 之前就会解析连接方式。停用时只保留必要字段。
                let entry = if server.transport == "http" {
                    json!({ "enabled": false, "url": server.url })
                } else {
                    json!({ "enabled": false, "command": server.command })
                };
                config.insert(key, entry);
            }
        }
        Value::Object(config)
    }
}

/// 默认的 MyWorkTodos 连接器，地址固定，不能删除。
pub fn builtin() -> McpServer {
    McpServer {
        id: BUILTIN_ID.into(),
        name: BUILTIN_ID.into(),
        title: "MyWorkTodos".into(),
        builtin: true,
        enabled: true,
        project_path: None,
        transport: "http".into(),
        url: Some(BUILTIN_URL.into()),
        headers: Vec::new(),
        command: None,
        args: Vec::new(),
        env: Vec::new(),
    }
}

/// 保证列表里始终有 MyWorkTodos，并把它的地址锁回默认值。
fn ensure_builtin(servers: &mut Vec<McpServer>) {
    if let Some(existing) = servers.iter_mut().find(|server| server.id == BUILTIN_ID || server.name == BUILTIN_ID) {
        existing.id = BUILTIN_ID.into();
        existing.name = BUILTIN_ID.into();
        existing.title = "MyWorkTodos".into();
        existing.builtin = true;
        existing.transport = "http".into();
        existing.url = Some(BUILTIN_URL.into());
        existing.command = None;
        existing.args.clear();
        existing.env.clear();
        existing.headers.clear();
    } else {
        servers.insert(0, builtin());
    }
    servers.sort_by_key(|server| !server.builtin);
}

/// 校验并整理用户提交的列表。默认连接器只保留开关和作用范围。
fn normalize(servers: Vec<McpServer>) -> Result<Vec<McpServer>> {
    let mut out = Vec::new();
    let mut names = std::collections::HashSet::new();
    for mut server in servers {
        server.name = server.name.trim().to_owned();
        server.title = server.title.trim().to_owned();
        if server.title.is_empty() {
            server.title = server.name.clone();
        }
        if server.id == BUILTIN_ID || server.name == BUILTIN_ID || server.builtin {
            let enabled = server.enabled;
            let project = clean_project(server.project_path);
            server = builtin();
            server.enabled = enabled;
            server.project_path = project;
        } else {
            if !valid_name(&server.name) {
                bail!("名称只能包含字母、数字、短横线和下划线");
            }
            server.id = if server.id.trim().is_empty() { server.name.clone() } else { server.id.trim().to_owned() };
            server.builtin = false;
            server.project_path = clean_project(server.project_path);
            server.headers = clean_pairs(server.headers);
            server.env = clean_pairs(server.env);
            server.args = server.args.into_iter().map(|arg| arg.trim().to_owned()).filter(|arg| !arg.is_empty()).collect();
            match server.transport.as_str() {
                "http" => {
                    let url = server.url.unwrap_or_default().trim().to_owned();
                    if !(url.starts_with("http://") || url.starts_with("https://")) {
                        bail!("{} 的地址需要以 http:// 或 https:// 开头", server.title);
                    }
                    server.url = Some(url);
                    server.command = None;
                    server.args.clear();
                    server.env.clear();
                }
                "stdio" => {
                    let command = server.command.unwrap_or_default().trim().to_owned();
                    if command.is_empty() {
                        bail!("{} 需要填写启动命令", server.title);
                    }
                    server.command = Some(command);
                    server.url = None;
                    server.headers.clear();
                }
                _ => bail!("{} 的连接方式无效", server.title),
            }
        }
        if !names.insert(server.name.to_ascii_lowercase()) {
            bail!("连接器名称重复：{}", server.name);
        }
        out.push(server);
    }
    Ok(out)
}

fn clean_project(path: Option<String>) -> Option<String> {
    path.map(|value| crate::native_separators(value.trim())).filter(|value| !value.is_empty())
}

fn clean_pairs(pairs: Vec<Pair>) -> Vec<Pair> {
    pairs
        .into_iter()
        .filter_map(|pair| {
            let name = pair.name.trim().to_owned();
            if name.is_empty() {
                None
            } else {
                Some(Pair { name, value: pair.value })
            }
        })
        .collect()
}

fn valid_name(name: &str) -> bool {
    !name.is_empty() && name.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
}

/// 判断连接器是否作用于当前项目。
pub fn applies(server: &McpServer, project: &str) -> bool {
    match server.project_path.as_deref() {
        None => true,
        Some(path) => same_path(path, project),
    }
}

fn same_path(left: &str, right: &str) -> bool {
    left.replace('/', "\\").trim_end_matches('\\').eq_ignore_ascii_case(right.replace('/', "\\").trim_end_matches('\\'))
}

struct Owned {
    name: String,
    url: Option<String>,
}

fn same_server(server: &McpServer, owned: &Owned) -> bool {
    if server.name.eq_ignore_ascii_case(&owned.name) {
        return true;
    }
    match (server.url.as_deref(), owned.url.as_deref()) {
        (Some(left), Some(right)) => left.trim_end_matches('/').eq_ignore_ascii_case(right.trim_end_matches('/')),
        _ => false,
    }
}

/// 读取 Agent 自己配置里已经启用的服务，用来避免重复注入。
fn cli_owned(agent: &str) -> Vec<Owned> {
    match agent {
        "grok" => grok_owned(),
        "agy" => agy_owned(),
        _ => Vec::new(),
    }
}

fn grok_config_path() -> PathBuf {
    std::env::var_os("GROK_HOME").map(PathBuf::from).unwrap_or_else(|| home_dir().join(".grok")).join("config.toml")
}

fn agy_config_path() -> PathBuf {
    home_dir().join(".gemini").join("config").join("mcp_config.json")
}

fn grok_owned() -> Vec<Owned> {
    let Ok(text) = std::fs::read_to_string(grok_config_path()) else { return Vec::new() };
    grok_sections(&text)
        .into_iter()
        .filter(|section| section.enabled)
        .map(|section| Owned { name: section.name, url: section.url })
        .collect()
}

/// Antigravity 当前仍会加载配置里的服务，所以这里不过滤 disabled。
fn agy_owned() -> Vec<Owned> {
    let Ok(text) = std::fs::read_to_string(agy_config_path()) else { return Vec::new() };
    let Ok(value) = serde_json::from_str::<Value>(&text) else { return Vec::new() };
    value["mcpServers"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(name, entry)| Owned {
            name: name.clone(),
            url: entry["serverUrl"].as_str().or_else(|| entry["url"].as_str()).map(str::to_owned),
        })
        .collect()
}

struct GrokSection {
    name: String,
    enabled: bool,
    url: Option<String>,
}

fn grok_sections(text: &str) -> Vec<GrokSection> {
    let mut sections = Vec::new();
    let mut current: Option<GrokSection> = None;
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            if let Some(section) = current.take() {
                sections.push(section);
            }
            if let Some(name) = trimmed.strip_prefix("[mcp_servers.").and_then(|rest| rest.strip_suffix(']')) {
                if !name.contains('.') {
                    current = Some(GrokSection { name: name.to_owned(), enabled: true, url: None });
                }
            }
            continue;
        }
        let Some(section) = current.as_mut() else { continue };
        if let Some(value) = trimmed.strip_prefix("enabled") {
            section.enabled = !value.contains("false");
        } else if let Some(value) = trimmed.strip_prefix("url") {
            section.url = quoted(value);
        }
    }
    if let Some(section) = current {
        sections.push(section);
    }
    sections
}

fn quoted(value: &str) -> Option<String> {
    let value = value.trim().trim_start_matches('=').trim();
    let value = value.trim_matches('"').trim_matches('\'').trim();
    (!value.is_empty()).then(|| value.to_owned())
}

/// 转成 ACP 的 mcpServers 条目。stdio 使用协议 v1 的无 type 写法。
fn acp_entry(server: &McpServer) -> Result<Value> {
    if server.transport == "http" {
        let headers: Vec<Value> = server.headers.iter().map(|pair| json!({"name": pair.name, "value": pair.value})).collect();
        return Ok(json!({
            "type": "http",
            "name": server.name,
            "url": server.url.clone().unwrap_or_default(),
            "headers": headers,
        }));
    }
    let command = resolve_command(server.command.as_deref().unwrap_or(""))?;
    let env: Vec<Value> = server.env.iter().map(|pair| json!({"name": pair.name, "value": pair.value})).collect();
    Ok(json!({
        "name": server.name,
        "command": command,
        "args": server.args,
        "env": env,
    }))
}

fn codex_entry(server: &McpServer) -> Result<Value> {
    if server.transport == "http" {
        let mut headers = Map::new();
        for pair in &server.headers {
            headers.insert(pair.name.clone(), json!(pair.value));
        }
        let mut entry = json!({
            "url": server.url.clone().unwrap_or_default(),
            "enabled": true,
        });
        if !headers.is_empty() {
            entry["http_headers"] = Value::Object(headers);
        }
        return Ok(entry);
    }
    let command = server.command.clone().unwrap_or_default();
    let mut env = Map::new();
    for pair in &server.env {
        env.insert(pair.name.clone(), json!(pair.value));
    }
    let mut entry = json!({
        "command": command,
        "args": server.args,
        "enabled": true,
    });
    if !env.is_empty() {
        entry["env"] = Value::Object(env);
    }
    Ok(entry)
}

/// ACP 要求 stdio 命令是绝对路径，相对命令按 PATH 解析。
fn resolve_command(command: &str) -> Result<String> {
    let path = Path::new(command);
    if path.is_absolute() {
        if path.is_file() {
            return Ok(command.to_owned());
        }
        bail!("找不到 MCP 程序：{command}");
    }
    let mut names = vec![command.to_owned()];
    if cfg!(windows) && path.extension().is_none() {
        names.push(format!("{command}.exe"));
        names.push(format!("{command}.cmd"));
        names.push(format!("{command}.bat"));
    }
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            for name in &names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Ok(candidate.to_string_lossy().into_owned());
                }
            }
        }
    }
    bail!("找不到 MCP 程序：{command}");
}

/// 保存后同步 CLI 配置。只有“启用且作用于全部项目”的连接器才继续留在全局配置里。
fn sync_cli(previous: &[McpServer], next: &[McpServer], stored: &mut Stored) -> Result<()> {
    let next_names: std::collections::HashSet<_> = next.iter().map(|server| server.name.to_ascii_lowercase()).collect();
    for old in previous {
        if !next_names.contains(&old.name.to_ascii_lowercase()) {
            restore_removed(&old.name, stored)?;
        }
    }
    for server in next {
        let global = server.enabled && server.project_path.is_none();
        sync_grok(server, global, stored)?;
        sync_agy(server, global, stored)?;
    }
    Ok(())
}

/// 删除应用里的连接器后，把之前改过的 CLI 配置还原回去。
fn restore_removed(name: &str, stored: &mut Stored) -> Result<()> {
    if let Some(enabled) = stored.grok_held.remove(&name.to_ascii_lowercase()) {
        let _ = write_grok_enabled(name, enabled);
    }
    if let Some(entry) = stored.agy_held.remove(&name.to_ascii_lowercase()) {
        write_agy_entry(name, Some(entry))?;
    }
    Ok(())
}

fn sync_grok(server: &McpServer, global: bool, stored: &mut Stored) -> Result<()> {
    let path = grok_config_path();
    let Ok(text) = std::fs::read_to_string(&path) else { return Ok(()) };
    let Some(section) = grok_sections(&text).into_iter().find(|section| section.name.eq_ignore_ascii_case(&server.name)) else {
        return Ok(());
    };
    let key = server.name.to_ascii_lowercase();
    stored.grok_held.entry(key).or_insert(section.enabled);
    write_grok_enabled(&server.name, global)
}

fn write_grok_enabled(name: &str, enabled: bool) -> Result<()> {
    let path = grok_config_path();
    let Ok(text) = std::fs::read_to_string(&path) else { return Ok(()) };
    let Some(updated) = set_grok_enabled(&text, name, enabled) else { return Ok(()) };
    if updated != text {
        std::fs::write(path, updated)?;
    }
    Ok(())
}

fn set_grok_enabled(text: &str, name: &str, enabled: bool) -> Option<String> {
    let header = format!("[mcp_servers.{name}]");
    let mut lines: Vec<String> = text.lines().map(str::to_owned).collect();
    let start = lines.iter().position(|line| line.trim().eq_ignore_ascii_case(&header))?;
    let end = lines
        .iter()
        .enumerate()
        .skip(start + 1)
        .find(|(_, line)| line.trim().starts_with('['))
        .map(|(index, _)| index)
        .unwrap_or(lines.len());
    let value = if enabled { "enabled = true" } else { "enabled = false" };
    if let Some(index) = lines[start + 1..end].iter().position(|line| line.trim().starts_with("enabled")) {
        lines[start + 1 + index] = value.into();
    } else {
        lines.insert(start + 1, value.into());
    }
    let mut out = lines.join("\n");
    if text.ends_with('\n') {
        out.push('\n');
    }
    Some(out)
}

/// Antigravity 不认 disabled，停用或限定项目时先从配置里拿掉，恢复时再写回。
fn sync_agy(server: &McpServer, global: bool, stored: &mut Stored) -> Result<()> {
    let key = server.name.to_ascii_lowercase();
    if global {
        if let Some(entry) = stored.agy_held.remove(&key) {
            write_agy_entry(&server.name, Some(entry))?;
        } else if server.builtin && agy_entry(&server.name).is_none() {
            write_agy_entry(
                &server.name,
                Some(json!({ "serverUrl": BUILTIN_URL })),
            )?;
        }
        return Ok(());
    }
    if let Some(entry) = agy_entry(&server.name) {
        stored.agy_held.entry(key).or_insert(entry);
        write_agy_entry(&server.name, None)?;
    }
    Ok(())
}

fn agy_entry(name: &str) -> Option<Value> {
    let text = std::fs::read_to_string(agy_config_path()).ok()?;
    let value: Value = serde_json::from_str(&text).ok()?;
    value["mcpServers"].get(name).cloned().or_else(|| {
        value["mcpServers"].as_object()?.iter().find(|(key, _)| key.eq_ignore_ascii_case(name)).map(|(_, entry)| entry.clone())
    })
}

fn write_agy_entry(name: &str, entry: Option<Value>) -> Result<()> {
    let path = agy_config_path();
    let mut value = std::fs::read_to_string(&path)
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
        .unwrap_or_else(|| json!({ "mcpServers": {} }));
    if !value["mcpServers"].is_object() {
        value["mcpServers"] = json!({});
    }
    let servers = value["mcpServers"].as_object_mut().unwrap();
    let existing = servers.keys().find(|key| key.eq_ignore_ascii_case(name)).cloned();
    if let Some(existing) = existing {
        servers.remove(&existing);
    }
    if let Some(entry) = entry {
        servers.insert(name.to_owned(), entry);
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(path, serde_json::to_string_pretty(&value)? + "\n")?;
    Ok(())
}

/// 检查 HTTP 连接器是否在线。本地进程要等会话打开时才启动。
pub async fn probe(servers: &[McpServer]) -> Vec<McpStatus> {
    let mut out = Vec::new();
    for server in servers {
        if server.transport != "http" {
            out.push(McpStatus { id: server.id.clone(), state: "idle".into(), detail: "打开会话时启动".into() });
            continue;
        }
        let url = server.url.clone().unwrap_or_default();
        out.push(probe_http(server, &url).await);
    }
    out
}

async fn probe_http(server: &McpServer, url: &str) -> McpStatus {
    let client = match reqwest::Client::builder().timeout(Duration::from_secs(2)).build() {
        Ok(client) => client,
        Err(err) => {
            return McpStatus { id: server.id.clone(), state: "error".into(), detail: err.to_string() };
        }
    };
    let mut request = client
        .post(url)
        .header("Accept", "application/json, text/event-stream")
        .json(&json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": { "name": "DedsiAiCodingDesktop", "version": env!("CARGO_PKG_VERSION") }
            }
        }));
    for header in &server.headers {
        request = request.header(&header.name, &header.value);
    }
    match request.send().await {
        Ok(response) if response.status().is_success() => {
            let body = response.text().await.unwrap_or_default();
            if body.contains("\"result\"") || body.contains("serverInfo") {
                McpStatus { id: server.id.clone(), state: "connected".into(), detail: "已连接".into() }
            } else {
                McpStatus { id: server.id.clone(), state: "error".into(), detail: "服务有响应，但不是可用的 MCP".into() }
            }
        }
        Ok(response) => McpStatus {
            id: server.id.clone(),
            state: "error".into(),
            detail: format!("连接失败（{}）", response.status().as_u16()),
        },
        // 应用没开和 MCP 开关没打开时，端口都不会监听，这里只能合成一条提示。
        Err(_) if server.builtin => McpStatus {
            id: server.id.clone(),
            state: "offline".into(),
            detail: "未连接。请确认 MyWorkTodos 已打开，并且 MCP 已开启。".into(),
        },
        Err(_) => McpStatus { id: server.id.clone(), state: "offline".into(), detail: "无法连接".into() },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_cannot_be_dropped_or_retargeted() {
        let mut servers = vec![McpServer {
            id: "other".into(),
            name: "other".into(),
            title: "Other".into(),
            builtin: false,
            enabled: true,
            project_path: None,
            transport: "http".into(),
            url: Some("http://127.0.0.1:9/mcp".into()),
            headers: vec![],
            command: None,
            args: vec![],
            env: vec![],
        }];
        ensure_builtin(&mut servers);
        assert_eq!(servers[0].id, BUILTIN_ID);
        let saved = normalize(vec![McpServer {
            enabled: false,
            url: Some("http://example.com".into()),
            ..builtin()
        }])
        .unwrap();
        assert_eq!(saved[0].url.as_deref(), Some(BUILTIN_URL));
        assert!(!saved[0].enabled);
        assert!(saved[0].builtin);
    }

    #[test]
    fn scope_limits_a_project() {
        let mut server = builtin();
        server.project_path = Some(r"C:\Codeing\DedsiAiDesktop".into());
        assert!(applies(&server, r"C:\Codeing\DedsiAiDesktop"));
        assert!(!applies(&server, r"C:\Codeing\Other"));
        server.project_path = None;
        assert!(applies(&server, r"C:\Codeing\Other"));
    }

    #[test]
    fn grok_enabled_flag_is_rewritten_in_place() {
        let text = "[cli]\nchannel = \"unified\"\n\n[mcp_servers.my-work-todos]\nurl = \"http://127.0.0.1:38765/mcp\"\nenabled = true\n";
        let off = set_grok_enabled(text, "my-work-todos", false).unwrap();
        assert!(off.contains("enabled = false"));
        assert!(off.contains("url = \"http://127.0.0.1:38765/mcp\""));
        let on = set_grok_enabled(&off, "my-work-todos", true).unwrap();
        assert!(on.contains("enabled = true"));
    }

    #[test]
    fn codex_override_disables_servers_outside_the_project() {
        let catalog = McpCatalog { stored: Mutex::new(Stored { servers: vec![builtin()], ..Stored::default() }) };
        let mut scoped = builtin();
        scoped.enabled = true;
        scoped.project_path = Some(r"C:\Work\A".into());
        *catalog.stored.lock().unwrap() = Stored { servers: vec![scoped], ..Stored::default() };
        let yes = catalog.codex_config(r"C:\Work\A");
        assert_eq!(yes["mcp_servers.my-work-todos"]["enabled"], true);
        let no = catalog.codex_config(r"C:\Work\B");
        assert_eq!(no["mcp_servers.my-work-todos"], json!({
            "enabled": false, "url": BUILTIN_URL
        }));
    }

    #[test]
    fn codex_disabled_stdio_keeps_command() {
        let mut server = builtin();
        server.builtin = false;
        server.name = "local".into();
        server.enabled = false;
        server.transport = "stdio".into();
        server.url = None;
        server.command = Some("node".into());
        server.args = vec!["server.js".into()];
        let catalog = McpCatalog {
            stored: Mutex::new(Stored { servers: vec![server], ..Stored::default() }),
        };
        assert_eq!(catalog.codex_config("")["mcp_servers.local"], json!({
            "enabled": false, "command": "node"
        }));
    }
}
