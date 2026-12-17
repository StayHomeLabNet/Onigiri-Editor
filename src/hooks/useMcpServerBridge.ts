import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import type {
  AppMode,
  DocumentTab,
  Locale,
  Snapshot,
  ThemeId,
  WorkspaceSurface,
} from '../types';
import { extractHeadings } from '../utils/markdown';
import {
  applyMcpDocumentEdit,
  loadMcpServerPreferences,
  saveMcpServerPreferences,
  searchOpenTabsContent,
  sliceLinesRange,
  type McpDocumentEditMode,
  type McpServerPreferences,
} from '../utils/mcpServerHelpers';
import {
  isTauri,
  listenMcpServerRequests,
  mcpServerGetStatus,
  mcpServerRegenerateToken,
  mcpServerRespond,
  mcpServerStart,
  mcpServerStop,
  mcpServerUpdateOptions,
  saveMarkdownFile,
  type McpServerBridgeRequest,
  type McpServerStatus,
} from '../utils/platform';
import { resolveEffectiveLanguageId } from '../utils/language';

export interface UseMcpServerBridgeParams {
  tabs: DocumentTab[];
  activeTab: DocumentTab;
  activeTabId: string;
  workspaceRoot: string | null;
  mode: AppMode;
  workspaceSurface: WorkspaceSurface;
  theme: ThemeId;
  locale: Locale;
  editorSelectionRange: { from: number; to: number } | null;
  setTabs: React.Dispatch<React.SetStateAction<DocumentTab[]>>;
  setActiveTabId: React.Dispatch<React.SetStateAction<string>>;
  openPathInTab: (filePath: string) => Promise<unknown> | void;
  handleGoToLine: (line: number) => void;
  notify: (msg: string) => void;
  mcpEditedToast: string;
}

export interface McpServerController {
  prefs: McpServerPreferences;
  status: McpServerStatus | null;
  busy: boolean;
  error: string | null;
  updatePrefs: (patch: Partial<McpServerPreferences>) => Promise<void>;
  startServer: () => Promise<void>;
  stopServer: () => Promise<void>;
  refreshStatus: () => Promise<void>;
  regenerateToken: () => Promise<void>;
}

export function useMcpServerBridge({
  tabs,
  activeTab,
  activeTabId,
  workspaceRoot,
  mode,
  workspaceSurface,
  theme,
  locale,
  editorSelectionRange,
  setTabs,
  setActiveTabId,
  openPathInTab,
  handleGoToLine,
  notify,
  mcpEditedToast,
}: UseMcpServerBridgeParams): McpServerController {
  const [prefs, setPrefs] = useState<McpServerPreferences>(() => loadMcpServerPreferences());
  const [status, setStatus] = useState<McpServerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const stateRef = useRef({
    tabs,
    activeTab,
    activeTabId,
    workspaceRoot,
    mode,
    workspaceSurface,
    theme,
    locale,
    editorSelectionRange,
    openPathInTab,
    handleGoToLine,
    notify,
    mcpEditedToast,
  });
  stateRef.current = {
    tabs,
    activeTab,
    activeTabId,
    workspaceRoot,
    mode,
    workspaceSurface,
    theme,
    locale,
    editorSelectionRange,
    openPathInTab,
    handleGoToLine,
    notify,
    mcpEditedToast,
  };

  useEffect(() => {
    saveMcpServerPreferences(prefs);
  }, [prefs]);

  const refreshStatus = useCallback(async () => {
    if (!isTauri()) return;
    const st = await mcpServerGetStatus();
    if (st) setStatus(st);
  }, []);

  const startServer = useCallback(async () => {
    if (!isTauri()) return;
    setBusy(true);
    setError(null);
    try {
      const p = prefsRef.current;
      const st = await mcpServerStart({
        port: p.port,
        allowWrite: p.allowWrite,
        requireAuth: p.requireAuth,
      });
      setStatus(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, []);

  const stopServer = useCallback(async () => {
    if (!isTauri()) return;
    setBusy(true);
    setError(null);
    try {
      const st = await mcpServerStop();
      setStatus(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, []);

  const updatePrefs = useCallback(async (patch: Partial<McpServerPreferences>) => {
    const next: McpServerPreferences = {
      ...prefsRef.current,
      ...patch,
    };
    prefsRef.current = next;
    setPrefs(next);

    if (
      isTauri() &&
      (patch.allowWrite !== undefined || patch.requireAuth !== undefined)
    ) {
      try {
        const st = await mcpServerUpdateOptions({
          allowWrite: next.allowWrite,
          requireAuth: next.requireAuth,
        });
        setStatus(st);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
  }, []);

  const regenerateToken = useCallback(async () => {
    if (!isTauri()) return;
    setBusy(true);
    setError(null);
    try {
      const st = await mcpServerRegenerateToken();
      setStatus(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, []);

  // Load initial status and auto-start if configured
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void (async () => {
      const initial = await mcpServerGetStatus();
      if (!active) return;
      if (initial) setStatus(initial);
      const p = prefsRef.current;
      if (p.autoStart && !initial?.running) {
        try {
          const st = await mcpServerStart({
            port: p.port,
            allowWrite: p.allowWrite,
            requireAuth: p.requireAuth,
          });
          if (active) setStatus(st);
        } catch (err) {
          if (active) setError(err instanceof Error ? err.message : String(err));
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const resolveTab = useCallback((tabId?: unknown, path?: unknown): DocumentTab | null => {
    const s = stateRef.current;
    if (typeof tabId === 'string' && tabId.trim()) {
      return s.tabs.find((tab) => tab.id === tabId.trim()) ?? null;
    }
    if (typeof path === 'string' && path.trim()) {
      const needle = path.trim().replace(/\\/g, '/').toLowerCase();
      return (
        s.tabs.find((tab) => {
          const fp = (tab.filePath || '').replace(/\\/g, '/').toLowerCase();
          return fp === needle || fp.endsWith(`/${needle}`) || tab.title.toLowerCase() === needle;
        }) ?? null
      );
    }
    return s.activeTab ?? null;
  }, []);

  // Handle incoming MCP tool requests from Rust HTTP server
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;

    const handleBridgeRequest = async (req: McpServerBridgeRequest) => {
      const s = stateRef.current;
      const params = (req.params || {}) as Record<string, unknown>;
      try {
        let result: unknown;
        switch (req.method) {
          case 'get_editor_status': {
            const langId =
              resolveEffectiveLanguageId({
                fileName: s.activeTab.title,
                filePath: s.activeTab.filePath,
                content: s.activeTab.content,
                languageOverride: s.activeTab.languageOverride,
              }) ?? 'plaintext';
            result = {
              app: 'Onigiri Editor',
              mode: s.mode,
              workspaceSurface: s.workspaceSurface,
              theme: s.theme,
              locale: s.locale,
              workspaceRoot: s.workspaceRoot,
              openTabCount: s.tabs.length,
              allowWrite: prefsRef.current.allowWrite,
              activeTab: {
                id: s.activeTab.id,
                title: s.activeTab.title,
                filePath: s.activeTab.filePath ?? null,
                isDirty: s.activeTab.content !== s.activeTab.savedContent,
                language: langId,
                cursorLine: s.activeTab.cursorLine,
                cursorCol: s.activeTab.cursorCol,
                lineCount: s.activeTab.content.split('\n').length,
                charCount: s.activeTab.content.length,
              },
            };
            break;
          }

          case 'list_open_tabs': {
            result = {
              activeTabId: s.activeTabId,
              tabs: s.tabs.map((tab) => {
                const langId =
                  resolveEffectiveLanguageId({
                    fileName: tab.title,
                    filePath: tab.filePath,
                    content: tab.content,
                    languageOverride: tab.languageOverride,
                  }) ?? 'plaintext';
                return {
                  id: tab.id,
                  title: tab.title,
                  filePath: tab.filePath ?? null,
                  isActive: tab.id === s.activeTabId,
                  isDirty: tab.content !== tab.savedContent,
                  language: langId,
                  lineCount: tab.content.split('\n').length,
                  charCount: tab.content.length,
                  cursorLine: tab.cursorLine,
                  cursorCol: tab.cursorCol,
                };
              }),
            };
            break;
          }

          case 'get_active_document': {
            const tab = s.activeTab;
            const langId =
              resolveEffectiveLanguageId({
                fileName: tab.title,
                filePath: tab.filePath,
                content: tab.content,
                languageOverride: tab.languageOverride,
              }) ?? 'plaintext';
            const sliced = sliceLinesRange(
              tab.content,
              typeof params.startLine === 'number' ? params.startLine : undefined,
              typeof params.endLine === 'number' ? params.endLine : undefined
            );
            const sel = s.editorSelectionRange;
            const selectedText =
              sel && sel.to > sel.from
                ? tab.content.slice(
                    Math.max(0, sel.from),
                    Math.min(tab.content.length, sel.to)
                  )
                : '';
            result = {
              id: tab.id,
              title: tab.title,
              filePath: tab.filePath ?? null,
              language: langId,
              isDirty: tab.content !== tab.savedContent,
              cursorLine: tab.cursorLine,
              cursorCol: tab.cursorCol,
              selection: selectedText,
              startLine: sliced.startLine,
              endLine: sliced.endLine,
              totalLines: sliced.totalLines,
              headings: extractHeadings(tab.content),
              content: sliced.text,
            };
            break;
          }

          case 'read_tab': {
            const tab = resolveTab(params.tabId, params.path);
            if (!tab) {
              throw new Error('Matching open tab not found.');
            }
            const langId =
              resolveEffectiveLanguageId({
                fileName: tab.title,
                filePath: tab.filePath,
                content: tab.content,
                languageOverride: tab.languageOverride,
              }) ?? 'plaintext';
            const sliced = sliceLinesRange(
              tab.content,
              typeof params.startLine === 'number' ? params.startLine : undefined,
              typeof params.endLine === 'number' ? params.endLine : undefined
            );
            result = {
              id: tab.id,
              title: tab.title,
              filePath: tab.filePath ?? null,
              language: langId,
              isDirty: tab.content !== tab.savedContent,
              startLine: sliced.startLine,
              endLine: sliced.endLine,
              totalLines: sliced.totalLines,
              content: sliced.text,
            };
            break;
          }

          case 'get_outline': {
            const tab = resolveTab(params.tabId, undefined);
            if (!tab) {
              throw new Error('Target tab not found.');
            }
            result = {
              tabId: tab.id,
              title: tab.title,
              filePath: tab.filePath ?? null,
              headings: extractHeadings(tab.content),
            };
            break;
          }

          case 'search_open_tabs': {
            result = searchOpenTabsContent(s.tabs, {
              query: typeof params.query === 'string' ? params.query : '',
              useRegex: Boolean(params.useRegex),
              caseSensitive: Boolean(params.caseSensitive),
              maxMatches: typeof params.maxMatches === 'number' ? params.maxMatches : 50,
            });
            break;
          }

          case 'open_file': {
            const rawPath = typeof params.path === 'string' ? params.path.trim() : '';
            if (!rawPath) {
              throw new Error('Missing required parameter: path');
            }
            let targetPath = rawPath;
            const isAbs =
              rawPath.startsWith('/') ||
              /^[a-zA-Z]:[\\/]/.test(rawPath) ||
              rawPath.startsWith('\\\\');
            if (!isAbs && s.workspaceRoot) {
              const sep = s.workspaceRoot.includes('\\') ? '\\' : '/';
              const cleanRoot = s.workspaceRoot.replace(/[\\/]+$/, '');
              const cleanRel = rawPath.replace(/^[\\/]+/, '');
              targetPath = `${cleanRoot}${sep}${cleanRel}`;
            }
            await s.openPathInTab(targetPath);
            if (typeof params.line === 'number' && Number.isFinite(params.line) && params.line >= 1) {
              const lineNum = Math.floor(params.line);
              window.setTimeout(() => {
                stateRef.current.handleGoToLine(lineNum);
              }, 80);
            }
            result = { opened: true, path: targetPath };
            break;
          }

          case 'create_document': {
            const title =
              typeof params.title === 'string' && params.title.trim()
                ? params.title.trim()
                : 'Untitled.md';
            const content = typeof params.content === 'string' ? params.content : '';
            const newId = `tab-mcp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const newTab: DocumentTab = {
              id: newId,
              title,
              content,
              savedContent: '',
              encoding: 'utf-8',
              eol: '\n',
              dirty: content.length > 0,
              cursorLine: 1,
              cursorCol: 1,
              snapshots: [],
              updatedAt: Date.now(),
            };
            setTabs((prev) => [...prev, newTab]);
            setActiveTabId(newId);
            s.notify(s.mcpEditedToast.replace('{title}', title));
            result = {
              created: true,
              tabId: newId,
              title,
              lineCount: content.split('\n').length,
            };
            break;
          }

          case 'update_document': {
            const tab = resolveTab(params.tabId, undefined);
            if (!tab) {
              throw new Error('Target open tab not found.');
            }
            const editMode = (
              typeof params.mode === 'string' ? params.mode : 'replace_all'
            ) as McpDocumentEditMode;
            const selForTab = tab.id === s.activeTabId ? s.editorSelectionRange : null;
            const { nextContent, changed } = applyMcpDocumentEdit(
              tab.content,
              {
                mode: editMode,
                content: typeof params.content === 'string' ? params.content : '',
                startLine: typeof params.startLine === 'number' ? params.startLine : undefined,
                endLine: typeof params.endLine === 'number' ? params.endLine : undefined,
                line: typeof params.line === 'number' ? params.line : undefined,
              },
              selForTab
            );
            const createSnap = params.createSnapshot !== false;
            if (changed) {
              const snap: Snapshot | null = createSnap
                ? {
                    id: `snap-mcp-${Date.now()}`,
                    label: `Before MCP (${editMode})`,
                    timestamp: Date.now(),
                    kind: 'ai-before',
                    content: tab.content,
                  }
                : null;
              setTabs((prev) =>
                prev.map((item) =>
                  item.id === tab.id
                    ? {
                        ...item,
                        content: nextContent,
                        dirty: nextContent !== item.savedContent,
                        snapshots: snap ? [snap, ...item.snapshots].slice(0, 30) : item.snapshots,
                        updatedAt: Date.now(),
                      }
                    : item
                )
              );
              s.notify(s.mcpEditedToast.replace('{title}', tab.title));
            }
            result = {
              updated: changed,
              tabId: tab.id,
              title: tab.title,
              lineCount: nextContent.split('\n').length,
              charCount: nextContent.length,
              snapshotCreated: changed && createSnap,
            };
            break;
          }

          case 'save_document': {
            const tab = resolveTab(params.tabId, undefined);
            if (!tab) {
              throw new Error('Target open tab not found.');
            }
            if (!tab.filePath) {
              throw new Error(
                'This tab has no file path yet. Save it manually in Onigiri Editor first.'
              );
            }
            const eol = tab.eol ?? '\n';
            const contentToWrite =
              eol === '\r\n' ? tab.content.replace(/\n/g, '\r\n') : tab.content;
            const saved = await saveMarkdownFile(
              contentToWrite,
              tab.filePath,
              tab.title,
              tab.encoding ?? 'utf-8'
            );
            if (!saved) {
              throw new Error('Failed to save file.');
            }
            setTabs((prev) =>
              prev.map((item) =>
                item.id === tab.id
                  ? {
                      ...item,
                      savedContent: tab.content,
                      dirty: false,
                      externalStatus: null,
                      externalContent: undefined,
                      updatedAt: Date.now(),
                    }
                  : item
              )
            );
            result = { saved: true, tabId: tab.id, filePath: saved.path };
            break;
          }

          default:
            throw new Error(`Unsupported bridge method: ${req.method}`);
        }

        await mcpServerRespond(req.requestId, true, result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await mcpServerRespond(req.requestId, false, undefined, msg);
      }
    };

    void listenMcpServerRequests((req) => {
      void handleBridgeRequest(req);
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [resolveTab, setActiveTabId, setTabs]);

  return {
    prefs,
    status,
    busy,
    error,
    updatePrefs,
    startServer,
    stopServer,
    refreshStatus,
    regenerateToken,
  };
}
