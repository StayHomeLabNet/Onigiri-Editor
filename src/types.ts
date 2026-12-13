export type AppMode = 'simple' | 'basic' | 'advanced';
export type WorkspaceSurface = 'editor' | 'harness';
export type HarnessPermissionMode = 'plan' | 'approve-edits' | 'auto-edits' | 'full-access';
export type HarnessThreadStatus =
  | 'idle'
  | 'running'
  | 'waiting_approval'
  | 'completed'
  | 'error'
  | 'cancelled';
export type ViewLayout = 'split' | 'editor' | 'preview';
export type RightPaneMode = 'markdown' | 'browser';
export type ThemeId = 'light' | 'dark' | 'sepia' | 'midnight';
export type PreviewTheme = 'editorial' | 'github' | 'notion' | 'academic';
export type Locale = 'en' | 'ja' | 'zh-CN' | 'zh-TW' | 'ko' | 'es' | 'fr' | 'de';
export type SidebarTab = 'files' | 'outline' | 'snippets' | 'knowledge' | 'git';
export type InspectorTab = 'chat' | 'agent' | 'ai' | 'stats' | 'diff' | 'frontmatter' | 'review' | 'settings';
export type InspectorTabStyle = 'icons' | 'active-label' | 'labels';

export type SyntaxPresetId =
  | 'auto'
  | 'github'
  | 'one-dark'
  | 'dracula'
  | 'nord'
  | 'monokai'
  | 'solarized'
  | 'custom';

export interface SyntaxColorMap {
  keyword: string;
  string: string;
  number: string;
  comment: string;
  function: string;
  type: string;
  variable: string;
  operator: string;
  tag: string;
  property: string;
}

export type OeditLineCopyTrigger = 'eol-only' | 'any-empty-sel';
export type WrapMode = 'window' | 'column' | 'none';
export type TextEncodingId =
  | 'utf-8'
  | 'utf-8-bom'
  | 'shift_jis'
  | 'euc-jp'
  | 'iso-2022-jp'
  | 'utf-16le'
  | 'utf-16be';
export type AiFolderMode = 'disabled' | 'read-only' | 'read-write-approve' | 'cli-direct';

export type AiProviderId =
  | 'codex-cli'
  | 'claude-cli'
  | 'gemini-cli'
  | 'antigravity-cli'
  | 'custom-cli'
  | 'openai-api'
  | 'anthropic-api'
  | 'gemini-api'
  | 'apple-foundation-models'
  | 'ollama'
  | 'lmstudio'
  | 'openai-compat';

export interface AiCapabilities {
  codexCli: string | null;
  codexLoggedIn: boolean;
  codexModels: string[];
  codexDefaultModel: string | null;
  claudeCli: string | null;
  claudeLoggedIn: boolean;
  claudeModels: string[];
  geminiCli: string | null;
  geminiLoggedIn: boolean;
  geminiModels: string[];
  antigravityCli: string | null;
  antigravityLoggedIn: boolean;
  antigravityModels: string[];
  antigravityDefaultModel: string | null;
  antigravityApp: boolean;
  ollamaInstalled: boolean;
  ollamaRunning: boolean;
  ollamaModels: string[];
  lmstudioInstalled: boolean;
  lmstudioRunning: boolean;
  lmstudioModels: string[];
  appleFoundationModelsSupported?: boolean;
  appleFoundationModelsAvailable?: boolean;
  appleFoundationModelsStatus?: string | null;
  nodeInstalled?: boolean;
  homebrewInstalled?: boolean;
}

export interface AiProviderConfig {
  provider: AiProviderId;
  model: string;
  models?: Partial<Record<AiProviderId, string>>;
  apiKeys: Partial<Record<AiProviderId, string>>;
  baseUrls: Partial<Record<AiProviderId, string>>;
  customCliCmd: string;
  includeDocContext: boolean;
  includeFolderContext: boolean;
}

export interface ChatMessageCliChange {
  path: string;
  status: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  timestamp: number;
  error?: boolean;
  cliChanges?: {
    files: ChatMessageCliChange[];
    rolledBack?: boolean;
  };
}

export type SnapshotKind = 'manual' | 'auto' | 'ai-before' | 'save-backup';

export interface Snapshot {
  id: string;
  label: string;
  content: string;
  timestamp: number;
  kind?: SnapshotKind;
}

export interface DocumentTab {
  id: string;
  title: string;
  filePath?: string;
  content: string;
  savedContent: string;
  eol?: '\n' | '\r\n';
  savedEol?: '\n' | '\r\n';
  encoding?: TextEncodingId;
  savedEncoding?: TextEncodingId;
  languageOverride?: string | null;
  pinned?: boolean;
  dirty: boolean;
  cursorLine: number;
  cursorCol: number;
  scrollTop?: number;
  foldedLines?: number[];
  bookmarks?: number[];
  snapshots: Snapshot[];
  updatedAt: number;
  diskModifiedMs?: number;
  externalStatus?: 'modified' | 'deleted' | null;
  externalContent?: string;
}

export interface FileSyncInfo {
  path: string;
  exists: boolean;
  modifiedMs: number;
  size: number;
}

export interface HeadingItem {
  level: number;
  text: string;
  line: number;
  id: string;
}

export interface WorkspaceEntry {
  name: string;
  path: string;
  relativePath: string;
  isDir: boolean;
  size: number;
  modifiedMs: number;
}

export interface SearchMatch {
  path: string;
  relativePath: string;
  name: string;
  line: number;
  snippet: string;
}

export interface WorkspaceGrepLineMatch {
  line: number;
  col: number;
  matchText: string;
  snippet: string;
}

export interface WorkspaceGrepFile {
  path: string;
  relativePath: string;
  name: string;
  totalMatches: number;
  matches: WorkspaceGrepLineMatch[];
}

export interface WorkspaceGrepResult {
  files: WorkspaceGrepFile[];
  totalFiles: number;
  totalMatches: number;
  truncated: boolean;
}

export interface WorkspaceNoteLinkRef {
  target: string;
  kind: 'wiki' | 'md';
  line: number;
  snippet: string;
}

export interface WorkspaceNoteTagRef {
  tag: string;
  line: number;
}

export interface WorkspaceNoteIndexEntry {
  path: string;
  relativePath: string;
  name: string;
  title: string;
  tags: WorkspaceNoteTagRef[];
  outgoingLinks: WorkspaceNoteLinkRef[];
}

export interface BacklinkMatch {
  sourcePath: string;
  sourceRelativePath: string;
  sourceName: string;
  sourceTitle: string;
  line: number;
  snippet: string;
  kind: 'wiki' | 'md';
}

export interface FetchedUrlContent {
  finalUrl: string;
  status: number;
  contentType: string;
  html: string;
}

export interface DocumentTemplate {
  id: string;
  title: string;
  titleJa?: string;
  description: string;
  descriptionJa?: string;
  fileNamePattern: string;
  content: string;
  isBuiltin?: boolean;
}

export interface EditorSettings {
  fontSize: number;
  editorZoom: number;
  lineHeight: number;
  previewWidth: number;
  editorFont: 'mono' | 'sans';
  previewTheme: PreviewTheme;
  lineNumbers: boolean;
  wordWrap: boolean;
  wrapMode: WrapMode;
  wrapColumn: number;
  showRuler: boolean;
  showNewlineSymbols: boolean;
  showWhitespaceSymbols: boolean;
  bracketMatchingEnabled: boolean;
  codeFoldingEnabled: boolean;
  highlightSelectionMatches: boolean;
  autoCloseBrackets: boolean;
  showStatusBar: boolean;
  defaultNewFileEncoding: TextEncodingId;
  defaultNewFileEol: '\n' | '\r\n';
  syncScroll: boolean;
  typewriterMode: boolean;
  focusMode: boolean;
  smartPasteHtml: boolean;
  imageAssetFolder: string;
  dailyNotesFolder: string;
  showFrontmatterCard: boolean;
  wordGoal: number;
  customCss: string;
  activeLineSyncHighlight: boolean;
  previewSelectionSyncHighlight?: boolean;
  oeditLineCopyEnabled: boolean;
  oeditLineCopyTrigger: OeditLineCopyTrigger;
  oeditLineCopyIncludeNewline: boolean;
  syntaxPreset: SyntaxPresetId;
  customSyntaxColors: SyntaxColorMap;
  aiFolderMode: AiFolderMode;
  builtinBrowserEnabled: boolean;
  builtinBrowserDefaultUrl: string;
  externalBrowserPreviewEnabled: boolean;
  externalBrowserPort: number;
  externalBrowserAllowLan: boolean;
  projectServerAllowLan: boolean;
  restoreSessionEnabled: boolean;
  autoSaveEnabled: boolean;
  showTopBar: boolean;
  hideTopBarInSimpleMode: boolean;
  showFormatToolbar: boolean;
  showFormatToolbarInSimpleMode: boolean;
  autoTitleOnUrlPaste?: boolean;
  embedImagesOnHtmlExport?: boolean;
  inspectorTabStyle?: InspectorTabStyle;
  checkUpdatesOnStartup?: boolean;
  updateCheckIntervalHours?: number;
  autoUpdateEnabled?: boolean;
  updateAvailableBehavior?: UpdateAvailableBehavior;
  skippedUpdateVersion?: string;
  aiCustomButtons?: AiCustomButton[];
  selectionBubbleMenuEnabled?: boolean;
  aiGhostTextEnabled?: boolean;
  aiGhostTextDelayMs?: number;
  markdownTableBarEnabled?: boolean;
  dataPreviewCellCopyEnabled?: boolean;
  exportPageSettings?: ExportPageSettings;
  scratchpadEnabled?: boolean;
  globalHotkeyEnabled?: boolean;
  globalHotkeyShortcut?: string;
  integratedTerminalEnabled?: boolean;
  customTooltipsEnabled?: boolean;
  previewSingleLineBreak?: boolean;
  autoSnapshotEnabled?: boolean;
  autoSnapshotIntervalSec?: number;
  markdownCompatCheckEnabled?: boolean;
  markdownCompatTarget?: MarkdownCompatTarget;
  imageOptimizeOnPasteEnabled?: boolean;
  imageMaxWidth?: number;
  imageQuality?: number;
  imageAutoOrganizeNames?: boolean;
  imageKeepOriginal?: boolean;
  aiSendPreviewEnabled?: boolean;
  aiAutoRedactSecrets?: boolean;
  aiProjectRulesEnabled?: boolean;
  aiCliDirectCheckpointEnabled?: boolean;
  aiAuditLogEnabled?: boolean;
  aiMemoryEnabled?: boolean;
  aiNoteSuggestEnabled?: boolean;
  showAllWorkspaceFiles?: boolean;
  novelToolsEnabled?: boolean;
  verticalWritingMode?: boolean;
  printUnit?: PrintMeasurementUnit;
}

export type PrintMeasurementUnit = 'auto' | 'mm' | 'in';

export type ImageAlignOption = '' | 'left' | 'center' | 'right' | 'left-block' | 'right-block';

export interface ImageInsertOptions {
  width?: string;
  align?: ImageAlignOption;
}

export type MarkdownCompatTarget =
  | 'github'
  | 'commonmark'
  | 'onigiri'
  | 'narou'
  | 'kakuyomu'
  | 'aozora';

export type ExportPaperSize = 'A4' | 'Letter' | 'B5';
export type ExportOrientation = 'portrait' | 'landscape';
export type ExportMarginPreset = 'narrow' | 'normal' | 'wide';
export type ExportDesignTheme = 'modern' | 'business' | 'academic';

export interface ExportPageSettings {
  paperSize: ExportPaperSize;
  orientation: ExportOrientation;
  margin: ExportMarginPreset;
  customMargins: boolean;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
  designTheme: ExportDesignTheme;
  contentScale: number;
  bodyFontSize: number;
  bodyLineHeight: number;
  contentMaxWidth: number;
  showPageNumbers: boolean;
  headerText: string;
  footerText: string;
}

export type AiCustomButtonIconId =
  | 'languages'
  | 'sparkles'
  | 'wand'
  | 'spellcheck'
  | 'file-text'
  | 'align-left'
  | 'bot'
  | 'zap'
  | 'lightbulb'
  | 'pen-line'
  | 'check-check'
  | 'list-checks'
  | 'code'
  | 'message-square'
  | 'book-open'
  | 'refresh-cw'
  | 'scissors'
  | 'tags'
  | 'mail'
  | 'brain'
  | 'globe'
  | 'file-search'
  | 'smile'
  | 'terminal';

export interface AiCustomSubmenuItem {
  id: string;
  name: string;
  icon: AiCustomButtonIconId;
  prompt: string;
  copyToClipboard: boolean;
  replaceContent: boolean;
  aiProvider?: AiProviderId;
  aiModel?: string;
}

export interface AiCustomButton {
  id: string;
  name: string;
  icon: AiCustomButtonIconId;
  prompt: string;
  copyToClipboard: boolean;
  replaceContent: boolean;
  aiProvider?: AiProviderId;
  aiModel?: string;
  submenuEnabled?: boolean;
  submenuItems?: AiCustomSubmenuItem[];
}

export type UpdateAvailableBehavior = 'banner' | 'modal' | 'badge-only' | 'auto-install';

export interface DocumentStats {
  chars: number;
  charsNoSpaces: number;
  words: number;
  lines: number;
  paragraphs: number;
  readingMinutes: number;
  estimatedTokens: number;
  headings: number;
  codeBlocks: number;
  tables: number;
  links: number;
  manuscriptPages400: number;
  manuscriptLines20: number;
  novelBodyChars: number;
  dialogueRatioPercent: number;
}

export type NovelPlotAct = 'ki' | 'sho' | 'ten' | 'ketsu' | 'scene';
export type NovelPlotStatus = 'idea' | 'drafting' | 'revising' | 'done';

export interface NovelPlotCard {
  id: string;
  title: string;
  act: NovelPlotAct;
  status: NovelPlotStatus;
  pov: string;
  setting: string;
  targetChars: number;
  summary: string;
  notes: string;
}

export interface NovelCharacter {
  id: string;
  name: string;
  reading: string;
  role: string;
  ageOrAffiliation: string;
  firstPerson: string;
  secondPerson: string;
  speechStyle: string;
  personality: string;
  goalOrSecret: string;
  notes: string;
}

export interface NovelRelationship {
  id: string;
  fromId: string;
  toId: string;
  label: string;
  bidirectional?: boolean;
  style?: 'solid' | 'dashed' | 'thick';
}

export interface NovelProjectData {
  version: 1;
  title: string;
  logline: string;
  plotCards: NovelPlotCard[];
  characters: NovelCharacter[];
  relationships: NovelRelationship[];
  updatedAt: number;
}

export type NovelConvertTarget = 'narou' | 'kakuyomu' | 'aozora' | 'plain';

export interface NovelTypesetOptions {
  indentParagraphs: boolean;
  keepDialogueUnindented: boolean;
  normalizeEllipsisAndDash: boolean;
  spaceAfterExclamationQuestion: boolean;
  stripPeriodBeforeCloseQuote: boolean;
}

export interface AiCleanOptions {
  removeZeroWidth: boolean;
  trimTrailingSpaces: boolean;
  collapseBlankLines: boolean;
  formatTables: boolean;
  normalizeBullets: boolean;
  fixHeadingSpacing: boolean;
  normalizeQuotes: boolean;
}

export type ProjectKind =
  | 'laravel'
  | 'wordpress'
  | 'docker'
  | 'vitepress'
  | 'docusaurus'
  | 'mkdocs'
  | 'hugo'
  | 'jekyll'
  | 'django'
  | 'fastapi'
  | 'flask'
  | 'streamlit'
  | 'python'
  | 'vite'
  | 'next'
  | 'astro'
  | 'nuxt'
  | 'sveltekit'
  | 'cra'
  | 'node'
  | 'php'
  | 'static'
  | 'none';

export interface ProjectDiagnostic {
  id: string;
  severity: 'error' | 'warning' | 'info';
  titleJa: string;
  titleEn: string;
  descriptionJa: string;
  descriptionEn: string;
  commandPreview: string | null;
  inAppAction: string | null;
  actionTarget: string | null;
  inAppLabelJa: string | null;
  inAppLabelEn: string | null;
  terminalCommand: string | null;
  docsUrl: string | null;
}

export interface ProjectSetupProgress {
  rootPath: string;
  action: string;
  running: boolean;
  line: string | null;
  done: boolean;
  ok: boolean | null;
  message: string | null;
}

export interface ProjectSetupResult {
  ok: boolean;
  message: string;
  output: string[];
}

export interface ProjectTarget {
  rootPath: string;
  label: string;
  relativePath: string;
  kind: ProjectKind;
  devScript: string | null;
  scripts: string[];
  defaultUrl: string | null;
}

export interface ProjectInfo {
  rootPath: string;
  name: string;
  kind: ProjectKind;
  packageManager: string | null;
  devScript: string | null;
  scripts: string[];
  defaultUrl: string | null;
  devCommandLabel: string | null;
  hasDist: boolean;
  distIndexPath: string | null;
  entryHtmlPath: string | null;
  alreadyRunning?: boolean;
  diagnostics?: ProjectDiagnostic[];
  targets?: ProjectTarget[];
}

export interface RunningProjectTarget {
  rootPath: string;
  name: string;
  kind: string;
  url: string | null;
  commandLabel: string | null;
  starting: boolean;
  logs?: string[];
  errorCount?: number;
}

export interface ProjectServerStatus {
  running: boolean;
  starting: boolean;
  external?: boolean;
  allowLan?: boolean;
  lanUrls?: string[];
  rootPath: string | null;
  kind: string | null;
  url: string | null;
  commandLabel: string | null;
  requestedPort?: number | null;
  requestedScript?: string | null;
  logs: string[];
  error: string | null;
  runningTargets?: RunningProjectTarget[];
}

export interface GitStatusResult {
  isRepo: boolean;
  branch: string | null;
  entries: Record<string, string>;
}

export interface GitHeadFileResult {
  existsInHead: boolean;
  content: string;
  branch: string | null;
}

export interface InlineAiPresetItem {
  id: string;
  label: string;
  prompt: string;
  isBuiltin?: boolean;
}

export interface ReviewFinding {
  id: string;
  line: number;
  severity: 'error' | 'warning' | 'info';
  category: 'link' | 'consistency' | 'structure' | 'typo' | 'ai';
  title: string;
  detail: string;
  original?: string;
  replacement?: string;
}

export interface ClearAppCacheResult {
  removedFiles: number;
  removedBytes: number;
}

export interface SettingsResetSelection {
  editorSettings: boolean;
  appearanceAndMode: boolean;
  locale: boolean;
  aiConfigAndClean: boolean;
  inlineAiPresets: boolean;
  windowState: boolean;
}

export interface UserDataClearSelection {
  sessions: boolean;
  recentHistory: boolean;
  aiThreads: boolean;
  searchAndMacros: boolean;
  customSnippetsAndTemplates: boolean;
  appCaches: boolean;
}

export interface StoredDataSummary {
  workspaceSessionCount: number;
  recentFileCount: number;
  recentFolderCount: number;
  aiThreadCount: number;
  customSnippetCount: number;
  customTemplateCount: number;
  macroStepCount: number;
  dirtyTabCount: number;
}

export interface UnusedAssetEntry {
  path: string;
  relativePath: string;
  name: string;
  size: number;
  modifiedMs: number;
}

export interface GitWorkingFile {
  path: string;
  relativePath: string;
  indexStatus: string;
  worktreeStatus: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
}

export interface GitCommitSummary {
  hash: string;
  message: string;
  author: string;
  date: string;
}

export interface GitPanelState {
  isRepo: boolean;
  branch: string | null;
  ahead: number;
  behind: number;
  hasRemote: boolean;
  files: GitWorkingFile[];
  recentCommits: GitCommitSummary[];
}

export interface EditorConfigFileEntry {
  dir: string;
  content: string;
}

export interface ProjectConfigBundle {
  onigiriJson: string | null;
  onigiriJsonPath: string | null;
  editorconfigs: EditorConfigFileEntry[];
}

export interface ImageAssetPayload {
  unchanged: boolean;
  modifiedMs: number;
  dataUrl: string | null;
  byteLen: number;
}

export interface MigrateTempImagesResult {
  content: string;
  migratedCount: number;
  migratedFiles: string[];
}

export interface AppUpdateAsset {
  name: string;
  downloadUrl: string;
  size: number;
  platform: 'macos' | 'windows' | 'linux' | 'other' | string;
  kind: 'dmg' | 'app-archive' | 'exe' | 'msi' | 'appimage' | 'deb' | 'other' | string;
  digest?: string | null;
}

export interface AppUpdateTrack {
  major: number;
  channelLabel: string;
  latestVersion: string;
  hasUpdate: boolean;
  isCurrentMajor: boolean;
  isMajorUpgrade: boolean;
  releaseUrl: string;
  releaseName: string;
  publishedAt: string | null;
  notes: string;
  downloadUrl: string | null;
  autoUpdateUrl?: string | null;
  canInPlaceUpdate?: boolean;
  assets?: AppUpdateAsset[];
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  releaseName: string;
  publishedAt: string | null;
  notes: string;
  downloadUrl: string | null;
  autoUpdateUrl?: string | null;
  canInPlaceUpdate?: boolean;
  assets?: AppUpdateAsset[];
  tracks?: AppUpdateTrack[];
  checkedAtMs?: number;
  etag?: string | null;
  notModified?: boolean;
}

export interface AppUpdateProgressEvent {
  phase: 'downloading' | 'verifying' | 'extracting' | 'ready' | 'installing' | 'cancelled' | 'error' | string;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  filePath: string | null;
  message: string;
}

export interface AppUpdateDownloadResult {
  filePath: string;
  fileName: string;
  bytes: number;
  canAutoApply: boolean;
  sha256?: string;
  verified?: boolean;
}

export interface HarnessThread {
  id: string;
  title: string;
  workspaceRoot: string;
  worktreePath?: string | null;
  branch?: string | null;
  provider: AiProviderId | string;
  model: string;
  permissionMode: HarnessPermissionMode;
  providerSessionId?: string | null;
  status: HarnessThreadStatus;
  unread: boolean;
  pinned?: boolean;
  settled?: boolean;
  archived?: boolean;
  snoozedUntil?: number | null;
  parentThreadId?: string | null;
  prUrls?: string[];
  issueUrls?: string[];
  createdAt: number;
  updatedAt: number;
  turnCount: number;
  inputTokens?: number;
  outputTokens?: number;
  lastDurationMs?: number;
  currentStep?: number;
  maxSteps?: number;
}

export interface HarnessCommandPolicy {
  allowPrefixes: string[];
  denyPatterns: string[];
}

export interface HarnessSkillItem {
  id: string;
  command: string;
  name: string;
  description: string;
  prompt: string;
  sourcePath: string;
}

export interface HarnessMcpServerConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  enabled: boolean;
}

export interface HarnessMcpToolInfo {
  serverId: string;
  serverName: string;
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

export interface HarnessWorktreeInfo {
  path: string;
  branch?: string | null;
  headSha?: string | null;
  isMain: boolean;
}

export interface HarnessQueuedMessage {
  id: string;
  text: string;
  contextFiles: string[];
  images: Array<{ path: string; name: string; mimeType: string; base64: string }>;
  freshContext?: boolean;
  createdAt: number;
}

export interface HarnessScheduledTask {
  id: string;
  title: string;
  prompt: string;
  workspaceRoot: string;
  threadId?: string | null;
  scheduleType: 'interval' | 'fixed_time' | 'once' | string;
  everyMs?: number | null;
  timeOfDay?: string | null;
  runAt?: number | null;
  enabled: boolean;
  lastRunAt?: number | null;
  nextRunAt?: number | null;
  createdAt: number;
}

export interface TurnChangedFile {
  path: string;
  relativePath: string;
  status: 'added' | 'modified' | 'deleted' | string;
  additions: number;
  deletions: number;
  unifiedDiff: string;
}

export type HarnessTimelineEntry =
  | {
      kind: 'user_message';
      id: string;
      turnId: string;
      content: string;
      contextFiles: string[];
      imagesCount: number;
      timestamp: number;
    }
  | {
      kind: 'assistant_message';
      id: string;
      turnId: string;
      content: string;
      model?: string | null;
      streaming: boolean;
      inputTokens?: number;
      outputTokens?: number;
      durationMs?: number;
      timestamp: number;
    }
  | {
      kind: 'thinking';
      id: string;
      turnId: string;
      content: string;
      streaming: boolean;
      timestamp: number;
    }
  | {
      kind: 'tool_call';
      id: string;
      turnId: string;
      toolName: string;
      summary: string;
      argsPreview: string;
      status: 'running' | 'done' | 'failed' | 'rejected' | string;
      outputPreview?: string | null;
      targetPath?: string | null;
      timestamp: number;
    }
  | {
      kind: 'plan_card';
      id: string;
      turnId: string;
      summary: string;
      steps: string[];
      rawPlan: string;
      executed: boolean;
      timestamp: number;
    }
  | {
      kind: 'turn_diff';
      id: string;
      turnId: string;
      snapshotId: string;
      files: TurnChangedFile[];
      reverted: boolean;
      accepted: boolean;
      dirtyConflicts: string[];
      timestamp: number;
    }
  | {
      kind: 'approval_request';
      id: string;
      turnId: string;
      approvalId: string;
      toolName: string;
      summary: string;
      targetPath?: string | null;
      command?: string | null;
      diffPreview?: string | null;
      decision?: 'allow' | 'allow_session' | 'deny' | string | null;
      isDirtyConflict: boolean;
      timestamp: number;
    }
  | {
      kind: 'question_request';
      id: string;
      turnId: string;
      questionId: string;
      question: string;
      options: string[];
      multiSelect: boolean;
      answer?: string | null;
      timestamp: number;
    }
  | {
      kind: 'delegated_task';
      id: string;
      turnId: string;
      childThreadId: string;
      title: string;
      role?: string | null;
      isolation: string;
      status: string;
      summary?: string | null;
      timestamp: number;
    }
  | {
      kind: 'notice';
      id: string;
      turnId: string;
      level: 'info' | 'warning' | 'error' | string;
      message: string;
      stepLimitReached?: boolean;
      timestamp: number;
    };

export interface HarnessStorageSummary {
  threadCount: number;
  totalBytes: number;
}

export type HarnessEventPayload =
  | { type: 'thread_updated'; thread: HarnessThread }
  | { type: 'threads_changed'; threads: HarnessThread[] }
  | { type: 'entry_upserted'; threadId: string; entry: HarnessTimelineEntry }
  | {
      type: 'workspace_files_changed';
      threadId: string;
      workspaceRoot: string;
      paths: string[];
    };
