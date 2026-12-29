//! macOS 专属的启动和打开操作。

use std::ffi::{OsStr, OsString};
use std::os::unix::fs::OpenOptionsExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const MARKER: &str = "__DEDSI_PATH__";
const SYSTEM_DIRS: [&str; 4] = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];

extern "C" {
    fn setsid() -> i32;
}

/// 从访达或程序坞启动的应用只有系统 PATH，找不到 Homebrew、nvm 等目录里的 CLI。
/// 这里合并登录 shell 的 PATH。必须在创建任何线程之前调用。
pub fn inherit_shell_path() {
    let current = std::env::var_os("PATH").unwrap_or_default();
    let shell = login_shell_path();
    let home = std::env::var_os("HOME").map(PathBuf::from);
    if let Some(merged) = merge_path(&current, shell.as_deref(), home.as_deref()) {
        // SAFETY: 调用发生在 run() 开头，进程此时仍是单线程。
        unsafe { std::env::set_var("PATH", merged) };
    }
}

fn login_shell_path() -> Option<String> {
    let shell = std::env::var("SHELL").ok().filter(|s| s.starts_with('/')).unwrap_or_else(|| "/bin/zsh".into());
    // 用 /usr/bin/printenv 输出，fish 等 shell 里也能拿到冒号分隔的 PATH。
    let script = format!("echo {MARKER}; /usr/bin/printenv PATH; echo {MARKER}");
    // 输出写到临时文件并轮询，不另开线程；shell 配置里留下后台进程也不会卡住。
    let file = std::env::temp_dir().join(format!("dedsi-path-{}", std::process::id()));
    let _ = std::fs::remove_file(&file);
    let out = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&file).ok()?;
    let mut cmd = Command::new(shell);
    cmd.args(["-ilc", &script]).stdin(Stdio::null()).stdout(out).stderr(Stdio::null());
    // 脱离控制终端，交互式 shell 不会因作业控制被挂起。
    // SAFETY: setsid 是异步信号安全的，fork 之后可以调用。
    unsafe {
        cmd.pre_exec(|| {
            setsid();
            Ok(())
        });
    }
    let spawned = cmd.spawn();
    let path = spawned.ok().and_then(|mut child| {
        let deadline = Instant::now() + Duration::from_secs(5);
        let found = loop {
            let exited = !matches!(child.try_wait(), Ok(None));
            let text = std::fs::read(&file).unwrap_or_default();
            if let Some(path) = extract(&String::from_utf8_lossy(&text)) {
                break Some(path);
            }
            if exited || Instant::now() >= deadline {
                break None;
            }
            std::thread::sleep(Duration::from_millis(10));
        };
        let _ = child.kill();
        let _ = child.wait();
        found
    });
    let _ = std::fs::remove_file(&file);
    path
}

fn extract(output: &str) -> Option<String> {
    let mut parts = output.split(MARKER);
    parts.next()?;
    let path = parts.next()?;
    parts.next()?;
    let path = path.trim();
    (!path.is_empty()).then(|| path.to_owned())
}

fn merge_path(current: &OsStr, shell: Option<&str>, home: Option<&Path>) -> Option<OsString> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    let mut push = |dir: PathBuf| {
        if dir.is_absolute() && !dirs.contains(&dir) {
            dirs.push(dir);
        }
    };
    let current: Vec<PathBuf> = std::env::split_paths(current).collect();
    let shell: Vec<PathBuf> = shell.map(|s| std::env::split_paths(s).collect()).unwrap_or_default();
    // 继承到的只有系统目录时，以登录 shell 的顺序为准；否则保留调用方的顺序。
    let minimal = current.iter().all(|d| d.as_os_str().is_empty() || SYSTEM_DIRS.iter().any(|s| d == Path::new(s)));
    let ordered = if minimal { [shell, current] } else { [current, shell] };
    ordered.into_iter().flatten().for_each(&mut push);

    if let Some(home) = home {
        for dir in [".local/bin", ".bun/bin", ".cargo/bin", ".npm-global/bin"] {
            push(home.join(dir));
        }
    }
    for dir in ["/opt/homebrew/bin", "/usr/local/bin"].into_iter().chain(SYSTEM_DIRS) {
        push(PathBuf::from(dir));
    }
    std::env::join_paths(dirs).ok()
}

/// 在访达中打开普通目录；文件和应用包只定位选中，避免直接执行。
pub fn reveal(path: &Path) -> Result<(), String> {
    let mut cmd = Command::new("/usr/bin/open");
    let bundle = path.join("Contents/Info.plist").exists()
        || path.extension().and_then(OsStr::to_str).is_some_and(|ext| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "app" | "bundle" | "framework" | "pkg" | "mpkg" | "prefpane" | "workflow" | "plugin" | "kext" | "appex" | "xpc" | "saver" | "action"
            )
        });
    if path.is_dir() && !bundle {
        cmd.args(["-a", "Finder"]);
    } else {
        cmd.arg("-R");
    }
    run(cmd.arg(path))
}

pub fn open_url(url: &str) -> Result<(), String> {
    run(Command::new("/usr/bin/open").arg(url))
}

fn run(cmd: &mut Command) -> Result<(), String> {
    let out = cmd.stdin(Stdio::null()).output().map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(format!("打开失败：{}", String::from_utf8_lossy(&out.stderr).trim()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_path_between_markers() {
        assert_eq!(extract(&format!("motd\n{MARKER}\n/a:/b\n{MARKER}\n")).as_deref(), Some("/a:/b"));
        assert_eq!(extract(&format!("{MARKER}\n/a")), None);
    }

    #[test]
    fn merges_without_duplicates() {
        let merged = merge_path(OsStr::new("/usr/bin:/bin"), Some("/custom:/usr/bin"), Some(Path::new("/Users/me"))).unwrap();
        let dirs: Vec<PathBuf> = std::env::split_paths(&merged).collect();
        assert!(dirs.contains(&PathBuf::from("/custom")));
        assert!(dirs.contains(&PathBuf::from("/Users/me/.local/bin")));
        assert_eq!(dirs.iter().filter(|d| d.as_path() == Path::new("/usr/bin")).count(), 1);
    }
}
