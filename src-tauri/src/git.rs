use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::process::Command;

const LOCAL_TIMEOUT: Duration = Duration::from_secs(20);
const NETWORK_TIMEOUT: Duration = Duration::from_secs(90);
const DIFF_LIMIT: usize = 200_000;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoRef {
    pub project: String,
    pub cwd: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GitFile {
    pub path: String,
    pub orig_path: Option<String>,
    pub staged: bool,
    pub unstaged: bool,
    pub untracked: bool,
    pub status: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GitCommit {
    pub hash: String,
    pub short: String,
    pub subject: String,
    pub author: String,
    pub time: i64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RepoStatus {
    pub project: String,
    pub cwd: String,
    pub ok: bool,
    pub error: Option<String>,
    pub unmanaged: bool,
    pub branch: String,
    pub detached: bool,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub dirty: u32,
    pub branches: Vec<String>,
    pub files: Vec<GitFile>,
}

async fn git(cwd: &str, args: &[&str], timeout: Duration) -> Result<String, String> {
    let mut cmd = Command::new("git");
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let output = tokio::time::timeout(
        timeout,
        cmd.current_dir(cwd)
            .args(args)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GCM_INTERACTIVE", "never")
            .output(),
    )
    .await
    .map_err(|_| "Git 操作超时".to_string())?
    .map_err(|e| format!("无法运行 Git，请检查安装和项目目录：{e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_owned();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_owned();
        return Err(if stderr.is_empty() { stdout } else { stderr });
    }
    String::from_utf8(output.stdout).map_err(|_| "Git 输出不是 UTF-8".into())
}

fn canon(path: &str) -> Result<PathBuf, String> {
    let path = Path::new(path);
    if !path.is_absolute() {
        return Err("路径必须是绝对路径".into());
    }
    path.canonicalize().map_err(|e| format!("无法访问目录：{e}"))
}

fn same_path(a: &Path, b: &Path) -> bool {
    a == b
}

async fn worktree_paths(project: &str) -> Result<Vec<PathBuf>, String> {
    let raw = git(project, &["worktree", "list", "--porcelain", "-z"], LOCAL_TIMEOUT).await?;
    let mut paths = Vec::new();
    for record in raw.split('\0') {
        let Some(path) = record.strip_prefix("worktree ") else { continue };
        if let Ok(canon) = Path::new(path.trim_end_matches(['\r', '\n'])).canonicalize() {
            paths.push(canon);
        }
    }
    Ok(paths)
}

pub async fn ensure_cwd(allowed: &[String], project: &str, cwd: &str) -> Result<(), String> {
    let project_path = canon(project)?;
    let saved = allowed.iter().any(|path| canon(path).ok().as_ref() == Some(&project_path));
    if !saved {
        return Err("项目不在已保存列表中".into());
    }
    let cwd_path = canon(cwd)?;
    if same_path(&project_path, &cwd_path) {
        return Ok(());
    }
    if worktree_paths(project).await?.iter().any(|path| same_path(path, &cwd_path)) {
        return Ok(());
    }
    Err("该目录不属于当前项目".into())
}

fn parse_status(raw: &str) -> Vec<GitFile> {
    let mut files = Vec::new();
    let parts: Vec<&str> = raw.split('\0').collect();
    let mut i = 0;
    while i < parts.len() {
        let entry = parts[i].trim_end_matches(['\r', '\n']);
        i += 1;
        if entry.len() < 4 {
            continue;
        }
        let status = &entry[..2];
        let path = entry[3..].to_string();
        if path.is_empty() {
            continue;
        }
        let mut orig_path = None;
        if status.starts_with('R') || status.starts_with('C') {
            if let Some(orig) = parts.get(i).map(|part| part.trim_end_matches(['\r', '\n'])).filter(|part| !part.is_empty()) {
                orig_path = Some(orig.to_string());
            }
            i += 1;
        }
        let x = status.as_bytes()[0] as char;
        let y = status.as_bytes()[1] as char;
        let untracked = status == "??";
        files.push(GitFile {
            path,
            orig_path,
            staged: !untracked && x != ' ' && x != '?',
            unstaged: !untracked && y != ' ',
            untracked,
            status: status.to_string(),
        });
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    files
}

async fn read_status(project: &str, cwd: &str) -> Result<RepoStatus, String> {
    let raw = git(cwd, &["status", "--porcelain=v1", "-z", "--untracked-files=all"], LOCAL_TIMEOUT).await?;
    let files = parse_status(&raw);
    let current = git(cwd, &["branch", "--show-current"], LOCAL_TIMEOUT).await.unwrap_or_default();
    let detached = current.trim().is_empty();
    let branch = if detached {
        git(cwd, &["rev-parse", "--short", "HEAD"], LOCAL_TIMEOUT)
            .await
            .map(|s| s.trim().to_string())
            .unwrap_or_else(|_| "HEAD".into())
    } else {
        current.trim().to_string()
    };
    let upstream = git(cwd, &["rev-parse", "--abbrev-ref", "@{upstream}"], LOCAL_TIMEOUT)
        .await
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let (ahead, behind) = if upstream.is_some() {
        match git(cwd, &["rev-list", "--left-right", "--count", "@{upstream}...HEAD"], LOCAL_TIMEOUT).await {
            Ok(text) => {
                let mut parts = text.split_whitespace();
                let behind = parts.next().and_then(|n| n.parse().ok()).unwrap_or(0);
                let ahead = parts.next().and_then(|n| n.parse().ok()).unwrap_or(0);
                (ahead, behind)
            }
            Err(_) => (0, 0),
        }
    } else {
        (0, 0)
    };
    let branches = git(cwd, &["for-each-ref", "--format=%(refname:strip=2)", "refs/heads/"], LOCAL_TIMEOUT)
        .await
        .unwrap_or_default()
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_string)
        .collect();
    Ok(RepoStatus {
        project: project.to_string(),
        cwd: cwd.to_string(),
        ok: true,
        error: None,
        unmanaged: false,
        branch,
        detached,
        upstream,
        ahead,
        behind,
        dirty: files.len() as u32,
        branches,
        files,
    })
}

fn failed(project: &str, cwd: &str, error: String) -> RepoStatus {
    RepoStatus {
        project: project.to_string(),
        cwd: cwd.to_string(),
        ok: false,
        error: Some(error),
        unmanaged: false,
        branch: String::new(),
        detached: false,
        upstream: None,
        ahead: 0,
        behind: 0,
        dirty: 0,
        branches: Vec::new(),
        files: Vec::new(),
    }
}

fn inside_git(cwd: &str) -> bool {
    let Ok(path) = canon(cwd) else { return false };
    let mut current = path;
    loop {
        if current.join(".git").exists() {
            return true;
        }
        if !current.pop() {
            return false;
        }
    }
}

fn unmanaged(project: &str, cwd: &str) -> RepoStatus {
    let mut status = failed(project, cwd, String::new());
    status.error = None;
    status.unmanaged = true;
    status
}

fn saved_project(allowed: &[String], project: &str) -> bool {
    let Ok(project_path) = canon(project) else { return false };
    allowed.iter().any(|path| canon(path).ok().as_ref() == Some(&project_path))
}

pub async fn overview(allowed: &[String], repos: Vec<RepoRef>) -> Vec<RepoStatus> {
    let mut out = Vec::new();
    for repo in repos {
        match ensure_cwd(allowed, &repo.project, &repo.cwd).await {
            Ok(()) if !inside_git(&repo.cwd) => out.push(unmanaged(&repo.project, &repo.cwd)),
            Ok(()) => match read_status(&repo.project, &repo.cwd).await {
                Ok(status) => out.push(status),
                Err(error) => out.push(failed(&repo.project, &repo.cwd, error)),
            },
            Err(_) if saved_project(allowed, &repo.project) && canon(&repo.cwd).is_ok() && !inside_git(&repo.cwd) => {
                out.push(unmanaged(&repo.project, &repo.cwd));
            }
            Err(error) => out.push(failed(&repo.project, &repo.cwd, error)),
        }
    }
    out
}

fn check_rel_path(path: &str) -> Result<(), String> {
    if path.is_empty() || path.starts_with('-') || path.contains('\0') {
        return Err("文件路径无效".into());
    }
    let candidate = Path::new(path);
    if candidate.is_absolute() || candidate.components().any(|part| matches!(part, std::path::Component::ParentDir)) {
        return Err("文件路径无效".into());
    }
    Ok(())
}

fn text_diff(path: &str, body: &str) -> String {
    let mut out = format!("diff --git a/{path} b/{path}\nnew file mode 100644\n--- /dev/null\n+++ b/{path}\n");
    let lines: Vec<&str> = body.lines().collect();
    out.push_str(&format!("@@ -0,0 +1,{} @@\n", lines.len().max(1)));
    if lines.is_empty() {
        out.push_str("+\n");
    } else {
        for line in lines {
            out.push('+');
            out.push_str(line);
            out.push('\n');
        }
    }
    out
}

pub async fn diff(allowed: &[String], project: &str, cwd: &str, path: &str, staged: bool) -> Result<String, String> {
    ensure_cwd(allowed, project, cwd).await?;
    check_rel_path(path)?;
    let status = read_status(project, cwd).await?;
    let file = status.files.iter().find(|file| file.path == path).ok_or("文件已不在改动列表中")?;
    if file.untracked {
        let full = Path::new(cwd).join(path);
        let bytes = std::fs::read(&full).map_err(|e| format!("无法读取文件：{e}"))?;
        if bytes.len() > DIFF_LIMIT {
            return Err("文件过大，无法显示差异".into());
        }
        if bytes.contains(&0) {
            return Err("二进制文件，无法显示差异".into());
        }
        let body = String::from_utf8(bytes).map_err(|_| "文件不是 UTF-8，无法显示差异".to_string())?;
        return Ok(text_diff(path, &body));
    }
    let args = if staged {
        vec!["diff", "--cached", "--", path]
    } else {
        vec!["diff", "--", path]
    };
    let text = git(cwd, &args, LOCAL_TIMEOUT).await?;
    if text.len() > DIFF_LIMIT {
        return Err("差异过大，无法显示".into());
    }
    if text.trim().is_empty() {
        return Err("没有可显示的差异".into());
    }
    Ok(text)
}

async fn refreshed(allowed: &[String], project: &str, cwd: &str) -> Result<RepoStatus, String> {
    ensure_cwd(allowed, project, cwd).await?;
    read_status(project, cwd).await
}

pub async fn stage(allowed: &[String], project: &str, cwd: &str, paths: Vec<String>) -> Result<RepoStatus, String> {
    ensure_cwd(allowed, project, cwd).await?;
    if paths.is_empty() {
        return Err("请选择要暂存的文件".into());
    }
    for path in &paths {
        check_rel_path(path)?;
    }
    let mut args = vec!["add", "--"];
    let refs: Vec<&str> = paths.iter().map(String::as_str).collect();
    args.extend(refs);
    git(cwd, &args, LOCAL_TIMEOUT).await?;
    refreshed(allowed, project, cwd).await
}

pub async fn unstage(allowed: &[String], project: &str, cwd: &str, paths: Vec<String>) -> Result<RepoStatus, String> {
    ensure_cwd(allowed, project, cwd).await?;
    if paths.is_empty() {
        return Err("请选择要取消暂存的文件".into());
    }
    for path in &paths {
        check_rel_path(path)?;
    }
    let mut args = vec!["restore", "--staged", "--"];
    let refs: Vec<&str> = paths.iter().map(String::as_str).collect();
    args.extend(refs);
    git(cwd, &args, LOCAL_TIMEOUT).await?;
    refreshed(allowed, project, cwd).await
}

pub async fn commit(allowed: &[String], project: &str, cwd: &str, message: &str) -> Result<RepoStatus, String> {
    ensure_cwd(allowed, project, cwd).await?;
    let message = message.trim();
    if message.is_empty() {
        return Err("请填写提交说明".into());
    }
    let status = read_status(project, cwd).await?;
    if !status.files.iter().any(|file| file.staged) {
        return Err("没有已暂存的文件".into());
    }
    git(cwd, &["commit", "-m", message], LOCAL_TIMEOUT).await?;
    refreshed(allowed, project, cwd).await
}

async fn branch_taken(cwd: &str, branch: &str) -> Result<bool, String> {
    let here = canon(cwd)?;
    let raw = git(cwd, &["worktree", "list", "--porcelain"], LOCAL_TIMEOUT).await?;
    let mut current_path: Option<PathBuf> = None;
    for line in raw.lines() {
        if let Some(path) = line.strip_prefix("worktree ") {
            current_path = Path::new(path).canonicalize().ok();
        } else if let Some(name) = line.strip_prefix("branch refs/heads/") {
            if name == branch && current_path.as_ref().is_some_and(|path| !same_path(path, &here)) {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

pub async fn checkout(allowed: &[String], project: &str, cwd: &str, branch: &str) -> Result<RepoStatus, String> {
    ensure_cwd(allowed, project, cwd).await?;
    if branch.is_empty() || branch.starts_with('-') {
        return Err("分支名无效".into());
    }
    let status = read_status(project, cwd).await?;
    if status.dirty > 0 {
        return Err("工作区有未提交改动，不能切换分支".into());
    }
    if !status.detached && status.branch == branch {
        return Ok(status);
    }
    if !status.branches.iter().any(|name| name == branch) {
        return Err("分支不存在".into());
    }
    if branch_taken(cwd, branch).await? {
        return Err(format!("分支 {branch} 已在另一个工作目录检出"));
    }
    git(cwd, &["switch", "--", branch], LOCAL_TIMEOUT).await?;
    refreshed(allowed, project, cwd).await
}

pub async fn pull(allowed: &[String], project: &str, cwd: &str) -> Result<RepoStatus, String> {
    ensure_cwd(allowed, project, cwd).await?;
    git(cwd, &["pull", "--ff-only"], NETWORK_TIMEOUT).await?;
    refreshed(allowed, project, cwd).await
}

fn inside_cwd(cwd: &str, rel: &str) -> Result<std::path::PathBuf, String> {
    check_rel_path(rel)?;
    let root = canon(cwd)?;
    let full = root.join(rel);
    if full.exists() {
        let resolved = full.canonicalize().map_err(|e| format!("无法访问文件：{e}"))?;
        if !resolved.starts_with(&root) {
            return Err("文件路径无效".into());
        }
        return Ok(resolved);
    }
    Ok(full)
}

async fn head_has(cwd: &str, path: &str) -> bool {
    git(cwd, &["cat-file", "-e", &format!("HEAD:{path}")], LOCAL_TIMEOUT).await.is_ok()
}

pub async fn discard(allowed: &[String], project: &str, cwd: &str, paths: Vec<String>, staged: bool) -> Result<RepoStatus, String> {
    ensure_cwd(allowed, project, cwd).await?;
    if paths.is_empty() {
        return Err("请选择要丢弃的文件".into());
    }
    let status = read_status(project, cwd).await?;
    for path in &paths {
        check_rel_path(path)?;
        let file = status.files.iter().find(|file| file.path == *path).ok_or("文件已不在改动列表中")?;
        if staged {
            if !file.staged {
                return Err(format!("{path} 没有已暂存的改动"));
            }
            let mut names = vec![path.as_str()];
            if let Some(orig) = file.orig_path.as_deref() {
                names.push(orig);
            }
            let mut args = vec!["restore", "--source=HEAD", "--staged", "--worktree", "--"];
            args.extend(names);
            git(cwd, &args, LOCAL_TIMEOUT).await?;
            if !head_has(cwd, path).await {
                let full = inside_cwd(cwd, path)?;
                if full.is_file() {
                    std::fs::remove_file(&full).map_err(|e| format!("无法删除文件：{e}"))?;
                }
            }
        } else if file.untracked {
            let full = inside_cwd(cwd, path)?;
            if full.is_file() {
                std::fs::remove_file(&full).map_err(|e| format!("无法删除文件：{e}"))?;
            }
        } else if file.unstaged {
            git(cwd, &["restore", "--worktree", "--", path], LOCAL_TIMEOUT).await?;
        } else {
            return Err(format!("{path} 没有可丢弃的改动"));
        }
    }
    refreshed(allowed, project, cwd).await
}

pub async fn create_branch(allowed: &[String], project: &str, cwd: &str, branch: &str, base: Option<&str>) -> Result<RepoStatus, String> {
    ensure_cwd(allowed, project, cwd).await?;
    let branch = branch.trim();
    if branch.is_empty() || branch.starts_with('-') {
        return Err("分支名无效".into());
    }
    git(cwd, &["check-ref-format", &format!("refs/heads/{branch}")], LOCAL_TIMEOUT)
        .await
        .map_err(|_| "分支名无效".to_string())?;
    let status = read_status(project, cwd).await?;
    if status.branches.iter().any(|name| name == branch) {
        return Err("分支已存在".into());
    }
    let start = match base.map(str::trim).filter(|name| !name.is_empty()) {
        Some(base) => {
            if base.starts_with('-') || !status.branches.iter().any(|name| name == base) {
                return Err("起始分支不存在".into());
            }
            if status.dirty > 0 && (status.detached || status.branch != base) {
                return Err("工作区有未提交改动时，只能从当前分支创建".into());
            }
            Some(format!("refs/heads/{base}"))
        }
        None => None,
    };
    match start.as_deref() {
        Some(start) => git(cwd, &["switch", "-c", branch, start], LOCAL_TIMEOUT).await?,
        None => git(cwd, &["switch", "-c", branch], LOCAL_TIMEOUT).await?,
    };
    refreshed(allowed, project, cwd).await
}

pub async fn delete_branch(allowed: &[String], project: &str, cwd: &str, branch: &str) -> Result<RepoStatus, String> {
    ensure_cwd(allowed, project, cwd).await?;
    let branch = branch.trim();
    if branch.is_empty() || branch.starts_with('-') {
        return Err("分支名无效".into());
    }
    git(cwd, &["check-ref-format", &format!("refs/heads/{branch}")], LOCAL_TIMEOUT)
        .await
        .map_err(|_| "分支名无效".to_string())?;
    let status = read_status(project, cwd).await?;
    if !status.branches.iter().any(|name| name == branch) {
        return Err("分支不存在".into());
    }
    if !status.detached && status.branch == branch {
        return Err("不能删除当前分支".into());
    }
    if branch_taken(cwd, branch).await? {
        return Err(format!("分支 {branch} 已在另一个工作目录检出"));
    }
    git(cwd, &["branch", "-d", "--", branch], LOCAL_TIMEOUT).await?;
    refreshed(allowed, project, cwd).await
}

pub async fn fetch(allowed: &[String], project: &str, cwd: &str) -> Result<RepoStatus, String> {
    ensure_cwd(allowed, project, cwd).await?;
    git(cwd, &["fetch"], NETWORK_TIMEOUT).await?;
    refreshed(allowed, project, cwd).await
}

pub async fn history(allowed: &[String], project: &str, cwd: &str) -> Result<Vec<GitCommit>, String> {
    ensure_cwd(allowed, project, cwd).await?;
    let raw = match git(
        cwd,
        &["log", "-n", "100", "--pretty=format:%H%x1f%h%x1f%an%x1f%at%x1f%s%x1e"],
        LOCAL_TIMEOUT,
    )
    .await
    {
        Ok(raw) => raw,
        Err(error) if error.contains("does not have any commits") || error.contains("bad revision") => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let mut commits = Vec::new();
    for record in raw.split('\u{1e}') {
        let record = record.trim_matches(['\r', '\n']);
        if record.is_empty() {
            continue;
        }
        let mut parts = record.split('\u{1f}');
        let hash = parts.next().unwrap_or("").trim().to_string();
        let short = parts.next().unwrap_or("").trim().to_string();
        let author = parts.next().unwrap_or("").trim().to_string();
        let time = parts.next().unwrap_or("").trim().parse().unwrap_or(0);
        let subject = parts.next().unwrap_or("").trim().to_string();
        if hash.is_empty() {
            continue;
        }
        commits.push(GitCommit { hash, short, subject, author, time });
    }
    Ok(commits)
}

fn check_hash(hash: &str) -> Result<(), String> {
    if hash.len() < 7 || hash.len() > 64 || !hash.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return Err("提交编号无效".into());
    }
    Ok(())
}

pub async fn commit_diff(allowed: &[String], project: &str, cwd: &str, hash: &str) -> Result<String, String> {
    ensure_cwd(allowed, project, cwd).await?;
    check_hash(hash)?;
    let text = git(cwd, &["show", "--format=", "--patch", "--no-color", hash], LOCAL_TIMEOUT).await?;
    if text.len() > DIFF_LIMIT {
        return Err("差异过大，无法显示".into());
    }
    if text.trim().is_empty() {
        return Err("这次提交没有可显示的差异".into());
    }
    Ok(text)
}

pub async fn push(allowed: &[String], project: &str, cwd: &str) -> Result<RepoStatus, String> {
    ensure_cwd(allowed, project, cwd).await?;
    let upstream = git(cwd, &["rev-parse", "--abbrev-ref", "@{upstream}"], LOCAL_TIMEOUT).await;
    if upstream.is_ok() {
        git(cwd, &["push"], NETWORK_TIMEOUT).await?;
    } else {
        let remotes = git(cwd, &["remote"], LOCAL_TIMEOUT).await?;
        if !remotes.lines().any(|name| name.trim() == "origin") {
            return Err("当前分支没有上游，也没有 origin 远程".into());
        }
        git(cwd, &["push", "-u", "origin", "HEAD"], NETWORK_TIMEOUT).await?;
    }
    refreshed(allowed, project, cwd).await
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn init_repo(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dedsi-git-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.to_string_lossy().to_string();
        git(&path, &["init", "-b", "main"], LOCAL_TIMEOUT).await.unwrap();
        git(&path, &["config", "user.email", "dedsi@example.com"], LOCAL_TIMEOUT).await.unwrap();
        git(&path, &["config", "user.name", "Dedsi"], LOCAL_TIMEOUT).await.unwrap();
        std::fs::write(dir.join("readme.txt"), "hello\n").unwrap();
        git(&path, &["add", "readme.txt"], LOCAL_TIMEOUT).await.unwrap();
        git(&path, &["commit", "-m", "init"], LOCAL_TIMEOUT).await.unwrap();
        dir
    }

    #[tokio::test]
    async fn stage_commit_and_refuse_dirty_switch() {
        let dir = init_repo("basic").await;
        let path = dir.to_string_lossy().to_string();
        let allowed = vec![path.clone()];
        std::fs::write(dir.join("readme.txt"), "hello\nworld\n").unwrap();
        let dirty = overview(&allowed, vec![RepoRef { project: path.clone(), cwd: path.clone() }]).await;
        assert_eq!(dirty[0].dirty, 1);
        assert!(dirty[0].files[0].unstaged);
        let staged = stage(&allowed, &path, &path, vec!["readme.txt".into()]).await.unwrap();
        assert!(staged.files[0].staged);
        let committed = commit(&allowed, &path, &path, "update readme").await.unwrap();
        assert_eq!(committed.dirty, 0);
        git(&path, &["switch", "-c", "topic"], LOCAL_TIMEOUT).await.unwrap();
        std::fs::write(dir.join("readme.txt"), "changed\n").unwrap();
        let err = checkout(&allowed, &path, &path, "main").await.unwrap_err();
        assert!(err.contains("未提交"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_uses_the_new_path() {
        let files = parse_status("R  b.txt\0a.txt\0");
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].path, "b.txt");
        assert_eq!(files[0].orig_path.as_deref(), Some("a.txt"));
        assert!(files[0].staged);
    }

    #[tokio::test]
    async fn discard_history_and_create_branch() {
        let dir = init_repo("discard").await;
        let path = dir.to_string_lossy().to_string();
        let allowed = vec![path.clone()];
        std::fs::write(dir.join("readme.txt"), "changed\n").unwrap();
        std::fs::write(dir.join("extra.txt"), "extra\n").unwrap();
        let discarded = discard(&allowed, &path, &path, vec!["readme.txt".into(), "extra.txt".into()], false).await.unwrap();
        assert_eq!(discarded.dirty, 0);
        assert_eq!(std::fs::read_to_string(dir.join("readme.txt")).unwrap().replace("\r\n", "\n"), "hello\n");
        assert!(!dir.join("extra.txt").exists());
        let created = create_branch(&allowed, &path, &path, "topic", None).await.unwrap();
        assert_eq!(created.branch, "topic");
        let current = delete_branch(&allowed, &path, &path, "topic").await.unwrap_err();
        assert!(current.contains("当前分支"));
        checkout(&allowed, &path, &path, "main").await.unwrap();
        let deleted = delete_branch(&allowed, &path, &path, "topic").await.unwrap();
        assert_eq!(deleted.branch, "main");
        assert!(!deleted.branches.iter().any(|name| name == "topic"));
        let commits = history(&allowed, &path, &path).await.unwrap();
        assert_eq!(commits[0].subject, "init");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn overview_marks_a_plain_folder_unmanaged() {
        let dir = std::env::temp_dir().join(format!("dedsi-git-{}-plain", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.to_string_lossy().to_string();
        let allowed = vec![path.clone()];
        let plain = overview(&allowed, vec![RepoRef { project: path.clone(), cwd: path.clone() }]).await;
        assert!(plain[0].unmanaged);
        assert!(!plain[0].ok);
        assert!(plain[0].error.is_none());

        let repo = init_repo("managed").await;
        let repo_path = repo.to_string_lossy().to_string();
        let managed = overview(&[repo_path.clone()], vec![RepoRef { project: repo_path.clone(), cwd: repo_path }]).await;
        assert!(!managed[0].unmanaged);
        assert!(managed[0].ok);
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&repo);
    }
}
