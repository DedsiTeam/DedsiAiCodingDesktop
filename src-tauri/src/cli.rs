use crate::{agents, CmdResult};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{process::Command, time::timeout};

fn executable(agent: &str) -> CmdResult<Option<PathBuf>> {
    match agent {
        "grok" => Ok(agents::grok::find_executable()),
        "agy" => Ok(agents::agy::find_executable()),
        "codex" => Ok(agents::codex::find_executable()),
        _ => Err("不支持的 CLI".into()),
    }
}

async fn run(path: &Path, args: &[&str], seconds: u64) -> CmdResult<String> {
    let mut cmd = Command::new(path);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd.args(args).stdin(Stdio::null()).kill_on_drop(true);
    let output = timeout(Duration::from_secs(seconds), cmd.output())
        .await
        .map_err(|_| "命令超时，请重新检测版本".to_string())?
        .map_err(|e| e.to_string())?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    if !output.status.success() {
        let reason = if stderr.trim().is_empty() {
            &stdout
        } else {
            &stderr
        };
        return Err(reason
            .trim()
            .lines()
            .last()
            .map(|s| s.chars().take(240).collect())
            .unwrap_or_else(|| output.status.to_string()));
    }
    Ok(if stdout.trim().is_empty() {
        stderr
    } else {
        stdout
    }
    .trim()
    .to_owned())
}

fn version(text: &str) -> CmdResult<String> {
    text.split_whitespace()
        .map(|word| word.trim_start_matches('v'))
        .find(|word| word.starts_with(|c: char| c.is_ascii_digit()) && word.contains('.'))
        .map(str::to_owned)
        .ok_or_else(|| "未能读取版本号".into())
}

#[tauri::command]
pub async fn cli_version(agent: String) -> CmdResult<Option<String>> {
    let Some(path) = executable(&agent)? else {
        return Ok(None);
    };
    version(&run(&path, &["--version"], 10).await?).map(Some)
}

fn newer(current: &str, latest: &str) -> CmdResult<Option<String>> {
    let parse =
        |s: &str| semver::Version::parse(s.trim_start_matches('v')).map_err(|e| e.to_string());
    let latest = parse(latest)?;
    Ok(latest
        .cmp_precedence(&parse(current)?)
        .is_gt()
        .then(|| latest.to_string()))
}

#[derive(serde::Deserialize)]
struct Release {
    version: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct GrokCheck {
    latest_version: String,
    update_available: bool,
}

#[tauri::command]
pub async fn cli_update_available(agent: String, current: String) -> CmdResult<Option<String>> {
    let url = match agent.as_str() {
        "grok" => {
            let path = executable(&agent)?.ok_or("未检测到 Grok")?;
            let json = run(&path, &["update", "--check", "--json"], 12).await?;
            let check: GrokCheck = serde_json::from_str(&json).map_err(|e| e.to_string())?;
            return if check.update_available {
                newer(&current, &check.latest_version)
            } else {
                Ok(None)
            };
        }
        "agy" => {
            let os = match std::env::consts::OS {
                "macos" => "darwin",
                os => os,
            };
            let arch = match std::env::consts::ARCH {
                "aarch64" => "arm64",
                "x86_64" => "amd64",
                _ => return Err("不支持的架构".into()),
            };
            format!("https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/{os}_{arch}.json")
        }
        "codex" => "https://registry.npmjs.org/@openai%2fcodex/latest".to_owned(),
        _ => return Err("不支持的 CLI".into()),
    };
    let release = reqwest::Client::new()
        .get(url)
        .timeout(Duration::from_secs(12))
        .send()
        .await
        .and_then(|response| response.error_for_status())
        .map_err(|e| e.to_string())?
        .json::<Release>()
        .await
        .map_err(|e| e.to_string())?;
    newer(&current, &release.version)
}

#[tauri::command]
pub async fn update_cli(agent: String) -> CmdResult<()> {
    let path = executable(&agent)?.ok_or("未检测到该 CLI")?;
    run(&path, &["update"], 300).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_offer_newer_versions() {
        assert_eq!(newer("1.9.9", "1.10.0").unwrap().as_deref(), Some("1.10.0"));
        assert_eq!(newer("1.6.5", "1.6.5").unwrap(), None);
        assert_eq!(newer("2.0.31", "2.0.30").unwrap(), None);
        assert_eq!(newer("1.0.0", "1.0.0+build").unwrap(), None);
        assert!(newer("0.180.0", "invalid").is_err());
    }

    #[tokio::test]
    #[ignore = "requires installed CLIs and network access"]
    async fn live_update_checks() {
        for agent in ["grok", "agy", "codex"] {
            let current = cli_version(agent.into()).await.unwrap().unwrap();
            let update = cli_update_available(agent.into(), current.clone())
                .await
                .unwrap();
            println!("{agent} {current}: {update:?}");
        }
    }

    #[test]
    fn cli_versions() {
        assert_eq!(
            version("grok 2.0.31 (6601fc1d2a9d, public 1.0.122) [unified]").unwrap(),
            "2.0.31"
        );
        assert_eq!(version("1.6.5\n").unwrap(), "1.6.5");
        assert_eq!(version("codex-cli 0.180.0").unwrap(), "0.180.0");
        assert!(version("").is_err());
        assert!(executable("/bin/sh").is_err());
    }
}
