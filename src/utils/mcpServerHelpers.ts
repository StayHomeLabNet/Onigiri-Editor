import type { DocumentTab } from '../types';
import type { McpServerStatus } from './platform';

export const MCP_SERVER_PREFS_KEY = 'onigiri-markdown.mcp-server-prefs';
export const DEFAULT_MCP_SERVER_PORT = 49131;

export interface McpServerPreferences {
  autoStart: boolean;
  port: number;
  allowWrite: boolean;
  requireAuth: boolean;
}

export const DEFAULT_MCP_SERVER_PREFS: McpServerPreferences = {
  autoStart: false,
  port: DEFAULT_MCP_SERVER_PORT,
  allowWrite: false,
  requireAuth: true,
};

export function loadMcpServerPreferences(): McpServerPreferences {
  try {
    const raw = localStorage.getItem(MCP_SERVER_PREFS_KEY);
    if (!raw) return { ...DEFAULT_MCP_SERVER_PREFS };
    const parsed = JSON.parse(raw) as Partial<McpServerPreferences>;
    const port =
      typeof parsed.port === 'number' && Number.isFinite(parsed.port)
        ? Math.max(1024, Math.min(65535, Math.round(parsed.port)))
        : DEFAULT_MCP_SERVER_PORT;
    return {
      autoStart: Boolean(parsed.autoStart),
      port,
      allowWrite: Boolean(parsed.allowWrite),
      requireAuth: parsed.requireAuth !== undefined ? Boolean(parsed.requireAuth) : true,
    };
  } catch {
    return { ...DEFAULT_MCP_SERVER_PREFS };
  }
}

export function saveMcpServerPreferences(prefs: McpServerPreferences): void {
  try {
    localStorage.setItem(MCP_SERVER_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function sliceLinesRange(
  content: string,
  startLine?: number,
  endLine?: number
): { text: string; totalLines: number; startLine: number; endLine: number } {
  const lines = content.split('\n');
  const totalLines = lines.length;
  const start =
    typeof startLine === 'number' && Number.isFinite(startLine)
      ? Math.max(1, Math.min(totalLines, Math.floor(startLine)))
      : 1;
  const end =
    typeof endLine === 'number' && Number.isFinite(endLine)
      ? Math.max(start, Math.min(totalLines, Math.floor(endLine)))
      : totalLines;
  return {
    text: lines.slice(start - 1, end).join('\n'),
    totalLines,
    startLine: start,
    endLine: end,
  };
}

export type McpDocumentEditMode =
  | 'replace_all'
  | 'replace_range'
  | 'replace_selection'
  | 'append'
  | 'insert_at_line';

export interface McpDocumentEditParams {
  mode?: McpDocumentEditMode;
  content: string;
  startLine?: number;
  endLine?: number;
  line?: number;
}

export function applyMcpDocumentEdit(
  currentContent: string,
  params: McpDocumentEditParams,
  selectionRange?: { from: number; to: number } | null
): { nextContent: string; changed: boolean } {
  const mode: McpDocumentEditMode = params.mode || 'replace_all';
  const incoming = typeof params.content === 'string' ? params.content : '';

  if (mode === 'replace_all') {
    return { nextContent: incoming, changed: incoming !== currentContent };
  }

  if (mode === 'append') {
    const separator =
      currentContent.length > 0 && !currentContent.endsWith('\n') && !incoming.startsWith('\n')
        ? '\n'
        : '';
    const nextContent = `${currentContent}${separator}${incoming}`;
    return { nextContent, changed: nextContent !== currentContent };
  }

  if (mode === 'replace_selection') {
    if (!selectionRange || selectionRange.from === selectionRange.to) {
      throw new Error('No text is currently selected in the active editor.');
    }
    const from = Math.max(0, Math.min(currentContent.length, selectionRange.from));
    const to = Math.max(from, Math.min(currentContent.length, selectionRange.to));
    const nextContent = `${currentContent.slice(0, from)}${incoming}${currentContent.slice(to)}`;
    return { nextContent, changed: nextContent !== currentContent };
  }

  if (mode === 'insert_at_line') {
    const lines = currentContent.split('\n');
    const lineNum =
      typeof params.line === 'number' && Number.isFinite(params.line)
        ? Math.max(1, Math.min(lines.length + 1, Math.floor(params.line)))
        : lines.length + 1;
    const insertLines = incoming.split('\n');
    const nextLines = [
      ...lines.slice(0, lineNum - 1),
      ...insertLines,
      ...lines.slice(lineNum - 1),
    ];
    const nextContent = nextLines.join('\n');
    return { nextContent, changed: nextContent !== currentContent };
  }

  if (mode === 'replace_range') {
    if (
      typeof params.startLine !== 'number' ||
      typeof params.endLine !== 'number' ||
      !Number.isFinite(params.startLine) ||
      !Number.isFinite(params.endLine)
    ) {
      throw new Error('replace_range requires numeric startLine and endLine (1-based).');
    }
    const lines = currentContent.split('\n');
    const start = Math.max(1, Math.min(lines.length, Math.floor(params.startLine)));
    const end = Math.max(start, Math.min(lines.length, Math.floor(params.endLine)));
    const replacementLines = incoming.split('\n');
    const nextLines = [
      ...lines.slice(0, start - 1),
      ...replacementLines,
      ...lines.slice(end),
    ];
    const nextContent = nextLines.join('\n');
    return { nextContent, changed: nextContent !== currentContent };
  }

  throw new Error(`Unsupported edit mode: ${String(mode)}`);
}

export interface OpenTabSearchMatch {
  tabId: string;
  title: string;
  filePath: string | null;
  line: number;
  col: number;
  matchText: string;
  snippet: string;
}

export function searchOpenTabsContent(
  tabs: Pick<DocumentTab, 'id' | 'title' | 'filePath' | 'content'>[],
  options: {
    query: string;
    useRegex?: boolean;
    caseSensitive?: boolean;
    maxMatches?: number;
  }
): { totalMatches: number; truncated: boolean; matches: OpenTabSearchMatch[] } {
  const query = (options.query || '').trim();
  if (!query) {
    return { totalMatches: 0, truncated: false, matches: [] };
  }
  const maxMatches = Math.max(1, Math.min(200, options.maxMatches ?? 50));
  const flags = options.caseSensitive ? 'g' : 'gi';
  const pattern = options.useRegex
    ? query
    : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let re: RegExp;
  try {
    re = new RegExp(pattern, flags);
  } catch (err) {
    throw new Error(`Invalid regex pattern: ${err instanceof Error ? err.message : String(err)}`);
  }

  const matches: OpenTabSearchMatch[] = [];
  let truncated = false;

  for (const tab of tabs) {
    const lines = tab.content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i];
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(lineText)) !== null) {
        if (matches.length >= maxMatches) {
          truncated = true;
          return { totalMatches: matches.length, truncated, matches };
        }
        matches.push({
          tabId: tab.id,
          title: tab.title,
          filePath: tab.filePath ?? null,
          line: i + 1,
          col: m.index + 1,
          matchText: m[0],
          snippet: lineText.slice(0, 240),
        });
        if (m[0].length === 0) {
          re.lastIndex += 1;
        }
      }
    }
  }

  return { totalMatches: matches.length, truncated, matches };
}

export interface McpClientConfigSnippets {
  claudeCodeCli: string;
  stdioJson: string;
  streamableHttpJson: string;
}

export function buildMcpClientSnippets(status: Pick<
  McpServerStatus,
  'port' | 'url' | 'requireAuth' | 'token' | 'executablePath'
>): McpClientConfigSnippets {
  const endpoint = status.url || `http://127.0.0.1:${status.port}/mcp`;
  const exePath = status.executablePath || 'onigiri-editor';

  const claudeCodeCli = status.requireAuth
    ? `claude mcp add --transport http onigiri-editor ${endpoint} --header "Authorization: Bearer ${status.token}"`
    : `claude mcp add --transport http onigiri-editor ${endpoint}`;

  const stdioJson = JSON.stringify(
    {
      mcpServers: {
        'onigiri-editor': {
          command: exePath,
          args: ['--mcp-server'],
        },
      },
    },
    null,
    2
  );

  const httpEntry: Record<string, unknown> = {
    type: 'http',
    url: endpoint,
  };
  if (status.requireAuth) {
    httpEntry.headers = {
      Authorization: `Bearer ${status.token}`,
    };
  }
  const streamableHttpJson = JSON.stringify(
    {
      mcpServers: {
        'onigiri-editor': httpEntry,
      },
    },
    null,
    2
  );

  return {
    claudeCodeCli,
    stdioJson,
    streamableHttpJson,
  };
}
