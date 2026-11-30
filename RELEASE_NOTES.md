Onigiri Editor `v2.0.1` upgrades the **Integrated Terminal** to a full **`portable-pty` + `xterm.js`** interactive terminal shared seamlessly across **Editor**, **AI Agent**, and **Zen Mode**, and delivers **23 security & stability fixes**.

### Highlights (`v2.0.1`)
- **Full PTY Integrated Terminal (`portable-pty` + `xterm.js`)**:
  - **Real Interactive Shell**: Supports interactive CLIs (`vim`, `less`, `npm init`, `claude`, `codex`, etc.), ANSI 256-color/truecolor, login shell PATH inheritance (`-l -i` on macOS/Linux), and Windows Shift_JIS/CP932 fallback.
  - **Multi-Tab, Split Panes & Session Persistence**: Open multiple tabs, double-click to rename, select shell profiles (`zsh`, `bash`, `sh`, `PowerShell`, `cmd`, `Git Bash`, `WSL`), split side-by-side with a draggable divider, and keep running sessions alive when hiding the drawer, switching **Editor ⇄ AI Agent**, or entering Zen Mode.
  - **Editor & AI Integration**: Real-time `cwd` tracking via OSC 7, clickable `file:line` jump links, drag-and-drop quoted paths, **`▶ Run`** button on Markdown shell code blocks (with multi-line confirmation), Sidebar **Open in Integrated Terminal**, `pnpm`/`yarn`/`bun`/`npm` Quick Scripts, exit-status badges + `Enter` to restart, font-size controls (`⌘+`/`⌘-`/`⌘0`), search (`⌘F`), platform-safe shortcuts (`⌘K`/`⌘T`/`⌘W`/`⌘Shift+[`/`]`, `Ctrl+Shift` on Win/Linux), and 1-click **Ask AI** prompt insertion into AI Chat or AI Agent.
- **Security Hardening & Bug Fixes (23 Fixes)**:
  - **Preview & Static Server Protection**: Blocks dotfiles and sensitive files (`.env*`, `.git/`, `*.pem`, `*.key`, `id_rsa`, SQLite DBs), enforces `canonicalize()` symlink boundary checks and a 50MB limit, fixes `+` filenames & 5s read timeouts, adds `nosniff` / `no-referrer` headers, and enforces a safe asset allowlist in LAN mode.
  - **Command, CSP, XSS, SSRF & Keystore Hardening**: Replaced Windows `cmd /C start` with `rundll32 url.dll,FileProtocolHandler`, hardened setup scripts (`printf '%s\n'` + `0o700` `create_new` temp files), removed `'unsafe-inline'` from `script-src`, applied `sanitizeRenderedSvg` to `DiagramPreviewPane` and `SlidePresentationModal`, blocked private/loopback/CGNAT/ULA/IPv4-mapped IPv6 & DNS-resolved SSRF targets with a streaming 5MB cap, migrated desktop AI API keys to backend protected storage (`0o600` on Unix / DPAPI on Windows), enforced updater SHA-256 & `tar` traversal checks, scoped `capabilities/default.json` to `["main", "win-*"]`, upgraded `katex` to `0.19.1` (`npm audit`: 0 vulnerabilities), fixed PTY `respawn()` races & exit cleanup, and clamped spreadsheet `expandRange` to 50,000 cells.

### Downloads
- **macOS (Universal: Apple Silicon & Intel, includes Apple Foundation Models support on macOS 26+)**: `.dmg` / `.app.tar.gz`
- **Windows (x64)**: `.exe` (NSIS installer) / `.msi`
- **Linux (x64)**: `.AppImage` / `.deb`

---

Onigiri Editor `v2.0.1` では、統合ターミナルを **`portable-pty` + `xterm.js`** ベースのフルインタラクティブ PTY ターミナルへ刷新し、**エディタ ⇄ AI エージェント** や集中モードを跨いだセッション維持に対応しました。あわせて **23件のセキュリティ強化・バグ修正** を実施しています。

### 主な変更点（`v2.0.1`）
- **本格 PTY 統合ターミナル（`portable-pty` + `xterm.js`）**:
  - **フルインタラクティブシェル対応**: `vim`・`less`・`npm init`・各種 CLI などの対話操作、ANSI 256色 / Truecolor、macOS/Linux ログインシェル起動（`-l -i`）による PATH 引き継ぎ、Windows Shift_JIS/CP932 フォールバックに対応しました。
  - **マルチタブ・分割ペイン・画面切替を跨ぐセッション維持**: 複数タブ管理（ダブルクリックでリネーム）、シェルプロファイル選択（`zsh` / `bash` / `sh` / `PowerShell` / `cmd` / `Git Bash` / `WSL`）、境界ドラッグ対応の左右分割、ドロワー非表示・**エディタ ⇄ AI エージェント切替**・集中（Zen）モード中でもプロセスを維持する共通マウントに対応しました。
  - **エディタ＆AI 連携**: OSC 7 リアルタイム `cwd` 追従、出力内 `file:line` ジャンプ、パスのクォート D&D 貼り付け、Markdown コードブロックの **▶ Run** 直接実行（複数行確認ダイアログ付き）、サイドバー右クリックの **統合ターミナルで開く**、`pnpm`/`yarn`/`bun`/`npm` 自動判別 Quick Scripts、終了コードバッジ＋`Enter` 再起動、文字サイズ調整、検索（`⌘F`）、`Ctrl+W`/`Ctrl+T` を妨害しないプラットフォーム別ショートカット、および AI チャット／AI エージェント入力欄への直接「AIで解析」連携を搭載しました。
- **セキュリティ強化＆バグ・安定性修正（計23件）**:
  - **プレビュー／静的サーバー保護**: `.env*`・`.git/`・秘密鍵（`*.pem`/`*.key`/`id_rsa` 等）・SQLite DB 等のドットファイル／機密ファイルを遮断し、`canonicalize()` シンボリックリンク境界検証・50MB 上限・`+` ファイル名修正・5秒タイムアウト・`nosniff`/`no-referrer` ヘッダー、および LAN 公開時の拡張子許可リストを導入。
  - **コマンド・CSP・XSS・SSRF・API キー保護**: Windows の URL 起動を `rundll32` 化、セットアップスクリプトを `printf '%s\n'`＋一意 `0o700` ファイル（`create_new`）化、`script-src` の `'unsafe-inline'` 削除、`DiagramPreviewPane`/`SlidePresentationModal` の SVG サニタイズ＆エラーエスケープ、`fetch_url_content` のプライベート/CGNAT/ULA/射影 IPv6/DNS 解決後 IP 遮断＋5MB ストリーミング上限、デスクトップ版 AI API キーの保護ストレージ移行（Unix `0o600` / Windows DPAPI）、アップデータ SHA-256＆`tar` トラバーサル検証、`katex@0.19.1` 更新（`npm audit` 脆弱性 0 件）、PTY `respawn()` レース＆終了時クリーンアップ修正、スプレッドシート `expandRange` の 50,000 セル上限を実装しました。

### ダウンロード（バイナリ一覧）
- **macOS（Universal: Apple Silicon / Intel 両対応・macOS 26+ Apple Foundation Models 対応）**: `.dmg` / `.app.tar.gz`
- **Windows（x64）**: `.exe`（インストーラ） / `.msi`
- **Linux（x64）**: `.AppImage` / `.deb`
