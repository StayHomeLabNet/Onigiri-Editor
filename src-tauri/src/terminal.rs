use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::Mutex;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub struct PtySessionHandle {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
}

pub struct TerminalState {
    running: Arc<Mutex<HashMap<String, tokio::sync::oneshot::Sender<()>>>>,
    pty_sessions: Arc<Mutex<HashMap<String, PtySessionHandle>>>,
}

impl TerminalState {
    pub fn new() -> Self {
        Self {
            running: Arc::new(Mutex::new(HashMap::new())),
            pty_sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyDataEvent {
    pub session_id: String,
    pub data: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyExitEvent {
    pub session_id: String,
    pub exit_code: i32,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellProfile {
    pub id: String,
    pub label: String,
    pub program: String,
    pub args: Vec<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalOutputEvent {
    pub run_id: String,
    pub stream: String,
    pub chunk: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalExitEvent {
    pub run_id: String,
    pub exit_code: i32,
    pub cwd: String,
    pub cancelled: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalRunResult {
    pub cwd: String,
    pub immediate_output: Option<String>,
    pub immediate_exit_code: Option<i32>,
}

fn decode_terminal_output_bytes_with_fallback(bytes: &[u8], shift_jis_fallback: bool) -> String {
    let trimmed = bytes.strip_suffix(b"\n").unwrap_or(bytes);
    let trimmed = trimmed.strip_suffix(b"\r").unwrap_or(trimmed);
    if let Ok(utf8) = std::str::from_utf8(trimmed) {
        return utf8.to_string();
    }
    if shift_jis_fallback {
        let (cow, _, _) = encoding_rs::SHIFT_JIS.decode(trimmed);
        return cow.into_owned();
    }
    String::from_utf8_lossy(trimmed).into_owned()
}

fn decode_terminal_output_bytes(bytes: &[u8]) -> String {
    decode_terminal_output_bytes_with_fallback(bytes, cfg!(target_os = "windows"))
}

async fn read_next_line_lossy<R: AsyncBufReadExt + Unpin>(reader: &mut R) -> Option<String> {
    let mut buf = Vec::new();
    match reader.read_until(b'\n', &mut buf).await {
        Ok(0) => None,
        Ok(_) => Some(decode_terminal_output_bytes(&buf)),
        Err(_) => None,
    }
}

fn resolve_cd_target(raw_target: &str, base_cwd: &Path) -> Result<PathBuf, String> {
    let trimmed = raw_target.trim().trim_matches('"').trim_matches('\'');
    let candidate = if trimmed.is_empty() || trimmed == "~" {
        std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(PathBuf::from)
            .ok_or_else(|| "Home directory not found".to_string())?
    } else if let Some(rest) = trimmed
        .strip_prefix("~/")
        .or_else(|| trimmed.strip_prefix(r"~\"))
    {
        let home = std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(PathBuf::from)
            .ok_or_else(|| "Home directory not found".to_string())?;
        home.join(rest)
    } else {
        let p = PathBuf::from(trimmed);
        if p.is_absolute() {
            p
        } else {
            base_cwd.join(p)
        }
    };

    let canonical = candidate
        .canonicalize()
        .map_err(|e| format!("cd: {}: {}", trimmed, e))?;
    if !canonical.is_dir() {
        return Err(format!("cd: not a directory: {}", trimmed));
    }
    Ok(canonical)
}

#[tauri::command]
pub async fn terminal_run_command(
    app: AppHandle,
    state: State<'_, TerminalState>,
    run_id: String,
    command: String,
    cwd: Option<String>,
) -> Result<TerminalRunResult, String> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err("Empty command".to_string());
    }

    let working_dir = cwd
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."));

    // Handle standalone `cd <dir>` directly so cwd persists across commands
    if trimmed == "cd" || trimmed.starts_with("cd ") {
        let target = trimmed.strip_prefix("cd").unwrap_or("").trim();
        let next_dir = resolve_cd_target(target, &working_dir)?;
        let next_str = next_dir.to_string_lossy().to_string();
        let next_clean = next_str.strip_prefix(r"\\?\").unwrap_or(&next_str).to_string();
        return Ok(TerminalRunResult {
            cwd: next_clean,
            immediate_output: None,
            immediate_exit_code: Some(0),
        });
    }

    let mut cmd = if cfg!(target_os = "windows") {
        let mut c = Command::new("cmd");
        c.args(["/C", trimmed]);
        #[cfg(target_os = "windows")]
        c.creation_flags(CREATE_NO_WINDOW);
        c
    } else {
        let shell = std::env::var("SHELL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "/bin/sh".to_string());
        let mut c = Command::new(shell);
        c.args(["-lc", trimmed]);
        c
    };

    cmd.current_dir(&working_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn command: {}", e))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let (cancel_tx, mut cancel_rx) = tokio::sync::oneshot::channel::<()>();
    {
        let mut map = state.running.lock().await;
        map.insert(run_id.clone(), cancel_tx);
    }

    let cwd_str = working_dir.to_string_lossy().to_string();
    let cwd_clean = cwd_str.strip_prefix(r"\\?\").unwrap_or(&cwd_str).to_string();
    let running_map = Arc::clone(&state.running);
    let run_id_task = run_id.clone();
    let cwd_task = cwd_clean.clone();

    tokio::spawn(async move {
        let app_out = app.clone();
        let run_out = run_id_task.clone();
        let stdout_handle = tokio::spawn(async move {
            if let Some(out) = stdout {
                let mut reader = BufReader::new(out);
                while let Some(line) = read_next_line_lossy(&mut reader).await {
                    let _ = app_out.emit(
                        "terminal-output",
                        TerminalOutputEvent {
                            run_id: run_out.clone(),
                            stream: "stdout".to_string(),
                            chunk: line,
                        },
                    );
                }
            }
        });

        let app_err = app.clone();
        let run_err = run_id_task.clone();
        let stderr_handle = tokio::spawn(async move {
            if let Some(err) = stderr {
                let mut reader = BufReader::new(err);
                while let Some(line) = read_next_line_lossy(&mut reader).await {
                    let _ = app_err.emit(
                        "terminal-output",
                        TerminalOutputEvent {
                            run_id: run_err.clone(),
                            stream: "stderr".to_string(),
                            chunk: line,
                        },
                    );
                }
            }
        });

        let (exit_code, cancelled) = tokio::select! {
            status_res = child.wait() => {
                let code = status_res.ok().and_then(|s| s.code()).unwrap_or(-1);
                (code, false)
            }
            _ = &mut cancel_rx => {
                #[cfg(target_os = "windows")]
                if let Some(pid) = child.id() {
                    let mut tk = Command::new("taskkill");
                    tk.args(["/PID", &pid.to_string(), "/T", "/F"])
                        .creation_flags(CREATE_NO_WINDOW)
                        .stdout(Stdio::null())
                        .stderr(Stdio::null());
                    let _ = tk.status().await;
                }
                let _ = child.kill().await;
                let _ = child.wait().await;
                (130, true)
            }
        };

        let _ = stdout_handle.await;
        let _ = stderr_handle.await;

        {
            let mut map = running_map.lock().await;
            map.remove(&run_id_task);
        }

        let _ = app.emit(
            "terminal-exit",
            TerminalExitEvent {
                run_id: run_id_task,
                exit_code,
                cwd: cwd_task,
                cancelled,
            },
        );
    });

    Ok(TerminalRunResult {
        cwd: cwd_clean,
        immediate_output: None,
        immediate_exit_code: None,
    })
}

#[tauri::command]
pub async fn terminal_kill_command(
    state: State<'_, TerminalState>,
    run_id: String,
) -> Result<bool, String> {
    let mut map = state.running.lock().await;
    if let Some(tx) = map.remove(&run_id) {
        let _ = tx.send(());
        Ok(true)
    } else {
        Ok(false)
    }
}

fn decode_pty_stream_chunk_with_fallback(
    pending: &mut Vec<u8>,
    chunk: &[u8],
    shift_jis_fallback: bool,
) -> String {
    pending.extend_from_slice(chunk);
    match std::str::from_utf8(pending) {
        Ok(valid) => {
            let out = valid.to_string();
            pending.clear();
            out
        }
        Err(err) => {
            let valid_up_to = err.valid_up_to();
            let mut out = String::from_utf8_lossy(&pending[..valid_up_to]).into_owned();
            if let Some(err_len) = err.error_len() {
                if shift_jis_fallback {
                    // On Windows (CP932), decode the remaining invalid UTF-8 bytes as Shift-JIS
                    let rest_bytes = pending[valid_up_to..].to_vec();
                    pending.clear();
                    let (cow, _, _) = encoding_rs::SHIFT_JIS.decode(&rest_bytes);
                    out.push_str(&cow);
                    return out;
                }
                // Invalid byte sequence (not an incomplete trailing multi-byte sequence)
                out.push('\u{FFFD}');
                pending.drain(..valid_up_to + err_len);
                if !pending.is_empty() {
                    let rest = std::mem::take(pending);
                    out.push_str(&decode_pty_stream_chunk_with_fallback(
                        pending,
                        &rest,
                        shift_jis_fallback,
                    ));
                }
            } else {
                // Incomplete multi-byte sequence at the end; keep remainder in `pending`
                pending.drain(..valid_up_to);
            }
            out
        }
    }
}

fn decode_pty_stream_chunk(pending: &mut Vec<u8>, chunk: &[u8]) -> String {
    decode_pty_stream_chunk_with_fallback(pending, chunk, cfg!(target_os = "windows"))
}

fn command_exists_in_path(bin: &str) -> bool {
    if Path::new(bin).is_file() {
        return true;
    }
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(bin);
            if candidate.is_file() {
                return true;
            }
        }
    }
    false
}

fn push_unique_profile(
    profiles: &mut Vec<ShellProfile>,
    id: &str,
    label: &str,
    program: String,
    args: Vec<String>,
) {
    if !profiles.iter().any(|p| p.program == program || p.id == id) {
        profiles.push(ShellProfile {
            id: id.to_string(),
            label: label.to_string(),
            program,
            args,
        });
    }
}

fn detect_shell_profiles() -> Vec<ShellProfile> {
    let mut profiles: Vec<ShellProfile> = Vec::new();

    if cfg!(target_os = "windows") {
        if command_exists_in_path("pwsh.exe") {
            push_unique_profile(&mut profiles, "pwsh", "PowerShell 7", "pwsh.exe".to_string(), vec![]);
        }
        if command_exists_in_path("powershell.exe") {
            push_unique_profile(
                &mut profiles,
                "powershell",
                "Windows PowerShell",
                "powershell.exe".to_string(),
                vec![],
            );
        }
        let comspec = std::env::var("COMSPEC")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "cmd.exe".to_string());
        push_unique_profile(&mut profiles, "cmd", "Command Prompt (cmd)", comspec, vec![]);
        for git_bash in [
            r"C:\Program Files\Git\bin\bash.exe",
            r"C:\Program Files (x86)\Git\bin\bash.exe",
        ] {
            if Path::new(git_bash).is_file() {
                push_unique_profile(
                    &mut profiles,
                    "git-bash",
                    "Git Bash",
                    git_bash.to_string(),
                    vec!["--login".to_string(), "-i".to_string()],
                );
                break;
            }
        }
        if command_exists_in_path("wsl.exe") {
            push_unique_profile(&mut profiles, "wsl", "WSL", "wsl.exe".to_string(), vec![]);
        }
    } else {
        if let Ok(env_shell) = std::env::var("SHELL") {
            let trimmed = env_shell.trim().to_string();
            if !trimmed.is_empty() {
                let name = Path::new(&trimmed)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("shell");
                push_unique_profile(
                    &mut profiles,
                    "default",
                    &format!("Default ({})", name),
                    trimmed,
                    vec!["-l".to_string(), "-i".to_string()],
                );
            }
        }
        for (id, label, path) in [
            ("zsh", "zsh", "/bin/zsh"),
            ("bash", "bash", "/bin/bash"),
            ("sh", "sh", "/bin/sh"),
        ] {
            if Path::new(path).is_file() {
                push_unique_profile(
                    &mut profiles,
                    id,
                    label,
                    path.to_string(),
                    vec!["-l".to_string(), "-i".to_string()],
                );
            }
        }
    }

    if profiles.is_empty() {
        push_unique_profile(
            &mut profiles,
            "sh",
            "sh",
            "/bin/sh".to_string(),
            vec!["-l".to_string(), "-i".to_string()],
        );
    }
    profiles
}

#[tauri::command]
pub fn terminal_list_profiles() -> Vec<ShellProfile> {
    detect_shell_profiles()
}

#[tauri::command]
pub async fn terminal_pty_spawn(
    app: AppHandle,
    state: State<'_, TerminalState>,
    session_id: String,
    cwd: Option<String>,
    cols: Option<u16>,
    rows: Option<u16>,
    profile_id: Option<String>,
) -> Result<String, String> {
    let working_dir = cwd
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
        .or_else(|| std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from))
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."));

    let pty_system = native_pty_system();
    let size = PtySize {
        rows: rows.unwrap_or(24).max(4),
        cols: cols.unwrap_or(80).max(10),
        pixel_width: 0,
        pixel_height: 0,
    };
    let pair = pty_system
        .openpty(size)
        .map_err(|e| format!("Failed to open PTY: {}", e))?;

    let profiles = detect_shell_profiles();
    let selected = profile_id
        .as_deref()
        .and_then(|pid| profiles.iter().find(|p| p.id == pid))
        .unwrap_or(&profiles[0]);
    let mut cmd = CommandBuilder::new(&selected.program);
    for arg in &selected.args {
        cmd.arg(arg);
    }

    cmd.cwd(&working_dir);
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    cmd.env("TERM_PROGRAM", "OnigiriEditor");

    let child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("Failed to spawn PTY shell: {}", e))?;
    drop(pair.slave);

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("Failed to clone PTY reader: {}", e))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("Failed to open PTY writer: {}", e))?;

    {
        let mut map = state.pty_sessions.lock().await;
        if let Some(mut old) = map.remove(&session_id) {
            let _ = old.child.kill();
        }
        map.insert(
            session_id.clone(),
            PtySessionHandle {
                master: pair.master,
                writer,
                child,
            },
        );
    }

    let app_read = app.clone();
    let sid_read = session_id.clone();
    let pty_map = Arc::clone(&state.pty_sessions);

    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        let mut pending_utf8 = Vec::new();
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    let text = decode_pty_stream_chunk(&mut pending_utf8, &buf[..n]);
                    if !text.is_empty() {
                        let _ = app_read.emit(
                            "terminal-pty-data",
                            PtyDataEvent {
                                session_id: sid_read.clone(),
                                data: text,
                            },
                        );
                    }
                }
                Err(_) => break,
            }
        }
        if !pending_utf8.is_empty() {
            let tail = String::from_utf8_lossy(&pending_utf8).into_owned();
            let _ = app_read.emit(
                "terminal-pty-data",
                PtyDataEvent {
                    session_id: sid_read.clone(),
                    data: tail,
                },
            );
        }

        // Clean up handle & retrieve exit code
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build();
        let exit_code = if let Ok(rt) = rt {
            rt.block_on(async {
                let mut map = pty_map.lock().await;
                if let Some(mut handle) = map.remove(&sid_read) {
                    handle
                        .child
                        .wait()
                        .map(|s| s.exit_code() as i32)
                        .unwrap_or(0)
                } else {
                    0
                }
            })
        } else {
            0
        };

        let _ = app_read.emit(
            "terminal-pty-exit",
            PtyExitEvent {
                session_id: sid_read,
                exit_code,
            },
        );
    });

    let cwd_str = working_dir.to_string_lossy().to_string();
    Ok(cwd_str.strip_prefix(r"\\?\").unwrap_or(&cwd_str).to_string())
}

#[tauri::command]
pub async fn terminal_pty_write(
    state: State<'_, TerminalState>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    let mut map = state.pty_sessions.lock().await;
    if let Some(handle) = map.get_mut(&session_id) {
        handle
            .writer
            .write_all(data.as_bytes())
            .map_err(|e| format!("Failed to write to PTY: {}", e))?;
        handle
            .writer
            .flush()
            .map_err(|e| format!("Failed to flush PTY: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub async fn terminal_pty_resize(
    state: State<'_, TerminalState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let map = state.pty_sessions.lock().await;
    if let Some(handle) = map.get(&session_id) {
        handle
            .master
            .resize(PtySize {
                rows: rows.max(2),
                cols: cols.max(2),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("Failed to resize PTY: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub async fn terminal_pty_close(
    state: State<'_, TerminalState>,
    session_id: String,
) -> Result<bool, String> {
    let mut map = state.pty_sessions.lock().await;
    if let Some(mut handle) = map.remove(&session_id) {
        let _ = handle.child.kill();
        Ok(true)
    } else {
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_relative_cd_target() {
        let tmp = std::env::temp_dir();
        let resolved = resolve_cd_target(".", &tmp).unwrap();
        assert!(resolved.is_dir());
    }

    #[test]
    fn decodes_utf8_and_shift_jis_terminal_output() {
        assert_eq!(
            decode_terminal_output_bytes_with_fallback(b"hello world\r\n", true),
            "hello world"
        );
        let (encoded, _, _) = encoding_rs::SHIFT_JIS.encode("ファイルが見つかりません\r\n");
        assert_eq!(
            decode_terminal_output_bytes_with_fallback(encoded.as_ref(), true),
            "ファイルが見つかりません"
        );
    }

    #[test]
    fn decodes_split_utf8_pty_stream_chunks() {
        let s = "おにぎり🍙";
        let bytes = s.as_bytes();
        let mut pending = Vec::new();
        // Split in the middle of multi-byte UTF-8 characters
        let part1 = decode_pty_stream_chunk(&mut pending, &bytes[..4]);
        let part2 = decode_pty_stream_chunk(&mut pending, &bytes[4..]);
        assert_eq!(format!("{}{}", part1, part2), s);
        assert!(pending.is_empty());
    }

    #[test]
    fn decodes_shift_jis_pty_stream_on_windows_fallback() {
        let (encoded, _, _) = encoding_rs::SHIFT_JIS.encode("アクセスが拒否されました\r\n");
        let mut pending = Vec::new();
        let decoded = decode_pty_stream_chunk_with_fallback(&mut pending, encoded.as_ref(), true);
        assert_eq!(decoded, "アクセスが拒否されました\r\n");
        assert!(pending.is_empty());
    }
}
