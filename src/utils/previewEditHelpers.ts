import { detectMarkdownTableAtLine, type TableAlignment } from './markdownTable';
import { delimitedToMarkdownTable } from './structuredData';

export interface ActivePreviewTableState {
  tablePos: number;
  tableNode: any;
  rowCount: number;
  colCount: number;
  rowIndex: number;
  colIndex: number;
  isHeaderRow: boolean;
  currentAlignment: TableAlignment;
}

export function getActivePreviewTableState(state: any): ActivePreviewTableState | null {
  const $from = state?.selection?.$from;
  if (!$from) return null;

  let colIndex = 0;
  let rowIndex = 0;
  let tablePos = -1;
  let tableNode: any = null;

  for (let d = $from.depth; d >= 1; d--) {
    const n = $from.node(d);
    const typeName = n?.type?.name;
    if (typeName === 'tableCell' || typeName === 'tableHeader') {
      colIndex = $from.index(d - 1);
    } else if (typeName === 'tableRow') {
      rowIndex = $from.index(d - 1);
    } else if (typeName === 'table') {
      tablePos = $from.before(d);
      tableNode = n;
      break;
    }
  }

  if (!tableNode || tablePos < 0) return null;

  const rowCount = tableNode.childCount;
  const firstRow = tableNode.firstChild;
  const colCount = firstRow ? firstRow.childCount : 0;
  if (rowCount === 0 || colCount === 0) return null;

  const isHeaderRow =
    rowIndex === 0 && firstRow?.firstChild?.type?.name === 'tableHeader';
  const clampedCol = Math.max(0, Math.min(colIndex, colCount - 1));
  const headerCell = firstRow?.maybeChild?.(clampedCol);
  const rawAlign = String(headerCell?.attrs?.textAlign || '')
    .trim()
    .toLowerCase();
  const currentAlignment: TableAlignment =
    rawAlign === 'center' ? 'center' : rawAlign === 'right' || rawAlign === 'end' ? 'right' : 'left';

  return {
    tablePos,
    tableNode,
    rowCount,
    colCount,
    rowIndex,
    colIndex: clampedCol,
    isHeaderRow,
    currentAlignment,
  };
}

export function applyPreviewTableColumnAlignment(
  tr: any,
  tablePos: number,
  tableNode: any,
  colIndex: number,
  align: TableAlignment
): boolean {
  let changed = false;
  let rowOffset = tablePos + 1;
  for (let r = 0; r < tableNode.childCount; r++) {
    const row = tableNode.child(r);
    let cellOffset = rowOffset + 1;
    for (let c = 0; c < row.childCount; c++) {
      const cell = row.child(c);
      if (c === colIndex) {
        const nextVal = align === 'left' ? null : align;
        tr.setNodeMarkup(cellOffset, undefined, {
          ...cell.attrs,
          textAlign: nextVal,
        });
        changed = true;
      }
      cellOffset += cell.nodeSize;
    }
    rowOffset += row.nodeSize;
  }
  return changed;
}

export function sortPreviewTableRows(
  tr: any,
  tablePos: number,
  tableNode: any,
  colIndex: number,
  dir: 1 | -1
): boolean {
  if (tableNode.childCount <= 2) return false;
  const firstRow = tableNode.firstChild;
  const hasHeader = firstRow?.firstChild?.type?.name === 'tableHeader';
  const startRow = hasHeader ? 1 : 0;
  if (tableNode.childCount - startRow <= 1) return false;

  const bodyRows: any[] = [];
  for (let r = startRow; r < tableNode.childCount; r++) {
    bodyRows.push(tableNode.child(r));
  }

  bodyRows.sort((ra, rb) => {
    const av = (ra.maybeChild?.(colIndex)?.textContent || '').trim();
    const bv = (rb.maybeChild?.(colIndex)?.textContent || '').trim();
    const an = Number(av.replace(/,/g, ''));
    const bn = Number(bv.replace(/,/g, ''));
    if (av !== '' && bv !== '' && !Number.isNaN(an) && !Number.isNaN(bn)) {
      return (an - bn) * dir;
    }
    return av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' }) * dir;
  });

  const nextChildren = hasHeader ? [firstRow, ...bodyRows] : bodyRows;
  const nextTable = tableNode.type.create(tableNode.attrs, nextChildren);
  tr.replaceWith(tablePos, tablePos + tableNode.nodeSize, nextTable);
  return true;
}

export function delimitedTextToTipTapTableNode(text: string): Record<string, unknown> | null {
  const mdTable = delimitedToMarkdownTable(text);
  if (!mdTable) return null;
  const parsed = detectMarkdownTableAtLine(mdTable, 1, 0);
  if (!parsed) return null;

  const { headers, rows } = parsed.table;
  const colCount = headers.length;
  if (colCount < 2) return null;

  const makeCell = (cellType: 'tableHeader' | 'tableCell', value: string) => ({
    type: cellType,
    content: [
      {
        type: 'paragraph',
        content: value ? [{ type: 'text', text: value }] : [],
      },
    ],
  });

  const headerRow = {
    type: 'tableRow',
    content: headers.map((h) => makeCell('tableHeader', h)),
  };

  const bodyRows = rows.map((r) => ({
    type: 'tableRow',
    content: headers.map((_h, idx) => makeCell('tableCell', r[idx] ?? '')),
  }));

  return {
    type: 'table',
    content: [headerRow, ...bodyRows],
  };
}

export function detectPreviewSlashQuery(
  state: any
): { from: number; to: number; query: string } | null {
  const sel = state?.selection;
  if (!sel || !sel.empty) return null;
  const $from = sel.$from;
  if (!$from || $from.parent?.type?.name !== 'paragraph') return null;

  // Do not trigger inside tables
  for (let d = $from.depth; d >= 1; d--) {
    if ($from.node(d)?.type?.name === 'table') return null;
  }

  const parentText: string = $from.parent.textContent || '';
  const offsetInParent: number = $from.parentOffset;
  if (offsetInParent !== parentText.length) return null;
  if (!parentText.startsWith('/')) return null;

  const query = parentText.slice(1);
  if (query.length > 24 || /\s/.test(query)) return null;

  const startPos = $from.start();
  return {
    from: startPos,
    to: startPos + parentText.length,
    query,
  };
}
