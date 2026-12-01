import { describe, expect, it } from 'vitest';
import {
  buildCharacterSpeechPrompt,
  computeManuscriptMetrics,
  convertNovelForPlatform,
  createDefaultNovelProjectData,
  formatNovelTypesetting,
  generateCharacterMermaidDiagram,
  preprocessNovelSyntaxForHtml,
} from '../utils/novelTools';
import {
  computeStats,
  editableHtmlToMarkdown,
  exportStandaloneHtml,
  renderMarkdownToEditableHtml,
  renderMarkdownToHtml,
} from '../utils/markdown';
import { checkMarkdownCompatibility } from '../utils/markdownCompat';
import { BUILTIN_TEMPLATES } from '../utils/templates';

describe('novelTools - ruby & bouten rendering and bidirectional round-trip', () => {
  it('renders pipe ruby, auto Kanji ruby, paren ruby, and bouten in static HTML while protecting code spans', async () => {
    const md =
      '彼は｜星屑《スターダスト》と時計塔《とけいとう》を見上げ、|紅蓮(ぐれん)の《《約束》》と `｜コード《むし》` を呟いた。';
    const html = await renderMarkdownToHtml(md);
    expect(html).toContain('<ruby>星屑<rp>（</rp><rt>スターダスト</rt><rp>）</rp></ruby>');
    expect(html).toContain('<ruby>時計塔<rp>（</rp><rt>とけいとう</rt><rp>）</rp></ruby>');
    expect(html).toContain('<ruby>紅蓮<rp>（</rp><rt>ぐれん</rt><rp>）</rp></ruby>');
    expect(html).toContain('<em class="mf-bouten" data-bouten="true">約束</em>');
    expect(html).toContain('<code>｜コード《むし》</code>');
  });

  it('preserves ruby and bouten losslessly through editable HTML -> Markdown round-trip', async () => {
    const original = '　｜暁《あかつき》の空に《《十三回目》》の鐘と漢字《かんじ》が響く。\n';
    const editableHtml = await renderMarkdownToEditableHtml(original);
    expect(editableHtml).toContain('data-type="ruby-inline"');
    expect(editableHtml).toContain('data-type="bouten-inline"');
    const roundTripped = editableHtmlToMarkdown(editableHtml);
    expect(roundTripped).toContain('｜暁《あかつき》');
    expect(roundTripped).toContain('《《十三回目》》');
    expect(roundTripped).toContain('漢字《かんじ》');
  });

  it('does not corrupt Markdown GFM tables when preprocessing halfwidth pipes', () => {
    const tableMd = '| 項目 | 説明 |\n| :--- | :--- |\n| A(1) | B(2) |';
    expect(preprocessNovelSyntaxForHtml(tableMd, 'static')).toBe(tableMd);
  });

  it('exports standalone HTML with vertical writing CSS when verticalWriting option is enabled', () => {
    const out = exportStandaloneHtml('テスト小説', '<p>本文</p>', 'sepia', '', {
      verticalWriting: true,
    });
    expect(out).toContain('writing-mode: vertical-rl');
    expect(out).toContain('lang="ja"');
  });
});

describe('novelTools - 400-character manuscript calculation & dialogue ratio', () => {
  it('computes 20x20 grid lines, 400-char pages, ruby-stripped body chars, and dialogue ratio', () => {
    // Line 1: 25 chars after stripping ruby -> 2 lines on 20-char grid
    // Line 2: blank -> 1 line
    // Line 3: dialogue 「こんにちは」（7 chars including quotes） -> 1 line
    const md = [
      '# 第一章',
      '　｜吾輩《わがはい》は猫である。名前はまだ無い。どこで生まれたかとんと見当がつかぬ。',
      '',
      '「こんにちは」',
    ].join('\n');

    const metrics = computeManuscriptMetrics(md);
    expect(metrics.manuscriptLines20).toBeGreaterThanOrEqual(5);
    expect(metrics.manuscriptPages400).toBe(1);
    expect(metrics.dialogueRatioPercent).toBeGreaterThan(0);

    const fullStats = computeStats(md);
    expect(fullStats.manuscriptPages400).toBe(metrics.manuscriptPages400);
    expect(fullStats.novelBodyChars).toBe(metrics.novelBodyChars);
    // Ruby reading "わがはい" (4 chars) must NOT be counted in novelBodyChars
    expect(fullStats.novelBodyChars).toBeLessThan(fullStats.charsNoSpaces);
  });

  it('rolls over to page 2 once 20-char grid lines exceed 20 lines', () => {
    const twentyOneLines = Array.from({ length: 21 }, () => '　あいうえおかきくけこ').join('\n');
    const metrics = computeManuscriptMetrics(twentyOneLines);
    expect(metrics.manuscriptLines20).toBe(21);
    expect(metrics.manuscriptPages400).toBe(2);
  });
});

describe('novelTools - typesetting formatter & web novel platform converters', () => {
  it('indents narrative paragraphs, unindents dialogue, normalizes ellipsis/dash, and spaces ！/？', () => {
    const raw = [
      '地の文の段落です…本当に―そうなのか！信じられない。',
      '　「会話文の行頭空白は消え、句点も消える。」',
    ].join('\n');

    const res = formatNovelTypesetting(raw);
    expect(res.changedLines).toBe(2);
    const lines = res.content.split('\n');
    expect(lines[0]).toBe('　地の文の段落です……本当に――そうなのか！　信じられない。');
    expect(lines[1]).toBe('「会話文の行頭空白は消え、句点も消える」');
  });

  it('converts bouten and headings appropriately for Narou, Kakuyomu, Aozora, and Plain', () => {
    const src = '# 第一話\n|運命《さだめ》の《《決戦》》が始まる。';

    const narou = convertNovelForPlatform(src, 'narou');
    expect(narou).toContain('【第一話】');
    expect(narou).toContain('｜運命《さだめ》');
    expect(narou).toContain('｜決戦《・・》');

    const kakuyomu = convertNovelForPlatform(src, 'kakuyomu');
    expect(kakuyomu).toContain('｜運命《さだめ》');
    expect(kakuyomu).toContain('《《決戦》》');

    const aozora = convertNovelForPlatform(src, 'aozora');
    expect(aozora).toContain('［＃大見出し］第一話［＃大見出し終わり］');
    expect(aozora).toContain('決戦［＃「決戦」に傍点］');

    const plain = convertNovelForPlatform(src, 'plain');
    expect(plain).toContain('運命の決戦が始まる。');
    expect(plain).not.toContain('さだめ');
  });

  it('flags platform-specific incompatibilities for Narou, Kakuyomu, and Aozora', () => {
    const md = '# 見出し\n|漢字《とてもながすぎるふりがなです》と《《傍点》》…';
    const narouIssues = checkMarkdownCompatibility(md, 'narou', 'ja', true);
    expect(narouIssues.some((i) => i.code === 'bouten')).toBe(true);
    expect(narouIssues.some((i) => i.code === 'ruby-format')).toBe(true);
    expect(narouIssues.some((i) => i.code === 'novel-punctuation')).toBe(true);

    const aozoraIssues = checkMarkdownCompatibility(md, 'aozora', 'ja', true);
    expect(aozoraIssues.some((i) => i.id.startsWith('aozora-halfpipe'))).toBe(true);
  });

  it('generates Mermaid character diagram, AI speech prompt, and includes built-in novel templates', () => {
    const proj = createDefaultNovelProjectData('ja');
    const mermaid = generateCharacterMermaidDiagram(proj.characters, proj.relationships, 'LR');
    expect(mermaid).toContain('flowchart LR');
    expect(mermaid).toContain('<-->');

    const prompt = buildCharacterSpeechPrompt(proj.characters, proj.relationships, 'ja');
    expect(prompt).toContain('一人称');
    expect(prompt).toContain('口調');

    expect(BUILTIN_TEMPLATES.some((t) => t.id === 'novel-manuscript')).toBe(true);
    expect(BUILTIN_TEMPLATES.some((t) => t.id === 'novel-worldbuilding')).toBe(true);
  });
});
