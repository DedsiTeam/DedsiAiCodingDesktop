use crate::agents::acp::home_dir;
use crate::agents::grok;
use crate::agents::jsonrpc::{hidden_command, RpcClient};
use anyhow::{anyhow, bail, Result};
use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quota {
    pub agent: String,
    pub installed: bool,
    pub plan: Option<String>,
    pub account: Option<String>,
    /// Unix milliseconds when the current subscription period ends.
    pub expires_at: Option<i64>,
    pub groups: Vec<QuotaGroup>,
    pub note: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaGroup {
    pub name: Option<String>,
    pub description: Option<String>,
    pub windows: Vec<QuotaWindow>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaWindow {
    pub label: String,
    /// Percentage of the allowance already used, 0–100.
    pub used_percent: f64,
    /// Unix milliseconds.
    pub resets_at: Option<i64>,
}

const TIMEOUT: Duration = Duration::from_secs(45);

pub async fn fetch(agent: &str) -> Quota {
    let mut q = Quota { agent: agent.to_owned(), ..Default::default() };
    let exe = match agent {
        "grok" => grok::find_executable(),
        "agy" => find_agy(),
        "codex" => find_codex(),
        _ => None,
    };
    let Some(exe) = exe else { return q };
    q.installed = true;
    let result = tokio::time::timeout(TIMEOUT, async {
        match agent {
            "grok" => grok_quota(&exe, &mut q).await,
            "agy" => agy_quota(&exe, &mut q).await,
            _ => codex_quota(&exe, &mut q).await,
        }
    })
    .await
    .unwrap_or_else(|_| Err(anyhow!("获取额度超时")));
    if let Err(e) = result {
        q.error = Some(e.to_string());
    }
    q
}

fn exe_name(name: &str) -> String {
    if cfg!(windows) { format!("{name}.exe") } else { name.to_owned() }
}

fn on_path(name: &str) -> Option<PathBuf> {
    let file = exe_name(name);
    std::env::split_paths(&std::env::var_os("PATH")?).map(|d| d.join(&file)).find(|p| p.is_file())
}

fn local_app_data() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from)
}

fn find_agy() -> Option<PathBuf> {
    on_path("agy").or_else(|| {
        let p = local_app_data()?.join("agy").join("bin").join(exe_name("agy"));
        p.is_file().then_some(p)
    })
}

fn find_codex() -> Option<PathBuf> {
    on_path("codex").or_else(|| {
        let root = local_app_data()?.join("OpenAI").join("Codex").join("bin");
        std::fs::read_dir(root)
            .ok()?
            .flatten()
            .map(|e| e.path().join(exe_name("codex")))
            .filter(|p| p.is_file())
            .max_by_key(|p| p.metadata().and_then(|m| m.modified()).ok())
    })
}

async fn run(exe: &Path, args: &[&str]) -> Result<String> {
    let out = hidden_command(exe)
        .args(args)
        .current_dir(home_dir())
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .output()
        .await?;
    let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        let msg = if stderr.trim().is_empty() { stdout.trim() } else { stderr.trim() };
        bail!("{}", msg.lines().last().unwrap_or("命令执行失败"));
    }
    Ok(stdout)
}

async fn run_json(exe: &Path, args: &[&str]) -> Result<Value> {
    let text = run(exe, args).await?;
    let start = text.find('{').ok_or_else(|| anyhow!("{}", text.trim()))?;
    Ok(serde_json::from_str(text[start..].trim())?)
}

fn text(v: &Value) -> Option<String> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned)
}

fn rfc3339(v: &Value) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(v.as_str()?).ok().map(|d| d.timestamp_millis())
}

fn period_label(period: &str) -> String {
    match period {
        "5h" | "five_hour" => "5 小时".into(),
        "daily" | "day" => "每日".into(),
        "weekly" | "week" => "每周".into(),
        "monthly" | "month" => "每月".into(),
        "" => "额度".into(),
        other => other.into(),
    }
}

fn minutes_label(mins: i64) -> String {
    match mins {
        10080 => "每周".into(),
        1440 => "每日".into(),
        m if m >= 1440 && m % 1440 == 0 => format!("{} 天", m / 1440),
        m if m >= 60 && m % 60 == 0 => format!("{} 小时", m / 60),
        m if m > 0 => format!("{m} 分钟"),
        _ => "额度".into(),
    }
}

async fn grok_quota(exe: &Path, q: &mut Quota) -> Result<()> {
    let (usage, about, expires) = tokio::join!(
        run_json(exe, &["usage", "--json"]),
        run_json(exe, &["about", "--json"]),
        grok_expires_at()
    );
    q.expires_at = expires;
    if let Ok(about) = &about {
        q.plan = text(&about["subscriptionTier"]);
        q.account = text(&about["userEmail"]);
    }
    let u = usage?;
    if let Some(plan) = text(&u["plan"]) {
        q.plan = Some(plan);
    }
    let Some(used) = u["usedPercent"].as_f64() else {
        bail!("{}", text(&u["message"]).or_else(|| text(&u["status"])).unwrap_or_else(|| "暂无额度信息".into()));
    };
    q.groups.push(QuotaGroup {
        name: None,
        description: None,
        windows: vec![QuotaWindow {
            label: period_label(u["period"].as_str().unwrap_or_default()),
            used_percent: used.clamp(0.0, 100.0),
            resets_at: rfc3339(&u["resetsAt"]),
        }],
    });
    Ok(())
}

async fn agy_quota(exe: &Path, q: &mut Quota) -> Result<()> {
    let status = run(exe, &["login", "--status"]).await.map_err(|_| anyhow!("未登录"))?;
    q.account = status
        .split_whitespace()
        .find(|w| w.contains('@'))
        .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()).to_owned());
    let (usage, tier) = tokio::join!(run_json(exe, &["usage", "--json"]), agy_tier(exe, &status));
    q.plan = tier.ok().flatten();
    let u = usage?;
    let groups = u["command"]["data"]["groups"].as_array().ok_or_else(|| anyhow!("暂无额度信息"))?;
    for g in groups {
        let mut windows: Vec<QuotaWindow> = g["buckets"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|b| {
                let remaining = b["remaining_fraction"].as_f64().unwrap_or(0.0);
                b["id"].as_str()?;
                Some(QuotaWindow {
                    label: period_label(b["window"].as_str().unwrap_or_default()),
                    used_percent: ((1.0 - remaining) * 100.0).clamp(0.0, 100.0),
                    resets_at: rfc3339(&b["reset_time"]),
                })
            })
            .collect();
        windows.sort_by_key(|w| w.label == "每周");
        q.groups.push(QuotaGroup { name: text(&g["name"]), description: text(&g["description"]), windows });
    }
    Ok(())
}

/// Shuts the helper process down when the lookup finishes or times out.
struct Helper(Arc<RpcClient>);

impl Drop for Helper {
    fn drop(&mut self) {
        self.0.kill();
    }
}

fn helper(exe: &Path, args: &[&str]) -> Result<Helper> {
    Ok(Helper(RpcClient::spawn(exe, args, &home_dir(), |_| {})?))
}

async fn agy_tier(exe: &Path, status: &str) -> Result<Option<String>> {
    let method = if status.contains("Google OAuth") {
        "oauth-personal"
    } else if status.to_lowercase().contains("api key") {
        "gemini-api-key"
    } else {
        return Ok(None);
    };
    let h = helper(exe, &["acp"])?;
    h.0.request(
        "initialize",
        json!({"protocolVersion": 1, "clientCapabilities": {}, "clientInfo": {"name": "DedsiAiCodingDesktop", "version": env!("CARGO_PKG_VERSION")}}),
    )
    .await?;
    let res = tokio::time::timeout(Duration::from_secs(15), h.0.request("authenticate", json!({"methodId": method})))
        .await
        .map_err(|_| anyhow!("timeout"))??;
    Ok(text(&res["_meta"]["antigravity"]["tier"]["name"]))
}

fn millis(v: &Value) -> Option<i64> {
    if let Some(n) = v.as_i64() {
        return Some(if n < 10_000_000_000 { n * 1000 } else { n });
    }
    let s = v.as_str()?.trim();
    if let Ok(n) = s.parse::<i64>() {
        return Some(if n < 10_000_000_000 { n * 1000 } else { n });
    }
    rfc3339(v)
}

fn grok_session_token() -> Option<String> {
    let raw = std::fs::read_to_string(home_dir().join(".grok").join("auth.json")).ok()?;
    let auth: Value = serde_json::from_str(&raw).ok()?;
    let entries = auth.as_object()?;
    let preferred = entries.get("cursor::session").and_then(|v| text(&v["key"]));
    preferred.or_else(|| entries.values().find_map(|v| text(&v["key"])))
}

async fn grok_expires_at() -> Option<i64> {
    let token = grok_session_token()?;
    let client = reqwest::Client::builder().timeout(Duration::from_secs(15)).build().ok()?;
    let res = client
        .post("https://api2.cursor.sh/aiserver.v1.DashboardService/GetPlanInfo")
        .bearer_auth(token)
        .header("Connect-Protocol-Version", "1")
        .json(&json!({}))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let body: Value = res.json().await.ok()?;
    millis(&body["planInfo"]["billingCycleEnd"])
}

fn codex_home() -> PathBuf {
    std::env::var_os("CODEX_HOME").map(PathBuf::from).unwrap_or_else(|| home_dir().join(".codex"))
}

fn codex_expires_at() -> Option<i64> {
    let raw = std::fs::read_to_string(codex_home().join("auth.json")).ok()?;
    let auth: Value = serde_json::from_str(&raw).ok()?;
    let token = auth["tokens"]["id_token"].as_str()?;
    let payload = token.split('.').nth(1)?;
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload)
        .or_else(|_| base64::engine::general_purpose::URL_SAFE.decode(payload))
        .ok()?;
    let claims: Value = serde_json::from_slice(&bytes).ok()?;
    rfc3339(&claims["https://api.openai.com/auth"]["chatgpt_subscription_active_until"])
}

fn codex_plan(plan: &str) -> String {
    plan.split('_')
        .map(|w| {
            let mut c = w.chars();
            c.next().map(|f| f.to_uppercase().chain(c).collect::<String>()).unwrap_or_default()
        })
        .collect::<Vec<_>>()
        .join(" ")
}

async fn codex_quota(exe: &Path, q: &mut Quota) -> Result<()> {
    let h = helper(exe, &["app-server"])?;
    h.0.request(
        "initialize",
        json!({"clientInfo": {"name": "DedsiAiCodingDesktop", "version": env!("CARGO_PKG_VERSION")}}),
    )
    .await?;
    h.0.notify("initialized", json!({}))?;
    let account = match h.0.request("account/read", json!({"refreshToken": true})).await {
        Ok(account) => account,
        Err(_) => h.0.request("account/read", json!({"refreshToken": false})).await?,
    };
    let acc = &account["account"];
    if acc.is_null() {
        bail!("未登录");
    }
    q.account = text(&acc["email"]);
    q.plan = text(&acc["planType"]).map(|p| codex_plan(&p));
    if acc["type"] == "apiKey" {
        q.plan = Some("API Key".into());
        q.note = Some("API Key 按量计费".into());
        return Ok(());
    }
    q.expires_at = codex_expires_at();
    let res = h.0.request("account/rateLimits/read", json!({})).await?;
    let limits = &res["rateLimits"];
    if q.plan.is_none() {
        q.plan = text(&limits["planType"]).map(|p| codex_plan(&p));
    }
    let windows: Vec<QuotaWindow> = ["primary", "secondary"]
        .iter()
        .filter_map(|k| {
            let w = &limits[*k];
            Some(QuotaWindow {
                label: minutes_label(w["windowDurationMins"].as_i64().unwrap_or(0)),
                used_percent: w["usedPercent"].as_f64()?.clamp(0.0, 100.0),
                resets_at: w["resetsAt"].as_i64().map(|s| s * 1000),
            })
        })
        .collect();
    if windows.is_empty() {
        bail!("暂无额度信息");
    }
    q.groups.push(QuotaGroup { name: None, description: None, windows });
    let credits = &limits["credits"];
    if credits["hasCredits"] == true {
        if let Some(balance) = text(&credits["balance"]) {
            q.note = Some(format!("Credits 余额 {balance}"));
        }
    }
    Ok(())
}
