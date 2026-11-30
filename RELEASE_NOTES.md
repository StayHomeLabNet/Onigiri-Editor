Onigiri Editor `v1.5.8` is a comprehensive **security & stability release** that hardens preview servers, script launchers, CSP/XSS/SSRF defenses, and desktop AI API key storage, while resolving PTY lifecycle, terminal shortcut, and spreadsheet range-evaluation bugs.

### Highlights (`v1.5.8`)
- **Security Hardening (13 Fixes)**:
  - **Preview & Static Server Protection**: Blocks dotfiles and sensitive files (`.env*`, `.git/`, `*.pem`, `*.key`, `id_rsa`, SQLite DBs), enforces `canonicalize()` symlink boundary checks and a 50MB file limit, adds `X-Content-Type-Options: nosniff` / `Referrer-Policy: no-referrer`, and enforces a safe asset extension allowlist in LAN mode.
  - **Command & Shell Injection Prevention**: Replaced Windows `cmd /C start` URL launching with `rundll32 url.dll,FileProtocolHandler` + strict URL parsing; hardened setup scripts with `printf '%s\n'` single-quote escaping and unique `0o700` temp files (`create_new`); added shell escaping for Quick Scripts, control-char/newline stripping and per-shell quoting for D&D paths, and `http:`/`https:`-only `openInExternalBrowser` routing for terminal links.
  - **CSP, XSS & SSRF Defense**: Removed `'unsafe-inline'` from `script-src` in `tauri.conf.json`, applied `sanitizeRenderedSvg` to `DiagramPreviewPane` and `SlidePresentationModal`, escaped Slide error fallbacks, blocked private/loopback/CGNAT/ULA/IPv4-mapped IPv6 & DNS-resolved SSRF targets with a streaming 5MB cap in `fetch_url_content`, and removed legacy `terminal_run_command` / `terminal_kill_command`.
  - **Protected API Key Storage, Updater & Dependencies**: Migrated desktop AI API keys out of `localStorage` into backend protected storage (`0o600` on Unix / DPAPI `CurrentUser` on Windows), enforced cached SHA-256 verification and `tar` path-traversal inspection in the updater, scoped `capabilities/default.json` to `["main", "win-*"]`, and upgraded `katex` to `0.19.1` (`npm audit`: 0 vulnerabilities).
- **Bug & Stability Fixes (10 Fixes)**:
  - Fixed PTY `respawn()` generation races, zombie child reaping, and app-exit cleanup of all active PTY sessions.
  - Synced newly opened `workspaceRoot` to unspawned initial terminal tabs, fixed split-pane tab-click layout corruption, fixed Tauri listener leaks and hidden-tab `fontSize` resizes, and separated `Ctrl` vs `Cmd` / `Ctrl+Shift` shortcuts so `Ctrl+W`/`Ctrl+T` reach shell/vim.
  - Added first-output waiting and multi-line confirmation for Markdown `▶ Run`, fixed `+` filenames & 5s read timeouts in preview HTTP servers, added RAII temp cleanup for browser screenshots, and clamped spreadsheet `expandRange` to 50,000 cells to prevent OOM freezes.

### Downloads
- **macOS (Universal: Apple Silicon & Intel, includes Apple Foundation Models support on macOS 26+)**: `.dmg` / `.app.tar.gz`
- **Windows (x64)**: `.exe` (NSIS installer) / `.msi`
- **Linux (x64)**: `.AppImage` / `.deb`

---

Onigiri Editor `v1.5.8` は、外部プレビューサーバー・セットアップランチャー・CSP/XSS/SSRF 防御・AI API キー保護ストレージなどの **セキュリティ強化（13件）** と、PTY 統合ターミナル・プレビューサーバー・スプレッドシートの **バグ／安定性修正（10件）** をまとめたメンテナンスリリースです。

### 主な変更点（`v1.5.8`）
- **セキュリティ強化（13件）**:
  - **プレビュー／静的サーバー保護**: `.env*`・`.git/`・秘密鍵（`*.pem`/`*.key`/`id_rsa` 等）・SQLite DB 等のドットファイル／機密ファイルを遮断し、`canonicalize()` によるシンボリックリンク境界検証・50MB 上限・`nosniff`/`no-referrer` ヘッダーを追加。LAN 公開時は安全な拡張子許可リストを強制します。
  - **コマンド／シェルインジェクション対策**: Windows の URL 起動を `rundll32 url.dll,FileProtocolHandler`＋厳密 URL 検証へ変更。セットアップスクリプトを `printf '%s\n'` シングルクォートエスケープ＆一意 `0o700` ファイル（`create_new`）化。Quick Scripts のシェルエスケープ、D&D パスの改行・制御文字除去＆シェル別クォート、ターミナルリンクの `http:`/`https:` 限定外部起動を実装。
  - **CSP・XSS・SSRF 防御**: `script-src` から `'unsafe-inline'` を除去し、`DiagramPreviewPane` / `SlidePresentationModal` に SVG サニタイズとエラー表示エスケープを適用。`fetch_url_content` でプライベート／ループバック／CGNAT／ULA／射影 IPv6 および DNS 解決後 IP を遮断し、ストリーミング 5MB 上限を強制。旧 `terminal_run_command` / `terminal_kill_command` を削除しました。
  - **API キー保護・アップデータ・依存修正**: デスクトップ版 AI API キーを `localStorage` 平文保存からバックエンド保護ストレージ（Unix `0o600` / Windows DPAPI）へ移行。アップデータのキャッシュ済み SHA-256 自動検証と `tar` パストラバーサル検査を追加し、`capabilities/default.json` を `["main", "win-*"]` へ限定、`katex` を `0.19.1` へ更新（`npm audit` 脆弱性 0 件）。
- **バグ・安定性修正（10件）**:
  - PTY `respawn()` の generation レース修正・ゾンビ回収・アプリ終了時の一括クリーンアップを実装。
  - フォルダ選択後の初期タブ `cwd` 自動同期、分割ペインタブクリック時のレイアウト破損修正、イベントリスナーリーク修正、非表示タブへの `fontSize` 誤リサイズ防止、`Ctrl+W`/`Ctrl+T` がシェル／vim に届くショートカット分離を実施。
  - Markdown `▶ Run` の初回出力待機＆複数行実行確認、プレビュー HTTP サーバーの `+` ファイル名 404 修正＆5秒タイムアウト、スクリーンショット一時ファイル RAII 削除、スプレッドシート `expandRange` の 50,000 セル上限を実装しました。

### ダウンロード（バイナリ一覧）
- **macOS（Universal: Apple Silicon / Intel 両対応・macOS 26+ Apple Foundation Models 対応）**: `.dmg` / `.app.tar.gz`
- **Windows（x64）**: `.exe`（インストーラ） / `.msi`
- **Linux（x64）**: `.AppImage` / `.deb`
