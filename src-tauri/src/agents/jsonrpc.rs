use anyhow::{anyhow, Result};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::{mpsc, oneshot};

pub enum Incoming {
    Notification { method: String, params: Value },
    Request { id: Value, method: String, params: Value },
    Closed,
}

type Pending = Arc<Mutex<HashMap<u64, oneshot::Sender<Result<Value>>>>>;

pub struct RpcClient {
    tx: mpsc::UnboundedSender<String>,
    pending: Pending,
    next_id: AtomicU64,
    alive: Arc<AtomicBool>,
    child: Mutex<Option<Child>>,
}

pub fn hidden_command(program: &Path) -> Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    cmd
}

impl RpcClient {
    pub fn spawn(
        program: &Path,
        args: &[&str],
        cwd: &Path,
        handler: impl Fn(Incoming) + Send + Sync + 'static,
    ) -> Result<Arc<Self>> {
        let mut child = hidden_command(program)
            .args(args)
            .current_dir(cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| anyhow!("无法启动 {}: {e}", program.display()))?;

        let mut stdin = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let stderr = child.stderr.take().unwrap();

        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        tokio::spawn(async move {
            while let Some(line) = rx.recv().await {
                if stdin.write_all(line.as_bytes()).await.is_err() || stdin.flush().await.is_err() {
                    break;
                }
            }
        });

        let last_err = Arc::new(Mutex::new(String::new()));
        {
            let last_err = last_err.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    if !line.trim().is_empty() {
                        *last_err.lock().unwrap() = line;
                    }
                }
            });
        }

        let pending: Pending = Arc::default();
        let alive = Arc::new(AtomicBool::new(true));
        {
            let pending = pending.clone();
            let alive = alive.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(stdout);
                let mut buf = Vec::new();
                loop {
                    buf.clear();
                    match reader.read_until(b'\n', &mut buf).await {
                        Ok(0) | Err(_) => break,
                        Ok(_) => {}
                    }
                    let Ok(msg) = serde_json::from_slice::<Value>(&buf) else { continue };
                    let method = msg.get("method").and_then(Value::as_str).map(str::to_owned);
                    let id = msg.get("id").filter(|v| !v.is_null()).cloned();
                    match (method, id) {
                        (Some(method), Some(id)) => handler(Incoming::Request {
                            id,
                            method,
                            params: msg.get("params").cloned().unwrap_or(Value::Null),
                        }),
                        (Some(method), None) => handler(Incoming::Notification {
                            method,
                            params: msg.get("params").cloned().unwrap_or(Value::Null),
                        }),
                        (None, Some(id)) => {
                            let Some(id) = id.as_u64() else { continue };
                            if let Some(waiter) = pending.lock().unwrap().remove(&id) {
                                let result = match msg.get("error") {
                                    Some(err) => Err(rpc_error(err)),
                                    None => Ok(msg.get("result").cloned().unwrap_or(Value::Null)),
                                };
                                let _ = waiter.send(result);
                            }
                        }
                        (None, None) => {}
                    }
                }
                alive.store(false, Ordering::SeqCst);
                let detail = last_err.lock().unwrap().clone();
                for (_, waiter) in pending.lock().unwrap().drain() {
                    let _ = waiter.send(Err(anyhow!("Agent 进程已退出 {detail}")));
                }
                handler(Incoming::Closed);
            });
        }

        Ok(Arc::new(Self {
            tx,
            pending,
            next_id: AtomicU64::new(1),
            alive,
            child: Mutex::new(Some(child)),
        }))
    }

    pub fn is_alive(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }

    fn send(&self, msg: Value) -> Result<()> {
        if !self.is_alive() {
            return Err(anyhow!("Agent 进程已退出"));
        }
        self.tx.send(format!("{msg}\n")).map_err(|_| anyhow!("Agent 进程已退出"))
    }

    pub async fn request(&self, method: &str, params: Value) -> Result<Value> {
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = oneshot::channel();
        {
            let mut pending = self.pending.lock().unwrap();
            if !self.is_alive() {
                return Err(anyhow!("Agent 进程已退出"));
            }
            pending.insert(id, tx);
        }
        if let Err(e) = self.send(json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params})) {
            self.pending.lock().unwrap().remove(&id);
            return Err(e);
        }
        rx.await.map_err(|_| anyhow!("Agent 进程已退出"))?
    }

    pub fn notify(&self, method: &str, params: Value) -> Result<()> {
        self.send(json!({"jsonrpc": "2.0", "method": method, "params": params}))
    }

    pub fn respond(&self, id: Value, result: Value) -> Result<()> {
        self.send(json!({"jsonrpc": "2.0", "id": id, "result": result}))
    }

    pub fn respond_error(&self, id: Value, code: i64, message: &str) -> Result<()> {
        self.send(json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": message}}))
    }

    pub fn kill(&self) {
        self.alive.store(false, Ordering::SeqCst);
        if let Some(mut child) = self.child.lock().unwrap().take() {
            let _ = child.start_kill();
        }
    }
}

fn rpc_error(err: &Value) -> anyhow::Error {
    let message = err.get("message").and_then(Value::as_str).unwrap_or("未知错误");
    match err.get("data") {
        Some(Value::String(d)) if !d.is_empty() => anyhow!("{message}: {d}"),
        Some(Value::Null) | None => anyhow!("{message}"),
        Some(d) => {
            let detail = d
                .get("message")
                .or_else(|| d.get("details"))
                .and_then(Value::as_str)
                .map(str::to_owned)
                .unwrap_or_else(|| d.to_string());
            anyhow!("{message}: {detail}")
        }
    }
}
