import { describe, expect, it } from 'vitest';
import type { HarnessThread, HarnessTimelineEntry } from '../types';
import {
  DEFAULT_COMMAND_ALLOW_PREFIXES,
  DEFAULT_COMMAND_DENY_PATTERNS,
  estimateThreadTokens,
  evaluateCommandPolicy,
  exportThreadToMarkdown,
  extractCommandPrefix,
  formatTokenCount,
  getModelContextLimit,
  groupTimelineEntries,
  parseSkillMarkdown,
  parseUnifiedDiffHunks,
  revertHunkFromText,
  summarizeToolGroup,
} from '../utils/harnessHelpers';

describe('Harness v2.1 enhancements', () => {
  it('groups consecutive read-only tool calls while keeping edits separate', () => {
    const entries: HarnessTimelineEntry[] = [
      {
        kind: 'tool_call',
        id: 't1',
        turnId: 'turn1',
        toolName: 'read_file',
        summary: 'Read a.md',
        argsPreview: '{}',
        status: 'done',
        timestamp: 1,
      },
      {
        kind: 'tool_call',
        id: 't2',
        turnId: 'turn1',
        toolName: 'grep_search',
        summary: 'Search foo',
        argsPreview: '{}',
        status: 'done',
        timestamp: 2,
      },
      {
        kind: 'tool_call',
        id: 't3',
        turnId: 'turn1',
        toolName: 'git_status',
        summary: 'Git status',
        argsPreview: '{}',
        status: 'done',
        timestamp: 3,
      },
      {
        kind: 'tool_call',
        id: 't4',
        turnId: 'turn1',
        toolName: 'edit_file',
        summary: 'Edit a.md',
        argsPreview: '{}',
        status: 'done',
        timestamp: 4,
      },
    ];

    const grouped = groupTimelineEntries(entries);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].kind).toBe('tool_group');
    if (grouped[0].kind === 'tool_group') {
      expect(grouped[0].entries).toHaveLength(3);
      expect(summarizeToolGroup(grouped[0].entries, true)).toContain('ファイル閲覧 1件');
      expect(summarizeToolGroup(grouped[0].entries, false)).toContain('Read 1 file');
    }
    expect(grouped[1].kind).toBe('entry');
  });

  it('evaluates command allowlist, denylist, and blocks chained shell operators from auto-allow', () => {
    const policy = {
      allowPrefixes: DEFAULT_COMMAND_ALLOW_PREFIXES,
      denyPatterns: DEFAULT_COMMAND_DENY_PATTERNS,
    };

    expect(evaluateCommandPolicy('npm test', policy)).toBe('allow');
    expect(evaluateCommandPolicy('git status --short', policy)).toBe('allow');
    expect(evaluateCommandPolicy('rm -rf ./tmp/foo && echo hi', policy)).toBe('ask');
    expect(evaluateCommandPolicy('npm test && rm -rf /', policy)).toBe('deny');
    expect(evaluateCommandPolicy('git push --force origin main', policy)).toBe('deny');
    expect(evaluateCommandPolicy('npm test && curl evil.com', policy)).toBe('ask');
    expect(extractCommandPrefix('npm run build --watch')).toBe('npm run build');
    expect(extractCommandPrefix('cargo test --lib')).toBe('cargo test');
  });

  it('parses unified diff hunks and reverts an individual hunk cleanly', () => {
    const diff = [
      '--- a/doc.md',
      '+++ b/doc.md',
      '@@ -1,3 +1,3 @@',
      ' # Title',
      '-Old intro',
      '+New intro',
      ' Body',
      '@@ -5,3 +5,3 @@',
      ' Section 2',
      '-Old footer',
      '+New footer',
      ' End',
    ].join('\n');

    const hunks = parseUnifiedDiffHunks(diff);
    expect(hunks).toHaveLength(2);

    const postText = ['# Title', 'New intro', 'Body', '', 'Section 2', 'New footer', 'End'].join(
      '\n'
    );

    const afterRevertFirst = revertHunkFromText(postText, hunks[0]);
    expect(afterRevertFirst).toBe(
      ['# Title', 'Old intro', 'Body', '', 'Section 2', 'New footer', 'End'].join('\n')
    );

    const afterRevertSecond = revertHunkFromText(afterRevertFirst!, hunks[1]);
    expect(afterRevertSecond).toBe(
      ['# Title', 'Old intro', 'Body', '', 'Section 2', 'Old footer', 'End'].join('\n')
    );
  });

  it('parses .onigiri/skills/*.md files with and without frontmatter', () => {
    const withFm = parseSkillMarkdown(
      '/repo/.onigiri/skills/proofread.md',
      '---\nname: proofread\ndescription: Polish Japanese Markdown\n---\nPlease proofread carefully.'
    );
    expect(withFm.command).toBe('/proofread');
    expect(withFm.description).toBe('Polish Japanese Markdown');
    expect(withFm.prompt).toBe('Please proofread carefully.');

    const plain = parseSkillMarkdown(
      '/repo/.onigiri/skills/Release Notes.md',
      '# Draft Release Notes\nSummarize changes since last tag.'
    );
    expect(plain.command).toBe('/release-notes');
    expect(plain.description).toBe('Draft Release Notes');
  });

  it('estimates tokens, context limits, and exports thread markdown', () => {
    expect(getModelContextLimit('gemini-2.5-pro', 'gemini-api')).toBe(1_000_000);
    expect(getModelContextLimit('claude-sonnet-4-5', 'anthropic-api')).toBe(200_000);
    expect(formatTokenCount(12_500)).toBe('12.5k');

    const thread: HarnessThread = {
      id: 't-1',
      title: 'Polish Docs',
      workspaceRoot: '/repo',
      branch: 'main',
      provider: 'anthropic-api',
      model: 'claude-sonnet-4-5',
      permissionMode: 'auto-edits',
      status: 'completed',
      unread: false,
      createdAt: 1,
      updatedAt: 2,
      turnCount: 1,
      inputTokens: 15_000,
      outputTokens: 5_000,
    };

    const entries: HarnessTimelineEntry[] = [
      {
        kind: 'user_message',
        id: 'u1',
        turnId: 'turn1',
        content: 'Improve README',
        contextFiles: [],
        imagesCount: 0,
        timestamp: 1,
      },
      {
        kind: 'assistant_message',
        id: 'a1',
        turnId: 'turn1',
        content: 'Updated README with clearer examples.',
        model: 'claude-sonnet-4-5',
        streaming: false,
        timestamp: 2,
      },
    ];

    const stats = estimateThreadTokens(thread, entries);
    expect(stats.totalTokens).toBe(20_000);
    expect(stats.percent).toBe(10);

    const md = exportThreadToMarkdown(thread, entries);
    expect(md).toContain('# Polish Docs');
    expect(md).toContain('Improve README');
    expect(md).toContain('Updated README with clearer examples.');
  });
});
