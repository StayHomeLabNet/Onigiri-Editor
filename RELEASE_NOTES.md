Onigiri Editor `v2.0.2` introduces a full **Novelist & Creative Writing Studio (`小説執筆スタジオ`)** with vertical writing preview, furigana ruby & bouten emphasis, 400-character manuscript sheet calculation, plot cards, character relationship diagrams, and web novel platform formatters alongside the v2 **AI Agent** workspace.

### Highlights (`v2.0.2`)
- **Vertical Writing Preview (`縦書きプレビュー`)**:
  - Toggle authentic Japanese vertical Mincho layout (`writing-mode: vertical-rl`) from the Format Toolbar, TopBar Tools menu, Command Palette, or Settings, with vertical mouse-wheel-to-horizontal scrolling, editor scroll sync, and standalone vertical HTML export.
- **Furigana Ruby & Bouten Emphasis (`ルビ・傍点`)**:
  - Supports `｜漢字《かんじ》`, `|漢字《かんじ》`, automatic Kanji-run `漢字《かんじ》`, `|漢字(かんじ)`, `<ruby>`, and `《《bouten》》` sesame emphasis dots with lossless bidirectional TipTap visual editing and click-to-edit popovers.
- **400-Character Manuscript Sheet Calculation & Dialogue Ratio**:
  - Real-time `20×20` grid manuscript sheet count (`400字詰め原稿用紙換算`), pure body character count excluding ruby readings & Markdown syntax, and dialogue percentage (`セリフ率 %`) in the StatusBar and Inspector Stats tab.
- **Japanese Novel Typesetting Auto-Formatter & Web Novel Compatibility / Export**:
  - One-click commercial & literary-prize typesetting formatter (narrative fullwidth indent, unindented dialogue, even `……` / `――` pairs, fullwidth space after `！` / `？`, period cleanup before closing quotes) plus compatibility checks and 1-click format conversion for **Narou (`小説家になろう`)**, **Kakuyomu (`カクヨム`)**, and **Aozora Bunko (`青空文庫`)**.
- **Plot Cards & Character Relationship Diagram Modal**:
  - Manage Ki-Sho-Ten-Ketsu / chapter plot cards, character profiles (pronouns & speech style), live **Mermaid relationship diagrams**, `[[Character]].md` WikiLink notes, **AI Character Voice consistency prompts**, and built-in Novel templates.

### Downloads
- **macOS (Universal: Apple Silicon & Intel, includes Apple Foundation Models support on macOS 26+)**: `.dmg` / `.app.tar.gz`
- **Windows (x64)**: `.exe` (NSIS installer) / `.msi`
- **Linux (x64)**: `.AppImage` / `.deb`

---

Onigiri Editor `v2.0.2` では、従来の **AI エージェント** 作業空間に加え、小説家・作家向けの **「小説執筆スタジオ」** 機能一式（縦書きプレビュー、ルビ・傍点、400字詰め原稿用紙換算、プロット＆人物相関図、公募組版整形、小説投稿サイト変換）を新たに搭載しました。

### 主な変更点（`v2.0.2`）
- **縦書き表示 / 縦書きライブプレビュー**:
  - 書式ツールバー・上部レンチメニュー・コマンドパレット・設定からワンクリックで明朝体の縦組みプレビュー（`writing-mode: vertical-rl`）へ切替可能。マウスホイールの横スクロール連動、エディタとのスクロール同期、縦書き HTML エクスポートに対応しました。
- **ルビ（ふりがな）＆ 傍点（圏点）入力補助・双方向プレビュー**:
  - `｜漢字《かんじ》`・`|漢字《かんじ》`・自動漢字ルビ `漢字《かんじ》`・丸括弧ルビ・HTML `<ruby>`、および **傍点 `《《強調》》` / 青空文庫傍点注記** に対応。ビジュアルプレビュー上でのクリック編集と双方向 Markdown ラウンドトリップを両立しています。
- **400字詰め原稿用紙換算 ＆ セリフ率（会話文比率）カウント**:
  - 20字×20行の実組み行数による **400字詰め原稿用紙枚数**、ルビ読みや記号を除いた **小説実文字数**、および `「…」` / `『…』` の **セリフ率（`%`）** をステータスバーと統計パネルに表示します。
- **公募・商業出版向け組版一括整形 ＆ 小説投稿サイト互換チェック・書式変換**:
  - 地の文の行頭全角字下げ・会話行の行頭空白除去・`……`／`――` 偶数化・`！？` 直後の全角アキ・閉じ括弧前の句点除去を一括整形。さらに **小説家になろう・カクヨム・青空文庫** 向けの互換性診断とワンクリック書式変換＆コピー機能を搭載しました。
- **プロットカード（起承転結）＆ 登場人物相関図の専用フォーム**:
  - 章・シーン別の目標文字数（原稿用紙枚数換算付き）管理、登場人物のふりがな・一人称・二人称・口調設定、リアルタイム **Mermaid 相関図プレビュー＆本文挿入**、`[[人物名]].md` ノート生成、**AI 口調維持プロンプト出力**、小説用組み込みテンプレート2種を追加しました。

### ダウンロード（バイナリ一覧）
- **macOS（Universal: Apple Silicon / Intel 両対応・macOS 26+ Apple Foundation Models 対応）**: `.dmg` / `.app.tar.gz`
- **Windows（x64）**: `.exe`（インストーラ） / `.msi`
- **Linux（x64）**: `.AppImage` / `.deb`
