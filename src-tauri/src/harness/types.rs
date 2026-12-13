use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HarnessThread {
    pub id: String,
    pub title: String,
    pub workspace_root: String,
    #[serde(default)]
    pub worktree_path: Option<String>,
    #[serde(default)]
    pub branch: Option<String>,
    pub provider: String,
    pub model: String,
    pub permission_mode: String,
    #[serde(default)]
    pub provider_session_id: Option<String>,
    pub status: String,
    #[serde(default)]
    pub unread: bool,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub settled: bool,
    #[serde(default)]
    pub archived: bool,
    #[serde(default)]
    pub snoozed_until: Option<u64>,
    #[serde(default)]
    pub parent_thread_id: Option<String>,
    #[serde(default)]
    pub pr_urls: Vec<String>,
    #[serde(default)]
    pub issue_urls: Vec<String>,
    pub created_at: u64,
    pub updated_at: u64,
    #[serde(default)]
    pub turn_count: usize,
    #[serde(default)]
    pub input_tokens: u64,
    #[serde(default)]
    pub output_tokens: u64,
    #[serde(default)]
    pub last_duration_ms: u64,
    #[serde(default)]
    pub current_step: usize,
    #[serde(default)]
    pub max_steps: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HarnessMcpServerConfig {
    pub id: String,
    pub name: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: std::collections::HashMap<String, String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessMcpToolInfo {
    pub server_id: String,
    pub server_name: String,
    pub name: String,
    pub description: String,
    #[serde(default)]
    pub input_schema: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessSkillFile {
    pub path: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TurnChangedFile {
    pub path: String,
    pub relative_path: String,
    pub status: String, // "added" | "modified" | "deleted"
    pub additions: usize,
    pub deletions: usize,
    pub unified_diff: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TimelineEntry {
    #[serde(rename_all = "camelCase")]
    UserMessage {
        id: String,
        turn_id: String,
        content: String,
        #[serde(default)]
        context_files: Vec<String>,
        #[serde(default)]
        images_count: usize,
        timestamp: u64,
    },
    #[serde(rename_all = "camelCase")]
    AssistantMessage {
        id: String,
        turn_id: String,
        content: String,
        #[serde(default)]
        model: Option<String>,
        #[serde(default)]
        streaming: bool,
        #[serde(default)]
        input_tokens: u64,
        #[serde(default)]
        output_tokens: u64,
        #[serde(default)]
        duration_ms: u64,
        timestamp: u64,
    },
    #[serde(rename_all = "camelCase")]
    Thinking {
        id: String,
        turn_id: String,
        content: String,
        #[serde(default)]
        streaming: bool,
        timestamp: u64,
    },
    #[serde(rename_all = "camelCase")]
    ToolCall {
        id: String,
        turn_id: String,
        tool_name: String,
        summary: String,
        #[serde(default)]
        args_preview: String,
        status: String, // "running" | "done" | "failed" | "rejected"
        #[serde(default)]
        output_preview: Option<String>,
        #[serde(default)]
        target_path: Option<String>,
        timestamp: u64,
    },
    #[serde(rename_all = "camelCase")]
    PlanCard {
        id: String,
        turn_id: String,
        summary: String,
        #[serde(default)]
        steps: Vec<String>,
        raw_plan: String,
        #[serde(default)]
        executed: bool,
        timestamp: u64,
    },
    #[serde(rename_all = "camelCase")]
    TurnDiff {
        id: String,
        turn_id: String,
        snapshot_id: String,
        #[serde(default)]
        files: Vec<TurnChangedFile>,
        #[serde(default)]
        reverted: bool,
        #[serde(default)]
        accepted: bool,
        #[serde(default)]
        dirty_conflicts: Vec<String>,
        timestamp: u64,
    },
    #[serde(rename_all = "camelCase")]
    ApprovalRequest {
        id: String,
        turn_id: String,
        approval_id: String,
        tool_name: String,
        summary: String,
        #[serde(default)]
        target_path: Option<String>,
        #[serde(default)]
        command: Option<String>,
        #[serde(default)]
        diff_preview: Option<String>,
        #[serde(default)]
        decision: Option<String>, // "allow" | "allow_session" | "deny"
        #[serde(default)]
        is_dirty_conflict: bool,
        timestamp: u64,
    },
    #[serde(rename_all = "camelCase")]
    QuestionRequest {
        id: String,
        turn_id: String,
        question_id: String,
        question: String,
        #[serde(default)]
        options: Vec<String>,
        #[serde(default)]
        multi_select: bool,
        #[serde(default)]
        answer: Option<String>,
        timestamp: u64,
    },
    #[serde(rename_all = "camelCase")]
    DelegatedTask {
        id: String,
        turn_id: String,
        child_thread_id: String,
        title: String,
        #[serde(default)]
        role: Option<String>,
        #[serde(default)]
        isolation: String,
        status: String,
        #[serde(default)]
        summary: Option<String>,
        timestamp: u64,
    },
    #[serde(rename_all = "camelCase")]
    Notice {
        id: String,
        turn_id: String,
        level: String, // "info" | "warning" | "error"
        message: String,
        #[serde(default)]
        step_limit_reached: bool,
        timestamp: u64,
    },
}

impl TimelineEntry {
    pub fn id(&self) -> &str {
        match self {
            TimelineEntry::UserMessage { id, .. } => id,
            TimelineEntry::AssistantMessage { id, .. } => id,
            TimelineEntry::Thinking { id, .. } => id,
            TimelineEntry::ToolCall { id, .. } => id,
            TimelineEntry::PlanCard { id, .. } => id,
            TimelineEntry::TurnDiff { id, .. } => id,
            TimelineEntry::ApprovalRequest { id, .. } => id,
            TimelineEntry::QuestionRequest { id, .. } => id,
            TimelineEntry::DelegatedTask { id, .. } => id,
            TimelineEntry::Notice { id, .. } => id,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessCreateThreadRequest {
    pub title: Option<String>,
    pub workspace_root: String,
    pub provider: String,
    pub model: String,
    pub permission_mode: Option<String>,
    #[serde(default)]
    pub worktree_path: Option<String>,
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub create_worktree: Option<bool>,
    #[serde(default)]
    pub base_ref: Option<String>,
    #[serde(default)]
    pub parent_thread_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessUpdateThreadRequest {
    pub thread_id: String,
    pub title: Option<String>,
    pub provider: Option<String>,
    pub model: Option<String>,
    pub permission_mode: Option<String>,
    pub unread: Option<bool>,
    #[serde(default)]
    pub pinned: Option<bool>,
    #[serde(default)]
    pub settled: Option<bool>,
    #[serde(default)]
    pub archived: Option<bool>,
    #[serde(default)]
    pub snoozed_until: Option<u64>,
    #[serde(default)]
    pub clear_snooze: bool,
    #[serde(default)]
    pub pr_urls: Option<Vec<String>>,
    #[serde(default)]
    pub issue_urls: Option<Vec<String>>,
    #[serde(default)]
    pub clear_session: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessSendMessageRequest {
    pub thread_id: String,
    pub content: String,
    #[serde(default)]
    pub provider: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub permission_mode: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub base_url: Option<String>,
    #[serde(default)]
    pub custom_cli_cmd: Option<String>,
    #[serde(default)]
    pub system_prompt_extra: Option<String>,
    #[serde(default)]
    pub context_files: Vec<String>,
    #[serde(default)]
    pub dirty_paths: Vec<String>,
    #[serde(default)]
    pub images: Vec<crate::ai::AiImageAttachment>,
    #[serde(default)]
    pub execute_plan_entry_id: Option<String>,
    #[serde(default)]
    pub fresh_context: bool,
    #[serde(default)]
    pub command_allow_prefixes: Vec<String>,
    #[serde(default)]
    pub command_deny_patterns: Vec<String>,
    #[serde(default)]
    pub mcp_servers: Vec<HarnessMcpServerConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessWorktreeInfo {
    pub path: String,
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub head_sha: Option<String>,
    #[serde(default)]
    pub is_main: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessTransferRequest {
    pub thread_id: String,
    pub action: String, // "fork" | "merge_back"
    #[serde(default)]
    pub target_thread_id: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub up_to_entry_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessScheduledTask {
    pub id: String,
    pub title: String,
    pub prompt: String,
    pub workspace_root: String,
    #[serde(default)]
    pub thread_id: Option<String>,
    pub schedule_type: String, // "interval" | "fixed_time" | "once"
    #[serde(default)]
    pub every_ms: Option<u64>,
    #[serde(default)]
    pub time_of_day: Option<String>,
    #[serde(default)]
    pub run_at: Option<u64>,
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub last_run_at: Option<u64>,
    #[serde(default)]
    pub next_run_at: Option<u64>,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessStorageSummary {
    pub thread_count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum HarnessEvent {
    #[serde(rename_all = "camelCase")]
    ThreadUpdated { thread: HarnessThread },
    #[serde(rename_all = "camelCase")]
    ThreadsChanged { threads: Vec<HarnessThread> },
    #[serde(rename_all = "camelCase")]
    EntryUpserted {
        thread_id: String,
        entry: TimelineEntry,
    },
    #[serde(rename_all = "camelCase")]
    WorkspaceFilesChanged {
        thread_id: String,
        workspace_root: String,
        paths: Vec<String>,
    },
}
