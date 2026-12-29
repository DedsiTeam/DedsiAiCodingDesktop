use serde::Serialize;
use std::path::Path;
use tokio::process::Command;

#[derive(Serialize, Debug)]
pub struct Tree {
    path: String,
    branch: String,
}

#[derive(Serialize)]
pub struct Repository {
    trees: Vec<Tree>,
    branches: Vec<String>,
    head: String,
}

async fn git(project: &str, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("git");
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let output = cmd
        .current_dir(project)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
        .await
        .map_err(|e| format!("无法运行 Git，请检查安装和项目目录：{e}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    String::from_utf8(output.stdout).map_err(|_| "Git 路径或分支名不是 UTF-8".into())
}

async fn root(project: &str) -> Result<(), String> {
    if !Path::new(project).is_absolute()
        || !git(project, &["rev-parse", "--show-prefix"])
            .await?
            .trim_end_matches(['\r', '\n'])
            .is_empty()
    {
        return Err("请先选择 Git 仓库根目录".into());
    }
    Ok(())
}

async fn trees(project: &str) -> Result<Vec<Tree>, String> {
    root(project).await?;
    let current = Path::new(project)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let raw = git(project, &["worktree", "list", "--porcelain", "-z"]).await?;
    let mut result = Vec::new();
    for record in raw.split("\0\0") {
        let mut fields = record.split('\0');
        let Some(path) = fields.next().and_then(|s| s.strip_prefix("worktree ")) else {
            continue;
        };
        let dir = Path::new(path);
        if !dir.join(".git").exists() || dir.canonicalize().ok().as_ref() == Some(&current) {
            continue;
        }
        let branch = fields
            .find_map(|s| s.strip_prefix("branch refs/heads/"))
            .unwrap_or("detached HEAD");
        result.push(Tree {
            path: dir.to_string_lossy().into_owned(),
            branch: branch.into(),
        });
    }
    Ok(result)
}

#[tauri::command]
pub async fn worktree_info(project: String) -> Result<Repository, String> {
    let trees = trees(&project).await?;
    let head = git(&project, &["rev-parse", "--short", "HEAD"])
        .await
        .map_err(|_| "仓库需要至少一次提交才能创建 Worktree".to_string())?;
    let branches = git(
        &project,
        &["for-each-ref", "--format=%(refname:strip=2)", "refs/heads/"],
    )
    .await?;
    Ok(Repository {
        trees,
        branches: branches.lines().map(String::from).collect(),
        head: head.trim().into(),
    })
}

#[tauri::command]
pub async fn check_worktree(project: String, path: String) -> Result<(), String> {
    if !trees(&project).await?.iter().any(|t| t.path == path) {
        return Err(format!("Worktree 已失效，请重新选择工作目录：{path}"));
    }
    root(&path).await?;
    let common = |s: String| {
        Path::new(s.trim_end_matches(['\r', '\n']))
            .canonicalize()
            .map_err(|e| e.to_string())
    };
    let args = &["rev-parse", "--path-format=absolute", "--git-common-dir"];
    if common(git(&project, args).await?)? != common(git(&path, args).await?)? {
        return Err("该目录不属于当前仓库".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn create_worktree(
    project: String,
    branch: String,
    base: Option<String>,
) -> Result<String, String> {
    root(&project).await?;
    if branch.is_empty()
        || branch.starts_with('-')
        || branch.starts_with("@{")
        || git(&project, &["check-ref-format", "--branch", &branch])
            .await
            .is_err()
    {
        return Err("分支名无效，请使用例如 feature/login 的名称".into());
    }
    let start = base
        .map(|b| format!("refs/heads/{b}"))
        .unwrap_or_else(|| "HEAD".into());
    let repo = Path::new(&project);
    let name = repo
        .file_name()
        .and_then(|v| v.to_str())
        .ok_or("无法确定仓库名称")?;
    let target = repo.with_file_name(format!("{name}--{}", branch.replace('/', "-")));
    if target.try_exists().map_err(|e| e.to_string())? {
        return Err(format!(
            "目录已存在，请更换分支名或选择已有 Worktree：{}",
            target.display()
        ));
    }
    let path = target.to_str().ok_or("目录名无效")?;
    git(
        &project,
        &["worktree", "add", "-b", &branch, "--", path, &start],
    )
    .await?;
    let canonical = target.canonicalize().map_err(|e| e.to_string())?;
    trees(&project)
        .await?
        .into_iter()
        .find(|t| Path::new(&t.path).canonicalize().ok().as_ref() == Some(&canonical))
        .map(|t| t.path)
        .ok_or_else(|| format!("已创建，请重新选择 Worktree：{path}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn isolated_checkout() {
        let dir = std::env::temp_dir().join(format!(
            "dedsi-test-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_micros()
        ));
        let repo = dir.join("测试 repo");
        std::fs::create_dir_all(&repo).unwrap();
        let p = repo.to_str().unwrap();
        git(p, &["init", "-b", "main"]).await.unwrap();
        assert!(worktree_info(p.into()).await.is_err());
        git(
            p,
            &[
                "-c",
                "user.name=Test",
                "-c",
                "user.email=test@example.org",
                "commit",
                "--no-gpg-sign",
                "--allow-empty",
                "-m",
                "init",
            ],
        )
        .await
        .unwrap();
        std::fs::write(repo.join("local"), "keep").unwrap();
        for invalid in ["--force", "bad name", "main"] {
            assert!(create_worktree(p.into(), invalid.into(), None)
                .await
                .is_err());
        }
        let path = create_worktree(p.into(), "feature/test".into(), Some("main".into()))
            .await
            .unwrap();
        check_worktree(p.into(), path.clone()).await.unwrap();
        assert!(!Path::new(&path).join("local").exists());
        assert_eq!(
            worktree_info(p.into()).await.unwrap().trees[0].branch,
            "feature/test"
        );
        assert_eq!(
            git(p, &["branch", "--show-current"]).await.unwrap().trim(),
            "main"
        );
        git(p, &["worktree", "remove", &path]).await.unwrap();
        assert!(check_worktree(p.into(), path).await.is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
