import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CalendarClock,
  Check,
  CornerUpLeft,
  Download,
  Edit3,
  ExternalLink,
  GitBranch,
  GitFork,
  GitPullRequest,
  Minimize2,
  MoreHorizontal,
  Pin,
  Play,
  Plug,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { Translations } from '../../i18n/types';
import type {
  AiCapabilities,
  AiProviderConfig,
  AiProviderId,
  EditorSettings,
  HarnessCommandPolicy,
  HarnessMcpServerConfig,
  HarnessMcpToolInfo,
  HarnessPermissionMode,
  HarnessQueuedMessage,
  HarnessScheduledTask,
  HarnessSkillItem,
  HarnessThread,
  HarnessTimelineEntry,
  HarnessWorktreeInfo,
  Locale,
  ProjectInfo,
  ProjectServerStatus,
  ThemeId,
  TurnChangedFile,
  WorkspaceEntry,
} from '../../types';
import {
  DEFAULT_COMMAND_ALLOW_PREFIXES,
  DEFAULT_COMMAND_DENY_PATTERNS,
  estimateThreadTokens,
  exportThreadToMarkdown,
  formatTokenCount,
} from '../../utils/harnessHelpers';
import { browserClose, openInExternalBrowser } from '../../utils/platform';
import { HarnessComposer, type AttachedImageItem } from './HarnessComposer';
import { HarnessWorkbenchPane, type WorkbenchTabId } from './HarnessWorkbenchPane';
import { ThreadSidebar } from './ThreadSidebar';
import { ThreadTimeline } from './ThreadTimeline';

interface HarnessWorkspaceProps {
  t: Translations;
  locale: Locale;
  theme: ThemeId;
  settings: EditorSettings;
  aiConfig: AiProviderConfig;
  onAiConfigChange: (next: AiProviderConfig) => void;
  workspaceRoot: string | null;
  workspaceEntries: WorkspaceEntry[];
  activeEditorFilePath?: string | null;
  activeEditorFileTitle?: string;
  activeEditorSelection?: string;
  showSidebar: boolean;
  showWorkbench: boolean;
  onShowWorkbenchChange: (show: boolean) => void;
  threads: HarnessThread[];
  activeThread: HarnessThread | null;
  activeTimeline: HarnessTimelineEntry[];
  activeQueue?: HarnessQueuedMessage[];
  queuedByThread?: Record<string, HarnessQueuedMessage[]>;
  schedules?: HarnessScheduledTask[];
  commandPolicy?: HarnessCommandPolicy;
  onUpdateCommandPolicy?: (next: HarnessCommandPolicy) => void;
  onAddCommandAllowPrefix?: (prefix: string) => void;
  mcpServers?: HarnessMcpServerConfig[];
  onSaveMcpServers?: (next: HarnessMcpServerConfig[]) => void;
  onTestMcpServer?: (server: HarnessMcpServerConfig) => Promise<HarnessMcpToolInfo[]>;
  skills?: HarnessSkillItem[];
  capabilities: AiCapabilities | null;
  initialDraft?: string;
  onClearInitialDraft?: () => void;
  modalOverlayOpen: boolean;
  projectInfo?: ProjectInfo | null;
  projectServer?: ProjectServerStatus | null;
  onChooseFolder: () => void;
  onUseCurrentFileFolder?: () => void;
  onSelectThread: (threadId: string) => void;
  onCreateThread: (opts?: {
    title?: string;
    createWorktree?: boolean;
    branch?: string;
    baseRef?: string;
    parentThreadId?: string;
  }) => Promise<HarnessThread | void> | void;
  onDeleteThread: (threadId: string) => void;
  onUpdateThreadSettings: (
    threadId: string,
    patch: {
      title?: string;
      provider?: string;
      model?: string;
      permissionMode?: HarnessPermissionMode;
      unread?: boolean;
      pinned?: boolean;
      settled?: boolean;
      archived?: boolean;
      snoozedUntil?: number;
      clearSnooze?: boolean;
      prUrls?: string[];
      issueUrls?: string[];
      clearSession?: boolean;
    }
  ) => Promise<HarnessThread>;
  onSendPrompt: (params: {
    threadId?: string | null;
    workspaceRoot: string;
    content: string;
    provider?: string;
    model?: string;
    permissionMode?: HarnessPermissionMode;
    contextFiles?: string[];
    images?: AttachedImageItem[];
    executePlanEntryId?: string;
    freshContext?: boolean;
  }) => Promise<HarnessThread>;
  onSteerPrompt?: (params: {
    threadId: string;
    workspaceRoot: string;
    content: string;
    provider?: string;
    model?: string;
    permissionMode?: HarnessPermissionMode;
    contextFiles?: string[];
    images?: AttachedImageItem[];
    freshContext?: boolean;
  }) => Promise<HarnessThread>;
  onEnqueuePrompt?: (
    threadId: string,
    item: {
      text: string;
      contextFiles?: string[];
      images?: AttachedImageItem[];
      freshContext?: boolean;
    }
  ) => void;
  onEditQueuedPrompt?: (threadId: string, itemId: string, text: string) => void;
  onCancelQueuedPrompt?: (threadId: string, itemId: string) => void;
  onReorderQueuedPrompt?: (threadId: string, itemId: string, direction: 'up' | 'down') => void;
  onPromoteQueuedToSteer?: (threadId: string, itemId: string, workspaceRoot: string) => void;
  onTransferThread?: (request: {
    threadId: string;
    action: 'fork' | 'merge_back';
    targetThreadId?: string;
    title?: string;
    upToEntryId?: string;
  }) => Promise<HarnessThread>;
  onListWorktrees?: (workspaceRoot: string) => Promise<HarnessWorktreeInfo[]>;
  onHandoffToWorktree?: (
    threadId: string,
    branch: string,
    baseRef?: string
  ) => Promise<HarnessThread>;
  onSaveSchedule?: (task: HarnessScheduledTask) => Promise<HarnessScheduledTask[]>;
  onDeleteSchedule?: (scheduleId: string) => Promise<HarnessScheduledTask[]>;
  onRunScheduleNow?: (task: HarnessScheduledTask) => Promise<HarnessThread>;
  onCancelTurn: (threadId: string) => Promise<void>;
  onRespondApproval: (
    approvalId: string,
    decision: 'allow' | 'allow_session' | 'deny' | string
  ) => Promise<void>;
  onAcceptTurn: (threadId: string, diffEntryId: string) => Promise<void>;
  onRevertTurn: (threadId: string, diffEntryId: string) => Promise<string[]>;
  onRevertSingleFile?: (threadId: string, diffEntryId: string, filePath: string) => Promise<string>;
  onCompactThread?: (threadId: string) => Promise<HarnessThread>;
  onOpenFileInEditor: (filePath: string) => void;
  onInsertCodeToEditor?: (code: string) => void;
  onCopyText: (text: string) => void;
  onNotify: (msg: string) => void;
}

export const HarnessWorkspace: React.FC<HarnessWorkspaceProps> = ({
  t,
  locale,
  theme,
  settings,
  aiConfig,
  onAiConfigChange,
  workspaceRoot,
  workspaceEntries,
  activeEditorFilePath,
  activeEditorFileTitle,
  activeEditorSelection,
  showSidebar,
  showWorkbench,
  onShowWorkbenchChange,
  threads,
  activeThread,
  activeTimeline,
  activeQueue = [],
  queuedByThread = {},
  schedules = [],
  commandPolicy,
  onUpdateCommandPolicy,
  onAddCommandAllowPrefix,
  mcpServers = [],
  onSaveMcpServers,
  onTestMcpServer,
  skills = [],
  capabilities,
  initialDraft,
  onClearInitialDraft,
  modalOverlayOpen,
  projectInfo,
  projectServer,
  onChooseFolder,
  onUseCurrentFileFolder,
  onSelectThread,
  onCreateThread,
  onDeleteThread,
  onUpdateThreadSettings,
  onSendPrompt,
  onSteerPrompt,
  onEnqueuePrompt,
  onEditQueuedPrompt,
  onCancelQueuedPrompt,
  onReorderQueuedPrompt,
  onPromoteQueuedToSteer,
  onTransferThread,
  onListWorktrees,
  onHandoffToWorktree,
  onSaveSchedule,
  onDeleteSchedule,
  onRunScheduleNow,
  onCancelTurn,
  onRespondApproval,
  onAcceptTurn,
  onRevertTurn,
  onRevertSingleFile,
  onCompactThread,
  onOpenFileInEditor,
  onInsertCodeToEditor,
  onCopyText,
  onNotify,
}) => {
  const ja = locale === 'ja';
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTabId>('diff');
  const [workbenchWidthPct, setWorkbenchWidthPct] = useState<number>(38);
  const [inspectedFilePath, setInspectedFilePath] = useState<string | null>(
    activeEditorFilePath || null
  );
  const [inspectedDiff, setInspectedDiff] = useState<TurnChangedFile | null>(null);
  const [draftPermissionMode, setDraftPermissionMode] =
    useState<HarnessPermissionMode>('auto-edits');
  const [browserUrl, setBrowserUrl] = useState<string>(
    settings.builtinBrowserDefaultUrl || 'https://www.google.com'
  );

  // Header Popover states
  const [editingHeaderTitle, setEditingHeaderTitle] = useState(false);
  const [headerTitleDraft, setHeaderTitleDraft] = useState('');
  const [activePopover, setActivePopover] = useState<
    'menu' | 'worktree' | 'links' | 'delegate' | 'schedules' | 'policy' | 'mcp' | null
  >(null);
  const [powerHeaderMode, setPowerHeaderMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('onigiri-markdown.harness.powerHeader.v1') === 'true';
    } catch {
      return false;
    }
  });

  // Command Policy & MCP drafts
  const [newAllowPrefix, setNewAllowPrefix] = useState('');
  const [newDenyPattern, setNewDenyPattern] = useState('');
  const [mcpName, setMcpName] = useState('');
  const [mcpCmd, setMcpCmd] = useState('');
  const [mcpArgs, setMcpArgs] = useState('');
  const [mcpTestResult, setMcpTestResult] = useState<Record<string, string>>({});

  const tokenStats = useMemo(
    () => estimateThreadTokens(activeThread, activeTimeline),
    [activeThread, activeTimeline]
  );

  const handleCompact = useCallback(() => {
    if (!activeThread || !onCompactThread) return;
    void onCompactThread(activeThread.id)
      .then(() => {
        onNotify(
          ja
            ? '会話を要約してコンテキストを圧縮しました (/compact)'
            : 'Compacted thread context (/compact)'
        );
      })
      .catch((err) => onNotify(String(err)));
  }, [activeThread, onCompactThread, onNotify, ja]);

  const handleExportThreadMd = useCallback(() => {
    if (!activeThread) return;
    const md = exportThreadToMarkdown(activeThread, activeTimeline);
    onCopyText(md);
    onNotify(
      ja
        ? 'スレッド履歴を Markdown としてクリップボードにコピーしました'
        : 'Copied thread transcript as Markdown'
    );
  }, [activeThread, activeTimeline, onCopyText, onNotify, ja]);

  // Worktree state
  const [worktrees, setWorktrees] = useState<HarnessWorktreeInfo[]>([]);
  const [wtBranchInput, setWtBranchInput] = useState('');
  const [wtBaseRefInput, setWtBaseRefInput] = useState('');
  const [wtBusy, setWtBusy] = useState(false);

  // PR & Issue Link state
  const [newPrUrl, setNewPrUrl] = useState('');
  const [newIssueUrl, setNewIssueUrl] = useState('');

  // Delegate Subagent state
  const [delegateTitle, setDelegateTitle] = useState('');
  const [delegateTaskPrompt, setDelegateTaskPrompt] = useState('');
  const [delegateRole, setDelegateRole] = useState<
    'implementation' | 'research' | 'review' | 'test'
  >('implementation');
  const [delegateIsolation, setDelegateIsolation] = useState<'shared' | 'worktree'>('shared');

  // Schedule Task state
  const [schedTitle, setSchedTitle] = useState('');
  const [schedPrompt, setSchedPrompt] = useState('');
  const [schedType, setSchedType] = useState<'interval' | 'fixed_time' | 'once'>('interval');
  const [schedMinutes, setSchedMinutes] = useState('60');

  // Close native child webview whenever workbench or browser tab hides, or on unmount
  useEffect(() => {
    if (!showWorkbench || workbenchTab !== 'browser' || modalOverlayOpen) {
      void browserClose().catch(() => {});
    }
  }, [showWorkbench, workbenchTab, modalOverlayOpen]);

  useEffect(() => {
    return () => {
      void browserClose().catch(() => {});
    };
  }, []);

  // Automatically surface latest diff in workbench when a TurnDiff arrives
  useEffect(() => {
    for (let i = activeTimeline.length - 1; i >= 0; i--) {
      const entry = activeTimeline[i];
      if (entry.kind === 'turn_diff' && entry.files.length > 0 && !entry.reverted) {
        setInspectedDiff(entry.files[0]);
        break;
      }
    }
  }, [activeTimeline]);

  const effectiveWorkspaceRoot =
    activeThread?.worktreePath || activeThread?.workspaceRoot || workspaceRoot;
  const repoRoot = activeThread?.workspaceRoot || workspaceRoot;
  const effectiveProvider = (activeThread?.provider || aiConfig.provider) as AiProviderId;
  const effectiveModel =
    activeThread?.model ??
    aiConfig.models?.[effectiveProvider] ??
    aiConfig.model ??
    '';
  const effectivePermMode: HarnessPermissionMode =
    activeThread?.permissionMode || draftPermissionMode;

  const isRunning =
    activeThread?.status === 'running' || activeThread?.status === 'waiting_approval';

  const queuedCountByThread = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [tid, list] of Object.entries(queuedByThread)) {
      if (list && list.length > 0) out[tid] = list.length;
    }
    return out;
  }, [queuedByThread]);

  useEffect(() => {
    if (activePopover === 'worktree' && repoRoot && onListWorktrees) {
      void onListWorktrees(repoRoot).then((list) => setWorktrees(list));
    }
  }, [activePopover, repoRoot, onListWorktrees]);

  const startWorkbenchResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const shell = shellRef.current;
    if (!shell) return;

    const onMove = (ev: MouseEvent) => {
      const rect = shell.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rightPx = rect.right - ev.clientX;
      const pct = Math.min(62, Math.max(24, (rightPx / rect.width) * 100));
      setWorkbenchWidthPct(pct);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, []);

  const handleSelectProviderAndModel = (nextProvider: AiProviderId, nextModel: string) => {
    onAiConfigChange({
      ...aiConfig,
      provider: nextProvider,
      model: nextModel,
      models: { ...(aiConfig.models || {}), [nextProvider]: nextModel },
    });
    if (activeThread) {
      void onUpdateThreadSettings(activeThread.id, {
        provider: nextProvider,
        model: nextModel,
      }).catch((err) => onNotify(String(err)));
    }
  };

  const handleChangePermissionMode = (nextMode: HarnessPermissionMode) => {
    setDraftPermissionMode(nextMode);
    if (activeThread) {
      void onUpdateThreadSettings(activeThread.id, { permissionMode: nextMode }).catch(() => {});
    }
  };

  const handleSend = (
    content: string,
    contextFiles: string[],
    opts?: {
      images?: AttachedImageItem[];
      freshContext?: boolean;
      mode?: 'auto' | 'queue' | 'steer';
    }
  ) => {
    if (!effectiveWorkspaceRoot) return;
    const mode = opts?.mode ?? 'auto';

    if (mode === 'queue' && activeThread && onEnqueuePrompt) {
      onEnqueuePrompt(activeThread.id, {
        text: content,
        contextFiles,
        images: opts?.images,
        freshContext: opts?.freshContext,
      });
      onNotify(
        ja
          ? '送信キューに追加しました（現在のターン終了後に自動実行されます）'
          : 'Added to queue (will run automatically after current turn)'
      );
      return;
    }

    if (mode === 'steer' && activeThread && onSteerPrompt) {
      void onSteerPrompt({
        threadId: activeThread.id,
        workspaceRoot: effectiveWorkspaceRoot,
        content,
        provider: effectiveProvider,
        model: effectiveModel,
        permissionMode: effectivePermMode,
        contextFiles,
        images: opts?.images,
        freshContext: opts?.freshContext,
      }).catch((err) => onNotify(String(err)));
      return;
    }

    void onSendPrompt({
      threadId: activeThread?.id ?? null,
      workspaceRoot: effectiveWorkspaceRoot,
      content,
      provider: effectiveProvider,
      model: effectiveModel,
      permissionMode: effectivePermMode,
      contextFiles,
      images: opts?.images,
      freshContext: opts?.freshContext,
    }).catch((err) => onNotify(String(err)));
  };

  const handleExecutePlan = (planEntryId: string, rawPlan: string) => {
    if (!effectiveWorkspaceRoot) return;
    const execPrompt =
      locale === 'ja'
        ? `上記の計画に従って実装・編集を実行してください。\n\n# 承認された計画\n${rawPlan}`
        : `Proceed to implement the approved plan step by step.\n\n# Approved Plan\n${rawPlan}`;
    setDraftPermissionMode('auto-edits');
    void onSendPrompt({
      threadId: activeThread?.id ?? null,
      workspaceRoot: effectiveWorkspaceRoot,
      content: execPrompt,
      provider: effectiveProvider,
      model: effectiveModel,
      permissionMode: 'auto-edits',
      executePlanEntryId: planEntryId,
    }).catch((err) => onNotify(String(err)));
  };

  const handleDelegateSubagent = async () => {
    if (!repoRoot || !delegateTaskPrompt.trim()) return;
    const title =
      delegateTitle.trim() ||
      `[${delegateRole}] ${delegateTaskPrompt.trim().slice(0, 32)}`;
    const branchName =
      delegateIsolation === 'worktree'
        ? `subagent/${Date.now().toString(36)}`
        : undefined;
    try {
      const created = await onCreateThread({
        title,
        createWorktree: delegateIsolation === 'worktree',
        branch: branchName,
        parentThreadId: activeThread?.id,
      });
      const targetId = created && 'id' in created ? created.id : undefined;
      const targetWs =
        (created && 'worktreePath' in created && created.worktreePath) || repoRoot;
      setActivePopover(null);
      setDelegateTitle('');
      setDelegateTaskPrompt('');
      await onSendPrompt({
        threadId: targetId ?? null,
        workspaceRoot: targetWs,
        content: `[Role: ${delegateRole}]\n${delegateTaskPrompt.trim()}`,
        provider: effectiveProvider,
        model: effectiveModel,
        permissionMode: delegateRole === 'research' || delegateRole === 'review' ? 'plan' : effectivePermMode,
      });
    } catch (err) {
      onNotify(String(err));
    }
  };

  const handleCreateSchedule = async () => {
    if (!repoRoot || !schedPrompt.trim() || !onSaveSchedule) return;
    const now = Date.now();
    const mins = Math.max(1, parseInt(schedMinutes, 10) || 60);
    const everyMs = mins * 60_000;
    const task: HarnessScheduledTask = {
      id: `sched-${now}-${Math.random().toString(36).slice(2, 6)}`,
      title: schedTitle.trim() || schedPrompt.trim().slice(0, 36),
      prompt: schedPrompt.trim(),
      workspaceRoot: effectiveWorkspaceRoot || repoRoot,
      threadId: activeThread?.id ?? null,
      scheduleType: schedType,
      everyMs: schedType === 'interval' ? everyMs : null,
      runAt: schedType === 'once' ? now + everyMs : null,
      enabled: true,
      lastRunAt: null,
      nextRunAt: now + everyMs,
      createdAt: now,
    };
    try {
      await onSaveSchedule(task);
      setSchedTitle('');
      setSchedPrompt('');
      onNotify(ja ? 'スケジュールタスクを登録しました' : 'Scheduled task created');
    } catch (err) {
      onNotify(String(err));
    }
  };

  return (
    <div className="harness-shell" ref={shellRef}>
      {showSidebar && (
        <ThreadSidebar
          t={t}
          locale={locale}
          threads={threads}
          activeThreadId={activeThread?.id ?? null}
          workspaceRoot={workspaceRoot}
          queuedCountByThread={queuedCountByThread}
          onSelectThread={onSelectThread}
          onCreateThread={(opts) => {
            void onCreateThread(opts);
          }}
          onDeleteThread={onDeleteThread}
          onUpdateThread={(tid, patch) => {
            void onUpdateThreadSettings(tid, patch).catch((err) => onNotify(String(err)));
          }}
          onForkThread={(tid) => {
            if (!onTransferThread) return;
            void onTransferThread({ threadId: tid, action: 'fork' })
              .then(() =>
                onNotify(ja ? 'スレッドをフォークしました' : 'Thread forked')
              )
              .catch((err) => onNotify(String(err)));
          }}
          onMergeBackThread={(tid, targetId) => {
            if (!onTransferThread) return;
            void onTransferThread({
              threadId: tid,
              action: 'merge_back',
              targetThreadId: targetId,
            })
              .then(() =>
                onNotify(
                  ja ? '親スレッドへ結果をマージしました' : 'Merged context back to parent thread'
                )
              )
              .catch((err) => onNotify(String(err)));
          }}
        />
      )}

      <main className="harness-center">
        {activeThread && (
          <div
            className="harness-thread-header"
            style={{ position: 'relative', flexWrap: 'wrap', gap: 8 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
              {editingHeaderTitle ? (
                <input
                  type="text"
                  value={headerTitleDraft}
                  autoFocus
                  onChange={(e) => setHeaderTitleDraft(e.target.value)}
                  onBlur={() => {
                    setEditingHeaderTitle(false);
                    if (headerTitleDraft.trim()) {
                      void onUpdateThreadSettings(activeThread.id, {
                        title: headerTitleDraft.trim(),
                      });
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && headerTitleDraft.trim()) {
                      setEditingHeaderTitle(false);
                      void onUpdateThreadSettings(activeThread.id, {
                        title: headerTitleDraft.trim(),
                      });
                    }
                    if (e.key === 'Escape') setEditingHeaderTitle(false);
                  }}
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    padding: '2px 6px',
                    borderRadius: 4,
                    border: '1px solid var(--accent)',
                    background: 'var(--bg-primary)',
                    color: 'var(--fg-primary)',
                  }}
                />
              ) : (
                <div
                  className="harness-thread-header-title"
                  style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  onClick={() => {
                    setHeaderTitleDraft(activeThread.title);
                    setEditingHeaderTitle(true);
                  }}
                  title={ja ? 'クリックしてスレッド名を変更' : 'Click to rename thread'}
                >
                  <span>{activeThread.title}</span>
                  <Edit3 size={11} style={{ opacity: 0.5 }} />
                </div>
              )}

              {activeThread.parentThreadId && (
                <button
                  type="button"
                  className="mini-pill-btn"
                  onClick={() => {
                    if (activeThread.parentThreadId) {
                      onSelectThread(activeThread.parentThreadId);
                    }
                  }}
                  title={ja ? '親スレッドへ移動' : 'Go to parent thread'}
                >
                  <CornerUpLeft size={10} />
                  <span>{ja ? '親スレッド' : 'Parent'}</span>
                </button>
              )}

              {activeThread.parentThreadId && onTransferThread && (
                <button
                  type="button"
                  className="mini-pill-btn"
                  onClick={() => {
                    if (!activeThread.parentThreadId) return;
                    void onTransferThread({
                      threadId: activeThread.id,
                      action: 'merge_back',
                      targetThreadId: activeThread.parentThreadId,
                    })
                      .then(() =>
                        onNotify(
                          ja
                            ? '親スレッドへ結果をマージしました'
                            : 'Merged context back to parent thread'
                        )
                      )
                      .catch((err) => onNotify(String(err)));
                  }}
                  title={ja ? 'このスレッドの要約と変更結果を親スレッドへマージ' : 'Merge summary back into parent thread'}
                >
                  <Check size={10} />
                  <span>{ja ? '親へマージ' : 'Merge Back'}</span>
                </button>
              )}
            </div>

            {/* Decluttered Thread Header Controls (Simple vs Power mode + Overflow Menu) */}
            <div className="harness-thread-header-right">
              {/* Context Token Usage Gauge */}
              {tokenStats.totalTokens > 0 && (
                <button
                  type="button"
                  className="harness-context-gauge"
                  onClick={handleCompact}
                  title={
                    ja
                      ? `コンテキスト使用量: ${formatTokenCount(tokenStats.totalTokens)} / ${formatTokenCount(tokenStats.limit)} tokens (${tokenStats.percent}%) — クリックで /compact 圧縮`
                      : `Context usage: ${formatTokenCount(tokenStats.totalTokens)} / ${formatTokenCount(tokenStats.limit)} tokens (${tokenStats.percent}%) — click to /compact`
                  }
                >
                  <span className="harness-context-bar">
                    <span
                      className={`harness-context-fill ${
                        tokenStats.percent >= 80
                          ? 'is-high'
                          : tokenStats.percent >= 55
                            ? 'is-warn'
                            : ''
                      }`}
                      style={{ width: `${Math.max(4, tokenStats.percent)}%` }}
                    />
                  </span>
                  <span>{tokenStats.percent}%</span>
                </button>
              )}

              {/* Branch / Worktree badge (always lightweight & visible) */}
              {(activeThread.worktreePath || activeThread.branch || powerHeaderMode) && (
                <button
                  type="button"
                  className={`mini-pill-btn ${
                    activePopover === 'worktree' || activeThread.worktreePath ? 'is-active' : ''
                  }`}
                  onClick={() =>
                    setActivePopover((p) => (p === 'worktree' ? null : 'worktree'))
                  }
                  title={
                    activeThread.worktreePath
                      ? `Git Worktree: ${activeThread.worktreePath}`
                      : ja
                        ? 'Git Worktree 状態・別ブランチへのハンドオフ'
                        : 'Git Worktree status & handoff'
                  }
                >
                  <GitBranch size={11} />
                  <span>
                    {activeThread.worktreePath
                      ? `WT: ${activeThread.branch || 'worktree'}`
                      : activeThread.branch || 'Worktree'}
                  </span>
                </button>
              )}

              {/* Optional Power-User Inline Pills */}
              {powerHeaderMode && (
                <>
                  <button
                    type="button"
                    className={`mini-pill-btn ${
                      activePopover === 'links' ||
                      (activeThread.prUrls?.length || 0) + (activeThread.issueUrls?.length || 0) > 0
                        ? 'is-active'
                        : ''
                    }`}
                    onClick={() => setActivePopover((p) => (p === 'links' ? null : 'links'))}
                    title={ja ? 'PR・Issue リンク管理' : 'Linked PRs & Issues'}
                  >
                    <GitPullRequest size={11} />
                    <span>PR/Issue</span>
                  </button>

                  <button
                    type="button"
                    className={`mini-pill-btn ${activePopover === 'delegate' ? 'is-active' : ''}`}
                    onClick={() =>
                      setActivePopover((p) => (p === 'delegate' ? null : 'delegate'))
                    }
                    title={ja ? 'サブエージェントへタスク委任' : 'Delegate task to child agent'}
                  >
                    <Bot size={11} />
                    <span>{ja ? '委任' : 'Delegate'}</span>
                  </button>

                  <button
                    type="button"
                    className={`mini-pill-btn ${
                      activePopover === 'schedules' || schedules.some((s) => s.enabled)
                        ? 'is-active'
                        : ''
                    }`}
                    onClick={() =>
                      setActivePopover((p) => (p === 'schedules' ? null : 'schedules'))
                    }
                    title={ja ? 'スケジュール定期実行タスク' : 'Scheduled agent tasks'}
                  >
                    <CalendarClock size={11} />
                    <span>{ja ? '定期実行' : 'Schedule'}</span>
                  </button>
                </>
              )}

              {/* Primary Settle Toggle */}
              <button
                type="button"
                className={`mini-pill-btn ${activeThread.settled ? 'is-active' : ''}`}
                onClick={() => {
                  void onUpdateThreadSettings(activeThread.id, {
                    settled: !activeThread.settled,
                  });
                }}
                title={
                  activeThread.settled
                    ? ja
                      ? '進行中に戻す (Unsettle)'
                      : 'Unsettle'
                    : ja
                      ? '完了にする (Settle)'
                      : 'Settle thread'
                }
              >
                <Check size={11} />
                <span>{activeThread.settled ? (ja ? '完了済' : 'Settled') : ja ? '完了' : 'Settle'}</span>
              </button>

              {/* Overflow Actions Menu (⋯) */}
              <button
                type="button"
                className={`icon-btn ${activePopover === 'menu' ? 'is-active' : ''}`}
                style={{ width: 26, height: 26 }}
                onClick={() => setActivePopover((p) => (p === 'menu' ? null : 'menu'))}
                title={ja ? 'スレッド操作・設定メニュー' : 'Thread actions & agent settings'}
                aria-label={ja ? 'スレッド操作メニュー' : 'Thread actions menu'}
              >
                <MoreHorizontal size={14} />
              </button>
            </div>

            {/* Overflow Actions Menu */}
            {activePopover === 'menu' && (
              <div className="harness-header-overflow-menu" role="menu">
                <button
                  type="button"
                  className="harness-header-menu-item"
                  onClick={() => setActivePopover('worktree')}
                >
                  <GitBranch size={13} />
                  <span>{ja ? 'Git Worktree・ブランチ分離' : 'Git Worktree & Handoff'}</span>
                </button>
                <button
                  type="button"
                  className="harness-header-menu-item"
                  onClick={() => setActivePopover('delegate')}
                >
                  <Bot size={13} />
                  <span>{ja ? 'サブエージェントへタスク委任' : 'Delegate Subagent Task'}</span>
                </button>
                <button
                  type="button"
                  className="harness-header-menu-item"
                  onClick={() => setActivePopover('schedules')}
                >
                  <CalendarClock size={13} />
                  <span>
                    {ja ? '定期実行スケジュール' : 'Scheduled Tasks'}
                    {schedules.length > 0 ? ` (${schedules.length})` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  className="harness-header-menu-item"
                  onClick={() => setActivePopover('links')}
                >
                  <GitPullRequest size={13} />
                  <span>{ja ? 'PR・Issue リンク管理' : 'PR & Issue Links'}</span>
                </button>
                <div className="harness-header-menu-sep" />
                <button
                  type="button"
                  className="harness-header-menu-item"
                  onClick={() => setActivePopover('policy')}
                >
                  <ShieldCheck size={13} />
                  <span>{ja ? 'コマンド自動許可 / 禁止ルール' : 'Command Allowlist / Denylist'}</span>
                </button>
                <button
                  type="button"
                  className="harness-header-menu-item"
                  onClick={() => setActivePopover('mcp')}
                >
                  <Plug size={13} />
                  <span>
                    {ja ? 'MCP サーバー管理' : 'MCP Servers'}
                    {mcpServers.length > 0 ? ` (${mcpServers.filter((s) => s.enabled).length})` : ''}
                  </span>
                </button>
                <div className="harness-header-menu-sep" />
                {onCompactThread && (
                  <button
                    type="button"
                    className="harness-header-menu-item"
                    onClick={() => {
                      setActivePopover(null);
                      handleCompact();
                    }}
                  >
                    <Minimize2 size={13} />
                    <span>{ja ? '会話を要約・圧縮 (/compact)' : 'Compact Context (/compact)'}</span>
                  </button>
                )}
                {onTransferThread && (
                  <button
                    type="button"
                    className="harness-header-menu-item"
                    onClick={() => {
                      setActivePopover(null);
                      void onTransferThread({ threadId: activeThread.id, action: 'fork' })
                        .then(() => onNotify(ja ? 'スレッドをフォークしました' : 'Thread forked'))
                        .catch((err) => onNotify(String(err)));
                    }}
                  >
                    <GitFork size={13} />
                    <span>{ja ? 'このスレッドをフォーク' : 'Fork Thread'}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="harness-header-menu-item"
                  onClick={() => {
                    setActivePopover(null);
                    handleExportThreadMd();
                  }}
                >
                  <Download size={13} />
                  <span>{ja ? 'Markdown としてコピー' : 'Copy Thread as Markdown'}</span>
                </button>
                <button
                  type="button"
                  className={`harness-header-menu-item ${activeThread.pinned ? 'is-active' : ''}`}
                  onClick={() => {
                    setActivePopover(null);
                    void onUpdateThreadSettings(activeThread.id, { pinned: !activeThread.pinned });
                  }}
                >
                  <Pin size={13} />
                  <span>
                    {activeThread.pinned
                      ? ja
                        ? 'ピン留めを解除'
                        : 'Unpin Thread'
                      : ja
                        ? 'スレッドをピン留め'
                        : 'Pin Thread'}
                  </span>
                </button>
                <div className="harness-header-menu-sep" />
                <button
                  type="button"
                  className={`harness-header-menu-item ${powerHeaderMode ? 'is-active' : ''}`}
                  onClick={() => {
                    setPowerHeaderMode((prev) => {
                      const next = !prev;
                      try {
                        localStorage.setItem('onigiri-markdown.harness.powerHeader.v1', String(next));
                      } catch {
                        // ignore
                      }
                      return next;
                    });
                  }}
                >
                  <SlidersHorizontal size={13} />
                  <span>
                    {powerHeaderMode
                      ? ja
                        ? 'ヘッダー表示: パワー (シンプルに戻す)'
                        : 'Header: Power (Switch to Simple)'
                      : ja
                        ? 'ヘッダー表示: シンプル (パワー表示へ)'
                        : 'Header: Simple (Show Power Pills)'}
                  </span>
                </button>
              </div>
            )}

            {/* Command Policy Popover */}
            {activePopover === 'policy' && commandPolicy && onUpdateCommandPolicy && (
              <div className="harness-header-popover">
                <div className="harness-popover-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <ShieldCheck size={14} style={{ color: 'var(--accent)' }} />
                    <span>{ja ? 'コマンド自動許可 / 禁止ルール' : 'Command Allowlist / Denylist'}</span>
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 20, height: 20 }}
                    onClick={() => setActivePopover(null)}
                  >
                    <X size={12} />
                  </button>
                </div>
                <div className="harness-popover-desc">
                  {ja
                    ? '許可プレフィックスに一致する安全な単一コマンドは確認なしで自動実行されます。禁止パターンは常にブロックされます。'
                    : 'Safe single commands matching Allowlist prefixes auto-run without prompts. Denylist patterns are always blocked.'}
                </div>

                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--fg-secondary)' }}>
                  {ja ? '自動許可プレフィックス (Allowlist)' : 'Auto-Allow Prefixes'}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, maxHeight: 84, overflowY: 'auto' }}>
                  {commandPolicy.allowPrefixes.map((p) => (
                    <span key={p} className="harness-file-chip">
                      <span>{p}</span>
                      <button
                        type="button"
                        style={{ border: 'none', background: 'transparent', color: 'inherit', padding: 0, cursor: 'pointer', display: 'inline-flex' }}
                        onClick={() =>
                          onUpdateCommandPolicy({
                            ...commandPolicy,
                            allowPrefixes: commandPolicy.allowPrefixes.filter((x) => x !== p),
                          })
                        }
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <input
                    type="text"
                    className="harness-popover-input"
                    value={newAllowPrefix}
                    onChange={(e) => setNewAllowPrefix(e.target.value)}
                    placeholder={ja ? '例: pnpm test / pytest' : 'e.g. pnpm test / pytest'}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newAllowPrefix.trim()) {
                        onUpdateCommandPolicy({
                          ...commandPolicy,
                          allowPrefixes: [...new Set([...commandPolicy.allowPrefixes, newAllowPrefix.trim()])],
                        });
                        setNewAllowPrefix('');
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="secondary-btn compact-btn"
                    onClick={() => {
                      if (!newAllowPrefix.trim()) return;
                      onUpdateCommandPolicy({
                        ...commandPolicy,
                        allowPrefixes: [...new Set([...commandPolicy.allowPrefixes, newAllowPrefix.trim()])],
                      });
                      setNewAllowPrefix('');
                    }}
                  >
                    <Plus size={11} />
                  </button>
                </div>

                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--fg-secondary)', marginTop: 4 }}>
                  {ja ? '禁止パターン (Denylist)' : 'Blocked Patterns (Denylist)'}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, maxHeight: 72, overflowY: 'auto' }}>
                  {commandPolicy.denyPatterns.map((d) => (
                    <span key={d} className="harness-file-chip" style={{ borderColor: 'rgba(239,68,68,0.4)' }}>
                      <span>{d}</span>
                      <button
                        type="button"
                        style={{ border: 'none', background: 'transparent', color: 'inherit', padding: 0, cursor: 'pointer', display: 'inline-flex' }}
                        onClick={() =>
                          onUpdateCommandPolicy({
                            ...commandPolicy,
                            denyPatterns: commandPolicy.denyPatterns.filter((x) => x !== d),
                          })
                        }
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <input
                    type="text"
                    className="harness-popover-input"
                    value={newDenyPattern}
                    onChange={(e) => setNewDenyPattern(e.target.value)}
                    placeholder={ja ? '例: rm -rf' : 'e.g. rm -rf'}
                  />
                  <button
                    type="button"
                    className="secondary-btn compact-btn"
                    onClick={() => {
                      if (!newDenyPattern.trim()) return;
                      onUpdateCommandPolicy({
                        ...commandPolicy,
                        denyPatterns: [...new Set([...commandPolicy.denyPatterns, newDenyPattern.trim()])],
                      });
                      setNewDenyPattern('');
                    }}
                  >
                    <Plus size={11} />
                  </button>
                </div>

                <button
                  type="button"
                  className="mini-pill-btn"
                  style={{ alignSelf: 'flex-end', marginTop: 2 }}
                  onClick={() =>
                    onUpdateCommandPolicy({
                      allowPrefixes: [...DEFAULT_COMMAND_ALLOW_PREFIXES],
                      denyPatterns: [...DEFAULT_COMMAND_DENY_PATTERNS],
                    })
                  }
                >
                  {ja ? '既定ルールに戻す' : 'Reset Defaults'}
                </button>
              </div>
            )}

            {/* MCP Servers Popover */}
            {activePopover === 'mcp' && onSaveMcpServers && (
              <div className="harness-header-popover">
                <div className="harness-popover-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Plug size={14} style={{ color: 'var(--accent)' }} />
                    <span>{ja ? 'MCP サーバー接続 (stdio)' : 'MCP Servers (stdio)'}</span>
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 20, height: 20 }}
                    onClick={() => setActivePopover(null)}
                  >
                    <X size={12} />
                  </button>
                </div>
                <div className="harness-popover-desc">
                  {ja
                    ? '有効な MCP サーバーのツールが API エージェントに自動登録されます。'
                    : 'Tools from enabled MCP servers are automatically exposed to API agents.'}
                </div>

                {mcpServers.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 150, overflowY: 'auto' }}>
                    {mcpServers.map((srv) => (
                      <div
                        key={srv.id}
                        style={{
                          padding: '6px 8px',
                          borderRadius: 6,
                          border: '1px solid var(--border)',
                          background: 'var(--bg-elevated)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input
                            type="checkbox"
                            checked={srv.enabled}
                            onChange={(e) =>
                              onSaveMcpServers(
                                mcpServers.map((x) =>
                                  x.id === srv.id ? { ...x, enabled: e.target.checked } : x
                                )
                              )
                            }
                          />
                          <strong style={{ fontSize: 12, flex: 1 }}>{srv.name}</strong>
                          {onTestMcpServer && (
                            <button
                              type="button"
                              className="mini-pill-btn"
                              onClick={() => {
                                setMcpTestResult((prev) => ({
                                  ...prev,
                                  [srv.id]: ja ? '接続テスト中…' : 'Testing…',
                                }));
                                void onTestMcpServer(srv)
                                  .then((tools) =>
                                    setMcpTestResult((prev) => ({
                                      ...prev,
                                      [srv.id]: ja
                                        ? `OK (${tools.length} ツール検出)`
                                        : `OK (${tools.length} tools)`,
                                    }))
                                  )
                                  .catch((err) =>
                                    setMcpTestResult((prev) => ({
                                      ...prev,
                                      [srv.id]: `Error: ${String(err).slice(0, 80)}`,
                                    }))
                                  );
                              }}
                            >
                              {ja ? 'テスト' : 'Test'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 20, height: 20 }}
                            onClick={() =>
                              onSaveMcpServers(mcpServers.filter((x) => x.id !== srv.id))
                            }
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                        <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--fg-muted)' }}>
                          {srv.command} {srv.args.join(' ')}
                        </div>
                        {mcpTestResult[srv.id] && (
                          <div style={{ fontSize: 11, color: 'var(--accent)' }}>
                            {mcpTestResult[srv.id]}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
                  <input
                    type="text"
                    className="harness-popover-input"
                    value={mcpName}
                    onChange={(e) => setMcpName(e.target.value)}
                    placeholder={ja ? 'サーバー名 (例: github / filesystem)' : 'Server name (e.g. github)'}
                  />
                  <input
                    type="text"
                    className="harness-popover-input"
                    value={mcpCmd}
                    onChange={(e) => setMcpCmd(e.target.value)}
                    placeholder={ja ? 'コマンド (例: npx)' : 'Command (e.g. npx)'}
                  />
                  <input
                    type="text"
                    className="harness-popover-input"
                    value={mcpArgs}
                    onChange={(e) => setMcpArgs(e.target.value)}
                    placeholder={ja ? '引数 (スペース区切り、例: -y @modelcontextprotocol/server-memory)' : 'Args (space-separated)'}
                  />
                  <button
                    type="button"
                    className="primary-btn compact-btn"
                    disabled={!mcpName.trim() || !mcpCmd.trim()}
                    onClick={() => {
                      const nextSrv: HarnessMcpServerConfig = {
                        id: `mcp-${Date.now()}`,
                        name: mcpName.trim(),
                        command: mcpCmd.trim(),
                        args: mcpArgs.trim() ? mcpArgs.trim().split(/\s+/) : [],
                        enabled: true,
                      };
                      onSaveMcpServers([...mcpServers, nextSrv]);
                      setMcpName('');
                      setMcpCmd('');
                      setMcpArgs('');
                    }}
                  >
                    <Plus size={12} />
                    <span>{ja ? 'MCP サーバーを追加' : 'Add MCP Server'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Header Popovers */}
            {activePopover === 'worktree' && (
              <div
                className="harness-perm-popover"
                style={{
                  position: 'absolute',
                  top: '100%',
                  right: 12,
                  zIndex: 140,
                  width: 340,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 12 }}>
                    {ja ? 'Git Worktree 分離・ハンドオフ' : 'Git Worktree Status & Handoff'}
                  </strong>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 20, height: 20 }}
                    onClick={() => setActivePopover(null)}
                  >
                    <X size={12} />
                  </button>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--fg-secondary)' }}>
                  {activeThread.worktreePath
                    ? ja
                      ? `現在 Worktree に接続中: ${activeThread.worktreePath}`
                      : `Attached to Worktree: ${activeThread.worktreePath}`
                    : ja
                      ? '現在メインのワークスペースルートで動作中です。別ブランチの Worktree へ移動すると他スレッドと並列で編集できます。'
                      : 'Running in main workspace checkout. Hand off to an isolated worktree to edit in parallel.'}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <input
                    type="text"
                    value={wtBranchInput}
                    onChange={(e) => setWtBranchInput(e.target.value)}
                    placeholder={ja ? '新しいブランチ名 (例: feat/agent-fix)' : 'New branch name (e.g. feat/agent-fix)'}
                    style={{
                      fontSize: 12,
                      padding: '5px 8px',
                      borderRadius: 5,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-primary)',
                      color: 'var(--fg-primary)',
                    }}
                  />
                  <input
                    type="text"
                    value={wtBaseRefInput}
                    onChange={(e) => setWtBaseRefInput(e.target.value)}
                    placeholder={ja ? 'ベース Ref (任意、例: HEAD / origin/main)' : 'Base ref (optional, e.g. HEAD / origin/main)'}
                    style={{
                      fontSize: 12,
                      padding: '5px 8px',
                      borderRadius: 5,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-primary)',
                      color: 'var(--fg-primary)',
                    }}
                  />
                  <button
                    type="button"
                    className="primary-btn compact-btn"
                    disabled={!wtBranchInput.trim() || wtBusy || !onHandoffToWorktree}
                    onClick={async () => {
                      if (!onHandoffToWorktree || !wtBranchInput.trim()) return;
                      setWtBusy(true);
                      try {
                        await onHandoffToWorktree(
                          activeThread.id,
                          wtBranchInput.trim(),
                          wtBaseRefInput.trim() || undefined
                        );
                        setWtBranchInput('');
                        setWtBaseRefInput('');
                        setActivePopover(null);
                        onNotify(
                          ja
                            ? 'スレッドを新しい Git Worktree へハンドオフしました'
                            : 'Handed off thread to new Git worktree'
                        );
                      } catch (err) {
                        onNotify(String(err));
                      } finally {
                        setWtBusy(false);
                      }
                    }}
                  >
                    <GitBranch size={12} />
                    <span>
                      {wtBusy
                        ? ja
                          ? '作成中…'
                          : 'Creating…'
                        : ja
                          ? 'このスレッドを Worktree へ移動'
                          : 'Hand Off Thread to Worktree'}
                    </span>
                  </button>
                </div>

                {worktrees.length > 0 && (
                  <div
                    style={{
                      marginTop: 4,
                      paddingTop: 6,
                      borderTop: '1px solid var(--border-subtle)',
                      maxHeight: 130,
                      overflowY: 'auto',
                    }}
                  >
                    <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginBottom: 4 }}>
                      {ja ? 'リポジトリ内の Worktree 一覧' : 'Repository Worktrees'}
                    </div>
                    {worktrees.map((wt) => (
                      <div
                        key={wt.path}
                        style={{
                          fontSize: 11,
                          padding: '3px 0',
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 6,
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>{wt.branch || '(detached)'}</span>
                        <span
                          style={{
                            color: 'var(--fg-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={wt.path}
                        >
                          {wt.headSha} · {wt.path.split(/[/\\]/).pop()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activePopover === 'links' && (
              <div
                className="harness-perm-popover"
                style={{
                  position: 'absolute',
                  top: '100%',
                  right: 12,
                  zIndex: 140,
                  width: 340,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 12 }}>
                    {ja ? '関連 Pull Request / Issue リンク' : 'Linked Pull Requests & Issues'}
                  </strong>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 20, height: 20 }}
                    onClick={() => setActivePopover(null)}
                  >
                    <X size={12} />
                  </button>
                </div>

                {/* PR List */}
                <div style={{ display: 'flex', gap: 4 }}>
                  <input
                    type="text"
                    value={newPrUrl}
                    onChange={(e) => setNewPrUrl(e.target.value)}
                    placeholder={ja ? 'PR URL または #番号 を追加…' : 'Add PR URL or #number…'}
                    style={{
                      flex: 1,
                      fontSize: 11.5,
                      padding: '4px 7px',
                      borderRadius: 5,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-primary)',
                      color: 'var(--fg-primary)',
                    }}
                  />
                  <button
                    type="button"
                    className="primary-btn compact-btn"
                    onClick={() => {
                      const val = newPrUrl.trim();
                      if (!val) return;
                      const next = Array.from(new Set([...(activeThread.prUrls || []), val]));
                      void onUpdateThreadSettings(activeThread.id, { prUrls: next });
                      setNewPrUrl('');
                    }}
                  >
                    <Plus size={12} />
                  </button>
                </div>
                {(activeThread.prUrls || []).map((url) => (
                  <div
                    key={url}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: 11.5,
                      padding: '3px 6px',
                      borderRadius: 4,
                      background: 'var(--bg-primary)',
                    }}
                  >
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                        color: 'var(--accent)',
                      }}
                      onClick={() => {
                        if (url.startsWith('http://') || url.startsWith('https://')) {
                          void openInExternalBrowser(url);
                        }
                      }}
                    >
                      PR: {url}
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 18, height: 18 }}
                      onClick={() => {
                        const next = (activeThread.prUrls || []).filter((u) => u !== url);
                        void onUpdateThreadSettings(activeThread.id, { prUrls: next });
                      }}
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}

                {/* Issue List */}
                <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                  <input
                    type="text"
                    value={newIssueUrl}
                    onChange={(e) => setNewIssueUrl(e.target.value)}
                    placeholder={ja ? 'Issue URL または キー (例: #12) を追加…' : 'Add Issue URL or key…'}
                    style={{
                      flex: 1,
                      fontSize: 11.5,
                      padding: '4px 7px',
                      borderRadius: 5,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-primary)',
                      color: 'var(--fg-primary)',
                    }}
                  />
                  <button
                    type="button"
                    className="primary-btn compact-btn"
                    onClick={() => {
                      const val = newIssueUrl.trim();
                      if (!val) return;
                      const next = Array.from(new Set([...(activeThread.issueUrls || []), val]));
                      void onUpdateThreadSettings(activeThread.id, { issueUrls: next });
                      setNewIssueUrl('');
                    }}
                  >
                    <Plus size={12} />
                  </button>
                </div>
                {(activeThread.issueUrls || []).map((url) => (
                  <div
                    key={url}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: 11.5,
                      padding: '3px 6px',
                      borderRadius: 4,
                      background: 'var(--bg-primary)',
                    }}
                  >
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                        color: 'var(--accent)',
                      }}
                      onClick={() => {
                        if (url.startsWith('http://') || url.startsWith('https://')) {
                          void openInExternalBrowser(url);
                        }
                      }}
                    >
                      Issue: {url}
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 18, height: 18 }}
                      onClick={() => {
                        const next = (activeThread.issueUrls || []).filter((u) => u !== url);
                        void onUpdateThreadSettings(activeThread.id, { issueUrls: next });
                      }}
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {activePopover === 'delegate' && (
              <div
                className="harness-perm-popover"
                style={{
                  position: 'absolute',
                  top: '100%',
                  right: 12,
                  zIndex: 140,
                  width: 350,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 12 }}>
                    {ja ? '子エージェントへサブタスクを委任 (Delegate Task)' : 'Delegate Task to Child Agent'}
                  </strong>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 20, height: 20 }}
                    onClick={() => setActivePopover(null)}
                  >
                    <X size={12} />
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 6 }}>
                  <select
                    value={delegateRole}
                    onChange={(e) =>
                      setDelegateRole(
                        e.target.value as 'implementation' | 'research' | 'review' | 'test'
                      )
                    }
                    style={{
                      flex: 1,
                      fontSize: 11.5,
                      padding: '4px 6px',
                      borderRadius: 5,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-primary)',
                      color: 'var(--fg-primary)',
                    }}
                  >
                    <option value="implementation">{ja ? '実装 (Implementation)' : 'Implementation'}</option>
                    <option value="research">{ja ? '調査 (Research - ReadOnly)' : 'Research (Read-Only)'}</option>
                    <option value="review">{ja ? 'レビュー (Review - ReadOnly)' : 'Review (Read-Only)'}</option>
                    <option value="test">{ja ? 'テスト検証 (Test)' : 'Test'}</option>
                  </select>

                  <select
                    value={delegateIsolation}
                    onChange={(e) => setDelegateIsolation(e.target.value as 'shared' | 'worktree')}
                    style={{
                      flex: 1,
                      fontSize: 11.5,
                      padding: '4px 6px',
                      borderRadius: 5,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-primary)',
                      color: 'var(--fg-primary)',
                    }}
                  >
                    <option value="shared">{ja ? '共有チェックアウト' : 'Shared Checkout'}</option>
                    <option value="worktree">{ja ? '分離 Git Worktree' : 'Isolated Worktree'}</option>
                  </select>
                </div>

                <input
                  type="text"
                  value={delegateTitle}
                  onChange={(e) => setDelegateTitle(e.target.value)}
                  placeholder={ja ? '子スレッドのタイトル（任意）' : 'Child thread title (optional)'}
                  style={{
                    fontSize: 11.5,
                    padding: '5px 8px',
                    borderRadius: 5,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-primary)',
                    color: 'var(--fg-primary)',
                  }}
                />

                <textarea
                  rows={3}
                  value={delegateTaskPrompt}
                  onChange={(e) => setDelegateTaskPrompt(e.target.value)}
                  placeholder={ja ? '委任するタスク指示を入力…' : 'Describe the task for the child agent…'}
                  style={{
                    fontSize: 12,
                    padding: '6px 8px',
                    borderRadius: 5,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-primary)',
                    color: 'var(--fg-primary)',
                    resize: 'vertical',
                  }}
                />

                <button
                  type="button"
                  className="primary-btn compact-btn"
                  disabled={!delegateTaskPrompt.trim()}
                  onClick={() => void handleDelegateSubagent()}
                >
                  <Play size={12} />
                  <span>{ja ? '子エージェントを起動' : 'Launch Delegated Agent'}</span>
                </button>
              </div>
            )}

            {activePopover === 'schedules' && (
              <div
                className="harness-perm-popover"
                style={{
                  position: 'absolute',
                  top: '100%',
                  right: 12,
                  zIndex: 140,
                  width: 360,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 12 }}>
                    {ja ? 'スケジュール定期実行タスク' : 'Scheduled Agent Tasks'}
                  </strong>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 20, height: 20 }}
                    onClick={() => setActivePopover(null)}
                  >
                    <X size={12} />
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 6 }}>
                  <select
                    value={schedType}
                    onChange={(e) =>
                      setSchedType(e.target.value as 'interval' | 'fixed_time' | 'once')
                    }
                    style={{
                      fontSize: 11.5,
                      padding: '4px 6px',
                      borderRadius: 5,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-primary)',
                      color: 'var(--fg-primary)',
                    }}
                  >
                    <option value="interval">{ja ? '周期実行 (分間隔)' : 'Interval (minutes)'}</option>
                    <option value="once">{ja ? '1回のみ実行 (分後)' : 'Run Once (after mins)'}</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={schedMinutes}
                    onChange={(e) => setSchedMinutes(e.target.value)}
                    style={{
                      width: 75,
                      fontSize: 11.5,
                      padding: '4px 6px',
                      borderRadius: 5,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-primary)',
                      color: 'var(--fg-primary)',
                    }}
                  />
                  <span style={{ fontSize: 11.5, alignSelf: 'center', color: 'var(--fg-muted)' }}>
                    {ja ? '分' : 'min'}
                  </span>
                </div>

                <input
                  type="text"
                  value={schedTitle}
                  onChange={(e) => setSchedTitle(e.target.value)}
                  placeholder={ja ? 'タスク名（例: 定期テスト＆Lintチェック）' : 'Task title'}
                  style={{
                    fontSize: 11.5,
                    padding: '5px 8px',
                    borderRadius: 5,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-primary)',
                    color: 'var(--fg-primary)',
                  }}
                />

                <textarea
                  rows={2}
                  value={schedPrompt}
                  onChange={(e) => setSchedPrompt(e.target.value)}
                  placeholder={ja ? '自動実行するプロンプトを入力…' : 'Prompt to run on schedule…'}
                  style={{
                    fontSize: 11.5,
                    padding: '5px 8px',
                    borderRadius: 5,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-primary)',
                    color: 'var(--fg-primary)',
                  }}
                />

                <button
                  type="button"
                  className="primary-btn compact-btn"
                  disabled={!schedPrompt.trim()}
                  onClick={() => void handleCreateSchedule()}
                >
                  <Plus size={12} />
                  <span>{ja ? 'スケジュール追加' : 'Add Schedule'}</span>
                </button>

                {schedules.length > 0 && (
                  <div
                    style={{
                      marginTop: 4,
                      paddingTop: 6,
                      borderTop: '1px solid var(--border-subtle)',
                      maxHeight: 150,
                      overflowY: 'auto',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                    }}
                  >
                    {schedules.map((sc) => (
                      <div
                        key={sc.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          padding: '4px 6px',
                          borderRadius: 5,
                          background: 'var(--bg-primary)',
                          fontSize: 11.5,
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontWeight: 600,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {sc.title}
                          </div>
                          <div style={{ fontSize: 10, color: 'var(--fg-muted)' }}>
                            {sc.scheduleType} · {sc.enabled ? (ja ? '有効' : 'Enabled') : ja ? '停止中' : 'Paused'}
                          </div>
                        </div>
                        <div style={{ display: 'inline-flex', gap: 3 }}>
                          {onRunScheduleNow && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 22, height: 22 }}
                              title={ja ? '今すぐ実行' : 'Run now'}
                              onClick={() => {
                                void onRunScheduleNow(sc);
                                setActivePopover(null);
                              }}
                            >
                              <Play size={11} />
                            </button>
                          )}
                          {onDeleteSchedule && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 22, height: 22, color: '#ef4444' }}
                              title={ja ? '削除' : 'Delete'}
                              onClick={() => void onDeleteSchedule(sc.id)}
                            >
                              <Trash2 size={11} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <ThreadTimeline
          t={t}
          locale={locale}
          workspaceRoot={effectiveWorkspaceRoot}
          activeFilePath={activeEditorFilePath}
          activeFileTitle={activeEditorFileTitle}
          thread={activeThread}
          entries={activeTimeline}
          onChooseFolder={onChooseFolder}
          onUseCurrentFileFolder={onUseCurrentFileFolder}
          onStarterPrompt={(prompt) => handleSend(prompt, activeEditorFilePath ? [activeEditorFilePath] : [])}
          onExecutePlan={handleExecutePlan}
          onRespondApproval={(aid, dec) => {
            void onRespondApproval(aid, dec).catch((err) => onNotify(String(err)));
          }}
          onAllowCommandPrefix={(aid, prefix) => {
            onAddCommandAllowPrefix?.(prefix);
            void onRespondApproval(aid, 'allow').catch((err) => onNotify(String(err)));
            onNotify(
              ja
                ? `「${prefix}」を自動許可リストに追加しました`
                : `Added "${prefix}" to command Allowlist`
            );
          }}
          onAcceptDiff={(diffId) => {
            if (!activeThread) return;
            void onAcceptTurn(activeThread.id, diffId).catch((err) => onNotify(String(err)));
          }}
          onRevertDiff={(diffId) => {
            if (!activeThread) return;
            void onRevertTurn(activeThread.id, diffId)
              .then(() => onNotify(t.harness.revertedToast))
              .catch((err) => onNotify(String(err)));
          }}
          onRevertSingleFile={
            onRevertSingleFile
              ? (diffId, fp) => {
                  if (!activeThread) return;
                  void onRevertSingleFile(activeThread.id, diffId, fp)
                    .then(() =>
                      onNotify(
                        ja
                          ? `ファイルを元に戻しました: ${fp.split(/[/\\]/).pop()}`
                          : `Reverted file: ${fp.split(/[/\\]/).pop()}`
                      )
                    )
                    .catch((err) => onNotify(String(err)));
                }
              : undefined
          }
          onContinueSteps={() =>
            handleSend(
              ja ? '残りのステップを続けて完了させてください。' : 'Continue and finish the remaining steps.',
              []
            )
          }
          onInspectFile={(fp) => {
            setInspectedFilePath(fp);
            setWorkbenchTab('preview');
            onShowWorkbenchChange(true);
          }}
          onInspectDiffFile={(df) => {
            setInspectedDiff(df);
            setInspectedFilePath(df.path);
            setWorkbenchTab('diff');
            onShowWorkbenchChange(true);
          }}
          onCopyText={onCopyText}
          onInsertCodeToEditor={onInsertCodeToEditor}
          onForkFromEntry={(entryId) => {
            if (!activeThread || !onTransferThread) return;
            void onTransferThread({
              threadId: activeThread.id,
              action: 'fork',
              upToEntryId: entryId,
            })
              .then(() =>
                onNotify(
                  ja
                    ? '指定した時点からスレッドをフォークしました'
                    : 'Forked thread from selected checkpoint'
                )
              )
              .catch((err) => onNotify(String(err)));
          }}
          onSelectChildThread={onSelectThread}
        />

        <HarnessComposer
          t={t}
          locale={locale}
          disabled={!effectiveWorkspaceRoot}
          isRunning={isRunning}
          provider={effectiveProvider}
          model={effectiveModel}
          permissionMode={effectivePermMode}
          aiConfig={aiConfig}
          capabilities={capabilities}
          workspaceEntries={workspaceEntries}
          activeEditorFilePath={activeEditorFilePath}
          activeEditorFileTitle={activeEditorFileTitle}
          activeEditorSelection={activeEditorSelection}
          skills={skills}
          initialDraft={initialDraft}
          queuedMessages={activeQueue}
          onClearInitialDraft={onClearInitialDraft}
          onSelectProviderAndModel={handleSelectProviderAndModel}
          onChangePermissionMode={handleChangePermissionMode}
          onSend={handleSend}
          onStop={() => {
            if (activeThread) void onCancelTurn(activeThread.id);
          }}
          onEditQueued={(itemId, newText) => {
            if (activeThread && onEditQueuedPrompt) {
              onEditQueuedPrompt(activeThread.id, itemId, newText);
            }
          }}
          onCancelQueued={(itemId) => {
            if (activeThread && onCancelQueuedPrompt) {
              onCancelQueuedPrompt(activeThread.id, itemId);
            }
          }}
          onReorderQueued={(itemId, dir) => {
            if (activeThread && onReorderQueuedPrompt) {
              onReorderQueuedPrompt(activeThread.id, itemId, dir);
            }
          }}
          onPromoteQueuedToSteer={(itemId) => {
            if (activeThread && effectiveWorkspaceRoot && onPromoteQueuedToSteer) {
              onPromoteQueuedToSteer(activeThread.id, itemId, effectiveWorkspaceRoot);
            }
          }}
          onSlashAction={(act) => {
            if (act === 'fork' && activeThread && onTransferThread) {
              void onTransferThread({ threadId: activeThread.id, action: 'fork' });
            } else if (act === 'worktree') {
              setActivePopover('worktree');
            } else if (act === 'delegate') {
              setActivePopover('delegate');
            } else if (act === 'schedule') {
              setActivePopover('schedules');
            } else if (act === 'compact') {
              handleCompact();
            } else if (act === 'export') {
              handleExportThreadMd();
            } else if (act === 'policy') {
              setActivePopover('policy');
            } else if (act === 'mcp') {
              setActivePopover('mcp');
            }
          }}
        />
      </main>

      {showWorkbench && (
        <>
          <div
            className="split-resizer"
            onMouseDown={startWorkbenchResize}
            role="separator"
            aria-orientation="vertical"
          />
          <HarnessWorkbenchPane
            t={t}
            locale={locale}
            theme={theme}
            settings={settings}
            widthPercent={workbenchWidthPct}
            activeTab={workbenchTab}
            onTabChange={setWorkbenchTab}
            onClose={() => onShowWorkbenchChange(false)}
            workspaceRoot={effectiveWorkspaceRoot}
            workspaceEntries={workspaceEntries}
            inspectedFilePath={inspectedFilePath}
            onSelectFilePath={setInspectedFilePath}
            inspectedDiff={inspectedDiff}
            onOpenInEditor={onOpenFileInEditor}
            browserUrl={browserUrl}
            onBrowserUrlChange={setBrowserUrl}
            browserVisible={showWorkbench && !modalOverlayOpen}
            projectInfo={projectInfo}
            projectServer={projectServer}
            onNotify={onNotify}
          />
        </>
      )}
    </div>
  );
};
