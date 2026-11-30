use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

pub struct PtySessionHandle {
    generation: u64,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
}

pub struct TerminalState {
    next_generation: AtomicU64,
    pty_sessions: Arc<Mutex<HashMap<String, PtySessionHandle>>>,
}

impl TerminalState {
    pub fn new() -> Self {
        Self {
            next_generation: AtomicU64::new(1),
            pty_sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn close_all_pty_sessions(&self) {
        let handles: Vec<PtySessionHandle> = {
            if let Ok(mut map) = self.pty_sessions.lock() {
                map.drain().map(|(_, h)| h).collect()
            } else {
                Vec::new()
            }
        };
        for mut handle in handles {
            let _ = handle.child.kill();
            let _ = handle.child.wait();
        }
    }
}

pub fn close_all_pty_sessions_sync(app: &AppHandle) {
    if let Some(state) = app.try_state::<TerminalState>() {
        state.close_all_pty_sessions();
    }
}

fn reap_child_async(mut child: Box<dyn Child + Send + Sync>) {
    let _ = child.kill();
    std::thread::spawn(move || {
        let _ = child.wait();
    });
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
            push_unique_profile(
                &mut profiles,
                "pwsh",
                "PowerShell 7",
                "pwsh.exe".to_string(),
                vec![],
            );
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
        .or_else(|| {
            std::env::var_os("HOME")
                .or_else(|| std::env::var_os("USERPROFILE"))
                .map(PathBuf::from)
        })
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

    let generation = state.next_generation.fetch_add(1, Ordering::SeqCst);
    {
        let mut map = state
            .pty_sessions
            .lock()
            .map_err(|_| "PTY session lock poisoned".to_string())?;
        if let Some(old) = map.remove(&session_id) {
            reap_child_async(old.child);
        }
        map.insert(
            session_id.clone(),
            PtySessionHandle {
                generation,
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

        // Remove only if this reader's generation is still the active session for `sid_read`
        let owned_handle = {
            if let Ok(mut map) = pty_map.lock() {
                if map.get(&sid_read).map(|h| h.generation) == Some(generation) {
                    map.remove(&sid_read)
                } else {
                    None
                }
            } else {
                None
            }
        };

        if let Some(mut handle) = owned_handle {
            let exit_code = handle
                .child
                .wait()
                .map(|s| s.exit_code() as i32)
                .unwrap_or(0);
            let _ = app_read.emit(
                "terminal-pty-exit",
                PtyExitEvent {
                    session_id: sid_read,
                    exit_code,
                },
            );
        }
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
    let mut map = state
        .pty_sessions
        .lock()
        .map_err(|_| "PTY session lock poisoned".to_string())?;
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
    let map = state
        .pty_sessions
        .lock()
        .map_err(|_| "PTY session lock poisoned".to_string())?;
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
    let removed = {
        let mut map = state
            .pty_sessions
            .lock()
            .map_err(|_| "PTY session lock poisoned".to_string())?;
        map.remove(&session_id)
    };
    if let Some(handle) = removed {
        reap_child_async(handle.child);
        Ok(true)
    } else {
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_split_utf8_pty_stream_chunks() {
        let s = "おにぎり🍙";
        let bytes = s.as_bytes();
        let mut pending = Vec::new();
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
