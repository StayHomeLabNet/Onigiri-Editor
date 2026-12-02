import React, {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  EditorContent,
  Extension,
  Node,
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  mergeAttributes,
  useEditor,
  type NodeViewProps,
} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import ImageExtension from '@tiptap/extension-image';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import { all, createLowlight } from 'lowlight';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import katex from 'katex';
import type {
  AiCustomButton,
  EditorSettings,
  ImageInsertOptions,
  Locale,
  ThemeId,
} from '../types';
import { computePreviewSelectionDecorations } from '../utils/previewSelectionSync';
import { sanitizeRenderedSvg } from '../utils/sanitizeSvg';
import {
  editableHtmlToMarkdown,
  extractFrontmatter,
  getMarkdownBlockLineRanges,
  renderMarkdownToEditableHtml,
  splitFrontmatter,
  upsertTocInMarkdown,
} from '../utils/markdown';
import {
  openInExternalBrowser,
  readClipboardText,
  resolveImageSrc,
  writeClipboardText,
} from '../utils/platform';
import {
  buildKatexSvgWrapper,
  saveSvgAsPngFile,
  saveSvgFile,
} from '../utils/diagramExport';
import { computeRelativePath, normalizeLocalMarkdownPath } from '../utils/paths';
import type { CustomSnippetRecord } from '../utils/snippets';
import type { TableEditOperation } from '../utils/markdownTable';
import {
  applyPreviewTableColumnAlignment,
  delimitedTextToTipTapTableNode,
  detectPreviewSlashQuery,
  getActivePreviewTableState,
  sortPreviewTableRows,
  type ActivePreviewTableState,
} from '../utils/previewEditHelpers';
import { MarkdownTableBar } from './editor/MarkdownTableBar';
import { SelectionBubbleMenu } from './editor/SelectionBubbleMenu';
import {
  EditorInlinePopup,
  buildSlashItems,
  filterInlinePopupItems,
  type InlinePopupItem,
  type InlinePopupState,
} from './editor/EditorInlinePopup';

const lowlight = createLowlight(all);

export interface PreviewHandle {
  getScrollRatio: () => number;
  setScrollRatio: (ratio: number) => void;
  scrollToHeading: (headingId: string) => void;
  getRenderedElement: () => HTMLElement | null;
  focus: () => void;
  isFocused: () => boolean;
  applyFormat: (action: string) => void;
  insertImage: (
    src: string,
    alt?: string,
    options?: ImageInsertOptions,
    dropCoords?: { clientX: number; clientY: number }
  ) => void;
  getSelectedText: () => string;
  replaceSelectionText: (text: string) => void;
}

export type DiagramExportNotifyKind = 'saved-svg' | 'saved-png' | 'copied-latex' | 'error';

interface PreviewPaneProps {
  docId: string;
  markdown: string;
  docPath?: string;
  workspaceRoot?: string | null;
  locale?: Locale;
  theme: ThemeId;
  settings: EditorSettings;
  onMarkdownChange: (nextMarkdown: string, sourceDocId?: string) => void;
  onFocusPane?: () => void;
  onScrollRatio?: (ratio: number) => void;
  onCopyNotify: (kind: 'code' | 'svg') => void;
  onDiagramExportNotify?: (kind: DiagramExportNotifyKind) => void;
  diagramLabels?: {
    saveSvg: string;
    savePng: string;
    copyLatex: string;
  };
  onImagePasteOrDrop?: (file: File) => Promise<void>;
  onTablePasteNotify?: () => void;
  customSnippets?: CustomSnippetRecord[];
  aiCustomButtons?: AiCustomButton[];
  runningAiCustomId?: string | null;
  onRunAiCustomButton?: (btn: AiCustomButton) => void;
  onAiEditSelection?: () => void;
  activePane?: 'code' | 'visual';
  editorSyncLine?: number | null;
  editorSelectionRange?: { from: number; to: number } | null;
  onActiveBlockLinesChange?: (range: { start: number; end: number } | null) => void;
  placeholderText?: string;
  onRunInTerminal?: (command: string) => void;
}

interface RuntimeCtxValue {
  baseDir?: string;
  isDark: boolean;
  onCopyNotify: (kind: 'code' | 'svg') => void;
  onDiagramExportNotify?: (kind: DiagramExportNotifyKind) => void;
  diagramLabels: {
    saveSvg: string;
    savePng: string;
    copyLatex: string;
  };
  onZoomSvg: (svg: string) => void;
  onRunInTerminal?: (command: string) => void;
}

const PreviewRuntimeContext = createContext<RuntimeCtxValue>({
  isDark: false,
  onCopyNotify: () => {},
  diagramLabels: {
    saveSvg: 'Save SVG',
    savePng: 'Save PNG',
    copyLatex: 'Copy LaTeX',
  },
  onZoomSvg: () => {},
});

const mermaidSvgCache = new Map<string, string>();
let mermaidCounter = 0;

/* ----------------------------- Custom NodeViews ----------------------------- */

const ImageNodeView: React.FC<NodeViewProps> = ({ node, selected, updateAttributes, deleteNode }) => {
  const { baseDir } = useContext(PreviewRuntimeContext);
  const origSrc = String(node.attrs.src || '');
  const alt = String(node.attrs.alt || '');
  const title = node.attrs.title ? String(node.attrs.title) : '';
  const rawAlign = String(node.attrs.align || '').trim().toLowerCase();
  const align: 'left' | 'center' | 'right' | 'left-block' | 'right-block' | '' =
    rawAlign === 'left' ||
    rawAlign === 'center' ||
    rawAlign === 'right' ||
    rawAlign === 'left-block' ||
    rawAlign === 'right-block'
      ? rawAlign
      : '';
  const rawWidth = node.attrs.width ? String(node.attrs.width).trim() : '';
  const cssWidth = rawWidth ? (/^\d+$/.test(rawWidth) ? `${rawWidth}px` : rawWidth) : undefined;

  const [resolvedSrc, setResolvedSrc] = useState<string>(() =>
    /^(https?:|data:|blob:)/i.test(origSrc) ? origSrc : ''
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const [editingAlt, setEditingAlt] = useState(false);
  const [altDraft, setAltDraft] = useState(alt);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [liveResizeWidth, setLiveResizeWidth] = useState<number | null>(null);
  const [liveResizeHeight, setLiveResizeHeight] = useState<number | null>(null);

  useEffect(() => {
    setAltDraft(alt);
  }, [alt]);

  useEffect(() => {
    let active = true;
    setLoadFailed(false);
    if (!origSrc) {
      setResolvedSrc('');
      return;
    }
    if (/^(https?:|data:|blob:)/i.test(origSrc)) {
      setResolvedSrc(origSrc);
      return;
    }
    resolveImageSrc(origSrc, baseDir).then((url) => {
      if (active) setResolvedSrc(url);
    });
    return () => {
      active = false;
    };
  }, [origSrc, baseDir]);

  const effectiveRawWidth = liveResizeWidth !== null ? String(liveResizeWidth) : rawWidth;
  const effectiveCssWidth =
    liveResizeWidth !== null
      ? `${liveResizeWidth}px`
      : cssWidth;

  const floatClass =
    align === 'left'
      ? 'is-float-left'
      : align === 'right'
        ? 'is-float-right'
        : align === 'center'
          ? 'is-align-center'
          : align === 'left-block'
            ? 'is-align-left'
            : align === 'right-block'
              ? 'is-align-right'
              : '';
  const figureStyle: React.CSSProperties | undefined =
    align === 'left' || align === 'right'
      ? { width: effectiveCssWidth || '280px' }
      : align === 'center'
        ? {
            width: effectiveCssWidth || 'fit-content',
            maxWidth: '100%',
            marginLeft: 'auto',
            marginRight: 'auto',
          }
        : align === 'left-block'
          ? {
              width: effectiveCssWidth || 'fit-content',
              maxWidth: '100%',
              marginLeft: 0,
              marginRight: 'auto',
            }
          : align === 'right-block'
            ? {
                width: effectiveCssWidth || 'fit-content',
                maxWidth: '100%',
                marginLeft: 'auto',
                marginRight: 0,
              }
            : effectiveCssWidth
              ? { width: effectiveCssWidth, maxWidth: '100%' }
              : undefined;

  const cycleWidth = () => {
    const presets = ['200', '280', '380', '480'];
    const curIdx = presets.indexOf(rawWidth);
    const next = presets[(curIdx + 1) % presets.length];
    updateAttributes({ width: next });
  };

  const isLeftResizeHandle = align === 'right' || align === 'right-block';

  const startImageResize = (e: React.PointerEvent<HTMLDivElement>, side: 'left' | 'right') => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const rect = imgRef.current?.getBoundingClientRect();
    const startWidth = rect?.width || Number(rawWidth) || 280;
    const naturalW = imgRef.current?.naturalWidth || 0;
    const naturalH = imgRef.current?.naturalHeight || 0;
    const aspectRatio =
      naturalW > 0 && naturalH > 0
        ? naturalH / naturalW
        : rect && rect.width > 0 && rect.height > 0
          ? rect.height / rect.width
          : null;
    const computeHeight = (w: number) =>
      aspectRatio !== null ? Math.max(1, Math.round(w * aspectRatio)) : null;
    const proseHost = imgRef.current?.closest('.ProseMirror') as HTMLElement | null;
    const maxWidth = Math.max(160, (proseHost?.clientWidth || 820) - 20);
    let latestWidth = Math.round(startWidth);
    setLiveResizeWidth(latestWidth);
    setLiveResizeHeight(computeHeight(latestWidth));

    const onMove = (ev: PointerEvent) => {
      const delta = side === 'left' ? startX - ev.clientX : ev.clientX - startX;
      latestWidth = Math.max(60, Math.min(maxWidth, Math.round(startWidth + delta)));
      setLiveResizeWidth(latestWidth);
      setLiveResizeHeight(computeHeight(latestWidth));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setLiveResizeWidth(null);
      setLiveResizeHeight(null);
      updateAttributes({ width: String(latestWidth) });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <NodeViewWrapper
      as="figure"
      className={`mf-image-figure ${floatClass} ${selected ? 'is-selected' : ''} ${liveResizeWidth !== null ? 'is-resizing' : ''}`}
      style={figureStyle}
      data-drag-handle=""
    >
      {resolvedSrc && !loadFailed ? (
        <div className="mf-image-resize-box">
          <img
            ref={imgRef}
            src={resolvedSrc}
            data-orig-src={origSrc}
            alt={alt}
            title={title || undefined}
            width={effectiveRawWidth || undefined}
            draggable={false}
            className="mf-preview-img"
            onError={() => setLoadFailed(true)}
          />
          <div
            className={`mf-image-resize-handle ${isLeftResizeHandle ? 'is-left' : ''}`}
            contentEditable={false}
            draggable={false}
            title="ドラッグして画像幅を変更"
            onPointerDown={(e) => startImageResize(e, isLeftResizeHandle ? 'left' : 'right')}
            onDragStart={(e) => e.preventDefault()}
          />
          {liveResizeWidth !== null && (
            <span className="mf-image-resize-badge" contentEditable={false}>
              {liveResizeHeight !== null
                ? `${liveResizeWidth} × ${liveResizeHeight} px`
                : `${liveResizeWidth}px`}
            </span>
          )}
        </div>
      ) : (
        <div className="mf-image-fallback">
          <span>🖼️ {origSrc || 'Image'}</span>
        </div>
      )}

      <figcaption className="mf-image-caption" contentEditable={false}>
        {editingAlt ? (
          <div className="mf-image-alt-edit">
            <input
              type="text"
              className="mf-inline-input"
              value={altDraft}
              placeholder="Alt text..."
              onChange={(e) => setAltDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  updateAttributes({ alt: altDraft });
                  setEditingAlt(false);
                } else if (e.key === 'Escape') {
                  setAltDraft(alt);
                  setEditingAlt(false);
                }
              }}
              autoFocus
            />
            <button
              type="button"
              className="mf-mini-btn"
              onClick={() => {
                updateAttributes({ alt: altDraft });
                setEditingAlt(false);
              }}
            >
              OK
            </button>
          </div>
        ) : (
          <div className="mf-image-meta-bar">
            <span
              className="mf-image-alt-text"
              onClick={() => setEditingAlt(true)}
              title="Click to edit alt text"
            >
              {alt || origSrc}
            </span>
            <div className="mf-image-actions">
              <button
                type="button"
                className={`mf-mini-btn ${align === 'left-block' ? 'is-active' : ''}`}
                title="左寄せ（回り込みなし）"
                onClick={() =>
                  updateAttributes(
                    align === 'left-block' ? { align: null } : { align: 'left-block' }
                  )
                }
              >
                ⇤
              </button>
              <button
                type="button"
                className={`mf-mini-btn ${align === 'center' ? 'is-active' : ''}`}
                title="中央寄せ（センタリング）"
                onClick={() =>
                  updateAttributes(align === 'center' ? { align: null } : { align: 'center' })
                }
              >
                ◫
              </button>
              <button
                type="button"
                className={`mf-mini-btn ${align === 'right-block' ? 'is-active' : ''}`}
                title="右寄せ（回り込みなし）"
                onClick={() =>
                  updateAttributes(
                    align === 'right-block' ? { align: null } : { align: 'right-block' }
                  )
                }
              >
                ⇥
              </button>
              <button
                type="button"
                className={`mf-mini-btn ${align === 'left' ? 'is-active' : ''}`}
                title="左寄せ（テキスト回り込み）"
                onClick={() =>
                  updateAttributes(
                    align === 'left'
                      ? { align: null }
                      : { align: 'left', width: rawWidth || '280' }
                  )
                }
              >
                ◧
              </button>
              <button
                type="button"
                className={`mf-mini-btn ${align === 'right' ? 'is-active' : ''}`}
                title="右寄せ（テキスト回り込み）"
                onClick={() =>
                  updateAttributes(
                    align === 'right'
                      ? { align: null }
                      : { align: 'right', width: rawWidth || '280' }
                  )
                }
              >
                ◨
              </button>
              {(align || rawWidth) && (
                <button
                  type="button"
                  className="mf-mini-btn"
                  title="画像幅を切り替え (200 / 280 / 380 / 480px)"
                  onClick={cycleWidth}
                >
                  {/^\d+$/.test(rawWidth || '280') ? `${rawWidth || '280'}px` : rawWidth}
                </button>
              )}
              {rawWidth && align !== 'left' && align !== 'right' && (
                <button
                  type="button"
                  className="mf-mini-btn"
                  title="画像幅を自動に戻す"
                  onClick={() => updateAttributes({ width: null })}
                >
                  Auto
                </button>
              )}
              <button
                type="button"
                className="mf-mini-btn"
                onClick={() => setEditingAlt(true)}
              >
                Alt
              </button>
              <button
                type="button"
                className="mf-mini-btn is-danger"
                onClick={() => deleteNode()}
              >
                ✕
              </button>
            </div>
          </div>
        )}
      </figcaption>
    </NodeViewWrapper>
  );
};

const RUNNABLE_SHELL_LANGS = new Set([
  'bash',
  'sh',
  'zsh',
  'shell',
  'console',
  'terminal',
  'pwsh',
  'powershell',
  'cmd',
  'bat',
]);

const CodeBlockNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes }) => {
  const { isDark, onCopyNotify, onDiagramExportNotify, diagramLabels, onZoomSvg, onRunInTerminal } =
    useContext(PreviewRuntimeContext);
  const language = String(node.attrs.language || '').toLowerCase();
  const isMermaid = language === 'mermaid';
  const codeText = node.textContent || '';

  const autoDetectedLang = useMemo(() => {
    if (language || !codeText.trim()) return '';
    try {
      const res = lowlight.highlightAuto(codeText.slice(0, 4000));
      return res.data?.language || '';
    } catch {
      return '';
    }
  }, [language, codeText]);

  const [showCode, setShowCode] = useState(!isMermaid);
  const [svgStr, setSvgStr] = useState<string>('');
  const [mermaidErr, setMermaidErr] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    };
  }, [ctxMenu]);

  useEffect(() => {
    if (!isMermaid) {
      setShowCode(true);
    }
  }, [isMermaid]);

  useEffect(() => {
    if (!isMermaid || showCode) return;
    let cancelled = false;
    const trimmed = codeText.trim();
    if (!trimmed) {
      setSvgStr('');
      setMermaidErr(null);
      return;
    }

    const cacheKey = `${isDark ? 'dark' : 'light'}::${trimmed}`;
    const cached = mermaidSvgCache.get(cacheKey);
    if (cached) {
      setSvgStr(cached);
      setMermaidErr(null);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const { default: mermaid } = await import('mermaid');
        if (cancelled) return;
        mermaid.initialize({
          startOnLoad: false,
          theme: isDark ? 'dark' : 'default',
          securityLevel: 'strict',
          fontFamily: 'inherit',
        });
        const id = `mf-mermaid-${++mermaidCounter}`;
        const { svg } = await mermaid.render(id, trimmed);
        const safeSvg = sanitizeRenderedSvg(svg);
        mermaidSvgCache.set(cacheKey, safeSvg);
        if (!cancelled) {
          setSvgStr(safeSvg);
          setMermaidErr(null);
        }
      } catch (err) {
        if (!cancelled) {
          setMermaidErr((err as Error)?.message || 'Invalid Mermaid syntax');
        }
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isMermaid, showCode, codeText, isDark]);

  const handleSaveMermaidSvg = async () => {
    if (!svgStr) return;
    try {
      const ok = await saveSvgFile(svgStr, 'mermaid-diagram.svg');
      if (ok) onDiagramExportNotify?.('saved-svg');
    } catch {
      onDiagramExportNotify?.('error');
    }
  };

  const handleSaveMermaidPng = async () => {
    if (!svgStr) return;
    try {
      const ok = await saveSvgAsPngFile(svgStr, 'mermaid-diagram.png', {
        backgroundColor: isDark ? '#14171c' : '#ffffff',
      });
      if (ok) onDiagramExportNotify?.('saved-png');
    } catch {
      onDiagramExportNotify?.('error');
    }
  };

  return (
    <NodeViewWrapper className="mf-code-node">
      <div className="mf-code-toolbar mf-ui-ignore" contentEditable={false}>
        <input
          type="text"
          className="mf-code-lang-input"
          value={language}
          placeholder={autoDetectedLang ? `auto: ${autoDetectedLang}` : 'auto'}
          onChange={(e) => updateAttributes({ language: e.target.value.trim() })}
          aria-label="Code language"
        />
        <div className="mf-code-btn-group">
          {isMermaid && (
            <>
              <button
                type="button"
                className="mf-code-copy"
                onClick={() => setShowCode((v) => !v)}
              >
                {showCode ? 'Diagram' : 'Edit Code'}
              </button>
              {!showCode && svgStr && (
                <>
                  <button
                    type="button"
                    className="mf-code-copy"
                    onClick={() => onZoomSvg(svgStr)}
                  >
                    Zoom
                  </button>
                  <button
                    type="button"
                    className="mf-code-copy"
                    onClick={async () => {
                      await navigator.clipboard.writeText(svgStr);
                      onCopyNotify('svg');
                    }}
                  >
                    Copy SVG
                  </button>
                  <button
                    type="button"
                    className="mf-code-copy"
                    onClick={() => void handleSaveMermaidSvg()}
                  >
                    {diagramLabels.saveSvg}
                  </button>
                  <button
                    type="button"
                    className="mf-code-copy"
                    onClick={() => void handleSaveMermaidPng()}
                  >
                    {diagramLabels.savePng}
                  </button>
                </>
              )}
            </>
          )}
          {onRunInTerminal &&
            !isMermaid &&
            codeText.trim().length > 0 &&
            RUNNABLE_SHELL_LANGS.has((language || autoDetectedLang || '').toLowerCase()) && (
              <button
                type="button"
                className="mf-code-copy mf-code-run"
                onClick={() => onRunInTerminal(codeText.trim())}
                title="Run in Integrated Terminal"
              >
                ▶ Run
              </button>
            )}
          <button
            type="button"
            className="mf-code-copy"
            onClick={async () => {
              await navigator.clipboard.writeText(codeText);
              onCopyNotify('code');
            }}
          >
            Copy
          </button>
        </div>
      </div>

      {isMermaid && !showCode ? (
        <div
          className="mf-mermaid-placeholder"
          contentEditable={false}
          onContextMenu={(e) => {
            if (!svgStr) return;
            e.preventDefault();
            e.stopPropagation();
            setCtxMenu({ x: e.clientX, y: e.clientY });
          }}
        >
          {mermaidErr ? (
            <div className="mf-mermaid-error">Mermaid: {mermaidErr}</div>
          ) : svgStr ? (
            <div
              className="mf-mermaid-rendered"
              dangerouslySetInnerHTML={{ __html: svgStr }}
            />
          ) : (
            <div className="mf-mermaid-empty">Mermaid diagram</div>
          )}
          {ctxMenu && svgStr && (
            <div
              className="diagram-context-menu"
              style={{ left: ctxMenu.x, top: ctxMenu.y }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => {
                  setCtxMenu(null);
                  void handleSaveMermaidSvg();
                }}
              >
                {diagramLabels.saveSvg}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCtxMenu(null);
                  void handleSaveMermaidPng();
                }}
              >
                {diagramLabels.savePng}
              </button>
              <button
                type="button"
                onClick={async () => {
                  setCtxMenu(null);
                  await navigator.clipboard.writeText(svgStr);
                  onCopyNotify('svg');
                }}
              >
                Copy SVG
              </button>
              <button
                type="button"
                onClick={() => {
                  setCtxMenu(null);
                  onZoomSvg(svgStr);
                }}
              >
                Zoom
              </button>
            </div>
          )}
        </div>
      ) : (
        <pre className="mf-tiptap-pre">
          <NodeViewContent<'code'> as="code" />
        </pre>
      )}
    </NodeViewWrapper>
  );
};

const MathBlockNodeView: React.FC<NodeViewProps> = ({ node, selected, updateAttributes }) => {
  const { isDark, diagramLabels, onDiagramExportNotify } = useContext(PreviewRuntimeContext);
  const latex = String(node.attrs.latex || '');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(latex);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const mathRenderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraft(latex);
  }, [latex]);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    };
  }, [ctxMenu]);

  const rendered = useMemo(() => {
    try {
      return katex.renderToString(latex || ' ', { displayMode: true, throwOnError: false });
    } catch {
      return latex;
    }
  }, [latex]);

  const buildMathSvg = () => {
    const rect = mathRenderRef.current?.getBoundingClientRect();
    const w = rect?.width && rect.width > 20 ? rect.width : 360;
    const h = rect?.height && rect.height > 20 ? rect.height : 80;
    return buildKatexSvgWrapper(rendered, w, h, isDark ? '#e6edf3' : '#1f2328');
  };

  const handleSaveMathSvg = async () => {
    try {
      const ok = await saveSvgFile(buildMathSvg(), 'formula.svg');
      if (ok) onDiagramExportNotify?.('saved-svg');
    } catch {
      onDiagramExportNotify?.('error');
    }
  };

  const handleSaveMathPng = async () => {
    try {
      const ok = await saveSvgAsPngFile(buildMathSvg(), 'formula.png', {
        backgroundColor: isDark ? '#14171c' : '#ffffff',
      });
      if (ok) onDiagramExportNotify?.('saved-png');
    } catch {
      onDiagramExportNotify?.('error');
    }
  };

  return (
    <NodeViewWrapper
      className={`mf-math-block ${selected ? 'is-selected' : ''}`}
      contentEditable={false}
    >
      {editing ? (
        <div className="mf-math-editor">
          <div className="mf-math-editor-label">LaTeX Math Block ($$ ... $$)</div>
          <textarea
            className="textarea-input"
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            autoFocus
          />
          <div className="mf-math-editor-actions">
            <button
              type="button"
              className="mf-mini-btn"
              onClick={() => {
                setDraft(latex);
                setEditing(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="mf-mini-btn is-primary"
              onClick={() => {
                updateAttributes({ latex: draft });
                setEditing(false);
              }}
            >
              Apply
            </button>
          </div>
        </div>
      ) : (
        <div
          className="mf-math-block-wrap"
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setCtxMenu({ x: e.clientX, y: e.clientY });
          }}
        >
          <div className="mf-math-toolbar mf-ui-ignore">
            <button
              type="button"
              className="mf-code-copy"
              onClick={async (e) => {
                e.stopPropagation();
                await writeClipboardText(latex);
                onDiagramExportNotify?.('copied-latex');
              }}
            >
              {diagramLabels.copyLatex}
            </button>
            <button
              type="button"
              className="mf-code-copy"
              onClick={(e) => {
                e.stopPropagation();
                void handleSaveMathSvg();
              }}
            >
              {diagramLabels.saveSvg}
            </button>
            <button
              type="button"
              className="mf-code-copy"
              onClick={(e) => {
                e.stopPropagation();
                void handleSaveMathPng();
              }}
            >
              {diagramLabels.savePng}
            </button>
          </div>
          <div
            ref={mathRenderRef}
            className="mf-math-rendered"
            onClick={() => setEditing(true)}
            title="Click to edit LaTeX"
            dangerouslySetInnerHTML={{ __html: rendered }}
          />
          {ctxMenu && (
            <div
              className="diagram-context-menu"
              style={{ left: ctxMenu.x, top: ctxMenu.y }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={async () => {
                  setCtxMenu(null);
                  await writeClipboardText(latex);
                  onDiagramExportNotify?.('copied-latex');
                }}
              >
                {diagramLabels.copyLatex}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCtxMenu(null);
                  void handleSaveMathSvg();
                }}
              >
                {diagramLabels.saveSvg}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCtxMenu(null);
                  void handleSaveMathPng();
                }}
              >
                {diagramLabels.savePng}
              </button>
            </div>
          )}
        </div>
      )}
    </NodeViewWrapper>
  );
};

const MathInlineNodeView: React.FC<NodeViewProps> = ({ node, selected, updateAttributes }) => {
  const latex = String(node.attrs.latex || '');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(latex);

  useEffect(() => {
    setDraft(latex);
  }, [latex]);

  const rendered = useMemo(() => {
    try {
      return katex.renderToString(latex || ' ', { displayMode: false, throwOnError: false });
    } catch {
      return latex;
    }
  }, [latex]);

  return (
    <NodeViewWrapper
      as="span"
      className={`mf-math-inline ${selected ? 'is-selected' : ''}`}
      contentEditable={false}
    >
      {editing ? (
        <span className="mf-math-inline-edit">
          <input
            type="text"
            className="mf-inline-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                updateAttributes({ latex: draft });
                setEditing(false);
              } else if (e.key === 'Escape') {
                setDraft(latex);
                setEditing(false);
              }
            }}
            onBlur={() => {
              updateAttributes({ latex: draft });
              setEditing(false);
            }}
            autoFocus
          />
        </span>
      ) : (
        <span
          className="mf-math-inline-rendered"
          onClick={() => setEditing(true)}
          title="Click to edit inline math"
          dangerouslySetInnerHTML={{ __html: rendered }}
        />
      )}
    </NodeViewWrapper>
  );
};

const CALLOUT_ICONS: Record<string, string> = {
  note: 'ℹ️',
  tip: '💡',
  important: '⚡',
  warning: '⚠️',
  caution: '🚨',
};

const CalloutNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes }) => {
  const kind = String(node.attrs.calloutType || 'note').toLowerCase();
  return (
    <NodeViewWrapper className={`mf-callout mf-callout-${kind}`}>
      <div className="mf-callout-title" contentEditable={false}>
        <span>{CALLOUT_ICONS[kind] || 'ℹ️'}</span>
        <select
          className="mf-callout-select"
          value={kind}
          onChange={(e) => updateAttributes({ calloutType: e.target.value })}
        >
          <option value="note">NOTE</option>
          <option value="tip">TIP</option>
          <option value="important">IMPORTANT</option>
          <option value="warning">WARNING</option>
          <option value="caution">CAUTION</option>
        </select>
      </div>
      <NodeViewContent className="mf-callout-body" />
    </NodeViewWrapper>
  );
};

/* ---------------------------- TipTap Extensions ---------------------------- */

const TextAlignExtension = Extension.create({
  name: 'textAlign',
  addGlobalAttributes() {
    return [
      {
        types: ['heading', 'paragraph'],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (element) => {
              const raw = (element.style?.textAlign || element.getAttribute('align') || '')
                .trim()
                .toLowerCase();
              if (raw === 'center' || raw === 'justify') return raw;
              if (raw === 'end' || raw === 'right') return 'end';
              if (raw === 'start' || raw === 'left') return 'start';
              return null;
            },
            renderHTML: (attributes) => {
              const val = String(attributes.textAlign || '').trim().toLowerCase();
              if (!val || val === 'start') return {};
              return { align: val, style: `text-align: ${val}` };
            },
          },
        },
      },
      {
        types: ['tableHeader', 'tableCell'],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (element) => {
              const raw = (element.getAttribute('align') || element.style?.textAlign || '')
                .trim()
                .toLowerCase();
              if (raw === 'center') return 'center';
              if (raw === 'right' || raw === 'end') return 'right';
              if (raw === 'left' || raw === 'start') return 'left';
              return null;
            },
            renderHTML: (attributes) => {
              const val = String(attributes.textAlign || '').trim().toLowerCase();
              if (!val || val === 'left') return {};
              return { align: val, style: `text-align: ${val}` };
            },
          },
        },
      },
    ];
  },
});

const OnigiriImage = ImageExtension.extend({
  draggable: true,
  addAttributes() {
    return {
      ...this.parent?.(),
      title: {
        default: null,
      },
      align: {
        default: null,
        parseHTML: (element) => element.getAttribute('align'),
        renderHTML: (attributes) => (attributes.align ? { align: attributes.align } : {}),
      },
      width: {
        default: null,
        parseHTML: (element) => element.getAttribute('width'),
        renderHTML: (attributes) => (attributes.width ? { width: attributes.width } : {}),
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    const src = HTMLAttributes.src || '';
    return ['img', mergeAttributes(HTMLAttributes, { 'data-orig-src': src })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageNodeView);
  },
});

function parseHastNodes(
  nodes: any[],
  basePos: number,
  activeClasses: string[],
  decorations: Decoration[]
): number {
  let offset = 0;
  for (const child of nodes) {
    if (!child) continue;
    if (child.type === 'text' && typeof child.value === 'string') {
      const len = child.value.length;
      if (len > 0 && activeClasses.length > 0) {
        decorations.push(
          Decoration.inline(basePos + offset, basePos + offset + len, {
            class: activeClasses.join(' '),
          })
        );
      }
      offset += len;
    } else if (child.type === 'element' && Array.isArray(child.children)) {
      const rawCls = child.properties?.className;
      const clsList = Array.isArray(rawCls)
        ? rawCls.map(String)
        : typeof rawCls === 'string'
          ? rawCls.split(/\s+/).filter(Boolean)
          : [];
      const nextClasses = clsList.length > 0 ? [...activeClasses, ...clsList] : activeClasses;
      offset += parseHastNodes(child.children, basePos + offset, nextClasses, decorations);
    }
  }
  return offset;
}

function getLowlightDecorations(doc: any, nodeName: string): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node: any, pos: number) => {
    if (node.type.name !== nodeName) return;
    const rawLang = String(node.attrs.language || '').trim().toLowerCase();
    if (rawLang === 'mermaid') return;
    const text = node.textContent || '';
    if (!text) return;

    try {
      const root =
        rawLang && rawLang !== 'auto' && lowlight.registered(rawLang)
          ? lowlight.highlight(rawLang, text)
          : lowlight.highlightAuto(text);
      if (root?.children?.length) {
        parseHastNodes(root.children, pos + 1, [], decorations);
      }
    } catch {
      // ignore unsupported language / malformed code
    }
  });
  return DecorationSet.create(doc, decorations);
}

const OnigiriCodeBlock = Node.create({
  name: 'codeBlock',
  content: 'text*',
  marks: '',
  group: 'block',
  code: true,
  defining: true,
  addAttributes() {
    return {
      language: {
        default: null,
        parseHTML: (element) => {
          const codeEl = element.querySelector('code');
          const cls = codeEl?.getAttribute('class') || element.getAttribute('class') || '';
          const match = cls.match(/language-([\w-]+)/);
          return match ? match[1] : null;
        },
        renderHTML: (attrs) => (attrs.language ? { 'data-language': attrs.language } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'pre', preserveWhitespace: 'full' }];
  },
  renderHTML({ node }) {
    const lang = node.attrs.language;
    return ['pre', {}, ['code', lang ? { class: `language-${lang}` } : {}, 0]];
  },
  addKeyboardShortcuts() {
    return {
      'Mod-Alt-c': () => this.editor.commands.toggleNode(this.name, 'paragraph'),
      Backspace: () => {
        const { empty, $anchor } = this.editor.state.selection;
        if (!empty || $anchor.parent.type.name !== this.name) return false;
        if ($anchor.parentOffset === 0 && $anchor.parent.textContent.length === 0) {
          return this.editor.commands.clearNodes();
        }
        return false;
      },
    };
  },
  addProseMirrorPlugins() {
    const nodeName = this.name;
    return [
      new Plugin({
        key: new PluginKey('onigiriLowlight'),
        state: {
          init: (_, { doc }) => getLowlightDecorations(doc, nodeName),
          apply: (tr, old) => {
            if (tr.docChanged) {
              return getLowlightDecorations(tr.doc, nodeName);
            }
            return old.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView);
  },
});

const MathBlock = Node.create({
  name: 'mathBlock',
  group: 'block',
  atom: true,
  addAttributes() {
    return {
      latex: {
        default: 'E = mc^2',
        parseHTML: (el) => el.getAttribute('data-latex') || el.textContent || '',
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="math-block"]' }];
  },
  renderHTML({ node }) {
    const latex = String(node.attrs.latex || '');
    return ['div', { 'data-type': 'math-block', 'data-latex': latex }, latex || ' '];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MathBlockNodeView);
  },
});

const MathInline = Node.create({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return {
      latex: {
        default: 'x',
        parseHTML: (el) => el.getAttribute('data-latex') || el.textContent || '',
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-type="math-inline"]' }];
  },
  renderHTML({ node }) {
    const latex = String(node.attrs.latex || '');
    return ['span', { 'data-type': 'math-inline', 'data-latex': latex }, latex || ' '];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MathInlineNodeView);
  },
});

const RubyInlineNodeView: React.FC<NodeViewProps> = ({ node, selected, updateAttributes }) => {
  const base = String(node.attrs.base || '');
  const rt = String(node.attrs.rt || '');
  const [editing, setEditing] = useState(false);
  const [draftBase, setDraftBase] = useState(base);
  const [draftRt, setDraftRt] = useState(rt);

  useEffect(() => {
    setDraftBase(base);
    setDraftRt(rt);
  }, [base, rt]);

  const commit = () => {
    if (draftBase.trim()) {
      updateAttributes({ base: draftBase.trim(), rt: draftRt.trim() });
    }
    setEditing(false);
  };

  return (
    <NodeViewWrapper
      as="span"
      className={`mf-ruby-inline ${selected ? 'is-selected' : ''}`}
      contentEditable={false}
    >
      {editing ? (
        <span className="mf-math-inline-edit mf-ruby-inline-edit" style={{ writingMode: 'horizontal-tb' }}>
          <input
            type="text"
            className="mf-inline-input"
            style={{ width: '6.5em' }}
            placeholder="親文字"
            value={draftBase}
            onChange={(e) => setDraftBase(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                setDraftBase(base);
                setDraftRt(rt);
                setEditing(false);
              }
            }}
            autoFocus
          />
          <input
            type="text"
            className="mf-inline-input"
            style={{ width: '6.5em', marginLeft: 4 }}
            placeholder="ふりがな"
            value={draftRt}
            onChange={(e) => setDraftRt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                setDraftBase(base);
                setDraftRt(rt);
                setEditing(false);
              }
            }}
          />
          <button type="button" className="mf-mini-btn is-primary" onClick={commit}>
            OK
          </button>
        </span>
      ) : (
        <ruby
          className="mf-ruby-rendered"
          onClick={() => setEditing(true)}
          title="クリックしてルビ（ふりがな）を編集"
        >
          {base}
          <rp>（</rp>
          <rt>{rt}</rt>
          <rp>）</rp>
        </ruby>
      )}
    </NodeViewWrapper>
  );
};

const RubyInline = Node.create({
  name: 'rubyInline',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return {
      base: {
        default: '漢字',
        parseHTML: (el) => {
          if (el.tagName === 'RUBY') {
            const clone = el.cloneNode(true) as HTMLElement;
            clone.querySelectorAll('rt, rp').forEach((n) => n.remove());
            return (clone.textContent || '').trim();
          }
          return el.getAttribute('data-base') || el.textContent || '';
        },
      },
      rt: {
        default: 'かんじ',
        parseHTML: (el) => {
          if (el.tagName === 'RUBY') {
            return Array.from(el.querySelectorAll('rt'))
              .map((r) => r.textContent || '')
              .join('')
              .trim();
          }
          return el.getAttribute('data-rt') || '';
        },
      },
      pipe: {
        default: '｜',
        parseHTML: (el) => {
          if (el.tagName === 'RUBY') return 'html';
          return el.getAttribute('data-pipe') ?? '';
        },
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-type="ruby-inline"]' }, { tag: 'ruby' }];
  },
  renderHTML({ node }) {
    const base = String(node.attrs.base || '');
    const rt = String(node.attrs.rt || '');
    const pipe = String(node.attrs.pipe ?? '');
    return [
      'span',
      { 'data-type': 'ruby-inline', 'data-base': base, 'data-rt': rt, 'data-pipe': pipe },
      base || ' ',
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(RubyInlineNodeView);
  },
});

const BoutenInlineNodeView: React.FC<NodeViewProps> = ({ node, selected, updateAttributes }) => {
  const text = String(node.attrs.text || '');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);

  useEffect(() => {
    setDraft(text);
  }, [text]);

  return (
    <NodeViewWrapper
      as="span"
      className={`mf-bouten-inline ${selected ? 'is-selected' : ''}`}
      contentEditable={false}
    >
      {editing ? (
        <span className="mf-math-inline-edit" style={{ writingMode: 'horizontal-tb' }}>
          <input
            type="text"
            className="mf-inline-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (draft.trim()) updateAttributes({ text: draft.trim() });
                setEditing(false);
              } else if (e.key === 'Escape') {
                setDraft(text);
                setEditing(false);
              }
            }}
            onBlur={() => {
              if (draft.trim()) updateAttributes({ text: draft.trim() });
              setEditing(false);
            }}
            autoFocus
          />
        </span>
      ) : (
        <em
          className="mf-bouten"
          onClick={() => setEditing(true)}
          title="クリックして傍点テキストを編集"
        >
          {text}
        </em>
      )}
    </NodeViewWrapper>
  );
};

const BoutenInline = Node.create({
  name: 'boutenInline',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return {
      text: {
        default: '強調',
        parseHTML: (el) => el.getAttribute('data-text') || el.textContent || '',
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-type="bouten-inline"]' }, { tag: 'em[data-bouten="true"]' }];
  },
  renderHTML({ node }) {
    const text = String(node.attrs.text || '');
    return ['span', { 'data-type': 'bouten-inline', 'data-text': text, class: 'mf-bouten' }, text || ' '];
  },
  addNodeView() {
    return ReactNodeViewRenderer(BoutenInlineNodeView);
  },
});

const CalloutBlock = Node.create({
  name: 'calloutBlock',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return {
      calloutType: {
        default: 'note',
        parseHTML: (el) => (el.getAttribute('data-callout') || 'note').toLowerCase(),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-callout]' }];
  },
  renderHTML({ node }) {
    const kind = String(node.attrs.calloutType || 'note').toLowerCase();
    return [
      'div',
      { 'data-callout': kind, class: `mf-callout mf-callout-${kind}` },
      0,
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(CalloutNodeView);
  },
});

const previewSelectionSyncPluginKey = new PluginKey<DecorationSet>(
  'onigiriPreviewSelectionSync'
);

const PreviewSelectionSyncExtension = Extension.create({
  name: 'onigiriPreviewSelectionSync',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: previewSelectionSyncPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, old) => {
            const next = tr.getMeta(previewSelectionSyncPluginKey) as DecorationSet | undefined;
            if (next) return next;
            return tr.docChanged ? old.map(tr.mapping, tr.doc) : old;
          },
        },
        props: {
          decorations(state) {
            return previewSelectionSyncPluginKey.getState(state) ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

/* ------------------------------ PreviewPane -------------------------------- */

export const PreviewPane = forwardRef<PreviewHandle, PreviewPaneProps>(
  (
    {
      docId,
      markdown,
      docPath,
      workspaceRoot,
      locale = 'ja',
      theme,
      settings,
      onMarkdownChange,
      onFocusPane,
      onScrollRatio,
      onCopyNotify,
      onDiagramExportNotify,
      diagramLabels,
      onImagePasteOrDrop,
      onTablePasteNotify,
      customSnippets = [],
      aiCustomButtons = [],
      runningAiCustomId = null,
      onRunAiCustomButton,
      onAiEditSelection,
      activePane,
      editorSyncLine,
      editorSelectionRange,
      onActiveBlockLinesChange,
      placeholderText,
      onRunInTerminal,
    },
    ref
  ) => {
    const hostWrapRef = useRef<HTMLDivElement | null>(null);
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const articleHostRef = useRef<HTMLDivElement | null>(null);
    const slashPopupRef = useRef<HTMLDivElement | null>(null);
    const linkPopoverRef = useRef<HTMLFormElement | null>(null);
    const pendingDropCoordsRef = useRef<{ clientX: number; clientY: number; atMs: number } | null>(
      null
    );
    const [zoomSvg, setZoomSvg] = useState<string | null>(null);
    const [activeTableState, setActiveTableState] = useState<ActivePreviewTableState | null>(null);
    const [selectionBubble, setSelectionBubble] = useState<{ top: number; left: number } | null>(
      null
    );
    const [slashPopup, setSlashPopup] = useState<InlinePopupState | null>(null);
    const [slashActiveIndex, setSlashActiveIndex] = useState(0);
    const [linkEditor, setLinkEditor] = useState<{
      x: number;
      y: number;
      from: number;
      to: number;
      text: string;
      url: string;
      hasExistingLink: boolean;
    } | null>(null);
    const [linkCtxMenu, setLinkCtxMenu] = useState<{
      x: number;
      y: number;
      href: string;
      pos: number;
    } | null>(null);

    useEffect(() => {
      if (!linkCtxMenu) return;
      const close = () => setLinkCtxMenu(null);
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setLinkCtxMenu(null);
      };
      window.addEventListener('click', close);
      window.addEventListener('blur', close);
      window.addEventListener('keydown', onKey);
      return () => {
        window.removeEventListener('click', close);
        window.removeEventListener('blur', close);
        window.removeEventListener('keydown', onKey);
      };
    }, [linkCtxMenu]);

    useEffect(() => {
      if (!linkEditor) return;
      const onDown = (e: MouseEvent) => {
        if (linkPopoverRef.current && !linkPopoverRef.current.contains(e.target as globalThis.Node)) {
          setLinkEditor(null);
        }
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setLinkEditor(null);
      };
      window.addEventListener('mousedown', onDown, true);
      window.addEventListener('keydown', onKey);
      return () => {
        window.removeEventListener('mousedown', onDown, true);
        window.removeEventListener('keydown', onKey);
      };
    }, [linkEditor]);

    useEffect(() => {
      if (!slashPopup) return;
      const onDown = (e: MouseEvent) => {
        if (slashPopupRef.current && !slashPopupRef.current.contains(e.target as globalThis.Node)) {
          setSlashPopup(null);
        }
      };
      window.addEventListener('mousedown', onDown);
      return () => window.removeEventListener('mousedown', onDown);
    }, [slashPopup]);

    useEffect(() => {
      if (!(settings.selectionBubbleMenuEnabled ?? true) && selectionBubble) {
        setSelectionBubble(null);
      }
    }, [settings.selectionBubbleMenuEnabled, selectionBubble]);

    useEffect(() => {
      if (!(settings.markdownTableBarEnabled ?? true) && activeTableState) {
        setActiveTableState(null);
      }
    }, [settings.markdownTableBarEnabled, activeTableState]);

    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const markdownRef = useRef(markdown);
    markdownRef.current = markdown;
    const slashPopupStateRef = useRef<InlinePopupState | null>(null);
    slashPopupStateRef.current = slashPopup;
    const slashKeyHandlerRef = useRef<(key: string) => boolean>(() => false);

    const slashCandidates = useMemo(
      () => buildSlashItems(locale, customSnippets),
      [locale, customSnippets]
    );
    const slashItems = useMemo(
      () => filterInlinePopupItems(slashPopup, slashCandidates, []),
      [slashPopup, slashCandidates]
    );
    const slashItemsRef = useRef<InlinePopupItem[]>(slashItems);
    slashItemsRef.current = slashItems;
    const slashActiveIndexRef = useRef(slashActiveIndex);
    slashActiveIndexRef.current = slashActiveIndex;

    const isDark = theme === 'dark' || theme === 'midnight';
    const frontmatter = useMemo(() => extractFrontmatter(markdown), [markdown]);
    const blockRanges = useMemo(() => getMarkdownBlockLineRanges(markdown), [markdown]);

    // Track frontmatter verbatim so visual edits never wipe it out
    const frontmatterBlockRef = useRef<string>('');
    frontmatterBlockRef.current = splitFrontmatter(markdown).frontmatterBlock;

    const currentDocIdRef = useRef<string>(docId);
    currentDocIdRef.current = docId;
    const lastDocIdRef = useRef<string>(docId);
    const lastEmittedMdRef = useRef<string>('');
    const lastSyncedMdRef = useRef<string>('');
    const breaksEnabledRef = useRef<boolean>(Boolean(settings.previewSingleLineBreak));
    breaksEnabledRef.current = Boolean(settings.previewSingleLineBreak);
    const editorRef = useRef<ReturnType<typeof useEditor> | null>(null);
    const suppressingUpdateRef = useRef<boolean>(false);
    const isComposingRef = useRef<boolean>(false);
    const emitTimerRef = useRef<number | null>(null);

    const blockRangesRef = useRef(blockRanges);
    blockRangesRef.current = blockRanges;

    const syncHighlightPropsRef = useRef({
      activePane,
      editorSyncLine,
      enabled: settings.activeLineSyncHighlight,
      selectionEnabled: settings.previewSelectionSyncHighlight ?? true,
      editorSelectionRange,
      markdown,
    });
    syncHighlightPropsRef.current = {
      activePane,
      editorSyncLine,
      enabled: settings.activeLineSyncHighlight,
      selectionEnabled: settings.previewSelectionSyncHighlight ?? true,
      editorSelectionRange,
      markdown,
    };

    const callbacksRef = useRef({
      onMarkdownChange,
      onFocusPane,
      onImagePasteOrDrop,
      onTablePasteNotify,
      onActiveBlockLinesChange,
      docPath,
      workspaceRoot,
    });
    callbacksRef.current = {
      onMarkdownChange,
      onFocusPane,
      onImagePasteOrDrop,
      onTablePasteNotify,
      onActiveBlockLinesChange,
      docPath,
      workspaceRoot,
    };

    const applyPreviewBlockHighlight = useCallback(() => {
      const pm = articleHostRef.current?.querySelector('.ProseMirror') as HTMLElement | null;
      if (!pm) return;
      const children = Array.from(pm.children) as HTMLElement[];
      for (const el of children) {
        if (el.classList.contains('mf-sync-target-block')) {
          el.classList.remove('mf-sync-target-block');
        }
      }
      const { activePane: pane, editorSyncLine: line, enabled } = syncHighlightPropsRef.current;
      if (!enabled || pane !== 'code' || line == null) return;
      const ranges = blockRangesRef.current;
      if (ranges.length === 0) return;

      let match = ranges.find((r) => line >= r.startLine && line <= r.endLine);
      if (!match && line >= ranges[0].startLine) {
        for (let i = ranges.length - 1; i >= 0; i--) {
          if (ranges[i].startLine <= line) {
            match = ranges[i];
            break;
          }
        }
      }
      if (match && children[match.index]) {
        children[match.index].classList.add('mf-sync-target-block');
      }
    }, []);

    const reportActiveBlockLines = useCallback((ed: { state: any; isFocused: boolean }) => {
      const $from = ed.state.selection.$from;
      if (!$from || $from.depth < 1) {
        callbacksRef.current.onActiveBlockLinesChange?.(null);
        return;
      }
      const topIdx = $from.index(0);
      const match = blockRangesRef.current[topIdx];
      callbacksRef.current.onActiveBlockLinesChange?.(
        match ? { start: match.startLine, end: match.endLine } : null
      );
    }, []);

    const emitMarkdownFromEditor = useCallback((html: string, expectedDocId: string) => {
      if (expectedDocId !== currentDocIdRef.current) return;
      const nextMd = editableHtmlToMarkdown(html, frontmatterBlockRef.current);
      const nextSyncKey = `${breaksEnabledRef.current ? '1' : '0'}:${nextMd}`;
      if (nextSyncKey === lastSyncedMdRef.current) return;
      lastEmittedMdRef.current = nextMd;
      lastSyncedMdRef.current = nextSyncKey;
      callbacksRef.current.onMarkdownChange(nextMd, expectedDocId);
    }, []);

    const openLinkEditorAtRange = useCallback(
      (ed: NonNullable<ReturnType<typeof useEditor>>, targetPos?: number) => {
        if (ed.isDestroyed) return;
        if (typeof targetPos === 'number') {
          ed.chain().focus().setTextSelection(targetPos).run();
        }
        const isActiveLink = ed.isActive('link');
        if (isActiveLink) {
          ed.chain().focus().extendMarkRange('link').run();
        }
        const { from, to } = ed.state.selection;
        const text = ed.state.doc.textBetween(from, to, ' ');
        const prevHref = String(ed.getAttributes('link').href || '');
        let x = Math.round(window.innerWidth / 2 - 160);
        let y = Math.round(window.innerHeight / 3);
        try {
          const coords = ed.view.coordsAtPos(from);
          x = Math.max(12, Math.min(window.innerWidth - 352, coords.left));
          y = Math.max(12, Math.min(window.innerHeight - 210, coords.bottom + 8));
        } catch {
          // fallback center
        }
        setSelectionBubble(null);
        setLinkEditor({
          x,
          y,
          from,
          to,
          text,
          url: prevHref || 'https://',
          hasExistingLink: isActiveLink && Boolean(prevHref),
        });
      },
      []
    );

    const syncPreviewUiStates = useCallback(
      (ed: NonNullable<ReturnType<typeof useEditor>>, checkSlash = false) => {
        if (ed.isDestroyed) return;

        // 1. Table toolbar state
        if (settingsRef.current.markdownTableBarEnabled ?? true) {
          setActiveTableState(getActivePreviewTableState(ed.state));
        } else {
          setActiveTableState(null);
        }

        // 2. Selection bubble menu state
        const sel: any = ed.state.selection;
        const isNodeSel = Boolean(sel && sel.node);
        const inCodeBlock = Boolean(sel?.$from?.parent?.type?.spec?.code);
        if (
          (settingsRef.current.selectionBubbleMenuEnabled ?? true) &&
          ed.isFocused &&
          !sel.empty &&
          !isNodeSel &&
          !inCodeBlock &&
          sel.from < sel.to &&
          ed.state.doc.textBetween(sel.from, sel.to, ' ').trim().length > 0
        ) {
          try {
            const startCoords = ed.view.coordsAtPos(sel.from);
            const endCoords = ed.view.coordsAtPos(sel.to);
            const top = Math.max(8, Math.min(startCoords.top, endCoords.top) - 42);
            const left = Math.max(
              12,
              Math.min(window.innerWidth - 240, (startCoords.left + endCoords.right) / 2 - 90)
            );
            setSelectionBubble({ top, left });
          } catch {
            setSelectionBubble(null);
          }
        } else {
          setSelectionBubble(null);
        }

        // 3. Slash command popup state
        if (checkSlash && !inCodeBlock) {
          const detected = detectPreviewSlashQuery(ed.state);
          const wrapEl = hostWrapRef.current;
          if (detected && wrapEl) {
            try {
              const coords = ed.view.coordsAtPos(detected.from);
              const wrapRect = wrapEl.getBoundingClientRect();
              const left = Math.max(
                10,
                Math.min(wrapRect.width - 330, coords.left - wrapRect.left)
              );
              const top = Math.max(
                10,
                Math.min(wrapRect.height - 280, coords.bottom - wrapRect.top + 6)
              );
              setSlashPopup((prev) => {
                if (!prev || prev.query !== detected.query) {
                  setSlashActiveIndex(0);
                }
                return {
                  kind: 'slash',
                  from: detected.from,
                  to: detected.to,
                  query: detected.query,
                  left,
                  top,
                };
              });
            } catch {
              setSlashPopup(null);
            }
          } else {
            setSlashPopup(null);
          }
        } else if (!checkSlash) {
          const detected = detectPreviewSlashQuery(ed.state);
          if (!detected && slashPopupStateRef.current) {
            setSlashPopup(null);
          }
        }
      },
      []
    );

    const editor = useEditor({
      extensions: [
        StarterKit.configure({
          codeBlock: false,
          link: {
            openOnClick: false,
            autolink: true,
          },
        }),
        TextAlignExtension,
        OnigiriCodeBlock,
        OnigiriImage.configure({
          inline: false,
          allowBase64: true,
        }),
        Table.configure({
          resizable: false,
        }),
        TableRow,
        TableHeader,
        TableCell,
        TaskList,
        TaskItem.configure({
          nested: true,
        }),
        MathBlock,
        MathInline,
        RubyInline,
        BoutenInline,
        CalloutBlock,
        PreviewSelectionSyncExtension,
        Placeholder.configure({
          placeholder: placeholderText || 'Write or edit directly here...',
        }),
      ],
      content: '',
      editorProps: {
        attributes: {
          class: 'markdown-body mf-tiptap-editor',
          spellcheck: 'false',
        },
        handleKeyDown: (_view, event) => {
          if (
            slashPopupStateRef.current &&
            (event.key === 'ArrowDown' ||
              event.key === 'ArrowUp' ||
              event.key === 'Enter' ||
              event.key === 'Tab' ||
              event.key === 'Escape')
          ) {
            if (slashKeyHandlerRef.current(event.key)) {
              event.preventDefault();
              event.stopPropagation();
              return true;
            }
          }
          return false;
        },
        handleDOMEvents: {
          focus: () => {
            callbacksRef.current.onFocusPane?.();
            return false;
          },
          blur: () => {
            window.setTimeout(() => {
              setSelectionBubble(null);
              setSlashPopup(null);
            }, 120);
            return false;
          },
          contextmenu: (view, event) => {
            const target = event.target as HTMLElement | null;
            const anchor = target?.closest('a') as HTMLAnchorElement | null;
            if (!anchor || !view.dom.contains(anchor)) return false;
            const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
            let pos = coords?.pos;
            if (typeof pos !== 'number') {
              try {
                pos = view.posAtDOM(anchor, 0);
              } catch {
                pos = view.state.selection.from;
              }
            }
            event.preventDefault();
            event.stopPropagation();
            setLinkCtxMenu({
              x: event.clientX,
              y: event.clientY,
              href: anchor.getAttribute('href') || '',
              pos,
            });
            return true;
          },
          compositionstart: () => {
            isComposingRef.current = true;
            return false;
          },
          compositionend: (view) => {
            isComposingRef.current = false;
            const scheduledDocId = currentDocIdRef.current;
            if (emitTimerRef.current) {
              window.clearTimeout(emitTimerRef.current);
              emitTimerRef.current = null;
            }
            window.setTimeout(() => {
              if (!suppressingUpdateRef.current && scheduledDocId === currentDocIdRef.current) {
                const ed = editorRef.current;
                const html = ed && !ed.isDestroyed ? ed.getHTML() : view.dom.innerHTML;
                emitMarkdownFromEditor(html, scheduledDocId);
              }
            }, 0);
            return false;
          },
          paste: (view, event) => {
            const items = Array.from(event.clipboardData?.items || []);
            const imgItem = items.find((it) => it.type.startsWith('image/'));
            if (imgItem && callbacksRef.current.onImagePasteOrDrop) {
              const file = imgItem.getAsFile();
              if (file) {
                event.preventDefault();
                callbacksRef.current.onImagePasteOrDrop(file);
                return true;
              }
            }

            // TSV / CSV spreadsheet paste -> auto TipTap GFM table
            const inCodeBlock = Boolean(view.state.selection.$from.parent.type.spec.code);
            const inExistingTable = Boolean(getActivePreviewTableState(view.state));
            const plain = event.clipboardData?.getData('text/plain') || '';
            if (!inCodeBlock && !inExistingTable && plain) {
              const tableNodeJson = delimitedTextToTipTapTableNode(plain);
              if (tableNodeJson && editorRef.current && !editorRef.current.isDestroyed) {
                event.preventDefault();
                editorRef.current.chain().focus().insertContent(tableNodeJson).run();
                callbacksRef.current.onTablePasteNotify?.();
                return true;
              }
            }
            return false;
          },
          drop: (view, event) => {
            const rawEntry = event.dataTransfer?.getData('application/x-onigiri-workspace-entry');
            if (rawEntry) {
              try {
                const entry = JSON.parse(rawEntry) as {
                  path: string;
                  name: string;
                  relPath?: string;
                  isDir?: boolean;
                };
                if (entry && entry.path && entry.name && !entry.isDir) {
                  event.preventDefault();
                  event.stopPropagation();
                  const { docPath: curDocPath, workspaceRoot: curWsRoot } = callbacksRef.current;
                  let rel: string;
                  if (curDocPath && curDocPath.trim()) {
                    rel = computeRelativePath(curDocPath, true, entry.path);
                  } else if (curWsRoot && curWsRoot.trim()) {
                    rel = computeRelativePath(curWsRoot, false, entry.path);
                  } else if (entry.relPath) {
                    const cleaned = normalizeLocalMarkdownPath(entry.relPath).replace(/^\/+/, '');
                    rel = cleaned.startsWith('./') ? cleaned : `./${cleaned}`;
                  } else {
                    rel = normalizeLocalMarkdownPath(entry.path);
                  }
                  const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
                  const insertPos = coords?.pos ?? view.state.selection.from;
                  if (/\.(png|jpe?g|gif|webp|bmp|ico|avif|svg)$/i.test(entry.name)) {
                    const imageType = view.state.schema.nodes.image;
                    if (imageType) {
                      const alt = entry.name.replace(/\.[^.]+$/, '') || 'image';
                      const node = imageType.create({ src: rel, alt });
                      view.dispatch(view.state.tr.insert(insertPos, node));
                      view.focus();
                      return true;
                    }
                  }
                  const linkMark = view.state.schema.marks.link;
                  if (linkMark) {
                    const tr = view.state.tr.insertText(entry.name, insertPos);
                    tr.addMark(insertPos, insertPos + entry.name.length, linkMark.create({ href: rel }));
                    view.dispatch(tr);
                    view.focus();
                    return true;
                  }
                }
              } catch {
                // ignore invalid drag payload
              }
            }
            const files = Array.from(event.dataTransfer?.files || []);
            const imgFile = files.find(
              (f) =>
                f.type.startsWith('image/') ||
                /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i.test(f.name)
            );
            if (imgFile && callbacksRef.current.onImagePasteOrDrop) {
              event.preventDefault();
              pendingDropCoordsRef.current = {
                clientX: event.clientX,
                clientY: event.clientY,
                atMs: Date.now(),
              };
              callbacksRef.current.onImagePasteOrDrop(imgFile);
              return true;
            }
            return false;
          },
        },
      },
      onSelectionUpdate: ({ editor: ed }) => {
        if (suppressingUpdateRef.current) return;
        reportActiveBlockLines(ed);
        syncPreviewUiStates(ed, false);
      },
      onUpdate: ({ editor: ed }) => {
        if (suppressingUpdateRef.current || isComposingRef.current) return;
        reportActiveBlockLines(ed);
        syncPreviewUiStates(ed, true);
        const scheduledDocId = currentDocIdRef.current;
        if (emitTimerRef.current) window.clearTimeout(emitTimerRef.current);
        emitTimerRef.current = window.setTimeout(() => {
          emitTimerRef.current = null;
          if (!suppressingUpdateRef.current && scheduledDocId === currentDocIdRef.current) {
            emitMarkdownFromEditor(ed.getHTML(), scheduledDocId);
          }
        }, 70);
      },
    });
    editorRef.current = editor;

    const applyPreviewSelectionHighlight = useCallback(
      (edInstance: ReturnType<typeof useEditor>) => {
        if (!edInstance || edInstance.isDestroyed) return;
        const {
          activePane: pane,
          selectionEnabled,
          editorSelectionRange: selRange,
          markdown: md,
        } = syncHighlightPropsRef.current;

        let decoSet = DecorationSet.empty;
        if (pane === 'code' && selectionEnabled && selRange && selRange.from < selRange.to) {
          const ranges = computePreviewSelectionDecorations(
            md,
            selRange,
            blockRangesRef.current,
            edInstance.state.doc
          );
          if (ranges.length > 0) {
            const decos = ranges.map((r) =>
              Decoration.inline(r.from, r.to, { class: 'mf-sync-selection-highlight' })
            );
            decoSet = DecorationSet.create(edInstance.state.doc, decos);
          }
        }
        try {
          const currentDeco = previewSelectionSyncPluginKey.getState(edInstance.state);
          if (decoSet === DecorationSet.empty && (!currentDeco || currentDeco === DecorationSet.empty)) {
            return;
          }
          edInstance.view.dispatch(
            edInstance.state.tr.setMeta(previewSelectionSyncPluginKey, decoSet)
          );
        } catch {
          // ignore if view is not yet mounted
        }
      },
      []
    );

    // Apply preview active-block highlight whenever code editor line or markdown changes
    useEffect(() => {
      applyPreviewBlockHighlight();
    }, [editor, activePane, editorSyncLine, blockRanges, settings.activeLineSyncHighlight, applyPreviewBlockHighlight]);

    // Apply preview inline selection highlight whenever editor selection or markdown changes
    useEffect(() => {
      applyPreviewSelectionHighlight(editor);
    }, [
      editor,
      activePane,
      editorSelectionRange,
      markdown,
      blockRanges,
      settings.previewSelectionSyncHighlight,
      applyPreviewSelectionHighlight,
    ]);

    // Clear pending visual update timer on unmount
    useEffect(() => {
      return () => {
        if (emitTimerRef.current) {
          window.clearTimeout(emitTimerRef.current);
          emitTimerRef.current = null;
        }
      };
    }, []);

    // Sync external Markdown -> TipTap visual editor when markdown originates outside TipTap
    useEffect(() => {
      if (!editor) return;
      const docSwitched = lastDocIdRef.current !== docId;
      if (docSwitched) {
        lastDocIdRef.current = docId;
        lastEmittedMdRef.current = '';
        lastSyncedMdRef.current = '';
        isComposingRef.current = false;
        suppressingUpdateRef.current = true;
        if (emitTimerRef.current) {
          window.clearTimeout(emitTimerRef.current);
          emitTimerRef.current = null;
        }
      }

      const breaksEnabled = Boolean(settings.previewSingleLineBreak);
      const syncKey = `${breaksEnabled ? '1' : '0'}:${markdown}`;

      if (!docSwitched && syncKey === lastSyncedMdRef.current) {
        return;
      }
      if (!docSwitched && (isComposingRef.current || emitTimerRef.current !== null)) {
        return;
      }

      let cancelled = false;
      const targetDocId = docId;
      const delay = docSwitched || lastSyncedMdRef.current === '' ? 0 : 95;

      const timer = window.setTimeout(async () => {
        try {
          const { body } = splitFrontmatter(markdown);
          const html = await renderMarkdownToEditableHtml(body, { breaks: breaksEnabled });
          if (cancelled || !editor || editor.isDestroyed || targetDocId !== currentDocIdRef.current) {
            return;
          }
          // If the user is actively composing IME or has pending visual edits in preview, defer sync
          if (!docSwitched && (isComposingRef.current || emitTimerRef.current !== null)) {
            return;
          }

          suppressingUpdateRef.current = true;
          editor.commands.setContent(html, { emitUpdate: false });
          lastSyncedMdRef.current = syncKey;
          if (docSwitched && scrollRef.current) {
            scrollRef.current.scrollTop = 0;
          }
          window.setTimeout(() => {
            if (targetDocId === currentDocIdRef.current) {
              suppressingUpdateRef.current = false;
              applyPreviewBlockHighlight();
              applyPreviewSelectionHighlight(editor);
            }
          }, 0);
        } catch (err) {
          suppressingUpdateRef.current = false;
          console.error('Editable preview sync error:', err);
        }
      }, delay);

      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }, [editor, docId, markdown, settings.previewSingleLineBreak, applyPreviewBlockHighlight]);

    const isVertical =
      settings.novelToolsEnabled !== false && Boolean(settings.verticalWritingMode);

    const handleScroll = () => {
      setSelectionBubble((prev) => (prev ? null : prev));
      const el = scrollRef.current;
      if (!el) return;
      if (isVertical) {
        const max = el.scrollWidth - el.clientWidth;
        const ratio =
          max > 0
            ? el.scrollLeft <= 0
              ? Math.min(1, Math.abs(el.scrollLeft) / max)
              : Math.min(1, (max - el.scrollLeft) / max)
            : 0;
        onScrollRatio?.(ratio);
        return;
      }
      const max = el.scrollHeight - el.clientHeight;
      const ratio = max > 0 ? el.scrollTop / max : 0;
      onScrollRatio?.(ratio);
    };

    const handleWheel = useCallback(
      (e: React.WheelEvent<HTMLDivElement>) => {
        if (!isVertical) return;
        const el = scrollRef.current;
        if (!el) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
          el.scrollLeft -= e.deltaY;
        }
      },
      [isVertical]
    );

    const handlePreviewTableOp = useCallback(
      (op: TableEditOperation) => {
        if (!editor || editor.isDestroyed || !activeTableState) return;
        const chain = editor.chain().focus();
        switch (op) {
          case 'addRowAbove':
            if (activeTableState.isHeaderRow) {
              chain.addRowAfter().run();
            } else {
              chain.addRowBefore().run();
            }
            break;
          case 'addRowBelow':
            chain.addRowAfter().run();
            break;
          case 'deleteRow':
            if (!activeTableState.isHeaderRow && activeTableState.rowCount > 1) {
              chain.deleteRow().run();
            }
            break;
          case 'addColLeft':
            chain.addColumnBefore().run();
            break;
          case 'addColRight':
            chain.addColumnAfter().run();
            break;
          case 'deleteCol':
            if (activeTableState.colCount > 1) {
              chain.deleteColumn().run();
            }
            break;
          case 'deleteTable':
            chain.deleteTable().run();
            break;
          case 'alignLeft':
          case 'alignCenter':
          case 'alignRight': {
            const align =
              op === 'alignLeft' ? 'left' : op === 'alignCenter' ? 'center' : 'right';
            chain
              .command(({ tr }) =>
                applyPreviewTableColumnAlignment(
                  tr,
                  activeTableState.tablePos,
                  activeTableState.tableNode,
                  activeTableState.colIndex,
                  align
                )
              )
              .run();
            break;
          }
          case 'sortAsc':
          case 'sortDesc':
            chain
              .command(({ tr }) =>
                sortPreviewTableRows(
                  tr,
                  activeTableState.tablePos,
                  activeTableState.tableNode,
                  activeTableState.colIndex,
                  op === 'sortAsc' ? 1 : -1
                )
              )
              .run();
            break;
          case 'format':
            emitMarkdownFromEditor(editor.getHTML(), currentDocIdRef.current);
            break;
        }
      },
      [activeTableState, editor, emitMarkdownFromEditor]
    );

    const applySlashPopupItem = useCallback(
      (entry: InlinePopupItem) => {
        const popup = slashPopupStateRef.current;
        if (!editor || editor.isDestroyed || !popup || entry.kind !== 'slash') return;
        setSlashPopup(null);
        editor.chain().focus().deleteRange({ from: popup.from, to: popup.to }).run();

        if (entry.item.action === 'toc') {
          const curMd = editableHtmlToMarkdown(editor.getHTML(), frontmatterBlockRef.current);
          const { nextMarkdown } = upsertTocInMarkdown(curMd, frontmatterBlockRef.current.length);
          if (nextMarkdown !== curMd) {
            lastSyncedMdRef.current = '';
            callbacksRef.current.onMarkdownChange(nextMarkdown, currentDocIdRef.current);
          }
          return;
        }

        if (entry.item.isCustom && entry.item.insertText) {
          const snippetText = entry.item.insertText;
          void renderMarkdownToEditableHtml(snippetText, {
            breaks: breaksEnabledRef.current,
          }).then((html) => {
            if (!editor || editor.isDestroyed) return;
            editor.chain().focus().insertContent(html).run();
          });
          return;
        }

        const chain = editor.chain().focus();
        switch (entry.item.id) {
          case 'h1':
            chain.toggleHeading({ level: 1 }).run();
            break;
          case 'h2':
            chain.toggleHeading({ level: 2 }).run();
            break;
          case 'h3':
            chain.toggleHeading({ level: 3 }).run();
            break;
          case 'todo':
            chain.toggleTaskList().run();
            break;
          case 'table':
            chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
            break;
          case 'code':
            chain.toggleNode('codeBlock', 'paragraph', { language: 'typescript' }).run();
            break;
          case 'mermaid':
            chain
              .insertContent({
                type: 'codeBlock',
                attrs: { language: 'mermaid' },
                content: [
                  { type: 'text', text: 'flowchart TD\n  Start["Start"] --> End["Done"]' },
                ],
              })
              .run();
            break;
          case 'math':
            chain
              .insertContent({
                type: 'mathBlock',
                attrs: { latex: '\\sum_{i=1}^{n} x_i' },
              })
              .run();
            break;
          case 'callout':
            chain
              .insertContent({
                type: 'calloutBlock',
                attrs: { calloutType: 'note' },
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Important note here.' }],
                  },
                ],
              })
              .run();
            break;
          default:
            if (entry.item.insertText) {
              chain.insertContent(entry.item.insertText).run();
            }
            break;
        }
      },
      [editor]
    );

    slashKeyHandlerRef.current = (key: string) => {
      const items = slashItemsRef.current;
      if (key === 'Escape') {
        setSlashPopup(null);
        return true;
      }
      if (!items.length) return false;
      if (key === 'ArrowDown') {
        setSlashActiveIndex((idx) => (idx + 1) % items.length);
        return true;
      }
      if (key === 'ArrowUp') {
        setSlashActiveIndex((idx) => (idx - 1 + items.length) % items.length);
        return true;
      }
      if (key === 'Enter' || key === 'Tab') {
        const picked = items[slashActiveIndexRef.current] ?? items[0];
        if (picked) {
          applySlashPopupItem(picked);
          return true;
        }
      }
      return false;
    };

    const handleApplyLinkEditor = useCallback(
      (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!editor || editor.isDestroyed || !linkEditor) return;
        const trimmedUrl = linkEditor.url.trim();
        const trimmedText = linkEditor.text.trim();
        if (!trimmedUrl || trimmedUrl === 'https://' || trimmedUrl === 'http://') {
          if (linkEditor.hasExistingLink) {
            editor
              .chain()
              .focus()
              .setTextSelection({ from: linkEditor.from, to: linkEditor.to })
              .unsetLink()
              .run();
          }
          setLinkEditor(null);
          return;
        }

        const label = trimmedText || trimmedUrl;
        const currentText = editor.state.doc.textBetween(linkEditor.from, linkEditor.to, ' ');
        if (linkEditor.from < linkEditor.to && label === currentText) {
          editor
            .chain()
            .focus()
            .setTextSelection({ from: linkEditor.from, to: linkEditor.to })
            .setLink({ href: trimmedUrl })
            .run();
        } else {
          editor
            .chain()
            .focus()
            .setTextSelection({ from: linkEditor.from, to: linkEditor.to })
            .insertContent({
              type: 'text',
              text: label,
              marks: [{ type: 'link', attrs: { href: trimmedUrl } }],
            })
            .run();
        }
        setLinkEditor(null);
      },
      [editor, linkEditor]
    );

    const handlePreviewBubbleFormat = useCallback(
      (action: 'bold' | 'italic' | 'strike' | 'code' | 'link') => {
        if (!editor || editor.isDestroyed) return;
        const chain = editor.chain().focus();
        switch (action) {
          case 'bold':
            chain.toggleBold().run();
            break;
          case 'italic':
            chain.toggleItalic().run();
            break;
          case 'strike':
            chain.toggleStrike().run();
            break;
          case 'code':
            chain.toggleCode().run();
            break;
          case 'link':
            openLinkEditorAtRange(editor);
            break;
        }
      },
      [editor, openLinkEditorAtRange]
    );

    useImperativeHandle(
      ref,
      () => ({
        getScrollRatio: () => {
          const el = scrollRef.current;
          if (!el) return 0;
          if (isVertical) {
            const max = el.scrollWidth - el.clientWidth;
            if (max <= 0) return 0;
            return el.scrollLeft <= 0
              ? Math.min(1, Math.abs(el.scrollLeft) / max)
              : Math.min(1, (max - el.scrollLeft) / max);
          }
          const max = el.scrollHeight - el.clientHeight;
          return max > 0 ? el.scrollTop / max : 0;
        },
        setScrollRatio: (ratio: number) => {
          const el = scrollRef.current;
          if (!el) return;
          if (isVertical) {
            const max = el.scrollWidth - el.clientWidth;
            if (max > 0) {
              el.scrollLeft = -(ratio * max);
            }
            return;
          }
          const max = el.scrollHeight - el.clientHeight;
          if (max > 0) {
            el.scrollTop = ratio * max;
          }
        },
        scrollToHeading: (headingId: string) => {
          const host = articleHostRef.current;
          if (!host) return;
          const byId = host.querySelector(`#${CSS.escape(headingId)}`);
          if (byId) {
            byId.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
          }
          const slugPrefix = headingId.replace(/-L\d+$/, '');
          const headings = Array.from(host.querySelectorAll('h1,h2,h3,h4,h5,h6'));
          const found = headings.find((el) => {
            const slug = (el.textContent || '')
              .toLowerCase()
              .replace(/[^\p{L}\p{N}\s-]/gu, '')
              .trim()
              .replace(/\s+/g, '-');
            return slug === slugPrefix;
          });
          found?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
        getRenderedElement: () =>
          articleHostRef.current?.querySelector('.ProseMirror') as HTMLElement | null,
        focus: () => {
          editor?.commands.focus();
        },
        isFocused: () => Boolean(editor?.isFocused),
        insertImage: (
          src: string,
          alt = '',
          options?: ImageInsertOptions,
          dropCoords?: { clientX: number; clientY: number }
        ) => {
          if (!editor || editor.isDestroyed) return;
          const attrs: Record<string, unknown> = { src, alt };
          if (options?.width) attrs.width = options.width;
          if (options?.align) attrs.align = options.align;

          const pending = pendingDropCoordsRef.current;
          pendingDropCoordsRef.current = null;
          const effectiveCoords =
            dropCoords || (pending && Date.now() - pending.atMs < 5000 ? pending : null);

          if (effectiveCoords) {
            try {
              const hit = editor.view.posAtCoords({
                left: effectiveCoords.clientX,
                top: effectiveCoords.clientY,
              });
              if (hit && typeof hit.pos === 'number') {
                editor.chain().focus().setTextSelection(hit.pos).setImage(attrs as any).run();
                return;
              }
            } catch {
              // fallback to current selection
            }
          }
          editor.chain().focus().setImage(attrs as any).run();
        },
        getSelectedText: () => {
          if (!editor || editor.isDestroyed) return '';
          const { from, to } = editor.state.selection;
          if (from >= to) return '';
          return editor.state.doc.textBetween(from, to, '\n');
        },
        replaceSelectionText: (text: string) => {
          if (!editor || editor.isDestroyed) return;
          editor.chain().focus().insertContent(text).run();
        },
        applyFormat: (action: string) => {
          if (!editor) return;
          const chain = editor.chain().focus();
          switch (action) {
            case 'undo':
              chain.undo().run();
              break;
            case 'redo':
              chain.redo().run();
              break;
            case 'selectAll':
              chain.selectAll().run();
              break;
            case 'copy': {
              const { from, to } = editor.state.selection;
              if (from < to) {
                editor.commands.focus();
                let copied = false;
                try {
                  copied = document.execCommand('copy');
                } catch {
                  copied = false;
                }
                if (!copied) {
                  const selectedText = editor.state.doc.textBetween(from, to, '\n');
                  void writeClipboardText(selectedText);
                }
              }
              break;
            }
            case 'paste':
              void readClipboardText().then((clip) => {
                if (!editor || editor.isDestroyed || clip === null) return;
                const normalized = clip.replace(/\r\n?/g, '\n');
                if (!normalized) {
                  editor.commands.focus();
                  return;
                }
                const lines = normalized.split('\n');
                if (lines.length === 1) {
                  editor
                    .chain()
                    .focus()
                    .command(({ tr, state }) => {
                      tr.insertText(normalized, state.selection.from, state.selection.to);
                      return true;
                    })
                    .run();
                } else {
                  editor
                    .chain()
                    .focus()
                    .insertContent(
                      lines.map((line) => ({
                        type: 'paragraph',
                        content: line ? [{ type: 'text', text: line }] : [],
                      }))
                    )
                    .run();
                }
              });
              break;
            case 'h1':
              chain.toggleHeading({ level: 1 }).run();
              break;
            case 'h2':
              chain.toggleHeading({ level: 2 }).run();
              break;
            case 'h3':
              chain.toggleHeading({ level: 3 }).run();
              break;
            case 'bold':
              chain.toggleBold().run();
              break;
            case 'italic':
              chain.toggleItalic().run();
              break;
            case 'strike':
              chain.toggleStrike().run();
              break;
            case 'code':
              chain.toggleCode().run();
              break;
            case 'codeblock':
              chain.toggleNode('codeBlock', 'paragraph', { language: 'typescript' }).run();
              break;
            case 'link':
              openLinkEditorAtRange(editor);
              break;
            case 'ul':
              chain.toggleBulletList().run();
              break;
            case 'ol':
              chain.toggleOrderedList().run();
              break;
            case 'task':
              chain.toggleTaskList().run();
              break;
            case 'quote':
              chain.toggleBlockquote().run();
              break;
            case 'table':
              chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
              break;
            case 'hr':
              chain.setHorizontalRule().run();
              break;
            case 'alignStart':
            case 'alignCenter':
            case 'alignEnd':
            case 'alignJustify': {
              const nextAlign =
                action === 'alignCenter'
                  ? 'center'
                  : action === 'alignEnd'
                    ? 'end'
                    : action === 'alignJustify'
                      ? 'justify'
                      : null;
              editor
                .chain()
                .focus()
                .command(({ tr, state }) => {
                  const { from, to } = state.selection;
                  let changed = false;
                  state.doc.nodesBetween(from, to, (node, pos) => {
                    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
                      tr.setNodeMarkup(pos, undefined, {
                        ...node.attrs,
                        textAlign: nextAlign,
                      });
                      changed = true;
                      return false;
                    }
                    return true;
                  });
                  return changed;
                })
                .run();
              break;
            }
            case 'math':
              chain.insertContent({ type: 'mathBlock', attrs: { latex: 'E = mc^2' } }).run();
              break;
            case 'mermaid':
              chain
                .insertContent({
                  type: 'codeBlock',
                  attrs: { language: 'mermaid' },
                  content: [{ type: 'text', text: 'flowchart LR\n  A[Input] --> B[Process] --> C[Output]' }],
                })
                .run();
              break;
            case 'callout':
              chain
                .insertContent({
                  type: 'calloutBlock',
                  attrs: { calloutType: 'note' },
                  content: [
                    {
                      type: 'paragraph',
                      content: [{ type: 'text', text: 'Important note here.' }],
                    },
                  ],
                })
                .run();
              break;
            case 'ruby': {
              const { from, to } = editor.state.selection;
              const selectedText = from < to ? editor.state.doc.textBetween(from, to, '') : '';
              chain
                .insertContent({
                  type: 'rubyInline',
                  attrs: {
                    base: selectedText || '漢字',
                    rt: 'ふりがな',
                    pipe: '｜',
                  },
                })
                .run();
              break;
            }
            case 'bouten': {
              const { from, to } = editor.state.selection;
              const selectedText = from < to ? editor.state.doc.textBetween(from, to, '') : '';
              chain
                .insertContent({
                  type: 'boutenInline',
                  attrs: {
                    text: selectedText || '強調',
                  },
                })
                .run();
              break;
            }
            case 'dialogue': {
              const { from, to } = editor.state.selection;
              const selectedText = from < to ? editor.state.doc.textBetween(from, to, '') : '';
              chain.insertContent(`「${selectedText}」`).run();
              break;
            }
          }
        },
      }),
      [editor, isVertical, openLinkEditorAtRange]
    );

    const resolvedDiagramLabels = useMemo(
      () =>
        diagramLabels || {
          saveSvg: 'Save SVG',
          savePng: 'Save PNG',
          copyLatex: 'Copy LaTeX',
        },
      [diagramLabels]
    );

    const runtimeValue = useMemo<RuntimeCtxValue>(
      () => ({
        baseDir: docPath || workspaceRoot || undefined,
        isDark,
        onCopyNotify,
        onDiagramExportNotify,
        diagramLabels: resolvedDiagramLabels,
        onZoomSvg: setZoomSvg,
        onRunInTerminal,
      }),
      [
        docPath,
        workspaceRoot,
        isDark,
        onCopyNotify,
        onDiagramExportNotify,
        resolvedDiagramLabels,
        onRunInTerminal,
      ]
    );

    const fmEntries = frontmatter.data ? Object.entries(frontmatter.data) : [];
    const zoomScale = Math.max(25, Math.min(400, settings.editorZoom ?? 100)) / 100;

    return (
      <PreviewRuntimeContext.Provider value={runtimeValue}>
        <div ref={hostWrapRef} className="preview-host-wrap">
          {(settings.markdownTableBarEnabled ?? true) && activeTableState && (
            <MarkdownTableBar
              locale={locale}
              currentAlignment={activeTableState.currentAlignment}
              rowCount={activeTableState.rowCount}
              colCount={activeTableState.colCount}
              canDeleteRow={!activeTableState.isHeaderRow && activeTableState.rowCount > 1}
              canDeleteCol={activeTableState.colCount > 1}
              onOp={handlePreviewTableOp}
            />
          )}

          <div
            ref={scrollRef}
            onScroll={handleScroll}
            onWheel={handleWheel}
            className={`preview-scroller preview-theme-${settings.previewTheme}${isVertical ? ' is-vertical-writing' : ''}`}
          >
            {settings.customCss ? <style>{settings.customCss}</style> : null}
            <div
              className="preview-inner"
              style={
                {
                  maxWidth: isVertical ? 'none' : `${Math.round(settings.previewWidth * zoomScale)}px`,
                  '--preview-zoom': String(zoomScale),
                } as React.CSSProperties
              }
            >
              {settings.showFrontmatterCard && fmEntries.length > 0 && (
                <div className="mf-frontmatter-card">
                  <div className="mf-fm-grid">
                    {fmEntries.map(([k, v]) => (
                      <div key={k} className="mf-fm-row">
                        <span className="mf-fm-key">{k}</span>
                        <span className="mf-fm-val">
                          {Array.isArray(v)
                            ? v.map((item, idx) => (
                                <span key={idx} className="mf-fm-tag">
                                  {String(item)}
                                </span>
                              ))
                            : String(v ?? '')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div ref={articleHostRef} className="mf-editable-preview-host">
                <EditorContent editor={editor} />
              </div>
            </div>

            {selectionBubble && (
              <SelectionBubbleMenu
                top={selectionBubble.top}
                left={selectionBubble.left}
                locale={locale}
                isMarkdown={true}
                aiCustomButtons={aiCustomButtons}
                runningAiCustomId={runningAiCustomId}
                onFormat={handlePreviewBubbleFormat}
                onInlineAiEdit={onAiEditSelection}
                onRunAiCustomButton={onRunAiCustomButton}
              />
            )}

            {linkEditor && (
              <form
                ref={linkPopoverRef}
                className="mf-link-editor-popover"
                style={{ left: linkEditor.x, top: linkEditor.y }}
                onSubmit={handleApplyLinkEditor}
                onClick={(e) => e.stopPropagation()}
              >
                <label className="mf-link-editor-field">
                  <span>{locale === 'ja' ? '表示テキスト' : 'Link Text'}</span>
                  <input
                    type="text"
                    value={linkEditor.text}
                    onChange={(e) =>
                      setLinkEditor((prev) => (prev ? { ...prev, text: e.target.value } : null))
                    }
                    placeholder={locale === 'ja' ? '表示テキスト（任意）' : 'Link text (optional)'}
                  />
                </label>
                <label className="mf-link-editor-field">
                  <span>URL</span>
                  <input
                    type="text"
                    autoFocus
                    value={linkEditor.url}
                    onChange={(e) =>
                      setLinkEditor((prev) => (prev ? { ...prev, url: e.target.value } : null))
                    }
                    placeholder="https://example.com"
                  />
                </label>
                <div className="mf-link-editor-actions">
                  {linkEditor.hasExistingLink && (
                    <button
                      type="button"
                      className="secondary-btn sm"
                      onClick={() => {
                        if (editor && !editor.isDestroyed) {
                          editor
                            .chain()
                            .focus()
                            .setTextSelection({ from: linkEditor.from, to: linkEditor.to })
                            .unsetLink()
                            .run();
                        }
                        setLinkEditor(null);
                      }}
                    >
                      {locale === 'ja' ? '解除' : 'Unlink'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary-btn sm"
                    onClick={() => setLinkEditor(null)}
                  >
                    {locale === 'ja' ? 'キャンセル' : 'Cancel'}
                  </button>
                  <button type="submit" className="primary-btn sm">
                    {locale === 'ja' ? '適用' : 'Apply'}
                  </button>
                </div>
              </form>
            )}

            {linkCtxMenu && (
              <div
                className="diagram-context-menu"
                style={{ left: linkCtxMenu.x, top: linkCtxMenu.y }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    const targetPos = linkCtxMenu.pos;
                    setLinkCtxMenu(null);
                    if (!editor) return;
                    openLinkEditorAtRange(editor, targetPos);
                  }}
                >
                  {locale === 'ja' ? 'URLを編集...' : 'Edit Link URL...'}
                </button>
                {linkCtxMenu.href && (
                  <button
                    type="button"
                    onClick={() => {
                      const href = linkCtxMenu.href;
                      setLinkCtxMenu(null);
                      void openInExternalBrowser(href);
                    }}
                  >
                    {locale === 'ja' ? 'リンクをブラウザで開く' : 'Open Link in Browser'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const targetPos = linkCtxMenu.pos;
                    setLinkCtxMenu(null);
                    if (!editor) return;
                    editor
                      .chain()
                      .focus()
                      .setTextSelection(targetPos)
                      .extendMarkRange('link')
                      .unsetLink()
                      .run();
                  }}
                >
                  {locale === 'ja' ? 'リンクを解除（テキストに戻す）' : 'Remove Link'}
                </button>
                {linkCtxMenu.href && (
                  <button
                    type="button"
                    onClick={() => {
                      const href = linkCtxMenu.href;
                      setLinkCtxMenu(null);
                      void writeClipboardText(href);
                    }}
                  >
                    {locale === 'ja' ? 'URLをコピー' : 'Copy Link URL'}
                  </button>
                )}
              </div>
            )}

            {zoomSvg && (
              <div className="modal-backdrop" onClick={() => setZoomSvg(null)}>
                <div className="mermaid-zoom-modal" onClick={(e) => e.stopPropagation()}>
                  <div className="mermaid-zoom-actions">
                    <button
                      type="button"
                      className="secondary-btn sm"
                      onClick={async () => {
                        try {
                          const ok = await saveSvgFile(zoomSvg, 'mermaid-diagram.svg');
                          if (ok) onDiagramExportNotify?.('saved-svg');
                        } catch {
                          onDiagramExportNotify?.('error');
                        }
                      }}
                    >
                      {resolvedDiagramLabels.saveSvg}
                    </button>
                    <button
                      type="button"
                      className="secondary-btn sm"
                      onClick={async () => {
                        try {
                          const ok = await saveSvgAsPngFile(zoomSvg, 'mermaid-diagram.png', {
                            backgroundColor: isDark ? '#14171c' : '#ffffff',
                          });
                          if (ok) onDiagramExportNotify?.('saved-png');
                        } catch {
                          onDiagramExportNotify?.('error');
                        }
                      }}
                    >
                      {resolvedDiagramLabels.savePng}
                    </button>
                    <button
                      type="button"
                      className="modal-close-btn"
                      onClick={() => setZoomSvg(null)}
                    >
                      ✕
                    </button>
                  </div>
                  <div
                    className="mermaid-zoom-svg"
                    dangerouslySetInnerHTML={{ __html: zoomSvg }}
                  />
                </div>
              </div>
            )}
          </div>

          <EditorInlinePopup
            popup={slashPopup}
            items={slashItems}
            activeIndex={slashActiveIndex}
            locale={locale}
            popupRef={slashPopupRef}
            onHoverIndex={setSlashActiveIndex}
            onSelectItem={applySlashPopupItem}
          />
        </div>
      </PreviewRuntimeContext.Provider>
    );
  }
);

PreviewPane.displayName = 'PreviewPane';
