use super::acp::{apply_models, home_dir, AcpVendor, Interaction};
use super::jsonrpc::{hidden_command, RpcClient};
use super::{AgentEvent, Choice, InteractionReply, Question, QuestionOption, SessionConfig};
use anyhow::{anyhow, bail, Result};
use async_trait::async_trait;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

pub struct Grok;

fn grok_home() -> PathBuf {
    std::env::var_os("GROK_HOME").map(PathBuf::from).unwrap_or_else(|| home_dir().join(".grok"))
}

pub fn find_executable() -> Option<PathBuf> {
    let name = if cfg!(windows) { "grok.exe" } else { "grok" };
    let bundled = grok_home().join("bin").join(name);
    if bundled.is_file() {
        return Some(bundled);
    }
    std::env::split_paths(&std::env::var_os("PATH")?)
        .map(|d| d.join(name))
        .find(|p| p.is_file())
}

fn check(res: Value) -> Result<()> {
    let body = if res["result"].is_object() { &res["result"] } else { &res };
    if body["success"] == false {
        bail!("{}", body["error"].as_str().unwrap_or("操作失败"));
    }
    Ok(())
}

#[async_trait]
impl AcpVendor for Grok {
    fn agent(&self) -> &'static str {
        "grok"
    }

    fn command(&self) -> Result<(PathBuf, Vec<String>)> {
        let exe = find_executable().ok_or_else(|| anyhow!("未找到 Grok Build CLI"))?;
        Ok((exe, vec!["agent".into(), "stdio".into()]))
    }

    fn default_config(&self, init: &Value) -> SessionConfig {
        let mut cfg = SessionConfig::default();
        let state = &init["_meta"]["modelState"];
        apply_models(&mut cfg, state);
        for m in state["availableModels"].as_array().into_iter().flatten() {
            let Some(id) = m["modelId"].as_str() else { continue };
            let efforts = m["_meta"]["reasoningEfforts"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|e| {
                    let v = e["value"].as_str()?;
                    Some(Choice::new(v, e["label"].as_str().unwrap_or(v)))
                })
                .collect();
            cfg.model_efforts.insert(id.to_owned(), efforts);
        }
        cfg.modes = [("default", "Agent"), ("plan", "Plan"), ("ask", "Ask")]
            .into_iter()
            .map(|(id, name)| Choice::new(id, name))
            .collect();
        cfg.prefer("default", "medium", "default");
        cfg
    }

    fn permissions(&self) -> Vec<Choice> {
        vec![
            Choice::described("ask", "请求审查", "每次修改文件或执行命令前询问"),
            Choice::described("auto", "自动审查", "安全检查通过的操作自动执行，其余拦截或询问"),
            Choice::described("always-approve", "始终允许", "自动批准所有工具调用"),
        ]
    }

    fn open_meta(&self, permission: &str) -> Option<Value> {
        Some(json!({"yoloMode": permission == "always-approve", "autoMode": permission == "auto"}))
    }

    async fn set_permission(&self, rpc: &RpcClient, id: &str, _cfg: &SessionConfig, permission: &str) -> Result<()> {
        rpc.notify(
            "_x.ai/yolo_mode_changed",
            json!({
                "sessionId": id,
                "yolo_mode": permission == "always-approve",
                "auto_mode": permission == "auto",
                "permission_mode": permission,
            }),
        )
    }

    async fn rename(&self, rpc: &RpcClient, id: &str, cwd: &str, title: &str) -> Result<()> {
        check(rpc.request("_x.ai/session/rename", json!({"sessionId": id, "cwd": cwd, "title": title})).await?)
    }

    async fn delete(&self, rpc: &RpcClient, id: &str, cwd: &str) -> Result<()> {
        let assets = session_assets(&grok_home(), id);
        let res = rpc.request("_x.ai/session/delete", json!({"sessionId": id, "cwd": cwd})).await;
        if let Err(err) = res.and_then(check) {
            let exe = find_executable().ok_or(err)?;
            let out = hidden_command(&exe).args(["sessions", "delete", id]).output().await?;
            if !out.status.success() {
                bail!("删除会话失败: {}", String::from_utf8_lossy(&out.stderr).trim());
            }
        }
        purge_leftovers(&grok_home(), id);
        purge_assets(assets);
        Ok(())
    }

    fn interaction(&self, method: &str, params: &Value) -> Option<Interaction> {
        let session_id = params["sessionId"].as_str()?.to_owned();
        let tool_call_id = params["toolCallId"].as_str().map(str::to_owned);
        let text = |v: &Value| v.as_str().unwrap_or_default().to_owned();
        match method {
            "x.ai/ask_user_question" => {
                let questions: Vec<Question> = params["questions"]
                    .as_array()?
                    .iter()
                    .map(|q| Question {
                        question: text(&q["question"]),
                        multi_select: q["multiSelect"].as_bool().unwrap_or(false),
                        options: q["options"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .map(|o| QuestionOption { label: text(&o["label"]), description: text(&o["description"]) })
                            .collect(),
                    })
                    .collect();
                Some(Interaction {
                    session_id,
                    tool_call_id,
                    event: Box::new(move |request_id| AgentEvent::Question { request_id, questions }),
                    reply: Box::new(|reply| match reply {
                        Some(InteractionReply::Answers { answers }) => json!({"outcome": "accepted", "answers": answers}),
                        _ => json!({"outcome": "cancelled"}),
                    }),
                })
            }
            "x.ai/exit_plan_mode" => {
                let (title, content) = split_plan(params["planContent"].as_str().unwrap_or_default());
                Some(Interaction {
                    session_id,
                    tool_call_id,
                    event: Box::new(move |request_id| AgentEvent::PlanApproval { request_id, title, content }),
                    reply: Box::new(|reply| match reply {
                        Some(InteractionReply::Plan { approved: true, .. }) => json!({"outcome": "approved"}),
                        Some(InteractionReply::Plan { feedback: Some(f), .. }) if !f.trim().is_empty() => {
                            json!({"outcome": "cancelled", "feedback": f.trim()})
                        }
                        _ => json!({"outcome": "cancelled"}),
                    }),
                })
            }
            _ => None,
        }
    }
}

/// Strips the YAML front matter from a plan and extracts its name.
fn split_plan(raw: &str) -> (String, String) {
    let fallback = || "执行计划".to_owned();
    if let Some(rest) = raw.strip_prefix("---\n") {
        if let Some((front, body)) = rest.split_once("\n---") {
            let title = front
                .lines()
                .find_map(|l| l.strip_prefix("name:"))
                .map(|t| t.trim().trim_matches('"').to_owned())
                .filter(|t| !t.is_empty())
                .unwrap_or_else(fallback);
            return (title, body.trim().to_owned());
        }
    }
    (fallback(), raw.trim().to_owned())
}

/// Removes session files that Grok's own delete leaves behind.
fn purge_leftovers(home: &Path, id: &str) {
    if !valid_id(id) {
        return;
    }
    let host = home.join("agent-host");
    remove_any(&host.join("sessions").join(id));
    remove_any(&host.join("last-heads").join(format!("{id}.json")));
    for project in dirs(&host.join("projects")) {
        remove_any(&project.join("agent-transcripts").join(id));
    }
    for group in dirs(&home.join("sessions")) {
        remove_any(&group.join(id));
        strip_history(&group.join("prompt_history.jsonl"), id);
    }
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn files(root: &Path, out: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(root).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.is_dir() {
            files(&path, out);
        } else {
            out.push(path);
        }
    }
}

fn read_all(root: &Path) -> String {
    let mut list = Vec::new();
    files(root, &mut list);
    list.iter().filter_map(|f| std::fs::read_to_string(f).ok()).collect::<Vec<_>>().join("\n")
}

/// Image attachments referenced by a session's transcript, grouped by project directory.
fn session_assets(home: &Path, id: &str) -> Vec<(PathBuf, Vec<String>)> {
    let mut found = Vec::new();
    if !valid_id(id) {
        return found;
    }
    for project in dirs(&home.join("agent-host").join("projects")) {
        let transcript = project.join("agent-transcripts").join(id);
        if !transcript.is_dir() {
            continue;
        }
        let content = read_all(&transcript);
        let names: Vec<String> = std::fs::read_dir(project.join("assets"))
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|name| name.starts_with("image-") && content.contains(name.as_str()))
            .collect();
        if !names.is_empty() {
            found.push((project, names));
        }
    }
    found
}

fn purge_assets(assets: Vec<(PathBuf, Vec<String>)>) {
    for (project, names) in assets {
        let others = read_all(&project.join("agent-transcripts"));
        for name in names {
            if !others.contains(name.as_str()) {
                remove_any(&project.join("assets").join(name));
            }
        }
    }
}

fn dirs(root: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect()
}

fn remove_any(path: &Path) {
    if path.is_dir() {
        let _ = std::fs::remove_dir_all(path);
    } else if path.is_file() {
        let _ = std::fs::remove_file(path);
    }
}

fn strip_history(file: &Path, id: &str) {
    let Ok(content) = std::fs::read_to_string(file) else { return };
    if !content.contains(id) {
        return;
    }
    let kept: String = content
        .split_inclusive('\n')
        .filter(|line| {
            serde_json::from_str::<Value>(line)
                .ok()
                .and_then(|v| v["session_id"].as_str().map(|s| s == id))
                != Some(true)
        })
        .collect();
    let _ = std::fs::write(file, kept);
}
