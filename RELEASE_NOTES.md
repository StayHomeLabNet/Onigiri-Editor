Onigiri Editor `v2.1.0` delivers a comprehensive **AI Agent (Harness) refinement** across UI/UX, real-time API streaming, context management, diff review, command safety, editor-side docking, custom skills, and MCP server integration, along with reliable PDF/Print page margins and localized online manual links.

### Highlights (`v2.1.0`)
- **Refined Agent UI & Timeline**:
  - Decluttered thread header with a `⋯` overflow menu (**Simple / Power** header toggle), live **Context Usage Gauge**, collapsible consecutive read-only tool groups, 4 starter prompt cards on empty threads, live step/elapsed timer (`Step N/16`), code-block **Copy / Insert** buttons, and **"Continue (+16 steps)"** recovery.
- **Keyboard-First Composer**:
  - Inline `@` (`@file`, `@folder`, `@selection`, `@git-diff`) and `/` (built-in commands + `.onigiri/skills/*.md` skills) autocomplete (`↑`/`↓`/`Tab`/`Enter`/`Esc`), auto-growing textarea, drag-and-drop highlight, and `Enter` / `⌘+Enter` send-key toggle.
- **True API Streaming & OS Notifications**:
  - Real-time SSE / NDJSON streaming for OpenAI / Compatible APIs, Ollama, Anthropic, and Gemini with token usage tracking, plus OS desktop notifications when background turns complete or need approval.
- **Context Management (`/compact`) & Expanded Tools**:
  - Summarize & compact long conversations with `/compact` (or by clicking the context gauge), plus new `find_files`, `git_status`, `git_diff`, and SSRF-guarded `web_fetch` tools.
- **Rich Markdown Diff, Per-File / Per-Hunk Revert & Command Policy**:
  - Switch between **Unified**, **Hunks** (per-block revert), and **Rich MD** diff views in the Workbench; revert individual files in a turn; and manage **Command Allowlist / Denylist** rules (`/policy` and 1-click *"Always allow prefix"*).
- **Editor-Side Dock, `.onigiri/skills` & MCP Client**:
  - Added an **AI Agent** tab inside the Editor's right Inspector for side-by-side collaboration, workspace `.onigiri/skills/*.md` custom `/` commands, and stdio **MCP (Model Context Protocol)** server support (`/mcp`).
- **PDF / Print Margins & Online Manual Localization**:
  - Fixed page margin, paper size, and orientation handling in macOS native printing (`NSPrintInfo`) and Windows/Linux (`@page` top-level rule).
  - **Help → Online Manual** now opens the English manual (`https://stayhomelab.net/en/help/onigiri-editor/`) when the UI language is non-Japanese.

### Downloads
- **macOS (Universal: Apple Silicon & Intel, includes Apple Foundation Models support on macOS 26+)**: `.dmg` / `.app.tar.gz`
- **Windows (x64)**: `.exe` (NSIS installer) / `.msi`
- **Linux (x64)**: `.AppImage` / `.deb`

---

Onigiri Editor `v2.1.0` では、**AI エージェント（Harness）機能の総合アップデート**（UI/UX 洗練、API ストリーミング、コンテキスト管理、リッチ差分・部分復元、コマンド安全ポリシー、エディタ横ドック統合、カスタムスキル、MCP 対応）に加え、PDF / 印刷の余白反映およびオンラインマニュアルの多言語分岐を実装しました。

### 主な変更点（`v2.1.0`）
- **AI エージェント UI ＆ タイムラインの洗練**:
  - `⋯` オーバーフローメニュー（**シンプル／パワー**表示切替）、**コンテキスト使用率ゲージ**、連続する読み取り系ツール実行の自動折りたたみ、スタータープロンプトカード、ライブ経過秒数・ステップ表示（`Step N/16`）、コードブロックの「コピー / エディタへ挿入」、ステップ上限到達時の「続けて実行 (+16 ステップ)」を追加しました。
- **コンポーザーのキーボード完結化**:
  - `@`（ファイル・フォルダ・`@selection`・`@git-diff`）および `/`（組み込みコマンド＋`.onigiri/skills/*.md` スキル）のインライン補完（`↑`/`↓`/`Tab`/`Enter`/`Esc`）、入力欄の自動リサイズ、D&D ハイライト、`Enter↵` / `⌘↵` 送信切替に対応しました。
- **API ストリーミング ＆ OS デスクトップ通知**:
  - OpenAI / 互換 API・Ollama・Anthropic・Gemini の SSE / NDJSON ストリーミングとトークン計測に対応し、バックグラウンドスレッド完了・承認待ち時の OS 通知を追加しました。
- **コンテキスト圧縮（`/compact`）＆ エージェントツール拡充**:
  - `/compact`（またはゲージクリック）による会話要約圧縮と、`find_files`・`git_status`・`git_diff`・`web_fetch`（SSRF ガード付き）ツールを追加しました。
- **リッチ Markdown 差分・部分復元・コマンド許可ルール**:
  - 作業台差分タブに「ソース差分 / ブロック別（Hunk 単位復元）/ リッチ差分」切替とファイル単位復元を追加し、安全な単一コマンドの Allowlist / Denylist ルール管理（`/policy`・承認カードからのワンクリック許可）に対応しました。
- **エディタ横ドック統合・`.onigiri/skills`・MCP クライアント**:
  - エディタ右インスペクタに「AI エージェント」タブを追加し、`.onigiri/skills/*.md` のカスタムスキル読み込みと stdio **MCP サーバー**接続管理（`/mcp`）に対応しました。
- **PDF / 印刷の余白反映 ＆ 英語オンラインマニュアル対応**:
  - macOS（`NSPrintInfo`）および Windows / Linux（トップレベル `@page` 出力）でページ設定の余白・用紙サイズ・向きが正しく反映されるよう修正しました。
  - UI が日本語以外のときは英語版のオンラインマニュアル（`https://stayhomelab.net/en/help/onigiri-editor/`）を開くようにしました。

### ダウンロード（バイナリ一覧）
- **macOS（Universal: Apple Silicon / Intel 両対応・macOS 26+ Apple Foundation Models 対応）**: `.dmg` / `.app.tar.gz`
- **Windows（x64）**: `.exe`（インストーラ） / `.msi`
- **Linux（x64）**: `.AppImage` / `.deb`
