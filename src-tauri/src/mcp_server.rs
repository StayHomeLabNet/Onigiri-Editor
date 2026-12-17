use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{Emitter, Manager, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{oneshot, watch, Mutex as AsyncMutex, RwLock};
use tokio::task::JoinHandle;

pub const DEFAULT_MCP_SERVER_PORT: u16 = 49131;
const MAX_HTTP_BODY_BYTES: usize = 4 * 1024 * 1024; // 4 MiB
const BRIDGE_TIMEOUT_SECS: u64 = 15;
const MAX_RECENT_LOGS: usize = 25;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerLogEntry {
    pub id: u64,
    pub timestamp_ms: u64,
    pub method: String,
    pub tool_name: Option<String>,
    pub ok: bool,
    pub duration_ms: u64,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerStatus {
    pub running: bool,
    pub url: Option<String>,
    pub port: u16,
    pub allow_write: bool,
    pub require_auth: bool,
    pub token: String,
    pub request_count: u64,
    pub discovery_path: String,
    pub executable_path: String,
    pub recent_logs: Vec<McpServerLogEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiscoveryRecord {
    url: String,
    port: u16,
    token: String,
    require_auth: bool,
    allow_write: bool,
    pid: u32,
    version: String,
}

#[derive(Debug, Clone)]
struct McpServerConfigInner {
    running: bool,
    port: u16,
    allow_write: bool,
    require_auth: bool,
    token: String,
}

struct ServerControl {
    shutdown_tx: watch::Sender<bool>,
    join_handle: JoinHandle<()>,
}

pub struct McpServerState {
    config: Arc<RwLock<McpServerConfigInner>>,
    server_control: Arc<AsyncMutex<Option<ServerControl>>>,
    pending_requests: Arc<Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>>,
    request_counter: Arc<AtomicU64>,
    log_counter: Arc<AtomicU64>,
    recent_logs: Arc<Mutex<VecDeque<McpServerLogEntry>>>,
}

impl McpServerState {
    pub fn new() -> Self {
        Self {
            config: Arc::new(RwLock::new(McpServerConfigInner {
                running: false,
                port: DEFAULT_MCP_SERVER_PORT,
                allow_write: false,
                require_auth: true,
                token: generate_auth_token(),
            })),
            server_control: Arc::new(AsyncMutex::new(None)),
            pending_requests: Arc::new(Mutex::new(HashMap::new())),
            request_counter: Arc::new(AtomicU64::new(0)),
            log_counter: Arc::new(AtomicU64::new(0)),
            recent_logs: Arc::new(Mutex::new(VecDeque::with_capacity(MAX_RECENT_LOGS))),
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn generate_auth_token() -> String {
    let mut seed = Vec::with_capacity(96);
    #[cfg(unix)]
    {
        if let Ok(mut f) = fs::File::open("/dev/urandom") {
            use std::io::Read;
            let mut buf = [0u8; 32];
            if f.read_exact(&mut buf).is_ok() {
                seed.extend_from_slice(&buf);
            }
        }
    }
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    seed.extend_from_slice(&nanos.to_le_bytes());
    seed.extend_from_slice(&std::process::id().to_le_bytes());
    let stack_addr = (&seed as *const Vec<u8>) as usize;
    seed.extend_from_slice(&stack_addr.to_le_bytes());

    let digest = Sha256::digest(&seed);
    let mut hex = String::with_capacity(48);
    for b in digest.iter().take(24) {
        hex.push_str(&format!("{:02x}", b));
    }
    format!("onigiri_{}", hex)
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (&x, &y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn discovery_file_path() -> PathBuf {
    #[cfg(target_os = "macos")]
    {
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home)
                .join("Library/Application Support/onigiri-editor/mcp-server.json");
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            return PathBuf::from(local).join("onigiri-editor").join("mcp-server.json");
        }
        if let Some(app_data) = std::env::var_os("APPDATA") {
            return PathBuf::from(app_data).join("onigiri-editor").join("mcp-server.json");
        }
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        if let Some(xdg) = std::env::var_os("XDG_CONFIG_HOME") {
            return PathBuf::from(xdg).join("onigiri-editor/mcp-server.json");
        }
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home).join(".config/onigiri-editor/mcp-server.json");
        }
    }
    std::env::temp_dir().join("onigiri-editor-mcp-server.json")
}

fn write_discovery_file(cfg: &McpServerConfigInner) {
    let path = discovery_file_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let rec = DiscoveryRecord {
        url: format!("http://127.0.0.1:{}/mcp", cfg.port),
        port: cfg.port,
        token: if cfg.require_auth {
            cfg.token.clone()
        } else {
            String::new()
        },
        require_auth: cfg.require_auth,
        allow_write: cfg.allow_write,
        pid: std::process::id(),
        version: env!("CARGO_PKG_VERSION").to_string(),
    };
    if let Ok(json_text) = serde_json::to_string_pretty(&rec) {
        let _ = fs::write(&path, format!("{}\n", json_text));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
        }
    }
}

fn remove_discovery_file() {
    let path = discovery_file_path();
    let _ = fs::remove_file(path);
}

fn executable_path_string() -> String {
    std::env::current_exe()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| "onigiri-editor".to_string())
}

fn is_allowed_origin(origin: &str) -> bool {
    let lower = origin.trim().to_ascii_lowercase();
    if lower.is_empty() || lower == "null" {
        return true;
    }
    let prefixes = [
        "http://127.0.0.1",
        "https://127.0.0.1",
        "http://localhost",
        "https://localhost",
        "http://[::1]",
        "https://[::1]",
        "tauri://localhost",
        "http://tauri.localhost",
        "https://tauri.localhost",
    ];
    for p in prefixes {
        if lower == p
            || lower.starts_with(&format!("{}:", p))
            || lower.starts_with(&format!("{}/", p))
        {
            return true;
        }
    }
    false
}

fn push_log(
    logs: &Arc<Mutex<VecDeque<McpServerLogEntry>>>,
    log_counter: &Arc<AtomicU64>,
    method: &str,
    tool_name: Option<String>,
    ok: bool,
    duration_ms: u64,
    detail: Option<String>,
) {
    let id = log_counter.fetch_add(1, Ordering::Relaxed) + 1;
    let entry = McpServerLogEntry {
        id,
        timestamp_ms: now_ms(),
        method: method.to_string(),
        tool_name,
        ok,
        duration_ms,
        detail,
    };
    if let Ok(mut guard) = logs.lock() {
        if guard.len() >= MAX_RECENT_LOGS {
            guard.pop_back();
        }
        guard.push_front(entry);
    }
}

async fn build_status_from_state(state: &McpServerState) -> McpServerStatus {
    let cfg = state.config.read().await.clone();
    let logs = state
        .recent_logs
        .lock()
        .map(|g| g.iter().cloned().collect())
        .unwrap_or_default();
    McpServerStatus {
        running: cfg.running,
        url: if cfg.running {
            Some(format!("http://127.0.0.1:{}/mcp", cfg.port))
        } else {
            None
        },
        port: cfg.port,
        allow_write: cfg.allow_write,
        require_auth: cfg.require_auth,
        token: cfg.token,
        request_count: state.request_counter.load(Ordering::Relaxed),
        discovery_path: discovery_file_path().to_string_lossy().to_string(),
        executable_path: executable_path_string(),
        recent_logs: logs,
    }
}

pub fn build_mcp_tools_list() -> Value {
    json!([
        {
            "name": "get_editor_status",
            "description": "Get current Onigiri Editor status including active mode, theme, locale, workspace folder, open tab count, active tab metadata, and write permission.",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true
            }
        },
        {
            "name": "list_open_tabs",
            "description": "List all currently open editor tabs in Onigiri Editor with id, title, filePath, isActive, isDirty, language, lineCount, charCount, and cursor position.",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true
            }
        },
        {
            "name": "get_active_document",
            "description": "Read the active editor tab's live content (including unsaved changes), current selection, cursor position, and Markdown headings outline. Optionally specify 1-based startLine and endLine.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "startLine": { "type": "integer", "minimum": 1, "description": "Optional 1-based inclusive start line." },
                    "endLine": { "type": "integer", "minimum": 1, "description": "Optional 1-based inclusive end line." }
                },
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true
            }
        },
        {
            "name": "read_tab",
            "description": "Read the live buffer content of a specific open tab by tabId or filePath (including unsaved edits).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "tabId": { "type": "string", "description": "Tab ID from list_open_tabs." },
                    "path": { "type": "string", "description": "File path (exact or suffix match) of an open tab." },
                    "startLine": { "type": "integer", "minimum": 1 },
                    "endLine": { "type": "integer", "minimum": 1 }
                },
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true
            }
        },
        {
            "name": "get_outline",
            "description": "Extract Markdown headings outline (level, text, line) from the active document or a specified open tab.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "tabId": { "type": "string", "description": "Optional tab ID. Defaults to active tab." }
                },
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true
            }
        },
        {
            "name": "search_open_tabs",
            "description": "Search across all currently open tabs (including unsaved buffers) using plain text or regular expression.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Search string or regular expression." },
                    "useRegex": { "type": "boolean", "default": false },
                    "caseSensitive": { "type": "boolean", "default": false },
                    "maxMatches": { "type": "integer", "minimum": 1, "maximum": 200, "default": 50 }
                },
                "required": ["query"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true
            }
        },
        {
            "name": "search_workspace",
            "description": "Search files across the currently open workspace folder in Onigiri Editor using plain text or regular expression.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Search query or regex pattern." },
                    "useRegex": { "type": "boolean", "default": false },
                    "caseSensitive": { "type": "boolean", "default": false },
                    "maxFiles": { "type": "integer", "minimum": 1, "maximum": 100, "default": 30 }
                },
                "required": ["query"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true
            }
        },
        {
            "name": "get_workspace_notes",
            "description": "Get Onigiri Editor's Knowledge Graph index of Markdown notes in the current workspace (titles, #tags, [[WikiLinks]], and relative Markdown links).",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true
            }
        },
        {
            "name": "open_file",
            "description": "Open a file path in Onigiri Editor (or focus it if already open), optionally jumping to a 1-based line number.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "Absolute path (or workspace-relative path) to open." },
                    "line": { "type": "integer", "minimum": 1, "description": "Optional 1-based line number to jump to." }
                },
                "required": ["path"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true
            }
        },
        {
            "name": "create_document",
            "description": "Create a new unsaved tab in Onigiri Editor with optional title and initial content. Requires 'Allow write operations' to be enabled in Onigiri MCP Server settings.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "Tab display title (e.g. 'Draft.md')." },
                    "content": { "type": "string", "description": "Initial document text." }
                },
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": false,
                "destructiveHint": false,
                "idempotentHint": false
            }
        },
        {
            "name": "update_document",
            "description": "Edit an open tab's live buffer in Onigiri Editor (automatically creates a snapshot before editing so the user can revert). Requires 'Allow write operations' to be enabled.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "tabId": { "type": "string", "description": "Optional target tab ID. Defaults to active tab." },
                    "mode": {
                        "type": "string",
                        "enum": ["replace_all", "replace_range", "replace_selection", "append", "insert_at_line"],
                        "default": "replace_all",
                        "description": "How to apply content to the document."
                    },
                    "content": { "type": "string", "description": "Text content to insert or replace with." },
                    "startLine": { "type": "integer", "minimum": 1, "description": "1-based start line for replace_range." },
                    "endLine": { "type": "integer", "minimum": 1, "description": "1-based inclusive end line for replace_range." },
                    "line": { "type": "integer", "minimum": 1, "description": "1-based line number for insert_at_line." },
                    "createSnapshot": { "type": "boolean", "default": true, "description": "Save a pre-edit snapshot in Onigiri history." }
                },
                "required": ["content"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": false,
                "destructiveHint": false,
                "idempotentHint": false
            }
        },
        {
            "name": "save_document",
            "description": "Save an open file-backed tab (or active tab) to disk in Onigiri Editor. Requires 'Allow write operations' to be enabled.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "tabId": { "type": "string", "description": "Optional tab ID. Defaults to active tab." }
                },
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": false,
                "destructiveHint": false,
                "idempotentHint": true
            }
        }
    ])
}

pub fn build_mcp_resources_list() -> Value {
    json!([
        {
            "uri": "onigiri://active-document",
            "name": "Active Document",
            "description": "Live text content of the currently focused tab in Onigiri Editor (including unsaved edits).",
            "mimeType": "text/markdown"
        },
        {
            "uri": "onigiri://open-tabs",
            "name": "Open Tabs",
            "description": "JSON summary of all tabs currently open in Onigiri Editor.",
            "mimeType": "application/json"
        },
        {
            "uri": "onigiri://workspace-notes",
            "name": "Workspace Knowledge Notes",
            "description": "JSON index of Markdown notes, tags, and WikiLinks in the active workspace.",
            "mimeType": "application/json"
        }
    ])
}

fn is_write_tool(name: &str) -> bool {
    matches!(name, "create_document" | "update_document" | "save_document")
}

async fn bridge_frontend_call(
    app: &tauri::AppHandle,
    pending: &Arc<Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>>,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    let target_label = crate::focused_or_primary_window_label(app)
        .ok_or_else(|| "No active Onigiri Editor window is available.".to_string())?;

    let req_id = format!(
        "mcp-{}-{}",
        now_ms(),
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.subsec_nanos())
            .unwrap_or(0)
    );
    let (tx, rx) = oneshot::channel::<Result<Value, String>>();
    {
        let mut guard = pending
            .lock()
            .map_err(|_| "Pending request lock poisoned.".to_string())?;
        guard.insert(req_id.clone(), tx);
    }

    let emit_res = app.emit_to(
        &target_label,
        "onigiri-mcp-request",
        json!({
            "requestId": req_id,
            "method": method,
            "params": params,
        }),
    );
    if let Err(err) = emit_res {
        if let Ok(mut guard) = pending.lock() {
            guard.remove(&req_id);
        }
        return Err(format!("Failed to communicate with editor window: {}", err));
    }

    match tokio::time::timeout(Duration::from_secs(BRIDGE_TIMEOUT_SECS), rx).await {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err("Editor window cancelled the MCP request.".to_string()),
        Err(_) => {
            if let Ok(mut guard) = pending.lock() {
                guard.remove(&req_id);
            }
            Err("Timed out waiting for Onigiri Editor window response.".to_string())
        }
    }
}

async fn execute_tool_call(
    app: &tauri::AppHandle,
    config: &Arc<RwLock<McpServerConfigInner>>,
    pending: &Arc<Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>>,
    tool_name: &str,
    arguments: Value,
) -> Result<Value, String> {
    if is_write_tool(tool_name) {
        let allow_write = config.read().await.allow_write;
        if !allow_write {
            return Err(
                "Write operations are disabled in Onigiri MCP Server. Enable 'Allow write operations' in Settings → Integrations."
                    .to_string(),
            );
        }
    }

    match tool_name {
        "search_workspace" => {
            let query = arguments
                .get("query")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let use_regex = arguments
                .get("useRegex")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let case_sensitive = arguments
                .get("caseSensitive")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let max_files = arguments
                .get("maxFiles")
                .and_then(|v| v.as_u64())
                .map(|n| n.clamp(1, 100) as usize)
                .unwrap_or(30);

            let status_val = bridge_frontend_call(app, pending, "get_editor_status", json!({})).await?;
            let ws_root = status_val
                .get("workspaceRoot")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "No workspace folder is currently open in Onigiri Editor.".to_string())?
                .to_string();

            let res = tokio::task::spawn_blocking(move || {
                crate::search_workspace_advanced_impl(
                    &ws_root,
                    &query,
                    case_sensitive,
                    use_regex,
                    max_files,
                )
            })
            .await
            .map_err(|e| format!("Workspace search task failed: {}", e))??;

            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "get_workspace_notes" => {
            let status_val = bridge_frontend_call(app, pending, "get_editor_status", json!({})).await?;
            let ws_root = status_val
                .get("workspaceRoot")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "No workspace folder is currently open in Onigiri Editor.".to_string())?
                .to_string();

            let notes = tokio::task::spawn_blocking(move || {
                crate::index_workspace_notes_impl(&ws_root)
            })
            .await
            .map_err(|e| format!("Workspace notes index task failed: {}", e))??;

            serde_json::to_value(notes).map_err(|e| e.to_string())
        }
        "get_editor_status"
        | "list_open_tabs"
        | "get_active_document"
        | "read_tab"
        | "get_outline"
        | "search_open_tabs"
        | "open_file"
        | "create_document"
        | "update_document"
        | "save_document" => bridge_frontend_call(app, pending, tool_name, arguments).await,
        _ => Err(format!("Unknown tool: {}", tool_name)),
    }
}

fn jsonrpc_ok(id: Value, result: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result
    })
}

fn jsonrpc_err(id: Value, code: i64, message: impl Into<String>) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {
            "code": code,
            "message": message.into()
        }
    })
}

async fn handle_single_jsonrpc(
    app: &tauri::AppHandle,
    config: &Arc<RwLock<McpServerConfigInner>>,
    pending: &Arc<Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>>,
    request_counter: &Arc<AtomicU64>,
    logs: &Arc<Mutex<VecDeque<McpServerLogEntry>>>,
    log_counter: &Arc<AtomicU64>,
    req: Value,
) -> Option<Value> {
    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let id = req.get("id").cloned();
    let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

    // Notifications (no id) require no JSON-RPC response object
    let Some(req_id) = id else {
        if !method.is_empty() {
            push_log(logs, log_counter, method, None, true, 0, None);
        }
        return None;
    };

    request_counter.fetch_add(1, Ordering::Relaxed);
    let started = Instant::now();

    let response = match method {
        "initialize" => {
            let client_ver = params
                .get("protocolVersion")
                .and_then(|v| v.as_str())
                .unwrap_or("2025-03-26");
            let negotiated = match client_ver {
                "2024-11-05" | "2025-03-26" | "2025-06-18" => client_ver,
                _ => "2025-03-26",
            };
            push_log(
                logs,
                log_counter,
                "initialize",
                None,
                true,
                started.elapsed().as_millis() as u64,
                Some(negotiated.to_string()),
            );
            jsonrpc_ok(
                req_id,
                json!({
                    "protocolVersion": negotiated,
                    "capabilities": {
                        "tools": { "listChanged": false },
                        "resources": { "subscribe": false, "listChanged": false }
                    },
                    "serverInfo": {
                        "name": "onigiri-editor",
                        "title": "Onigiri Editor",
                        "version": env!("CARGO_PKG_VERSION")
                    },
                    "instructions": "Interact with the running Onigiri Editor instance: inspect open tabs, read live unsaved documents, search open buffers or workspace files, query Markdown outlines and Knowledge Graph notes, and (when write permission is enabled) edit or save documents."
                }),
            )
        }
        "ping" => jsonrpc_ok(req_id, json!({})),
        "tools/list" => {
            push_log(
                logs,
                log_counter,
                "tools/list",
                None,
                true,
                started.elapsed().as_millis() as u64,
                None,
            );
            jsonrpc_ok(req_id, json!({ "tools": build_mcp_tools_list() }))
        }
        "tools/call" => {
            let tool_name = params
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let arguments = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));

            if tool_name.is_empty() {
                push_log(
                    logs,
                    log_counter,
                    "tools/call",
                    None,
                    false,
                    started.elapsed().as_millis() as u64,
                    Some("Missing tool name".to_string()),
                );
                jsonrpc_err(req_id, -32602, "Missing required parameter: name")
            } else {
                match execute_tool_call(app, config, pending, &tool_name, arguments).await {
                    Ok(result_val) => {
                        let text = if let Some(s) = result_val.as_str() {
                            s.to_string()
                        } else {
                            serde_json::to_string_pretty(&result_val)
                                .unwrap_or_else(|_| result_val.to_string())
                        };
                        push_log(
                            logs,
                            log_counter,
                            "tools/call",
                            Some(tool_name),
                            true,
                            started.elapsed().as_millis() as u64,
                            None,
                        );
                        jsonrpc_ok(
                            req_id,
                            json!({
                                "content": [{ "type": "text", "text": text }],
                                "structuredContent": result_val,
                                "isError": false
                            }),
                        )
                    }
                    Err(err_msg) => {
                        push_log(
                            logs,
                            log_counter,
                            "tools/call",
                            Some(tool_name),
                            false,
                            started.elapsed().as_millis() as u64,
                            Some(err_msg.clone()),
                        );
                        jsonrpc_ok(
                            req_id,
                            json!({
                                "content": [{ "type": "text", "text": err_msg }],
                                "isError": true
                            }),
                        )
                    }
                }
            }
        }
        "resources/list" => {
            push_log(
                logs,
                log_counter,
                "resources/list",
                None,
                true,
                started.elapsed().as_millis() as u64,
                None,
            );
            jsonrpc_ok(req_id, json!({ "resources": build_mcp_resources_list() }))
        }
        "resources/read" => {
            let uri = params
                .get("uri")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let res: Result<(String, String), String> = match uri.as_str() {
                "onigiri://active-document" => {
                    match execute_tool_call(app, config, pending, "get_active_document", json!({})).await {
                        Ok(val) => {
                            let content = val
                                .get("content")
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .to_string();
                            Ok(("text/markdown".to_string(), content))
                        }
                        Err(e) => Err(e),
                    }
                }
                "onigiri://open-tabs" => {
                    match execute_tool_call(app, config, pending, "list_open_tabs", json!({})).await {
                        Ok(val) => Ok((
                            "application/json".to_string(),
                            serde_json::to_string_pretty(&val).unwrap_or_else(|_| "[]".to_string()),
                        )),
                        Err(e) => Err(e),
                    }
                }
                "onigiri://workspace-notes" => {
                    match execute_tool_call(app, config, pending, "get_workspace_notes", json!({})).await {
                        Ok(val) => Ok((
                            "application/json".to_string(),
                            serde_json::to_string_pretty(&val).unwrap_or_else(|_| "[]".to_string()),
                        )),
                        Err(e) => Err(e),
                    }
                }
                _ => Err(format!("Unknown resource URI: {}", uri)),
            };

            match res {
                Ok((mime, text)) => {
                    push_log(
                        logs,
                        log_counter,
                        "resources/read",
                        Some(uri.clone()),
                        true,
                        started.elapsed().as_millis() as u64,
                        None,
                    );
                    jsonrpc_ok(
                        req_id,
                        json!({
                            "contents": [{
                                "uri": uri,
                                "mimeType": mime,
                                "text": text
                            }]
                        }),
                    )
                }
                Err(e) => {
                    push_log(
                        logs,
                        log_counter,
                        "resources/read",
                        Some(uri),
                        false,
                        started.elapsed().as_millis() as u64,
                        Some(e.clone()),
                    );
                    jsonrpc_err(req_id, -32002, e)
                }
            }
        }
        other => {
            push_log(
                logs,
                log_counter,
                other,
                None,
                false,
                started.elapsed().as_millis() as u64,
                Some("Method not found".to_string()),
            );
            jsonrpc_err(req_id, -32601, format!("Method not found: {}", other))
        }
    };

    Some(response)
}

struct ParsedHttpRequest {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

async fn read_http_request(stream: &mut TcpStream) -> Result<Option<ParsedHttpRequest>, String> {
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];

    let header_end = loop {
        if buf.len() > 64 * 1024 {
            return Err("HTTP headers too large".to_string());
        }
        let n = tokio::time::timeout(Duration::from_secs(10), stream.read(&mut chunk))
            .await
            .map_err(|_| "HTTP read timeout".to_string())?
            .map_err(|e| format!("HTTP read error: {}", e))?;
        if n == 0 {
            if buf.is_empty() {
                return Ok(None);
            }
            return Err("Unexpected EOF while reading HTTP headers".to_string());
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos;
        }
    };

    let header_str = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = header_str.split("\r\n");
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_ascii_uppercase();
    let raw_target = parts.next().unwrap_or("/");
    let path = raw_target
        .split('?')
        .next()
        .unwrap_or("/")
        .to_string();

    let mut headers = HashMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }

    if headers
        .get("expect")
        .map(|v| v.eq_ignore_ascii_case("100-continue"))
        .unwrap_or(false)
    {
        let _ = stream.write_all(b"HTTP/1.1 100 Continue\r\n\r\n").await;
    }

    let content_length: usize = headers
        .get("content-length")
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(0);
    if content_length > MAX_HTTP_BODY_BYTES {
        return Err("Request body exceeds 4 MiB limit".to_string());
    }

    let body_start = header_end + 4;
    let mut body = Vec::with_capacity(content_length);
    if buf.len() > body_start {
        let take = (buf.len() - body_start).min(content_length);
        body.extend_from_slice(&buf[body_start..body_start + take]);
    }
    while body.len() < content_length {
        let remaining = content_length - body.len();
        let to_read = remaining.min(chunk.len());
        let n = tokio::time::timeout(Duration::from_secs(10), stream.read(&mut chunk[..to_read]))
            .await
            .map_err(|_| "HTTP body read timeout".to_string())?
            .map_err(|e| format!("HTTP body read error: {}", e))?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
    }

    Ok(Some(ParsedHttpRequest {
        method,
        path,
        headers,
        body,
    }))
}

async fn write_http_response(
    stream: &mut TcpStream,
    status_line: &str,
    content_type: &str,
    extra_headers: &[(&str, &str)],
    body: &[u8],
) {
    let mut resp = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n",
        status_line,
        content_type,
        body.len()
    );
    for (k, v) in extra_headers {
        resp.push_str(&format!("{}: {}\r\n", k, v));
    }
    resp.push_str("\r\n");
    let _ = stream.write_all(resp.as_bytes()).await;
    if !body.is_empty() {
        let _ = stream.write_all(body).await;
    }
    let _ = stream.flush().await;
}

async fn handle_http_connection(
    mut stream: TcpStream,
    app: tauri::AppHandle,
    config: Arc<RwLock<McpServerConfigInner>>,
    pending: Arc<Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>>,
    request_counter: Arc<AtomicU64>,
    logs: Arc<Mutex<VecDeque<McpServerLogEntry>>>,
    log_counter: Arc<AtomicU64>,
) {
    let req = match read_http_request(&mut stream).await {
        Ok(Some(r)) => r,
        Ok(None) => return,
        Err(msg) => {
            let body = serde_json::to_vec(&json!({ "error": msg })).unwrap_or_default();
            write_http_response(&mut stream, "400 Bad Request", "application/json", &[], &body)
                .await;
            return;
        }
    };

    // Origin check to protect against cross-origin browser / DNS-rebinding attacks
    if let Some(origin) = req.headers.get("origin") {
        if !is_allowed_origin(origin) {
            let body = serde_json::to_vec(&json!({ "error": "Forbidden Origin" })).unwrap_or_default();
            write_http_response(&mut stream, "403 Forbidden", "application/json", &[], &body).await;
            return;
        }
    }

    let cors_origin = req
        .headers
        .get("origin")
        .cloned()
        .unwrap_or_else(|| "http://127.0.0.1".to_string());

    if req.method == "OPTIONS" {
        write_http_response(
            &mut stream,
            "204 No Content",
            "text/plain",
            &[
                ("Access-Control-Allow-Origin", cors_origin.as_str()),
                ("Access-Control-Allow-Methods", "POST, GET, OPTIONS"),
                (
                    "Access-Control-Allow-Headers",
                    "Content-Type, Authorization, Accept, MCP-Protocol-Version",
                ),
            ],
            b"",
        )
        .await;
        return;
    }

    if req.path == "/health" && req.method == "GET" {
        let body = serde_json::to_vec(&json!({
            "status": "ok",
            "server": "onigiri-editor-mcp",
            "version": env!("CARGO_PKG_VERSION")
        }))
        .unwrap_or_default();
        write_http_response(
            &mut stream,
            "200 OK",
            "application/json",
            &[("Access-Control-Allow-Origin", cors_origin.as_str())],
            &body,
        )
        .await;
        return;
    }

    if req.path != "/mcp" && req.path != "/" {
        let body = serde_json::to_vec(&json!({ "error": "Not Found" })).unwrap_or_default();
        write_http_response(&mut stream, "404 Not Found", "application/json", &[], &body).await;
        return;
    }

    if req.method == "GET" {
        let body = serde_json::to_vec(&json!({
            "error": "Use HTTP POST /mcp for MCP JSON-RPC requests."
        }))
        .unwrap_or_default();
        write_http_response(
            &mut stream,
            "405 Method Not Allowed",
            "application/json",
            &[("Allow", "POST, OPTIONS")],
            &body,
        )
        .await;
        return;
    }

    if req.method != "POST" {
        write_http_response(
            &mut stream,
            "405 Method Not Allowed",
            "text/plain",
            &[("Allow", "POST, OPTIONS")],
            b"Method Not Allowed",
        )
        .await;
        return;
    }

    // Auth check
    {
        let cfg = config.read().await;
        if cfg.require_auth {
            let auth_header = req
                .headers
                .get("authorization")
                .map(String::as_str)
                .unwrap_or("");
            let provided = auth_header
                .strip_prefix("Bearer ")
                .or_else(|| auth_header.strip_prefix("bearer "))
                .unwrap_or("")
                .trim();
            if !constant_time_eq(provided, &cfg.token) {
                let body = serde_json::to_vec(&jsonrpc_err(
                    Value::Null,
                    -32001,
                    "Unauthorized: missing or invalid Bearer token",
                ))
                .unwrap_or_default();
                write_http_response(
                    &mut stream,
                    "401 Unauthorized",
                    "application/json",
                    &[("WWW-Authenticate", "Bearer")],
                    &body,
                )
                .await;
                return;
            }
        }
    }

    let parsed: Value = match serde_json::from_slice(&req.body) {
        Ok(v) => v,
        Err(err) => {
            let body = serde_json::to_vec(&jsonrpc_err(
                Value::Null,
                -32700,
                format!("Parse error: {}", err),
            ))
            .unwrap_or_default();
            write_http_response(&mut stream, "400 Bad Request", "application/json", &[], &body)
                .await;
            return;
        }
    };

    let response_value: Option<Value> = if let Some(batch) = parsed.as_array() {
        let mut results = Vec::new();
        for item in batch {
            if let Some(res) = handle_single_jsonrpc(
                &app,
                &config,
                &pending,
                &request_counter,
                &logs,
                &log_counter,
                item.clone(),
            )
            .await
            {
                results.push(res);
            }
        }
        if results.is_empty() {
            None
        } else {
            Some(Value::Array(results))
        }
    } else {
        handle_single_jsonrpc(
            &app,
            &config,
            &pending,
            &request_counter,
            &logs,
            &log_counter,
            parsed,
        )
        .await
    };

    match response_value {
        Some(val) => {
            let body = serde_json::to_vec(&val).unwrap_or_default();
            write_http_response(
                &mut stream,
                "200 OK",
                "application/json",
                &[("Access-Control-Allow-Origin", cors_origin.as_str())],
                &body,
            )
            .await;
        }
        None => {
            write_http_response(
                &mut stream,
                "202 Accepted",
                "application/json",
                &[("Access-Control-Allow-Origin", cors_origin.as_str())],
                b"",
            )
            .await;
        }
    }
}

async fn stop_server_internal(state: &McpServerState) {
    let mut ctrl_guard = state.server_control.lock().await;
    if let Some(ctrl) = ctrl_guard.take() {
        let _ = ctrl.shutdown_tx.send(true);
        ctrl.join_handle.abort();
        let _ = ctrl.join_handle.await;
    }
    {
        let mut cfg = state.config.write().await;
        cfg.running = false;
    }
    if let Ok(mut pending) = state.pending_requests.lock() {
        pending.clear();
    }
    remove_discovery_file();
}

pub fn stop_mcp_server_sync(app: &tauri::AppHandle) {
    remove_discovery_file();
    if let Some(state) = app.try_state::<McpServerState>() {
        if let Ok(mut guard) = state.server_control.try_lock() {
            if let Some(ctrl) = guard.take() {
                let _ = ctrl.shutdown_tx.send(true);
                ctrl.join_handle.abort();
            }
        }
    }
}

#[tauri::command]
pub async fn mcp_server_start(
    app: tauri::AppHandle,
    state: State<'_, McpServerState>,
    port: Option<u16>,
    allow_write: Option<bool>,
    require_auth: Option<bool>,
    token: Option<String>,
) -> Result<McpServerStatus, String> {
    let target_port = port.unwrap_or(DEFAULT_MCP_SERVER_PORT);
    if target_port < 1024 {
        return Err("Port must be between 1024 and 65535.".to_string());
    }

    stop_server_internal(&state).await;

    let listener = TcpListener::bind(("127.0.0.1", target_port))
        .await
        .map_err(|e| format!("Failed to bind Onigiri MCP server on 127.0.0.1:{}: {}", target_port, e))?;

    let actual_port = listener
        .local_addr()
        .map(|a| a.port())
        .unwrap_or(target_port);

    {
        let mut cfg = state.config.write().await;
        cfg.running = true;
        cfg.port = actual_port;
        if let Some(aw) = allow_write {
            cfg.allow_write = aw;
        }
        if let Some(ra) = require_auth {
            cfg.require_auth = ra;
        }
        if let Some(tok) = token.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            cfg.token = tok;
        } else if cfg.token.trim().is_empty() {
            cfg.token = generate_auth_token();
        }
        write_discovery_file(&cfg);
    }

    let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
    let cfg_arc = Arc::clone(&state.config);
    let pending_arc = Arc::clone(&state.pending_requests);
    let req_counter = Arc::clone(&state.request_counter);
    let logs_arc = Arc::clone(&state.recent_logs);
    let log_counter = Arc::clone(&state.log_counter);
    let app_handle = app.clone();

    let join_handle = tokio::spawn(async move {
        loop {
            tokio::select! {
                changed = shutdown_rx.changed() => {
                    if changed.is_err() || *shutdown_rx.borrow() {
                        break;
                    }
                }
                accept_res = listener.accept() => {
                    match accept_res {
                        Ok((stream, _addr)) => {
                            let app_c = app_handle.clone();
                            let cfg_c = Arc::clone(&cfg_arc);
                            let pend_c = Arc::clone(&pending_arc);
                            let cnt_c = Arc::clone(&req_counter);
                            let logs_c = Arc::clone(&logs_arc);
                            let lcnt_c = Arc::clone(&log_counter);
                            tokio::spawn(async move {
                                handle_http_connection(
                                    stream,
                                    app_c,
                                    cfg_c,
                                    pend_c,
                                    cnt_c,
                                    logs_c,
                                    lcnt_c,
                                ).await;
                            });
                        }
                        Err(_) => {
                            tokio::time::sleep(Duration::from_millis(50)).await;
                        }
                    }
                }
            }
        }
    });

    {
        let mut ctrl = state.server_control.lock().await;
        *ctrl = Some(ServerControl {
            shutdown_tx,
            join_handle,
        });
    }

    Ok(build_status_from_state(&state).await)
}

#[tauri::command]
pub async fn mcp_server_stop(state: State<'_, McpServerState>) -> Result<McpServerStatus, String> {
    stop_server_internal(&state).await;
    Ok(build_status_from_state(&state).await)
}

#[tauri::command]
pub async fn mcp_server_get_status(state: State<'_, McpServerState>) -> Result<McpServerStatus, String> {
    Ok(build_status_from_state(&state).await)
}

#[tauri::command]
pub async fn mcp_server_update_options(
    state: State<'_, McpServerState>,
    allow_write: Option<bool>,
    require_auth: Option<bool>,
) -> Result<McpServerStatus, String> {
    {
        let mut cfg = state.config.write().await;
        if let Some(aw) = allow_write {
            cfg.allow_write = aw;
        }
        if let Some(ra) = require_auth {
            cfg.require_auth = ra;
        }
        if cfg.running {
            write_discovery_file(&cfg);
        }
    }
    Ok(build_status_from_state(&state).await)
}

#[tauri::command]
pub async fn mcp_server_regenerate_token(
    state: State<'_, McpServerState>,
) -> Result<McpServerStatus, String> {
    {
        let mut cfg = state.config.write().await;
        cfg.token = generate_auth_token();
        if cfg.running {
            write_discovery_file(&cfg);
        }
    }
    Ok(build_status_from_state(&state).await)
}

#[tauri::command]
pub fn mcp_server_respond(
    state: State<'_, McpServerState>,
    request_id: String,
    ok: bool,
    result: Option<Value>,
    error: Option<String>,
) -> Result<(), String> {
    let tx = state
        .pending_requests
        .lock()
        .map_err(|_| "Pending requests lock poisoned.".to_string())?
        .remove(&request_id);
    if let Some(sender) = tx {
        let payload = if ok {
            Ok(result.unwrap_or(Value::Null))
        } else {
            Err(error.unwrap_or_else(|| "MCP request failed in editor window.".to_string()))
        };
        let _ = sender.send(payload);
    }
    Ok(())
}

/// Checks if the process was launched with `--mcp-server`.
/// If so, runs a headless stdio-to-HTTP MCP bridge to the running Onigiri Editor
/// and returns `true` (caller should exit immediately without opening GUI).
pub fn run_stdio_bridge_if_requested() -> bool {
    let args: Vec<String> = std::env::args().collect();
    if !args.iter().skip(1).any(|a| a == "--mcp-server") {
        return false;
    }

    let mut explicit_url: Option<String> = None;
    let mut explicit_token: Option<String> = None;
    let mut i = 1;
    while i < args.len() {
        if args[i] == "--url" && i + 1 < args.len() {
            explicit_url = Some(args[i + 1].clone());
            i += 2;
            continue;
        }
        if args[i] == "--token" && i + 1 < args.len() {
            explicit_token = Some(args[i + 1].clone());
            i += 2;
            continue;
        }
        i += 1;
    }

    let rt = match tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    {
        Ok(r) => r,
        Err(e) => {
            eprintln!("Failed to initialize MCP stdio bridge runtime: {}", e);
            return true;
        }
    };

    rt.block_on(async move {
        run_stdio_bridge_loop(explicit_url, explicit_token).await;
    });
    true
}

fn resolve_bridge_target(
    explicit_url: &Option<String>,
    explicit_token: &Option<String>,
) -> Result<(String, Option<String>), String> {
    if let Some(url) = explicit_url.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        return Ok((url.to_string(), explicit_token.clone()));
    }
    let path = discovery_file_path();
    let raw = fs::read_to_string(&path).map_err(|_| {
        "Onigiri Editor MCP server is not running. Launch Onigiri Editor and enable 'Onigiri MCP Server' in Settings → Integrations."
            .to_string()
    })?;
    let rec: DiscoveryRecord = serde_json::from_str(&raw)
        .map_err(|e| format!("Invalid Onigiri MCP discovery file: {}", e))?;
    let tok = explicit_token
        .clone()
        .or_else(|| if rec.token.trim().is_empty() { None } else { Some(rec.token) });
    Ok((rec.url, tok))
}

async fn run_stdio_bridge_loop(explicit_url: Option<String>, explicit_token: Option<String>) {
    use std::io::{BufRead, Write};

    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            eprintln!("Failed to build HTTP client for MCP bridge: {}", e);
            return;
        }
    };

    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    let mut reader = std::io::BufReader::new(stdin.lock());
    let mut line = String::new();

    loop {
        line.clear();
        let n = match reader.read_line(&mut line) {
            Ok(n) => n,
            Err(_) => break,
        };
        if n == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        let parsed: Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(err) => {
                let err_resp = jsonrpc_err(Value::Null, -32700, format!("Invalid JSON: {}", err));
                let _ = write_stdout_json(&mut stdout, &err_resp);
                continue;
            }
        };

        let req_id = parsed.get("id").cloned();

        let (target_url, token) = match resolve_bridge_target(&explicit_url, &explicit_token) {
            Ok(t) => t,
            Err(msg) => {
                if let Some(id) = req_id {
                    let err_resp = jsonrpc_err(id, -32000, msg);
                    let _ = write_stdout_json(&mut stdout, &err_resp);
                }
                continue;
            }
        };

        let mut req_builder = client
            .post(&target_url)
            .header("Content-Type", "application/json")
            .header("Accept", "application/json")
            .body(trimmed.to_string());
        if let Some(tok) = token.as_deref().filter(|s| !s.is_empty()) {
            req_builder = req_builder.header("Authorization", format!("Bearer {}", tok));
        }

        match req_builder.send().await {
            Ok(resp) => {
                let status = resp.status();
                if status.as_u16() == 202 {
                    continue;
                }
                match resp.text().await {
                    Ok(body_text) => {
                        let body_trimmed = body_text.trim();
                        if !body_trimmed.is_empty() {
                            let _ = stdout.write_all(format!("{}\n", body_trimmed).as_bytes());
                            let _ = stdout.flush();
                        } else if let Some(id) = req_id {
                            let err_resp = jsonrpc_err(
                                id,
                                -32000,
                                format!("Empty response from Onigiri MCP server (HTTP {})", status),
                            );
                            let _ = write_stdout_json(&mut stdout, &err_resp);
                        }
                    }
                    Err(e) => {
                        if let Some(id) = req_id {
                            let err_resp = jsonrpc_err(
                                id,
                                -32000,
                                format!("Failed to read Onigiri MCP response: {}", e),
                            );
                            let _ = write_stdout_json(&mut stdout, &err_resp);
                        }
                    }
                }
            }
            Err(e) => {
                if let Some(id) = req_id {
                    let err_resp = jsonrpc_err(
                        id,
                        -32000,
                        format!(
                            "Could not connect to Onigiri Editor MCP server at {}: {}",
                            target_url, e
                        ),
                    );
                    let _ = write_stdout_json(&mut stdout, &err_resp);
                }
            }
        }
    }
}

fn write_stdout_json(stdout: &mut std::io::Stdout, val: &Value) -> Result<(), std::io::Error> {
    use std::io::Write;
    let s = serde_json::to_string(val).unwrap_or_else(|_| "{}".to_string());
    stdout.write_all(format!("{}\n", s).as_bytes())?;
    stdout.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origin_validation_allows_localhost_and_blocks_external() {
        assert!(is_allowed_origin("http://127.0.0.1:49131"));
        assert!(is_allowed_origin("http://localhost:5173"));
        assert!(is_allowed_origin("https://localhost"));
        assert!(is_allowed_origin("tauri://localhost"));
        assert!(is_allowed_origin(""));
        assert!(!is_allowed_origin("https://evil.example.com"));
        assert!(!is_allowed_origin("http://localhost.evil.com"));
        assert!(!is_allowed_origin("http://127.0.0.1.evil.com"));
    }

    #[test]
    fn auth_token_generation_and_constant_time_compare() {
        let t1 = generate_auth_token();
        let t2 = generate_auth_token();
        assert!(t1.starts_with("onigiri_"));
        assert!(t1.len() >= 40);
        assert!(constant_time_eq(&t1, &t1));
        assert!(!constant_time_eq(&t1, "onigiri_wrong"));
        // Two tokens generated sequentially should differ
        assert_ne!(t1, t2);
    }

    #[test]
    fn mcp_tools_and_resources_schema_are_valid() {
        let tools = build_mcp_tools_list();
        let arr = tools.as_array().unwrap();
        assert_eq!(arr.len(), 12);
        let names: Vec<&str> = arr
            .iter()
            .filter_map(|t| t.get("name").and_then(|v| v.as_str()))
            .collect();
        assert!(names.contains(&"get_editor_status"));
        assert!(names.contains(&"list_open_tabs"));
        assert!(names.contains(&"get_active_document"));
        assert!(names.contains(&"update_document"));
        assert!(names.contains(&"get_workspace_notes"));

        assert!(is_write_tool("update_document"));
        assert!(is_write_tool("create_document"));
        assert!(is_write_tool("save_document"));
        assert!(!is_write_tool("get_active_document"));

        let resources = build_mcp_resources_list();
        assert_eq!(resources.as_array().unwrap().len(), 3);
    }
}
