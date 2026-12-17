Onigiri Editor `v2.1.1` adds the **Onigiri MCP Server** for seamless external AI client integration and **Cloud Folder Auto Settings Sync** for effortless multi-OS configuration syncing.

### Highlights (`v2.1.1`)
- **Onigiri MCP Server (External AI Tool Integration)**:
  - Expose your running Onigiri Editor instance as a local **MCP (Model Context Protocol)** server so external clients (**Claude Code**, **Codex**, **Claude Desktop**, **Cursor**, etc.) can read open tabs, unsaved buffers, outlines, workspace search results, and Knowledge Graph notes—and optionally edit/save documents.
  - Supports both **Streamable HTTP (`http://127.0.0.1:<port>/mcp`, default `49131`)** and a lightweight **Stdio Bridge (`Onigiri Editor --mcp-server`)** that connects to the active app without launching a second window.
  - **12 Tools & 3 Resources**: `get_editor_status`, `list_open_tabs`, `get_active_document`, `read_tab`, `get_outline`, `search_open_tabs`, `search_workspace`, `get_workspace_notes`, `open_file`, plus opt-in write tools (`create_document`, `update_document` with automatic pre-edit snapshot, `save_document`), and resources `onigiri://active-document`, `onigiri://open-tabs`, `onigiri://workspace-notes`.
  - **Secure & Opt-in by Default**: Disabled by default, loopback-only (`127.0.0.1`), blocks external browser origins, requires a regeneratable **Bearer Token** by default, and defaults to read-only. Managed from **Settings → Integrations (AI & Browser)** with one-click setup snippets and a live access log.
- **Cloud Folder Auto Settings Sync (Cross-OS)**:
  - Automatically sync App & Editor settings, AI presets, custom snippets, templates, and keybindings across **macOS, Windows, and Linux** via **iCloud Drive**, **Dropbox**, **OneDrive**, **Google Drive**, **Nextcloud**, or any local synced folder (**Settings → Reset & Data**).
  - Features OS-specific cloud folder auto-detection, atomic file writes, normalized hash comparison to prevent sync loops, debounced auto-push + periodic & window-focus pull, per-device folder paths, full compatibility with manual `onigiri-editor-backup` JSON files, and API keys excluded by default.

### Downloads
- **macOS (Universal: Apple Silicon & Intel, includes Apple Foundation Models support on macOS 26+)**: `.dmg` / `.app.tar.gz`
- **Windows (x64)**: `.exe` (NSIS installer) / `.msi`
- **Linux (x64)**: `.AppImage` / `.deb`

---

Onigiri Editor `v2.1.1` では、外部 AI ツールから起動中の Onigiri Editor を直接操作できる **Onigiri MCP サーバー機能** と、クラウド同期フォルダ経由でマルチ OS 間の設定を自動同期できる **クラウドフォルダ自動設定同期** を追加しました。

### 主な変更点（`v2.1.1`）
- **Onigiri MCP サーバー（外部 AI ツール連携）**:
  - 起動中の Onigiri Editor 自体をローカル **MCP（Model Context Protocol）サーバー** として公開し、外部の **Claude Code・Codex・Claude Desktop・Cursor** 等から開いているタブ・未保存本文・アウトライン・ワークスペース検索・ナレッジグラフを参照・編集できます。
  - **Streamable HTTP（`http://127.0.0.1:<port>/mcp`、既定 `49131`）** と、GUI を開かず稼働中アプリへ自動接続する **Stdio ブリッジ（`Onigiri Editor --mcp-server`）** の 2 方式に対応しています。
  - **全 12 ツール＋3 リソース**: `get_editor_status`、`list_open_tabs`、`get_active_document`、`read_tab`、`get_outline`、`search_open_tabs`、`search_workspace`、`get_workspace_notes`、`open_file` に加え、書き込み許可時は `create_document`、`update_document`（編集前スナップショット自動作成）、`save_document`、および 3 リソース（`onigiri://active-document` 等）を提供します。
  - **安全・既定オフ設計**: 初期状態は停止（オプトイン）、`127.0.0.1` ループバック限定、外部オリジン遮断、再生成可能な **Bearer トークン認証（既定オン）**、読み取り専用既定。**設定 → 連携（AI・ブラウザ）** から起動/停止・自動起動・設定コピー（Claude Code CLI / Stdio JSON / Streamable HTTP JSON）・アクセスログを確認できます。
- **クラウドフォルダ経由の自動設定同期（クロス OS 対応）**:
  - **iCloud Drive・Dropbox・OneDrive・Google Drive・Nextcloud** 等の同期フォルダを指定し、macOS・Windows・Linux 間でアプリ設定・AI プリセット・スニペット・テンプレート・ショートカットを自動同期できます（**設定 → リセット・データ管理**）。
  - OS 別クラウドフォルダの自動検出、アトミック書き込み、正規化ハッシュ比較によるループ防止、デバウンス自動保存＋定期／フォーカス復帰時の自動取り込み、端末ごとのフォルダパス保持、既存 `onigiri-editor-backup` JSON との互換性、API キー既定除外を備えています。

### ダウンロード（バイナリ一覧）
- **macOS（Universal: Apple Silicon / Intel 両対応・macOS 26+ Apple Foundation Models 対応）**: `.dmg` / `.app.tar.gz`
- **Windows（x64）**: `.exe`（インストーラ） / `.msi`
- **Linux（x64）**: `.AppImage` / `.deb`
