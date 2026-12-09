import type {
  ExportMarginPreset,
  ExportPageSettings,
  ExportPaperSize,
  Locale,
  PrintMeasurementUnit,
} from '../types';

export function resolvePrintMeasurementUnit(
  unit: PrintMeasurementUnit | undefined,
  locale: Locale
): 'mm' | 'in' {
  if (unit === 'mm' || unit === 'in') return unit;
  return locale === 'en' ? 'in' : 'mm';
}

export function formatPaperSizeOptionLabel(
  paperSize: ExportPaperSize,
  unit: 'mm' | 'in'
): string {
  if (unit === 'in') {
    switch (paperSize) {
      case 'A4':
        return 'A4 (8.27 × 11.69 in)';
      case 'Letter':
        return 'Letter (8.5 × 11 in)';
      case 'B5':
        return 'B5 (6.93 × 9.84 in)';
    }
  }
  switch (paperSize) {
    case 'A4':
      return 'A4 (210 × 297 mm)';
    case 'Letter':
      return 'Letter (215.9 × 279.4 mm)';
    case 'B5':
      return 'B5 (176 × 250 mm)';
  }
}

export function formatMarginOptionLabel(
  margin: ExportMarginPreset,
  unit: 'mm' | 'in',
  locale: Locale
): string {
  const ja = locale === 'ja';
  const dim =
    unit === 'in'
      ? margin === 'narrow'
        ? '0.47 in'
        : margin === 'wide'
          ? '1.10 in'
          : '0.79 in'
      : margin === 'narrow'
        ? '12 mm'
        : margin === 'wide'
          ? '28 mm'
          : '20 mm';
  if (margin === 'narrow') return `${ja ? '狭い' : 'Narrow'} (${dim})`;
  if (margin === 'wide') return `${ja ? '広い' : 'Wide'} (${dim})`;
  return `${ja ? '標準' : 'Normal'} (${dim})`;
}

export const DEFAULT_EXPORT_PAGE_SETTINGS: ExportPageSettings = {
  paperSize: 'A4',
  orientation: 'portrait',
  margin: 'normal',
  customMargins: false,
  marginTop: 20,
  marginRight: 20,
  marginBottom: 20,
  marginLeft: 20,
  designTheme: 'modern',
  contentScale: 100,
  // Match the live Markdown preview's default 15.5px / 1.78 typography.
  bodyFontSize: 11.625,
  bodyLineHeight: 1.78,
  contentMaxWidth: 0,
  showPageNumbers: true,
  headerText: '',
  footerText: '',
};

const MARGIN_MM: Record<ExportPageSettings['margin'], string> = {
  narrow: '12mm',
  normal: '20mm',
  wide: '28mm',
};

function escapeCssString(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

export function resolveExportMarginsMm(settings: ExportPageSettings): {
  top: number;
  right: number;
  bottom: number;
  left: number;
} {
  if (settings.customMargins) {
    return {
      top: settings.marginTop,
      right: settings.marginRight,
      bottom: settings.marginBottom,
      left: settings.marginLeft,
    };
  }
  const presetMm = settings.margin === 'narrow' ? 12 : settings.margin === 'wide' ? 28 : 20;
  return { top: presetMm, right: presetMm, bottom: presetMm, left: presetMm };
}

function buildPageRuleCss(
  settings: ExportPageSettings,
  docTitle?: string,
  unit?: 'mm' | 'in'
): string {
  const effectiveUnit = unit || 'mm';
  const margin = settings.customMargins
    ? effectiveUnit === 'in'
      ? `${(settings.marginTop / 25.4).toFixed(2)}in ${(settings.marginRight / 25.4).toFixed(2)}in ${(settings.marginBottom / 25.4).toFixed(2)}in ${(settings.marginLeft / 25.4).toFixed(2)}in`
      : `${settings.marginTop}mm ${settings.marginRight}mm ${settings.marginBottom}mm ${settings.marginLeft}mm`
    : effectiveUnit === 'in'
      ? settings.margin === 'narrow'
        ? '0.47in'
        : settings.margin === 'wide'
          ? '1.10in'
          : '0.79in'
      : settings.margin === 'narrow'
        ? '12mm'
        : settings.margin === 'wide'
          ? '28mm'
          : '20mm';
  const sizeDecl = `${settings.paperSize} ${settings.orientation}`;
  const headerResolved = (settings.headerText || '').replace(/\{\{title\}\}/gi, docTitle || '').trim();
  const footerResolved = (settings.footerText || '').replace(/\{\{title\}\}/gi, docTitle || '').trim();

  const pageMarginBoxes: string[] = [];
  if (headerResolved) {
    pageMarginBoxes.push(
      `@top-center { content: "${escapeCssString(headerResolved)}"; font-size: 9pt; color: #64748b; }`
    );
  }
  if (footerResolved) {
    pageMarginBoxes.push(
      `@bottom-left { content: "${escapeCssString(footerResolved)}"; font-size: 9pt; color: #64748b; }`
    );
  }
  if (settings.showPageNumbers) {
    pageMarginBoxes.push(
      `@bottom-right { content: counter(page) " / " counter(pages); font-size: 9pt; color: #64748b; }`
    );
  }

  return `@page {
  size: ${sizeDecl};
  margin: ${margin};
  ${pageMarginBoxes.join('\n  ')}
}`;
}

function buildBodyThemeCss(settings: ExportPageSettings): string {

  const themeCss =
    settings.designTheme === 'business'
      ? `
body.export-theme-business .preview-scroller:not(.is-vertical-writing),
.export-theme-business .md-preview {
  font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: inherit;
  line-height: 1.7;
}
.export-theme-business h1 {
  border-bottom: 2.5px solid #3b82f6;
  padding-bottom: 6px;
}
.export-theme-business h2 {
  border-left: 4px solid #3b82f6;
  padding-left: 10px;
}
`
      : settings.designTheme === 'academic'
        ? `
body.export-theme-academic .preview-scroller:not(.is-vertical-writing),
.export-theme-academic .md-preview {
  font-family: "Hiragino Mincho ProN", "Yu Mincho", Georgia, "Times New Roman", serif;
  color: inherit;
  line-height: 1.85;
  text-align: justify;
}
.export-theme-academic h1 {
  text-align: center;
  border-bottom: 1px solid currentColor;
  padding-bottom: 10px;
}
.export-theme-academic h2 {
  border-bottom: 1px solid rgba(148, 163, 184, 0.45);
  padding-bottom: 4px;
}
.export-theme-academic blockquote {
  border-left: 3px solid currentColor;
  font-style: italic;
}
`
        : '';

  return `
${themeCss}
.export-theme-modern .md-preview,
.export-theme-modern .markdown-body,
.export-theme-business .md-preview,
.export-theme-business .markdown-body,
.export-theme-academic .md-preview,
.export-theme-academic .markdown-body {
  display: flow-root;
  font-size: ${(settings.bodyFontSize * Math.max(50, Math.min(150, settings.contentScale)) / 100).toFixed(2)}pt;
  line-height: ${settings.bodyLineHeight};
  ${settings.contentMaxWidth > 0 ? `max-width: ${settings.contentMaxWidth}px; margin-left: auto; margin-right: auto;` : ''}
}
.export-theme-modern .md-preview h1,
.export-theme-modern .markdown-body h1,
.export-theme-business .md-preview h1,
.export-theme-business .markdown-body h1,
.export-theme-academic .md-preview h1,
.export-theme-academic .markdown-body h1 { letter-spacing: -0.015em; }
`;
}

/**
 * Generates `@page` and design-theme CSS rules for HTML export and PDF printing.
 */
export function buildExportPageCss(
  settings: ExportPageSettings,
  docTitle?: string,
  unit?: 'mm' | 'in'
): string {
  return `\n${buildPageRuleCss(settings, docTitle, unit)}\n${buildBodyThemeCss(settings)}`;
}

/**
 * Generates a print stylesheet with top-level `@page` (required by CSS Paged Media / WebKit)
 * and `@media print` scoped body/theme rules so screen preview is unaffected.
 */
export function buildExportPrintStyleSheet(
  settings: ExportPageSettings,
  docTitle?: string,
  unit?: 'mm' | 'in'
): string {
  return `${buildPageRuleCss(settings, docTitle, unit)}\n@media print {\n${buildBodyThemeCss(settings)}\n}`;
}
