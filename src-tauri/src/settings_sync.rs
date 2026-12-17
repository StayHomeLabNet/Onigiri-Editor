use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub const DEFAULT_SYNC_FILE_NAME: &str = "onigiri-settings-sync.json";
const MAX_SYNC_FILE_BYTES: usize = 10 * 1024 * 1024; // 10 MiB safety limit

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudFolderCandidate {
    pub label: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsSyncReadResult {
    pub exists: bool,
    pub file_path: String,
    pub modified_ms: u64,
    pub size: u64,
    pub content: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsSyncWriteResult {
    pub file_path: String,
    pub modified_ms: u64,
    pub size: u64,
}

fn sanitize_sync_file_name(file_name: Option<&str>) -> Result<String, String> {
    let raw = file_name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_SYNC_FILE_NAME);

    if raw.len() > 128 {
        return Err("Sync file name is too long.".to_string());
    }
    if raw.contains('/') || raw.contains('\\') || raw.contains("..") || raw.contains('\0') {
        return Err("Sync file name must not contain path separators or traversal.".to_string());
    }
    if raw.starts_with('.') {
        return Err("Sync file name must not start with a dot.".to_string());
    }
    if !raw.to_ascii_lowercase().ends_with(".json") {
        return Err("Sync file name must end with .json.".to_string());
    }
    Ok(raw.to_string())
}

fn resolve_sync_file_path(folder_path: &str, file_name: Option<&str>) -> Result<(PathBuf, PathBuf), String> {
    let trimmed_dir = folder_path.trim();
    if trimmed_dir.is_empty() {
        return Err("Sync folder path is empty.".to_string());
    }
    let dir = PathBuf::from(trimmed_dir);
    let safe_name = sanitize_sync_file_name(file_name)?;
    let target = dir.join(safe_name);
    Ok((dir, target))
}

fn metadata_modified_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn home_dir_path() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        std::env::var_os("USERPROFILE").map(PathBuf::from)
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var_os("HOME").map(PathBuf::from)
    }
}

fn push_candidate_if_dir(out: &mut Vec<CloudFolderCandidate>, label: &str, path: PathBuf) {
    if !path.is_dir() {
        return;
    }
    let path_str = path.to_string_lossy().to_string();
    if out.iter().any(|c| c.path == path_str) {
        return;
    }
    out.push(CloudFolderCandidate {
        label: label.to_string(),
        path: path_str,
    });
}

pub fn detect_cloud_folders_impl() -> Vec<CloudFolderCandidate> {
    let mut out = Vec::new();
    let Some(home) = home_dir_path() else {
        return out;
    };

    #[cfg(target_os = "macos")]
    {
        push_candidate_if_dir(
            &mut out,
            "iCloud Drive",
            home.join("Library/Mobile Documents/com~apple~CloudDocs"),
        );
        push_candidate_if_dir(&mut out, "Dropbox", home.join("Dropbox"));
        push_candidate_if_dir(
            &mut out,
            "Dropbox",
            home.join("Library/CloudStorage/Dropbox"),
        );
        let cloud_storage = home.join("Library/CloudStorage");
        if let Ok(entries) = fs::read_dir(&cloud_storage) {
            let mut dirs: Vec<PathBuf> = entries
                .filter_map(|e| e.ok().map(|entry| entry.path()))
                .filter(|p| p.is_dir())
                .collect();
            dirs.sort();
            for dir in dirs {
                let name = dir
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("")
                    .to_string();
                if name.starts_with("OneDrive") {
                    push_candidate_if_dir(&mut out, &name, dir);
                } else if name.starts_with("GoogleDrive") {
                    let my_drive = dir.join("My Drive");
                    if my_drive.is_dir() {
                        push_candidate_if_dir(&mut out, "Google Drive", my_drive);
                    } else {
                        push_candidate_if_dir(&mut out, &name, dir);
                    }
                } else if name.starts_with("Box") || name.starts_with("pCloud") {
                    push_candidate_if_dir(&mut out, &name, dir);
                }
            }
        }
        push_candidate_if_dir(&mut out, "OneDrive", home.join("OneDrive"));
        push_candidate_if_dir(&mut out, "Google Drive", home.join("Google Drive"));
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(od) = std::env::var_os("OneDrive") {
            push_candidate_if_dir(&mut out, "OneDrive", PathBuf::from(od));
        }
        if let Some(odc) = std::env::var_os("OneDriveConsumer") {
            push_candidate_if_dir(&mut out, "OneDrive", PathBuf::from(odc));
        }
        if let Some(odb) = std::env::var_os("OneDriveCommercial") {
            push_candidate_if_dir(&mut out, "OneDrive (Work)", PathBuf::from(odb));
        }
        push_candidate_if_dir(&mut out, "OneDrive", home.join("OneDrive"));
        push_candidate_if_dir(&mut out, "Dropbox", home.join("Dropbox"));
        push_candidate_if_dir(&mut out, "Google Drive", home.join("Google Drive"));
        push_candidate_if_dir(&mut out, "iCloud Drive", home.join("iCloudDrive"));
    }

    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        push_candidate_if_dir(&mut out, "Dropbox", home.join("Dropbox"));
        push_candidate_if_dir(&mut out, "Nextcloud", home.join("Nextcloud"));
        push_candidate_if_dir(&mut out, "ownCloud", home.join("ownCloud"));
        push_candidate_if_dir(&mut out, "OneDrive", home.join("OneDrive"));
        push_candidate_if_dir(&mut out, "Sync", home.join("Sync"));
        push_candidate_if_dir(&mut out, "Google Drive", home.join("Google Drive"));
    }

    out
}

pub fn settings_sync_read_impl(
    folder_path: &str,
    file_name: Option<&str>,
) -> Result<SettingsSyncReadResult, String> {
    let (dir, target) = resolve_sync_file_path(folder_path, file_name)?;
    if !dir.exists() {
        return Ok(SettingsSyncReadResult {
            exists: false,
            file_path: target.to_string_lossy().to_string(),
            modified_ms: 0,
            size: 0,
            content: None,
        });
    }
    if !dir.is_dir() {
        return Err("Sync folder path is not a directory.".to_string());
    }
    if !target.exists() {
        return Ok(SettingsSyncReadResult {
            exists: false,
            file_path: target.to_string_lossy().to_string(),
            modified_ms: 0,
            size: 0,
            content: None,
        });
    }

    let meta = fs::metadata(&target).map_err(|e| format!("Failed to stat sync file: {}", e))?;
    if !meta.is_file() {
        return Err("Sync target path is not a regular file.".to_string());
    }
    let size = meta.len();
    if size as usize > MAX_SYNC_FILE_BYTES {
        return Err("Sync file exceeds maximum allowed size (10 MB).".to_string());
    }
    let modified_ms = metadata_modified_ms(&meta);
    let content =
        fs::read_to_string(&target).map_err(|e| format!("Failed to read sync file: {}", e))?;

    Ok(SettingsSyncReadResult {
        exists: true,
        file_path: target.to_string_lossy().to_string(),
        modified_ms,
        size,
        content: Some(content),
    })
}

fn atomic_write_file(target: &Path, content: &str) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| "Invalid sync file parent directory.".to_string())?;
    let stamp = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_name = format!(
        ".onigiri-sync-{}-{}.tmp",
        std::process::id(),
        stamp
    );
    let tmp_path = parent.join(tmp_name);

    fs::write(&tmp_path, content.as_bytes())
        .map_err(|e| format!("Failed to write temporary sync file: {}", e))?;

    if let Err(rename_err) = fs::rename(&tmp_path, target) {
        // On Windows (or some cloud-mounted FUSE filesystems), rename over an existing file
        // can fail. Fall back to direct write and clean up the temporary file.
        if let Err(write_err) = fs::write(target, content.as_bytes()) {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!(
                "Failed to replace sync file ({}; fallback failed: {})",
                rename_err, write_err
            ));
        }
        let _ = fs::remove_file(&tmp_path);
    }
    Ok(())
}

pub fn settings_sync_write_impl(
    folder_path: &str,
    file_name: Option<&str>,
    content: &str,
) -> Result<SettingsSyncWriteResult, String> {
    if content.len() > MAX_SYNC_FILE_BYTES {
        return Err("Sync payload exceeds maximum allowed size (10 MB).".to_string());
    }
    let (dir, target) = resolve_sync_file_path(folder_path, file_name)?;
    if dir.exists() && !dir.is_dir() {
        return Err("Sync folder path is not a directory.".to_string());
    }
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create sync folder: {}", e))?;
    atomic_write_file(&target, content)?;

    let meta = fs::metadata(&target).map_err(|e| format!("Failed to stat written sync file: {}", e))?;
    Ok(SettingsSyncWriteResult {
        file_path: target.to_string_lossy().to_string(),
        modified_ms: metadata_modified_ms(&meta),
        size: meta.len(),
    })
}

#[tauri::command]
pub fn settings_sync_detect_cloud_folders() -> Vec<CloudFolderCandidate> {
    detect_cloud_folders_impl()
}

#[tauri::command]
pub fn settings_sync_read(
    folder_path: String,
    file_name: Option<String>,
) -> Result<SettingsSyncReadResult, String> {
    settings_sync_read_impl(&folder_path, file_name.as_deref())
}

#[tauri::command]
pub fn settings_sync_write(
    folder_path: String,
    file_name: Option<String>,
    content: String,
) -> Result<SettingsSyncWriteResult, String> {
    settings_sync_write_impl(&folder_path, file_name.as_deref(), &content)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_sync_write_and_read_round_trip() {
        let base = std::env::temp_dir().join(format!(
            "onigiri_settings_sync_test_{}",
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let folder = base.join("OnigiriSync");
        let folder_str = folder.to_string_lossy().to_string();

        // Non-existent folder returns exists=false cleanly
        let before = settings_sync_read_impl(&folder_str, None).unwrap();
        assert!(!before.exists);
        assert!(before.content.is_none());

        // Write creates folder and writes atomically
        let payload = "{\"format\":\"onigiri-editor-backup\",\"version\":1}\n";
        let written = settings_sync_write_impl(&folder_str, None, payload).unwrap();
        assert!(written.file_path.ends_with(DEFAULT_SYNC_FILE_NAME));
        assert_eq!(written.size as usize, payload.len());
        assert!(written.modified_ms > 0);

        // Read back matches
        let after = settings_sync_read_impl(&folder_str, None).unwrap();
        assert!(after.exists);
        assert_eq!(after.content.as_deref(), Some(payload));
        assert_eq!(after.size as usize, payload.len());

        // Overwrite succeeds cleanly
        let payload2 = "{\"format\":\"onigiri-editor-backup\",\"version\":1,\"updated\":true}\n";
        let written2 = settings_sync_write_impl(&folder_str, None, payload2).unwrap();
        assert_eq!(written2.size as usize, payload2.len());
        let after2 = settings_sync_read_impl(&folder_str, None).unwrap();
        assert_eq!(after2.content.as_deref(), Some(payload2));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn settings_sync_rejects_unsafe_file_names() {
        assert!(sanitize_sync_file_name(Some("../escape.json")).is_err());
        assert!(sanitize_sync_file_name(Some("sub/file.json")).is_err());
        assert!(sanitize_sync_file_name(Some("sub\\file.json")).is_err());
        assert!(sanitize_sync_file_name(Some(".hidden.json")).is_err());
        assert!(sanitize_sync_file_name(Some("settings.txt")).is_err());
        assert_eq!(
            sanitize_sync_file_name(Some("my-sync.json")).unwrap(),
            "my-sync.json"
        );
        assert_eq!(
            sanitize_sync_file_name(None).unwrap(),
            DEFAULT_SYNC_FILE_NAME
        );
    }
}
