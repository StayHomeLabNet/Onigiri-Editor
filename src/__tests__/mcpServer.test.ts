import { describe, expect, it } from 'vitest';
import {
  applyMcpDocumentEdit,
  buildMcpClientSnippets,
  searchOpenTabsContent,
  sliceLinesRange,
} from '../utils/mcpServerHelpers';

describe('Onigiri MCP Server helpers', () => {
  it('sliceLinesRange slices 1-based inclusive ranges safely', () => {
    const content = 'line1\nline2\nline3\nline4';
    const full = sliceLinesRange(content);
    expect(full.text).toBe(content);
    expect(full.totalLines).toBe(4);
    expect(full.startLine).toBe(1);
    expect(full.endLine).toBe(4);

    const mid = sliceLinesRange(content, 2, 3);
    expect(mid.text).toBe('line2\nline3');
    expect(mid.startLine).toBe(2);
    expect(mid.endLine).toBe(3);

    const clamped = sliceLinesRange(content, 0, 99);
    expect(clamped.startLine).toBe(1);
    expect(clamped.endLine).toBe(4);
  });

  it('applyMcpDocumentEdit supports replace_all, append, insert_at_line, replace_range, replace_selection', () => {
    const base = 'alpha\nbeta\ngamma';

    const repAll = applyMcpDocumentEdit(base, { mode: 'replace_all', content: 'new text' });
    expect(repAll).toEqual({ nextContent: 'new text', changed: true });

    const appended = applyMcpDocumentEdit(base, { mode: 'append', content: 'delta' });
    expect(appended.nextContent).toBe('alpha\nbeta\ngamma\ndelta');

    const inserted = applyMcpDocumentEdit(base, {
      mode: 'insert_at_line',
      line: 2,
      content: 'inserted',
    });
    expect(inserted.nextContent).toBe('alpha\ninserted\nbeta\ngamma');

    const rangeReplaced = applyMcpDocumentEdit(base, {
      mode: 'replace_range',
      startLine: 2,
      endLine: 3,
      content: 'BETA\nGAMMA',
    });
    expect(rangeReplaced.nextContent).toBe('alpha\nBETA\nGAMMA');

    const selReplaced = applyMcpDocumentEdit(
      base,
      { mode: 'replace_selection', content: 'BETA' },
      { from: 6, to: 10 }
    );
    expect(selReplaced.nextContent).toBe('alpha\nBETA\ngamma');

    expect(() =>
      applyMcpDocumentEdit(base, { mode: 'replace_selection', content: 'x' }, null)
    ).toThrow(/No text is currently selected/);
  });

  it('searchOpenTabsContent finds plain and regex matches across multiple tabs', () => {
    const tabs = [
      { id: 't1', title: 'Notes.md', filePath: '/tmp/Notes.md', content: '# Hello\nOnigiri Editor\nhello world' },
      { id: 't2', title: 'Draft.md', filePath: undefined, content: 'Second tab hello 123' },
    ];

    const plain = searchOpenTabsContent(tabs, { query: 'hello', caseSensitive: false });
    expect(plain.totalMatches).toBe(3);
    expect(plain.truncated).toBe(false);
    expect(plain.matches[0]).toMatchObject({ tabId: 't1', line: 1, matchText: 'Hello' });
    expect(plain.matches[2]).toMatchObject({ tabId: 't2', line: 1, filePath: null });

    const regex = searchOpenTabsContent(tabs, { query: '\\d{3}', useRegex: true });
    expect(regex.totalMatches).toBe(1);
    expect(regex.matches[0].matchText).toBe('123');
  });

  it('buildMcpClientSnippets generates Claude Code CLI, Stdio JSON, and Streamable HTTP JSON', () => {
    const snippets = buildMcpClientSnippets({
      port: 49131,
      url: 'http://127.0.0.1:49131/mcp',
      requireAuth: true,
      token: 'onigiri_secret123',
      executablePath: '/Applications/Onigiri Editor.app/Contents/MacOS/onigiri-editor',
    });

    expect(snippets.claudeCodeCli).toContain('claude mcp add --transport http onigiri-editor');
    expect(snippets.claudeCodeCli).toContain('Authorization: Bearer onigiri_secret123');

    const stdioParsed = JSON.parse(snippets.stdioJson);
    expect(stdioParsed.mcpServers['onigiri-editor'].args).toEqual(['--mcp-server']);

    const httpParsed = JSON.parse(snippets.streamableHttpJson);
    expect(httpParsed.mcpServers['onigiri-editor'].url).toBe('http://127.0.0.1:49131/mcp');
    expect(httpParsed.mcpServers['onigiri-editor'].headers.Authorization).toBe(
      'Bearer onigiri_secret123'
    );
  });
});
