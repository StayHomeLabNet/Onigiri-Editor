import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import {
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  History,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { Locale, ThemeId } from '../types';
import {
  checkFileExistsLocal,
  isTauri,
  listenTerminalPtyData,
  listenTerminalPtyExit,
  openInExternalBrowser,
  readClipboardText,
  readWorkspaceFileIfExists,
  type ShellProfile,
  terminalListProfiles,
  terminalPtyClose,
  terminalPtyResize,
  terminalPtySpawn,
  terminalPtyWrite,
  writeClipboardText,
} from '../utils/platform';

interface TerminalSession {
  id: string;
  title: string;
  customTitle?: boolean;
  cwd: string;
  profileId?: string;
  spawned?: boolean;
  exited: boolean;
  exitCode: number | null;
}

export interface TerminalDrawerHandle {
  runCommand: (command: string) => void;
  openInCwd: (cwd: string) => void;
}

interface TerminalDrawerProps {
  open: boolean;
  locale: Locale;
  theme?: ThemeId;
  initialCwd: string | null;
  onOpenFileAtLine?: (filePath: string, line: number) => void;
  onAskAi?: (errorSnippet: string) => void;
  onNotify?: (msg: string) => void;
  onClose: () => void;
}

const TERMINAL_HEIGHT_KEY = 'onigiri-markdown.terminalHeight.v1';
const TERMINAL_FONT_SIZE_KEY = 'onigiri-markdown.terminalFontSize.v1';
const TERMINAL_HISTORY_KEY = 'onigiri-markdown.terminalHistory.v1';
const DEFAULT_HEIGHT = 240;
const MIN_HEIGHT = 130;
const DEFAULT_FONT_SIZE = 12.5;
const MIN_FONT_SIZE = 9;
const MAX_FONT_SIZE = 22;

function loadSavedHeight(): number {
  try {
    const raw = localStorage.getItem(TERMINAL_HEIGHT_KEY);
    const n = raw ? Number(raw) : NaN;
    if (Number.isFinite(n) && n >= MIN_HEIGHT && n <= 900) return n;
  } catch {
    // ignore
  }
  return DEFAULT_HEIGHT;
}

function loadSavedFontSize(): number {
  try {
    const raw = localStorage.getItem(TERMINAL_FONT_SIZE_KEY);
    const n = raw ? Number(raw) : NaN;
    if (Number.isFinite(n) && n >= MIN_FONT_SIZE && n <= MAX_FONT_SIZE) return n;
  } catch {
    // ignore
  }
  return DEFAULT_FONT_SIZE;
}

function loadCommandHistory(): string[] {
  try {
    const raw = localStorage.getItem(TERMINAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .slice(0, 50);
  } catch {
    return [];
  }
}

function saveCommandHistory(items: string[]) {
  try {
    localStorage.setItem(TERMINAL_HISTORY_KEY, JSON.stringify(items.slice(0, 50)));
  } catch {
    // ignore
  }
}

function parseOsc7Path(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    if (trimmed.startsWith('file://')) {
      const url = new URL(trimmed);
      let decoded = decodeURIComponent(url.pathname);
      if (/^\/[A-Za-z]:/.test(decoded)) {
        decoded = decoded.slice(1);
      }
      return decoded || null;
    }
  } catch {
    // fallback below
  }
  const m = trimmed.match(/^file:\/\/[^/]*(\/.*)$/);
  if (m) {
    try {
      return decodeURIComponent(m[1]);
    } catch {
      return m[1];
    }
  }
  return null;
}

function sanitizeShellInput(raw: string): string {
  // Strip NUL and control characters including CR/LF to prevent newline injection
  return raw.replace(/[\x00-\x1f\x7f]/g, '');
}

function quoteShellPath(filePath: string, profileId?: string): string {
  const safe = sanitizeShellInput(filePath);
  if (!safe) return '';
  const isWin = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);
  const pid = (profileId || '').toLowerCase();
  const isPosixShell =
    !isWin || pid === 'git-bash' || pid === 'wsl' || pid === 'bash' || pid === 'zsh' || pid === 'sh';

  if (!isPosixShell) {
    if (pid === 'pwsh' || pid === 'powershell') {
      if (/[^A-Za-z0-9_.:\\/-]/.test(safe)) {
        return `'${safe.replace(/'/g, "''")}'`;
      }
      return safe;
    }
    // Windows cmd.exe: strip double quotes and escape % expansion
    const cmdSafe = safe.replace(/"/g, '').replace(/%/g, '%%');
    if (/[\s&^|<>()!%]/.test(cmdSafe)) {
      return `"${cmdSafe}"`;
    }
    return cmdSafe;
  }
  if (/[^A-Za-z0-9_./:-]/.test(safe)) {
    return `'${safe.replace(/'/g, `'\\''`)}'`;
  }
  return safe;
}

function quoteShellArg(arg: string, profileId?: string): string {
  return quoteShellPath(arg, profileId);
}

function getXtermTheme(appTheme?: ThemeId) {
  if (appTheme === 'light') {
    return {
      background: '#f8fafc',
      foreground: '#1e293b',
      cursor: '#4f46e5',
      selectionBackground: 'rgba(79, 70, 229, 0.22)',
      black: '#1e293b',
      red: '#dc2626',
      green: '#16a34a',
      yellow: '#ca8a04',
      blue: '#2563eb',
      magenta: '#9333ea',
      cyan: '#0891b2',
      white: '#e2e8f0',
      brightBlack: '#64748b',
      brightRed: '#ef4444',
      brightGreen: '#22c55e',
      brightYellow: '#eab308',
      brightBlue: '#3b82f6',
      brightMagenta: '#a855f7',
      brightCyan: '#06b6d4',
      brightWhite: '#f8fafc',
    };
  }
  if (appTheme === 'sepia') {
    return {
      background: '#f5efe2',
      foreground: '#3b2f24',
      cursor: '#b45309',
      selectionBackground: 'rgba(180, 83, 9, 0.22)',
      black: '#3b2f24',
      red: '#b91c1c',
      green: '#15803d',
      yellow: '#a16207',
      blue: '#1d4ed8',
      magenta: '#7e22ce',
      cyan: '#0e7490',
      white: '#e7decb',
      brightBlack: '#786754',
      brightRed: '#dc2626',
      brightGreen: '#16a34a',
      brightYellow: '#ca8a04',
      brightBlue: '#2563eb',
      brightMagenta: '#9333ea',
      brightCyan: '#0891b2',
      brightWhite: '#faf6ed',
    };
  }
  return {
    background: appTheme === 'midnight' ? '#090d16' : '#0f141e',
    foreground: '#e2e8f0',
    cursor: '#818cf8',
    selectionBackground: 'rgba(129, 140, 248, 0.28)',
    black: '#1e293b',
    red: '#f87171',
    green: '#4ade80',
    yellow: '#facc15',
    blue: '#60a5fa',
    magenta: '#c084fc',
    cyan: '#22d3ee',
    white: '#cbd5e1',
    brightBlack: '#64748b',
    brightRed: '#fca5a5',
    brightGreen: '#86efac',
    brightYellow: '#fde047',
    brightBlue: '#93c5fd',
    brightMagenta: '#d8b4fe',
    brightCyan: '#67e8f9',
    brightWhite: '#f8fafc',
  };
}

function resolveTerminalFilePath(rawPath: string, baseCwd: string): string {
  const cleaned = rawPath.trim().replace(/^['"`]|['"`]$/g, '');
  if (/^([A-Za-z]:[/\\]|\/)/.test(cleaned)) return cleaned;
  if (!baseCwd) return cleaned;
  const sep = baseCwd.includes('\\') ? '\\' : '/';
  const normalizedBase = baseCwd.replace(/[/\\]+$/, '');
  const normalizedRel = cleaned.replace(/^\.[\\/]/, '');
  return `${normalizedBase}${sep}${normalizedRel}`;
}

function readXtermTailLines(term: XTerm, maxLines: number): string {
  const buf = term.buffer.active;
  const total = buf.length;
  const start = Math.max(0, total - maxLines);
  const out: string[] = [];
  for (let i = start; i < total; i++) {
    const line = buf.getLine(i);
    if (line) out.push(line.translateToString(true));
  }
  return out.join('\n').trimEnd();
}

interface TerminalPaneApi {
  focus: () => void;
  fit: () => void;
  clear: () => void;
  searchNext: (q: string) => void;
  searchPrev: (q: string) => void;
  getSelection: () => string;
  getSelectionOrTail: (maxLines?: number) => string;
  getTail: (maxLines?: number) => string;
  paste: (text: string) => void;
  sendCommand: (cmd: string) => void;
  respawn: () => void;
}

interface TerminalPaneViewProps {
  session: TerminalSession;
  visible: boolean;
  isFocused: boolean;
  paneStyle?: React.CSSProperties;
  appTheme?: ThemeId;
  fontSize: number;
  locale: Locale;
  onFocusPane: () => void;
  onContextMenuPane: (x: number, y: number, sessionId: string) => void;
  onOpenFileAtLine?: (filePath: string, line: number) => void;
  onToggleSearch: () => void;
  onAdjustFontSize: (delta: number | 'reset') => void;
  onNewTab: () => void;
  onCloseTab: (sessionId: string) => void;
  onCycleTab: (dir: -1 | 1) => void;
  onSessionCwdChange: (sessionId: string, cwd: string) => void;
  onSessionSpawned: (sessionId: string) => void;
  onSessionExit: (sessionId: string, exitCode: number) => void;
  onSessionRespawn: (sessionId: string) => void;
  onRecordCommand: (cmd: string) => void;
  registerApi: (sessionId: string, api: TerminalPaneApi | null) => void;
}

const TerminalPaneView: React.FC<TerminalPaneViewProps> = ({
  session,
  visible,
  isFocused,
  paneStyle,
  appTheme,
  fontSize,
  locale,
  onFocusPane,
  onContextMenuPane,
  onOpenFileAtLine,
  onToggleSearch,
  onAdjustFontSize,
  onNewTab,
  onCloseTab,
  onCycleTab,
  onSessionCwdChange,
  onSessionSpawned,
  onSessionExit,
  onSessionRespawn,
  onRecordCommand,
  registerApi,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const hasSpawnedRef = useRef(false);
  const ptyReadyRef = useRef(false);
  const receivedFirstOutputRef = useRef(false);
  const pendingFlushTimerRef = useRef<number | null>(null);
  const pendingCommandsRef = useRef<string[]>([]);
  const sessionExitedRef = useRef(session.exited);
  sessionExitedRef.current = session.exited;
  const lineBufferRef = useRef('');
  const cwdRef = useRef(session.cwd);
  cwdRef.current = session.cwd;
  const profileIdRef = useRef(session.profileId);
  profileIdRef.current = session.profileId;
  const onOpenFileAtLineRef = useRef(onOpenFileAtLine);
  onOpenFileAtLineRef.current = onOpenFileAtLine;
  const onToggleSearchRef = useRef(onToggleSearch);
  onToggleSearchRef.current = onToggleSearch;
  const onAdjustFontSizeRef = useRef(onAdjustFontSize);
  onAdjustFontSizeRef.current = onAdjustFontSize;
  const onNewTabRef = useRef(onNewTab);
  onNewTabRef.current = onNewTab;
  const onCloseTabRef = useRef(onCloseTab);
  onCloseTabRef.current = onCloseTab;
  const onCycleTabRef = useRef(onCycleTab);
  onCycleTabRef.current = onCycleTab;
  const onSessionSpawnedRef = useRef(onSessionSpawned);
  onSessionSpawnedRef.current = onSessionSpawned;
  const onSessionExitRef = useRef(onSessionExit);
  onSessionExitRef.current = onSessionExit;
  const onSessionRespawnRef = useRef(onSessionRespawn);
  onSessionRespawnRef.current = onSessionRespawn;
  const onRecordCommandRef = useRef(onRecordCommand);
  onRecordCommandRef.current = onRecordCommand;
  const onSessionCwdChangeRef = useRef(onSessionCwdChange);
  onSessionCwdChangeRef.current = onSessionCwdChange;

  const flushPendingCommands = useCallback(() => {
    if (pendingFlushTimerRef.current !== null) {
      window.clearTimeout(pendingFlushTimerRef.current);
      pendingFlushTimerRef.current = null;
    }
    if (!ptyReadyRef.current || pendingCommandsRef.current.length === 0) return;
    const queued = pendingCommandsRef.current.splice(0);
    for (const cmd of queued) {
      void terminalPtyWrite(session.id, `${cmd}\r`);
    }
  }, [session.id]);

  const spawnPty = useCallback(async () => {
    const term = termRef.current;
    if (!term) return;
    ptyReadyRef.current = false;
    receivedFirstOutputRef.current = false;
    onSessionSpawnedRef.current(session.id);
    if (!isTauri()) {
      term.writeln(
        locale === 'ja'
          ? '\x1b[33m統合ターミナルはデスクトップ版（Tauri）で利用できます。\x1b[0m'
          : '\x1b[33mIntegrated PTY terminal is only available in the desktop app.\x1b[0m'
      );
      return;
    }
    try {
      const actualCwd = await terminalPtySpawn(
        session.id,
        cwdRef.current || null,
        term.cols || 80,
        term.rows || 24,
        profileIdRef.current || null
      );
      ptyReadyRef.current = true;
      if (actualCwd) {
        onSessionCwdChangeRef.current(session.id, actualCwd);
      }
      if (pendingCommandsRef.current.length > 0) {
        if (receivedFirstOutputRef.current) {
          flushPendingCommands();
        } else {
          // Wait for first shell prompt output, or fallback after 600ms
          pendingFlushTimerRef.current = window.setTimeout(() => {
            flushPendingCommands();
          }, 600);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      term.writeln(`\x1b[31m[PTY Error] ${msg}\x1b[0m`);
    }
  }, [session.id, locale, flushPendingCommands]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new XTerm({
      cursorBlink: true,
      scrollback: 5000,
      fontSize,
      lineHeight: 1.35,
      fontFamily:
        'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
      theme: getXtermTheme(appTheme),
      allowProposedApi: true,
    });
    const fit = new FitAddon();
    const search = new SearchAddon();
    const unicode11 = new Unicode11Addon();
    const webLinks = new WebLinksAddon((_event, uri) => {
      try {
        const parsed = new URL(uri);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
        if (isTauri()) {
          void openInExternalBrowser(parsed.toString());
        } else {
          window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
        }
      } catch {
        // ignore invalid URI
      }
    });

    term.loadAddon(fit);
    term.loadAddon(search);
    term.loadAddon(unicode11);
    term.unicode.activeVersion = '11';
    term.loadAddon(webLinks);
    term.open(el);

    termRef.current = term;
    fitRef.current = fit;
    searchRef.current = search;

    // Track real-time cwd changes via OSC 7 (file://host/path)
    const osc7Disposable = term.parser.registerOscHandler(7, (data) => {
      const nextCwd = parseOsc7Path(data);
      if (nextCwd) {
        onSessionCwdChangeRef.current(session.id, nextCwd);
      }
      return true;
    });

    // Register clickable file:line links inside terminal output
    const fileLinkDisposable = term.registerLinkProvider({
      provideLinks(bufferLineNumber, callback) {
        const bufLine = term.buffer.active.getLine(bufferLineNumber - 1);
        if (!bufLine) {
          callback(undefined);
          return;
        }
        const text = bufLine.translateToString(false);
        const re =
          /(?:^|[\s(['"`])((?:[A-Za-z]:[/\\]|\/|\.\.?[/\\])?(?:[\w.-]+[/\\])*[\w.-]+\.[A-Za-z0-9]{1,8})(?::(\d+)(?::\d+)?)?/g;
        const links: Array<{
          range: { start: { x: number; y: number }; end: { x: number; y: number } };
          text: string;
          activate: () => void;
        }> = [];
        let m: RegExpExecArray | null;
        while ((m = re.exec(text)) !== null) {
          const full = m[0];
          const pathPart = m[1];
          const linePart = m[2];
          if (!pathPart || /^https?:\/\//i.test(pathPart)) continue;
          const leadOffset = full.indexOf(pathPart);
          const startCol = m.index + leadOffset + 1;
          const endCol = m.index + full.length;
          const lineNum = linePart ? Math.max(1, Number(linePart)) : 1;
          links.push({
            range: {
              start: { x: startCol, y: bufferLineNumber },
              end: { x: endCol, y: bufferLineNumber },
            },
            text: full.slice(leadOffset),
            activate: () => {
              const resolved = resolveTerminalFilePath(pathPart, cwdRef.current);
              onOpenFileAtLineRef.current?.(resolved, lineNum);
            },
          });
        }
        callback(links.length > 0 ? links : undefined);
      },
    });

    const isMac =
      typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
    const lastPaste = { text: '', at: 0 };
    const onNativePaste = (ev: ClipboardEvent) => {
      const txt = ev.clipboardData?.getData('text/plain') || '';
      if (txt) {
        lastPaste.text = txt;
        lastPaste.at = Date.now();
      }
    };
    el.addEventListener('paste', onNativePaste, true);

    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== 'keydown') return true;
      // On macOS use Cmd (never Ctrl so Ctrl+W / Ctrl+T / Ctrl+C / Ctrl+K pass through to shell/vim).
      // On Windows/Linux use Ctrl+Shift for terminal drawer shortcuts so raw Ctrl+<key> reaches shell/vim.
      const primaryMod = isMac ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && ev.shiftKey;
      const zoomMod = isMac ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey;
      const keyLower = ev.key.toLowerCase();

      if (primaryMod && keyLower === 'f') {
        ev.preventDefault();
        onToggleSearchRef.current();
        return false;
      }
      if (zoomMod && (ev.key === '+' || ev.key === '=')) {
        ev.preventDefault();
        onAdjustFontSizeRef.current(1);
        return false;
      }
      if (zoomMod && ev.key === '-') {
        ev.preventDefault();
        onAdjustFontSizeRef.current(-1);
        return false;
      }
      if (zoomMod && ev.key === '0') {
        ev.preventDefault();
        onAdjustFontSizeRef.current('reset');
        return false;
      }
      if (primaryMod && (!isMac || !ev.shiftKey) && keyLower === 'k') {
        ev.preventDefault();
        term.clear();
        return false;
      }
      if (primaryMod && (!isMac || !ev.shiftKey) && keyLower === 't') {
        ev.preventDefault();
        onNewTabRef.current();
        return false;
      }
      if (primaryMod && (!isMac || !ev.shiftKey) && keyLower === 'w') {
        ev.preventDefault();
        onCloseTabRef.current(session.id);
        return false;
      }
      if (
        ((isMac && ev.metaKey && !ev.ctrlKey) || (!isMac && ev.ctrlKey)) &&
        ev.shiftKey &&
        (ev.code === 'BracketLeft' || ev.key === '[' || ev.key === '{')
      ) {
        ev.preventDefault();
        onCycleTabRef.current(-1);
        return false;
      }
      if (
        ((isMac && ev.metaKey && !ev.ctrlKey) || (!isMac && ev.ctrlKey)) &&
        ev.shiftKey &&
        (ev.code === 'BracketRight' || ev.key === ']' || ev.key === '}')
      ) {
        ev.preventDefault();
        onCycleTabRef.current(1);
        return false;
      }
      // Copy: Cmd+C on macOS (when selection exists) or Ctrl+Shift+C on Windows/Linux
      if (primaryMod && keyLower === 'c' && term.hasSelection()) {
        const sel = term.getSelection();
        if (sel) void writeClipboardText(sel);
        return false;
      }
      // Paste: Cmd+V on macOS or Ctrl+Shift+V on Windows/Linux (using native Tauri clipboard reader)
      if (primaryMod && keyLower === 'v') {
        ev.preventDefault();
        void readClipboardText().then((txt) => {
          if (!txt) return;
          const now = Date.now();
          if (lastPaste.text === txt && now - lastPaste.at < 200) return;
          lastPaste.text = txt;
          lastPaste.at = now;
          term.paste(txt);
        });
        return false;
      }
      return true;
    });

    const dataSub = term.onData((data) => {
      if (sessionExitedRef.current) {
        if (data === '\r') {
          term.clear();
          onSessionRespawnRef.current(session.id);
          hasSpawnedRef.current = true;
          void terminalPtyClose(session.id).then(() => spawnPty());
        }
        return;
      }
      if (data === '\r') {
        const cmd = lineBufferRef.current.trim();
        if (cmd) onRecordCommandRef.current(cmd);
        lineBufferRef.current = '';
      } else if (data === '\x7f') {
        lineBufferRef.current = lineBufferRef.current.slice(0, -1);
      } else if (data === '\x03' || data === '\x15') {
        lineBufferRef.current = '';
      } else if (data.length === 1 && data >= ' ') {
        lineBufferRef.current += data;
      }
      void terminalPtyWrite(session.id, data);
    });

    let disposed = false;
    let unlistenData: (() => void) | null = null;
    let unlistenExit: (() => void) | null = null;

    void listenTerminalPtyData((ev) => {
      if (disposed || ev.sessionId !== session.id) return;
      term.write(ev.data);
      if (!receivedFirstOutputRef.current) {
        receivedFirstOutputRef.current = true;
        if (pendingCommandsRef.current.length > 0 && ptyReadyRef.current) {
          window.setTimeout(() => {
            if (!disposed) flushPendingCommands();
          }, 80);
        }
      }
    }).then((fn) => {
      if (disposed) fn();
      else unlistenData = fn;
    });

    void listenTerminalPtyExit((ev) => {
      if (disposed || ev.sessionId !== session.id) return;
      ptyReadyRef.current = false;
      term.writeln(
        locale === 'ja'
          ? `\r\n\x1b[90m[プロセスが終了しました (code ${ev.exitCode}) — Enter キーで再起動]\x1b[0m`
          : `\r\n\x1b[90m[Process exited with code ${ev.exitCode} — Press Enter to restart]\x1b[0m`
      );
      onSessionExitRef.current(session.id, ev.exitCode);
    }).then((fn) => {
      if (disposed) fn();
      else unlistenExit = fn;
    });

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (!el.offsetParent || el.clientWidth <= 0) return;
            try {
              fit.fit();
              if (hasSpawnedRef.current) {
                void terminalPtyResize(session.id, term.cols, term.rows);
              }
            } catch {
              // ignore
            }
          })
        : null;
    ro?.observe(el);

    registerApi(session.id, {
      focus: () => term.focus(),
      fit: () => {
        if (!el.offsetParent || el.clientWidth <= 0) return;
        try {
          fit.fit();
          if (hasSpawnedRef.current) {
            void terminalPtyResize(session.id, term.cols, term.rows);
          }
        } catch {
          // ignore
        }
      },
      clear: () => term.clear(),
      searchNext: (q: string) => {
        if (q) search.findNext(q, { incremental: false });
      },
      searchPrev: (q: string) => {
        if (q) search.findPrevious(q, { incremental: false });
      },
      getSelection: () => term.getSelection(),
      getSelectionOrTail: (maxLines = 200) => {
        const sel = term.getSelection();
        if (sel && sel.trim().length > 0) return sel;
        return readXtermTailLines(term, maxLines);
      },
      getTail: (maxLines = 50) => readXtermTailLines(term, maxLines),
      paste: (text: string) => {
        if (text) term.paste(text);
      },
      sendCommand: (cmd: string) => {
        if (!cmd.trim()) return;
        if (sessionExitedRef.current) {
          pendingCommandsRef.current.push(cmd);
          term.clear();
          onSessionRespawnRef.current(session.id);
          hasSpawnedRef.current = true;
          void terminalPtyClose(session.id).then(() => spawnPty());
          return;
        }
        if (ptyReadyRef.current) {
          void terminalPtyWrite(session.id, `${cmd}\r`);
        } else {
          pendingCommandsRef.current.push(cmd);
        }
      },
      respawn: () => {
        term.clear();
        onSessionRespawnRef.current(session.id);
        hasSpawnedRef.current = true;
        void terminalPtyClose(session.id).then(() => spawnPty());
      },
    });

    return () => {
      disposed = true;
      if (pendingFlushTimerRef.current !== null) {
        window.clearTimeout(pendingFlushTimerRef.current);
        pendingFlushTimerRef.current = null;
      }
      ro?.disconnect();
      el.removeEventListener('paste', onNativePaste, true);
      registerApi(session.id, null);
      osc7Disposable.dispose();
      fileLinkDisposable.dispose();
      dataSub.dispose();
      unlistenData?.();
      unlistenExit?.();
      term.dispose();
      if (hasSpawnedRef.current) {
        void terminalPtyClose(session.id);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id]);

  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = getXtermTheme(appTheme);
    }
  }, [appTheme]);

  useEffect(() => {
    const el = containerRef.current;
    if (termRef.current && fitRef.current) {
      termRef.current.options.fontSize = fontSize;
      if (!el || !el.offsetParent || el.clientWidth <= 0) return;
      try {
        fitRef.current.fit();
        if (hasSpawnedRef.current) {
          void terminalPtyResize(session.id, termRef.current.cols, termRef.current.rows);
        }
      } catch {
        // ignore
      }
    }
  }, [fontSize, session.id]);

  useEffect(() => {
    if (!visible) return;
    const el = containerRef.current;
    const fit = fitRef.current;
    const term = termRef.current;
    if (!el || !fit || !term) return;

    const raf = window.requestAnimationFrame(() => {
      if (el.clientWidth <= 0 || el.clientHeight <= 0) return;
      try {
        fit.fit();
      } catch {
        // ignore
      }
      if (!hasSpawnedRef.current) {
        hasSpawnedRef.current = true;
        void spawnPty();
      } else {
        void terminalPtyResize(session.id, term.cols, term.rows);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [visible, session.id, spawnPty]);

  return (
    <div
      className={`terminal-xterm-pane ${isFocused ? 'is-focused' : ''}`}
      style={{ ...paneStyle, display: visible ? 'block' : 'none' }}
      onMouseDown={onFocusPane}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onFocusPane();
        onContextMenuPane(e.clientX, e.clientY, session.id);
      }}
    >
      <div ref={containerRef} className="terminal-xterm-host" />
    </div>
  );
};

export const TerminalDrawer = forwardRef<TerminalDrawerHandle, TerminalDrawerProps>(({
  open,
  locale,
  theme,
  initialCwd,
  onOpenFileAtLine,
  onAskAi,
  onNotify,
  onClose,
}, ref) => {
  const ja = locale === 'ja';
  const [height, setHeight] = useState<number>(loadSavedHeight);
  const [isMaximized, setIsMaximized] = useState(false);
  const [fontSize, setFontSize] = useState<number>(loadSavedFontSize);
  const [profiles, setProfiles] = useState<ShellProfile[]>([]);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [sessions, setSessions] = useState<TerminalSession[]>(() => [
    {
      id: `pty-${Date.now()}-1`,
      title: 'Terminal 1',
      cwd: initialCwd || '',
      exited: false,
      exitCode: null,
    },
  ]);
  const [activeId, setActiveId] = useState<string>(() => sessions[0].id);
  const [splitId, setSplitId] = useState<string | null>(null);
  const [splitRatio, setSplitRatio] = useState<number>(0.5);
  const [focusedId, setFocusedId] = useState<string>(() => sessions[0].id);
  const [editingTab, setEditingTab] = useState<{ id: string; title: string } | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showQuickPanel, setShowQuickPanel] = useState(false);
  const [pkgScripts, setPkgScripts] = useState<Array<{ name: string; command: string }>>([]);
  const [pkgManager, setPkgManager] = useState<'npm' | 'pnpm' | 'yarn' | 'bun'>('npm');
  const [commandHistory, setCommandHistory] = useState<string[]>(loadCommandHistory);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; sessionId: string } | null>(null);

  const apiMapRef = useRef<Map<string, TerminalPaneApi>>(new Map());
  const panesGridRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const quickPanelRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const ctxMenuRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const sessionCounterRef = useRef(2);

  const activeSession = useMemo(
    () =>
      sessions.find((s) => s.id === focusedId) ||
      sessions.find((s) => s.id === activeId) ||
      sessions[0],
    [sessions, focusedId, activeId]
  );

  const registerApi = useCallback((sessionId: string, api: TerminalPaneApi | null) => {
    if (api) apiMapRef.current.set(sessionId, api);
    else apiMapRef.current.delete(sessionId);
  }, []);

  const recordCommand = useCallback((cmd: string) => {
    if (!cmd.trim()) return;
    setCommandHistory((prev) => {
      const next = [cmd, ...prev.filter((c) => c !== cmd)].slice(0, 50);
      saveCommandHistory(next);
      return next;
    });
  }, []);

  const adjustFontSize = useCallback((delta: number | 'reset') => {
    setFontSize((prev) => {
      const next =
        delta === 'reset'
          ? DEFAULT_FONT_SIZE
          : Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Number((prev + delta).toFixed(1))));
      try {
        localStorage.setItem(TERMINAL_FONT_SIZE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    void terminalListProfiles().then((list) => {
      if (list.length > 0) setProfiles(list);
    });
  }, []);

  // Sync newly opened workspace folder to any initial session that has not yet spawned a PTY
  useEffect(() => {
    if (!initialCwd) return;
    setSessions((prev) =>
      prev.map((s) => (!s.spawned && s.cwd !== initialCwd ? { ...s, cwd: initialCwd } : s))
    );
  }, [initialCwd]);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      apiMapRef.current.get(focusedId)?.fit();
      apiMapRef.current.get(focusedId)?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, focusedId, isMaximized]);

  useEffect(() => {
    if (showSearch) {
      window.setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [showSearch]);

  useEffect(() => {
    if (editingTab) {
      window.setTimeout(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      }, 10);
    }
  }, [editingTab?.id]);

  useEffect(() => {
    if (!showQuickPanel && !showProfileMenu && !ctxMenu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (showQuickPanel && quickPanelRef.current && !quickPanelRef.current.contains(target)) {
        setShowQuickPanel(false);
      }
      if (showProfileMenu && profileMenuRef.current && !profileMenuRef.current.contains(target)) {
        setShowProfileMenu(false);
      }
      if (ctxMenu && ctxMenuRef.current && !ctxMenuRef.current.contains(target)) {
        setCtxMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowQuickPanel(false);
        setShowProfileMenu(false);
        setCtxMenu(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [showQuickPanel, showProfileMenu, ctxMenu]);

  // Load package.json scripts & detect package manager when quick panel opens
  useEffect(() => {
    const targetDir = activeSession?.cwd || initialCwd;
    if (!showQuickPanel || !targetDir || !isTauri()) {
      if (!targetDir) setPkgScripts([]);
      return;
    }
    let cancelled = false;
    const sep = targetDir.includes('\\') ? '\\' : '/';
    const base = targetDir.replace(/[/\\]+$/, '');
    void Promise.all([
      readWorkspaceFileIfExists(targetDir, 'package.json'),
      checkFileExistsLocal(`${base}${sep}pnpm-lock.yaml`),
      checkFileExistsLocal(`${base}${sep}yarn.lock`),
      checkFileExistsLocal(`${base}${sep}bun.lockb`),
      checkFileExistsLocal(`${base}${sep}bun.lock`),
    ]).then(([raw, hasPnpm, hasYarn, hasBunB, hasBun]) => {
      if (cancelled) return;
      if (hasPnpm) setPkgManager('pnpm');
      else if (hasYarn) setPkgManager('yarn');
      else if (hasBunB || hasBun) setPkgManager('bun');
      else setPkgManager('npm');

      if (!raw) {
        setPkgScripts([]);
        return;
      }
      try {
        const parsed = JSON.parse(raw) as { scripts?: Record<string, string> };
        const entries = Object.entries(parsed.scripts ?? {}).map(([name, command]) => ({
          name,
          command,
        }));
        setPkgScripts(entries);
      } catch {
        setPkgScripts([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [showQuickPanel, activeSession?.cwd, initialCwd]);

  const handleAddTab = useCallback(
    (profile?: ShellProfile, overrideCwd?: string) => {
      const num = sessionCounterRef.current++;
      const dirName = overrideCwd
        ? overrideCwd.split(/[/\\]/).filter(Boolean).pop() || overrideCwd
        : '';
      const next: TerminalSession = {
        id: `pty-${Date.now()}-${num}`,
        title: profile ? profile.label : dirName || `Terminal ${num}`,
        cwd: overrideCwd || activeSession?.cwd || initialCwd || '',
        profileId: profile?.id,
        exited: false,
        exitCode: null,
      };
      setSessions((prev) => [...prev, next]);
      if (splitId && splitId === next.id) setSplitId(null);
      setActiveId(next.id);
      setFocusedId(next.id);
      setShowProfileMenu(false);
    },
    [activeSession?.cwd, initialCwd, splitId]
  );

  const handleCycleTab = useCallback(
    (dir: -1 | 1) => {
      setSessions((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.findIndex((s) => s.id === activeId);
        const cur = idx >= 0 ? idx : 0;
        let nextIdx = (cur + dir + prev.length) % prev.length;
        if (prev[nextIdx]?.id === splitId && prev.length > 2) {
          nextIdx = (nextIdx + dir + prev.length) % prev.length;
        }
        const target = prev[nextIdx];
        if (target) {
          if (target.id === splitId) {
            setFocusedId(target.id);
          } else {
            setActiveId(target.id);
            setFocusedId(target.id);
          }
        }
        return prev;
      });
    },
    [activeId, splitId]
  );

  useImperativeHandle(
    ref,
    () => ({
      runCommand: (command: string) => {
        const trimmed = command.replace(/\r\n/g, '\n').trim();
        if (!trimmed) return;
        const lines = trimmed.split('\n').filter((l) => l.trim().length > 0);
        if (lines.length > 1) {
          const preview = lines.slice(0, 6).join('\n') + (lines.length > 6 ? '\n...' : '');
          const ok = window.confirm(
            ja
              ? `複数行のコマンド（${lines.length}行）を統合ターミナルで実行しますか？\n\n${preview}`
              : `Run this ${lines.length}-line command block in the integrated terminal?\n\n${preview}`
          );
          if (!ok) return;
        }
        const targetId = activeSession?.id || activeId;
        if (!targetId) return;
        recordCommand(trimmed);
        window.requestAnimationFrame(() => {
          apiMapRef.current.get(targetId)?.sendCommand(trimmed);
          apiMapRef.current.get(targetId)?.focus();
        });
      },
      openInCwd: (cwd: string) => {
        if (!cwd) return;
        handleAddTab(undefined, cwd);
      },
    }),
    [activeSession?.id, activeId, recordCommand, handleAddTab, ja]
  );

  const handleCloseTab = useCallback(
    (id: string) => {
      setSessions((prev) => {
        if (prev.length <= 1) {
          apiMapRef.current.get(id)?.respawn();
          return prev;
        }
        const next = prev.filter((s) => s.id !== id);
        if (activeId === id) setActiveId(next[0].id);
        if (splitId === id) setSplitId(null);
        if (focusedId === id) setFocusedId(next[0].id);
        return next;
      });
    },
    [activeId, splitId, focusedId]
  );

  const handleToggleSplit = useCallback(() => {
    if (splitId) {
      setSplitId(null);
      setFocusedId(activeId);
      return;
    }
    const other = sessions.find((s) => s.id !== activeId);
    if (other) {
      setSplitId(other.id);
      setFocusedId(other.id);
      return;
    }
    const num = sessionCounterRef.current++;
    const next: TerminalSession = {
      id: `pty-${Date.now()}-${num}`,
      title: `Terminal ${num}`,
      cwd: activeSession?.cwd || initialCwd || '',
      exited: false,
      exitCode: null,
    };
    setSessions((prev) => [...prev, next]);
    setSplitId(next.id);
    setFocusedId(next.id);
  }, [splitId, activeId, sessions, activeSession?.cwd, initialCwd]);

  const handleStartResize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (isMaximized) setIsMaximized(false);
    const startY = e.clientY;
    const startH = height;
    const maxH = Math.max(260, Math.floor(window.innerHeight * 0.72));
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(MIN_HEIGHT, Math.min(maxH, startH + (startY - ev.clientY)));
      setHeight(next);
    };
    const onUp = (ev: MouseEvent) => {
      const finalH = Math.max(MIN_HEIGHT, Math.min(maxH, startH + (startY - ev.clientY)));
      try {
        localStorage.setItem(TERMINAL_HEIGHT_KEY, String(finalH));
      } catch {
        // ignore
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      apiMapRef.current.forEach((api) => api.fit());
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleStartSplitResize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const grid = panesGridRef.current;
    if (!grid) return;
    const rect = grid.getBoundingClientRect();
    if (rect.width <= 0) return;
    const onMove = (ev: MouseEvent) => {
      const ratio = (ev.clientX - rect.left) / rect.width;
      setSplitRatio(Math.max(0.2, Math.min(0.8, ratio)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      apiMapRef.current.forEach((api) => api.fit());
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const runQuickCommand = useCallback(
    (cmd: string) => {
      const targetId = activeSession?.id;
      if (!targetId) return;
      recordCommand(cmd);
      setShowQuickPanel(false);
      apiMapRef.current.get(targetId)?.sendCommand(cmd);
      apiMapRef.current.get(targetId)?.focus();
    },
    [activeSession?.id, recordCommand]
  );

  const handleCopyOutput = useCallback(
    async (sessionId?: string) => {
      const sid = sessionId || activeSession?.id || '';
      const api = apiMapRef.current.get(sid);
      const text = api?.getSelectionOrTail(200) ?? '';
      if (!text) return;
      const ok = await writeClipboardText(text);
      if (ok) {
        onNotify?.(ja ? 'ターミナル出力をコピーしました' : 'Copied terminal output');
      }
    },
    [activeSession?.id, ja, onNotify]
  );

  const handlePasteToSession = useCallback(
    async (sessionId?: string) => {
      const sid = sessionId || activeSession?.id || '';
      if (!sid) return;
      try {
        const txt = await readClipboardText();
        if (txt) {
          const api = apiMapRef.current.get(sid);
          if (api) {
            api.paste(txt);
            api.focus();
          } else {
            await terminalPtyWrite(sid, txt);
          }
        }
      } catch {
        // clipboard denied
      }
    },
    [activeSession?.id]
  );

  const handleAskAiErrors = useCallback(
    (sessionId?: string) => {
      if (!onAskAi) return;
      const sid = sessionId || activeSession?.id || '';
      const api = apiMapRef.current.get(sid);
      const snippet = api?.getTail(50) ?? '';
      if (!snippet.trim()) return;
      onAskAi(snippet);
    },
    [activeSession?.id, onAskAi]
  );

  const handleDropIntoTerminal = (e: React.DragEvent<HTMLDivElement>) => {
    const targetId = activeSession?.id;
    if (!targetId) return;

    const paths: string[] = [];
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        const f = e.dataTransfer.files[i] as File & { path?: string };
        if (f.path) paths.push(f.path);
      }
    }
    if (paths.length === 0) {
      const uriList = e.dataTransfer.getData('text/uri-list') || '';
      for (const line of uriList.split(/\r?\n/)) {
        const p = parseOsc7Path(line);
        if (p) paths.push(p);
      }
    }
    if (paths.length === 0) {
      const plain = e.dataTransfer.getData('text/plain')?.trim();
      if (plain && /^([A-Za-z]:[/\\]|\/)/.test(plain) && !plain.includes('\n')) {
        paths.push(plain);
      }
    }
    if (paths.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      const quoted = paths
        .map((p) => quoteShellPath(p, activeSession?.profileId))
        .filter(Boolean)
        .join(' ');
      if (quoted) {
        void terminalPtyWrite(targetId, quoted + ' ');
        apiMapRef.current.get(targetId)?.focus();
      }
    }
  };

  const commitTabRename = () => {
    if (!editingTab) return;
    const trimmed = editingTab.title.trim();
    if (trimmed) {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === editingTab.id ? { ...s, title: trimmed, customTitle: true } : s
        )
      );
    }
    setEditingTab(null);
  };

  const effectiveHeight = isMaximized
    ? Math.max(320, (typeof window !== 'undefined' ? window.innerHeight : 800) - 120)
    : height;

  const presetCommands = ['git status', 'git diff --stat', 'npm test', 'npm run build'];

  return (
    <section
      className={`terminal-drawer ${isMaximized ? 'is-maximized' : ''}`}
      style={{ height: effectiveHeight, display: open ? 'flex' : 'none' }}
      aria-hidden={!open}
      aria-label={ja ? '統合ターミナル' : 'Integrated Terminal'}
    >
      <div
        className="terminal-resize-handle"
        onMouseDown={handleStartResize}
        title={ja ? 'ドラッグして高さを調整' : 'Drag to resize terminal height'}
      />

      <div className="terminal-drawer-header">
        <div className="terminal-tabs-bar">
          <div className="terminal-drawer-title">
            <Terminal size={13} />
          </div>
          {sessions.map((s) => {
            const isActive = s.id === activeId || s.id === splitId;
            const isCurrentFocus = s.id === focusedId;
            const isRenaming = editingTab?.id === s.id;
            return (
              <div
                key={s.id}
                className={`terminal-tab-pill ${isActive ? 'is-active' : ''} ${isCurrentFocus ? 'is-focused' : ''}`}
                onClick={() => {
                  if (s.id === splitId) {
                    setFocusedId(s.id);
                  } else {
                    setActiveId(s.id);
                    setFocusedId(s.id);
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setEditingTab({ id: s.id, title: s.title });
                }}
                title={ja ? 'ダブルクリックでタブ名を変更' : 'Double-click to rename tab'}
              >
                {isRenaming ? (
                  <input
                    ref={renameInputRef}
                    type="text"
                    className="terminal-tab-rename-input"
                    value={editingTab.title}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      setEditingTab((prev) => (prev ? { ...prev, title: e.target.value } : null))
                    }
                    onBlur={commitTabRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitTabRename();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setEditingTab(null);
                      }
                    }}
                  />
                ) : (
                  <span className="terminal-tab-name">{s.title}</span>
                )}
                {s.exited && (
                  <span
                    className={`terminal-tab-status-dot ${s.exitCode === 0 ? 'is-exit-ok' : 'is-exit-error'}`}
                    title={
                      ja
                        ? `終了コード: ${s.exitCode ?? 0}`
                        : `Exited with code ${s.exitCode ?? 0}`
                    }
                  />
                )}
                {sessions.length > 1 && (
                  <button
                    type="button"
                    className="terminal-tab-close"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCloseTab(s.id);
                    }}
                    aria-label={ja ? 'タブを閉じる' : 'Close terminal tab'}
                  >
                    <X size={10} />
                  </button>
                )}
              </div>
            );
          })}

          <div className="terminal-new-tab-group" ref={profileMenuRef}>
            <button
              type="button"
              className="icon-btn-sm"
              onClick={() => handleAddTab()}
              data-tooltip={ja ? '新しいターミナルタブ' : 'New terminal tab'}
              aria-label={ja ? '新しいターミナルタブ' : 'New terminal tab'}
            >
              <Plus size={13} />
            </button>
            {profiles.length > 1 && (
              <>
                <button
                  type="button"
                  className="icon-btn-sm terminal-profile-chevron"
                  onClick={() => setShowProfileMenu((v) => !v)}
                  data-tooltip={ja ? 'シェルを選択して開く' : 'Open with shell profile'}
                  aria-label={ja ? 'シェルプロファイルを選択' : 'Select shell profile'}
                >
                  <ChevronDown size={11} />
                </button>
                {showProfileMenu && (
                  <div className="terminal-profile-menu">
                    {profiles.map((prof) => (
                      <button
                        key={prof.id}
                        type="button"
                        className="terminal-profile-item"
                        onClick={() => handleAddTab(prof)}
                      >
                        <Terminal size={11} />
                        <span>{prof.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {activeSession?.cwd && (
            <span className="terminal-cwd" data-tooltip={activeSession.cwd}>
              {activeSession.cwd}
            </span>
          )}
        </div>

        <div className="terminal-drawer-actions">
          <div className="terminal-quick-wrap" ref={quickPanelRef}>
            <button
              type="button"
              className={`terminal-mini-btn ${showQuickPanel ? 'is-accent' : ''}`}
              onClick={() => setShowQuickPanel((v) => !v)}
              data-tooltip={ja ? 'Scripts とコマンド履歴' : 'Scripts & Command History'}
            >
              <Zap size={11} />
              <span>{ja ? 'コマンド' : 'Scripts'}</span>
            </button>
            {showQuickPanel && (
              <div className="terminal-quick-popover">
                {pkgScripts.length > 0 && (
                  <div className="terminal-quick-section">
                    <div className="terminal-quick-label">
                      package.json scripts ({pkgManager})
                    </div>
                    <div className="terminal-quick-list">
                      {pkgScripts.map((sc) => (
                        <button
                          key={sc.name}
                          type="button"
                          className="terminal-quick-item"
                          onClick={() => {
                            const safeScript = quoteShellArg(sc.name, activeSession?.profileId);
                            if (!safeScript) return;
                            runQuickCommand(
                              pkgManager === 'yarn'
                                ? `yarn ${safeScript}`
                                : `${pkgManager} run ${safeScript}`
                            );
                          }}
                          title={sc.command}
                        >
                          <Play size={10} />
                          <span className="terminal-quick-name">{sc.name}</span>
                          <span className="terminal-quick-cmd">{sc.command}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="terminal-quick-section">
                  <div className="terminal-quick-label">
                    {ja ? 'よく使うコマンド' : 'Quick Presets'}
                  </div>
                  <div className="terminal-quick-chips">
                    {presetCommands.map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        className="terminal-quick-chip"
                        onClick={() => runQuickCommand(cmd)}
                      >
                        {cmd}
                      </button>
                    ))}
                  </div>
                </div>

                {commandHistory.length > 0 && (
                  <div className="terminal-quick-section">
                    <div className="terminal-quick-header">
                      <span className="terminal-quick-label">
                        <History size={10} /> {ja ? '履歴' : 'History'}
                      </span>
                      <button
                        type="button"
                        className="terminal-quick-clear"
                        onClick={() => {
                          setCommandHistory([]);
                          saveCommandHistory([]);
                        }}
                      >
                        {ja ? 'クリア' : 'Clear'}
                      </button>
                    </div>
                    <div className="terminal-quick-list">
                      {commandHistory.slice(0, 12).map((cmd) => (
                        <button
                          key={cmd}
                          type="button"
                          className="terminal-quick-item"
                          onClick={() => runQuickCommand(cmd)}
                        >
                          <span className="terminal-quick-name">{cmd}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {onAskAi && (
            <button
              type="button"
              className="terminal-mini-btn is-accent"
              onClick={() => handleAskAiErrors()}
              data-tooltip={ja ? '直近の出力をAIで原因解析' : 'Ask AI to diagnose recent output'}
            >
              <Sparkles size={12} />
              <span>{ja ? 'AIで解析' : 'Ask AI'}</span>
            </button>
          )}

          <div className="terminal-font-controls" title={ja ? '文字サイズ (⌘+/⌘-)' : 'Font size (⌘+/⌘-)'}>
            <button
              type="button"
              className="terminal-font-btn"
              onClick={() => adjustFontSize(-1)}
              aria-label={ja ? '文字を小さく' : 'Decrease font size'}
            >
              A-
            </button>
            <button
              type="button"
              className="terminal-font-btn"
              onClick={() => adjustFontSize('reset')}
              title={ja ? 'リセット (12.5px)' : 'Reset font size'}
            >
              {fontSize}
            </button>
            <button
              type="button"
              className="terminal-font-btn"
              onClick={() => adjustFontSize(1)}
              aria-label={ja ? '文字を大きく' : 'Increase font size'}
            >
              A+
            </button>
          </div>

          <button
            type="button"
            className={`icon-btn-sm ${splitId ? 'is-active' : ''}`}
            onClick={handleToggleSplit}
            data-tooltip={ja ? 'ターミナルを分割/統合' : 'Split / Unsplit terminal'}
            aria-label={ja ? 'ターミナルを分割' : 'Split terminal'}
          >
            <Columns2 size={13} />
          </button>

          <button
            type="button"
            className={`icon-btn-sm ${showSearch ? 'is-active' : ''}`}
            onClick={() => setShowSearch((v) => !v)}
            data-tooltip={ja ? '出力を検索 (⌘F)' : 'Search output (⌘F)'}
            aria-label={ja ? '出力を検索' : 'Search output'}
          >
            <Search size={13} />
          </button>

          <button
            type="button"
            className="icon-btn-sm"
            onClick={() => void handleCopyOutput()}
            data-tooltip={ja ? '選択範囲または出力をコピー' : 'Copy selection or output'}
            aria-label={ja ? '出力をコピー' : 'Copy output'}
          >
            <Copy size={13} />
          </button>

          <button
            type="button"
            className="icon-btn-sm"
            onClick={() => apiMapRef.current.get(activeSession?.id || '')?.respawn()}
            data-tooltip={ja ? 'シェルを再起動' : 'Restart shell'}
            aria-label={ja ? 'シェルを再起動' : 'Restart shell'}
          >
            <RotateCw size={13} />
          </button>

          <button
            type="button"
            className="icon-btn-sm"
            onClick={() => apiMapRef.current.get(activeSession?.id || '')?.clear()}
            data-tooltip={ja ? '画面をクリア' : 'Clear terminal'}
            aria-label={ja ? '画面をクリア' : 'Clear terminal'}
          >
            <Trash2 size={13} />
          </button>

          <button
            type="button"
            className={`icon-btn-sm ${isMaximized ? 'is-active' : ''}`}
            onClick={() => setIsMaximized((v) => !v)}
            data-tooltip={
              isMaximized
                ? ja
                  ? '元のサイズに戻す'
                  : 'Restore terminal size'
                : ja
                  ? 'ターミナルを最大化'
                  : 'Maximize terminal'
            }
            aria-label={isMaximized ? 'Restore' : 'Maximize'}
          >
            {isMaximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>

          <button
            type="button"
            className="icon-btn-sm"
            onClick={onClose}
            data-tooltip={ja ? 'ターミナルを閉じる（セッションは維持）' : 'Hide terminal (keeps session alive)'}
            aria-label={ja ? 'ターミナルを閉じる' : 'Hide terminal'}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {showSearch && (
        <div className="terminal-search-bar">
          <Search size={12} />
          <input
            ref={searchInputRef}
            type="text"
            className="terminal-search-input"
            value={searchQuery}
            onChange={(e) => {
              const q = e.target.value;
              setSearchQuery(q);
              if (q) apiMapRef.current.get(activeSession?.id || '')?.searchNext(q);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) {
                  apiMapRef.current.get(activeSession?.id || '')?.searchPrev(searchQuery);
                } else {
                  apiMapRef.current.get(activeSession?.id || '')?.searchNext(searchQuery);
                }
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setShowSearch(false);
                apiMapRef.current.get(activeSession?.id || '')?.focus();
              }
            }}
            placeholder={ja ? 'ターミナル出力を検索...' : 'Find in terminal output...'}
          />
          <button
            type="button"
            className="icon-btn-sm"
            onClick={() => apiMapRef.current.get(activeSession?.id || '')?.searchPrev(searchQuery)}
            title={ja ? '前を検索' : 'Previous match'}
          >
            <ChevronUp size={13} />
          </button>
          <button
            type="button"
            className="icon-btn-sm"
            onClick={() => apiMapRef.current.get(activeSession?.id || '')?.searchNext(searchQuery)}
            title={ja ? '次を検索' : 'Next match'}
          >
            <ChevronDown size={13} />
          </button>
          <button aria-label={ja ? '検索を閉じる' : 'Close search'}
            type="button"
            className="icon-btn-sm"
            onClick={() => {
              setShowSearch(false);
              apiMapRef.current.get(activeSession?.id || '')?.focus();
            }}
          >
            <X size={12} />
          </button>
        </div>
      )}

      <div
        ref={panesGridRef}
        className={`terminal-panes-grid ${splitId ? 'is-split' : ''}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/uri-list')) {
            e.preventDefault();
          }
        }}
        onDrop={handleDropIntoTerminal}
      >
        {sessions.map((s) => {
          const isPrimary = s.id === activeId;
          const isSecondary = s.id === splitId;
          const isVisible = open && (isPrimary || isSecondary);
          const paneStyle: React.CSSProperties | undefined = splitId
            ? {
                order: isPrimary ? 1 : isSecondary ? 3 : 4,
                flex: isPrimary ? splitRatio : isSecondary ? 1 - splitRatio : 1,
              }
            : undefined;
          return (
            <TerminalPaneView
              key={s.id}
              session={s}
              visible={isVisible}
              isFocused={s.id === focusedId}
              paneStyle={paneStyle}
              appTheme={theme}
              fontSize={fontSize}
              locale={locale}
              onFocusPane={() => setFocusedId(s.id)}
              onContextMenuPane={(x, y, sid) =>
                setCtxMenu({
                  x: Math.min(x, window.innerWidth - 200),
                  y: Math.min(y, window.innerHeight - 240),
                  sessionId: sid,
                })
              }
              onOpenFileAtLine={onOpenFileAtLine}
              onToggleSearch={() => setShowSearch((v) => !v)}
              onAdjustFontSize={adjustFontSize}
              onNewTab={() => handleAddTab()}
              onCloseTab={handleCloseTab}
              onCycleTab={handleCycleTab}
              onSessionCwdChange={(id, nextCwd) =>
                setSessions((prev) =>
                  prev.map((item) => (item.id === id ? { ...item, cwd: nextCwd } : item))
                )
              }
              onSessionSpawned={(id) =>
                setSessions((prev) =>
                  prev.map((item) => (item.id === id ? { ...item, spawned: true } : item))
                )
              }
              onSessionExit={(id, code) =>
                setSessions((prev) =>
                  prev.map((item) =>
                    item.id === id ? { ...item, exited: true, exitCode: code } : item
                  )
                )
              }
              onSessionRespawn={(id) =>
                setSessions((prev) =>
                  prev.map((item) =>
                    item.id === id ? { ...item, exited: false, exitCode: null } : item
                  )
                )
              }
              onRecordCommand={recordCommand}
              registerApi={registerApi}
            />
          );
        })}
        {splitId && (
          <div
            className="terminal-split-resizer"
            style={{ order: 2 }}
            onMouseDown={handleStartSplitResize}
            title={ja ? 'ドラッグして分割幅を調整' : 'Drag to resize split panes'}
          />
        )}
      </div>

      {ctxMenu && (
        <div
          ref={ctxMenuRef}
          className="editor-ctx-menu"
          style={{ left: ctxMenu.x, top: ctxMenu.y, position: 'fixed', zIndex: 1400 }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="editor-ctx-item"
            onClick={() => {
              const sid = ctxMenu.sessionId;
              setCtxMenu(null);
              void handleCopyOutput(sid);
            }}
          >
            <span className="editor-ctx-label">{ja ? 'コピー' : 'Copy'}</span>
          </button>
          <button
            type="button"
            className="editor-ctx-item"
            onClick={() => {
              const sid = ctxMenu.sessionId;
              setCtxMenu(null);
              void handlePasteToSession(sid);
            }}
          >
            <span className="editor-ctx-label">{ja ? '貼り付け' : 'Paste'}</span>
          </button>
          <div className="editor-ctx-sep" />
          <button
            type="button"
            className="editor-ctx-item"
            onClick={() => {
              setCtxMenu(null);
              setShowSearch(true);
            }}
          >
            <span className="editor-ctx-label">{ja ? '出力を検索' : 'Find in Output'}</span>
          </button>
          <button
            type="button"
            className="editor-ctx-item"
            onClick={() => {
              const sid = ctxMenu.sessionId;
              setCtxMenu(null);
              apiMapRef.current.get(sid)?.clear();
            }}
          >
            <span className="editor-ctx-label">{ja ? '画面をクリア' : 'Clear Terminal'}</span>
          </button>
          <button
            type="button"
            className="editor-ctx-item"
            onClick={() => {
              setCtxMenu(null);
              handleToggleSplit();
            }}
          >
            <span className="editor-ctx-label">
              {splitId ? (ja ? '分割を解除' : 'Unsplit') : ja ? 'ターミナルを分割' : 'Split Terminal'}
            </span>
          </button>
          {onAskAi && (
            <>
              <div className="editor-ctx-sep" />
              <button
                type="button"
                className="editor-ctx-item"
                onClick={() => {
                  const sid = ctxMenu.sessionId;
                  setCtxMenu(null);
                  handleAskAiErrors(sid);
                }}
              >
                <span className="editor-ctx-label">{ja ? 'AIで解析' : 'Ask AI'}</span>
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
});
