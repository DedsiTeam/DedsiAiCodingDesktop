pub mod acp;
pub mod agy;
pub mod codex;
pub mod grok;
pub mod jsonrpc;

use anyhow::Result;
use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::sync::Arc;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

impl Choice {
    pub fn new(id: &str, name: &str) -> Self {
        Self { id: id.into(), name: name.into(), description: None }
    }

    pub fn described(id: &str, name: &str, description: &str) -> Self {
        Self { id: id.into(), name: name.into(), description: Some(description.into()) }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SessionConfig {
    pub model: Option<String>,
    pub models: Vec<Choice>,
    pub mode: Option<String>,
    pub modes: Vec<Choice>,
    pub effort: Option<String>,
    pub efforts: Vec<Choice>,
    pub permission: Option<String>,
    pub permissions: Vec<Choice>,
    /// Effort levels offered by each model, used before a session exists.
    pub model_efforts: std::collections::HashMap<String, Vec<Choice>>,
}

impl SessionConfig {
    /// Selects the preferred model, effort and mode when the agent offers them.
    pub fn prefer(&mut self, model: &str, effort: &str, mode: &str) {
        let has = |list: &[Choice], v: &str| list.iter().any(|c| c.id == v);
        if has(&self.models, model) {
            self.model = Some(model.into());
        }
        if let Some(list) = self.model.as_ref().and_then(|m| self.model_efforts.get(m)) {
            self.efforts = list.clone();
            if !self.effort.as_deref().is_some_and(|e| has(&self.efforts, e)) {
                self.effort = self.efforts.first().map(|c| c.id.clone());
            }
        }
        if has(&self.efforts, effort) {
            self.effort = Some(effort.into());
        }
        if has(&self.modes, mode) {
            self.mode = Some(mode.into());
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    pub id: String,
    pub title: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedSession {
    pub id: String,
    pub config: SessionConfig,
    pub history: Vec<AgentEvent>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageInput {
    pub mime_type: String,
    pub data: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionOption {
    pub id: String,
    pub name: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AgentEvent {
    UserMessage { text: String, image: Option<String>, message_id: Option<String> },
    Text { text: String },
    Thought { text: String },
    Tool {
        id: String,
        tool: Option<String>,
        title: Option<String>,
        status: Option<String>,
        input: Option<String>,
        output: Option<String>,
    },
    Plan { entries: Vec<PlanEntry> },
    Permission { request_id: String, title: String, detail: String, options: Vec<PermissionOption> },
    Question { request_id: String, questions: Vec<Question> },
    PlanApproval { request_id: String, title: String, content: String },
    PermissionResolved { request_id: String },
    Title { title: String },
    Config { config: SessionConfig },
    TurnEnd { stop_reason: String, error: Option<String> },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Question {
    pub question: String,
    pub options: Vec<QuestionOption>,
    pub multi_select: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct QuestionOption {
    pub label: String,
    pub description: String,
}

/// User reply to a question or plan approval request.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum InteractionReply {
    Answers { answers: std::collections::HashMap<String, Vec<String>> },
    Plan { approved: bool, feedback: Option<String> },
    Skip,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlanEntry {
    pub content: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionEvent {
    pub agent: String,
    pub session_id: String,
    pub event: AgentEvent,
}

pub type EventSink = Arc<dyn Fn(SessionEvent) + Send + Sync>;

#[async_trait]
pub trait AgentAdapter: Send + Sync {
    async fn defaults(&self) -> Result<SessionConfig>;
    async fn list_sessions(&self, cwd: &str) -> Result<Vec<SessionSummary>>;
    async fn create_session(&self, cwd: &str) -> Result<OpenedSession>;
    async fn load_session(&self, id: &str, cwd: &str) -> Result<OpenedSession>;
    async fn prompt(&self, id: &str, text: String, images: Vec<ImageInput>) -> Result<()>;
    async fn cancel(&self, id: &str) -> Result<()>;
    async fn respond_permission(&self, request_id: &str, option_id: &str) -> Result<()>;
    async fn respond_interaction(&self, request_id: &str, reply: InteractionReply) -> Result<()>;
    async fn set_model(&self, id: &str, model: &str) -> Result<SessionConfig>;
    async fn set_mode(&self, id: &str, mode: &str) -> Result<SessionConfig>;
    async fn set_effort(&self, id: &str, effort: &str) -> Result<SessionConfig>;
    async fn set_permission(&self, id: &str, permission: &str) -> Result<SessionConfig>;
    async fn rename_session(&self, id: &str, cwd: &str, title: &str) -> Result<()>;
    async fn delete_session(&self, id: &str, cwd: &str) -> Result<()>;
    fn shutdown(&self);
}
