import type {
  HarnessCommandPolicy,
  HarnessSkillItem,
  HarnessThread,
  HarnessTimelineEntry,
} from '../types';

export const READ_ONLY_TOOL_NAMES = new Set([
  'read_file',
  'list_dir',
  'grep_search',
  'find_files',
  'git_status',
  'git_diff',
  'web_fetch',
  'Read',
  'Glob',
  'Grep',
  'LS',
]);

export type GroupedTimelineItem =
  | { kind: 'entry'; entry: HarnessTimelineEntry }
  | {
      kind: 'tool_group';
      id: string;
      entries: Array<Extract<HarnessTimelineEntry, { kind: 'tool_call' }>>;
    };

/**
 * Groups consecutive read-only `tool_call` entries (2 or more in a row)
 * into a single collapsible group so long exploration turns stay clean.
 */
export function groupTimelineEntries(entries: HarnessTimelineEntry[]): GroupedTimelineItem[] {
  const result: GroupedTimelineItem[] = [];
  let buffer: Array<Extract<HarnessTimelineEntry, { kind: 'tool_call' }>> = [];

  const flush = () => {
    if (buffer.length === 0) return;
    if (buffer.length === 1) {
      result.push({ kind: 'entry', entry: buffer[0] });
    } else {
      result.push({
        kind: 'tool_group',
        id: `tgrp-${buffer[0].id}`,
        entries: buffer,
      });
    }
    buffer = [];
  };

  for (const entry of entries) {
    if (entry.kind === 'tool_call' && READ_ONLY_TOOL_NAMES.has(entry.toolName)) {
      buffer.push(entry);
    } else {
      flush();
      result.push({ kind: 'entry', entry });
    }
  }
  flush();
  return result;
}

export function summarizeToolGroup(
  entries: Array<Extract<HarnessTimelineEntry, { kind: 'tool_call' }>>,
  ja: boolean
): string {
  let reads = 0;
  let searches = 0;
  let lists = 0;
  let gitOps = 0;
  let webOps = 0;
  let other = 0;

  for (const e of entries) {
    switch (e.toolName) {
      case 'read_file':
      case 'Read':
        reads++;
        break;
      case 'grep_search':
      case 'find_files':
      case 'Grep':
      case 'Glob':
        searches++;
        break;
      case 'list_dir':
      case 'LS':
        lists++;
        break;
      case 'git_status':
      case 'git_diff':
        gitOps++;
        break;
      case 'web_fetch':
        webOps++;
        break;
      default:
        other++;
        break;
    }
  }

  const parts: string[] = [];
  if (reads > 0) parts.push(ja ? `ファイル閲覧 ${reads}件` : `Read ${reads} file${reads > 1 ? 's' : ''}`);
  if (searches > 0) parts.push(ja ? `検索 ${searches}件` : `${searches} search${searches > 1 ? 'es' : ''}`);
  if (lists > 0) parts.push(ja ? `一覧 ${lists}件` : `${lists} dir list${lists > 1 ? 's' : ''}`);
  if (gitOps > 0) parts.push(ja ? `Git確認 ${gitOps}件` : `${gitOps} git check${gitOps > 1 ? 's' : ''}`);
  if (webOps > 0) parts.push(ja ? `Web取得 ${webOps}件` : `${webOps} web fetch${webOps > 1 ? 'es' : ''}`);
  if (other > 0) parts.push(ja ? `その他 ${other}件` : `${other} other`);

  return parts.join(ja ? '・' : ' · ') || (ja ? `ツール実行 ${entries.length}件` : `${entries.length} tool calls`);
}

// ============================================================================
// Context Window & Token Formatting
// ============================================================================

export function getModelContextLimit(model?: string | null, provider?: string | null): number {
  const m = (model || '').toLowerCase();
  const p = (provider || '').toLowerCase();
  if (m.includes('gemini-2.5') || m.includes('gemini-1.5') || m.includes('gemini-2.0')) {
    return 1_000_000;
  }
  if (m.includes('claude') || m.includes('sonnet') || m.includes('opus') || m.includes('haiku') || p.includes('anthropic') || p.includes('claude')) {
    return 200_000;
  }
  if (m.includes('gpt-4.1') || m.includes('gpt-5')) {
    return 256_000;
  }
  if (m.includes('o3') || m.includes('o4') || m.includes('gpt-4o')) {
    return 128_000;
  }
  if (p.includes('ollama') || p.includes('lmstudio')) {
    return 32_768;
  }
  return 128_000;
}

export function formatTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(Math.round(tokens));
}

export function estimateThreadTokens(
  thread: HarnessThread | null,
  entries: HarnessTimelineEntry[]
): { inputTokens: number; outputTokens: number; totalTokens: number; limit: number; percent: number } {
  const limit = getModelContextLimit(thread?.model, thread?.provider);
  const trackedIn = thread?.inputTokens ?? 0;
  const trackedOut = thread?.outputTokens ?? 0;
  if (trackedIn + trackedOut > 0) {
    const totalTokens = trackedIn + trackedOut;
    return {
      inputTokens: trackedIn,
      outputTokens: trackedOut,
      totalTokens,
      limit,
      percent: Math.min(100, Math.round((totalTokens / limit) * 100)),
    };
  }
  // Fallback rough estimate (~3.5 chars per token for mixed JP/EN)
  let chars = 0;
  for (const e of entries) {
    if (e.kind === 'notice' && e.id.startsWith('notice-fresh-')) {
      chars = 0;
    } else if (e.kind === 'user_message' || e.kind === 'assistant_message' || e.kind === 'thinking') {
      chars += e.content.length;
    } else if (e.kind === 'tool_call') {
      chars += (e.argsPreview?.length || 0) + (e.outputPreview?.length || 0);
    }
  }
  const estTotal = Math.round(chars / 3.5);
  return {
    inputTokens: estTotal,
    outputTokens: 0,
    totalTokens: estTotal,
    limit,
    percent: Math.min(100, Math.round((estTotal / limit) * 100)),
  };
}

// ============================================================================
// Command Policy (Allowlist / Denylist)
// ============================================================================

export const DEFAULT_COMMAND_ALLOW_PREFIXES = [
  'npm test',
  'npm run test',
  'npm run build',
  'npm run lint',
  'npx tsc',
  'npx vitest',
  'cargo test',
  'cargo check',
  'git status',
  'git diff',
  'git log',
  'git branch',
  'ls',
  'pwd',
];

export const DEFAULT_COMMAND_DENY_PATTERNS = [
  'rm -rf /',
  'rm -rf ~',
  'git push --force',
  'git push -f',
  'git reset --hard',
  'sudo ',
  'mkfs',
  'dd if=',
  ':(){:|:&};:',
];

export const HARNESS_CMD_POLICY_KEY = 'onigiri-markdown.harness.commandPolicy.v1';

export function loadCommandPolicy(): HarnessCommandPolicy {
  try {
    const raw = localStorage.getItem(HARNESS_CMD_POLICY_KEY);
    if (!raw) {
      return {
        allowPrefixes: [...DEFAULT_COMMAND_ALLOW_PREFIXES],
        denyPatterns: [...DEFAULT_COMMAND_DENY_PATTERNS],
      };
    }
    const parsed = JSON.parse(raw);
    return {
      allowPrefixes: Array.isArray(parsed?.allowPrefixes)
        ? parsed.allowPrefixes.filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
        : [...DEFAULT_COMMAND_ALLOW_PREFIXES],
      denyPatterns: Array.isArray(parsed?.denyPatterns)
        ? parsed.denyPatterns.filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
        : [...DEFAULT_COMMAND_DENY_PATTERNS],
    };
  } catch {
    return {
      allowPrefixes: [...DEFAULT_COMMAND_ALLOW_PREFIXES],
      denyPatterns: [...DEFAULT_COMMAND_DENY_PATTERNS],
    };
  }
}

export function saveCommandPolicy(policy: HarnessCommandPolicy): void {
  try {
    localStorage.setItem(HARNESS_CMD_POLICY_KEY, JSON.stringify(policy));
  } catch {
    // ignore storage errors
  }
}

export function extractCommandPrefix(command: string): string {
  const parts = command.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  const twoWordCmds = new Set(['npm', 'npx', 'pnpm', 'yarn', 'cargo', 'git', 'python', 'python3', 'pytest', 'go', 'docker', 'gh']);
  if (twoWordCmds.has(parts[0])) {
    if (parts[0] === 'npm' && parts[1] === 'run' && parts.length >= 3) {
      return `${parts[0]} ${parts[1]} ${parts[2]}`;
    }
    return `${parts[0]} ${parts[1]}`;
  }
  return parts[0];
}

export function evaluateCommandPolicy(
  command: string,
  policy: HarnessCommandPolicy
): 'allow' | 'deny' | 'ask' {
  const trimmed = command.trim();
  const lower = trimmed.toLowerCase();
  for (const deny of policy.denyPatterns) {
    const d = deny.trim().toLowerCase();
    if (d && lower.includes(d)) return 'deny';
  }
  // Never auto-allow chained shell operators (&&, ||, ;, |, >, $(), `)
  if (/[;&|`><]|\$\(/.test(trimmed)) {
    return 'ask';
  }
  for (const prefix of policy.allowPrefixes) {
    const p = prefix.trim().toLowerCase();
    if (!p) continue;
    if (lower === p || lower.startsWith(`${p} `)) {
      return 'allow';
    }
  }
  return 'ask';
}

// ============================================================================
// Unified Diff Hunk Parser & Hunk-Level Revert
// ============================================================================

export interface DiffHunkLine {
  type: 'context' | 'add' | 'del';
  text: string;
}

export interface ParsedDiffHunk {
  index: number;
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffHunkLine[];
}

export function parseUnifiedDiffHunks(unifiedDiff: string): ParsedDiffHunk[] {
  const rawLines = unifiedDiff.replace(/\r\n/g, '\n').split('\n');
  const hunks: ParsedDiffHunk[] = [];
  let current: ParsedDiffHunk | null = null;

  for (const line of rawLines) {
    const headerMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/);
    if (headerMatch) {
      if (current) hunks.push(current);
      current = {
        index: hunks.length,
        header: line,
        oldStart: Number(headerMatch[1]),
        oldCount: headerMatch[2] !== undefined ? Number(headerMatch[2]) : 1,
        newStart: Number(headerMatch[3]),
        newCount: headerMatch[4] !== undefined ? Number(headerMatch[4]) : 1,
        lines: [],
      };
      continue;
    }
    if (!current) continue;
    if (line.startsWith('+') && !line.startsWith('+++')) {
      current.lines.push({ type: 'add', text: line.slice(1) });
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      current.lines.push({ type: 'del', text: line.slice(1) });
    } else if (line.startsWith(' ')) {
      current.lines.push({ type: 'context', text: line.slice(1) });
    }
  }
  if (current) hunks.push(current);
  return hunks;
}

/**
 * Reverts a single hunk from the current (post-change) file content.
 * Returns the updated file text, or null if the hunk no longer matches cleanly.
 */
export function revertHunkFromText(currentText: string, hunk: ParsedDiffHunk): string | null {
  const hasCrlf = currentText.includes('\r\n');
  const eol = hasCrlf ? '\r\n' : '\n';
  const hadTrailingNewline = currentText.endsWith('\n');
  const fileLines = currentText.replace(/\r\n/g, '\n').split('\n');
  if (hadTrailingNewline && fileLines[fileLines.length - 1] === '') {
    fileLines.pop();
  }

  const expectedNewLines = hunk.lines
    .filter((l) => l.type === 'context' || l.type === 'add')
    .map((l) => l.text);
  const restoredOldLines = hunk.lines
    .filter((l) => l.type === 'context' || l.type === 'del')
    .map((l) => l.text);

  // Locate expectedNewLines near hunk.newStart - 1 (with small fuzzy window)
  const targetIdx = Math.max(0, hunk.newStart - 1);
  let matchAt = -1;
  const maxOffset = Math.max(20, fileLines.length);

  const matchesAt = (pos: number): boolean => {
    if (pos < 0 || pos + expectedNewLines.length > fileLines.length) return false;
    for (let i = 0; i < expectedNewLines.length; i++) {
      if (fileLines[pos + i] !== expectedNewLines[i]) return false;
    }
    return true;
  };

  if (expectedNewLines.length === 0) {
    matchAt = Math.min(targetIdx, fileLines.length);
  } else {
    for (let offset = 0; offset <= maxOffset; offset++) {
      if (matchesAt(targetIdx + offset)) {
        matchAt = targetIdx + offset;
        break;
      }
      if (offset > 0 && matchesAt(targetIdx - offset)) {
        matchAt = targetIdx - offset;
        break;
      }
    }
  }

  if (matchAt < 0) return null;

  const updated = [
    ...fileLines.slice(0, matchAt),
    ...restoredOldLines,
    ...fileLines.slice(matchAt + expectedNewLines.length),
  ];
  return updated.join(eol) + (hadTrailingNewline ? eol : '');
}

// ============================================================================
// Workspace Skills (.onigiri/skills/*.md)
// ============================================================================

export function parseSkillMarkdown(filePath: string, content: string): HarnessSkillItem {
  const baseName = (filePath.split(/[/\\]/).pop() || 'skill')
    .replace(/\.(md|markdown|txt)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-');

  let name = baseName || 'skill';
  let description = '';
  let body = content.trim();

  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (fmMatch) {
    const fm = fmMatch[1];
    body = fmMatch[2].trim();
    const nameMatch = fm.match(/^name:\s*(.+)$/m);
    const descMatch = fm.match(/^description:\s*(.+)$/m);
    if (nameMatch) {
      name = nameMatch[1].trim().replace(/^["']|["']$/g, '').replace(/^\/+/, '');
    }
    if (descMatch) {
      description = descMatch[1].trim().replace(/^["']|["']$/g, '');
    }
  }

  if (!description) {
    const firstLine = body
      .split(/\r?\n/)
      .map((l) => l.replace(/^#+\s*/, '').trim())
      .find(Boolean);
    description = (firstLine || name).slice(0, 80);
  }

  return {
    id: `skill-${name}`,
    command: `/${name}`,
    name,
    description,
    prompt: body,
    sourcePath: filePath,
  };
}

// ============================================================================
// Export Thread Timeline to Markdown
// ============================================================================

export function exportThreadToMarkdown(
  thread: HarnessThread,
  entries: HarnessTimelineEntry[]
): string {
  const lines: string[] = [
    `# ${thread.title}`,
    '',
    `- Provider: \`${thread.provider}\` / \`${thread.model || 'auto'}\``,
    `- Workspace: \`${thread.workspaceRoot}\``,
    ...(thread.branch ? [`- Branch: \`${thread.branch}\``] : []),
    '',
    '---',
    '',
  ];

  for (const e of entries) {
    switch (e.kind) {
      case 'user_message':
        lines.push('## User', '', e.content, '');
        break;
      case 'assistant_message':
        lines.push(`## Assistant (${e.model || thread.model || thread.provider})`, '', e.content, '');
        break;
      case 'plan_card':
        lines.push('### Plan', '', e.summary, '');
        e.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
        lines.push('');
        break;
      case 'turn_diff':
        lines.push(
          `### File Changes (${e.files.length})${e.reverted ? ' [Reverted]' : e.accepted ? ' [Accepted]' : ''}`,
          ''
        );
        for (const f of e.files) {
          lines.push(`- \`${f.relativePath}\` (+${f.additions} / -${f.deletions})`);
        }
        lines.push('');
        break;
      default:
        break;
    }
  }

  return lines.join('\n');
}
