import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  AtSign,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  Edit3,
  FileCode2,
  Image as ImageIcon,
  KeyRound,
  Paperclip,
  RotateCcw,
  Search,
  Send,
  Shield,
  Sparkles,
  Square,
  Star,
  Terminal,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { Translations } from '../../i18n/types';
import type {
  AiCapabilities,
  AiProviderConfig,
  AiProviderId,
  HarnessPermissionMode,
  HarnessQueuedMessage,
  HarnessSkillItem,
  Locale,
  WorkspaceEntry,
} from '../../types';
import { formatShortcut } from '../../utils/platform';

export interface AttachedImageItem {
  path: string;
  name: string;
  mimeType: string;
  base64: string;
}

interface HarnessComposerProps {
  t: Translations;
  locale?: Locale;
  disabled: boolean;
  isRunning: boolean;
  provider: string;
  model: string;
  permissionMode: HarnessPermissionMode;
  aiConfig: AiProviderConfig;
  capabilities: AiCapabilities | null;
  workspaceEntries?: WorkspaceEntry[];
  activeEditorFilePath?: string | null;
  activeEditorFileTitle?: string;
  activeEditorSelection?: string;
  skills?: HarnessSkillItem[];
  initialDraft?: string;
  queuedMessages?: HarnessQueuedMessage[];
  onClearInitialDraft?: () => void;
  onSelectProviderAndModel: (provider: AiProviderId, model: string) => void;
  onChangePermissionMode: (mode: HarnessPermissionMode) => void;
  onSend: (
    content: string,
    contextFiles: string[],
    opts?: {
      images?: AttachedImageItem[];
      freshContext?: boolean;
      mode?: 'auto' | 'queue' | 'steer';
    }
  ) => void;
  onStop: () => void;
  onEditQueued?: (itemId: string, newText: string) => void;
  onCancelQueued?: (itemId: string) => void;
  onReorderQueued?: (itemId: string, direction: 'up' | 'down') => void;
  onPromoteQueuedToSteer?: (itemId: string) => void;
  onSlashAction?: (
    action: 'fork' | 'worktree' | 'delegate' | 'schedule' | 'compact' | 'export' | 'policy' | 'mcp'
  ) => void;
}

interface ProviderMeta {
  id: AiProviderId;
  shortLabel: string;
  label: string;
  badge: string;
  kind: 'cli' | 'api' | 'local';
  defaultModels: string[];
}

const PROVIDERS: ProviderMeta[] = [
  {
    id: 'claude-cli',
    shortLabel: 'Claude',
    label: 'Claude Code (CLI)',
    badge: 'CL',
    kind: 'cli',
    defaultModels: ['sonnet', 'opus', 'haiku', 'claude-sonnet-4-5', 'claude-opus-4-1'],
  },
  {
    id: 'codex-cli',
    shortLabel: 'Codex',
    label: 'Codex (CLI)',
    badge: 'CX',
    kind: 'cli',
    defaultModels: ['gpt-5.4', 'gpt-5.3-codex', 'o4-mini', 'o3'],
  },
  {
    id: 'gemini-cli',
    shortLabel: 'Gemini CLI',
    label: 'Gemini CLI',
    badge: 'GM',
    kind: 'cli',
    defaultModels: ['auto', 'gemini-2.5-pro', 'gemini-2.5-flash'],
  },
  {
    id: 'antigravity-cli',
    shortLabel: 'Antigravity',
    label: 'Antigravity CLI',
    badge: 'AG',
    kind: 'cli',
    defaultModels: ['auto'],
  },
  {
    id: 'openai-api',
    shortLabel: 'OpenAI',
    label: 'OpenAI API',
    badge: 'OA',
    kind: 'api',
    defaultModels: ['gpt-4.1', 'gpt-4.1-mini', 'o4-mini', 'o3'],
  },
  {
    id: 'anthropic-api',
    shortLabel: 'Anthropic',
    label: 'Anthropic API',
    badge: 'AN',
    kind: 'api',
    defaultModels: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-haiku-4-5'],
  },
  {
    id: 'gemini-api',
    shortLabel: 'Gemini API',
    label: 'Gemini API',
    badge: 'GA',
    kind: 'api',
    defaultModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
  },
  {
    id: 'ollama',
    shortLabel: 'Ollama',
    label: 'Ollama (Local)',
    badge: 'OL',
    kind: 'local',
    defaultModels: ['llama3.2', 'qwen2.5-coder', 'deepseek-r1'],
  },
  {
    id: 'lmstudio',
    shortLabel: 'LM Studio',
    label: 'LM Studio (Local)',
    badge: 'LM',
    kind: 'local',
    defaultModels: ['local-model'],
  },
  {
    id: 'openai-compat',
    shortLabel: 'Compatible',
    label: 'OpenAI-Compatible',
    badge: 'OC',
    kind: 'local',
    defaultModels: ['local-model'],
  },
  {
    id: 'apple-foundation-models',
    shortLabel: 'Apple AI',
    label: 'Apple Intelligence',
    badge: 'AP',
    kind: 'local',
    defaultModels: ['apple-on-device'],
  },
  {
    id: 'custom-cli',
    shortLabel: 'Custom CLI',
    label: 'Custom CLI',
    badge: 'SH',
    kind: 'cli',
    defaultModels: [''],
  },
];

function getProviderModels(
  providerId: AiProviderId,
  capabilities: AiCapabilities | null
): string[] {
  const meta = PROVIDERS.find((p) => p.id === providerId);
  const defaults = meta?.defaultModels ?? [];
  if (!capabilities) return defaults;

  let detected: string[] = [];
  switch (providerId) {
    case 'codex-cli':
      detected = capabilities.codexModels;
      break;
    case 'claude-cli':
      detected = capabilities.claudeModels;
      break;
    case 'gemini-cli':
      detected = capabilities.geminiModels;
      break;
    case 'antigravity-cli':
      detected = capabilities.antigravityModels;
      break;
    case 'ollama':
      detected = capabilities.ollamaModels;
      break;
    case 'lmstudio':
      detected = capabilities.lmstudioModels;
      break;
  }

  const merged = [...detected];
  for (const d of defaults) {
    if (d && !merged.includes(d)) merged.push(d);
  }
  return merged.length > 0 ? merged : defaults;
}

function isProviderDetected(
  providerId: AiProviderId,
  capabilities: AiCapabilities | null,
  aiConfig: AiProviderConfig
): boolean {
  if (!capabilities) return true;
  switch (providerId) {
    case 'claude-cli':
      return Boolean(capabilities.claudeCli);
    case 'codex-cli':
      return Boolean(capabilities.codexCli);
    case 'gemini-cli':
      return Boolean(capabilities.geminiCli);
    case 'antigravity-cli':
      return Boolean(capabilities.antigravityCli);
    case 'ollama':
      return capabilities.ollamaRunning || capabilities.ollamaInstalled;
    case 'lmstudio':
      return capabilities.lmstudioRunning || capabilities.lmstudioInstalled;
    case 'apple-foundation-models':
      return Boolean(capabilities.appleFoundationModelsAvailable);
    case 'openai-api':
    case 'anthropic-api':
    case 'gemini-api':
      return Boolean(aiConfig.apiKeys?.[providerId]?.trim());
    default:
      return true;
  }
}

export const HarnessComposer: React.FC<HarnessComposerProps> = ({
  t,
  locale = 'ja',
  disabled,
  isRunning,
  provider,
  model,
  permissionMode,
  aiConfig,
  capabilities,
  workspaceEntries = [],
  activeEditorFilePath,
  activeEditorFileTitle,
  activeEditorSelection,
  skills = [],
  initialDraft,
  queuedMessages = [],
  onClearInitialDraft,
  onSelectProviderAndModel,
  onChangePermissionMode,
  onSend,
  onStop,
  onEditQueued,
  onCancelQueued,
  onReorderQueued,
  onPromoteQueuedToSteer,
  onSlashAction,
}) => {
  const ja = locale === 'ja';
  const [text, setText] = useState('');
  const [attachActiveFile, setAttachActiveFile] = useState(false);
  const [extraFiles, setExtraFiles] = useState<string[]>([]);
  const [attachedImages, setAttachedImages] = useState<AttachedImageItem[]>([]);
  const [freshContext, setFreshContext] = useState(false);

  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [permPopoverOpen, setPermPopoverOpen] = useState(false);
  const [filePickerOpen, setFilePickerOpen] = useState(false);
  const [fileSearchQuery, setFileSearchQuery] = useState('');
  const [railFilter, setRailFilter] = useState<'all' | AiProviderId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingQueueId, setEditingQueueId] = useState<string | null>(null);
  const [editingQueueText, setEditingQueueText] = useState('');
  const [acIndex, setAcIndex] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const [enterToSend, setEnterToSend] = useState<boolean>(() => {
    try {
      return localStorage.getItem('onigiri-markdown.harness.enterToSend.v1') === 'true';
    } catch {
      return false;
    }
  });

  const modelPickerRef = useRef<HTMLDivElement | null>(null);
  const permPickerRef = useRef<HTMLDivElement | null>(null);
  const filePickerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(220, Math.max(54, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
  }, [text]);

  useEffect(() => {
    if (initialDraft && initialDraft.trim().length > 0) {
      setText(initialDraft);
      onClearInitialDraft?.();
    }
  }, [initialDraft, onClearInitialDraft]);

  useEffect(() => {
    if (!modelPopoverOpen && !permPopoverOpen && !filePickerOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (modelPopoverOpen && modelPickerRef.current && !modelPickerRef.current.contains(target)) {
        setModelPopoverOpen(false);
      }
      if (permPopoverOpen && permPickerRef.current && !permPickerRef.current.contains(target)) {
        setPermPopoverOpen(false);
      }
      if (filePickerOpen && filePickerRef.current && !filePickerRef.current.contains(target)) {
        setFilePickerOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModelPopoverOpen(false);
        setPermPopoverOpen(false);
        setFilePickerOpen(false);
      }
    };
    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [modelPopoverOpen, permPopoverOpen, filePickerOpen]);

  useEffect(() => {
    if (modelPopoverOpen) {
      setSearchQuery('');
      setRailFilter(railFilter === 'all' ? 'all' : (provider as AiProviderId));
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [modelPopoverOpen]);

  const currentProviderMeta =
    PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];

  const railProviders = useMemo(() => {
    return PROVIDERS.filter(
      (p) => p.id === provider || isProviderDetected(p.id, capabilities, aiConfig)
    );
  }, [provider, capabilities, aiConfig]);

  const modelEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const targetProviders =
      railFilter === 'all'
        ? railProviders
        : PROVIDERS.filter((p) => p.id === railFilter);

    const rows: Array<{
      providerId: AiProviderId;
      providerShort: string;
      modelId: string;
      displayName: string;
    }> = [];

    for (const p of targetProviders) {
      const models = getProviderModels(p.id, capabilities);
      const savedModel = aiConfig.models?.[p.id]?.trim();
      const allForP = savedModel && !models.includes(savedModel) ? [savedModel, ...models] : models;

      for (const m of allForP) {
        const display = m || 'Default';
        if (
          q &&
          !display.toLowerCase().includes(q) &&
          !p.shortLabel.toLowerCase().includes(q) &&
          !p.label.toLowerCase().includes(q)
        ) {
          continue;
        }
        rows.push({
          providerId: p.id,
          providerShort: p.shortLabel,
          modelId: m,
          displayName: display,
        });
      }
    }
    return rows;
  }, [railFilter, railProviders, capabilities, aiConfig.models, searchQuery]);

  const filteredWorkspaceFiles = useMemo(() => {
    const q = fileSearchQuery.trim().toLowerCase();
    const filesOnly = workspaceEntries.filter((e) => !e.isDir);
    if (!q) return filesOnly.slice(0, 80);
    return filesOnly
      .filter(
        (e) =>
          e.relativePath.toLowerCase().includes(q) ||
          e.name.toLowerCase().includes(q)
      )
      .slice(0, 80);
  }, [workspaceEntries, fileSearchQuery]);

  const slashCommands = useMemo(() => {
    const trimmed = text.trim();
    if (!trimmed.startsWith('/') || trimmed.includes(' ') || trimmed.includes('\n')) {
      return [];
    }
    const q = trimmed.slice(1).toLowerCase();
    const builtIns: Array<{ cmd: string; desc: string; badge?: string; run: () => void }> = [
      {
        cmd: '/plan',
        desc: ja ? '計画（読み取り専用）モードに切替' : 'Switch to Plan (read-only) mode',
        badge: 'Mode',
        run: () => onChangePermissionMode('plan'),
      },
      {
        cmd: '/approve',
        desc: ja ? '編集ごとに承認モードに切替' : 'Switch to Approve Edits mode',
        badge: 'Mode',
        run: () => onChangePermissionMode('approve-edits'),
      },
      {
        cmd: '/auto',
        desc: ja ? '自動編集モードに切替' : 'Switch to Auto-Edit mode',
        badge: 'Mode',
        run: () => onChangePermissionMode('auto-edits'),
      },
      {
        cmd: '/full',
        desc: ja ? 'フルアクセスモードに切替' : 'Switch to Full Access mode',
        badge: 'Mode',
        run: () => onChangePermissionMode('full-access'),
      },
      {
        cmd: '/compact',
        desc: ja ? '会話を要約してコンテキストを圧縮' : 'Summarize & compact conversation context',
        badge: 'Context',
        run: () => onSlashAction?.('compact'),
      },
      {
        cmd: '/clear',
        desc: ja ? '新規コンテキストで次のターンを開始' : 'Start next turn with Fresh Context',
        badge: 'Context',
        run: () => setFreshContext(true),
      },
      {
        cmd: '/fork',
        desc: ja ? 'このスレッドを新しいスレッドへフォーク' : 'Fork current thread',
        badge: 'Thread',
        run: () => onSlashAction?.('fork'),
      },
      {
        cmd: '/worktree',
        desc: ja ? 'Git Worktree へスレッドをハンドオフ' : 'Hand off thread to a Git Worktree',
        badge: 'Git',
        run: () => onSlashAction?.('worktree'),
      },
      {
        cmd: '/delegate',
        desc: ja ? '子エージェントにサブタスクを委任' : 'Delegate subtask to a child agent',
        badge: 'Agent',
        run: () => onSlashAction?.('delegate'),
      },
      {
        cmd: '/schedule',
        desc: ja ? 'スケジュール定期実行を設定' : 'Configure scheduled agent tasks',
        badge: 'Auto',
        run: () => onSlashAction?.('schedule'),
      },
      {
        cmd: '/policy',
        desc: ja ? 'コマンド自動許可/禁止ルールを設定' : 'Configure command Allowlist/Denylist',
        badge: 'Safety',
        run: () => onSlashAction?.('policy'),
      },
      {
        cmd: '/mcp',
        desc: ja ? 'MCP サーバー接続を管理' : 'Manage MCP server connections',
        badge: 'MCP',
        run: () => onSlashAction?.('mcp'),
      },
      {
        cmd: '/export',
        desc: ja ? 'このスレッドを Markdown として保存/コピー' : 'Export thread as Markdown',
        badge: 'Export',
        run: () => onSlashAction?.('export'),
      },
    ];
    const skillCmds = skills.map((sk) => ({
      cmd: sk.command,
      desc: sk.description,
      badge: 'Skill',
      run: () => setText(`${sk.prompt}\n\n`),
    }));
    return [...skillCmds, ...builtIns].filter((c) => c.cmd.slice(1).toLowerCase().includes(q));
  }, [text, ja, skills, onChangePermissionMode, onSlashAction]);

  // Inline @mention detection at the end of current text
  const atMentionMatch = useMemo(() => {
    const match = text.match(/(?:^|\s)@([^\s@]*)$/);
    if (!match) return null;
    return { query: match[1] || '', fullToken: `@${match[1] || ''}` };
  }, [text]);

  const atMentionItems = useMemo(() => {
    if (!atMentionMatch) return [];
    const q = atMentionMatch.query.toLowerCase();
    const specials: Array<{
      id: string;
      label: string;
      desc: string;
      badge: string;
      apply: () => void;
    }> = [];

    if (activeEditorSelection && activeEditorSelection.trim()) {
      specials.push({
        id: 'special-selection',
        label: '@selection',
        desc: ja ? 'エディタで選択中のテキストを引用' : 'Quote current editor selection',
        badge: 'Editor',
        apply: () => {
          const quoted = `\n\`\`\`\n${activeEditorSelection.trim()}\n\`\`\`\n`;
          setText((prev) => prev.slice(0, prev.length - atMentionMatch.fullToken.length) + quoted);
        },
      });
    }
    specials.push({
      id: 'special-git-diff',
      label: '@git-diff',
      desc: ja ? '現在の未コミット Git 差分を確認するよう指示' : 'Instruct agent to inspect current git diff',
      badge: 'Git',
      apply: () => {
        const snippet = ja ? '現在の git status と git diff を確認して、' : 'Check current git status and git diff, ';
        setText((prev) => prev.slice(0, prev.length - atMentionMatch.fullToken.length) + snippet);
      },
    });

    const matchedSpecials = specials.filter(
      (s) => !q || s.label.toLowerCase().includes(q) || s.desc.toLowerCase().includes(q)
    );

    const fileMatches = workspaceEntries
      .filter((e) => !q || e.relativePath.toLowerCase().includes(q) || e.name.toLowerCase().includes(q))
      .slice(0, 14)
      .map((e) => ({
        id: e.path,
        label: `@${e.relativePath}`,
        desc: e.isDir ? (ja ? 'フォルダ参照' : 'Folder reference') : e.name,
        badge: e.isDir ? 'Dir' : 'File',
        apply: () => {
          if (!e.isDir) {
            setExtraFiles((prev) => (prev.includes(e.path) ? prev : [...prev, e.path]));
          }
          const replacement = e.isDir ? `\`${e.relativePath}/\` ` : `\`${e.relativePath}\` `;
          setText((prev) => prev.slice(0, prev.length - atMentionMatch.fullToken.length) + replacement);
        },
      }));

    return [...matchedSpecials, ...fileMatches];
  }, [atMentionMatch, activeEditorSelection, workspaceEntries, ja]);

  const activeAcKind: 'slash' | 'at' | null =
    slashCommands.length > 0 ? 'slash' : atMentionItems.length > 0 ? 'at' : null;
  const activeAcCount =
    activeAcKind === 'slash' ? slashCommands.length : activeAcKind === 'at' ? atMentionItems.length : 0;

  useEffect(() => {
    setAcIndex(0);
  }, [activeAcKind, text]);

  const permOptions: Array<{ id: HarnessPermissionMode; label: string }> = [
    { id: 'plan', label: t.harness.permPlan },
    { id: 'approve-edits', label: t.harness.permApprove },
    { id: 'auto-edits', label: t.harness.permAuto },
    { id: 'full-access', label: t.harness.permFull },
  ];
  const currentPermLabel =
    permOptions.find((o) => o.id === permissionMode)?.label ?? t.harness.permAuto;

  const currentModelDisplay = model.trim()
    ? model.trim()
    : `${currentProviderMeta.shortLabel} (Auto)`;

  const readImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = dataUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
      if (!base64) return;
      const fileWithPath = file as File & { path?: string };
      setAttachedImages((prev) => [
        ...prev,
        {
          path: fileWithPath.path || file.name,
          name: file.name || `image-${Date.now()}.png`,
          mimeType: file.type || 'image/png',
          base64,
        },
      ]);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (sendMode: 'auto' | 'queue' | 'steer' = 'auto') => {
    const trimmed = text.trim();
    if ((!trimmed && attachedImages.length === 0) || disabled) return;

    // Check if user typed an exact slash command
    if (slashCommands.length === 1 && slashCommands[0].cmd === trimmed.toLowerCase()) {
      slashCommands[0].run();
      setText('');
      return;
    }

    const fileSet = new Set<string>(extraFiles);
    if (attachActiveFile && activeEditorFilePath) {
      fileSet.add(activeEditorFilePath);
    }
    const effectiveMode: 'auto' | 'queue' | 'steer' =
      sendMode === 'auto' && isRunning ? 'queue' : sendMode;

    onSend(trimmed, Array.from(fileSet), {
      images: attachedImages,
      freshContext,
      mode: effectiveMode,
    });
    setText('');
    setAttachedImages([]);
    setFreshContext(false);
  };

  const renderProviderIcon = (kind: ProviderMeta['kind']) => {
    if (kind === 'cli') return <Terminal size={13} />;
    if (kind === 'api') return <KeyRound size={13} />;
    return <Cpu size={13} />;
  };

  return (
    <div className="harness-composer-wrap">
      {/* Queued Messages Bar (T3 Queue) */}
      {queuedMessages.length > 0 && (
        <div
          style={{
            marginBottom: 8,
            padding: '8px 10px',
            borderRadius: 8,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-elevated)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 11,
              fontWeight: 600,
              color: 'var(--fg-secondary)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Clock size={12} style={{ color: '#f59e0b' }} />
              <span>
                {ja
                  ? `送信キュー (${queuedMessages.length} 件待機中 — 現在のターン完了後に自動実行)`
                  : `Queued Messages (${queuedMessages.length} waiting — auto-runs after current turn)`}
              </span>
            </span>
          </div>

          {queuedMessages.map((qm, idx) => (
            <div
              key={qm.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 8px',
                borderRadius: 6,
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-subtle)',
                fontSize: 12,
              }}
            >
              <span style={{ fontSize: 10.5, color: 'var(--fg-muted)', fontWeight: 600 }}>
                #{idx + 1}
              </span>
              {editingQueueId === qm.id ? (
                <input
                  type="text"
                  value={editingQueueText}
                  autoFocus
                  onChange={(e) => setEditingQueueText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && editingQueueText.trim()) {
                      onEditQueued?.(qm.id, editingQueueText.trim());
                      setEditingQueueId(null);
                    }
                    if (e.key === 'Escape') setEditingQueueId(null);
                  }}
                  onBlur={() => {
                    if (editingQueueText.trim()) {
                      onEditQueued?.(qm.id, editingQueueText.trim());
                    }
                    setEditingQueueId(null);
                  }}
                  style={{
                    flex: 1,
                    fontSize: 12,
                    padding: '2px 6px',
                    borderRadius: 4,
                    border: '1px solid var(--accent)',
                    background: 'var(--bg-elevated)',
                    color: 'var(--fg-primary)',
                  }}
                />
              ) : (
                <span
                  style={{
                    flex: 1,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: 'var(--fg-primary)',
                  }}
                  title={qm.text}
                >
                  {qm.text}
                </span>
              )}

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                {onPromoteQueuedToSteer && (
                  <button
                    type="button"
                    className="mini-pill-btn"
                    style={{ fontSize: 10.5, padding: '2px 6px' }}
                    title={
                      ja
                        ? '現在のターンに割り込んで今すぐ送信 (Steer)'
                        : 'Promote to Steer (interrupt & send now)'
                    }
                    onClick={() => onPromoteQueuedToSteer(qm.id)}
                  >
                    <Zap size={10} />
                    <span>{ja ? '今すぐ割込' : 'Steer'}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 22, height: 22 }}
                  disabled={idx === 0}
                  onClick={() => onReorderQueued?.(qm.id, 'up')}
                  title={ja ? '上へ移動' : 'Move up'}
                >
                  <ArrowUp size={11} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 22, height: 22 }}
                  disabled={idx === queuedMessages.length - 1}
                  onClick={() => onReorderQueued?.(qm.id, 'down')}
                  title={ja ? '下へ移動' : 'Move down'}
                >
                  <ArrowDown size={11} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 22, height: 22 }}
                  onClick={() => {
                    setEditingQueueId(qm.id);
                    setEditingQueueText(qm.text);
                  }}
                  title={ja ? '編集' : 'Edit'}
                >
                  <Edit3 size={11} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 22, height: 22, color: '#ef4444' }}
                  onClick={() => onCancelQueued?.(qm.id)}
                  title={ja ? 'キャンセル' : 'Cancel'}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div
        className={`harness-composer-box ${isDragOver ? 'is-drag-over' : ''}`}
        style={{ position: 'relative' }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragOver) setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          setIsDragOver(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            let handledImage = false;
            for (let i = 0; i < e.dataTransfer.files.length; i++) {
              const f = e.dataTransfer.files[i];
              if (f.type.startsWith('image/')) {
                handledImage = true;
                readImageFile(f);
              } else {
                const fp = (f as File & { path?: string }).path;
                if (fp) {
                  handledImage = true;
                  setExtraFiles((prev) => (prev.includes(fp) ? prev : [...prev, fp]));
                }
              }
            }
            if (handledImage) e.preventDefault();
          }
        }}
      >
        {/* Keyboard-Navigable Inline Autocomplete (/ commands, Skills & @ mentions) */}
        {activeAcKind === 'slash' && slashCommands.length > 0 && (
          <div className="harness-autocomplete-menu" role="listbox">
            {slashCommands.map((sc, idx) => (
              <button
                key={sc.cmd}
                type="button"
                className={`harness-autocomplete-item ${idx === acIndex ? 'is-selected' : ''}`}
                onMouseEnter={() => setAcIndex(idx)}
                onClick={() => {
                  sc.run();
                  if (sc.badge !== 'Skill') setText('');
                  textareaRef.current?.focus();
                }}
              >
                <span className="harness-autocomplete-label">{sc.cmd}</span>
                <span className="harness-autocomplete-desc">{sc.desc}</span>
                {sc.badge && <span className="harness-autocomplete-badge">{sc.badge}</span>}
              </button>
            ))}
          </div>
        )}

        {activeAcKind === 'at' && atMentionItems.length > 0 && (
          <div className="harness-autocomplete-menu" role="listbox">
            {atMentionItems.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className={`harness-autocomplete-item ${idx === acIndex ? 'is-selected' : ''}`}
                onMouseEnter={() => setAcIndex(idx)}
                onClick={() => {
                  item.apply();
                  textareaRef.current?.focus();
                }}
              >
                <span className="harness-autocomplete-label">{item.label}</span>
                <span className="harness-autocomplete-desc">{item.desc}</span>
                <span className="harness-autocomplete-badge">{item.badge}</span>
              </button>
            ))}
          </div>
        )}

        {/* Attached Context Files, Images & Fresh Context Chips */}
        {((attachActiveFile && activeEditorFilePath) ||
          extraFiles.length > 0 ||
          attachedImages.length > 0 ||
          freshContext) && (
          <div className="harness-context-chips" style={{ marginTop: 0, flexWrap: 'wrap' }}>
            {freshContext && (
              <span
                className="harness-file-chip"
                style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
              >
                <RotateCcw size={11} />
                <span>{ja ? '新規コンテキスト (/clear)' : 'Fresh Context (/clear)'}</span>
                <button
                  type="button"
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'inherit',
                    padding: 0,
                    cursor: 'pointer',
                    display: 'inline-flex',
                  }}
                  onClick={() => setFreshContext(false)}
                >
                  <X size={11} />
                </button>
              </span>
            )}

            {attachActiveFile && activeEditorFilePath && (
              <span className="harness-file-chip">
                <FileCode2 size={11} />
                <span>{activeEditorFileTitle || activeEditorFilePath.split(/[/\\]/).pop()}</span>
                <button
                  type="button"
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'inherit',
                    padding: 0,
                    cursor: 'pointer',
                    display: 'inline-flex',
                  }}
                  onClick={() => setAttachActiveFile(false)}
                >
                  <X size={11} />
                </button>
              </span>
            )}

            {extraFiles.map((fp) => {
              const name = fp.split(/[/\\]/).pop() || fp;
              return (
                <span key={fp} className="harness-file-chip" title={fp}>
                  <FileCode2 size={11} />
                  <span>{name}</span>
                  <button
                    type="button"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'inherit',
                      padding: 0,
                      cursor: 'pointer',
                      display: 'inline-flex',
                    }}
                    onClick={() => setExtraFiles((prev) => prev.filter((x) => x !== fp))}
                  >
                    <X size={11} />
                  </button>
                </span>
              );
            })}

            {attachedImages.map((img, i) => (
              <span key={`${img.name}-${i}`} className="harness-file-chip">
                <ImageIcon size={11} />
                <span>{img.name}</span>
                <button
                  type="button"
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'inherit',
                    padding: 0,
                    cursor: 'pointer',
                    display: 'inline-flex',
                  }}
                  onClick={() =>
                    setAttachedImages((prev) => prev.filter((_, idx) => idx !== i))
                  }
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}

        <textarea
          ref={textareaRef}
          className="harness-composer-textarea"
          value={text}
          disabled={disabled}
          placeholder={formatShortcut(
            isRunning
              ? ja
                ? `実行中に追加入力してキュー追加 (${enterToSend ? 'Enter' : '⌘+Enter'}) または割込送信… (@ ファイル / コマンド)`
                : `Type to queue next turn (${enterToSend ? 'Enter' : '⌘+Enter'}) or steer… (@ files / commands)`
              : ja
                ? `AI エージェントへ指示を入力… (@ でファイル/選択引用、/ でコマンド・スキル、${enterToSend ? 'Enter' : '⌘+Enter'} で送信)`
                : `Instruct AI agent… (@ for files/selection, / for commands & skills, ${enterToSend ? 'Enter' : '⌘+Enter'} to send)`
          )}
          onChange={(e) => {
            setText(e.target.value);
          }}
          onPaste={(e) => {
            if (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length > 0) {
              for (let i = 0; i < e.clipboardData.files.length; i++) {
                const f = e.clipboardData.files[i];
                if (f.type.startsWith('image/')) {
                  readImageFile(f);
                }
              }
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;

            if (activeAcKind && activeAcCount > 0) {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setAcIndex((i) => (i + 1) % activeAcCount);
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setAcIndex((i) => (i - 1 + activeAcCount) % activeAcCount);
                return;
              }
              if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey)) {
                e.preventDefault();
                if (activeAcKind === 'slash') {
                  const chosen = slashCommands[acIndex] ?? slashCommands[0];
                  if (chosen) {
                    chosen.run();
                    if (chosen.badge !== 'Skill') setText('');
                  }
                } else if (activeAcKind === 'at') {
                  const chosen = atMentionItems[acIndex] ?? atMentionItems[0];
                  if (chosen) chosen.apply();
                }
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                if (activeAcKind === 'at' && atMentionMatch) {
                  setText((prev) => prev.slice(0, prev.length - atMentionMatch.fullToken.length));
                } else {
                  setText('');
                }
                return;
              }
            }

            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              handleSubmit(isRunning ? 'queue' : 'auto');
              return;
            }
            if (enterToSend && e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
              e.preventDefault();
              handleSubmit(isRunning ? 'queue' : 'auto');
            }
          }}
        />

        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            const files = e.target.files;
            if (!files) return;
            for (let i = 0; i < files.length; i++) {
              readImageFile(files[i]);
            }
            e.target.value = '';
          }}
        />

        <div className="harness-composer-footer">
          <div className="harness-composer-controls" style={{ flexWrap: 'wrap' }}>
            {/* Compact Model & Provider Picker Pill */}
            <div className="harness-picker-wrap" ref={modelPickerRef}>
              <button
                type="button"
                className={`harness-picker-pill ${modelPopoverOpen ? 'is-open' : ''}`}
                disabled={disabled}
                onClick={() => {
                  setPermPopoverOpen(false);
                  setFilePickerOpen(false);
                  setModelPopoverOpen((v) => !v);
                }}
                title={`${currentProviderMeta.label}${model ? ` · ${model}` : ''}`}
              >
                <Sparkles size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                <span className="harness-picker-pill-label">{currentModelDisplay}</span>
                {modelPopoverOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>

              {modelPopoverOpen && (
                <div className="harness-model-popover" role="dialog" aria-label="Select AI Model">
                  <div className="harness-model-rail">
                    <button
                      type="button"
                      className={`harness-rail-btn ${railFilter === 'all' ? 'is-active' : ''}`}
                      onClick={() => setRailFilter('all')}
                      title="All Available"
                    >
                      <Star size={14} />
                    </button>
                    {PROVIDERS.map((p) => {
                      const active = railFilter === p.id;
                      const detected = isProviderDetected(p.id, capabilities, aiConfig);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={`harness-rail-btn ${active ? 'is-active' : ''} ${
                            !detected ? 'is-dim' : ''
                          }`}
                          onClick={() => setRailFilter(p.id)}
                          title={p.label}
                        >
                          <span className="harness-rail-badge">{p.badge}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="harness-model-panel">
                    <div className="harness-model-search-row">
                      <Search size={13} style={{ color: 'var(--fg-secondary)', flexShrink: 0 }} />
                      <input
                        ref={searchInputRef}
                        type="text"
                        className="harness-model-search-input"
                        placeholder="Search models..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && searchQuery.trim()) {
                            e.preventDefault();
                            const targetProv =
                              railFilter === 'all' ? (provider as AiProviderId) : railFilter;
                            onSelectProviderAndModel(targetProv, searchQuery.trim());
                            setModelPopoverOpen(false);
                          }
                        }}
                      />
                    </div>

                    <div className="harness-model-list">
                      {searchQuery.trim() &&
                        !modelEntries.some(
                          (e) => e.modelId.toLowerCase() === searchQuery.trim().toLowerCase()
                        ) && (
                          <button
                            type="button"
                            className="harness-model-row"
                            onClick={() => {
                              const targetProv =
                                railFilter === 'all' ? (provider as AiProviderId) : railFilter;
                              onSelectProviderAndModel(targetProv, searchQuery.trim());
                              setModelPopoverOpen(false);
                            }}
                          >
                            <Bot size={13} />
                            <span className="harness-model-row-name">
                              Use &quot;{searchQuery.trim()}&quot;
                            </span>
                            <span className="harness-model-row-prov">
                              {railFilter === 'all'
                                ? currentProviderMeta.shortLabel
                                : PROVIDERS.find((p) => p.id === railFilter)?.shortLabel}
                            </span>
                          </button>
                        )}

                      {modelEntries.map((item) => {
                        const isSelected =
                          item.providerId === provider && item.modelId === model;
                        const pMeta = PROVIDERS.find((p) => p.id === item.providerId);
                        return (
                          <button
                            key={`${item.providerId}::${item.modelId || 'default'}`}
                            type="button"
                            className={`harness-model-row ${isSelected ? 'is-selected' : ''}`}
                            onClick={() => {
                              onSelectProviderAndModel(item.providerId, item.modelId);
                              setModelPopoverOpen(false);
                            }}
                          >
                            {renderProviderIcon(pMeta?.kind ?? 'cli')}
                            <span className="harness-model-row-name">{item.displayName}</span>
                            {isSelected && <Check size={13} style={{ color: 'var(--accent)' }} />}
                            {railFilter === 'all' && (
                              <span className="harness-model-row-prov">{item.providerShort}</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Compact Permission Mode Pill */}
            <div className="harness-picker-wrap" ref={permPickerRef}>
              <button
                type="button"
                className={`harness-picker-pill is-subtle ${permPopoverOpen ? 'is-open' : ''}`}
                disabled={disabled}
                onClick={() => {
                  setModelPopoverOpen(false);
                  setFilePickerOpen(false);
                  setPermPopoverOpen((v) => !v);
                }}
              >
                <Shield size={12} />
                <span>{currentPermLabel}</span>
                {permPopoverOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
              </button>

              {permPopoverOpen && (
                <div className="harness-perm-popover" role="menu">
                  {permOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`harness-model-row ${opt.id === permissionMode ? 'is-selected' : ''}`}
                      onClick={() => {
                        onChangePermissionMode(opt.id);
                        setPermPopoverOpen(false);
                      }}
                    >
                      <span className="harness-model-row-name">{opt.label}</span>
                      {opt.id === permissionMode && (
                        <Check size={13} style={{ color: 'var(--accent)' }} />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* @File Picker Popover */}
            <div className="harness-picker-wrap" ref={filePickerRef}>
              <button
                type="button"
                className={`mini-pill-btn ${filePickerOpen || extraFiles.length > 0 ? 'is-active' : ''}`}
                disabled={disabled}
                onClick={() => {
                  setModelPopoverOpen(false);
                  setPermPopoverOpen(false);
                  setFilePickerOpen((v) => !v);
                }}
                title={ja ? 'ワークスペース内のファイルを添付 (@)' : 'Attach workspace files (@)'}
              >
                <AtSign size={11} />
                <span>{ja ? 'ファイル追加' : 'Add File'}</span>
              </button>

              {filePickerOpen && (
                <div
                  className="harness-perm-popover"
                  style={{ minWidth: 260, maxHeight: 260, display: 'flex', flexDirection: 'column' }}
                >
                  <div className="harness-model-search-row" style={{ padding: '4px 8px' }}>
                    <Search size={12} style={{ color: 'var(--fg-secondary)' }} />
                    <input
                      type="text"
                      className="harness-model-search-input"
                      autoFocus
                      placeholder={ja ? 'ファイルを検索…' : 'Search files…'}
                      value={fileSearchQuery}
                      onChange={(e) => setFileSearchQuery(e.target.value)}
                    />
                  </div>
                  <div style={{ overflowY: 'auto', maxHeight: 210 }}>
                    {filteredWorkspaceFiles.length === 0 ? (
                      <div style={{ padding: 10, fontSize: 11.5, color: 'var(--fg-muted)' }}>
                        {ja ? 'ファイルが見つかりません' : 'No files found'}
                      </div>
                    ) : (
                      filteredWorkspaceFiles.map((f) => {
                        const isAdded = extraFiles.includes(f.path);
                        return (
                          <button
                            key={f.path}
                            type="button"
                            className={`harness-model-row ${isAdded ? 'is-selected' : ''}`}
                            onClick={() => {
                              setExtraFiles((prev) =>
                                prev.includes(f.path)
                                  ? prev.filter((x) => x !== f.path)
                                  : [...prev, f.path]
                              );
                              setText((prev) => (prev.endsWith('@') ? prev.slice(0, -1) : prev));
                              setFilePickerOpen(false);
                            }}
                          >
                            <FileCode2 size={12} />
                            <span
                              className="harness-model-row-name"
                              style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}
                            >
                              {f.relativePath}
                            </span>
                            {isAdded && <Check size={12} style={{ color: 'var(--accent)' }} />}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {activeEditorFilePath && (
              <button
                type="button"
                className={`mini-pill-btn ${attachActiveFile ? 'is-active' : ''}`}
                disabled={disabled}
                onClick={() => setAttachActiveFile((v) => !v)}
                title={activeEditorFilePath}
              >
                <Paperclip size={11} />
                <span>{t.harness.attachActiveFile}</span>
              </button>
            )}

            <button
              type="button"
              className={`mini-pill-btn ${attachedImages.length > 0 ? 'is-active' : ''}`}
              disabled={disabled}
              onClick={() => imageInputRef.current?.click()}
              title={ja ? '画像を添付（貼り付け・ドロップも可）' : 'Attach image (paste/drop supported)'}
            >
              <ImageIcon size={11} />
              <span>{ja ? '画像' : 'Image'}</span>
            </button>

            <button
              type="button"
              className={`mini-pill-btn ${freshContext ? 'is-active' : ''}`}
              disabled={disabled}
              onClick={() => setFreshContext((v) => !v)}
              title={
                ja
                  ? '以前の文脈をリセットして新しいセッションとして送信 (/clear)'
                  : 'Send with fresh context without prior conversation history (/clear)'
              }
            >
              <RotateCcw size={11} />
              <span>/clear</span>
            </button>

            <button
              type="button"
              className={`mini-pill-btn ${enterToSend ? 'is-active' : ''}`}
              disabled={disabled}
              onClick={() => {
                setEnterToSend((prev) => {
                  const next = !prev;
                  try {
                    localStorage.setItem('onigiri-markdown.harness.enterToSend.v1', String(next));
                  } catch {
                    // ignore
                  }
                  return next;
                });
              }}
              title={
                enterToSend
                  ? ja
                    ? 'Enter で送信中（Shift+Enter で改行）— クリックで ⌘+Enter 送信へ切替'
                    : 'Enter to send (Shift+Enter for newline) — click to switch to ⌘+Enter'
                  : ja
                    ? '⌘+Enter で送信中 — クリックで Enter 送信へ切替'
                    : '⌘+Enter to send — click to switch to Enter to send'
              }
            >
              <span>{enterToSend ? 'Enter↵' : formatShortcut('⌘↵')}</span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {isRunning ? (
              <>
                {text.trim() && (
                  <>
                    <button
                      type="button"
                      className="secondary-btn compact-btn"
                      onClick={() => handleSubmit('queue')}
                      title={ja ? '現在のターン完了後に自動実行するキューへ追加' : 'Queue for next turn'}
                    >
                      <Clock size={12} />
                      <span>{ja ? 'キュー追加' : 'Queue'}</span>
                    </button>
                    <button
                      type="button"
                      className="primary-btn compact-btn"
                      onClick={() => handleSubmit('steer')}
                      title={ja ? '現在のターンを中断して今すぐ送信 (Steer/Restart)' : 'Interrupt and send now (Steer)'}
                    >
                      <Zap size={12} />
                      <span>{ja ? '割込送信' : 'Steer'}</span>
                    </button>
                  </>
                )}
                <button type="button" className="harness-stop-btn" onClick={onStop}>
                  <Square size={12} />
                  <span>{t.harness.stopBtn}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                className="harness-send-btn"
                disabled={disabled || (!text.trim() && attachedImages.length === 0)}
                onClick={() => handleSubmit('auto')}
              >
                <Send size={12} />
                <span>{t.harness.sendBtn}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
