import type {
  Locale,
  NovelCharacter,
  NovelConvertTarget,
  NovelPlotCard,
  NovelProjectData,
  NovelRelationship,
  NovelTypesetOptions,
} from '../types';
import { readWorkspaceFileIfExists, writeWorkspaceFile } from './platform';

export const NOVEL_PROJECT_FILENAME = '.onigiri-novel.json';
const LOCAL_STORAGE_NOVEL_KEY_PREFIX = 'onigiri-novel-project:';

export const DEFAULT_NOVEL_TYPESET_OPTIONS: NovelTypesetOptions = {
  indentParagraphs: true,
  keepDialogueUnindented: true,
  normalizeEllipsisAndDash: true,
  spaceAfterExclamationQuestion: true,
  stripPeriodBeforeCloseQuote: true,
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const KANJI_CHAR_RE = /[一-龠々〆ヵヶ㐂-䶵]/;
const DIALOGUE_OPENERS = '「『（【〈《〔“"';
const NO_INDENT_LINE_RE =
  /^(?:#{1,6}\s|>|\s*[-*+]\s|\s*\d+\.\s|\||!\[|<|---|===|\*\*\*|~~~|```|［＃)/;

/**
 * Splits a single line by inline code spans (`...`) and Markdown links/images `[...](...)`
 * so ruby/bouten preprocessing never mutates code spans or URLs.
 */
function transformOutsideInlineProtected(
  line: string,
  isMarkdownTableLine: boolean,
  transformChunk: (chunk: string, isTableLine: boolean) => string
): string {
  // Match inline code `` `...` ``, HTML `<ruby>...</ruby>`, or Markdown links `![...](...)` / `[...](...)`
  const protectedRe = /(`+[^`\n]*?`+|<ruby\b[^>]*>[\s\S]*?<\/ruby>|!?\[[^\]\n]*\]\([^)\n]*\))/gi;
  let result = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = protectedRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      result += transformChunk(line.slice(lastIndex, match.index), isMarkdownTableLine);
    }
    result += match[0];
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < line.length) {
    result += transformChunk(line.slice(lastIndex), isMarkdownTableLine);
  }
  return result;
}

function renderRubyReplacement(
  base: string,
  rt: string,
  pipe: string,
  mode: 'editable' | 'static'
): string {
  const safeBase = escapeHtml(base);
  const safeRt = escapeHtml(rt);
  if (mode === 'editable') {
    const safePipe = escapeHtml(pipe);
    return `<span data-type="ruby-inline" data-base="${safeBase}" data-rt="${safeRt}" data-pipe="${safePipe}">${safeBase}</span>`;
  }
  return `<ruby>${safeBase}<rp>（</rp><rt>${safeRt}</rt><rp>）</rp></ruby>`;
}

function renderBoutenReplacement(text: string, mode: 'editable' | 'static'): string {
  const safeText = escapeHtml(text);
  if (mode === 'editable') {
    return `<span data-type="bouten-inline" data-text="${safeText}" class="mf-bouten">${safeText}</span>`;
  }
  return `<em class="mf-bouten" data-bouten="true">${safeText}</em>`;
}

function transformNovelChunkToHtml(
  chunk: string,
  isTableLine: boolean,
  mode: 'editable' | 'static'
): string {
  // Use private-use-area placeholders so earlier replacements are never re-parsed by later regexes
  const tokens: string[] = [];
  const stash = (html: string): string => {
    const idx = tokens.length;
    tokens.push(html);
    return `\uE000NOVEL${idx}\uE001`;
  };

  let out = chunk;

  // 1. Aozora Bunko bouten: 強調［＃「強調」に傍点］
  out = out.replace(/([^\s［］\n]+?)［＃「\1」に傍点］/g, (_m, target: string) =>
    stash(renderBoutenReplacement(target, mode))
  );

  // 2. Kakuyomu / standard novel bouten: 《《強調》》
  out = out.replace(/《《([^《》\n]+?)》》/g, (_m, target: string) =>
    stash(renderBoutenReplacement(target, mode))
  );

  // 3. Explicit pipe ruby with double angle brackets: |漢字《かんじ》 or ｜漢字《かんじ》
  out = out.replace(/([|｜])([^|｜《》\n\uE000\uE001]{1,40}?)《([^《》\n]{1,40}?)》/g, (_m, pipe: string, base: string, rt: string) => {
    if (pipe === '|' && isTableLine) return _m;
    return stash(renderRubyReplacement(base, rt, pipe, mode));
  });

  // 4. Fullwidth pipe ruby with parentheses: ｜漢字（かんじ） or ｜漢字(かんじ)
  out = out.replace(/｜([^｜（）()\n\uE000\uE001]{1,40}?)[(（]([^（）()\n]{1,40}?)[)）]/g, (_m, base: string, rt: string) =>
    stash(renderRubyReplacement(base, rt, '｜p', mode))
  );

  // 5. Halfwidth pipe ruby with parentheses (Narou shorthand): |漢字(かんじ)
  if (!isTableLine) {
    out = out.replace(
      /\|([^\s|｜()（）\n\uE000\uE001]{1,25}?)\(([ぁ-んァ-ヶー・ゝゞヽヾa-zA-Z0-9]{1,30}?)\)/g,
      (_m, base: string, rt: string) => stash(renderRubyReplacement(base, rt, '|p', mode))
    );
  }

  // 6. Automatic Kanji-run ruby (Aozora / Narou / Kakuyomu): 漢字《かんじ》
  out = out.replace(/([一-龠々〆ヵヶ㐂-䶵]{1,30}?)《([^《》\n]{1,40}?)》/g, (_m, base: string, rt: string) =>
    stash(renderRubyReplacement(base, rt, '', mode))
  );

  // Restore stashed HTML fragments
  out = out.replace(/\uE000NOVEL(\d+)\uE001/g, (_m, idxStr: string) => tokens[Number(idxStr)] ?? '');
  return out;
}

/**
 * Preprocesses Japanese novel syntaxes (ruby & bouten) into HTML before remark/rehype parsing,
 * skipping YAML frontmatter, fenced code blocks, inline code, and Markdown links.
 */
export function preprocessNovelSyntaxForHtml(
  markdown: string,
  mode: 'editable' | 'static'
): string {
  if (!markdown) return markdown;
  // Fast exit if none of the trigger characters appear
  if (
    !markdown.includes('《') &&
    !markdown.includes('｜') &&
    !markdown.includes('|') &&
    !markdown.includes('傍点］')
  ) {
    return markdown;
  }

  const lines = markdown.split('\n');
  const outLines: string[] = [];
  let inFrontmatter = false;
  let inFence = false;
  let fenceMarker = '';

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (i === 0 && trimmed === '---') {
      inFrontmatter = true;
      outLines.push(line);
      continue;
    }
    if (inFrontmatter) {
      outLines.push(line);
      if (trimmed === '---' || trimmed === '...') {
        inFrontmatter = false;
      }
      continue;
    }

    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const markerChar = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceMarker = markerChar;
      } else if (markerChar === fenceMarker) {
        inFence = false;
        fenceMarker = '';
      }
      outLines.push(line);
      continue;
    }

    if (inFence) {
      outLines.push(line);
      continue;
    }

    const isTableLine = /^\s*\|.*\|\s*$/.test(line);
    outLines.push(
      transformOutsideInlineProtected(line, isTableLine, (chunk, tbl) =>
        transformNovelChunkToHtml(chunk, tbl, mode)
      )
    );
  }

  return outLines.join('\n');
}

/**
 * Reconstructs original Markdown syntax from ruby attributes for TipTap -> Markdown serialization.
 */
export function serializeRubyToMarkdown(base: string, rt: string, pipe: string): string {
  if (!base) return '';
  if (!rt) return base;
  if (pipe === 'html') {
    return `<ruby>${base}<rt>${rt}</rt></ruby>`;
  }
  if (pipe === '｜p') {
    return `｜${base}（${rt}）`;
  }
  if (pipe === '|p') {
    return `|${base}(${rt})`;
  }
  if (pipe === '｜' || pipe === '|') {
    return `${pipe}${base}《${rt}》`;
  }
  // Automatic Kanji-only run without pipe if all characters are Kanji; otherwise add ｜
  const allKanji = Array.from(base).every((ch) => KANJI_CHAR_RE.test(ch));
  return allKanji ? `${base}《${rt}》` : `｜${base}《${rt}》`;
}

/**
 * Strips ruby readings, bouten markers, YAML frontmatter, code blocks, and Markdown formatting
 * to produce the pure novel body lines as printed on a 400-character manuscript sheet (20x20).
 */
export function extractNovelPlainLines(markdown: string): string[] {
  if (!markdown) return [];
  const withoutFm = markdown.replace(/^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/, '');
  const lines = withoutFm.replace(/\r\n/g, '\n').split('\n');
  const plainLines: string[] = [];
  let inFence = false;
  let fenceMarker = '';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const markerChar = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceMarker = markerChar;
      } else if (markerChar === fenceMarker) {
        inFence = false;
        fenceMarker = '';
      }
      continue;
    }
    if (inFence) continue;
    // Skip horizontal rules and Markdown table separator lines
    if (/^(?:---+|===+|\*\*\*+)$/.test(trimmed)) continue;
    if (/^\s*\|[\s:-]+\|\s*$/.test(rawLine)) continue;

    let line = rawLine;
    // Strip Markdown heading markers, blockquote markers, list markers
    line = line.replace(/^\s*#{1,6}\s+/, '');
    line = line.replace(/^\s*>\s?/, '');
    line = line.replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s+)?/, '');

    // Strip HTML ruby tags to base text: <ruby>漢字<rp>(</rp><rt>かんじ</rt><rp>)</rp></ruby> -> 漢字
    line = line.replace(
      /<ruby\b[^>]*>([\s\S]*?)<\/ruby>/gi,
      (_m, inner: string) =>
        inner
          .replace(/<rt\b[^>]*>[\s\S]*?<\/rt>/gi, '')
          .replace(/<rp\b[^>]*>[\s\S]*?<\/rp>/gi, '')
          .replace(/<[^>]+>/g, '')
    );

    // Strip Aozora bouten notes: 強調［＃「強調」に傍点］ -> 強調
    line = line.replace(/［＃[^］]*?］/g, '');
    // Strip Kakuyomu bouten: 《《強調》》 -> 強調
    line = line.replace(/《《([^《》\n]+?)》》/g, '$1');
    // Strip explicit pipe ruby: |漢字《かんじ》 / ｜漢字《かんじ》 -> 漢字
    line = line.replace(/[|｜]([^|｜《》\n]{1,40}?)《[^《》\n]{1,40}?》/g, '$1');
    // Strip pipe paren ruby: ｜漢字（かんじ） / |漢字(かんじ) -> 漢字
    line = line.replace(/｜([^｜（）()\n]{1,40}?)[(（][^（）()\n]{1,40}?[)）]/g, '$1');
    line = line.replace(
      /\|([^\s|｜()（）\n]{1,25}?)\([ぁ-んァ-ヶー・ゝゞヽヾa-zA-Z0-9]{1,30}?\)/g,
      '$1'
    );
    // Strip auto Kanji ruby: 漢字《かんじ》 -> 漢字
    line = line.replace(/([一-龠々〆ヵヶ㐂-䶵]{1,30}?)《[^《》\n]{1,40}?》/g, '$1');

    // Strip Markdown links/images & emphasis
    line = line.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
    line = line.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    line = line.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, alias?: string) => alias || target);
    line = line.replace(/\*\*([^*]+)\*\*/g, '$1');
    line = line.replace(/~~([^~]+)~~/g, '$1');
    line = line.replace(/`([^`]+)`/g, '$1');
    line = line.replace(/<[^>]+>/g, '');

    plainLines.push(line);
  }

  // Trim trailing empty lines so trailing newlines don't inflate manuscript sheet count
  while (plainLines.length > 0 && plainLines[plainLines.length - 1].trim() === '') {
    plainLines.pop();
  }
  while (plainLines.length > 0 && plainLines[0].trim() === '') {
    plainLines.shift();
  }

  return plainLines;
}

export interface ManuscriptMetrics {
  manuscriptPages400: number;
  manuscriptLines20: number;
  novelBodyChars: number;
  dialogueRatioPercent: number;
}

/**
 * Computes 400-character manuscript sheet metrics (20 chars x 20 lines grid, honoring line breaks),
 * pure novel character count (excluding ruby readings & Markdown markers), and dialogue ratio %.
 */
export function computeManuscriptMetrics(markdown: string): ManuscriptMetrics {
  const plainLines = extractNovelPlainLines(markdown);
  if (plainLines.length === 0) {
    return {
      manuscriptPages400: 0,
      manuscriptLines20: 0,
      novelBodyChars: 0,
      dialogueRatioPercent: 0,
    };
  }

  let manuscriptLines20 = 0;
  let novelBodyChars = 0;
  let dialogueChars = 0;

  for (const line of plainLines) {
    const codePoints = Array.from(line);
    const nonSpaceCount = codePoints.filter((ch) => ch !== ' ' && ch !== '　' && ch !== '\t').length;
    novelBodyChars += nonSpaceCount;

    // On a 20x20 Genkou-youshi grid, an empty blank line occupies 1 grid column (line),
    // and a paragraph of N characters occupies ceil(N / 20) grid lines.
    if (codePoints.length === 0) {
      manuscriptLines20 += 1;
    } else {
      manuscriptLines20 += Math.ceil(codePoints.length / 20);
    }

    // Count characters inside 「…」 and 『…』
    const quoteRe = /「([^」]*)」|『([^』]*)』/g;
    let qMatch: RegExpExecArray | null;
    while ((qMatch = quoteRe.exec(line)) !== null) {
      const inner = qMatch[1] ?? qMatch[2] ?? '';
      const innerCount = Array.from(inner).filter((ch) => ch !== ' ' && ch !== '　' && ch !== '\t').length;
      // Include the brackets themselves (+2) if non-empty
      if (innerCount > 0) {
        dialogueChars += innerCount + 2;
      }
    }
  }

  const manuscriptPages400 = manuscriptLines20 === 0 ? 0 : Math.ceil(manuscriptLines20 / 20);
  const dialogueRatioPercent =
    novelBodyChars > 0 ? Math.min(100, Math.round((dialogueChars / novelBodyChars) * 100)) : 0;

  return {
    manuscriptPages400,
    manuscriptLines20,
    novelBodyChars,
    dialogueRatioPercent,
  };
}

/**
 * Formats a Japanese novel manuscript according to standard commercial publishing & literary prize rules
 * (行頭一字下げ、会話文の行頭空白除去、三点リーダー・ダッシュの偶数化、感嘆符・疑問符後の全角空白挿入、閉じ括弧前の句点除去).
 */
export function formatNovelTypesetting(
  markdown: string,
  options: NovelTypesetOptions = DEFAULT_NOVEL_TYPESET_OPTIONS
): { content: string; changedLines: number } {
  if (!markdown) return { content: markdown, changedLines: 0 };

  const hasCrLf = markdown.includes('\r\n');
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const outLines: string[] = [];
  let changedLines = 0;
  let inFrontmatter = false;
  let inFence = false;
  let fenceMarker = '';

  for (let i = 0; i < lines.length; i += 1) {
    const orig = lines[i];
    const trimmed = orig.trim();

    if (i === 0 && trimmed === '---') {
      inFrontmatter = true;
      outLines.push(orig);
      continue;
    }
    if (inFrontmatter) {
      outLines.push(orig);
      if (trimmed === '---' || trimmed === '...') {
        inFrontmatter = false;
      }
      continue;
    }

    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const markerChar = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceMarker = markerChar;
      } else if (markerChar === fenceMarker) {
        inFence = false;
        fenceMarker = '';
      }
      outLines.push(orig);
      continue;
    }
    if (inFence || trimmed === '') {
      outLines.push(orig);
      continue;
    }

    // Skip Markdown structural lines (headings, lists, blockquotes, tables, hrs, HTML, Aozora commands)
    if (NO_INDENT_LINE_RE.test(orig)) {
      outLines.push(orig);
      continue;
    }

    let next = orig;

    if (options.normalizeEllipsisAndDash) {
      // Convert ASCII 3+ dots or middle-dot triplets into ……
      next = next.replace(/\.{3,}/g, '……');
      next = next.replace(/・{3,}/g, '……');
      // Ensure `…` runs have even length (1 -> 2, 3 -> 4, etc.)
      next = next.replace(/…+/g, (run) => (run.length % 2 === 1 ? `${run}…` : run));
      // Normalize inline horizontal bar/em-dash runs (`―` or `—`) to even `――`
      next = next.replace(/[―—]+/g, (run) => {
        const normalized = '―'.repeat(run.length);
        return normalized.length % 2 === 1 ? `${normalized}―` : normalized;
      });
    }

    if (options.stripPeriodBeforeCloseQuote) {
      next = next.replace(/。([」』）】])/g, '$1');
    }

    if (options.spaceAfterExclamationQuestion) {
      // Normalize ASCII ! / ? following Japanese text if desired, then ensure fullwidth space after ！ / ？
      // when not followed by closing brackets, another ！/？, space, or end of line.
      next = next.replace(/([！？]+)(?![！？」』）】〉》〕”"\s　]|$)/g, '$1　');
      // Collapse halfwidth space right after ！ / ？ into fullwidth space
      next = next.replace(/([！？]+) +/g, '$1　');
    }

    const strippedLeading = next.replace(/^[ 　\t]+/, '');
    const startsWithDialogue =
      strippedLeading.length > 0 && DIALOGUE_OPENERS.includes(strippedLeading[0]);

    if (startsWithDialogue && options.keepDialogueUnindented) {
      next = strippedLeading;
    } else if (!startsWithDialogue && options.indentParagraphs) {
      next = `　${strippedLeading}`;
    }

    if (next !== orig) {
      changedLines += 1;
    }
    outLines.push(next);
  }

  return {
    content: outLines.join(hasCrLf ? '\r\n' : '\n'),
    changedLines,
  };
}

/**
 * Converts Markdown novel manuscript into a specific submission site format:
 * - 'narou' (小説家になろう): |漢字《かんじ》, bouten 《《強調》》 -> ｜強調《・・》, strips Markdown headings/bold
 * - 'kakuyomu' (カクヨム): |漢字《かんじ》, preserves 《《強調》》, converts headings to chapter lines
 * - 'aozora' (青空文庫): ｜漢字《かんじ》, ［＃「強調」に傍点］, ［＃中見出し］
 * - 'plain' (プレーン原稿): strips ruby readings & bouten markers into clean plain text
 */
export function convertNovelForPlatform(
  markdown: string,
  target: NovelConvertTarget
): string {
  if (!markdown) return '';
  const hasCrLf = markdown.includes('\r\n');
  const withoutFm = markdown.replace(/^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/, '');
  const lines = withoutFm.replace(/\r\n/g, '\n').split('\n');
  const outLines: string[] = [];

  for (const rawLine of lines) {
    let line = rawLine;
    const trimmed = line.trim();

    // Scene break `---` or `***`
    if (/^(?:---+|===+|\*\*\*+)$/.test(trimmed)) {
      if (target === 'aozora') {
        outLines.push('［＃改ページ］');
      } else {
        outLines.push('');
        outLines.push('　　　＊　　　＊　　　＊');
        outLines.push('');
      }
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const title = headingMatch[2].trim();
      if (target === 'aozora') {
        if (level === 1) {
          outLines.push(`［＃大見出し］${title}［＃大見出し終わり］`);
        } else if (level === 2) {
          outLines.push(`［＃中見出し］${title}［＃中見出し終わり］`);
        } else {
          outLines.push(`［＃小見出し］${title}［＃小見出し終わり］`);
        }
      } else {
        outLines.push(`【${title}】`);
      }
      continue;
    }

    // Normalize HTML <ruby> first
    line = line.replace(
      /<ruby\b[^>]*>([\s\S]*?)<rt\b[^>]*>([\s\S]*?)<\/rt>(?:<rp\b[^>]*>[\s\S]*?<\/rp>)*<\/ruby>/gi,
      (_m, baseHtml: string, rtHtml: string) => {
        const cleanBase = baseHtml.replace(/<rp\b[^>]*>[\s\S]*?<\/rp>/gi, '').replace(/<[^>]+>/g, '');
        const cleanRt = rtHtml.replace(/<[^>]+>/g, '');
        return `｜${cleanBase}《${cleanRt}》`;
      }
    );

    // Normalize paren-style ruby `｜漢字（かんじ）` / `|漢字(かんじ)` -> `｜漢字《かんじ》`
    line = line.replace(/｜([^｜（）()\n]{1,40}?)[(（]([^（）()\n]{1,40}?)[)）]/g, '｜$1《$2》');
    line = line.replace(
      /\|([^\s|｜()（）\n]{1,25}?)\(([ぁ-んァ-ヶー・ゝゞヽヾa-zA-Z0-9]{1,30}?)\)/g,
      '｜$1《$2》'
    );

    if (target === 'narou') {
      // Narou does not support Kakuyomu's 《《傍点》》 natively -> convert each character to ・ ruby!
      line = line.replace(/([^\s［］\n]+?)［＃「\1」に傍点］/g, (_m, text: string) => {
        const dots = '・'.repeat(Array.from(text).length);
        return `｜${text}《${dots}》`;
      });
      line = line.replace(/《《([^《》\n]+?)》》/g, (_m, text: string) => {
        const dots = '・'.repeat(Array.from(text).length);
        return `｜${text}《${dots}》`;
      });
      // Normalize halfwidth pipe ruby to fullwidth pipe for clarity
      line = line.replace(/\|([^|｜《》\n]{1,40}?)《([^《》\n]{1,40}?)》/g, '｜$1《$2》');
    } else if (target === 'kakuyomu') {
      // Kakuyomu natively supports 《《傍点》》 and ｜漢字《かんじ》
      line = line.replace(/([^\s［］\n]+?)［＃「\1」に傍点］/g, '《《$1》》');
      line = line.replace(/\|([^|｜《》\n]{1,40}?)《([^《》\n]{1,40}?)》/g, '｜$1《$2》');
    } else if (target === 'aozora') {
      // Aozora uses fullwidth ｜漢字《かんじ》 and 強調［＃「強調」に傍点］
      line = line.replace(/《《([^《》\n]+?)》》/g, '$1［＃「$1」に傍点］');
      line = line.replace(/\|([^|｜《》\n]{1,40}?)《([^《》\n]{1,40}?)》/g, '｜$1《$2》');
    } else {
      // 'plain'
      line = line.replace(/［＃[^］]*?］/g, '');
      line = line.replace(/《《([^《》\n]+?)》》/g, '$1');
      line = line.replace(/[|｜]([^|｜《》\n]{1,40}?)《[^《》\n]{1,40}?》/g, '$1');
      line = line.replace(/([一-龠々〆ヵヶ㐂-䶵]{1,30}?)《[^《》\n]{1,40}?》/g, '$1');
    }

    // Strip Markdown inline emphasis/links that web novel sites render literally
    line = line.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
    line = line.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    line = line.replace(/\*\*([^*]+)\*\*/g, '$1');
    line = line.replace(/~~([^~]+)~~/g, '$1');
    line = line.replace(/`([^`]+)`/g, '$1');

    outLines.push(line);
  }

  return outLines.join(hasCrLf ? '\r\n' : '\n');
}

function sanitizeMermaidLabel(value: string): string {
  return value
    .replace(/"/g, "'")
    .replace(/\r?\n/g, ' ')
    .replace(/[<>]/g, '')
    .trim();
}

/**
 * Generates a Mermaid flowchart representing the novel's character relationship diagram.
 */
export function generateCharacterMermaidDiagram(
  characters: NovelCharacter[],
  relationships: NovelRelationship[],
  direction: 'LR' | 'TD' = 'LR'
): string {
  if (characters.length === 0) {
    return `flowchart ${direction}\n  C1["主人公"] -->|相棒| C2["ヒロイン / 相棒"]`;
  }

  const idMap = new Map<string, string>();
  const lines: string[] = [`flowchart ${direction}`];

  characters.forEach((ch, idx) => {
    const safeId = `C${idx + 1}`;
    idMap.set(ch.id, safeId);
    const namePart = sanitizeMermaidLabel(ch.name || `人物${idx + 1}`);
    const rolePart = sanitizeMermaidLabel(ch.role);
    const label = rolePart ? `${namePart}（${rolePart}）` : namePart;
    lines.push(`  ${safeId}["${label}"]`);
  });

  for (const rel of relationships) {
    const fromNode = idMap.get(rel.fromId);
    const toNode = idMap.get(rel.toId);
    if (!fromNode || !toNode) continue;
    const relLabel = sanitizeMermaidLabel(rel.label);
    let arrow = '-->';
    if (rel.bidirectional) {
      arrow = rel.style === 'dashed' ? '<-.->' : rel.style === 'thick' ? '<==>' : '<-->';
    } else if (rel.style === 'dashed') {
      arrow = '-.->';
    } else if (rel.style === 'thick') {
      arrow = '==>';
    }
    if (relLabel) {
      lines.push(`  ${fromNode} ${arrow}|"${relLabel}"| ${toNode}`);
    } else {
      lines.push(`  ${fromNode} ${arrow} ${toNode}`);
    }
  }

  return lines.join('\n');
}

/**
 * Formats plot cards into structured Markdown sections for inserting into an outline or manuscript.
 */
export function formatPlotCardsToMarkdown(cards: NovelPlotCard[], locale: Locale = 'ja'): string {
  const isJa = locale === 'ja';
  const actLabels: Record<NovelPlotCard['act'], string> = isJa
    ? { ki: '起', sho: '承', ten: '転', ketsu: '結', scene: '章・シーン' }
    : { ki: 'Act I (Setup)', sho: 'Act II (Development)', ten: 'Act III (Twist)', ketsu: 'Act IV (Resolution)', scene: 'Scene' };

  if (cards.length === 0) return '';

  const lines: string[] = [isJa ? '## プロット構成' : '## Plot Outline', ''];
  for (const card of cards) {
    const badge = actLabels[card.act] ?? card.act;
    const metaParts: string[] = [];
    if (card.pov.trim()) metaParts.push(`${isJa ? '視点' : 'POV'}: ${card.pov.trim()}`);
    if (card.setting.trim()) metaParts.push(`${isJa ? '舞台' : 'Setting'}: ${card.setting.trim()}`);
    if (card.targetChars > 0) {
      metaParts.push(
        isJa
          ? `目標: ${card.targetChars.toLocaleString()}字（約${Math.ceil(card.targetChars / 400)}枚）`
          : `Target: ${card.targetChars.toLocaleString()} chars`
      );
    }
    lines.push(`### [${badge}] ${card.title || (isJa ? '無題のシーン' : 'Untitled Scene')}`);
    if (metaParts.length > 0) {
      lines.push(`- ${metaParts.join(' / ')}`);
    }
    if (card.summary.trim()) {
      lines.push('');
      lines.push(card.summary.trim());
    }
    if (card.notes.trim()) {
      lines.push('');
      lines.push(`> ${card.notes.trim().replace(/\r?\n/g, '\n> ')}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * Formats character profiles + Mermaid relationship chart into Markdown.
 */
export function formatCharactersToMarkdown(
  characters: NovelCharacter[],
  relationships: NovelRelationship[],
  locale: Locale = 'ja'
): string {
  const isJa = locale === 'ja';
  const lines: string[] = [isJa ? '## 登場人物・相関図' : '## Characters & Relationships', ''];
  lines.push('```mermaid');
  lines.push(generateCharacterMermaidDiagram(characters, relationships, 'LR'));
  lines.push('```');
  lines.push('');

  for (const ch of characters) {
    const heading = ch.reading.trim()
      ? `### ｜${ch.name || (isJa ? '名称未設定' : 'Unnamed')}《${ch.reading.trim()}》`
      : `### ${ch.name || (isJa ? '名称未設定' : 'Unnamed')}`;
    lines.push(heading);
    if (ch.role.trim()) lines.push(`- **${isJa ? '役割' : 'Role'}**: ${ch.role.trim()}`);
    if (ch.ageOrAffiliation.trim()) {
      lines.push(`- **${isJa ? '年齢・所属' : 'Age / Affiliation'}**: ${ch.ageOrAffiliation.trim()}`);
    }
    if (ch.firstPerson.trim() || ch.secondPerson.trim()) {
      lines.push(
        `- **${isJa ? '人称' : 'Pronouns'}**: ${isJa ? '一人称' : '1st'}「${ch.firstPerson.trim() || '―'}」 / ${isJa ? '二人称' : '2nd'}「${ch.secondPerson.trim() || '―'}」`
      );
    }
    if (ch.speechStyle.trim()) {
      lines.push(`- **${isJa ? '口調・セリフ特徴' : 'Speech Style'}**: ${ch.speechStyle.trim()}`);
    }
    if (ch.personality.trim()) {
      lines.push(`- **${isJa ? '性格・特徴' : 'Personality'}**: ${ch.personality.trim()}`);
    }
    if (ch.goalOrSecret.trim()) {
      lines.push(`- **${isJa ? '目的・秘密' : 'Motivation / Secret'}**: ${ch.goalOrSecret.trim()}`);
    }
    if (ch.notes.trim()) {
      lines.push('');
      lines.push(ch.notes.trim());
    }
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * Generates an AI system/context prompt enforcing character speech style, pronouns, and relationships.
 */
export function buildCharacterSpeechPrompt(
  characters: NovelCharacter[],
  relationships: NovelRelationship[],
  locale: Locale = 'ja'
): string {
  const isJa = locale === 'ja';
  if (characters.length === 0) return '';

  const nameById = new Map(characters.map((c) => [c.id, c.name || '人物']));
  const lines: string[] = [
    isJa
      ? '以下の登場人物設定（特に一人称・二人称・口調・関係性）を厳密に守って執筆・推敲してください：'
      : 'Strictly maintain the following character voices, pronouns, and relationships when writing or editing:',
    '',
  ];

  for (const ch of characters) {
    const parts: string[] = [];
    if (ch.role.trim()) parts.push(`役割: ${ch.role.trim()}`);
    if (ch.firstPerson.trim()) parts.push(`一人称:「${ch.firstPerson.trim()}」`);
    if (ch.secondPerson.trim()) parts.push(`二人称:「${ch.secondPerson.trim()}」`);
    if (ch.speechStyle.trim()) parts.push(`口調: ${ch.speechStyle.trim()}`);
    if (ch.personality.trim()) parts.push(`性格: ${ch.personality.trim()}`);
    lines.push(`- **${ch.name || '名称未設定'}**${ch.reading ? `（${ch.reading}）` : ''}: ${parts.join(' / ')}`);
  }

  if (relationships.length > 0) {
    lines.push('');
    lines.push(isJa ? '【人物間の関係性】' : '[Relationships]');
    for (const rel of relationships) {
      const fromName = nameById.get(rel.fromId);
      const toName = nameById.get(rel.toId);
      if (!fromName || !toName) continue;
      const arrow = rel.bidirectional ? '↔' : '→';
      lines.push(`- ${fromName} ${arrow} ${toName}: ${rel.label || '関係あり'}`);
    }
  }

  return lines.join('\n');
}

export function createDefaultNovelProjectData(locale: Locale = 'ja'): NovelProjectData {
  const isJa = locale === 'ja';
  const c1Id = 'char-1';
  const c2Id = 'char-2';
  return {
    version: 1,
    title: '',
    logline: '',
    plotCards: [
      {
        id: 'plot-1',
        title: isJa ? '日常と発端' : 'Inciting Incident',
        act: 'ki',
        status: 'drafting',
        pov: isJa ? '主人公' : 'Protagonist',
        setting: '',
        targetChars: 4000,
        summary: '',
        notes: '',
      },
      {
        id: 'plot-2',
        title: isJa ? '試練と展開' : 'Rising Action',
        act: 'sho',
        status: 'idea',
        pov: '',
        setting: '',
        targetChars: 8000,
        summary: '',
        notes: '',
      },
      {
        id: 'plot-3',
        title: isJa ? '転換点・クライマックス' : 'Turning Point & Climax',
        act: 'ten',
        status: 'idea',
        pov: '',
        setting: '',
        targetChars: 6000,
        summary: '',
        notes: '',
      },
      {
        id: 'plot-4',
        title: isJa ? '結末と余韻' : 'Resolution',
        act: 'ketsu',
        status: 'idea',
        pov: '',
        setting: '',
        targetChars: 4000,
        summary: '',
        notes: '',
      },
    ],
    characters: [
      {
        id: c1Id,
        name: isJa ? '主人公' : 'Protagonist',
        reading: '',
        role: isJa ? '主人公' : 'Lead',
        ageOrAffiliation: '',
        firstPerson: isJa ? '私' : 'I',
        secondPerson: isJa ? '君' : 'you',
        speechStyle: isJa ? '落ち着いた丁寧語' : 'Calm and observant',
        personality: '',
        goalOrSecret: '',
        notes: '',
      },
      {
        id: c2Id,
        name: isJa ? '相棒' : 'Partner',
        reading: '',
        role: isJa ? '相棒・対話相手' : 'Deuteragonist',
        ageOrAffiliation: '',
        firstPerson: isJa ? '僕' : 'I',
        secondPerson: isJa ? 'あんた' : 'you',
        speechStyle: isJa ? '砕けた口調、核心を突く' : 'Casual and sharp',
        personality: '',
        goalOrSecret: '',
        notes: '',
      },
    ],
    relationships: [
      {
        id: 'rel-1',
        fromId: c1Id,
        toId: c2Id,
        label: isJa ? '信頼・腐れ縁' : 'Trusted partners',
        bidirectional: true,
        style: 'solid',
      },
    ],
    updatedAt: Date.now(),
  };
}

export async function loadNovelProjectData(
  workspaceRoot: string | null | undefined,
  locale: Locale = 'ja'
): Promise<NovelProjectData> {
  const storageKey = `${LOCAL_STORAGE_NOVEL_KEY_PREFIX}${workspaceRoot || '__global__'}`;
  if (workspaceRoot) {
    try {
      const raw = await readWorkspaceFileIfExists(workspaceRoot, NOVEL_PROJECT_FILENAME);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<NovelProjectData>;
        if (parsed && Array.isArray(parsed.plotCards) && Array.isArray(parsed.characters)) {
          return {
            version: 1,
            title: parsed.title ?? '',
            logline: parsed.logline ?? '',
            plotCards: parsed.plotCards,
            characters: parsed.characters,
            relationships: Array.isArray(parsed.relationships) ? parsed.relationships : [],
            updatedAt: parsed.updatedAt ?? Date.now(),
          };
        }
      }
    } catch {
      // Fallback to localStorage
    }
  }

  try {
    const localRaw = localStorage.getItem(storageKey);
    if (localRaw) {
      const parsed = JSON.parse(localRaw) as Partial<NovelProjectData>;
      if (parsed && Array.isArray(parsed.plotCards) && Array.isArray(parsed.characters)) {
        return {
          version: 1,
          title: parsed.title ?? '',
          logline: parsed.logline ?? '',
          plotCards: parsed.plotCards,
          characters: parsed.characters,
          relationships: Array.isArray(parsed.relationships) ? parsed.relationships : [],
          updatedAt: parsed.updatedAt ?? Date.now(),
        };
      }
    }
  } catch {
    // Ignore parse error
  }

  return createDefaultNovelProjectData(locale);
}

export async function saveNovelProjectData(
  workspaceRoot: string | null | undefined,
  data: NovelProjectData
): Promise<void> {
  const payload: NovelProjectData = {
    ...data,
    version: 1,
    updatedAt: Date.now(),
  };
  const serialized = JSON.stringify(payload, null, 2);
  const storageKey = `${LOCAL_STORAGE_NOVEL_KEY_PREFIX}${workspaceRoot || '__global__'}`;
  try {
    localStorage.setItem(storageKey, serialized);
  } catch {
    // Ignore quota error
  }
  if (workspaceRoot) {
    try {
      await writeWorkspaceFile(workspaceRoot, NOVEL_PROJECT_FILENAME, serialized);
    } catch {
      // Ignore if web/read-only
    }
  }
}
