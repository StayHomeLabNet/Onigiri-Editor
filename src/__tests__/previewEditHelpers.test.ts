import { describe, expect, it } from 'vitest';
import {
  delimitedTextToTipTapTableNode,
  detectPreviewSlashQuery,
  getActivePreviewTableState,
  sortPreviewTableRows,
} from '../utils/previewEditHelpers';

describe('previewEditHelpers', () => {
  describe('delimitedTextToTipTapTableNode', () => {
    it('converts TSV text into a TipTap table node with tableHeader first row', () => {
      const node = delimitedTextToTipTapTableNode('Name\tScore\nAlice\t95\nBob\t82');
      expect(node).not.toBeNull();
      expect(node?.type).toBe('table');
      const rows = (node as any).content;
      expect(rows).toHaveLength(3);
      expect(rows[0].content.map((c: any) => c.type)).toEqual(['tableHeader', 'tableHeader']);
      expect(rows[0].content[0].content[0].content[0].text).toBe('Name');
      expect(rows[1].content.map((c: any) => c.type)).toEqual(['tableCell', 'tableCell']);
      expect(rows[2].content[1].content[0].content[0].text).toBe('82');
    });

    it('returns null for plain non-tabular text', () => {
      expect(delimitedTextToTipTapTableNode('Hello world')).toBeNull();
      expect(delimitedTextToTipTapTableNode('')).toBeNull();
    });
  });

  describe('detectPreviewSlashQuery', () => {
    const makeState = (
      text: string,
      opts?: { empty?: boolean; parentType?: string; inTable?: boolean; offset?: number }
    ) => ({
      selection: {
        empty: opts?.empty ?? true,
        $from: {
          depth: opts?.inTable ? 3 : 1,
          parent: { type: { name: opts?.parentType ?? 'paragraph' }, textContent: text },
          parentOffset: opts?.offset ?? text.length,
          start: () => 5,
          node: (d: number) =>
            opts?.inTable && d === 2 ? { type: { name: 'table' } } : { type: { name: 'doc' } },
        },
      },
    });

    it('detects slash command at paragraph start', () => {
      expect(detectPreviewSlashQuery(makeState('/'))).toEqual({ from: 5, to: 6, query: '' });
      expect(detectPreviewSlashQuery(makeState('/table'))).toEqual({
        from: 5,
        to: 11,
        query: 'table',
      });
    });

    it('returns null inside tables, non-empty selections, or whitespace queries', () => {
      expect(detectPreviewSlashQuery(makeState('/table', { inTable: true }))).toBeNull();
      expect(detectPreviewSlashQuery(makeState('/table', { empty: false }))).toBeNull();
      expect(detectPreviewSlashQuery(makeState('/two words'))).toBeNull();
      expect(detectPreviewSlashQuery(makeState('hello /table'))).toBeNull();
    });
  });

  describe('getActivePreviewTableState', () => {
    it('extracts table coordinates, header state, and alignment', () => {
      const headerRow = {
        childCount: 2,
        firstChild: { type: { name: 'tableHeader' } },
        maybeChild: (idx: number) =>
          idx === 1 ? { attrs: { textAlign: 'center' } } : { attrs: { textAlign: null } },
      };
      const tableNode = {
        childCount: 3,
        firstChild: headerRow,
      };
      const fakeState = {
        selection: {
          $from: {
            depth: 4,
            node: (d: number) => {
              if (d === 4) return { type: { name: 'tableCell' } };
              if (d === 3) return { type: { name: 'tableRow' } };
              if (d === 2) return { type: { name: 'table' }, ...tableNode };
              return { type: { name: 'doc' } };
            },
            index: (d: number) => {
              if (d === 3) return 1; // colIndex
              if (d === 2) return 2; // rowIndex
              return 0;
            },
            before: () => 12,
          },
        },
      };

      const res = getActivePreviewTableState(fakeState);
      expect(res).not.toBeNull();
      expect(res?.tablePos).toBe(12);
      expect(res?.rowCount).toBe(3);
      expect(res?.colCount).toBe(2);
      expect(res?.rowIndex).toBe(2);
      expect(res?.colIndex).toBe(1);
      expect(res?.isHeaderRow).toBe(false);
      expect(res?.currentAlignment).toBe('center');
    });
  });

  describe('sortPreviewTableRows', () => {
    it('sorts body rows numerically while keeping header row first', () => {
      const makeRow = (cells: string[], isHeader = false) => ({
        firstChild: { type: { name: isHeader ? 'tableHeader' : 'tableCell' } },
        maybeChild: (idx: number) => ({ textContent: cells[idx] ?? '' }),
      });
      const header = makeRow(['Item', 'Qty'], true);
      const rowA = makeRow(['Bananas', '10']);
      const rowB = makeRow(['Apples', '2']);
      const rowC = makeRow(['Cherries', '25']);

      let replacedChildren: any[] = [];
      const tableNode = {
        childCount: 4,
        nodeSize: 40,
        firstChild: header,
        attrs: {},
        child: (idx: number) => [header, rowA, rowB, rowC][idx],
        type: {
          create: (_attrs: any, children: any[]) => {
            replacedChildren = children;
            return { children };
          },
        },
      };
      const tr = {
        replaceWith: (_from: number, _to: number, _node: any) => {},
      };

      const ok = sortPreviewTableRows(tr, 10, tableNode, 1, 1);
      expect(ok).toBe(true);
      expect(replacedChildren).toEqual([header, rowB, rowA, rowC]);
    });
  });
});
