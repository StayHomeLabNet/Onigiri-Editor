use serde::Serialize;
use std::net::{IpAddr, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::State;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{watch, Mutex as AsyncMutex, RwLock};
use tokio::task::JoinHandle;

#[derive(Clone, Default)]
pub struct LivePreviewContent {
    pub title: String,
    pub body_html: String,
    pub theme: String,
    pub custom_css: String,
    pub doc_dir: Option<String>,
    pub workspace_root: Option<String>,
    pub is_raw_page: bool,
    pub version: u64,
}

pub struct ServerControl {
    pub shutdown_tx: watch::Sender<bool>,
    pub join_handle: JoinHandle<()>,
}

pub struct LivePreviewState {
    pub inner: Arc<RwLock<LivePreviewContent>>,
    pub port: Arc<RwLock<Option<u16>>>,
    pub allow_lan: Arc<RwLock<bool>>,
    pub server_control: Arc<AsyncMutex<Option<ServerControl>>>,
}

impl LivePreviewState {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(RwLock::new(LivePreviewContent::default())),
            port: Arc::new(RwLock::new(None)),
            allow_lan: Arc::new(RwLock::new(false)),
            server_control: Arc::new(AsyncMutex::new(None)),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalPreviewStatus {
    pub running: bool,
    pub url: Option<String>,
    pub port: Option<u16>,
    pub allow_lan: bool,
    pub lan_urls: Vec<String>,
}

fn theme_palette(theme: &str) -> (&'static str, &'static str, &'static str, &'static str, &'static str) {
    match theme {
        "dark" => ("#0f172a", "#e2e8f0", "#94a3b8", "#334155", "#1e293b"),
        "midnight" => ("#070b14", "#e2e8f0", "#94a3b8", "#1e293b", "#0f172a"),
        "sepia" => ("#f8f2e4", "#3b2f23", "#786958", "#e2d6c0", "#efe7d4"),
        _ => ("#ffffff", "#1e293b", "#64748b", "#e2e8f0", "#f1f5f9"),
    }
}

fn escape_html_text(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn sanitize_inline_style_css(css: &str) -> String {
    // Prevent breaking out of <style>...</style> tags via `</style><script>...`
    css.replace("</", "<\\/")
}

fn render_shell_html(content: &LivePreviewContent) -> String {
    let (bg, fg, muted, border, code_bg) = theme_palette(&content.theme);
    let safe_title = escape_html_text(&content.title);
    let safe_custom_css = sanitize_inline_style_css(&content.custom_css);
    let is_dark = content.theme == "dark" || content.theme == "midnight";
    let hljs_css = if is_dark {
        "https://cdn.jsdelivr.net/npm/highlight.js@11.11.1/styles/github-dark.min.css"
    } else {
        "https://cdn.jsdelivr.net/npm/highlight.js@11.11.1/styles/github.min.css"
    };

    format!(
        r#"<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{safe_title} — Onigiri Editor Live Preview</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.22/dist/katex.min.css" />
  <link rel="stylesheet" href="{hljs_css}" />
  <style>
    body {{
      margin: 0;
      padding: 36px 24px 80px;
      background: {bg};
      color: {fg};
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Yu Gothic UI", "Meiryo", "Noto Sans CJK JP", "Noto Sans JP", "Ubuntu", sans-serif;
      line-height: 1.75;
    }}
    .live-badge {{
      position: fixed;
      top: 12px;
      right: 16px;
      font-size: 11px;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(99, 102, 241, 0.14);
      color: #6366f1;
      border: 1px solid rgba(99, 102, 241, 0.35);
      backdrop-filter: blur(8px);
      z-index: 99;
    }}
    .markdown-body {{ max-width: 860px; margin: 0 auto; }}
    .markdown-body h1, .markdown-body h2, .markdown-body h3, .markdown-body h4 {{ line-height: 1.3; margin-top: 1.5em; }}
    .markdown-body h1, .markdown-body h2 {{ border-bottom: 1px solid {border}; padding-bottom: 0.3em; }}
    .markdown-body a {{ color: #6366f1; }}
    .markdown-body img {{ max-width: 100%; border-radius: 8px; }}
    .markdown-body code {{ font-family: 'JetBrains Mono', 'Cascadia Mono', 'SF Mono', Consolas, Menlo, 'Ubuntu Mono', 'Noto Sans Mono', monospace; background: {code_bg}; padding: 0.18em 0.4em; border-radius: 5px; font-size: 0.9em; }}
    .markdown-body pre {{ background: {code_bg}; padding: 14px 16px; border-radius: 10px; overflow-x: auto; border: 1px solid {border}; }}
    .markdown-body pre code {{ background: transparent; padding: 0; }}
    .markdown-body blockquote {{ margin: 1em 0; padding: 0.4em 1em; border-left: 4px solid #6366f1; color: {muted}; }}
    .markdown-body table {{ border-collapse: collapse; width: 100%; margin: 1.2em 0; }}
    .markdown-body th, .markdown-body td {{ border: 1px solid {border}; padding: 8px 12px; text-align: left; }}
    .markdown-body th {{ background: {code_bg}; }}
    .mf-callout {{ padding: 12px 16px; border-radius: 10px; border-left: 4px solid #3b82f6; background: {code_bg}; margin: 1em 0; }}
    .mf-callout-tip {{ border-left-color: #10b981; }}
    .mf-callout-important {{ border-left-color: #8b5cf6; }}
    .mf-callout-warning {{ border-left-color: #f59e0b; }}
    .mf-callout-caution {{ border-left-color: #ef4444; }}
    {custom_css}
  </style>
</head>
<body>
  <div class="live-badge">🍙 Onigiri Editor Live</div>
  <article id="preview-root" class="markdown-body">{body}</article>
  <script type="module">
    let currentVersion = {version};
    let mermaidApi = null;
    async function renderMermaid() {{
      const nodes = document.querySelectorAll('pre code.language-mermaid');
      if (!nodes.length) return;
      try {{
        if (!mermaidApi) {{
          const mod = await import('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs');
          mermaidApi = mod.default;
          mermaidApi.initialize({{ startOnLoad: false, securityLevel: 'strict', theme: {mermaid_dark} ? 'dark' : 'default' }});
        }}
        let idx = 0;
        for (const codeEl of nodes) {{
          const pre = codeEl.parentElement;
          const src = codeEl.textContent || '';
          const {{ svg }} = await mermaidApi.render('live-m-' + (++idx) + '-' + Date.now(), src);
          const wrap = document.createElement('div');
          wrap.innerHTML = svg;
          pre.replaceWith(wrap);
        }}
      }} catch (_) {{}}
    }}
    renderMermaid();
    setInterval(async () => {{
      try {{
        const res = await fetch('/version', {{ cache: 'no-store' }});
        if (!res.ok) return;
        const data = await res.json();
        if (data.version !== currentVersion) {{
          currentVersion = data.version;
          const bodyRes = await fetch('/body', {{ cache: 'no-store' }});
          if (!bodyRes.ok) return;
          const payload = await bodyRes.json();
          if (payload.isRawPage) {{
            location.reload();
            return;
          }}
          document.title = payload.title + ' — Onigiri Editor Live Preview';
          document.getElementById('preview-root').innerHTML = payload.bodyHtml;
          renderMermaid();
        }}
      }} catch (_) {{}}
    }}, 500);
  </script>
</body>
</html>"#,
        safe_title = safe_title,
        hljs_css = hljs_css,
        bg = bg,
        fg = fg,
        muted = muted,
        border = border,
        code_bg = code_bg,
        custom_css = safe_custom_css,
        body = content.body_html,
        version = content.version,
        mermaid_dark = if is_dark { "true" } else { "false" }
    )
}

fn rewrite_attr_assets(html: &str, attr_prefix: &str, raw_page_mode: bool) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(pos) = rest.find(attr_prefix) {
        out.push_str(&rest[..pos + attr_prefix.len()]);
        rest = &rest[pos + attr_prefix.len()..];
        if let Some(end) = rest.find('"') {
            let val = &rest[..end];
            let trimmed = val.trim();
            let skip = trimmed.is_empty()
                || trimmed.starts_with("http://")
                || trimmed.starts_with("https://")
                || trimmed.starts_with("//")
                || trimmed.starts_with("data:")
                || trimmed.starts_with("blob:")
                || trimmed.starts_with('#')
                || trimmed.starts_with("mailto:")
                || trimmed.starts_with("tel:")
                || trimmed.starts_with("javascript:")
                || trimmed.starts_with("/asset?")
                || (raw_page_mode && !trimmed.starts_with("../") && !trimmed.starts_with("..\\") && !trimmed.starts_with("file://"));

            if skip {
                out.push_str(val);
            } else {
                let encoded: String =
                    url::form_urlencoded::byte_serialize(trimmed.as_bytes()).collect();
                out.push_str(&format!("/asset?path={}", encoded));
            }
            out.push('"');
            rest = &rest[end + 1..];
        } else {
            break;
        }
    }
    out.push_str(rest);
    out
}

fn rewrite_local_images(html: &str, raw_page_mode: bool) -> String {
    let pass1 = rewrite_attr_assets(html, "src=\"", raw_page_mode);
    rewrite_attr_assets(&pass1, "href=\"", raw_page_mode)
}

fn render_raw_page_html(content: &LivePreviewContent) -> String {
    let version = content.version;
    let reload_script = format!(
        r#"<script>
(function(){{
  var cur={version};
  setInterval(async function(){{
    try{{
      var r=await fetch('/version',{{cache:'no-store'}});
      if(!r.ok)return;
      var d=await r.json();
      if(d.version!==cur){{location.reload();}}
    }}catch(_){{}}
  }},450);
}})();
</script>"#
    );

    let trimmed = content.body_html.trim();
    let is_svg = content.title.to_ascii_lowercase().ends_with(".svg")
        || trimmed.starts_with("<svg");
    if is_svg {
        return format!(
            r#"<!doctype html>
<html>
<head><meta charset="UTF-8" /><title>{title}</title>
<style>html,body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;}}</style>
</head>
<body>{svg}{script}</body>
</html>"#,
            title = content.title.replace('<', "&lt;"),
            svg = content.body_html,
            script = reload_script
        );
    }

    let rewritten = rewrite_local_images(&content.body_html, true);
    if let Some(idx) = rewritten.rfind("</body>") {
        let mut out = String::with_capacity(rewritten.len() + reload_script.len());
        out.push_str(&rewritten[..idx]);
        out.push_str(&reload_script);
        out.push_str(&rewritten[idx..]);
        out
    } else if let Some(idx) = rewritten.rfind("</BODY>") {
        let mut out = String::with_capacity(rewritten.len() + reload_script.len());
        out.push_str(&rewritten[..idx]);
        out.push_str(&reload_script);
        out.push_str(&rewritten[idx..]);
        out
    } else {
        format!("{}\n{}", rewritten, reload_script)
    }
}

fn guess_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("html") | Some("htm") => "text/html; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("js") | Some("mjs") | Some("cjs") => "application/javascript; charset=utf-8",
        Some("json") | Some("map") => "application/json; charset=utf-8",
        Some("txt") => "text/plain; charset=utf-8",
        Some("wasm") => "application/wasm",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        Some("otf") => "font/otf",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        Some("bmp") => "image/bmp",
        Some("avif") => "image/avif",
        Some("ico") => "image/x-icon",
        _ => "application/octet-stream",
    }
}

fn safe_relative_subpath(req_path: &str) -> Option<PathBuf> {
    let trimmed = req_path.trim().trim_start_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    let mut rel = PathBuf::new();
    for comp in Path::new(trimmed).components() {
        match comp {
            std::path::Component::Normal(s) => rel.push(s),
            std::path::Component::CurDir => {}
            _ => return None,
        }
    }
    if rel.as_os_str().is_empty() {
        None
    } else {
        Some(rel)
    }
}

fn canonical_allowed_roots(doc_dir: Option<&str>, workspace_root: Option<&str>) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Some(d) = doc_dir {
        if let Ok(c) = std::fs::canonicalize(d) {
            roots.push(c);
        }
    }
    if let Some(w) = workspace_root {
        let wp = PathBuf::from(w);
        if let Ok(c) = std::fs::canonicalize(&wp) {
            roots.push(c);
        }
        for sub in ["public", "dist"] {
            if let Ok(c) = std::fs::canonicalize(wp.join(sub)) {
                roots.push(c);
            }
        }
    }
    roots
}

const MAX_SERVED_ASSET_BYTES: u64 = 50 * 1024 * 1024;

fn percent_decode_url_path(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((hi << 4) | lo) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn is_sensitive_or_hidden_path(path: &Path) -> bool {
    for comp in path.components() {
        if let std::path::Component::Normal(os_name) = comp {
            let name = os_name.to_string_lossy();
            let lower = name.to_ascii_lowercase();
            // Reject any dotfile or dot-directory (.env, .git, .ssh, .aws, .npmrc, etc.)
            if name.starts_with('.') {
                return true;
            }
            if matches!(
                lower.as_str(),
                "id_rsa"
                    | "id_ed25519"
                    | "id_ecdsa"
                    | "id_dsa"
                    | "authorized_keys"
                    | "known_hosts"
                    | "credentials"
                    | "credentials.json"
                    | "secrets.json"
                    | "secrets.yaml"
                    | "secrets.yml"
            ) {
                return true;
            }
            if lower.ends_with(".pem")
                || lower.ends_with(".key")
                || lower.ends_with(".p12")
                || lower.ends_with(".pfx")
                || lower.ends_with(".kdbx")
                || lower.ends_with(".keystore")
                || lower.ends_with(".jks")
                || lower.ends_with(".sqlite")
                || lower.ends_with(".sqlite3")
            {
                return true;
            }
        }
    }
    false
}

fn is_allowed_lan_asset_ext(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some(
            "html"
                | "htm"
                | "css"
                | "js"
                | "mjs"
                | "cjs"
                | "json"
                | "map"
                | "txt"
                | "md"
                | "svg"
                | "png"
                | "jpg"
                | "jpeg"
                | "gif"
                | "webp"
                | "avif"
                | "ico"
                | "bmp"
                | "woff"
                | "woff2"
                | "ttf"
                | "otf"
                | "wasm"
                | "pdf"
                | "mp4"
                | "webm"
                | "mp3"
                | "wav"
                | "ogg"
        )
    )
}

fn is_within_allowed_roots(candidate: &Path, roots: &[PathBuf], allow_lan: bool) -> Option<PathBuf> {
    let canon = std::fs::canonicalize(candidate).ok()?;
    if !canon.is_file() {
        return None;
    }
    let matched_root = roots.iter().find(|r| canon.starts_with(r))?;
    let rel_inside_root = canon.strip_prefix(matched_root).ok()?;
    if is_sensitive_or_hidden_path(rel_inside_root) {
        return None;
    }
    if allow_lan && !is_allowed_lan_asset_ext(&canon) {
        return None;
    }
    if let Ok(meta) = std::fs::metadata(&canon) {
        if meta.len() > MAX_SERVED_ASSET_BYTES {
            return None;
        }
    }
    Some(canon)
}

fn resolve_static_candidate(
    req_path: &str,
    doc_dir: Option<&str>,
    workspace_root: Option<&str>,
    allow_lan: bool,
) -> Option<PathBuf> {
    let rel = safe_relative_subpath(req_path)?;
    if is_sensitive_or_hidden_path(&rel) {
        return None;
    }
    let roots = canonical_allowed_roots(doc_dir, workspace_root);
    let mut bases: Vec<PathBuf> = Vec::new();
    if let Some(d) = doc_dir {
        bases.push(PathBuf::from(d));
    }
    if let Some(w) = workspace_root {
        let wp = PathBuf::from(w);
        bases.push(wp.clone());
        bases.push(wp.join("public"));
        bases.push(wp.join("dist"));
    }
    for base in bases {
        let candidate = base.join(&rel);
        if let Some(safe) = is_within_allowed_roots(&candidate, &roots, allow_lan) {
            return Some(safe);
        }
    }
    None
}

fn resolve_asset_candidate(
    raw_path: &str,
    doc_dir: Option<&str>,
    workspace_root: Option<&str>,
    allow_lan: bool,
) -> Option<PathBuf> {
    let mut cleaned = raw_path.trim();
    if let Some(rest) = cleaned.strip_prefix("file://") {
        cleaned = rest;
        #[cfg(target_os = "windows")]
        {
            let bytes = cleaned.as_bytes();
            if bytes.len() >= 3 && bytes[0] == b'/' && bytes[2] == b':' {
                cleaned = &cleaned[1..];
            }
        }
    }
    if cleaned.is_empty() {
        return None;
    }
    let roots = canonical_allowed_roots(doc_dir, workspace_root);
    if roots.is_empty() {
        return None;
    }

    if cleaned.starts_with('/') {
        if let Some(found) = resolve_static_candidate(cleaned, doc_dir, workspace_root, allow_lan) {
            return Some(found);
        }
    }

    let p = Path::new(cleaned);
    if p.is_absolute() {
        return is_within_allowed_roots(p, &roots, allow_lan);
    }

    for base_opt in [doc_dir, workspace_root] {
        if let Some(base) = base_opt {
            let candidate = Path::new(base).join(p);
            if let Some(safe) = is_within_allowed_roots(&candidate, &roots, allow_lan) {
                return Some(safe);
            }
        }
    }
    None
}

fn is_virtual_or_vpn_interface(name: &str, is_p2p: bool, ip: std::net::Ipv4Addr) -> bool {
    if is_p2p {
        return true;
    }
    let octets = ip.octets();
    // CGNAT / Tailscale range (100.64.0.0/10)
    if octets[0] == 100 && (64..=127).contains(&octets[1]) {
        return true;
    }
    // VirtualBox Host-Only default (192.168.56.x) & libvirt default bridge (192.168.122.x)
    if octets[0] == 192 && octets[1] == 168 && (octets[2] == 56 || octets[2] == 122) {
        return true;
    }
    let lower = name.to_ascii_lowercase();
    [
        "utun",
        "tun",
        "tap",
        "wg",
        "wireguard",
        "tailscale",
        "zerotier",
        "docker",
        "br-",
        "virbr",
        "veth",
        "vmnet",
        "vmware",
        "vboxnet",
        "virtualbox",
        "vethernet",
        "virtual",
        "parallels",
        "vnic",
        "bridge",
        "awdl",
        "llw",
        "anpi",
        "wsl",
        "hyper-v",
        "hamachi",
        "radmin",
        "openvpn",
        "nordlynx",
        "proton",
        "loopback",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
}

fn lan_subnet_rank(ip: std::net::Ipv4Addr) -> u8 {
    let octets = ip.octets();
    if octets[0] == 192 && octets[1] == 168 {
        0
    } else if octets[0] == 10 {
        1
    } else if octets[0] == 172 && (16..=31).contains(&octets[1]) {
        2
    } else {
        3
    }
}

fn detect_default_route_ipv4() -> Option<std::net::Ipv4Addr> {
    let sock = UdpSocket::bind("0.0.0.0:0").ok()?;
    sock.connect("1.1.1.1:80").ok()?;
    let addr = sock.local_addr().ok()?;
    match addr.ip() {
        IpAddr::V4(v4) if !v4.is_loopback() && !v4.is_unspecified() && !v4.is_link_local() => {
            Some(v4)
        }
        _ => None,
    }
}

pub fn detect_lan_ipv4s() -> Vec<String> {
    let default_ip = detect_default_route_ipv4();
    let mut candidates: Vec<(bool, u8, bool, usize, String)> = Vec::new();
    let mut seen = std::collections::HashSet::new();

    if let Ok(ifaces) = if_addrs::get_if_addrs() {
        let has_oper_up = ifaces.iter().any(|iface| {
            matches!(iface.addr, if_addrs::IfAddr::V4(ref v4) if !v4.ip.is_loopback() && !v4.ip.is_unspecified() && !v4.ip.is_link_local())
                && iface.is_oper_up()
        });

        for (idx, iface) in ifaces.into_iter().enumerate() {
            if has_oper_up && !iface.is_oper_up() {
                continue;
            }
            let if_addrs::IfAddr::V4(ref v4_info) = iface.addr else {
                continue;
            };
            let ip = v4_info.ip;
            if ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_link_local()
                || ip.is_multicast()
                || ip.is_broadcast()
            {
                continue;
            }
            let s = ip.to_string();
            if !seen.insert(s.clone()) {
                continue;
            }
            let virtual_or_vpn = is_virtual_or_vpn_interface(&iface.name, iface.is_p2p(), ip);
            let rank = lan_subnet_rank(ip);
            let not_default = default_ip != Some(ip);
            candidates.push((virtual_or_vpn, rank, not_default, idx, s));
        }
    }

    if candidates.is_empty() {
        let mut fallback = Vec::new();
        for (idx, target) in [
            "1.1.1.1:80",
            "192.168.1.1:80",
            "192.168.0.1:80",
            "10.0.0.1:80",
            "172.16.0.1:80",
        ]
        .into_iter()
        .enumerate()
        {
            if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
                if sock.connect(target).is_ok() {
                    if let Ok(addr) = sock.local_addr() {
                        if let IpAddr::V4(v4) = addr.ip() {
                            if !v4.is_loopback() && !v4.is_unspecified() && !v4.is_link_local() {
                                let s = v4.to_string();
                                if seen.insert(s.clone()) {
                                    fallback.push((false, lan_subnet_rank(v4), default_ip != Some(v4), idx, s));
                                }
                            }
                        }
                    }
                }
            }
        }
        candidates = fallback;
    }

    candidates.sort_by_key(|c| (c.0, c.1, c.2, c.3));
    candidates.into_iter().map(|c| c.4).collect()
}

fn build_preview_status(port: Option<u16>, allow_lan: bool) -> ExternalPreviewStatus {
    let url = port.map(|p| format!("http://127.0.0.1:{}/", p));
    let lan_urls = match (port, allow_lan) {
        (Some(p), true) => detect_lan_ipv4s()
            .into_iter()
            .map(|ip| format!("http://{}:{}/", ip, p))
            .collect(),
        _ => Vec::new(),
    };
    ExternalPreviewStatus {
        running: port.is_some(),
        url,
        port,
        allow_lan,
        lan_urls,
    }
}

async fn write_http_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
) {
    let header = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n",
        status,
        content_type,
        body.len()
    );
    let _ = stream.write_all(header.as_bytes()).await;
    let _ = stream.write_all(body).await;
    let _ = stream.flush().await;
}

async fn handle_connection(
    mut stream: TcpStream,
    state: Arc<RwLock<LivePreviewContent>>,
    allow_lan: bool,
) {
    let mut buf = [0u8; 4096];
    let n = match tokio::time::timeout(std::time::Duration::from_secs(5), stream.read(&mut buf)).await {
        Ok(Ok(n)) if n > 0 => n,
        _ => return,
    };
    let req_line = String::from_utf8_lossy(&buf[..n])
        .lines()
        .next()
        .unwrap_or("")
        .to_string();
    let target = req_line.split_whitespace().nth(1).unwrap_or("/");
    let (path, query) = target.split_once('?').unwrap_or((target, ""));

    match path {
        "/version" => {
            let ver = state.read().await.version;
            let body = serde_json::json!({ "version": ver }).to_string();
            write_http_response(&mut stream, "200 OK", "application/json; charset=utf-8", body.as_bytes()).await;
        }
        "/body" => {
            let guard = state.read().await;
            let payload = serde_json::json!({
                "title": guard.title,
                "bodyHtml": if guard.is_raw_page { guard.body_html.clone() } else { rewrite_local_images(&guard.body_html, false) },
                "isRawPage": guard.is_raw_page,
                "version": guard.version,
            })
            .to_string();
            write_http_response(&mut stream, "200 OK", "application/json; charset=utf-8", payload.as_bytes()).await;
        }
        "/asset" => {
            let raw_path = url::form_urlencoded::parse(query.as_bytes())
                .find(|(k, _)| k == "path")
                .map(|(_, v)| v.to_string())
                .unwrap_or_default();
            let (doc_dir, workspace_root) = {
                let guard = state.read().await;
                (guard.doc_dir.clone(), guard.workspace_root.clone())
            };
            let Some(resolved) = resolve_asset_candidate(
                &raw_path,
                doc_dir.as_deref(),
                workspace_root.as_deref(),
                allow_lan,
            ) else {
                write_http_response(&mut stream, "404 Not Found", "text/plain", b"Not Found").await;
                return;
            };
            match tokio::fs::read(&resolved).await {
                Ok(bytes) => {
                    let mime = guess_mime(&resolved);
                    write_http_response(&mut stream, "200 OK", mime, &bytes).await;
                }
                Err(_) => {
                    write_http_response(&mut stream, "404 Not Found", "text/plain", b"Not Found").await;
                }
            }
        }
        _ => {
            let mut snapshot = state.read().await.clone();
            if path != "/" && path != "/index.html" {
                let decoded_path = percent_decode_url_path(path);
                if let Some(static_file) = resolve_static_candidate(
                    &decoded_path,
                    snapshot.doc_dir.as_deref(),
                    snapshot.workspace_root.as_deref(),
                    allow_lan,
                ) {
                    if let Ok(bytes) = tokio::fs::read(&static_file).await {
                        let mime = guess_mime(&static_file);
                        write_http_response(&mut stream, "200 OK", mime, &bytes).await;
                        return;
                    }
                }
            }
            let html = if snapshot.is_raw_page {
                render_raw_page_html(&snapshot)
            } else {
                snapshot.body_html = rewrite_local_images(&snapshot.body_html, false);
                render_shell_html(&snapshot)
            };
            write_http_response(&mut stream, "200 OK", "text/html; charset=utf-8", html.as_bytes()).await;
        }
    }
}

async fn stop_server_locked(
    state: &LivePreviewState,
    ctrl_guard: &mut Option<ServerControl>,
) {
    *state.port.write().await = None;
    if let Some(ctrl) = ctrl_guard.take() {
        let _ = ctrl.shutdown_tx.send(true);
        let _ = ctrl.join_handle.await;
    }
}

async fn start_server_internal(
    state: &LivePreviewState,
    preferred_port: Option<u16>,
    allow_lan: bool,
) -> Result<ExternalPreviewStatus, String> {
    let mut ctrl_guard = state.server_control.lock().await;
    let existing_port = *state.port.read().await;
    let existing_lan = *state.allow_lan.read().await;

    if let Some(p) = existing_port {
        let port_matches = preferred_port.map_or(true, |req| req == 0 || req == p);
        if existing_lan == allow_lan && port_matches {
            return Ok(build_preview_status(Some(p), allow_lan));
        }
        stop_server_locked(state, &mut ctrl_guard).await;
    } else if ctrl_guard.is_some() {
        stop_server_locked(state, &mut ctrl_guard).await;
    }

    let bind_host = if allow_lan { "0.0.0.0" } else { "127.0.0.1" };
    let req_port = preferred_port.unwrap_or(17420);
    let bind_addr = format!("{}:{}", bind_host, req_port);
    let listener = match TcpListener::bind(&bind_addr).await {
        Ok(l) => l,
        Err(_) => TcpListener::bind(format!("{}:0", bind_host))
            .await
            .map_err(|e| format!("Failed to bind live preview server: {}", e))?,
    };
    let actual_port = listener.local_addr().map_err(|e| e.to_string())?.port();
    *state.port.write().await = Some(actual_port);
    *state.allow_lan.write().await = allow_lan;

    let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
    let shared = state.inner.clone();
    let join_handle = tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = shutdown_rx.changed() => {
                    break;
                }
                accept_res = listener.accept() => {
                    match accept_res {
                        Ok((stream, _)) => {
                            let st = shared.clone();
                            tokio::spawn(async move {
                                handle_connection(stream, st, allow_lan).await;
                            });
                        }
                        Err(_) => break,
                    }
                }
            }
        }
    });
    *ctrl_guard = Some(ServerControl {
        shutdown_tx,
        join_handle,
    });

    Ok(build_preview_status(Some(actual_port), allow_lan))
}

#[tauri::command]
pub async fn start_external_preview(
    state: State<'_, LivePreviewState>,
    preferred_port: Option<u16>,
    open_browser: bool,
    allow_lan: Option<bool>,
) -> Result<ExternalPreviewStatus, String> {
    let want_lan = allow_lan.unwrap_or(false);
    let status = start_server_internal(&state, preferred_port, want_lan).await?;
    if open_browser {
        if let Some(ref url) = status.url {
            crate::browser::open_in_external_browser(url.clone()).await?;
        }
    }
    Ok(status)
}

#[tauri::command]
pub async fn update_external_preview(
    state: State<'_, LivePreviewState>,
    title: String,
    body_html: String,
    theme: String,
    custom_css: String,
    doc_dir: Option<String>,
    workspace_root: Option<String>,
    is_raw_page: Option<bool>,
) -> Result<(), String> {
    let mut guard = state.inner.write().await;
    guard.title = title;
    guard.body_html = body_html;
    guard.theme = theme;
    guard.custom_css = custom_css;
    guard.doc_dir = doc_dir;
    guard.workspace_root = workspace_root;
    guard.is_raw_page = is_raw_page.unwrap_or(false);
    guard.version = guard.version.saturating_add(1);
    Ok(())
}

#[tauri::command]
pub async fn stop_external_preview(state: State<'_, LivePreviewState>) -> Result<(), String> {
    let mut ctrl_guard = state.server_control.lock().await;
    stop_server_locked(&state, &mut ctrl_guard).await;
    Ok(())
}

#[tauri::command]
pub async fn get_external_preview_status(
    state: State<'_, LivePreviewState>,
) -> Result<ExternalPreviewStatus, String> {
    let p = *state.port.read().await;
    let lan = *state.allow_lan.read().await;
    Ok(build_preview_status(p, lan))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_asset_candidate_allows_doc_and_blocks_traversal() {
        let base = std::env::temp_dir().join(format!(
            "onigiri_preview_asset_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let ws = base.join("ws");
        let doc_dir = ws.join("notes");
        let img_dir = ws.join("images");
        std::fs::create_dir_all(&doc_dir).unwrap();
        std::fs::create_dir_all(&img_dir).unwrap();

        let local_img = doc_dir.join("pic.png");
        let shared_img = img_dir.join("shared.png");
        let outside_secret = base.join("secret.txt");
        std::fs::write(&local_img, b"png").unwrap();
        std::fs::write(&shared_img, b"png").unwrap();
        std::fs::write(&outside_secret, b"secret").unwrap();

        let dot_env = ws.join(".env");
        std::fs::write(&dot_env, b"API_KEY=secret").unwrap();

        let doc_str = doc_dir.to_string_lossy().to_string();
        let ws_str = ws.to_string_lossy().to_string();

        assert!(resolve_asset_candidate("pic.png", Some(&doc_str), Some(&ws_str), false).is_some());
        assert!(resolve_asset_candidate("../images/shared.png", Some(&doc_str), Some(&ws_str), true).is_some());
        assert!(resolve_asset_candidate("../../secret.txt", Some(&doc_str), Some(&ws_str), false).is_none());
        assert!(resolve_asset_candidate(&outside_secret.to_string_lossy(), Some(&doc_str), Some(&ws_str), false).is_none());
        assert!(resolve_asset_candidate("../.env", Some(&doc_str), Some(&ws_str), false).is_none());
        assert!(resolve_static_candidate("/.env", Some(&doc_str), Some(&ws_str), true).is_none());
        assert_eq!(percent_decode_url_path("/a+b%20c.png"), "/a+b c.png");

        let _ = std::fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn server_start_restart_lan_and_stop_works() {
        let state = LivePreviewState::new();
        let st1 = start_server_internal(&state, Some(0), false).await.unwrap();
        assert!(st1.running);
        assert!(!st1.allow_lan);
        assert!(st1.lan_urls.is_empty());
        let port1 = st1.port.unwrap();

        // Switch to LAN mode cleanly on an available port
        let st2 = start_server_internal(&state, Some(port1), true).await.unwrap();
        assert!(st2.running);
        assert!(st2.allow_lan);
        assert_eq!(st2.port, Some(port1));

        {
            let mut ctrl_guard = state.server_control.lock().await;
            stop_server_locked(&state, &mut ctrl_guard).await;
        }
        assert!(state.port.read().await.is_none());
    }

    #[test]
    fn lan_interface_prioritization_and_detection_works() {
        use std::net::Ipv4Addr;

        assert_eq!(lan_subnet_rank(Ipv4Addr::new(192, 168, 68, 222)), 0);
        assert_eq!(lan_subnet_rank(Ipv4Addr::new(10, 10, 1, 222)), 1);
        assert_eq!(lan_subnet_rank(Ipv4Addr::new(172, 20, 10, 2)), 2);

        assert!(!is_virtual_or_vpn_interface(
            "Wi-Fi",
            false,
            Ipv4Addr::new(192, 168, 68, 222)
        ));
        assert!(is_virtual_or_vpn_interface(
            "utun4",
            true,
            Ipv4Addr::new(10, 5, 0, 2)
        ));
        assert!(is_virtual_or_vpn_interface(
            "vEthernet (WSL)",
            false,
            Ipv4Addr::new(172, 24, 0, 1)
        ));
        assert!(is_virtual_or_vpn_interface(
            "Ethernet",
            false,
            Ipv4Addr::new(100, 100, 10, 1)
        ));
        assert!(is_virtual_or_vpn_interface(
            "Ethernet 2",
            false,
            Ipv4Addr::new(192, 168, 56, 1)
        ));
        assert!(is_virtual_or_vpn_interface(
            "virbr0",
            false,
            Ipv4Addr::new(192, 168, 122, 1)
        ));

        for ip_str in detect_lan_ipv4s() {
            let parsed: Ipv4Addr = ip_str.parse().unwrap();
            assert!(!parsed.is_loopback());
            assert!(!parsed.is_unspecified());
            assert!(!parsed.is_link_local());
        }
    }

    #[test]
    fn neutralizes_style_breakout_and_html_title_injection() {
        let content = LivePreviewContent {
            title: "Doc <script>alert(1)</script> & \"quotes\"".to_string(),
            body_html: "<p>ok</p>".to_string(),
            theme: "dark".to_string(),
            custom_css: "body { color: red; }</style><script>alert(1)</script>".to_string(),
            doc_dir: None,
            workspace_root: None,
            is_raw_page: false,
            version: 1,
        };
        let html = render_shell_html(&content);
        assert!(!html.contains("</style><script>alert(1)</script>"));
        assert!(html.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));
        assert!(html.contains("securityLevel: 'strict'"));
    }
}
