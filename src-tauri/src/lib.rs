mod agents;
mod quota;
mod storage;
mod tray;

use agents::acp::AcpAdapter;
use agents::*;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use storage::{Project, Storage};
use tauri::{Emitter, Manager, RunEvent, State};

struct AppState {
    storage: Storage,
    agents: HashMap<String, Arc<dyn AgentAdapter>>,
}

impl AppState {
    fn agent(&self, id: &str) -> Result<Arc<dyn AgentAdapter>, String> {
        self.agents.get(id).cloned().ok_or_else(|| format!("暂不支持 {id}"))
    }
}

type CmdResult<T> = Result<T, String>;

fn err(e: anyhow::Error) -> String {
    e.to_string()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Bootstrap {
    workspace: Option<Value>,
    projects: Vec<Project>,
    available: Vec<String>,
}

#[tauri::command]
fn bootstrap(state: State<AppState>) -> CmdResult<Bootstrap> {
    Ok(Bootstrap {
        workspace: state.storage.get("workspace").map_err(err)?,
        projects: state.storage.projects().map_err(err)?,
        available: state.agents.keys().cloned().collect(),
    })
}

#[tauri::command]
fn save_workspace(state: State<AppState>, workspace: Value) -> CmdResult<()> {
    state.storage.set("workspace", &workspace).map_err(err)
}

#[tauri::command]
fn add_project(state: State<AppState>, path: String) -> CmdResult<Project> {
    let trimmed = path.trim().trim_matches('"');
    let mut clean = trimmed.replace('/', "\\");
    while clean.len() > 3 && clean.ends_with('\\') {
        clean.pop();
    }
    let p = Path::new(&clean);
    if !p.is_absolute() || !p.is_dir() {
        return Err(format!("目录不存在：{clean}"));
    }
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| clean.clone());
    let existing = state.storage.projects().map_err(err)?;
    let project = existing
        .into_iter()
        .find(|x| x.path.eq_ignore_ascii_case(&clean))
        .unwrap_or(Project { path: clean, name });
    state.storage.touch_project(&project).map_err(err)?;
    Ok(project)
}

#[tauri::command]
async fn agent_defaults(state: State<'_, AppState>, agent: String) -> CmdResult<SessionConfig> {
    state.agent(&agent)?.defaults().await.map_err(err)
}

#[tauri::command]
async fn list_sessions(state: State<'_, AppState>, agent: String, cwd: String) -> CmdResult<Vec<SessionSummary>> {
    state.agent(&agent)?.list_sessions(&cwd).await.map_err(err)
}

#[tauri::command]
async fn create_session(state: State<'_, AppState>, agent: String, cwd: String) -> CmdResult<OpenedSession> {
    state.agent(&agent)?.create_session(&cwd).await.map_err(err)
}

#[tauri::command]
async fn load_session(state: State<'_, AppState>, agent: String, id: String, cwd: String) -> CmdResult<OpenedSession> {
    state.agent(&agent)?.load_session(&id, &cwd).await.map_err(err)
}

#[tauri::command]
async fn send_prompt(
    state: State<'_, AppState>,
    agent: String,
    id: String,
    text: String,
    images: Vec<ImageInput>,
) -> CmdResult<()> {
    state.agent(&agent)?.prompt(&id, text, images).await.map_err(err)
}

#[tauri::command]
async fn cancel_prompt(state: State<'_, AppState>, agent: String, id: String) -> CmdResult<()> {
    state.agent(&agent)?.cancel(&id).await.map_err(err)
}

#[tauri::command]
async fn respond_permission(
    state: State<'_, AppState>,
    agent: String,
    request_id: String,
    option_id: String,
) -> CmdResult<()> {
    state.agent(&agent)?.respond_permission(&request_id, &option_id).await.map_err(err)
}

#[tauri::command]
async fn respond_interaction(
    state: State<'_, AppState>,
    agent: String,
    request_id: String,
    reply: InteractionReply,
) -> CmdResult<()> {
    state.agent(&agent)?.respond_interaction(&request_id, reply).await.map_err(err)
}

#[tauri::command]
async fn set_model(state: State<'_, AppState>, agent: String, id: String, model: String) -> CmdResult<SessionConfig> {
    state.agent(&agent)?.set_model(&id, &model).await.map_err(err)
}

#[tauri::command]
async fn set_mode(state: State<'_, AppState>, agent: String, id: String, mode: String) -> CmdResult<SessionConfig> {
    state.agent(&agent)?.set_mode(&id, &mode).await.map_err(err)
}

#[tauri::command]
async fn set_effort(state: State<'_, AppState>, agent: String, id: String, effort: String) -> CmdResult<SessionConfig> {
    state.agent(&agent)?.set_effort(&id, &effort).await.map_err(err)
}

#[tauri::command]
async fn set_permission(
    state: State<'_, AppState>,
    agent: String,
    id: String,
    permission: String,
) -> CmdResult<SessionConfig> {
    state.agent(&agent)?.set_permission(&id, &permission).await.map_err(err)
}

#[tauri::command]
async fn rename_session(
    state: State<'_, AppState>,
    agent: String,
    id: String,
    cwd: String,
    title: String,
) -> CmdResult<()> {
    state.agent(&agent)?.rename_session(&id, &cwd, &title).await.map_err(err)
}

#[tauri::command]
async fn delete_session(state: State<'_, AppState>, agent: String, id: String, cwd: String) -> CmdResult<()> {
    state.agent(&agent)?.delete_session(&id, &cwd).await.map_err(err)
}

#[tauri::command]
async fn agent_quota(agent: String) -> quota::Quota {
    quota::fetch(&agent).await
}

#[tauri::command]
fn open_link(url: String) -> CmdResult<()> {
    let parsed = tauri::Url::parse(&url).map_err(|e| e.to_string())?;
    if parsed.scheme() == "file" {
        if parsed.host_str().is_some_and(|h| !h.is_empty() && h != "localhost") {
            return Err("只能打开本地文件".into());
        }
        let path = parsed.to_file_path().map_err(|_| "无效的文件路径".to_string())?;
        if !path.exists() {
            return Err(format!("文件不存在：{}", path.display()));
        }
        // Reveal in Explorer instead of executing arbitrary files.
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            std::process::Command::new("explorer")
                .raw_arg(format!("/select,\"{}\"", path.display()))
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("只能打开网页链接".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", parsed.as_str()])
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(windows)]
fn disable_webview_menu(app: &tauri::App) {
    let Some(window) = app.get_webview_window("main") else { return };
    let _ = window.with_webview(|webview| unsafe {
        let Ok(core) = webview.controller().CoreWebView2() else { return };
        let Ok(settings) = core.Settings() else { return };
        let _ = settings.SetAreDefaultContextMenusEnabled(false);
        if !cfg!(debug_assertions) {
            let _ = settings.SetAreDevToolsEnabled(false);
        }
    });
}

#[cfg(not(windows))]
fn disable_webview_menu(_app: &tauri::App) {}

/// Windows drops toasts unless the app identity is registered for this user.
#[cfg(windows)]
fn register_toast_identity(app: &tauri::App) {
    use std::os::windows::ffi::OsStrExt;
    let id = app.config().identifier.clone();
    let name = app.config().product_name.clone().unwrap_or_else(|| "DedsiAiDesktop".into());
    let wide: Vec<u16> = std::ffi::OsStr::new(&id).encode_wide().chain(std::iter::once(0)).collect();
    unsafe {
        let _ = SetCurrentProcessExplicitAppUserModelID(wide.as_ptr());
    }
    if let Ok((key, _)) = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
        .create_subkey(format!(r"Software\Classes\AppUserModelId\{id}"))
    {
        let _ = key.set_value("DisplayName", &name);
    }
}

#[cfg(windows)]
#[link(name = "shell32")]
unsafe extern "system" {
    fn SetCurrentProcessExplicitAppUserModelID(app_id: *const u16) -> i32;
}

#[cfg(not(windows))]
fn register_toast_identity(_app: &tauri::App) {}

#[tauri::command]
fn reveal_main(app: tauri::AppHandle) {
    tray::show_main(&app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| tray::show_main(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let dir = match std::env::var_os("DEDSI_DATA_DIR") {
                Some(d) => d.into(),
                None => app.path().app_data_dir()?,
            };
            let storage = Storage::open(&dir.join("dedsi.db"))?;

            let handle = app.handle().clone();
            let sink: EventSink = Arc::new(move |event| {
                let _ = handle.emit("agent-event", event);
            });
            let mut agents: HashMap<String, Arc<dyn AgentAdapter>> = HashMap::new();
            if agents::grok::find_executable().is_some() {
                let prefs = agents::acp::PermissionStore::open(dir.join("grok-permissions.json"));
                agents.insert(
                    "grok".into(),
                    Arc::new(AcpAdapter::new(agents::grok::Grok, sink.clone()).with_permissions(prefs)),
                );
            }
            if agents::agy::find_executable().is_some() {
                agents.insert("agy".into(), Arc::new(agents::agy::AgyAdapter::new(sink.clone(), dir.join("agy-defaults.json"))));
            }
            if agents::codex::find_executable().is_some() {
                agents.insert("codex".into(), Arc::new(agents::codex::CodexAdapter::new(sink)));
            }
            app.manage(AppState { storage, agents });
            tray::setup(app)?;
            disable_webview_menu(app);
            register_toast_identity(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            bootstrap,
            save_workspace,
            add_project,
            agent_defaults,
            list_sessions,
            create_session,
            load_session,
            send_prompt,
            cancel_prompt,
            respond_permission,
            respond_interaction,
            set_model,
            set_mode,
            set_effort,
            set_permission,
            rename_session,
            delete_session,
            agent_quota,
            open_link,
            reveal_main
        ])
        .build(tauri::generate_context!())
        .expect("failed to build DedsiAiDesktop")
        .run(|app, event| {
            match event {
                RunEvent::WindowEvent { label, event: tauri::WindowEvent::CloseRequested { api, .. }, .. } => {
                    if let Some(window) = app.get_webview_window(&label) {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
                RunEvent::WindowEvent { event: tauri::WindowEvent::Destroyed, .. } => {
                    for agent in app.state::<AppState>().agents.values() {
                        agent.shutdown();
                    }
                    app.exit(0);
                }
                RunEvent::Exit => {
                    for agent in app.state::<AppState>().agents.values() {
                        agent.shutdown();
                    }
                    drop(app.remove_tray_by_id(tray::TRAY_ID));
                    app.cleanup_before_exit();
                    std::process::exit(0);
                }
                _ => {}
            }
        });
}
