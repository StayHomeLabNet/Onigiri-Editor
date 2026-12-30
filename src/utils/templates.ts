import type { DocumentTemplate, Locale } from '../types';

export const CUSTOM_TEMPLATES_KEY = 'onigiri-markdown.custom-templates.v1';

export function formatLocalDateYmd(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatLocalTimeHm(date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${min}`;
}

export function expandTemplateVariables(
  templateContent: string,
  params?: { title?: string; date?: Date }
): string {
  const d = params?.date ?? new Date();
  const ymd = formatLocalDateYmd(d);
  const time = formatLocalTimeHm(d);
  const title = params?.title || ymd;
  return templateContent
    .replace(/\{\{\s*date\s*\}\}/gi, ymd)
    .replace(/\{\{\s*time\s*\}\}/gi, time)
    .replace(/\{\{\s*title\s*\}\}/gi, title);
}

export function generateDailyNoteContent(dateStr: string, locale: Locale): string {
  if (locale === 'ja') {
    return `---
title: Daily Note ${dateStr}
date: ${dateStr}
tags: [daily]
---

# ${dateStr}

## 今日の目標 / Focus

- [ ] 

## メモ・作業ログ

- 

## 振り返り

- 
`;
  }
  return `---
title: Daily Note ${dateStr}
date: ${dateStr}
tags: [daily]
---

# ${dateStr}

## Focus Today

- [ ] 

## Notes & Log

- 

## Reflection

- 
`;
}

export const BUILTIN_TEMPLATES: DocumentTemplate[] = [
  {
    id: 'meeting-notes',
    title: 'Meeting Notes',
    titleJa: '議事録',
    description: 'Agenda, attendees, discussion notes, and action items',
    descriptionJa: '参加者・議題・決定事項・ネクストアクションのテンプレート',
    fileNamePattern: '{{date}}-meeting.md',
    isBuiltin: true,
    content: `---
title: 議事録 - {{date}}
date: {{date}}
tags: [meeting]
---

# 議事録 ({{date}})

- **日時**: {{date}} {{time}}
- **参加者**: 
- **テーマ**: 

## アジェンダ

1. 
2. 

## 決定事項

- 

## アクションアイテム

- [ ] 担当者: タスク内容 (期限: )
`,
  },
  {
    id: 'tech-spec',
    title: 'Technical Design Doc',
    titleJa: '技術設計書',
    description: 'Background, goals, architecture, API & test plan',
    descriptionJa: '背景・目的・設計方針・テスト計画を含む設計ドキュメント',
    fileNamePattern: '{{date}}-design-doc.md',
    isBuiltin: true,
    content: `---
title: 設計書 - {{title}}
date: {{date}}
status: draft
tags: [design, spec]
---

# {{title}}

## 背景・課題

## ゴール / 非ゴール

- **Goal**: 
- **Non-Goal**: 

## アーキテクチャ・設計

\`\`\`mermaid
flowchart LR
  Client --> API --> Storage
\`\`\`

## 影響範囲・リスク

- 

## テスト・検証計画

- [ ] ユニットテスト
- [ ] 結合テスト
`,
  },
  {
    id: 'adr',
    title: 'ADR (Architecture Decision)',
    titleJa: 'ADR（設計意思決定記録）',
    description: 'Context, decision, and consequences',
    descriptionJa: 'コンテキスト・決定事項・トレードオフの記録',
    fileNamePattern: '{{date}}-adr.md',
    isBuiltin: true,
    content: `---
title: ADR - {{date}}
date: {{date}}
status: proposed
tags: [adr, architecture]
---

# ADR: タイトル

## ステータス

Proposed / Accepted

## コンテキスト（背景）

## 決定事項

## 結果・トレードオフ

- **メリット**: 
- **注意点 / コスト**: 
`,
  },
  {
    id: 'weekly-report',
    title: 'Weekly / Daily Report',
    titleJa: '週報・日報',
    description: 'Done, in progress, blockers, and next steps',
    descriptionJa: '完了したこと・進行中・課題・今後の予定',
    fileNamePattern: '{{date}}-report.md',
    isBuiltin: true,
    content: `---
title: 進捗報告 {{date}}
date: {{date}}
tags: [report]
---

# 進捗報告 ({{date}})

## 完了したこと

- 

## 進行中

- 

## 課題・相談事項

- 

## 次回の予定

- [ ] 
`,
  },
  {
    id: 'blog-article',
    title: 'Article / Blog Draft',
    titleJa: '記事・ブログ下書き',
    description: 'Hook, outline sections, summary, and references',
    descriptionJa: '導入・見出し構成・まとめ・参考リンク',
    fileNamePattern: '{{date}}-article.md',
    isBuiltin: true,
    content: `---
title: {{title}}
date: {{date}}
tags: [article]
---

# {{title}}

## はじめに

## 本題 1

## 本題 2

## まとめ

## 参考リンク

- 
`,
  },
  {
    id: 'novel-manuscript',
    title: 'Novel Manuscript (Vertical & Ruby)',
    titleJa: '小説原稿（縦書き・ルビ・傍点対応）',
    description: 'Japanese novel manuscript with furigana ruby, bouten, and 400-char sheet pacing',
    descriptionJa: '全角字下げ・ルビ｜漢字《かんじ》・《《傍点》》・400字詰め原稿用紙換算に対応した小説原稿',
    fileNamePattern: '{{date}}-novel.md',
    isBuiltin: true,
    content: `---
title: {{title}}
date: {{date}}
tags: [novel, draft]
---

# 第一章　｜暁《あかつき》の時計塔

　旧市街の北端にある時計塔は、三十年前の｜朔日《ついたち》から針を止めたままだと誰もが信じていた。
　けれどその夜、霧の向こうで確かに《《十三回目》》の鐘が鳴ったのだ。

「ねえ、今の音……聞こえた？」
「ああ。止まっているはずの時計が、僕たちを呼んでいる」

---

　石畳を踏みしめる足音だけが、静まり返った路地に響いていた。
`,
  },
  {
    id: 'novel-worldbuilding',
    title: 'Novel Plot & Character Sheet',
    titleJa: '小説プロット・登場人物相関図ノート',
    description: 'Four-act plot outline (Ki-Sho-Ten-Ketsu) and Mermaid character relationship diagram',
    descriptionJa: '起承転結プロット構成と登場人物の一人称・口調・Mermaid相関図テンプレート',
    fileNamePattern: '{{date}}-plot.md',
    isBuiltin: true,
    content: `---
title: {{title}} 設定・プロット
date: {{date}}
tags: [novel, plot, characters]
---

# {{title}} — プロット＆登場人物設定

## ログライン
> 

## 登場人物・相関図

\`\`\`mermaid
flowchart LR
  C1["主人公（探偵）"] <-->|"信頼・相棒"| C2["助手（記録係）"]
  C1 -->|"追跡"| C3["謎の依頼人"]
\`\`\`

### ｜主人公《しゅじんこう》
- **役割**: 主人公
- **人称**: 一人称「私」 / 二人称「君」
- **口調・セリフ特徴**: 落ち着いた丁寧語、核心を突くときは短文になる
- **目的・秘密**: 

## プロット構成（起承転結）

### [起] 日常と発端（目標: 4,000字 / 約10枚）

### [承] 調査と試練（目標: 8,000字 / 約20枚）

### [転] 真相と転換点（目標: 6,000字 / 約15枚）

### [結] 結末と余韻（目標: 4,000字 / 約10枚）
`,
  },
];

export function loadCustomTemplates(): DocumentTemplate[] {
  try {
    const raw = localStorage.getItem(CUSTOM_TEMPLATES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item) =>
          item &&
          typeof item.id === 'string' &&
          typeof item.title === 'string' &&
          typeof item.content === 'string'
      )
      .map((item) => ({
        id: item.id,
        title: item.title,
        description: typeof item.description === 'string' ? item.description : '',
        fileNamePattern:
          typeof item.fileNamePattern === 'string' && item.fileNamePattern.trim()
            ? item.fileNamePattern
            : '{{date}}-note.md',
        content: item.content,
        isBuiltin: false,
      }));
  } catch {
    return [];
  }
}

export function saveCustomTemplates(templates: DocumentTemplate[]): void {
  try {
    const customOnly = templates.filter((t) => !t.isBuiltin);
    if (customOnly.length === 0) {
      localStorage.removeItem(CUSTOM_TEMPLATES_KEY);
    } else {
      localStorage.setItem(CUSTOM_TEMPLATES_KEY, JSON.stringify(customOnly));
    }
    window.dispatchEvent(new Event("onigiri:templates-changed"));
  } catch {
    // ignore storage errors
  }
}
