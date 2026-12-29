use crate::agents::jsonrpc::hidden_command;
use std::path::{Path, PathBuf};
use std::process::Stdio;

/// Creates or reuses a pane worktree. `None` means the project is not a git checkout.
pub fn ensure_worktree(data_dir: &Path, pane_id: &str, project_path: &str) -> Result<Option<PathBuf>, String> {
    let pane_id = sanitize_pane_id(pane_id)?;
    let project = PathBuf::from(project_path);
    if !project.is_dir() {
        return Ok(None);
    }
    if !git_available() {
        return Ok(None);
    }
    let Some(repo) = git_toplevel(&project) else {
        return Ok(None);
    };
    let rel = relative_to(&repo, &project)?;

    let dir = data_dir.join("worktrees").join(pane_id);
    let branch = format!("dedsi/{pane_id}");

    if dir.exists() {
        if is_repo_worktree(&repo, &dir) {
            return Ok(Some(with_rel(&dir, &rel)));
        }
        return Err(format!("无法复用工作树：{}", dir.display()));
    }

    std::fs::create_dir_all(data_dir.join("worktrees")).map_err(|e| format!("无法创建工作树目录：{e}"))?;
    let _ = git(&["worktree", "prune"], Some(&repo));

    if branch_exists(&repo, &branch) {
        git_ok(&["worktree", "add", &path_arg(&dir), &branch], Some(&repo))?;
    } else {
        git_ok(
            &["worktree", "add", "-b", &branch, &path_arg(&dir), "HEAD"],
            Some(&repo),
        )?;
    }

    if !is_repo_worktree(&repo, &dir) {
        return Err("工作树创建后校验失败".into());
    }
    Ok(Some(with_rel(&dir, &rel)))
}

fn sanitize_pane_id(pane_id: &str) -> Result<&str, String> {
    if pane_id.is_empty()
        || pane_id == "."
        || pane_id == ".."
        || !pane_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("无效的面板标识".into());
    }
    Ok(pane_id)
}

fn git_available() -> bool {
    matches!(git(&["--version"], None), Ok(out) if out.status.success())
}

fn git_toplevel(dir: &Path) -> Option<PathBuf> {
    let inside = git_stdout(&["rev-parse", "--is-inside-work-tree"], Some(dir)).ok()?;
    if inside.trim() != "true" {
        return None;
    }
    let top = git_stdout(&["rev-parse", "--show-toplevel"], Some(dir)).ok()?;
    let top = PathBuf::from(top.trim());
    if top.as_os_str().is_empty() {
        None
    } else {
        Some(normalize(&top))
    }
}

fn is_repo_worktree(repo: &Path, dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    let Some(dir_top) = git_toplevel(dir) else {
        return false;
    };
    if !same_path(&dir_top, dir) {
        return false;
    }
    match (git_common_dir(repo), git_common_dir(dir)) {
        (Some(a), Some(b)) => same_path(&a, &b),
        _ => listed_worktree(repo, dir),
    }
}

fn git_common_dir(dir: &Path) -> Option<PathBuf> {
    let raw = git_stdout(&["rev-parse", "--git-common-dir"], Some(dir)).ok()?;
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    let path = PathBuf::from(raw);
    let abs = if path.is_absolute() { path } else { dir.join(path) };
    Some(normalize(&abs))
}

fn listed_worktree(repo: &Path, dir: &Path) -> bool {
    let Ok(list) = git_stdout(&["worktree", "list", "--porcelain"], Some(repo)) else {
        return false;
    };
    list.lines().any(|line| {
        line.strip_prefix("worktree ")
            .is_some_and(|p| same_path(Path::new(p.trim()), dir))
    })
}

fn branch_exists(repo: &Path, branch: &str) -> bool {
    matches!(
        git(
            &["show-ref", "--verify", "--quiet", &format!("refs/heads/{branch}")],
            Some(repo),
        ),
        Ok(out) if out.status.success()
    )
}

fn relative_to(repo: &Path, project: &Path) -> Result<PathBuf, String> {
    let repo = normalize(repo);
    let project = normalize(project);
    if same_path(&repo, &project) {
        return Ok(PathBuf::new());
    }
    project
        .strip_prefix(&repo)
        .map(|p| p.to_path_buf())
        .or_else(|_| {
            let repo_s = repo.to_string_lossy().to_lowercase();
            let project_s = project.to_string_lossy();
            let project_l = project_s.to_lowercase();
            project_l
                .strip_prefix(&repo_s)
                .map(|_| PathBuf::from(project_s[repo_s.len()..].trim_start_matches(['\\', '/'])))
                .ok_or_else(|| "项目路径不在仓库内".into())
        })
}

fn with_rel(dir: &Path, rel: &Path) -> PathBuf {
    let path = if rel.as_os_str().is_empty() { dir.to_path_buf() } else { dir.join(rel) };
    normalize(&path)
}

fn path_arg(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

fn git_ok(args: &[&str], cwd: Option<&Path>) -> Result<(), String> {
    let out = git(args, cwd)?;
    if out.status.success() {
        Ok(())
    } else {
        let err = String::from_utf8_lossy(&out.stderr);
        let msg = err.trim();
        Err(if msg.is_empty() {
            format!("git {} 失败", args.join(" "))
        } else {
            msg.to_string()
        })
    }
}

fn git_stdout(args: &[&str], cwd: Option<&Path>) -> Result<String, String> {
    let out = git(args, cwd)?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

fn git(args: &[&str], cwd: Option<&Path>) -> Result<std::process::Output, String> {
    let mut cmd = hidden_command(Path::new("git"));
    cmd.args(args);
    if let Some(cwd) = cwd {
        cmd.current_dir(cwd);
    }
    cmd.as_std_mut()
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|e| format!("无法运行 git：{e}"))
}

fn normalize(path: &Path) -> PathBuf {
    let abs = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let text = abs.to_string_lossy();
    let text = text.strip_prefix(r"\\?\").unwrap_or(&text);
    PathBuf::from(text)
}

fn same_path(a: &Path, b: &Path) -> bool {
    let a = normalize(a);
    let b = normalize(b);
    #[cfg(windows)]
    {
        a.to_string_lossy().eq_ignore_ascii_case(&b.to_string_lossy())
    }
    #[cfg(not(windows))]
    {
        a == b
    }
}
