import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiCapabilities,
  AiProviderConfig,
  AiProviderId,
  EditorSettings,
  HarnessCommandPolicy,
  HarnessEventPayload,
  HarnessMcpServerConfig,
  HarnessMcpToolInfo,
  HarnessPermissionMode,
  HarnessQueuedMessage,
  HarnessScheduledTask,
  HarnessSkillItem,
  HarnessThread,
  HarnessTimelineEntry,
  HarnessWorktreeInfo,
} from '../types';
import { appendAiAuditEntry } from '../utils/aiAuditLog';
import { buildAiMemoryPromptBlock } from '../utils/aiMemory';
import { detectAndRedactSecrets } from '../utils/aiPrivacy';
import { loadWorkspaceAiRules } from '../utils/aiProjectRules';
import {
  loadCommandPolicy,
  parseSkillMarkdown,
  saveCommandPolicy,
} from '../utils/harnessHelpers';
import {
  detectAiCapabilities,
  harnessAcceptTurn,
  harnessCancelTurn,
  harnessCompactThread,
  harnessCreateThread,
  harnessDeleteSchedule,
  harnessDeleteThread,
  harnessGetTimeline,
  harnessListSchedules,
  harnessListSkills,
  harnessListThreads,
  harnessListWorktrees,
  harnessMcpListTools,
  harnessRespondApproval,
  harnessRevertSingleFile,
  harnessRevertTurn,
  harnessSaveSchedule,
  harnessSendMessage,
  harnessSendNotification,
  harnessTransferThread,
  harnessUpdateThread,
  harnessWorktreeHandoff,
  isTauri,
  listenHarnessEvents,
} from '../utils/platform';

const ACTIVE_HARNESS_THREAD_KEY = 'onigiri-markdown.harness.activeThreadId.v1';
const HARNESS_MCP_SERVERS_KEY = 'onigiri-markdown.harness.mcpServers.v1';

function loadMcpServers(): HarnessMcpServerConfig[] {
  try {
    const raw = localStorage.getItem(HARNESS_MCP_SERVERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface UseHarnessParams {
  aiConfig: AiProviderConfig;
  settings: EditorSettings;
  dirtyFilePaths: string[];
  onWorkspaceFilesChanged?: (workspaceRoot: string, paths: string[]) => void;
}

export function useHarness({
  aiConfig,
  settings,
  dirtyFilePaths,
  onWorkspaceFilesChanged,
}: UseHarnessParams) {
  const [threads, setThreads] = useState<HarnessThread[]>([]);
  const [activeThreadId, setActiveThreadIdState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_HARNESS_THREAD_KEY) || null;
    } catch {
      return null;
    }
  });
  const [timelineByThread, setTimelineByThread] = useState<Record<string, HarnessTimelineEntry[]>>(
    {}
  );
  const [queuedByThread, setQueuedByThread] = useState<Record<string, HarnessQueuedMessage[]>>({});
  const [schedules, setSchedules] = useState<HarnessScheduledTask[]>([]);
  const [capabilities, setCapabilities] = useState<AiCapabilities | null>(null);
  const [loadingCapabilities, setLoadingCapabilities] = useState(false);
  const [commandPolicy, setCommandPolicyState] = useState<HarnessCommandPolicy>(() =>
    loadCommandPolicy()
  );
  const [mcpServers, setMcpServersState] = useState<HarnessMcpServerConfig[]>(() =>
    loadMcpServers()
  );
  const [skills, setSkills] = useState<HarnessSkillItem[]>([]);

  const prevStatusByThreadRef = useRef<Record<string, string>>({});
  const commandPolicyRef = useRef(commandPolicy);
  commandPolicyRef.current = commandPolicy;
  const mcpServersRef = useRef(mcpServers);
  mcpServersRef.current = mcpServers;

  const activeThreadIdRef = useRef<string | null>(activeThreadId);
  activeThreadIdRef.current = activeThreadId;

  const queuedByThreadRef = useRef(queuedByThread);
  queuedByThreadRef.current = queuedByThread;

  const onWsChangedRef = useRef(onWorkspaceFilesChanged);
  onWsChangedRef.current = onWorkspaceFilesChanged;

  const setActiveThreadId = useCallback((id: string | null) => {
    setActiveThreadIdState(id);
    try {
      if (id) {
        localStorage.setItem(ACTIVE_HARNESS_THREAD_KEY, id);
      } else {
        localStorage.removeItem(ACTIVE_HARNESS_THREAD_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const refreshCapabilities = useCallback(async () => {
    if (!isTauri()) return;
    setLoadingCapabilities(true);
    try {
      const caps = await detectAiCapabilities();
      setCapabilities(caps);
    } catch {
      // ignore
    } finally {
      setLoadingCapabilities(false);
    }
  }, []);

  const refreshThreads = useCallback(async () => {
    if (!isTauri()) return;
    try {
      const list = await harnessListThreads();
      setThreads(list);
      setActiveThreadIdState((prev) => {
        if (prev && list.some((t) => t.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch {
      // ignore
    }
  }, []);

  const loadThreadTimeline = useCallback(async (threadId: string) => {
    if (!isTauri() || !threadId) return;
    try {
      const entries = await harnessGetTimeline(threadId);
      setTimelineByThread((prev) => ({ ...prev, [threadId]: entries }));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    void refreshThreads();
    void refreshCapabilities();
    void harnessListSchedules()
      .then((list) => setSchedules(list))
      .catch(() => {});
  }, [refreshThreads, refreshCapabilities]);

  useEffect(() => {
    if (!activeThreadId || !isTauri()) return;
    void loadThreadTimeline(activeThreadId);
    const current = threads.find((t) => t.id === activeThreadId);
    if (current?.unread) {
      void harnessUpdateThread({ threadId: activeThreadId, unread: false }).catch(() => {});
    }
  }, [activeThreadId, loadThreadTimeline, threads]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;

    void listenHarnessEvents((payload: HarnessEventPayload) => {
      if (disposed) return;
      switch (payload.type) {
        case 'threads_changed': {
          const sorted = [...payload.threads].sort((a, b) => b.updatedAt - a.updatedAt);
          setThreads(sorted);
          if (
            activeThreadIdRef.current &&
            !sorted.some((t) => t.id === activeThreadIdRef.current)
          ) {
            setActiveThreadId(sorted[0]?.id ?? null);
          }
          break;
        }
        case 'thread_updated': {
          const updated = payload.thread;
          const isCurrent = activeThreadIdRef.current === updated.id;
          const prevStatus = prevStatusByThreadRef.current[updated.id];
          prevStatusByThreadRef.current[updated.id] = updated.status;

          // Desktop OS notification when a background turn finishes or needs approval
          const becameAttention =
            prevStatus === 'running' &&
            (updated.status === 'completed' ||
              updated.status === 'error' ||
              updated.status === 'waiting_approval');
          if (becameAttention && (document.hidden || !isCurrent)) {
            const notifTitle =
              updated.status === 'waiting_approval'
                ? 'Onigiri Agent — Approval Needed'
                : updated.status === 'error'
                  ? 'Onigiri Agent — Error'
                  : 'Onigiri Agent — Completed';
            void harnessSendNotification(notifTitle, updated.title);
          }

          const normalized = isCurrent && updated.unread ? { ...updated, unread: false } : updated;
          if (isCurrent && updated.unread) {
            void harnessUpdateThread({ threadId: updated.id, unread: false }).catch(() => {});
          }
          setThreads((prev) => {
            const exists = prev.some((t) => t.id === normalized.id);
            const next = exists
              ? prev.map((t) => (t.id === normalized.id ? normalized : t))
              : [normalized, ...prev];
            return next.sort((a, b) => b.updatedAt - a.updatedAt);
          });
          break;
        }
        case 'entry_upserted': {
          const { threadId, entry } = payload;
          setTimelineByThread((prev) => {
            const list = prev[threadId] ?? [];
            const idx = list.findIndex((e) => e.id === entry.id);
            const nextList =
              idx >= 0 ? list.map((e, i) => (i === idx ? entry : e)) : [...list, entry];
            return { ...prev, [threadId]: nextList };
          });
          break;
        }
        case 'workspace_files_changed': {
          onWsChangedRef.current?.(payload.workspaceRoot, payload.paths);
          break;
        }
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    const handleCleared = () => {
      setThreads([]);
      setTimelineByThread({});
      setQueuedByThread({});
      setSchedules([]);
      setActiveThreadId(null);
    };
    window.addEventListener('onigiri:ai-threads-cleared', handleCleared);

    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener('onigiri:ai-threads-cleared', handleCleared);
    };
  }, [setActiveThreadId]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId]
  );

  const activeTimeline = useMemo(
    () => (activeThreadId ? timelineByThread[activeThreadId] ?? [] : []),
    [activeThreadId, timelineByThread]
  );

  const activeQueue = useMemo(
    () => (activeThreadId ? queuedByThread[activeThreadId] ?? [] : []),
    [activeThreadId, queuedByThread]
  );

  const selectThread = useCallback(
    (threadId: string) => {
      setActiveThreadId(threadId);
      void loadThreadTimeline(threadId);
    },
    [setActiveThreadId, loadThreadTimeline]
  );

  const createNewThread = useCallback(
    async (
      workspaceRoot: string,
      opts?: {
        title?: string;
        provider?: AiProviderId | string;
        model?: string;
        permissionMode?: HarnessPermissionMode;
        worktreePath?: string;
        branch?: string;
        createWorktree?: boolean;
        baseRef?: string;
        parentThreadId?: string;
      }
    ): Promise<HarnessThread> => {
      const provider = (opts?.provider || aiConfig.provider) as AiProviderId;
      const model =
        opts?.model ??
        aiConfig.models?.[provider] ??
        aiConfig.model ??
        '';
      const created = await harnessCreateThread({
        title: opts?.title,
        workspaceRoot,
        provider,
        model,
        permissionMode: opts?.permissionMode ?? 'auto-edits',
        worktreePath: opts?.worktreePath,
        branch: opts?.branch,
        createWorktree: opts?.createWorktree,
        baseRef: opts?.baseRef,
        parentThreadId: opts?.parentThreadId,
      });
      setThreads((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
      setTimelineByThread((prev) => ({ ...prev, [created.id]: [] }));
      setActiveThreadId(created.id);
      return created;
    },
    [aiConfig, setActiveThreadId]
  );

  const updateThreadSettings = useCallback(
    async (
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
    ) => {
      const updated = await harnessUpdateThread({ threadId, ...patch });
      setThreads((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      return updated;
    },
    []
  );

  const removeThread = useCallback(
    async (threadId: string) => {
      await harnessDeleteThread(threadId);
      setThreads((prev) => {
        const remaining = prev.filter((t) => t.id !== threadId);
        if (activeThreadIdRef.current === threadId) {
          setActiveThreadId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
      setTimelineByThread((prev) => {
        const copy = { ...prev };
        delete copy[threadId];
        return copy;
      });
    },
    [setActiveThreadId]
  );

  const sendPrompt = useCallback(
    async (params: {
      threadId?: string | null;
      workspaceRoot: string;
      content: string;
      provider?: string;
      model?: string;
      permissionMode?: HarnessPermissionMode;
      contextFiles?: string[];
      images?: Array<{ path: string; name: string; mimeType: string; base64: string }>;
      executePlanEntryId?: string;
      freshContext?: boolean;
    }) => {
      let targetThreadId = params.threadId || activeThreadIdRef.current;
      const existing = targetThreadId ? threads.find((t) => t.id === targetThreadId) : null;

      if (!targetThreadId || !existing) {
        const created = await createNewThread(params.workspaceRoot, {
          provider: params.provider,
          model: params.model,
          permissionMode: params.permissionMode,
        });
        targetThreadId = created.id;
      }

      const resolvedThread = threads.find((t) => t.id === targetThreadId);
      const effectiveProvider = (params.provider ||
        resolvedThread?.provider ||
        aiConfig.provider) as AiProviderId;
      const effectiveModel =
        params.model ??
        resolvedThread?.model ??
        aiConfig.models?.[effectiveProvider] ??
        aiConfig.model ??
        '';
      const wsRoot = resolvedThread?.workspaceRoot || params.workspaceRoot;

      const redactSecrets = settings.aiAutoRedactSecrets !== false;
      const promptToSend = redactSecrets
        ? detectAndRedactSecrets(params.content).redactedText
        : params.content;

      const extraBlocks: string[] = [];
      const rules = await loadWorkspaceAiRules(wsRoot, settings.aiProjectRulesEnabled !== false);
      if (rules?.promptBlock) {
        extraBlocks.push(rules.promptBlock);
      }
      const memBlock = buildAiMemoryPromptBlock(wsRoot, settings.aiMemoryEnabled !== false);
      if (memBlock) {
        extraBlocks.push(memBlock);
      }

      const startedAt = Date.now();
      const updated = await harnessSendMessage({
        threadId: targetThreadId,
        content: promptToSend,
        provider: effectiveProvider,
        model: effectiveModel,
        permissionMode: params.permissionMode,
        apiKey: aiConfig.apiKeys?.[effectiveProvider],
        baseUrl: aiConfig.baseUrls?.[effectiveProvider],
        customCliCmd: aiConfig.customCliCmd,
        systemPromptExtra: extraBlocks.length > 0 ? extraBlocks.join('\n\n') : undefined,
        contextFiles: params.contextFiles ?? [],
        dirtyPaths: dirtyFilePaths,
        images: params.images ?? [],
        executePlanEntryId: params.executePlanEntryId,
        freshContext: params.freshContext ?? false,
        commandAllowPrefixes: commandPolicyRef.current.allowPrefixes,
        commandDenyPatterns: commandPolicyRef.current.denyPatterns,
        mcpServers: mcpServersRef.current.filter((s) => s.enabled),
      });

      appendAiAuditEntry(
        {
          source: 'harness',
          label: updated.title,
          provider: effectiveProvider,
          model: effectiveModel,
          promptPreview: promptToSend,
          responsePreview: '(running in AI Agent thread)',
          durationMs: Date.now() - startedAt,
        },
        settings.aiAuditLogEnabled !== false
      );

      setActiveThreadId(updated.id);
      return updated;
    },
    [aiConfig, createNewThread, dirtyFilePaths, setActiveThreadId, settings, threads]
  );

  const cancelTurn = useCallback(async (threadId: string) => {
    await harnessCancelTurn(threadId);
  }, []);

  const respondApproval = useCallback(
    async (approvalId: string, decision: 'allow' | 'allow_session' | 'deny' | string) => {
      await harnessRespondApproval(approvalId, decision);
    },
    []
  );

  const revertTurn = useCallback(async (threadId: string, diffEntryId: string) => {
    return harnessRevertTurn(threadId, diffEntryId);
  }, []);

  const revertSingleFile = useCallback(
    async (threadId: string, diffEntryId: string, filePath: string) => {
      return harnessRevertSingleFile(threadId, diffEntryId, filePath);
    },
    []
  );

  const compactThread = useCallback(async (threadId: string, customSummary?: string) => {
    const updated = await harnessCompactThread(threadId, customSummary);
    setThreads((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    return updated;
  }, []);

  const updateCommandPolicy = useCallback((next: HarnessCommandPolicy) => {
    setCommandPolicyState(next);
    saveCommandPolicy(next);
  }, []);

  const addCommandAllowPrefix = useCallback((prefix: string) => {
    const trimmed = prefix.trim();
    if (!trimmed) return;
    setCommandPolicyState((prev) => {
      if (prev.allowPrefixes.includes(trimmed)) return prev;
      const next = { ...prev, allowPrefixes: [...prev.allowPrefixes, trimmed] };
      saveCommandPolicy(next);
      return next;
    });
  }, []);

  const saveMcpServers = useCallback((next: HarnessMcpServerConfig[]) => {
    setMcpServersState(next);
    try {
      localStorage.setItem(HARNESS_MCP_SERVERS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const testMcpServer = useCallback(
    async (server: HarnessMcpServerConfig): Promise<HarnessMcpToolInfo[]> => {
      return harnessMcpListTools(server);
    },
    []
  );

  const refreshSkills = useCallback(async (workspaceRoot: string | null) => {
    if (!workspaceRoot || !isTauri()) {
      setSkills([]);
      return;
    }
    const rawFiles = await harnessListSkills(workspaceRoot);
    setSkills(rawFiles.map((f) => parseSkillMarkdown(f.path, f.content)));
  }, []);

  const activeWsRoot = activeThread?.worktreePath || activeThread?.workspaceRoot || null;
  useEffect(() => {
    void refreshSkills(activeWsRoot);
  }, [activeWsRoot, refreshSkills]);

  const acceptTurn = useCallback(async (threadId: string, diffEntryId: string) => {
    await harnessAcceptTurn(threadId, diffEntryId);
  }, []);

  const enqueuePrompt = useCallback(
    (
      threadId: string,
      item: {
        text: string;
        contextFiles?: string[];
        images?: Array<{ path: string; name: string; mimeType: string; base64: string }>;
        freshContext?: boolean;
      }
    ) => {
      const entry: HarnessQueuedMessage = {
        id: `qmsg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text: item.text,
        contextFiles: item.contextFiles ?? [],
        images: item.images ?? [],
        freshContext: item.freshContext,
        createdAt: Date.now(),
      };
      setQueuedByThread((prev) => ({
        ...prev,
        [threadId]: [...(prev[threadId] ?? []), entry],
      }));
      return entry;
    },
    []
  );

  const editQueuedPrompt = useCallback((threadId: string, itemId: string, text: string) => {
    setQueuedByThread((prev) => ({
      ...prev,
      [threadId]: (prev[threadId] ?? []).map((q) => (q.id === itemId ? { ...q, text } : q)),
    }));
  }, []);

  const cancelQueuedPrompt = useCallback((threadId: string, itemId: string) => {
    setQueuedByThread((prev) => ({
      ...prev,
      [threadId]: (prev[threadId] ?? []).filter((q) => q.id !== itemId),
    }));
  }, []);

  const reorderQueuedPrompt = useCallback(
    (threadId: string, itemId: string, direction: 'up' | 'down') => {
      setQueuedByThread((prev) => {
        const list = [...(prev[threadId] ?? [])];
        const idx = list.findIndex((q) => q.id === itemId);
        if (idx < 0) return prev;
        const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (swapIdx < 0 || swapIdx >= list.length) return prev;
        const tmp = list[idx];
        list[idx] = list[swapIdx];
        list[swapIdx] = tmp;
        return { ...prev, [threadId]: list };
      });
    },
    []
  );

  const steerPrompt = useCallback(
    async (params: {
      threadId: string;
      workspaceRoot: string;
      content: string;
      provider?: string;
      model?: string;
      permissionMode?: HarnessPermissionMode;
      contextFiles?: string[];
      images?: Array<{ path: string; name: string; mimeType: string; base64: string }>;
      freshContext?: boolean;
    }) => {
      await harnessCancelTurn(params.threadId).catch(() => {});
      await new Promise((r) => setTimeout(r, 260));
      return sendPrompt(params);
    },
    [sendPrompt]
  );

  const promoteQueuedToSteer = useCallback(
    async (threadId: string, itemId: string, workspaceRoot: string) => {
      const list = queuedByThreadRef.current[threadId] ?? [];
      const target = list.find((q) => q.id === itemId);
      if (!target) return;
      setQueuedByThread((prev) => ({
        ...prev,
        [threadId]: (prev[threadId] ?? []).filter((q) => q.id !== itemId),
      }));
      await steerPrompt({
        threadId,
        workspaceRoot,
        content: target.text,
        contextFiles: target.contextFiles,
        images: target.images,
        freshContext: target.freshContext,
      });
    },
    [steerPrompt]
  );

  // Auto-dequeue next queued prompt when a thread settles to completed / idle / cancelled
  useEffect(() => {
    for (const t of threads) {
      if (t.status === 'running' || t.status === 'waiting_approval') continue;
      const qList = queuedByThread[t.id];
      if (qList && qList.length > 0) {
        const nextItem = qList[0];
        setQueuedByThread((prev) => ({
          ...prev,
          [t.id]: (prev[t.id] ?? []).slice(1),
        }));
        void sendPrompt({
          threadId: t.id,
          workspaceRoot: t.worktreePath || t.workspaceRoot,
          content: nextItem.text,
          provider: t.provider,
          model: t.model,
          permissionMode: t.permissionMode,
          contextFiles: nextItem.contextFiles,
          images: nextItem.images,
          freshContext: nextItem.freshContext,
        }).catch(() => {});
        break;
      }
    }
  }, [threads, queuedByThread, sendPrompt]);

  const transferThread = useCallback(
    async (request: {
      threadId: string;
      action: 'fork' | 'merge_back';
      targetThreadId?: string;
      title?: string;
      upToEntryId?: string;
    }) => {
      const resultThread = await harnessTransferThread(request);
      await refreshThreads();
      setActiveThreadId(resultThread.id);
      await loadThreadTimeline(resultThread.id);
      return resultThread;
    },
    [refreshThreads, setActiveThreadId, loadThreadTimeline]
  );

  const listWorktrees = useCallback(async (workspaceRoot: string): Promise<HarnessWorktreeInfo[]> => {
    return harnessListWorktrees(workspaceRoot);
  }, []);

  const handoffToWorktree = useCallback(
    async (threadId: string, branch: string, baseRef?: string) => {
      const updated = await harnessWorktreeHandoff(threadId, branch, baseRef);
      setThreads((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      await loadThreadTimeline(threadId);
      return updated;
    },
    [loadThreadTimeline]
  );

  const saveSchedule = useCallback(async (task: HarnessScheduledTask) => {
    const nextList = await harnessSaveSchedule(task);
    setSchedules(nextList);
    return nextList;
  }, []);

  const deleteSchedule = useCallback(async (scheduleId: string) => {
    const nextList = await harnessDeleteSchedule(scheduleId);
    setSchedules(nextList);
    return nextList;
  }, []);

  const runScheduleNow = useCallback(
    async (task: HarnessScheduledTask) => {
      const now = Date.now();
      const updatedTask: HarnessScheduledTask = {
        ...task,
        lastRunAt: now,
        enabled: task.scheduleType === 'once' ? false : task.enabled,
        nextRunAt:
          task.scheduleType === 'interval' && task.everyMs
            ? now + Math.max(60_000, task.everyMs)
            : task.nextRunAt,
      };
      await saveSchedule(updatedTask);
      return sendPrompt({
        threadId: task.threadId || null,
        workspaceRoot: task.workspaceRoot,
        content: task.prompt,
      });
    },
    [saveSchedule, sendPrompt]
  );

  // Background ticker for due scheduled tasks & snooze expiry
  useEffect(() => {
    if (!isTauri()) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      // Auto-unsnooze expired threads
      for (const th of threads) {
        if (th.snoozedUntil && th.snoozedUntil <= now) {
          void updateThreadSettings(th.id, { clearSnooze: true }).catch(() => {});
        }
      }
      // Run due schedules
      for (const sc of schedules) {
        if (sc.enabled && sc.nextRunAt && sc.nextRunAt <= now) {
          void runScheduleNow(sc).catch(() => {});
          break;
        }
      }
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [threads, schedules, updateThreadSettings, runScheduleNow]);

  return {
    threads,
    activeThreadId,
    activeThread,
    activeTimeline,
    activeQueue,
    queuedByThread,
    schedules,
    capabilities,
    loadingCapabilities,
    refreshCapabilities,
    refreshThreads,
    selectThread,
    createNewThread,
    updateThreadSettings,
    removeThread,
    sendPrompt,
    steerPrompt,
    enqueuePrompt,
    editQueuedPrompt,
    cancelQueuedPrompt,
    reorderQueuedPrompt,
    promoteQueuedToSteer,
    transferThread,
    listWorktrees,
    handoffToWorktree,
    saveSchedule,
    deleteSchedule,
    runScheduleNow,
    cancelTurn,
    respondApproval,
    revertTurn,
    revertSingleFile,
    compactThread,
    acceptTurn,
    commandPolicy,
    updateCommandPolicy,
    addCommandAllowPrefix,
    mcpServers,
    saveMcpServers,
    testMcpServer,
    skills,
    refreshSkills,
  };
}
