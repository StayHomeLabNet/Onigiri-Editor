use super::types::{HarnessMcpServerConfig, HarnessMcpToolInfo};
use serde_json::{json, Value};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;

const MCP_REQUEST_TIMEOUT_SECS: u64 = 20;

async fn read_jsonrpc_response<R: tokio::io::AsyncBufRead + Unpin>(
    reader: &mut R,
    expected_id: u64,
) -> Result<Value, String> {
    let mut line = String::new();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(MCP_REQUEST_TIMEOUT_SECS);
    loop {
        line.clear();
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return Err("MCP server timed out waiting for JSON-RPC response.".to_string());
        }
        let n = tokio::time::timeout(remaining, reader.read_line(&mut line))
            .await
            .map_err(|_| "MCP server timed out waiting for JSON-RPC response.".to_string())?
            .map_err(|e| format!("Failed to read from MCP server: {}", e))?;
        if n == 0 {
            return Err("MCP server closed stdout unexpectedly.".to_string());
        }
        let trimmed = line.trim();
        if trimmed.is_empty() || !trimmed.starts_with('{') {
            continue;
        }
        let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        if val.get("id").and_then(|v| v.as_u64()) == Some(expected_id) {
            if let Some(err) = val.get("error") {
                return Err(format!("MCP error: {}", err));
            }
            return Ok(val.get("result").cloned().unwrap_or(Value::Null));
        }
    }
}

async fn send_jsonrpc<W: tokio::io::AsyncWrite + Unpin>(
    writer: &mut W,
    msg: &Value,
) -> Result<(), String> {
    let encoded = serde_json::to_string(msg).map_err(|e| e.to_string())?;
    writer
        .write_all(format!("{}\n", encoded).as_bytes())
        .await
        .map_err(|e| format!("Failed to write to MCP server: {}", e))?;
    writer
        .flush()
        .await
        .map_err(|e| format!("Failed to flush MCP server stdin: {}", e))?;
    Ok(())
}

fn spawn_mcp_process(server: &HarnessMcpServerConfig) -> Result<tokio::process::Child, String> {
    let cmd_trimmed = server.command.trim();
    if cmd_trimmed.is_empty() {
        return Err("MCP server command is empty.".to_string());
    }
    let mut cmd = Command::new(cmd_trimmed);
    cmd.args(&server.args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    for (k, v) in &server.env {
        cmd.env(k, v);
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn()
        .map_err(|e| format!("Failed to spawn MCP server '{}': {}", server.name, e))
}

async fn handshake<W: tokio::io::AsyncWrite + Unpin, R: tokio::io::AsyncBufRead + Unpin>(
    writer: &mut W,
    reader: &mut R,
) -> Result<(), String> {
    let init_req = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": {
                "name": "onigiri-editor",
                "version": env!("CARGO_PKG_VERSION")
            }
        }
    });
    send_jsonrpc(writer, &init_req).await?;
    let _ = read_jsonrpc_response(reader, 1).await?;

    let initialized_notif = json!({
        "jsonrpc": "2.0",
        "method": "notifications/initialized"
    });
    send_jsonrpc(writer, &initialized_notif).await?;
    Ok(())
}

pub async fn list_mcp_tools(server: &HarnessMcpServerConfig) -> Result<Vec<HarnessMcpToolInfo>, String> {
    let mut child = spawn_mcp_process(server)?;
    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| "MCP stdin unavailable".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "MCP stdout unavailable".to_string())?;
    let mut reader = BufReader::new(stdout);

    handshake(&mut stdin, &mut reader).await?;

    let list_req = json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/list",
        "params": {}
    });
    send_jsonrpc(&mut stdin, &list_req).await?;
    let res = read_jsonrpc_response(&mut reader, 2).await?;
    let _ = child.kill().await;

    let mut out = Vec::new();
    if let Some(arr) = res.get("tools").and_then(|v| v.as_array()) {
        for item in arr {
            let name = item["name"].as_str().unwrap_or("").trim().to_string();
            if name.is_empty() {
                continue;
            }
            let description = item["description"].as_str().unwrap_or("").to_string();
            let input_schema = item
                .get("inputSchema")
                .cloned()
                .unwrap_or_else(|| json!({ "type": "object", "properties": {} }));
            out.push(HarnessMcpToolInfo {
                server_id: server.id.clone(),
                server_name: server.name.clone(),
                name,
                description,
                input_schema,
            });
        }
    }
    Ok(out)
}

pub async fn call_mcp_tool(
    server: &HarnessMcpServerConfig,
    tool_name: &str,
    arguments: Value,
) -> Result<String, String> {
    let mut child = spawn_mcp_process(server)?;
    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| "MCP stdin unavailable".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "MCP stdout unavailable".to_string())?;
    let mut reader = BufReader::new(stdout);

    handshake(&mut stdin, &mut reader).await?;

    let call_req = json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/call",
        "params": {
            "name": tool_name,
            "arguments": arguments
        }
    });
    send_jsonrpc(&mut stdin, &call_req).await?;
    let res = read_jsonrpc_response(&mut reader, 2).await?;
    let _ = child.kill().await;

    if let Some(content_arr) = res.get("content").and_then(|v| v.as_array()) {
        let mut texts = Vec::new();
        for c in content_arr {
            if let Some(t) = c.get("text").and_then(|v| v.as_str()) {
                texts.push(t.to_string());
            } else {
                texts.push(c.to_string());
            }
        }
        return Ok(texts.join("\n"));
    }
    Ok(res.to_string())
}

pub fn make_mcp_qualified_name(server_id: &str, tool_name: &str) -> String {
    let safe_srv: String = server_id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' { c } else { '_' })
        .collect();
    let safe_tool: String = tool_name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' { c } else { '_' })
        .collect();
    format!("mcp__{}__{}", safe_srv, safe_tool)
}
