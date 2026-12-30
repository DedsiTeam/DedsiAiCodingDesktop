use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{mpsc, Arc, Condvar, Mutex},
    thread,
};
use tauri::{
    ipc::{Channel, InvokeResponseBody},
    State,
};

type Result<T> = std::result::Result<T, String>;
type Output = Channel<InvokeResponseBody>;

#[derive(Clone, Default)]
pub struct Terminals(Arc<Mutex<HashMap<String, Shell>>>);

struct Shell {
    master: Box<dyn MasterPty + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    pid: Option<u32>,
    input: mpsc::SyncSender<String>,
    flow: Arc<Flow>,
}

// Bound output awaiting the WebView parser, including while the app is in the tray.
#[derive(Default)]
struct Flow {
    pending: Mutex<Option<usize>>,
    wake: Condvar,
}

impl Flow {
    fn reserve(&self, count: usize) -> bool {
        let mut pending = self.pending.lock().unwrap();
        while pending.is_some_and(|n| n >= 512 * 1024) {
            pending = self.wake.wait(pending).unwrap();
        }
        if let Some(n) = pending.as_mut() {
            *n += count;
            true
        } else {
            false
        }
    }
    fn ack(&self, count: usize) {
        if let Some(n) = self.pending.lock().unwrap().as_mut() {
            *n = n.saturating_sub(count);
        }
        self.wake.notify_one();
    }
    fn stop(&self) {
        *self.pending.lock().unwrap() = None;
        self.wake.notify_all();
    }
}

#[cfg(unix)]
fn shell_path() -> PathBuf {
    std::env::var_os("SHELL")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute() && p.is_file())
        .unwrap_or_else(|| PathBuf::from("/bin/sh"))
}

#[cfg(windows)]
fn shell_path() -> PathBuf {
    let system =
        PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()))
            .join("System32");
    if let Some(paths) = std::env::var_os("PATH") {
        if let Some(pwsh) = std::env::split_paths(&paths)
            .filter(|p| p.is_absolute())
            .map(|dir| dir.join("pwsh.exe"))
            .find(|p| p.is_file())
        {
            return pwsh;
        }
    }
    let ps = system.join("WindowsPowerShell/v1.0/powershell.exe");
    if ps.is_file() {
        ps
    } else {
        system.join("cmd.exe")
    }
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        cols: cols.clamp(2, 1000),
        rows: rows.clamp(1, 500),
        ..Default::default()
    }
}

#[cfg(unix)]
fn stop_tree(pid: u32) {
    // Interactive shells put each pipeline in its own process group.
    let Ok(leader) = i32::try_from(pid) else {
        return;
    };
    if leader <= 1 {
        return;
    }
    let mut ids = vec![leader];
    if let Ok(out) = std::process::Command::new("/bin/ps")
        .args(["-A", "-o", "pid=,ppid="])
        .output()
    {
        let mut children = HashMap::<i32, Vec<i32>>::new();
        for line in String::from_utf8_lossy(&out.stdout).lines() {
            let mut fields = line
                .split_whitespace()
                .filter_map(|s| s.parse::<i32>().ok());
            if let (Some(child), Some(parent)) = (fields.next(), fields.next()) {
                if child > 1 {
                    children.entry(parent).or_default().push(child);
                }
            }
        }
        let mut i = 0;
        while i < ids.len() {
            if let Some(group) = children.remove(&ids[i]) {
                ids.extend(group);
            }
            i += 1;
        }
    }
    // portable-pty creates a new session for the shell. Recheck membership before
    // each signal to avoid targeting a recycled PID or a detached service.
    for signal in [libc::SIGHUP, libc::SIGKILL] {
        if signal == libc::SIGKILL {
            thread::sleep(std::time::Duration::from_millis(100));
        }
        for &id in ids.iter().rev() {
            // SAFETY: the PTY leader and its descendants have positive PIDs.
            unsafe {
                if libc::getsid(id) == leader {
                    libc::kill(id, signal);
                }
            }
        }
    }
}

#[cfg(windows)]
fn stop_tree(pid: u32) -> bool {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("taskkill.exe")
        .creation_flags(0x08000000)
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .output()
        .is_ok_and(|out| out.status.success())
}

impl Shell {
    fn terminate(mut self) {
        self.flow.stop();
        if let Some(pid) = self.pid {
            #[cfg(unix)]
            {
                stop_tree(pid);
                return;
            }
            #[cfg(windows)]
            if stop_tree(pid) {
                return;
            }
        }
        let _ = self.killer.kill();
    }
}

impl Terminals {
    pub fn shutdown(&self) {
        let all = std::mem::take(&mut *self.0.lock().unwrap());
        for shell in all.into_values() {
            shell.terminate();
        }
    }

    fn close(&self, id: &str) {
        let shell = self.0.lock().unwrap().remove(id);
        if let Some(shell) = shell {
            shell.terminate();
        }
    }

    fn start(
        &self,
        id: String,
        cwd: String,
        cols: u16,
        rows: u16,
        output: Output,
    ) -> Result<String> {
        let dir = Path::new(&cwd);
        if !dir.is_absolute() || !dir.is_dir() {
            return Err("终端工作目录不存在".into());
        }
        let program = shell_path();
        let name = program
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        let mut cmd = CommandBuilder::new(&program);
        cmd.cwd(dir);
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        cmd.env("TERM_PROGRAM", "DedsiAiCodingDesktop");
        #[cfg(all(unix, test))]
        {
            cmd.env("HISTFILE", "/dev/null");
            cmd.env_remove("ENV");
            if name == "zsh" || name == "fish" {
                cmd.arg("-f");
            }
            if name == "bash" {
                cmd.arg("--norc");
            }
        }
        #[cfg(unix)]
        cmd.arg("-i");
        #[cfg(windows)]
        if name != "cmd" {
            cmd.arg("-NoLogo");
        }
        let pair = native_pty_system()
            .openpty(size(cols, rows))
            .map_err(|e| e.to_string())?;
        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let mut writer = pair.master.take_writer().map_err(|e| e.to_string())?;
        let mut map = self.0.lock().unwrap();
        if map.contains_key(&id) {
            return Err("终端已存在".into());
        }
        let mut child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("启动 {name} 失败：{e}"))?;
        drop(pair.slave);
        let (input, rx) = mpsc::sync_channel::<String>(256);
        let flow = Arc::new(Flow {
            pending: Mutex::new(Some(0)),
            ..Default::default()
        });
        map.insert(
            id.clone(),
            Shell {
                master: pair.master,
                killer: child.clone_killer(),
                pid: child.process_id(),
                input,
                flow: flow.clone(),
            },
        );
        drop(map);

        thread::spawn(move || {
            for data in rx {
                if writer
                    .write_all(data.as_bytes())
                    .and_then(|_| writer.flush())
                    .is_err()
                {
                    break;
                }
            }
        });
        let registry = self.clone();
        let key = id.clone();
        let (done, status) = mpsc::channel();
        thread::spawn(move || {
            let code = child.wait().map(|s| s.exit_code()).unwrap_or(1);
            let shell = registry.0.lock().unwrap().remove(&key);
            // After removal no more acknowledgements reach this reader.
            if let Some(shell) = shell {
                shell.flow.ack(usize::MAX);
            }
            let _ = done.send(code);
        });
        let registry = self.clone();
        thread::spawn(move || {
            let mut buf = [0u8; 16384];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        if !flow.reserve(n) {
                            return;
                        }
                        if output
                            .send(InvokeResponseBody::Raw(buf[..n].to_vec()))
                            .is_err()
                        {
                            registry.close(&id);
                            return;
                        }
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }
            let code = status.recv().unwrap_or(1);
            let _ = output.send(InvokeResponseBody::Json(code.to_string()));
        });
        Ok(name)
    }
}

#[tauri::command]
pub async fn terminal_open(
    state: State<'_, Terminals>,
    id: String,
    cwd: String,
    cols: u16,
    rows: u16,
    output: Output,
) -> Result<String> {
    let terminals = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || terminals.start(id, cwd, cols, rows, output))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn terminal_write(state: State<'_, Terminals>, id: String, data: String) -> Result<()> {
    let map = state.0.lock().unwrap();
    let shell = map.get(&id).ok_or("终端已退出")?;
    shell
        .input
        .try_send(data)
        .map_err(|_| "终端输入繁忙，请稍后重试".into())
}

#[tauri::command]
pub fn terminal_ack(state: State<'_, Terminals>, id: String, count: usize) {
    if let Some(shell) = state.0.lock().unwrap().get(&id) {
        shell.flow.ack(count);
    }
}

#[tauri::command]
pub fn terminal_resize(
    state: State<'_, Terminals>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<()> {
    if let Some(shell) = state.0.lock().unwrap().get(&id) {
        shell
            .master
            .resize(size(cols, rows))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn terminal_close(state: State<'_, Terminals>, id: String) -> Result<()> {
    let terminals = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || terminals.close(&id))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    fn launch() -> (Terminals, mpsc::Receiver<InvokeResponseBody>) {
        let registry = Terminals::default();
        let (tx, rx) = mpsc::channel();
        let channel = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });
        registry
            .start(
                "test".into(),
                std::env::temp_dir().to_string_lossy().to_string(),
                90,
                30,
                channel,
            )
            .unwrap();
        (registry, rx)
    }

    fn until(rx: &mpsc::Receiver<InvokeResponseBody>, marker: &str) -> String {
        let deadline = Instant::now() + Duration::from_secs(8);
        let mut data = vec![];
        loop {
            let msg = rx
                .recv_timeout(deadline.saturating_duration_since(Instant::now()))
                .expect("PTY timeout");
            let InvokeResponseBody::Raw(bytes) = msg else {
                panic!("unexpected exit")
            };
            data.extend(bytes);
            let text = String::from_utf8_lossy(&data);
            if text.contains(marker) {
                return text.into_owned();
            }
        }
    }

    #[test]
    fn interactive_shell_resize_interrupt_and_exit() {
        let (registry, rx) = launch();
        let input = {
            let map = registry.0.lock().unwrap();
            let shell = &map["test"];
            shell.master.resize(size(101, 31)).unwrap();
            shell.input.clone()
        };
        input
            .send("stty size; printf 'ready%s\\n' 42; sleep 30\r".into())
            .unwrap();
        let text = until(&rx, "ready42");
        assert!(text.contains("31 101"));
        thread::sleep(Duration::from_millis(150));
        input.send("\x03".into()).unwrap();
        thread::sleep(Duration::from_millis(150));
        input
            .send("printf 'done%s\\n' 42; exit 7\r".into())
            .unwrap();
        until(&rx, "done42");
        drop(input);
        while let Ok(body) = rx.recv_timeout(Duration::from_secs(5)) {
            if let InvokeResponseBody::Json(code) = body {
                assert_eq!(code, "7");
                assert!(registry.0.lock().unwrap().is_empty());
                return;
            }
        }
        panic!("missing exit status");
    }

    #[test]
    fn close_stops_background_job() {
        let (registry, rx) = launch();
        registry.0.lock().unwrap()["test"]
            .input
            .send("sleep 45 & printf 'worker=%s;\\n' $!\r".into())
            .unwrap();
        let text = until(&rx, "worker=");
        let mut data = text;
        let pid = loop {
            if let Some(pid) = data
                .split("worker=")
                .find_map(|s| s.split(';').next()?.parse::<i32>().ok())
            {
                break pid;
            }
            data.push_str(&until(&rx, ";"));
        };
        registry.shutdown();
        for _ in 0..30 {
            if unsafe { libc::kill(pid, 0) } == -1 {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        panic!("background job survived");
    }
}
