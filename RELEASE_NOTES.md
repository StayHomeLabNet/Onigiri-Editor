Onigiri Editor `v1.5.7` upgrades the Advanced Mode **Integrated Terminal** to a full **`portable-pty` + `xterm.js`** interactive terminal with multi-tab, split panes, session persistence, and deep editor/AI integration, alongside **Recent Folders & Files Pinning and Context Menus**.

### Highlights (`v1.5.7`)
- **Full PTY Integrated Terminal (`portable-pty` + `xterm.js`)**:
  - **Real Interactive Shell**: Supports interactive CLIs (`vim`, `less`, `npm init`, `claude`, `codex`, etc.), ANSI 256-color/truecolor, login shell PATH inheritance (`-l -i` on macOS/Linux), and Windows Shift_JIS/CP932 fallback.
  - **Multi-Tab, Split Panes & Session Persistence**: Open multiple tabs, double-click to rename, select shell profiles (`zsh`, `bash`, `sh`, `PowerShell`, `cmd`, `Git Bash`, `WSL`), split side-by-side with a draggable divider, and keep running sessions alive when hiding the drawer or entering Zen Mode.
  - **Editor & AI Integration**: Real-time `cwd` tracking via OSC 7, clickable `file:line` jump links, drag-and-drop quoted paths, **`▶ Run`** button on Markdown shell code blocks, **Open in Integrated Terminal** in Sidebar folder/file context menus, Quick Scripts with `pnpm`/`yarn`/`bun`/`npm` auto-detection, exit-status badges + `Enter` to restart, font-size controls (`⌘+`/`⌘-`/`⌘0`), search (`⌘F`), shortcuts (`⌘K`/`⌘T`/`⌘W`/`⌘Shift+[`/`]`), and 1-click **Ask AI** prompt insertion into AI Chat.
- **Recent Folders & Files Pinning / Context Menu**:
  - Added a right-side **Pin / Unpin** icon button to every item in **Recent Folders** and **Recent Files** (pinned items stay at the top even after **Clear History**).
  - Added a right-click context menu on recent items with **Open**, **Pin / Unpin**, **Copy Path**, **Reveal in File Manager**, **Open in Integrated Terminal** (folders), and **Remove from History**.

### Downloads
- **macOS (Universal: Apple Silicon & Intel, includes Apple Foundation Models support on macOS 26+)**: `.dmg` / `.app.tar.gz`
- **Windows (x64)**: `.exe` (NSIS installer) / `.msi`
- **Linux (x64)**: `.AppImage` / `.deb`

---

Onigiri Editor `v1.5.7` では、拡張モードの統合ターミナルを **`portable-pty` + `xterm.js`** ベースのフルインタラクティブ PTY ターミナルへ刷新し、マルチタブ・分割ペイン・セッション維持・エディタ/AI 連携を大幅に強化しました。あわせて、**最近開いたフォルダ・ファイルのピン留め＆右クリックメニュー**も搭載しています。

### 主な変更点（`v1.5.7`）
- **本格 PTY 統合ターミナル（`portable-pty` + `xterm.js`）**:
  - **フルインタラクティブシェル対応**: `vim`・`less`・`npm init`・各種 CLI などの対話操作、ANSI 256色 / Truecolor、macOS/Linux ログインシェル起動（`-l -i`）による PATH 引き継ぎ、Windows Shift_JIS/CP932 フォールバックに対応しました。
  - **マルチタブ・分割ペイン・セッション維持**: 複数タブ管理（ダブルクリックでタブリネーム）、シェルプロファイル選択（`zsh` / `bash` / `sh` / `PowerShell` / `cmd` / `Git Bash` / `WSL`）、境界ドラッグで比率調整できる左右分割、ドロワーを閉じた状態や集中（Zen）モード切替時でもセッションを維持する非表示保持に対応しました。
  - **エディタ＆AI 連携**: OSC 7 によるリアルタイム `cwd` 追従、出力内 `file:line` クリックジャンプ、ファイル/パスのクォート D&D 貼り付け、Markdown コードブロックの **▶ Run** 直接実行、サイドバー右クリックの **統合ターミナルで開く**、`pnpm`/`yarn`/`bun`/`npm` 自動判別付き Quick Scripts、終了コードバッジ＋`Enter` 再起動、文字サイズ調整（`⌘+`/`⌘-`/`⌘0`）、検索（`⌘F`）、ショートカット（`⌘K`/`⌘T`/`⌘W`/`⌘Shift+[`/`]`）、および AI チャット入力欄への直接「AIで解析」連携を搭載しました。
- **最近開いたフォルダ・ファイルのピン留め＆右クリックメニュー**:
  - 「最近開いたフォルダ」「最近開いたファイル」の各行右端に **ピン留め／解除** アイコンを追加しました（ピン留め項目は上部に固定され、「履歴をクリア」を実行しても残ります）。
  - 右クリックメニューから **開く**・**ピン留め / 解除**・**絶対パスをコピー**・**ファイルマネージャーで表示**・**統合ターミナルで開く**（フォルダ）・**履歴から個別削除** を実行できます。

### ダウンロード（バイナリ一覧）
- **macOS（Universal: Apple Silicon / Intel 両対応・macOS 26+ Apple Foundation Models 対応）**: `.dmg` / `.app.tar.gz`
- **Windows（x64）**: `.exe`（インストーラ） / `.msi`
- **Linux（x64）**: `.AppImage` / `.deb`
