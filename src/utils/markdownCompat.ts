import type { Locale, MarkdownCompatTarget } from '../types';

export interface MarkdownCompatIssue {
  id: string;
  line: number;
  severity: 'warning' | 'info';
  code:
    | 'single-line-break'
    | 'wikilink'
    | 'callout'
    | 'math'
    | 'mermaid'
    | 'footnote'
    | 'task-list'
    | 'table'
    | 'bouten'
    | 'ruby-format'
    | 'novel-indent'
    | 'novel-punctuation'
    | 'unsupported-md';
  title: string;
  detail: string;
}

const NOVEL_TARGETS = new Set<MarkdownCompatTarget>(['narou', 'kakuyomu', 'aozora']);

function getTargetDisplayName(target: MarkdownCompatTarget, ja: boolean): string {
  switch (target) {
    case 'github':
      return 'GitHub';
    case 'commonmark':
      return ja ? '標準 CommonMark' : 'CommonMark';
    case 'narou':
      return ja ? '小説家になろう' : 'Narou';
    case 'kakuyomu':
      return ja ? 'カクヨム' : 'Kakuyomu';
    case 'aozora':
      return ja ? '青空文庫' : 'Aozora Bunko';
    default:
      return 'Onigiri';
  }
}

/**
 * Checks Markdown text for syntax constructs whose rendering may differ
 * when pasted/published to the chosen target flavor (`github`, `commonmark`, `onigiri`, `narou`, `kakuyomu`, or `aozora`).
 */
export function checkMarkdownCompatibility(
  markdown: string,
  target: MarkdownCompatTarget,
  locale: Locale,
  previewSingleLineBreak = true
): MarkdownCompatIssue[] {
  if (!markdown) return [];
  const ja = locale === 'ja';
  const lines = markdown.split(/\r?\n/);
  const issues: MarkdownCompatIssue[] = [];
  const isNovelTarget = NOVEL_TARGETS.has(target);
  const targetLabel = getTargetDisplayName(target, ja);

  let inFence = false;
  let fenceChar = '';
  let inFrontmatter = lines[0]?.trim() === '---';
  let frontmatterClosed = false;

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const raw = lines[i];
    const trimmed = raw.trim();

    if (inFrontmatter && i > 0) {
      if (trimmed === '---' || trimmed === '...') {
        inFrontmatter = false;
        frontmatterClosed = true;
      }
      continue;
    }
    if (i === 0 && inFrontmatter && !frontmatterClosed) continue;

    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceChar = marker;
        const lang = fenceMatch[2].trim().toLowerCase();
        if (isNovelTarget) {
          issues.push({
            id: `fence-${lineNum}`,
            line: lineNum,
            severity: 'warning',
            code: 'unsupported-md',
            title: ja ? 'コードブロック記法（```）' : 'Fenced code block',
            detail: ja
              ? `${targetLabel} ではコードブロック記法はそのまま記号として表示されます。`
              : `${targetLabel} does not render Markdown code fences.`,
          });
        } else if (lang === 'mermaid' && target === 'commonmark') {
          issues.push({
            id: `mermaid-${lineNum}`,
            line: lineNum,
            severity: 'warning',
            code: 'mermaid',
            title: ja ? 'Mermaid 図ブロック' : 'Mermaid diagram block',
            detail: ja
              ? '標準 CommonMark 環境では図として描画されずコードブロックとして表示されます。'
              : 'Renders as a plain code block in strict CommonMark renderers.',
          });
        }
      } else if (marker === fenceChar) {
        inFence = false;
      }
      continue;
    }

    if (inFence) continue;

    // Novel submission site checks (小説家になろう / カクヨム / 青空文庫)
    if (isNovelTarget) {
      // 1. Markdown headings / emphasis / links that novel platforms print literally
      if (/^#{1,6}\s+/.test(trimmed)) {
        issues.push({
          id: `novel-heading-${lineNum}`,
          line: lineNum,
          severity: 'warning',
          code: 'unsupported-md',
          title: ja ? 'Markdown 見出し（#）' : 'Markdown heading (#)',
          detail: ja
            ? `${targetLabel} では「#」がそのまま表示されます。「小説ツール → 書式変換」で章見出しへ一括変換できます。`
            : `${targetLabel} prints '#' literally. Use the Novel Format Converter to convert headings.`,
        });
      }
      if (/\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)/.test(raw)) {
        issues.push({
          id: `novel-md-${lineNum}`,
          line: lineNum,
          severity: 'warning',
          code: 'unsupported-md',
          title: ja ? 'Markdown 強調・リンク記法' : 'Markdown bold or link syntax',
          detail: ja
            ? `${targetLabel} では **太字** や [リンク](URL) は解釈されず記号のまま表示されます。`
            : `${targetLabel} does not parse Markdown **bold** or [links](url).`,
        });
      }
      if (/<ruby\b/i.test(raw)) {
        issues.push({
          id: `novel-html-ruby-${lineNum}`,
          line: lineNum,
          severity: 'warning',
          code: 'ruby-format',
          title: ja ? 'HTML <ruby> タグ' : 'Raw HTML <ruby> tag',
          detail: ja
            ? `${targetLabel} では HTML タグではなく「｜漢字《かんじ》」形式のルビ記法を使用してください。`
            : `${targetLabel} expects pipe ruby syntax (｜漢字《かんじ》) instead of HTML <ruby> tags.`,
        });
      }

      // 2. Bouten compatibility per site
      if (/《《[^《》\n]+?》》/.test(raw)) {
        if (target === 'narou') {
          issues.push({
            id: `narou-bouten-${lineNum}`,
            line: lineNum,
            severity: 'warning',
            code: 'bouten',
            title: ja ? 'カクヨム式傍点《《…》》' : 'Kakuyomu-style bouten 《《...》》',
            detail: ja
              ? '小説家になろうでは《《傍点》》記法に非対応です。書式変換で「｜傍点《・・》」形式へ自動変換できます。'
              : 'Narou does not support 《《...》》 bouten natively; convert to dot-ruby ｜強調《・・》.',
          });
        } else if (target === 'aozora') {
          issues.push({
            id: `aozora-bouten-${lineNum}`,
            line: lineNum,
            severity: 'warning',
            code: 'bouten',
            title: ja ? 'カクヨム式傍点《《…》》' : 'Kakuyomu-style bouten 《《...》》',
            detail: ja
              ? '青空文庫形式では「強調［＃「強調」に傍点］」と記述します。書式変換で一括変換できます。'
              : 'Aozora Bunko uses ［＃「...」に傍点］注記 syntax instead of 《《...》》.',
          });
        }
      }

      // 3. Ruby pipe & length checks
      if (target === 'aozora' && /\|[^|｜《》\n]+?《[^《》\n]+?》/.test(raw)) {
        issues.push({
          id: `aozora-halfpipe-${lineNum}`,
          line: lineNum,
          severity: 'warning',
          code: 'ruby-format',
          title: ja ? '半角パイプ「|」のルビ指定' : 'Halfwidth pipe "|" in ruby',
          detail: ja
            ? '青空文庫では全角縦線「｜漢字《かんじ》」のみがルビ開始記号として認識されます。'
            : 'Aozora Bunko requires fullwidth pipe "｜" to mark ruby start.',
        });
      }
      if (target === 'kakuyomu' && /[|｜][^|｜()（）\n]+?[(（][^()（）\n]+?[)）]/.test(raw)) {
        issues.push({
          id: `kakuyomu-paren-ruby-${lineNum}`,
          line: lineNum,
          severity: 'warning',
          code: 'ruby-format',
          title: ja ? '丸括弧ルビ｜漢字(かんじ)' : 'Parenthesis ruby syntax',
          detail: ja
            ? 'カクヨムでは丸括弧ルビは非対応です。「｜漢字《かんじ》」形式を使用してください。'
            : 'Kakuyomu requires double angle brackets ｜漢字《かんじ》 for ruby.',
        });
      }
      if (target === 'narou') {
        const rubyMatches = raw.matchAll(/(?:[|｜]([^|｜《》\n]+?)|([一-龠々〆ヵヶ㐂-䶵]+?))《([^《》\n]+?)》/g);
        for (const m of rubyMatches) {
          const rt = m[3] || '';
          if (Array.from(rt).length > 10) {
            issues.push({
              id: `narou-ruby-len-${lineNum}`,
              line: lineNum,
              severity: 'warning',
              code: 'ruby-format',
              title: ja ? 'ルビ文字数上限（10文字超）' : 'Ruby reading exceeds 10 chars',
              detail: ja
                ? `小説家になろうでは《》内のルビが10文字を超えるとルビ変換されません（現在 ${Array.from(rt).length} 文字）。`
                : `Narou ignores ruby readings longer than 10 characters (found ${Array.from(rt).length}).`,
            });
            break;
          }
        }
      }

      // 4. Japanese novel typesetting diagnostics (odd ellipsis/dash & missing space after ！？)
      const oddEllipsis = raw.match(/(?<!…)…(?!…)|(?<!…)……(?!…)*…(?!…)/);
      const oddDash = raw.match(/(?<![―—])[―—](?![―—])/);
      if (oddEllipsis || oddDash || /\.{3,}/.test(raw)) {
        issues.push({
          id: `novel-ellipsis-${lineNum}`,
          line: lineNum,
          severity: 'info',
          code: 'novel-punctuation',
          title: ja ? '三点リーダー・ダッシュの奇数使い' : 'Odd count of ellipsis or dash',
          detail: ja
            ? '小説組版では「……」「――」のように2文字（偶数）単位での記述が推奨されます。「組版一括整形」で自動修正できます。'
            : 'Standard Japanese novel typesetting pairs "……" and "――" in multiples of two.',
        });
      }
      if (/[！？](?![！？」』）】〉》〕”"\s　]|$)/.test(raw)) {
        issues.push({
          id: `novel-excl-space-${lineNum}`,
          line: lineNum,
          severity: 'info',
          code: 'novel-punctuation',
          title: ja ? '感嘆符・疑問符（！？）直後の全角アキ無し' : 'Missing fullwidth space after ！/？',
          detail: ja
            ? '文中の「！」「？」の直後（閉じ括弧前を除く）には全角スペースを1字入れるのが標準組版ルールです。'
            : 'Standard Japanese typesetting places a fullwidth space after ！ or ？ unless followed by a closing quote.',
        });
      }
      continue;
    }

    // Standard Markdown target checks (GitHub / CommonMark / Onigiri)
    if (
      (target === 'github' || target === 'commonmark') &&
      (/[|｜][^|｜《》\n]+?《[^《》\n]+?》/.test(raw) || /《《[^《》\n]+?》》/.test(raw))
    ) {
      issues.push({
        id: `md-ruby-${lineNum}`,
        line: lineNum,
        severity: 'info',
        code: 'ruby-format',
        title: ja ? '小説ルビ・傍点記法（｜漢字《かんじ》 / 《《傍点》》）' : 'Novel ruby / bouten syntax',
        detail: ja
          ? `${targetLabel} では小説用ルビ記法はそのまま表示されます（HTML の <ruby> タグのみ対応）。`
          : `${targetLabel} does not parse novel pipe-ruby syntax natively; only HTML <ruby> is supported.`,
      });
    }

    // 1. WikiLinks [[...]]
    if (/\[\[[^\[\]\n]+\]\]/.test(raw) && target !== 'onigiri') {
      issues.push({
        id: `wiki-${lineNum}`,
        line: lineNum,
        severity: 'warning',
        code: 'wikilink',
        title: ja ? 'Wikiリンク [[...]]' : 'WikiLink [[...]] syntax',
        detail: ja
          ? `${targetLabel} ではリンクとして解釈されず、そのまま [[...]] と表示されます。`
          : `Not supported as a link in ${targetLabel}; displays as raw [[...]] text.`,
      });
    }

    // 2. GitHub Callouts > [!NOTE]
    if (/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(trimmed) && target === 'commonmark') {
      issues.push({
        id: `callout-${lineNum}`,
        line: lineNum,
        severity: 'info',
        code: 'callout',
        title: ja ? 'GitHub コールアウト構文' : 'GitHub Callout block',
        detail: ja
          ? '標準 CommonMark では装飾枠にならず通常の引用文として表示されます。'
          : 'Renders as a standard blockquote outside GitHub/GFM.',
      });
    }

    // 3. Math blocks / inline math
    if ((/\$\$[\s\S]*\$\$/.test(raw) || /^\s*\$\$\s*$/.test(raw)) && target === 'commonmark') {
      issues.push({
        id: `math-${lineNum}`,
        line: lineNum,
        severity: 'info',
        code: 'math',
        title: ja ? 'KaTeX / LaTeX 数式' : 'KaTeX / LaTeX math',
        detail: ja
          ? '標準 CommonMark では数式レンダリングされない場合があります。'
          : 'Math blocks are not part of core CommonMark.',
      });
    }

    // 4. Footnotes [^id]
    if (/\[\^[^\s\]]+\]/.test(raw) && target === 'commonmark') {
      issues.push({
        id: `fn-${lineNum}`,
        line: lineNum,
        severity: 'info',
        code: 'footnote',
        title: ja ? '脚注 [^...]' : 'Footnote [^...]',
        detail: ja
          ? '標準 CommonMark（GFM 非対応環境）では脚注リンクになりません。'
          : 'Footnotes require GFM or extension support.',
      });
    }

    // 5. Task list - [ ] / - [x]
    if (/^[-*+]\s+\[[ xX]\]\s+/.test(trimmed) && target === 'commonmark') {
      issues.push({
        id: `task-${lineNum}`,
        line: lineNum,
        severity: 'info',
        code: 'task-list',
        title: ja ? 'タスクリスト [ ] / [x]' : 'Task list checkbox',
        detail: ja
          ? '標準 CommonMark ではチェックボックスにならず文字のまま表示されます。'
          : 'Task checkboxes require GFM.',
      });
    }

    // 6. Single line break warning when previewSingleLineBreak is enabled and target is github/commonmark
    if (
      previewSingleLineBreak &&
      target !== 'onigiri' &&
      i + 1 < lines.length
    ) {
      const nextRaw = lines[i + 1];
      const nextTrimmed = nextRaw.trim();
      const isPlainParagraphLine =
        trimmed.length > 0 &&
        nextTrimmed.length > 0 &&
        !/^(#{1,6}\s|>|[-*+]\s|\d+\.\s|\|)/.test(trimmed) &&
        !/^(#{1,6}\s|>|[-*+]\s|\d+\.\s|\||```|~~~|---+$|\*\*\*+$)/.test(nextTrimmed) &&
        !raw.endsWith('  ') &&
        !raw.endsWith('\\');

      if (isPlainParagraphLine) {
        issues.push({
          id: `br-${lineNum}`,
          line: lineNum,
          severity: 'warning',
          code: 'single-line-break',
          title: ja ? '単一改行（行末スペース2つ無し）' : 'Single line break without trailing spaces',
          detail: ja
            ? '本アプリのプレビューでは改行されますが、GitHub や標準 Markdown では次の行と 1 行に繋がって表示されます。'
            : 'Renders as a line break here, but merges into one line on GitHub/CommonMark unless ending with two spaces.',
        });
      }
    }
  }

  return issues;
}

/**
 * Adds two trailing spaces to plain single-line-break paragraph lines so
 * GitHub and CommonMark render them with `<br>` matching single-line-break preview.
 */
export function convertSingleBreaksForStandardMarkdown(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  let inFence = false;
  let fenceChar = '';

  const out = lines.map((raw, i) => {
    const trimmed = raw.trim();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inFence = false;
      }
      return raw;
    }
    if (inFence || i + 1 >= lines.length) return raw;

    const nextTrimmed = lines[i + 1].trim();
    const isPlainParagraphLine =
      trimmed.length > 0 &&
      nextTrimmed.length > 0 &&
      !/^(#{1,6}\s|>|[-*+]\s|\d+\.\s|\|)/.test(trimmed) &&
      !/^(#{1,6}\s|>|[-*+]\s|\d+\.\s|\||```|~~~|---+$|\*\*\*+$)/.test(nextTrimmed) &&
      !raw.endsWith('  ') &&
      !raw.endsWith('\\');

    return isPlainParagraphLine ? `${raw}  ` : raw;
  });

  return out.join('\n');
}
