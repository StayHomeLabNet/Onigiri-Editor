import { useCallback } from 'react';
import type React from 'react';
import type { EditorHandle } from '../components/EditorPane';
import type { DiagramExportNotifyKind } from '../components/PreviewPane';
import type { Translations } from '../i18n/types';
import type { DocumentTab, EditorSettings, Locale, ThemeId } from '../types';
import { inlineLocalImagesInHtml } from '../utils/exportHelpers';
import {
  buildExportPageCss,
  buildExportPrintStyleSheet,
  DEFAULT_EXPORT_PAGE_SETTINGS,
  resolveExportMarginsMm,
  resolvePrintMeasurementUnit,
} from '../utils/exportPresets';
import { exportStandaloneHtml, htmlToMarkdown, renderMarkdownToHtml } from '../utils/markdown';
import {
  saveBinaryExportFile,
  saveExportFile,
  printCurrentWindow,
  writeClipboardText,
} from '../utils/platform';
import { buildRichClipboardPayload } from '../utils/richTextCopy';

interface UseExportActionsParams {
  t: Translations;
  locale: Locale;
  theme: ThemeId;
  activeTab: DocumentTab;
  sideTab: DocumentTab | null;
  workspaceRoot: string | null;
  settings: EditorSettings;
  effectiveSettings: EditorSettings;
  editorRef: React.MutableRefObject<EditorHandle | null>;
  isSideEditorActive: () => boolean;
  getActiveEditorTarget: () => EditorHandle | null;
  runWithHiddenNativeBrowser: <T>(fn: () => Promise<T>) => Promise<T>;
  setPrintMode: React.Dispatch<React.SetStateAction<'preview' | 'source'>>;
  notify: (msg: string) => void;
  formatErrorMessage: (err: unknown) => string;
}

export function useExportActions({
  t,
  locale,
  theme,
  activeTab,
  sideTab,
  workspaceRoot,
  settings,
  effectiveSettings,
  editorRef,
  isSideEditorActive,
  getActiveEditorTarget,
  runWithHiddenNativeBrowser,
  setPrintMode,
  notify,
  formatErrorMessage,
}: UseExportActionsParams) {
  const handleCopyRichText = useCallback(async () => {
    const ed = getActiveEditorTarget();
    const selected = ed?.getSelectedText() || '';
    const targetTab = isSideEditorActive() && sideTab ? sideTab : activeTab;
    const sourceMd = selected.trim() ? selected : targetTab.content;
    const { html, plain } = await buildRichClipboardPayload(sourceMd);
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([plain], { type: 'text/plain' }),
          }),
        ]);
      } else {
        await writeClipboardText(plain);
      }
      notify(t.toasts.copiedRichText);
    } catch {
      await writeClipboardText(plain);
      notify(t.toasts.copiedRichText);
    }
  }, [
    activeTab,
    sideTab,
    isSideEditorActive,
    getActiveEditorTarget,
    notify,
    t.toasts.copiedRichText,
  ]);

  const handleCopyHtml = useCallback(async () => {
    const htmlStr = await renderMarkdownToHtml(activeTab.content, {
      breaks: Boolean(effectiveSettings.previewSingleLineBreak),
    });
    await navigator.clipboard.writeText(htmlStr);
    notify(t.toasts.copiedHtml);
  }, [activeTab.content, effectiveSettings.previewSingleLineBreak, notify, t.toasts.copiedHtml]);

  const handlePasteHtmlAsMd = useCallback(async () => {
    try {
      if (navigator.clipboard.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          if (item.types.includes('text/html')) {
            const blob = await item.getType('text/html');
            const htmlText = await blob.text();
            const md = htmlToMarkdown(htmlText);
            editorRef.current?.insertText(md);
            notify(t.toasts.htmlPasted);
            return;
          }
        }
      }
      notify(t.toasts.noClipboardHtml);
    } catch {
      notify(t.toasts.noClipboardHtml);
    }
  }, [editorRef, notify, t.toasts.htmlPasted, t.toasts.noClipboardHtml]);

  const handleExportHtml = useCallback(
    async (overridePageSettings?: typeof DEFAULT_EXPORT_PAGE_SETTINGS) => {
      const rawHtmlBody = await renderMarkdownToHtml(activeTab.content, {
        breaks: Boolean(effectiveSettings.previewSingleLineBreak),
      });
      const renderedMermaidNodes = Array.from(
        document.querySelectorAll('.preview-scroller .mf-mermaid-rendered')
      );
      let mermaidIdx = 0;
      const htmlWithMermaid =
        renderedMermaidNodes.length > 0
          ? rawHtmlBody.replace(
              /<pre><code[^>]*language-mermaid[^>]*>[\s\S]*?<\/code><\/pre>/gi,
              (match) => {
                const node = renderedMermaidNodes[mermaidIdx++];
                return node ? `<div class="mermaid-diagram">${node.innerHTML}</div>` : match;
              }
            )
          : rawHtmlBody;
      const docBaseDir = activeTab.filePath || workspaceRoot || undefined;
      const htmlBody =
        effectiveSettings.embedImagesOnHtmlExport !== false
          ? await inlineLocalImagesInHtml(htmlWithMermaid, docBaseDir)
          : htmlWithMermaid;
      const pageOpts = {
        ...DEFAULT_EXPORT_PAGE_SETTINGS,
        ...(settings.exportPageSettings ?? {}),
        ...(overridePageSettings ?? {}),
      };
      const pageCss = buildExportPageCss(
        pageOpts,
        activeTab.title,
        resolvePrintMeasurementUnit(settings.printUnit, locale)
      );
      const combinedCss = [pageCss, settings.customCss || ''].filter(Boolean).join('\n');
      const themedBody = `<div class="export-theme-${pageOpts.designTheme}">${htmlBody}</div>`;
      const full = exportStandaloneHtml(activeTab.title, themedBody, theme, combinedCss, {
        verticalWriting: Boolean(effectiveSettings.verticalWritingMode),
        previewWidth: effectiveSettings.previewWidth,
        previewFontSize: effectiveSettings.fontSize,
        previewTheme: effectiveSettings.previewTheme,
      });
      const baseName = activeTab.title.replace(/\.(md|markdown|txt)$/i, '');
      const ok = await runWithHiddenNativeBrowser(() =>
        saveExportFile(full, `${baseName}.html`, 'HTML', ['html'], 'text/html')
      );
      if (ok) notify(t.toasts.exportedSuccess);
    },
    [
      activeTab.content,
      activeTab.title,
      activeTab.filePath,
      workspaceRoot,
      effectiveSettings.previewSingleLineBreak,
      effectiveSettings.embedImagesOnHtmlExport,
      effectiveSettings.verticalWritingMode,
      effectiveSettings.previewWidth,
      effectiveSettings.fontSize,
      effectiveSettings.previewTheme,
      theme,
      settings.customCss,
      settings.exportPageSettings,
      settings.printUnit,
      locale,
      runWithHiddenNativeBrowser,
      notify,
      t.toasts.exportedSuccess,
    ]
  );

  const handleExportDocx = useCallback(async () => {
    try {
      const { exportMarkdownToDocxBytes } = await import('../utils/docxExport');
      const docBaseDir = activeTab.filePath || workspaceRoot || undefined;
      const bytes = await exportMarkdownToDocxBytes(activeTab.content, { baseDir: docBaseDir });
      const baseName = activeTab.title.replace(/\.(md|markdown|txt)$/i, '') || 'document';
      const ok = await runWithHiddenNativeBrowser(() =>
        saveBinaryExportFile(
          bytes,
          `${baseName}.docx`,
          'Word Document',
          ['docx'],
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        )
      );
      if (ok) notify(t.toasts.exportedSuccess);
    } catch (err) {
      notify(`${t.toasts.errorPrefix} ${formatErrorMessage(err)}`);
    }
  }, [
    activeTab.content,
    activeTab.title,
    activeTab.filePath,
    workspaceRoot,
    runWithHiddenNativeBrowser,
    notify,
    t.toasts.exportedSuccess,
    t.toasts.errorPrefix,
    formatErrorMessage,
  ]);

  const handleDiagramExportNotify = useCallback(
    (kind: DiagramExportNotifyKind) => {
      if (kind === 'saved-svg') notify(t.diagramExport.savedSvgToast);
      else if (kind === 'saved-png') notify(t.diagramExport.savedPngToast);
      else if (kind === 'copied-latex') notify(t.diagramExport.copiedLatexToast);
      else notify(t.diagramExport.exportFailedToast);
    },
    [
      notify,
      t.diagramExport.savedSvgToast,
      t.diagramExport.savedPngToast,
      t.diagramExport.copiedLatexToast,
      t.diagramExport.exportFailedToast,
    ]
  );

  const handleExportPdf = useCallback(
    async (overridePageSettings?: typeof DEFAULT_EXPORT_PAGE_SETTINGS) => {
      const pageOpts = {
        ...DEFAULT_EXPORT_PAGE_SETTINGS,
        ...(settings.exportPageSettings ?? {}),
        ...(overridePageSettings ?? {}),
      };
      const styleId = 'onigiri-export-page-style';
      let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = styleId;
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = buildExportPrintStyleSheet(
        pageOpts,
        activeTab.title,
        resolvePrintMeasurementUnit(settings.printUnit, locale)
      );
      document.body.classList.remove(
        'export-theme-modern',
        'export-theme-business',
        'export-theme-academic'
      );
      document.body.classList.add(`export-theme-${pageOpts.designTheme}`);

      const margins = resolveExportMarginsMm(pageOpts);
      setPrintMode('preview');
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          void printCurrentWindow({
            paperSize: pageOpts.paperSize,
            orientation: pageOpts.orientation,
            marginTopMm: margins.top,
            marginRightMm: margins.right,
            marginBottomMm: margins.bottom,
            marginLeftMm: margins.left,
          })
            .catch((err) => {
              notify(`${t.toasts.errorPrefix} ${formatErrorMessage(err)}`);
            })
            .finally(() => setPrintMode('preview'));
        });
      });
    },
    [settings.exportPageSettings, settings.printUnit, locale, activeTab.title, setPrintMode, notify, t.toasts.errorPrefix, formatErrorMessage]
  );

  const handlePrintSource = useCallback(() => {
    setPrintMode('source');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        void printCurrentWindow().catch((err) => {
          notify(`${t.toasts.errorPrefix} ${formatErrorMessage(err)}`);
        }).finally(() => setPrintMode('preview'));
      });
    });
  }, [setPrintMode, notify, t.toasts.errorPrefix, formatErrorMessage]);

  return {
    handleCopyRichText,
    handleCopyHtml,
    handlePasteHtmlAsMd,
    handleExportHtml,
    handleExportDocx,
    handleDiagramExportNotify,
    handleExportPdf,
    handlePrintSource,
  };
}
