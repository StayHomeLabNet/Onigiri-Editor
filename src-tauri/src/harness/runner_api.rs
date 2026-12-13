use super::mcp::{call_mcp_tool, list_mcp_tools, make_mcp_qualified_name};
use super::snapshot::compute_unified_diff;
use super::store::HarnessStore;
use super::types::{
    HarnessEvent, HarnessMcpServerConfig, HarnessMcpToolInfo, HarnessThread, TimelineEntry,
};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::Emitter;
use tokio::io::AsyncReadExt;
use tokio::sync::{oneshot, watch};
use walkdir::WalkDir;

const MAX_TOOL_STEPS: usize = 16;

pub struct ApiTurnContext {
    pub app: Option<tauri::AppHandle>,
    pub store: Arc<HarnessStore>,
    pub threads_lock: Arc<Mutex<Vec<HarnessThread>>>,
    pub approvals_lock: Arc<Mutex<HashMap<String, oneshot::Sender<String>>>>,
    pub thread_id: String,
    pub turn_id: String,
    pub workspace_root: String,
    pub provider: String,
    pub model: String,
    pub permission_mode: String,
    pub api_key: Option<String>,
    pub base_url: Option<String>,
    pub user_prompt: String,
    pub prior_messages: Vec<(String, String)>,
    pub system_prompt_extra: Option<String>,
    pub dirty_paths: Vec<String>,
    pub images: Vec<crate::ai::AiImageAttachment>,
    pub command_allow_prefixes: Vec<String>,
    pub command_deny_patterns: Vec<String>,
    pub mcp_servers: Vec<HarnessMcpServerConfig>,
    pub cancel_rx: watch::Receiver<bool>,
}

#[allow(dead_code)]
pub struct ApiTurnOutcome {
    pub final_text: String,
    pub model_used: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub duration_ms: u64,
}

struct ParsedToolCall {
    call_id: String,
    name: String,
    args: Value,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    let count = s.chars().count();
    if count <= max_chars {
        s.to_string()
    } else {
        let head: String = s.chars().take(max_chars).collect();
        format!("{}…", head)
    }
}

fn emit_entry(
    app: &Option<tauri::AppHandle>,
    store: &HarnessStore,
    thread_id: &str,
    entry: TimelineEntry,
) {
    let _ = store.upsert_entry(thread_id, entry.clone());
    if let Some(h) = app {
        let _ = h.emit(
            "harness-event",
            HarnessEvent::EntryUpserted {
                thread_id: thread_id.to_string(),
                entry,
            },
        );
    }
}

fn set_thread_status(ctx: &ApiTurnContext, status: &str) {
    let mut updated_thread: Option<HarnessThread> = None;
    if let Ok(mut guard) = ctx.threads_lock.lock() {
        if let Some(t) = guard.iter_mut().find(|t| t.id == ctx.thread_id) {
            t.status = status.to_string();
            t.updated_at = now_ms();
            updated_thread = Some(t.clone());
        }
        let _ = ctx.store.save_threads(&guard);
    }
    if let (Some(h), Some(thread)) = (&ctx.app, updated_thread) {
        let _ = h.emit("harness-event", HarnessEvent::ThreadUpdated { thread });
    }
}

fn update_thread_step(ctx: &ApiTurnContext, current_step: usize, max_steps: usize) {
    let mut updated_thread: Option<HarnessThread> = None;
    if let Ok(mut guard) = ctx.threads_lock.lock() {
        if let Some(t) = guard.iter_mut().find(|t| t.id == ctx.thread_id) {
            t.current_step = current_step;
            t.max_steps = max_steps;
            updated_thread = Some(t.clone());
        }
    }
    if let (Some(h), Some(thread)) = (&ctx.app, updated_thread) {
        let _ = h.emit("harness-event", HarnessEvent::ThreadUpdated { thread });
    }
}

async fn next_chunk_cancellable(
    resp: &mut reqwest::Response,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Result<Option<Vec<u8>>, String> {
    tokio::select! {
        _ = async {
            while !*cancel_rx.borrow() {
                if cancel_rx.changed().await.is_err() {
                    std::future::pending::<()>().await;
                }
            }
        } => Err("CLI_CANCELLED".to_string()),
        chunk = resp.chunk() => chunk.map(|opt| opt.map(|b| b.to_vec())).map_err(|e| e.to_string()),
    }
}

fn is_public_fetch_url(raw: &str) -> Result<url::Url, String> {
    let parsed = url::Url::parse(raw.trim()).map_err(|e| format!("Invalid URL: {}", e))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only http:// and https:// URLs are allowed.".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL must have a valid host.".to_string())?
        .to_lowercase();
    if host == "localhost"
        || host.ends_with(".local")
        || host == "127.0.0.1"
        || host == "::1"
        || host == "0.0.0.0"
        || host.starts_with("10.")
        || host.starts_with("192.168.")
        || host.starts_with("169.254.")
    {
        return Err("Fetching localhost or private network addresses is blocked for security.".to_string());
    }
    if let Ok(ip) = host.parse::<std::net::IpAddr>() {
        match ip {
            std::net::IpAddr::V4(v4) if v4.is_private() || v4.is_loopback() || v4.is_link_local() => {
                return Err("Fetching private or loopback IP addresses is blocked.".to_string());
            }
            std::net::IpAddr::V6(v6) if v6.is_loopback() => {
                return Err("Fetching loopback IPv6 addresses is blocked.".to_string());
            }
            _ => {}
        }
    }
    Ok(parsed)
}

fn strip_html_to_text(html: &str) -> String {
    let script_re = regex::Regex::new(r"(?is)<(script|style|noscript)[^>]*>.*?</(script|style|noscript)>").ok();
    let cleaned = match script_re {
        Some(re) => re.replace_all(html, " ").into_owned(),
        None => html.to_string(),
    };
    let tag_re = regex::Regex::new(r"(?s)<[^>]+>").ok();
    let no_tags = match tag_re {
        Some(re) => re.replace_all(&cleaned, " ").into_owned(),
        None => cleaned,
    };
    let ws_re = regex::Regex::new(r"[ \t\r\f]+").ok();
    let normalized = match ws_re {
        Some(re) => re.replace_all(&no_tags, " ").into_owned(),
        None => no_tags,
    };
    normalized
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

fn eval_command_policy(command: &str, allow_prefixes: &[String], deny_patterns: &[String]) -> &'static str {
    let trimmed = command.trim();
    let lower = trimmed.to_lowercase();
    for deny in deny_patterns {
        let d = deny.trim().to_lowercase();
        if !d.is_empty() && lower.contains(&d) {
            return "deny";
        }
    }
    if trimmed.contains(';')
        || trimmed.contains('&')
        || trimmed.contains('|')
        || trimmed.contains('`')
        || trimmed.contains('>')
        || trimmed.contains('<')
        || trimmed.contains("$(")
    {
        return "ask";
    }
    for prefix in allow_prefixes {
        let p = prefix.trim().to_lowercase();
        if p.is_empty() {
            continue;
        }
        if lower == p || lower.starts_with(&format!("{} ", p)) {
            return "allow";
        }
    }
    "ask"
}

pub fn resolve_safe_workspace_path(workspace_root: &str, raw_rel: &str) -> Result<(PathBuf, String), String> {
    let root = Path::new(workspace_root);
    if !root.exists() || !root.is_dir() {
        return Err(format!("Workspace root does not exist: {}", workspace_root));
    }

    let trimmed = raw_rel.trim();
    if trimmed.is_empty() || trimmed == "." {
        return Ok((root.to_path_buf(), ".".to_string()));
    }

    let raw_path = Path::new(trimmed);
    let rel_candidate = if raw_path.is_absolute() {
        raw_path
            .strip_prefix(root)
            .map_err(|_| format!("Path '{}' is outside the workspace root.", trimmed))?
    } else {
        raw_path
    };

    let mut clean_parts: Vec<String> = Vec::new();
    for comp in rel_candidate.components() {
        match comp {
            Component::Normal(os) => {
                clean_parts.push(os.to_string_lossy().to_string());
            }
            Component::CurDir => {}
            Component::ParentDir => {
                if clean_parts.pop().is_none() {
                    return Err(format!("Path '{}' escapes workspace root.", trimmed));
                }
            }
            _ => {
                return Err(format!("Invalid path component in '{}'.", trimmed));
            }
        }
    }

    let mut joined = root.to_path_buf();
    for p in &clean_parts {
        joined.push(p);
    }
    let rel_display = if clean_parts.is_empty() {
        ".".to_string()
    } else {
        clean_parts.join("/")
    };
    Ok((joined, rel_display))
}

pub fn write_workspace_file_preserving_encoding(
    target_path: &Path,
    new_content: &str,
) -> Result<String, String> {
    let (orig_encoding, orig_eol) = if target_path.exists() && target_path.is_file() {
        if let Ok(existing_bytes) = fs::read(target_path) {
            if let Ok(decoded) = crate::decode_bytes_with_encoding(&existing_bytes, None) {
                (decoded.encoding, decoded.eol)
            } else {
                ("utf-8".to_string(), "\n".to_string())
            }
        } else {
            ("utf-8".to_string(), "\n".to_string())
        }
    } else {
        ("utf-8".to_string(), "\n".to_string())
    };

    let normalized_lf = new_content.replace("\r\n", "\n");
    let final_text = if orig_eol == "\r\n" {
        normalized_lf.replace('\n', "\r\n")
    } else {
        normalized_lf
    };

    if let Some(parent) = target_path.parent() {
        if !parent.exists() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create directory: {}", e))?;
        }
    }

    match crate::encode_text_with_encoding(&final_text, Some(&orig_encoding)) {
        Ok(bytes) => {
            fs::write(target_path, bytes)
                .map_err(|e| format!("Failed to write file: {}", e))?;
            Ok(orig_encoding)
        }
        Err(_) => {
            fs::write(target_path, final_text.as_bytes())
                .map_err(|e| format!("Failed to write UTF-8 fallback: {}", e))?;
            Ok("utf-8 (upgraded)".to_string())
        }
    }
}

fn normalize_compare_path(p: &str) -> String {
    let replaced = p.replace('\\', "/");
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    {
        replaced.to_lowercase()
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        replaced
    }
}

fn build_tool_schemas_json(is_plan: bool, mcp_tools: &[HarnessMcpToolInfo]) -> Vec<Value> {
    let mut tools = vec![
        json!({
            "name": "list_dir",
            "description": "List files and directories inside a workspace directory.",
            "parameters": {
                "type": "object",
                "properties": {
                    "relative_path": {
                        "type": "string",
                        "description": "Relative directory path from workspace root (use '.' for root)."
                    }
                }
            }
        }),
        json!({
            "name": "find_files",
            "description": "Find files in the workspace matching a filename or path pattern substring.",
            "parameters": {
                "type": "object",
                "properties": {
                    "pattern": {
                        "type": "string",
                        "description": "Case-insensitive filename or path substring (e.g. '.md', 'harness', 'test')."
                    }
                },
                "required": ["pattern"]
            }
        }),
        json!({
            "name": "read_file",
            "description": "Read a text file in the workspace with line numbers.",
            "parameters": {
                "type": "object",
                "properties": {
                    "relative_path": {
                        "type": "string",
                        "description": "Relative path to the file."
                    },
                    "start_line": {
                        "type": "integer",
                        "description": "1-based start line (optional)."
                    },
                    "end_line": {
                        "type": "integer",
                        "description": "1-based end line inclusive (optional)."
                    }
                },
                "required": ["relative_path"]
            }
        }),
        json!({
            "name": "grep_search",
            "description": "Search for a text pattern across workspace files.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Substring or keyword to search for."
                    }
                },
                "required": ["query"]
            }
        }),
        json!({
            "name": "git_status",
            "description": "Inspect the current Git branch and working tree status (read-only).",
            "parameters": {
                "type": "object",
                "properties": {}
            }
        }),
        json!({
            "name": "git_diff",
            "description": "Inspect uncommitted Git diff (read-only).",
            "parameters": {
                "type": "object",
                "properties": {
                    "relative_path": {
                        "type": "string",
                        "description": "Optional file path to scope the diff."
                    },
                    "staged": {
                        "type": "boolean",
                        "description": "If true, inspect staged changes (--cached)."
                    }
                }
            }
        }),
        json!({
            "name": "web_fetch",
            "description": "Fetch a public HTTP/HTTPS webpage and return its readable plain text.",
            "parameters": {
                "type": "object",
                "properties": {
                    "url": {
                        "type": "string",
                        "description": "Public http:// or https:// URL to fetch."
                    }
                },
                "required": ["url"]
            }
        }),
        json!({
            "name": "ask_user_question",
            "description": "Ask the user a clarifying multiple-choice or open-ended question when a decision would materially change the result, and wait for their answer.",
            "parameters": {
                "type": "object",
                "properties": {
                    "question": {
                        "type": "string",
                        "description": "The question to ask the user."
                    },
                    "options": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "Suggested answer options (put recommended option first)."
                    },
                    "multi_select": {
                        "type": "boolean",
                        "description": "Whether the user can select multiple options."
                    }
                },
                "required": ["question"]
            }
        }),
    ];

    if !is_plan {
        tools.push(json!({
            "name": "write_file",
            "description": "Create a new file or overwrite an existing file in the workspace (preserves original character encoding and line endings).",
            "parameters": {
                "type": "object",
                "properties": {
                    "relative_path": {
                        "type": "string",
                        "description": "Relative path to the file."
                    },
                    "content": {
                        "type": "string",
                        "description": "Full text content to write."
                    }
                },
                "required": ["relative_path", "content"]
            }
        }));
        tools.push(json!({
            "name": "edit_file",
            "description": "Replace an exact target block in an existing file with replacement text.",
            "parameters": {
                "type": "object",
                "properties": {
                    "relative_path": {
                        "type": "string",
                        "description": "Relative path to the file."
                    },
                    "target": {
                        "type": "string",
                        "description": "Exact existing snippet to replace."
                    },
                    "replacement": {
                        "type": "string",
                        "description": "Replacement text."
                    }
                },
                "required": ["relative_path", "target", "replacement"]
            }
        }));
        tools.push(json!({
            "name": "run_command",
            "description": "Execute a shell command in the workspace root and capture output.",
            "parameters": {
                "type": "object",
                "properties": {
                    "command": {
                        "type": "string",
                        "description": "Command line to run."
                    }
                },
                "required": ["command"]
            }
        }));
    }

    for mt in mcp_tools {
        let qualified = make_mcp_qualified_name(&mt.server_id, &mt.name);
        let schema = if mt.input_schema.is_object() {
            mt.input_schema.clone()
        } else {
            json!({ "type": "object", "properties": {} })
        };
        tools.push(json!({
            "name": qualified,
            "description": format!("[MCP: {}] {}", mt.server_name, mt.description),
            "parameters": schema
        }));
    }

    tools
}

fn build_system_prompt(ctx: &ApiTurnContext) -> String {
    let mut parts = vec![format!(
        "You are an AI Harness coding & documentation agent running inside Onigiri Editor.\nWorkspace root: {}",
        ctx.workspace_root
    )];

    if ctx.permission_mode == "plan" {
        parts.push(
            "CURRENT MODE: PLAN (READ-ONLY).\n\
             Inspect files using read_file / list_dir / grep_search, then produce a clear summary and a numbered or bulleted step-by-step plan."
                .to_string(),
        );
    } else {
        parts.push(
            "Use the provided tools to inspect and edit files accurately. Prefer edit_file for targeted changes and explain your changes concisely."
                .to_string(),
        );
    }

    if let Some(extra) = ctx.system_prompt_extra.as_deref() {
        if !extra.trim().is_empty() {
            parts.push(extra.trim().to_string());
        }
    }

    parts.join("\n\n")
}

async fn send_http_cancellable(
    req: reqwest::RequestBuilder,
    mut cancel_rx: watch::Receiver<bool>,
) -> Result<reqwest::Response, String> {
    tokio::select! {
        _ = async {
            while !*cancel_rx.borrow() {
                if cancel_rx.changed().await.is_err() {
                    std::future::pending::<()>().await;
                }
            }
        } => Err("CLI_CANCELLED".to_string()),
        res = req.send() => res.map_err(|e| e.to_string()),
    }
}

async fn wait_for_user_approval(
    ctx: &mut ApiTurnContext,
    tool_name: &str,
    summary: &str,
    target_path: Option<String>,
    command: Option<String>,
    diff_preview: Option<String>,
    is_dirty_conflict: bool,
) -> Result<String, String> {
    let approval_id = format!("appr-{}-{}", ctx.turn_id, now_ms());
    let entry_id = format!("entry-{}", approval_id);
    let (tx, rx) = oneshot::channel::<String>();

    {
        let mut guard = ctx
            .approvals_lock
            .lock()
            .map_err(|_| "Approval state lock poisoned".to_string())?;
        guard.insert(approval_id.clone(), tx);
    }

    emit_entry(
        &ctx.app,
        &ctx.store,
        &ctx.thread_id,
        TimelineEntry::ApprovalRequest {
            id: entry_id.clone(),
            turn_id: ctx.turn_id.clone(),
            approval_id: approval_id.clone(),
            tool_name: tool_name.to_string(),
            summary: summary.to_string(),
            target_path: target_path.clone(),
            command: command.clone(),
            diff_preview: diff_preview.clone(),
            decision: None,
            is_dirty_conflict,
            timestamp: now_ms(),
        },
    );
    set_thread_status(ctx, "waiting_approval");

    let decision_res = tokio::select! {
        _ = async {
            while !*ctx.cancel_rx.borrow() {
                if ctx.cancel_rx.changed().await.is_err() {
                    std::future::pending::<()>().await;
                }
            }
        } => {
            if let Ok(mut guard) = ctx.approvals_lock.lock() {
                guard.remove(&approval_id);
            }
            Err("CLI_CANCELLED".to_string())
        }
        res = rx => {
            res.map_err(|_| "Approval request cancelled".to_string())
        }
    };

    set_thread_status(ctx, "running");
    let decision = decision_res?;

    emit_entry(
        &ctx.app,
        &ctx.store,
        &ctx.thread_id,
        TimelineEntry::ApprovalRequest {
            id: entry_id,
            turn_id: ctx.turn_id.clone(),
            approval_id,
            tool_name: tool_name.to_string(),
            summary: summary.to_string(),
            target_path,
            command,
            diff_preview,
            decision: Some(decision.clone()),
            is_dirty_conflict,
            timestamp: now_ms(),
        },
    );

    Ok(decision)
}

async fn wait_for_user_question(
    ctx: &mut ApiTurnContext,
    question: &str,
    options: Vec<String>,
    multi_select: bool,
) -> Result<String, String> {
    let question_id = format!("qreq-{}-{}", ctx.turn_id, now_ms());
    let entry_id = format!("entry-{}", question_id);
    let (tx, rx) = oneshot::channel::<String>();

    {
        let mut guard = ctx
            .approvals_lock
            .lock()
            .map_err(|_| "Question state lock poisoned".to_string())?;
        guard.insert(question_id.clone(), tx);
    }

    emit_entry(
        &ctx.app,
        &ctx.store,
        &ctx.thread_id,
        TimelineEntry::QuestionRequest {
            id: entry_id.clone(),
            turn_id: ctx.turn_id.clone(),
            question_id: question_id.clone(),
            question: question.to_string(),
            options: options.clone(),
            multi_select,
            answer: None,
            timestamp: now_ms(),
        },
    );
    set_thread_status(ctx, "waiting_approval");

    let answer_res = tokio::select! {
        _ = async {
            while !*ctx.cancel_rx.borrow() {
                if ctx.cancel_rx.changed().await.is_err() {
                    std::future::pending::<()>().await;
                }
            }
        } => {
            if let Ok(mut guard) = ctx.approvals_lock.lock() {
                guard.remove(&question_id);
            }
            Err("CLI_CANCELLED".to_string())
        }
        res = rx => {
            res.map_err(|_| "Question request cancelled".to_string())
        }
    };

    set_thread_status(ctx, "running");
    let answer = answer_res?;

    emit_entry(
        &ctx.app,
        &ctx.store,
        &ctx.thread_id,
        TimelineEntry::QuestionRequest {
            id: entry_id,
            turn_id: ctx.turn_id.clone(),
            question_id,
            question: question.to_string(),
            options,
            multi_select,
            answer: Some(answer.clone()),
            timestamp: now_ms(),
        },
    );

    Ok(answer)
}

async fn execute_single_tool(
    ctx: &mut ApiTurnContext,
    call: &ParsedToolCall,
    dirty_norm: &HashSet<String>,
    session_auto_approved: &mut bool,
    mcp_tool_map: &HashMap<String, (HarnessMcpServerConfig, String)>,
) -> Result<String, String> {
    let tool_entry_id = format!("tool-{}-{}", ctx.turn_id, call.call_id);
    let rel_arg = call
        .args
        .get("relative_path")
        .and_then(|v| v.as_str())
        .unwrap_or(".");

    let summary = match call.name.as_str() {
        "list_dir" => format!("List directory: {}", rel_arg),
        "find_files" => {
            let p = call.args.get("pattern").and_then(|v| v.as_str()).unwrap_or("");
            format!("Find files: {}", truncate_chars(p, 80))
        }
        "read_file" => format!("Read file: {}", rel_arg),
        "grep_search" => {
            let q = call.args.get("query").and_then(|v| v.as_str()).unwrap_or("");
            format!("Search workspace: {}", truncate_chars(q, 80))
        }
        "git_status" => "Git status".to_string(),
        "git_diff" => {
            let p = call.args.get("relative_path").and_then(|v| v.as_str()).unwrap_or("");
            if p.is_empty() {
                "Git diff".to_string()
            } else {
                format!("Git diff: {}", p)
            }
        }
        "web_fetch" => {
            let u = call.args.get("url").and_then(|v| v.as_str()).unwrap_or("");
            format!("Fetch URL: {}", truncate_chars(u, 90))
        }
        "write_file" => format!("Write file: {}", rel_arg),
        "edit_file" => format!("Edit file: {}", rel_arg),
        "run_command" => {
            let cmd = call.args.get("command").and_then(|v| v.as_str()).unwrap_or("");
            format!("Run command: {}", truncate_chars(cmd, 100))
        }
        "ask_user_question" => {
            let q = call.args.get("question").and_then(|v| v.as_str()).unwrap_or("");
            format!("Ask user: {}", truncate_chars(q, 90))
        }
        other => other.to_string(),
    };

    emit_entry(
        &ctx.app,
        &ctx.store,
        &ctx.thread_id,
        TimelineEntry::ToolCall {
            id: tool_entry_id.clone(),
            turn_id: ctx.turn_id.clone(),
            tool_name: call.name.clone(),
            summary: summary.clone(),
            args_preview: truncate_chars(&call.args.to_string(), 500),
            status: "running".to_string(),
            output_preview: None,
            target_path: None,
            timestamp: now_ms(),
        },
    );

    let result: Result<(String, Option<String>, bool), String> = match call.name.as_str() {
        "list_dir" => match resolve_safe_workspace_path(&ctx.workspace_root, rel_arg) {
            Ok((dir_path, _)) => {
                if !dir_path.is_dir() {
                    Ok((format!("Error: '{}' is not a directory.", rel_arg), None, true))
                } else {
                    let mut items = Vec::new();
                    if let Ok(rd) = fs::read_dir(&dir_path) {
                        for entry in rd.flatten().take(200) {
                            let name = entry.file_name().to_string_lossy().to_string();
                            if name == ".DS_Store" {
                                continue;
                            }
                            let suffix = if entry.path().is_dir() { "/" } else { "" };
                            items.push(format!("{}{}", name, suffix));
                        }
                    }
                    items.sort();
                    let out = if items.is_empty() {
                        "(empty directory)".to_string()
                    } else {
                        items.join("\n")
                    };
                    Ok((out, None, false))
                }
            }
            Err(e) => Ok((format!("Error: {}", e), None, true)),
        },

        "read_file" => match resolve_safe_workspace_path(&ctx.workspace_root, rel_arg) {
            Ok((file_path, _)) => {
                let full_str = file_path.to_string_lossy().to_string();
                match fs::read(&file_path) {
                    Ok(bytes) => {
                        let text = crate::decode_bytes_with_encoding(&bytes, None)
                            .map(|d| d.content)
                            .unwrap_or_else(|_| String::from_utf8_lossy(&bytes).to_string());
                        let lines: Vec<&str> = text.lines().collect();
                        let total = lines.len();
                        let start = call
                            .args
                            .get("start_line")
                            .and_then(|v| v.as_u64())
                            .map(|n| (n as usize).saturating_sub(1))
                            .unwrap_or(0)
                            .min(total);
                        let end = call
                            .args
                            .get("end_line")
                            .and_then(|v| v.as_u64())
                            .map(|n| (n as usize).min(total))
                            .unwrap_or_else(|| (start + 350).min(total));
                        let mut numbered = format!("File: {} ({} lines total)\n", rel_arg, total);
                        for (idx, line) in lines[start..end].iter().enumerate() {
                            numbered.push_str(&format!("{:>4}: {}\n", start + idx + 1, line));
                        }
                        if end < total {
                            numbered.push_str(&format!("... ({} more lines)\n", total - end));
                        }
                        Ok((numbered, Some(full_str), false))
                    }
                    Err(e) => Ok((format!("Error reading '{}': {}", rel_arg, e), None, true)),
                }
            }
            Err(e) => Ok((format!("Error: {}", e), None, true)),
        },

        "grep_search" => {
            let query = call
                .args
                .get("query")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            if query.is_empty() {
                Ok(("Error: query cannot be empty.".to_string(), None, true))
            } else {
                let q_lower = query.to_lowercase();
                let root_path = Path::new(&ctx.workspace_root);
                let mut matches = Vec::new();
                for entry in WalkDir::new(root_path)
                    .follow_links(false)
                    .into_iter()
                    .filter_entry(|e| {
                        let name = e.file_name().to_string_lossy();
                        !(e.depth() > 0
                            && e.file_type().is_dir()
                            && matches!(
                                name.as_ref(),
                                ".git" | "node_modules" | "target" | "dist" | "build" | ".venv"
                            ))
                    })
                    .flatten()
                {
                    if matches.len() >= 60 {
                        break;
                    }
                    if !entry.file_type().is_file() {
                        continue;
                    }
                    if entry.metadata().map(|m| m.len() > 1_048_576).unwrap_or(true) {
                        continue;
                    }
                    let Ok(bytes) = fs::read(entry.path()) else {
                        continue;
                    };
                    if bytes[..bytes.len().min(1024)].contains(&0) {
                        continue;
                    }
                    let text = String::from_utf8_lossy(&bytes);
                    let rel = entry
                        .path()
                        .strip_prefix(root_path)
                        .map(|p| p.to_string_lossy().replace('\\', "/"))
                        .unwrap_or_default();
                    for (idx, line) in text.lines().enumerate() {
                        if line.to_lowercase().contains(&q_lower) {
                            matches.push(format!("{}:{}: {}", rel, idx + 1, truncate_chars(line.trim(), 160)));
                            if matches.len() >= 60 {
                                break;
                            }
                        }
                    }
                }
                if matches.is_empty() {
                    Ok((format!("No matches found for '{}'.", query), None, false))
                } else {
                    Ok((matches.join("\n"), None, false))
                }
            }
        }

        "ask_user_question" => {
            let question = call
                .args
                .get("question")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let options: Vec<String> = call
                .args
                .get("options")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                        .filter(|s| !s.is_empty())
                        .collect()
                })
                .unwrap_or_default();
            let multi_select = call
                .args
                .get("multi_select")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if question.is_empty() {
                Ok(("Error: question cannot be empty.".to_string(), None, true))
            } else {
                let ans = wait_for_user_question(ctx, &question, options, multi_select).await?;
                Ok((format!("User response: {}", ans), None, false))
            }
        }

        "write_file" => {
            if ctx.permission_mode == "plan" {
                Ok(("Error: write_file is disabled in Plan mode.".to_string(), None, true))
            } else {
                match resolve_safe_workspace_path(&ctx.workspace_root, rel_arg) {
                    Ok((file_path, rel_clean)) => {
                        let new_content = call
                            .args
                            .get("content")
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        let full_str = file_path.to_string_lossy().to_string();
                        let is_dirty = dirty_norm.contains(&normalize_compare_path(&full_str));
                        let old_text = fs::read(&file_path)
                            .ok()
                            .and_then(|b| crate::decode_bytes_with_encoding(&b, None).ok().map(|d| d.content))
                            .unwrap_or_default();
                        let (diff_prev, adds, dels) = compute_unified_diff(&old_text, new_content, &rel_clean);

                        let needs_approval = is_dirty
                            || (ctx.permission_mode == "approve-edits" && !*session_auto_approved);
                        let mut allowed = true;
                        if needs_approval {
                            let dec = wait_for_user_approval(
                                ctx,
                                "write_file",
                                &format!("Write {} (+{} / -{})", rel_clean, adds, dels),
                                Some(full_str.clone()),
                                None,
                                Some(truncate_chars(&diff_prev, 8000)),
                                is_dirty,
                            )
                            .await?;
                            if dec == "allow_session" {
                                *session_auto_approved = true;
                            } else if dec == "deny" {
                                allowed = false;
                            }
                        }

                        if !allowed {
                            emit_entry(
                                &ctx.app,
                                &ctx.store,
                                &ctx.thread_id,
                                TimelineEntry::ToolCall {
                                    id: tool_entry_id,
                                    turn_id: ctx.turn_id.clone(),
                                    tool_name: call.name.clone(),
                                    summary,
                                    args_preview: truncate_chars(&call.args.to_string(), 500),
                                    status: "rejected".to_string(),
                                    output_preview: Some("User rejected file write.".to_string()),
                                    target_path: Some(full_str),
                                    timestamp: now_ms(),
                                },
                            );
                            return Ok("User denied permission to write this file.".to_string());
                        }

                        match write_workspace_file_preserving_encoding(&file_path, new_content) {
                            Ok(enc) => Ok((
                                format!("Wrote '{}' ({}, +{} / -{} lines).", rel_clean, enc, adds, dels),
                                Some(full_str),
                                false,
                            )),
                            Err(e) => Ok((format!("Error writing '{}': {}", rel_clean, e), None, true)),
                        }
                    }
                    Err(e) => Ok((format!("Error: {}", e), None, true)),
                }
            }
        }

        "edit_file" => {
            if ctx.permission_mode == "plan" {
                Ok(("Error: edit_file is disabled in Plan mode.".to_string(), None, true))
            } else {
                match resolve_safe_workspace_path(&ctx.workspace_root, rel_arg) {
                    Ok((file_path, rel_clean)) => {
                        let target_snippet = call.args.get("target").and_then(|v| v.as_str()).unwrap_or("");
                        let replacement = call.args.get("replacement").and_then(|v| v.as_str()).unwrap_or("");
                        let full_str = file_path.to_string_lossy().to_string();
                        match fs::read(&file_path) {
                            Ok(bytes) => {
                                let decoded = crate::decode_bytes_with_encoding(&bytes, None)
                                    .map(|d| d.content)
                                    .unwrap_or_else(|_| String::from_utf8_lossy(&bytes).to_string());
                                let norm_src = decoded.replace("\r\n", "\n");
                                let norm_target = target_snippet.replace("\r\n", "\n");
                                let norm_repl = replacement.replace("\r\n", "\n");

                                if norm_target.is_empty() || !norm_src.contains(&norm_target) {
                                    Ok((
                                        format!("Error: target snippet not found in '{}'. Read the file first to verify exact lines.", rel_clean),
                                        Some(full_str),
                                        true,
                                    ))
                                } else {
                                    let updated = norm_src.replacen(&norm_target, &norm_repl, 1);
                                    let (diff_prev, adds, dels) =
                                        compute_unified_diff(&norm_src, &updated, &rel_clean);
                                    let is_dirty = dirty_norm.contains(&normalize_compare_path(&full_str));
                                    let needs_approval = is_dirty
                                        || (ctx.permission_mode == "approve-edits" && !*session_auto_approved);
                                    let mut allowed = true;
                                    if needs_approval {
                                        let dec = wait_for_user_approval(
                                            ctx,
                                            "edit_file",
                                            &format!("Edit {} (+{} / -{})", rel_clean, adds, dels),
                                            Some(full_str.clone()),
                                            None,
                                            Some(truncate_chars(&diff_prev, 8000)),
                                            is_dirty,
                                        )
                                        .await?;
                                        if dec == "allow_session" {
                                            *session_auto_approved = true;
                                        } else if dec == "deny" {
                                            allowed = false;
                                        }
                                    }

                                    if !allowed {
                                        emit_entry(
                                            &ctx.app,
                                            &ctx.store,
                                            &ctx.thread_id,
                                            TimelineEntry::ToolCall {
                                                id: tool_entry_id,
                                                turn_id: ctx.turn_id.clone(),
                                                tool_name: call.name.clone(),
                                                summary,
                                                args_preview: truncate_chars(&call.args.to_string(), 500),
                                                status: "rejected".to_string(),
                                                output_preview: Some("User rejected file edit.".to_string()),
                                                target_path: Some(full_str),
                                                timestamp: now_ms(),
                                            },
                                        );
                                        return Ok("User denied permission to edit this file.".to_string());
                                    }

                                    match write_workspace_file_preserving_encoding(&file_path, &updated) {
                                        Ok(enc) => Ok((
                                            format!("Edited '{}' ({}, +{} / -{} lines).", rel_clean, enc, adds, dels),
                                            Some(full_str),
                                            false,
                                        )),
                                        Err(e) => Ok((format!("Error saving '{}': {}", rel_clean, e), None, true)),
                                    }
                                }
                            }
                            Err(e) => Ok((format!("Error reading '{}': {}", rel_clean, e), None, true)),
                        }
                    }
                    Err(e) => Ok((format!("Error: {}", e), None, true)),
                }
            }
        }

        "run_command" => {
            let command_str = call
                .args
                .get("command")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if command_str.is_empty() {
                Ok(("Error: command is empty.".to_string(), None, true))
            } else if ctx.permission_mode == "plan" {
                Ok(("Error: run_command is disabled in Plan mode.".to_string(), None, true))
            } else {
                let policy_verdict = eval_command_policy(
                    &command_str,
                    &ctx.command_allow_prefixes,
                    &ctx.command_deny_patterns,
                );
                if policy_verdict == "deny" {
                    emit_entry(
                        &ctx.app,
                        &ctx.store,
                        &ctx.thread_id,
                        TimelineEntry::ToolCall {
                            id: tool_entry_id,
                            turn_id: ctx.turn_id.clone(),
                            tool_name: call.name.clone(),
                            summary,
                            args_preview: command_str.clone(),
                            status: "rejected".to_string(),
                            output_preview: Some("Blocked by command Denylist policy.".to_string()),
                            target_path: None,
                            timestamp: now_ms(),
                        },
                    );
                    return Ok("Command was blocked by the configured Denylist safety policy.".to_string());
                }

                let mut allowed = ctx.permission_mode == "full-access" || policy_verdict == "allow";
                if !allowed {
                    let dec = wait_for_user_approval(
                        ctx,
                        "run_command",
                        &format!("Run command: {}", truncate_chars(&command_str, 120)),
                        None,
                        Some(command_str.clone()),
                        None,
                        false,
                    )
                    .await?;
                    allowed = dec == "allow" || dec == "allow_session";
                }
                if !allowed {
                    emit_entry(
                        &ctx.app,
                        &ctx.store,
                        &ctx.thread_id,
                        TimelineEntry::ToolCall {
                            id: tool_entry_id,
                            turn_id: ctx.turn_id.clone(),
                            tool_name: call.name.clone(),
                            summary,
                            args_preview: command_str,
                            status: "rejected".to_string(),
                            output_preview: Some("User rejected shell command.".to_string()),
                            target_path: None,
                            timestamp: now_ms(),
                        },
                    );
                    return Ok("User denied permission to execute this command.".to_string());
                }

                #[cfg(target_os = "windows")]
                let mut cmd = {
                    let mut c = tokio::process::Command::new("cmd");
                    c.args(["/C", &command_str]);
                    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
                    c.creation_flags(CREATE_NO_WINDOW);
                    c
                };
                #[cfg(not(target_os = "windows"))]
                let mut cmd = {
                    let mut c = tokio::process::Command::new("sh");
                    c.args(["-c", &command_str]);
                    c
                };

                cmd.env("PATH", crate::ai::extended_path())
                    .current_dir(&ctx.workspace_root)
                    .kill_on_drop(true)
                    .stdout(std::process::Stdio::piped())
                    .stderr(std::process::Stdio::piped());

                match cmd.spawn() {
                    Ok(mut child) => {
                        let mut stdout_pipe = child.stdout.take();
                        let mut stderr_pipe = child.stderr.take();
                        let mut cancel_clone = ctx.cancel_rx.clone();

                        let wait_res = tokio::select! {
                            _ = async {
                                while !*cancel_clone.borrow() {
                                    if cancel_clone.changed().await.is_err() {
                                        std::future::pending::<()>().await;
                                    }
                                }
                            } => {
                                let _ = child.kill().await;
                                return Err("CLI_CANCELLED".to_string());
                            }
                            _ = tokio::time::sleep(Duration::from_secs(60)) => {
                                let _ = child.kill().await;
                                Err("Command timed out after 60s.".to_string())
                            }
                            st = child.wait() => {
                                st.map_err(|e| e.to_string())
                            }
                        };

                        let mut out_buf = Vec::new();
                        let mut err_buf = Vec::new();
                        if let Some(mut s) = stdout_pipe.take() {
                            let _ = s.read_to_end(&mut out_buf).await;
                        }
                        if let Some(mut s) = stderr_pipe.take() {
                            let _ = s.read_to_end(&mut err_buf).await;
                        }
                        let stdout_str = String::from_utf8_lossy(&out_buf);
                        let stderr_str = String::from_utf8_lossy(&err_buf);
                        match wait_res {
                            Ok(st) => {
                                let code = st.code().unwrap_or(-1);
                                let combined = format!(
                                    "Exit code: {}\n{}{}",
                                    code,
                                    truncate_chars(stdout_str.trim(), 6000),
                                    if stderr_str.trim().is_empty() {
                                        String::new()
                                    } else {
                                        format!("\nSTDERR:\n{}", truncate_chars(stderr_str.trim(), 4000))
                                    }
                                );
                                Ok((combined, None, code != 0))
                            }
                            Err(timeout_msg) => Ok((timeout_msg, None, true)),
                        }
                    }
                    Err(e) => Ok((format!("Failed to start command: {}", e), None, true)),
                }
            }
        }

        "find_files" => {
            let pat = call
                .args
                .get("pattern")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_lowercase();
            let root = Path::new(&ctx.workspace_root);
            let mut matches = Vec::new();
            for entry in WalkDir::new(root)
                .max_depth(8)
                .into_iter()
                .filter_entry(|e| {
                    let name = e.file_name().to_string_lossy();
                    !(e.file_type().is_dir()
                        && matches!(
                            name.as_ref(),
                            ".git" | "node_modules" | "target" | "dist" | "build" | ".next" | "__pycache__"
                        ))
                })
                .flatten()
            {
                if !entry.file_type().is_file() {
                    continue;
                }
                let Ok(rel) = entry.path().strip_prefix(root) else {
                    continue;
                };
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                if pat.is_empty() || rel_str.to_lowercase().contains(&pat) {
                    matches.push(rel_str);
                    if matches.len() >= 120 {
                        break;
                    }
                }
            }
            matches.sort();
            if matches.is_empty() {
                Ok((format!("No files matched '{}'.", pat), None, false))
            } else {
                Ok((matches.join("\n"), None, false))
            }
        }

        "git_status" => {
            let out = std::process::Command::new("git")
                .args(["-C", &ctx.workspace_root, "status", "--short", "--branch"])
                .output();
            match out {
                Ok(o) => {
                    let text = format!(
                        "{}{}",
                        String::from_utf8_lossy(&o.stdout),
                        String::from_utf8_lossy(&o.stderr)
                    );
                    Ok((truncate_chars(text.trim(), 8000), None, !o.status.success()))
                }
                Err(e) => Ok((format!("Failed to run git status: {}", e), None, true)),
            }
        }

        "git_diff" => {
            let staged = call.args.get("staged").and_then(|v| v.as_bool()).unwrap_or(false);
            let rel = call
                .args
                .get("relative_path")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let mut cmd = std::process::Command::new("git");
            cmd.args(["-C", &ctx.workspace_root, "diff"]);
            if staged {
                cmd.arg("--cached");
            }
            if let Some(p) = rel {
                if let Ok((_, clean_rel)) = resolve_safe_workspace_path(&ctx.workspace_root, p) {
                    cmd.args(["--", &clean_rel]);
                }
            }
            match cmd.output() {
                Ok(o) => {
                    let stdout = String::from_utf8_lossy(&o.stdout);
                    let stderr = String::from_utf8_lossy(&o.stderr);
                    let combined = if stdout.trim().is_empty() && stderr.trim().is_empty() {
                        "(no diff)".to_string()
                    } else {
                        format!("{}{}", stdout, stderr)
                    };
                    Ok((truncate_chars(combined.trim(), 12_000), None, !o.status.success()))
                }
                Err(e) => Ok((format!("Failed to run git diff: {}", e), None, true)),
            }
        }

        "web_fetch" => {
            let raw_url = call.args.get("url").and_then(|v| v.as_str()).unwrap_or("").trim();
            match is_public_fetch_url(raw_url) {
                Err(msg) => Ok((format!("Error: {}", msg), None, true)),
                Ok(parsed) => {
                    let fetch_client = reqwest::Client::builder()
                        .timeout(Duration::from_secs(20))
                        .user_agent("OnigiriEditor/2.0")
                        .build();
                    match fetch_client {
                        Ok(fc) => {
                            let req = fc.get(parsed.as_str());
                            match send_http_cancellable(req, ctx.cancel_rx.clone()).await {
                                Ok(resp) => {
                                    let status = resp.status();
                                    let body = resp.text().await.unwrap_or_default();
                                    let plain = strip_html_to_text(&body);
                                    if status.is_success() {
                                        Ok((truncate_chars(&plain, 10_000), None, false))
                                    } else {
                                        Ok((
                                            format!("HTTP {}:\n{}", status, truncate_chars(&plain, 2000)),
                                            None,
                                            true,
                                        ))
                                    }
                                }
                                Err(e) => {
                                    if e == "CLI_CANCELLED" {
                                        return Err(e);
                                    }
                                    Ok((format!("Fetch failed: {}", e), None, true))
                                }
                            }
                        }
                        Err(e) => Ok((format!("HTTP client error: {}", e), None, true)),
                    }
                }
            }
        }

        other => {
            if let Some((server_cfg, orig_tool_name)) = mcp_tool_map.get(other) {
                match call_mcp_tool(server_cfg, orig_tool_name, call.args.clone()).await {
                    Ok(res) => Ok((truncate_chars(&res, 10_000), None, false)),
                    Err(e) => Ok((format!("MCP tool error: {}", e), None, true)),
                }
            } else {
                Ok((format!("Unknown tool '{}'.", other), None, true))
            }
        }
    };

    let (output, target_path, is_err) = result?;
    emit_entry(
        &ctx.app,
        &ctx.store,
        &ctx.thread_id,
        TimelineEntry::ToolCall {
            id: tool_entry_id,
            turn_id: ctx.turn_id.clone(),
            tool_name: call.name.clone(),
            summary,
            args_preview: truncate_chars(&call.args.to_string(), 500),
            status: if is_err { "failed" } else { "done" }.to_string(),
            output_preview: Some(truncate_chars(&output, 1200)),
            target_path,
            timestamp: now_ms(),
        },
    );

    Ok(output)
}

pub async fn execute_api_turn(mut ctx: ApiTurnContext) -> Result<ApiTurnOutcome, String> {
    let started_at = Instant::now();
    let is_plan = ctx.permission_mode == "plan";
    let sys_prompt = build_system_prompt(&ctx);

    // Discover enabled MCP server tools (best-effort, skips unreachable servers cleanly)
    let mut mcp_tools: Vec<HarnessMcpToolInfo> = Vec::new();
    let mut mcp_tool_map: HashMap<String, (HarnessMcpServerConfig, String)> = HashMap::new();
    for srv in &ctx.mcp_servers {
        if !srv.enabled {
            continue;
        }
        if let Ok(found) = list_mcp_tools(srv).await {
            for t in found {
                let qname = make_mcp_qualified_name(&t.server_id, &t.name);
                mcp_tool_map.insert(qname, (srv.clone(), t.name.clone()));
                mcp_tools.push(t);
            }
        }
    }

    let schemas = build_tool_schemas_json(is_plan, &mcp_tools);
    let dirty_norm: HashSet<String> = ctx
        .dirty_paths
        .iter()
        .map(|p| normalize_compare_path(p))
        .collect();
    let mut session_auto_approved = false;

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|e| e.to_string())?;

    let assistant_entry_id = format!("asst-{}", ctx.turn_id);
    let thinking_entry_id = format!("think-{}", ctx.turn_id);
    let mut total_in_tokens: u64 = 0;
    let mut total_out_tokens: u64 = 0;

    let emit_step_limit_notice = |ctx: &ApiTurnContext| {
        emit_entry(
            &ctx.app,
            &ctx.store,
            &ctx.thread_id,
            TimelineEntry::Notice {
                id: format!("notice-steplimit-{}", ctx.turn_id),
                turn_id: ctx.turn_id.clone(),
                level: "warning".to_string(),
                message: format!(
                    "Reached maximum tool steps ({}). Click Continue to keep running.",
                    MAX_TOOL_STEPS
                ),
                step_limit_reached: true,
                timestamp: now_ms(),
            },
        );
    };

    match ctx.provider.as_str() {
        "apple-foundation-models" => {
            let app_handle = ctx
                .app
                .clone()
                .ok_or_else(|| "AppHandle unavailable for Apple Foundation Models.".to_string())?;
            let mut msgs: Vec<crate::ai::ChatMessageInput> = ctx
                .prior_messages
                .iter()
                .map(|(role, content)| crate::ai::ChatMessageInput {
                    role: role.clone(),
                    content: content.clone(),
                })
                .collect();
            msgs.push(crate::ai::ChatMessageInput {
                role: "user".to_string(),
                content: ctx.user_prompt.clone(),
            });
            let model_opt = Some(ctx.model.trim()).filter(|s| !s.is_empty());
            let res = crate::apple_fm::generate(
                app_handle,
                ctx.turn_id.clone(),
                ctx.cancel_rx.clone(),
                model_opt,
                Some(&sys_prompt),
                &msgs,
            )
            .await?;
            let dur = started_at.elapsed().as_millis() as u64;
            emit_entry(
                &ctx.app,
                &ctx.store,
                &ctx.thread_id,
                TimelineEntry::AssistantMessage {
                    id: assistant_entry_id,
                    turn_id: ctx.turn_id.clone(),
                    content: res.content.clone(),
                    model: Some(res.model_used.clone()),
                    streaming: false,
                    input_tokens: 0,
                    output_tokens: 0,
                    duration_ms: dur,
                    timestamp: now_ms(),
                },
            );
            Ok(ApiTurnOutcome {
                final_text: res.content,
                model_used: res.model_used,
                input_tokens: 0,
                output_tokens: 0,
                duration_ms: dur,
            })
        }

        "openai-api" | "lmstudio" | "openai-compat" => {
            let default_base = match ctx.provider.as_str() {
                "lmstudio" => "http://127.0.0.1:1234/v1",
                "openai-compat" => "http://127.0.0.1:8080/v1",
                _ => "https://api.openai.com/v1",
            };
            let base = ctx
                .base_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(default_base)
                .trim_end_matches('/');
            let endpoint = if base.ends_with("/chat/completions") {
                base.to_string()
            } else if base.ends_with("/v1") {
                format!("{}/chat/completions", base)
            } else {
                format!("{}/v1/chat/completions", base)
            };

            if ctx.provider == "openai-api"
                && ctx.api_key.as_deref().map(|s| s.trim().is_empty()).unwrap_or(true)
            {
                return Err("OpenAI API key is required.".to_string());
            }

            let model = if ctx.model.trim().is_empty() {
                if ctx.provider == "openai-api" {
                    "gpt-4.1".to_string()
                } else {
                    "local-model".to_string()
                }
            } else {
                ctx.model.trim().to_string()
            };

            let openai_tools: Vec<Value> = schemas
                .iter()
                .map(|s| {
                    json!({
                        "type": "function",
                        "function": s
                    })
                })
                .collect();

            let mut messages: Vec<Value> = vec![json!({ "role": "system", "content": sys_prompt })];
            for (role, content) in &ctx.prior_messages {
                messages.push(json!({ "role": role, "content": content }));
            }
            if ctx.images.is_empty() {
                messages.push(json!({ "role": "user", "content": ctx.user_prompt }));
            } else {
                let mut parts = vec![json!({ "type": "text", "text": ctx.user_prompt })];
                for img in &ctx.images {
                    parts.push(json!({
                        "type": "image_url",
                        "image_url": { "url": format!("data:{};base64,{}", img.mime_type, img.base64) }
                    }));
                }
                messages.push(json!({ "role": "user", "content": parts }));
            }

            let mut tools_supported = true;
            let mut stream_options_supported = true;
            let mut final_text = String::new();
            let mut hit_step_limit = false;

            for step in 0..MAX_TOOL_STEPS {
                update_thread_step(&ctx, step + 1, MAX_TOOL_STEPS);
                let mut body_json = json!({
                    "model": model,
                    "messages": messages,
                    "stream": true,
                });
                if stream_options_supported {
                    body_json["stream_options"] = json!({ "include_usage": true });
                }
                if tools_supported {
                    body_json["tools"] = json!(openai_tools);
                }

                let mut req = client.post(&endpoint).json(&body_json);
                if let Some(k) = ctx.api_key.as_deref().filter(|s| !s.trim().is_empty()) {
                    req = req.bearer_auth(k.trim());
                }

                let mut resp = send_http_cancellable(req, ctx.cancel_rx.clone()).await?;
                let status = resp.status();
                if !status.is_success() {
                    let err_txt = resp.text().await.unwrap_or_default();
                    if step == 0 && stream_options_supported && status.as_u16() == 400 && err_txt.contains("stream_options") {
                        stream_options_supported = false;
                        continue;
                    }
                    if step == 0 && tools_supported && status.as_u16() == 400 {
                        tools_supported = false;
                        continue;
                    }
                    return Err(format!("API error ({}): {}", status, err_txt));
                }

                let mut step_text = String::new();
                let mut step_reasoning = String::new();
                let mut tc_acc: std::collections::BTreeMap<usize, (String, String, String)> =
                    std::collections::BTreeMap::new();
                let mut sse_buf = String::new();
                let mut last_emit = Instant::now() - Duration::from_millis(200);
                let mut cancel_rx = ctx.cancel_rx.clone();

                while let Some(chunk) = next_chunk_cancellable(&mut resp, &mut cancel_rx).await? {
                    sse_buf.push_str(&String::from_utf8_lossy(&chunk));
                    while let Some(nl_pos) = sse_buf.find('\n') {
                        let line = sse_buf[..nl_pos].trim().to_string();
                        sse_buf.drain(..=nl_pos);
                        if !line.starts_with("data:") {
                            continue;
                        }
                        let data = line.trim_start_matches("data:").trim();
                        if data.is_empty() || data == "[DONE]" {
                            continue;
                        }
                        let Ok(ev) = serde_json::from_str::<Value>(data) else {
                            continue;
                        };
                        if let Some(u) = ev.get("usage").filter(|v| v.is_object()) {
                            total_in_tokens += u["prompt_tokens"].as_u64().unwrap_or(0);
                            total_out_tokens += u["completion_tokens"].as_u64().unwrap_or(0);
                        }
                        let delta = &ev["choices"][0]["delta"];
                        if let Some(r) = delta["reasoning_content"]
                            .as_str()
                            .or_else(|| delta["reasoning"].as_str())
                        {
                            step_reasoning.push_str(r);
                        }
                        if let Some(c) = delta["content"].as_str() {
                            step_text.push_str(c);
                        }
                        if let Some(tcs) = delta["tool_calls"].as_array() {
                            for tc in tcs {
                                let idx = tc["index"].as_u64().unwrap_or(0) as usize;
                                let entry = tc_acc
                                    .entry(idx)
                                    .or_insert_with(|| (String::new(), String::new(), String::new()));
                                if let Some(id) = tc["id"].as_str() {
                                    entry.0.push_str(id);
                                }
                                if let Some(name) = tc["function"]["name"].as_str() {
                                    entry.1.push_str(name);
                                }
                                if let Some(args) = tc["function"]["arguments"].as_str() {
                                    entry.2.push_str(args);
                                }
                            }
                        }
                        if last_emit.elapsed() >= Duration::from_millis(65) {
                            if !step_reasoning.trim().is_empty() {
                                emit_entry(
                                    &ctx.app,
                                    &ctx.store,
                                    &ctx.thread_id,
                                    TimelineEntry::Thinking {
                                        id: thinking_entry_id.clone(),
                                        turn_id: ctx.turn_id.clone(),
                                        content: step_reasoning.trim().to_string(),
                                        streaming: true,
                                        timestamp: now_ms(),
                                    },
                                );
                            }
                            if !step_text.trim().is_empty() {
                                final_text = step_text.clone();
                                emit_entry(
                                    &ctx.app,
                                    &ctx.store,
                                    &ctx.thread_id,
                                    TimelineEntry::AssistantMessage {
                                        id: assistant_entry_id.clone(),
                                        turn_id: ctx.turn_id.clone(),
                                        content: final_text.clone(),
                                        model: Some(model.clone()),
                                        streaming: true,
                                        input_tokens: total_in_tokens,
                                        output_tokens: total_out_tokens,
                                        duration_ms: started_at.elapsed().as_millis() as u64,
                                        timestamp: now_ms(),
                                    },
                                );
                            }
                            last_emit = Instant::now();
                        }
                    }
                }

                if !step_reasoning.trim().is_empty() {
                    emit_entry(
                        &ctx.app,
                        &ctx.store,
                        &ctx.thread_id,
                        TimelineEntry::Thinking {
                            id: thinking_entry_id.clone(),
                            turn_id: ctx.turn_id.clone(),
                            content: step_reasoning.trim().to_string(),
                            streaming: false,
                            timestamp: now_ms(),
                        },
                    );
                }

                if !step_text.trim().is_empty() {
                    final_text = step_text.clone();
                    emit_entry(
                        &ctx.app,
                        &ctx.store,
                        &ctx.thread_id,
                        TimelineEntry::AssistantMessage {
                            id: assistant_entry_id.clone(),
                            turn_id: ctx.turn_id.clone(),
                            content: final_text.clone(),
                            model: Some(model.clone()),
                            streaming: true,
                            input_tokens: total_in_tokens,
                            output_tokens: total_out_tokens,
                            duration_ms: started_at.elapsed().as_millis() as u64,
                            timestamp: now_ms(),
                        },
                    );
                }

                if tc_acc.is_empty() {
                    break;
                }
                if step + 1 >= MAX_TOOL_STEPS {
                    hit_step_limit = true;
                }

                let rebuilt_tool_calls: Vec<Value> = tc_acc
                    .iter()
                    .map(|(idx, (id, name, args))| {
                        let cid = if id.is_empty() {
                            format!("call_{}_{}", step, idx)
                        } else {
                            id.clone()
                        };
                        json!({
                            "id": cid,
                            "type": "function",
                            "function": { "name": name, "arguments": args }
                        })
                    })
                    .collect();

                messages.push(json!({
                    "role": "assistant",
                    "content": if step_text.is_empty() { Value::Null } else { json!(step_text) },
                    "tool_calls": rebuilt_tool_calls
                }));

                for tc in &rebuilt_tool_calls {
                    let call_id = tc["id"].as_str().unwrap_or("call_0").to_string();
                    let fn_name = tc["function"]["name"].as_str().unwrap_or("").to_string();
                    let raw_args = tc["function"]["arguments"].as_str().unwrap_or("{}");
                    let parsed_args = serde_json::from_str::<Value>(raw_args).unwrap_or_else(|_| json!({}));
                    let call = ParsedToolCall {
                        call_id: call_id.clone(),
                        name: fn_name,
                        args: parsed_args,
                    };
                    let tool_out = execute_single_tool(
                        &mut ctx,
                        &call,
                        &dirty_norm,
                        &mut session_auto_approved,
                        &mcp_tool_map,
                    )
                    .await?;
                    messages.push(json!({
                        "role": "tool",
                        "tool_call_id": call_id,
                        "content": tool_out
                    }));
                }
            }

            if hit_step_limit {
                emit_step_limit_notice(&ctx);
            }

            let dur = started_at.elapsed().as_millis() as u64;
            emit_entry(
                &ctx.app,
                &ctx.store,
                &ctx.thread_id,
                TimelineEntry::AssistantMessage {
                    id: assistant_entry_id,
                    turn_id: ctx.turn_id.clone(),
                    content: final_text.clone(),
                    model: Some(model.clone()),
                    streaming: false,
                    input_tokens: total_in_tokens,
                    output_tokens: total_out_tokens,
                    duration_ms: dur,
                    timestamp: now_ms(),
                },
            );

            Ok(ApiTurnOutcome {
                final_text,
                model_used: model,
                input_tokens: total_in_tokens,
                output_tokens: total_out_tokens,
                duration_ms: dur,
            })
        }

        "ollama" => {
            let base = ctx
                .base_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("http://127.0.0.1:11434")
                .trim_end_matches('/');
            let endpoint = format!("{}/api/chat", base);
            let model = if ctx.model.trim().is_empty() {
                "llama3.2".to_string()
            } else {
                ctx.model.trim().to_string()
            };

            let ollama_tools: Vec<Value> = schemas
                .iter()
                .map(|s| json!({ "type": "function", "function": s }))
                .collect();

            let mut messages: Vec<Value> = vec![json!({ "role": "system", "content": sys_prompt })];
            for (role, content) in &ctx.prior_messages {
                messages.push(json!({ "role": role, "content": content }));
            }
            if ctx.images.is_empty() {
                messages.push(json!({ "role": "user", "content": ctx.user_prompt }));
            } else {
                let imgs: Vec<&str> = ctx.images.iter().map(|i| i.base64.as_str()).collect();
                messages.push(json!({
                    "role": "user",
                    "content": ctx.user_prompt,
                    "images": imgs
                }));
            }

            let mut tools_supported = true;
            let mut final_text = String::new();
            let mut hit_step_limit = false;

            for step in 0..MAX_TOOL_STEPS {
                update_thread_step(&ctx, step + 1, MAX_TOOL_STEPS);
                let mut payload = json!({
                    "model": model,
                    "messages": messages,
                    "stream": true
                });
                if tools_supported {
                    payload["tools"] = json!(ollama_tools);
                }

                let req = client.post(&endpoint).json(&payload);
                let mut resp = send_http_cancellable(req, ctx.cancel_rx.clone()).await?;
                let status = resp.status();

                if !status.is_success() {
                    let err_txt = resp.text().await.unwrap_or_default();
                    if step == 0 && tools_supported {
                        tools_supported = false;
                        continue;
                    }
                    return Err(format!("Ollama error ({}): {}", status, err_txt));
                }

                let mut step_text = String::new();
                let mut step_thinking = String::new();
                let mut tool_calls_vec: Vec<Value> = Vec::new();
                let mut nd_buf = String::new();
                let mut last_emit = Instant::now() - Duration::from_millis(200);
                let mut cancel_rx = ctx.cancel_rx.clone();

                while let Some(chunk) = next_chunk_cancellable(&mut resp, &mut cancel_rx).await? {
                    nd_buf.push_str(&String::from_utf8_lossy(&chunk));
                    while let Some(nl_pos) = nd_buf.find('\n') {
                        let line = nd_buf[..nl_pos].trim().to_string();
                        nd_buf.drain(..=nl_pos);
                        if line.is_empty() {
                            continue;
                        }
                        let Ok(ev) = serde_json::from_str::<Value>(&line) else {
                            continue;
                        };
                        if let Some(in_tok) = ev["prompt_eval_count"].as_u64() {
                            total_in_tokens += in_tok;
                        }
                        if let Some(out_tok) = ev["eval_count"].as_u64() {
                            total_out_tokens += out_tok;
                        }
                        let msg = &ev["message"];
                        if let Some(th) = msg["thinking"].as_str() {
                            step_thinking.push_str(th);
                        }
                        if let Some(c) = msg["content"].as_str() {
                            step_text.push_str(c);
                        }
                        if let Some(tcs) = msg["tool_calls"].as_array() {
                            for tc in tcs {
                                tool_calls_vec.push(tc.clone());
                            }
                        }
                        if last_emit.elapsed() >= Duration::from_millis(65) {
                            if !step_thinking.trim().is_empty() {
                                emit_entry(
                                    &ctx.app,
                                    &ctx.store,
                                    &ctx.thread_id,
                                    TimelineEntry::Thinking {
                                        id: thinking_entry_id.clone(),
                                        turn_id: ctx.turn_id.clone(),
                                        content: step_thinking.trim().to_string(),
                                        streaming: true,
                                        timestamp: now_ms(),
                                    },
                                );
                            }
                            if !step_text.trim().is_empty() {
                                final_text = step_text.clone();
                                emit_entry(
                                    &ctx.app,
                                    &ctx.store,
                                    &ctx.thread_id,
                                    TimelineEntry::AssistantMessage {
                                        id: assistant_entry_id.clone(),
                                        turn_id: ctx.turn_id.clone(),
                                        content: final_text.clone(),
                                        model: Some(model.clone()),
                                        streaming: true,
                                        input_tokens: total_in_tokens,
                                        output_tokens: total_out_tokens,
                                        duration_ms: started_at.elapsed().as_millis() as u64,
                                        timestamp: now_ms(),
                                    },
                                );
                            }
                            last_emit = Instant::now();
                        }
                    }
                }

                if !step_thinking.trim().is_empty() {
                    emit_entry(
                        &ctx.app,
                        &ctx.store,
                        &ctx.thread_id,
                        TimelineEntry::Thinking {
                            id: thinking_entry_id.clone(),
                            turn_id: ctx.turn_id.clone(),
                            content: step_thinking.trim().to_string(),
                            streaming: false,
                            timestamp: now_ms(),
                        },
                    );
                }

                if !step_text.trim().is_empty() {
                    final_text = step_text.clone();
                    emit_entry(
                        &ctx.app,
                        &ctx.store,
                        &ctx.thread_id,
                        TimelineEntry::AssistantMessage {
                            id: assistant_entry_id.clone(),
                            turn_id: ctx.turn_id.clone(),
                            content: final_text.clone(),
                            model: Some(model.clone()),
                            streaming: true,
                            input_tokens: total_in_tokens,
                            output_tokens: total_out_tokens,
                            duration_ms: started_at.elapsed().as_millis() as u64,
                            timestamp: now_ms(),
                        },
                    );
                }

                if tool_calls_vec.is_empty() {
                    break;
                }
                if step + 1 >= MAX_TOOL_STEPS {
                    hit_step_limit = true;
                }

                messages.push(json!({
                    "role": "assistant",
                    "content": step_text,
                    "tool_calls": tool_calls_vec
                }));
                for (idx, tc) in tool_calls_vec.iter().enumerate() {
                    let fn_name = tc["function"]["name"].as_str().unwrap_or("").to_string();
                    let args_val = if tc["function"]["arguments"].is_string() {
                        serde_json::from_str(tc["function"]["arguments"].as_str().unwrap_or("{}"))
                            .unwrap_or_else(|_| json!({}))
                    } else {
                        tc["function"]["arguments"].clone()
                    };
                    let call = ParsedToolCall {
                        call_id: format!("ollama_{}_{}", step, idx),
                        name: fn_name.clone(),
                        args: args_val,
                    };
                    let tool_out = execute_single_tool(
                        &mut ctx,
                        &call,
                        &dirty_norm,
                        &mut session_auto_approved,
                        &mcp_tool_map,
                    )
                    .await?;
                    messages.push(json!({
                        "role": "tool",
                        "name": fn_name,
                        "content": tool_out
                    }));
                }
            }

            if hit_step_limit {
                emit_step_limit_notice(&ctx);
            }

            let dur = started_at.elapsed().as_millis() as u64;
            emit_entry(
                &ctx.app,
                &ctx.store,
                &ctx.thread_id,
                TimelineEntry::AssistantMessage {
                    id: assistant_entry_id,
                    turn_id: ctx.turn_id.clone(),
                    content: final_text.clone(),
                    model: Some(model.clone()),
                    streaming: false,
                    input_tokens: total_in_tokens,
                    output_tokens: total_out_tokens,
                    duration_ms: dur,
                    timestamp: now_ms(),
                },
            );

            Ok(ApiTurnOutcome {
                final_text,
                model_used: model,
                input_tokens: total_in_tokens,
                output_tokens: total_out_tokens,
                duration_ms: dur,
            })
        }

        "anthropic-api" => {
            let api_key = ctx
                .api_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Anthropic API key is required.".to_string())?
                .to_string();
            let model = if ctx.model.trim().is_empty() {
                "claude-sonnet-4-5".to_string()
            } else {
                ctx.model.trim().to_string()
            };
            let base = ctx
                .base_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("https://api.anthropic.com")
                .trim_end_matches('/');
            let endpoint = format!("{}/v1/messages", base);

            let anthropic_tools: Vec<Value> = schemas
                .iter()
                .map(|s| {
                    json!({
                        "name": s["name"],
                        "description": s["description"],
                        "input_schema": s["parameters"]
                    })
                })
                .collect();

            let mut messages: Vec<Value> = ctx
                .prior_messages
                .iter()
                .map(|(role, content)| {
                    json!({
                        "role": if role == "assistant" { "assistant" } else { "user" },
                        "content": content
                    })
                })
                .collect();

            if ctx.images.is_empty() {
                messages.push(json!({ "role": "user", "content": ctx.user_prompt }));
            } else {
                let mut parts: Vec<Value> = ctx
                    .images
                    .iter()
                    .map(|img| {
                        json!({
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": img.mime_type,
                                "data": img.base64
                            }
                        })
                    })
                    .collect();
                parts.push(json!({ "type": "text", "text": ctx.user_prompt }));
                messages.push(json!({ "role": "user", "content": parts }));
            }

            let mut final_text = String::new();
            let mut hit_step_limit = false;

            for step in 0..MAX_TOOL_STEPS {
                update_thread_step(&ctx, step + 1, MAX_TOOL_STEPS);
                let payload = json!({
                    "model": model,
                    "max_tokens": 8192,
                    "stream": true,
                    "system": sys_prompt,
                    "tools": anthropic_tools,
                    "messages": messages
                });
                let req = client
                    .post(&endpoint)
                    .header("x-api-key", &api_key)
                    .header("anthropic-version", "2023-06-01")
                    .json(&payload);
                let mut resp = send_http_cancellable(req, ctx.cancel_rx.clone()).await?;
                let status = resp.status();
                if !status.is_success() {
                    let err_txt = resp.text().await.unwrap_or_default();
                    return Err(format!("Anthropic API error ({}): {}", status, err_txt));
                }

                // Accumulate streamed content blocks by index
                // Each block: (block_type, id, name, text_or_json_acc)
                let mut block_acc: std::collections::BTreeMap<usize, (String, String, String, String)> =
                    std::collections::BTreeMap::new();
                let mut step_text = String::new();
                let mut step_thinking = String::new();
                let mut sse_buf = String::new();
                let mut last_emit = Instant::now() - Duration::from_millis(200);
                let mut cancel_rx = ctx.cancel_rx.clone();

                while let Some(chunk) = next_chunk_cancellable(&mut resp, &mut cancel_rx).await? {
                    sse_buf.push_str(&String::from_utf8_lossy(&chunk));
                    while let Some(nl_pos) = sse_buf.find('\n') {
                        let line = sse_buf[..nl_pos].trim().to_string();
                        sse_buf.drain(..=nl_pos);
                        if !line.starts_with("data:") {
                            continue;
                        }
                        let data = line.trim_start_matches("data:").trim();
                        if data.is_empty() {
                            continue;
                        }
                        let Ok(ev) = serde_json::from_str::<Value>(data) else {
                            continue;
                        };
                        match ev["type"].as_str() {
                            Some("message_start") => {
                                total_in_tokens +=
                                    ev["message"]["usage"]["input_tokens"].as_u64().unwrap_or(0);
                            }
                            Some("message_delta") => {
                                total_out_tokens += ev["usage"]["output_tokens"].as_u64().unwrap_or(0);
                            }
                            Some("content_block_start") => {
                                let idx = ev["index"].as_u64().unwrap_or(0) as usize;
                                let cb = &ev["content_block"];
                                let btype = cb["type"].as_str().unwrap_or("").to_string();
                                let bid = cb["id"].as_str().unwrap_or("").to_string();
                                let bname = cb["name"].as_str().unwrap_or("").to_string();
                                let init_txt = cb["text"]
                                    .as_str()
                                    .or_else(|| cb["thinking"].as_str())
                                    .unwrap_or("")
                                    .to_string();
                                if btype == "text" {
                                    step_text.push_str(&init_txt);
                                } else if btype == "thinking" {
                                    step_thinking.push_str(&init_txt);
                                }
                                block_acc.insert(idx, (btype, bid, bname, init_txt));
                            }
                            Some("content_block_delta") => {
                                let idx = ev["index"].as_u64().unwrap_or(0) as usize;
                                let delta = &ev["delta"];
                                match delta["type"].as_str() {
                                    Some("text_delta") => {
                                        if let Some(t) = delta["text"].as_str() {
                                            step_text.push_str(t);
                                            if let Some(b) = block_acc.get_mut(&idx) {
                                                b.3.push_str(t);
                                            }
                                        }
                                    }
                                    Some("thinking_delta") => {
                                        if let Some(t) = delta["thinking"].as_str() {
                                            step_thinking.push_str(t);
                                            if let Some(b) = block_acc.get_mut(&idx) {
                                                b.3.push_str(t);
                                            }
                                        }
                                    }
                                    Some("input_json_delta") => {
                                        if let Some(pj) = delta["partial_json"].as_str() {
                                            if let Some(b) = block_acc.get_mut(&idx) {
                                                b.3.push_str(pj);
                                            }
                                        }
                                    }
                                    _ => {}
                                }
                            }
                            _ => {}
                        }
                        if last_emit.elapsed() >= Duration::from_millis(65) {
                            if !step_thinking.trim().is_empty() {
                                emit_entry(
                                    &ctx.app,
                                    &ctx.store,
                                    &ctx.thread_id,
                                    TimelineEntry::Thinking {
                                        id: thinking_entry_id.clone(),
                                        turn_id: ctx.turn_id.clone(),
                                        content: step_thinking.trim().to_string(),
                                        streaming: true,
                                        timestamp: now_ms(),
                                    },
                                );
                            }
                            if !step_text.trim().is_empty() {
                                final_text = step_text.clone();
                                emit_entry(
                                    &ctx.app,
                                    &ctx.store,
                                    &ctx.thread_id,
                                    TimelineEntry::AssistantMessage {
                                        id: assistant_entry_id.clone(),
                                        turn_id: ctx.turn_id.clone(),
                                        content: final_text.clone(),
                                        model: Some(model.clone()),
                                        streaming: true,
                                        input_tokens: total_in_tokens,
                                        output_tokens: total_out_tokens,
                                        duration_ms: started_at.elapsed().as_millis() as u64,
                                        timestamp: now_ms(),
                                    },
                                );
                            }
                            last_emit = Instant::now();
                        }
                    }
                }

                if !step_thinking.trim().is_empty() {
                    emit_entry(
                        &ctx.app,
                        &ctx.store,
                        &ctx.thread_id,
                        TimelineEntry::Thinking {
                            id: thinking_entry_id.clone(),
                            turn_id: ctx.turn_id.clone(),
                            content: step_thinking.trim().to_string(),
                            streaming: false,
                            timestamp: now_ms(),
                        },
                    );
                }

                if !step_text.trim().is_empty() {
                    final_text = step_text.clone();
                    emit_entry(
                        &ctx.app,
                        &ctx.store,
                        &ctx.thread_id,
                        TimelineEntry::AssistantMessage {
                            id: assistant_entry_id.clone(),
                            turn_id: ctx.turn_id.clone(),
                            content: final_text.clone(),
                            model: Some(model.clone()),
                            streaming: true,
                            input_tokens: total_in_tokens,
                            output_tokens: total_out_tokens,
                            duration_ms: started_at.elapsed().as_millis() as u64,
                            timestamp: now_ms(),
                        },
                    );
                }

                let mut blocks: Vec<Value> = Vec::new();
                let mut tool_calls: Vec<ParsedToolCall> = Vec::new();
                for (_idx, (btype, bid, bname, bbody)) in block_acc {
                    match btype.as_str() {
                        "text" => {
                            blocks.push(json!({ "type": "text", "text": bbody }));
                        }
                        "tool_use" => {
                            let parsed_input =
                                serde_json::from_str::<Value>(&bbody).unwrap_or_else(|_| json!({}));
                            blocks.push(json!({
                                "type": "tool_use",
                                "id": bid,
                                "name": bname,
                                "input": parsed_input
                            }));
                            tool_calls.push(ParsedToolCall {
                                call_id: bid,
                                name: bname,
                                args: parsed_input,
                            });
                        }
                        _ => {}
                    }
                }

                if tool_calls.is_empty() {
                    break;
                }
                if step + 1 >= MAX_TOOL_STEPS {
                    hit_step_limit = true;
                }

                messages.push(json!({ "role": "assistant", "content": blocks }));
                let mut result_blocks = Vec::new();
                for call in &tool_calls {
                    let out = execute_single_tool(
                        &mut ctx,
                        call,
                        &dirty_norm,
                        &mut session_auto_approved,
                        &mcp_tool_map,
                    )
                    .await?;
                    result_blocks.push(json!({
                        "type": "tool_result",
                        "tool_use_id": call.call_id,
                        "content": out
                    }));
                }
                messages.push(json!({ "role": "user", "content": result_blocks }));
            }

            if hit_step_limit {
                emit_step_limit_notice(&ctx);
            }

            let dur = started_at.elapsed().as_millis() as u64;
            emit_entry(
                &ctx.app,
                &ctx.store,
                &ctx.thread_id,
                TimelineEntry::AssistantMessage {
                    id: assistant_entry_id,
                    turn_id: ctx.turn_id.clone(),
                    content: final_text.clone(),
                    model: Some(model.clone()),
                    streaming: false,
                    input_tokens: total_in_tokens,
                    output_tokens: total_out_tokens,
                    duration_ms: dur,
                    timestamp: now_ms(),
                },
            );

            Ok(ApiTurnOutcome {
                final_text,
                model_used: model,
                input_tokens: total_in_tokens,
                output_tokens: total_out_tokens,
                duration_ms: dur,
            })
        }

        "gemini-api" => {
            let api_key = ctx
                .api_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Gemini API key is required.".to_string())?
                .to_string();
            let model = if ctx.model.trim().is_empty() {
                "gemini-2.5-flash".to_string()
            } else {
                ctx.model.trim().to_string()
            };
            let endpoint = format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{}:streamGenerateContent?alt=sse&key={}",
                model, api_key
            );

            let mut contents: Vec<Value> = ctx
                .prior_messages
                .iter()
                .map(|(role, content)| {
                    json!({
                        "role": if role == "assistant" { "model" } else { "user" },
                        "parts": [{ "text": content }]
                    })
                })
                .collect();

            let mut user_parts = vec![json!({ "text": ctx.user_prompt })];
            for img in &ctx.images {
                user_parts.push(json!({
                    "inline_data": {
                        "mime_type": img.mime_type,
                        "data": img.base64
                    }
                }));
            }
            contents.push(json!({ "role": "user", "parts": user_parts }));

            let mut final_text = String::new();
            let mut hit_step_limit = false;

            for step in 0..MAX_TOOL_STEPS {
                update_thread_step(&ctx, step + 1, MAX_TOOL_STEPS);
                let payload = json!({
                    "systemInstruction": { "parts": [{ "text": sys_prompt }] },
                    "tools": [{ "functionDeclarations": schemas }],
                    "contents": contents
                });

                let req = client.post(&endpoint).json(&payload);
                let mut resp = send_http_cancellable(req, ctx.cancel_rx.clone()).await?;
                let status = resp.status();
                if !status.is_success() {
                    let err_txt = resp.text().await.unwrap_or_default();
                    return Err(format!("Gemini API error ({}): {}", status, err_txt));
                }

                let mut step_text = String::new();
                let mut step_thinking = String::new();
                let mut collected_parts: Vec<Value> = Vec::new();
                let mut calls: Vec<ParsedToolCall> = Vec::new();
                let mut sse_buf = String::new();
                let mut last_emit = Instant::now() - Duration::from_millis(200);
                let mut cancel_rx = ctx.cancel_rx.clone();
                let mut step_in_tok: u64 = 0;
                let mut step_out_tok: u64 = 0;

                while let Some(chunk) = next_chunk_cancellable(&mut resp, &mut cancel_rx).await? {
                    sse_buf.push_str(&String::from_utf8_lossy(&chunk));
                    while let Some(nl_pos) = sse_buf.find('\n') {
                        let line = sse_buf[..nl_pos].trim().to_string();
                        sse_buf.drain(..=nl_pos);
                        if !line.starts_with("data:") {
                            continue;
                        }
                        let data = line.trim_start_matches("data:").trim();
                        if data.is_empty() {
                            continue;
                        }
                        let Ok(ev) = serde_json::from_str::<Value>(data) else {
                            continue;
                        };
                        if let Some(um) = ev.get("usageMetadata") {
                            step_in_tok = um["promptTokenCount"].as_u64().unwrap_or(step_in_tok);
                            step_out_tok =
                                um["candidatesTokenCount"].as_u64().unwrap_or(step_out_tok);
                        }
                        let parts = ev["candidates"][0]["content"]["parts"]
                            .as_array()
                            .cloned()
                            .unwrap_or_default();
                        for part in parts {
                            if part.get("thought").and_then(|v| v.as_bool()).unwrap_or(false) {
                                if let Some(t) = part["text"].as_str() {
                                    step_thinking.push_str(t);
                                }
                            } else if let Some(t) = part["text"].as_str() {
                                step_text.push_str(t);
                            }
                            if let Some(fc) = part.get("functionCall") {
                                let idx = calls.len();
                                calls.push(ParsedToolCall {
                                    call_id: format!("gemini_{}_{}", step, idx),
                                    name: fc["name"].as_str().unwrap_or("").to_string(),
                                    args: fc["args"].clone(),
                                });
                            }
                            collected_parts.push(part);
                        }

                        if last_emit.elapsed() >= Duration::from_millis(65) {
                            if !step_thinking.trim().is_empty() {
                                emit_entry(
                                    &ctx.app,
                                    &ctx.store,
                                    &ctx.thread_id,
                                    TimelineEntry::Thinking {
                                        id: thinking_entry_id.clone(),
                                        turn_id: ctx.turn_id.clone(),
                                        content: step_thinking.trim().to_string(),
                                        streaming: true,
                                        timestamp: now_ms(),
                                    },
                                );
                            }
                            if !step_text.trim().is_empty() {
                                final_text = step_text.clone();
                                emit_entry(
                                    &ctx.app,
                                    &ctx.store,
                                    &ctx.thread_id,
                                    TimelineEntry::AssistantMessage {
                                        id: assistant_entry_id.clone(),
                                        turn_id: ctx.turn_id.clone(),
                                        content: final_text.clone(),
                                        model: Some(model.clone()),
                                        streaming: true,
                                        input_tokens: total_in_tokens + step_in_tok,
                                        output_tokens: total_out_tokens + step_out_tok,
                                        duration_ms: started_at.elapsed().as_millis() as u64,
                                        timestamp: now_ms(),
                                    },
                                );
                            }
                            last_emit = Instant::now();
                        }
                    }
                }
                total_in_tokens += step_in_tok;
                total_out_tokens += step_out_tok;

                if !step_thinking.trim().is_empty() {
                    emit_entry(
                        &ctx.app,
                        &ctx.store,
                        &ctx.thread_id,
                        TimelineEntry::Thinking {
                            id: thinking_entry_id.clone(),
                            turn_id: ctx.turn_id.clone(),
                            content: step_thinking.trim().to_string(),
                            streaming: false,
                            timestamp: now_ms(),
                        },
                    );
                }

                if !step_text.trim().is_empty() {
                    final_text = step_text.clone();
                    emit_entry(
                        &ctx.app,
                        &ctx.store,
                        &ctx.thread_id,
                        TimelineEntry::AssistantMessage {
                            id: assistant_entry_id.clone(),
                            turn_id: ctx.turn_id.clone(),
                            content: final_text.clone(),
                            model: Some(model.clone()),
                            streaming: true,
                            input_tokens: total_in_tokens,
                            output_tokens: total_out_tokens,
                            duration_ms: started_at.elapsed().as_millis() as u64,
                            timestamp: now_ms(),
                        },
                    );
                }

                if calls.is_empty() {
                    break;
                }
                if step + 1 >= MAX_TOOL_STEPS {
                    hit_step_limit = true;
                }

                contents.push(json!({ "role": "model", "parts": collected_parts }));
                let mut resp_parts = Vec::new();
                for call in &calls {
                    let out = execute_single_tool(
                        &mut ctx,
                        call,
                        &dirty_norm,
                        &mut session_auto_approved,
                        &mcp_tool_map,
                    )
                    .await?;
                    resp_parts.push(json!({
                        "functionResponse": {
                            "name": call.name,
                            "response": { "result": out }
                        }
                    }));
                }
                contents.push(json!({ "role": "user", "parts": resp_parts }));
            }

            if hit_step_limit {
                emit_step_limit_notice(&ctx);
            }

            let dur = started_at.elapsed().as_millis() as u64;
            emit_entry(
                &ctx.app,
                &ctx.store,
                &ctx.thread_id,
                TimelineEntry::AssistantMessage {
                    id: assistant_entry_id,
                    turn_id: ctx.turn_id.clone(),
                    content: final_text.clone(),
                    model: Some(model.clone()),
                    streaming: false,
                    input_tokens: total_in_tokens,
                    output_tokens: total_out_tokens,
                    duration_ms: dur,
                    timestamp: now_ms(),
                },
            );

            Ok(ApiTurnOutcome {
                final_text,
                model_used: model,
                input_tokens: total_in_tokens,
                output_tokens: total_out_tokens,
                duration_ms: dur,
            })
        }

        other => Err(format!("Unsupported API provider: {}", other)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_shift_jis_and_crlf_on_write() {
        let tmp = std::env::temp_dir().join(format!(
            "onigiri_harness_enc_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        let file = tmp.join("legacy.md");
        let sjis_bytes = crate::encode_text_with_encoding("見出し\r\n本文テスト\r\n", Some("shift_jis")).unwrap();
        fs::write(&file, &sjis_bytes).unwrap();

        let used_enc = write_workspace_file_preserving_encoding(&file, "見出し\n更新後の本文\n").unwrap();
        assert_eq!(used_enc, "shift_jis");

        let raw_after = fs::read(&file).unwrap();
        let decoded = crate::decode_bytes_with_encoding(&raw_after, None).unwrap();
        assert_eq!(decoded.encoding, "shift_jis");
        assert_eq!(decoded.eol, "\r\n");
        assert_eq!(decoded.content, "見出し\r\n更新後の本文\r\n");

        // Rejects path traversal
        assert!(resolve_safe_workspace_path(&tmp.to_string_lossy(), "../outside.md").is_err());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn command_policy_and_web_fetch_guards_work() {
        let allows = vec!["npm test".to_string(), "git status".to_string()];
        let denies = vec!["rm -rf /".to_string(), "git push --force".to_string()];
        assert_eq!(eval_command_policy("npm test", &allows, &denies), "allow");
        assert_eq!(eval_command_policy("npm test && echo bad", &allows, &denies), "ask");
        assert_eq!(eval_command_policy("git push --force origin main", &allows, &denies), "deny");

        assert!(is_public_fetch_url("https://example.com/docs").is_ok());
        assert!(is_public_fetch_url("http://127.0.0.1:8080/secret").is_err());
        assert!(is_public_fetch_url("http://localhost:3000").is_err());
        assert!(is_public_fetch_url("file:///etc/passwd").is_err());

        let text = strip_html_to_text("<html><head><style>body{}</style><script>alert(1)</script></head><body><h1>Hello</h1><p>World</p></body></html>");
        assert!(text.contains("Hello"));
        assert!(text.contains("World"));
        assert!(!text.contains("alert(1)"));
    }
}
