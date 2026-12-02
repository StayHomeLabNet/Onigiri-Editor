Onigiri Editor `v2.0.4` brings a comprehensive **Live Preview direct-editing upgrade** (table toolbar, link URL editor, image drag-resize handle, selection bubble menu, drop-coordinate image insertion, slash commands, and automatic TSV/CSV table paste) plus a **Tab context menu `assets` folder reveal** action.

### Highlights (`v2.0.4`)
- **Table Toolbar in Live Preview (`MarkdownTableBar`)**:
  - Displays an inline table toolbar whenever the cursor is inside a table in Live Preview (`PreviewPane`), supporting row/column insertion and deletion, column alignment (`left` / `center` / `right`), ascending/descending sort, formatting, and **Delete Table** (also added to the source editor's table bar).
- **Link URL Editing UI & Context Menu**:
  - Added an inline link editor popover (display text + URL + Unlink) when clicking Link in the Format Toolbar or Selection Bubble Menu.
  - Added **Edit Link URL...** and **Open Link in Browser** to the link right-click context menu.
- **Image Drag-Resize Handle**:
  - Drag the edge handle on images in Live Preview to resize to any arbitrary pixel width with a live width badge, plus an `Auto` width reset button.
- **Selection Bubble Menu in Live Preview**:
  - Selecting text in Live Preview displays a floating quick-format bar (Bold, Italic, Strikethrough, Inline Code, Link, Inline AI Edit, and AI Custom Buttons).
- **Drop-Coordinate Image Insertion**:
  - Dropping external image files onto Live Preview inserts them at the exact drop coordinates (`posAtCoords`) instead of the previous cursor position.
- **Slash Commands (`/`) & Automatic TSV/CSV Table Paste**:
  - Typing `/` at the start of a paragraph opens the Slash Command menu (Headings, Task List, Table, Code Block, Mermaid, Math, Callout, TOC, and Custom Snippets).
  - Pasting TSV/CSV tabular data in Live Preview automatically converts it into a Markdown table.
- **Tab Context Menu `assets` Folder Reveal**:
  - Right-clicking a file tab shows **Show `assets` in File Manager** (or your configured asset folder) when that folder exists alongside the document.

### Downloads
- **macOS (Universal: Apple Silicon & Intel, includes Apple Foundation Models support on macOS 26+)**: `.dmg` / `.app.tar.gz`
- **Windows (x64)**: `.exe` (NSIS installer) / `.msi`
- **Linux (x64)**: `.AppImage` / `.deb`

---

Onigiri Editor `v2.0.4` では、ライブプレビュー上での直接編集体験を大幅に強化する 6 つの機能改善と、タブ右クリックからの `assets` フォルダ表示機能を追加しました。

### 主な変更点（`v2.0.4`）
- **プレビュー内テーブル操作バー（`MarkdownTableBar`）**:
  - プレビューでテーブル内にカーソルを置くと操作バーが表示され、行・列の追加／削除、列揃え（左・中央・右）、昇順/降順ソート、整形、および **テーブル削除（表削除）** を行えます（ソースエディタ側のテーブルバーにも「表削除」を追加）。
- **リンク URL 編集 UI ＆ 右クリックメニュー拡張**:
  - 書式ツールバー／選択バブルメニューの「リンク」実行時に、表示テキストと URL を編集できるインラインポップオーバーを表示します。
  - リンクの右クリックメニューに **「URLを編集...」「リンクをブラウザで開く」** を追加しました。
- **画像のドラッグ・リサイズハンドル**:
  - プレビュー上の画像端をドラッグして任意のピクセル幅へ直感的にリサイズでき、幅バッジのライブ表示および `Auto` リセットボタンを備えています。
- **テキスト選択時のフローティング書式バブルメニュー**:
  - プレビューでテキストを選択すると、太字・斜体・取り消し線・インラインコード・リンク・インライン AI 編集・AI カスタムボタンをまとめたミニバーが表示されます。
- **ドロップ位置への画像挿入**:
  - プレビュー画面へ外部画像ファイルをドラッグ＆ドロップした際、カーソル位置ではなくドロップ座標の位置へ直接挿入されるようになりました。
- **スラッシュコマンド（`/`）＆ TSV/CSV 表データの自動テーブル変換**:
  - 段落先頭で `/` を入力するとスラッシュコマンドメニューが開き、Excel 等の TSV / CSV テキストを貼り付けると自動で Markdown テーブルへ変換します。
- **タブ右クリックメニューに `assets` フォルダ表示を追加**:
  - ドキュメントと同階層に `assets`（または設定済みの画像保存先）フォルダが存在する場合、タブの右クリックメニューから **「`assets` をファイルマネージャーで表示」** を実行できるようになりました。

### ダウンロード（バイナリ一覧）
- **macOS（Universal: Apple Silicon / Intel 両対応・macOS 26+ Apple Foundation Models 対応）**: `.dmg` / `.app.tar.gz`
- **Windows（x64）**: `.exe`（インストーラ） / `.msi`
- **Linux（x64）**: `.AppImage` / `.deb`
