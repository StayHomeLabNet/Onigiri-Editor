import { describe, expect, it } from 'vitest';
import {
  computeStats,
  editableHtmlToMarkdown,
  extractHeadings,
  preprocessMarkdownImageDestinations,
  renderMarkdownToEditableHtml,
  renderMarkdownToHtml,
} from '../utils/markdown';

describe('markdown utilities', () => {
  it('normalizes Windows paths and spaced image destinations before parsing', () => {
    const input = '![KIWI WHITE](C:\\Users\\Administrator\\Desktop\\素材\\KIWI WHITE.png)';
    const pre = preprocessMarkdownImageDestinations(input);
    expect(pre).toBe('![KIWI WHITE](<C:/Users/Administrator/Desktop/素材/KIWI WHITE.png>)');
  });

  it('renders Markdown with spaced image paths, GFM tables, and task lists', async () => {
    const md = [
      '# Title',
      '',
      '![KIWI WHITE](C:\\Users\\Alice\\Desktop\\素材\\KIWI WHITE.png)',
      '',
      '- [x] Done task',
      '- [ ] Pending task',
    ].join('\n');

    const html = await renderMarkdownToHtml(md);
    expect(html).toContain('<h1');
    expect(html).toContain('<img');
    expect(html).toContain('KIWI%20WHITE.png');
    expect(html).toContain('type="checkbox"');
  });

  it('extracts headings outside fenced code blocks and computes document stats', () => {
    const md = [
      '# Main Heading',
      '',
      '```markdown',
      '# Ignored Code Heading',
      '```',
      '',
      '## Sub Heading',
      'Hello world!',
    ].join('\n');

    const headings = extractHeadings(md);
    expect(headings.map((h) => `${h.level}:${h.text}`)).toEqual([
      '1:Main Heading',
      '2:Sub Heading',
    ]);

    const stats = computeStats(md);
    expect(stats.lines).toBe(8);
    expect(stats.words).toBeGreaterThan(0);
    expect(stats.chars).toBe(md.length);
  });

  it('converts single line breaks to <br> only when breaks option is enabled, preserving code blocks', async () => {
    const md = [
      'いつもお世話になっております。',
      '早速',
      '',
      '```txt',
      'line1',
      'line2',
      '```',
    ].join('\n');

    const defaultHtml = await renderMarkdownToHtml(md, { breaks: false });
    expect(defaultHtml).not.toContain('<br>');

    const breaksHtml = await renderMarkdownToHtml(md, { breaks: true });
    expect(breaksHtml).toContain('いつもお世話になっております。<br>');
    expect(breaksHtml).toContain('line1\nline2');

    const editableBreaksHtml = await renderMarkdownToEditableHtml(md, { breaks: true });
    expect(editableBreaksHtml).toContain('いつもお世話になっております。<br>');
  });

  it('converts TipTap table HTML (with colgroup and text-align styles) into GFM Markdown table', () => {
    const tiptapTableHtml =
      '<table style="min-width: 75px;"><colgroup><col style="min-width: 25px;"><col style="min-width: 25px;"><col style="min-width: 25px;"></colgroup><tbody><tr><th><p></p></th><th style="text-align: center"><p>Col2</p></th><th style="text-align: right"><p>Col3</p></th></tr><tr><td><p></p></td><td style="text-align: center"><p>A</p></td><td style="text-align: right"><p>1</p></td></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>';

    const md = editableHtmlToMarkdown(tiptapTableHtml);
    expect(md).not.toContain('<table');
    expect(md).not.toContain('<colgroup');
    expect(md).toContain('|  | Col2 | Col3 |');
    expect(md).toContain('| --- | :-: | --: |');
    expect(md).toContain('|  | A | 1 |');
  });
});
