Onigiri Editor `v1.6.3` adds **Cloud Folder Auto Settings Sync** for seamless multi-OS configuration syncing across macOS, Windows, and Linux, along with reliable PDF/Print page margins and localized online manual links.

### Highlights (`v1.6.3`)
- **Cloud Folder Auto Settings Sync (Cross-OS)**:
  - Automatically sync App & Editor settings, AI presets, custom snippets, templates, and keybindings across **macOS, Windows, and Linux** via **iCloud Drive**, **Dropbox**, **OneDrive**, **Google Drive**, **Nextcloud**, or any local synced folder (**Settings → Reset & Data**).
  - Features OS-specific cloud folder auto-detection, atomic file writes, normalized hash comparison to prevent sync loops, debounced auto-push + periodic & window-focus pull, per-device folder paths, full compatibility with manual `onigiri-editor-backup` JSON files, and API keys excluded by default.
- **PDF / Print Margins & Online Manual Localization**:
  - Fixed page margin, paper size, and orientation handling in macOS native printing (`NSPrintInfo`) and Windows/Linux (`@page` top-level rule).
  - **Help → Online Manual** opens the English manual (`https://stayhomelab.net/en/help/onigiri-editor/`) when the UI language is non-Japanese.

### Downloads
- **macOS (Universal: Apple Silicon & Intel, includes Apple Foundation Models support on macOS 26+)**: `.dmg` / `.app.tar.gz`
- **Windows (x64)**: `.exe` (NSIS installer) / `.msi`
- **Linux (x64)**: `.AppImage` / `.deb`

---

Onigiri Editor `v1.6.3` では、クラウド同期フォルダ経由で macOS・Windows・Linux 間の設定を自動同期できる **クラウドフォルダ自動設定同期** を追加しました（PDF / 印刷の余白反映・オンラインマニュアル多言語分岐も同梱）。

### 主な変更点（`v1.6.3`）
- **クラウドフォルダ経由の自動設定同期（クロス OS 対応）**:
  - **iCloud Drive・Dropbox・OneDrive・Google Drive・Nextcloud** 等の同期フォルダを指定し、macOS・Windows・Linux 間でアプリ設定・AI プリセット・スニペット・テンプレート・ショートカットを自動同期できます（**設定 → リセット・データ管理**）。
  - OS 別クラウドフォルダの自動検出、アトミック書き込み、正規化ハッシュ比較によるループ防止、デバウンス自動保存＋定期／フォーカス復帰時の自動取り込み、端末ごとのフォルダパス保持、既存 `onigiri-editor-backup` JSON との互換性、API キー既定除外を備えています。
- **PDF / 印刷の余白反映 ＆ 英語オンラインマニュアル対応**:
  - macOS（`NSPrintInfo`）および Windows / Linux（トップレベル `@page` 出力）でページ設定の余白・用紙サイズ・向きが正しく反映されます。
  - UI が日本語以外のときは英語版のオンラインマニュアル（`https://stayhomelab.net/en/help/onigiri-editor/`）を開きます。

### ダウンロード（バイナリ一覧）
- **macOS（Universal: Apple Silicon / Intel 両対応・macOS 26+ Apple Foundation Models 対応）**: `.dmg` / `.app.tar.gz`
- **Windows（x64）**: `.exe`（インストーラ） / `.msi`
- **Linux（x64）**: `.AppImage` / `.deb`
