import React, { useEffect, useState } from 'react';
import { ChevronDown, Download, FileCode, Minus, Plus, Printer, SlidersHorizontal, X } from 'lucide-react';
import type {
  ExportDesignTheme,
  ExportMarginPreset,
  ExportOrientation,
  ExportPageSettings,
  ExportPaperSize,
  Locale,
  PrintMeasurementUnit,
} from '../types';
import {
  DEFAULT_EXPORT_PAGE_SETTINGS,
  formatMarginOptionLabel,
  formatPaperSizeOptionLabel,
  resolvePrintMeasurementUnit,
} from '../utils/exportPresets';

interface ExportOptionsModalProps {
  open: boolean;
  locale: Locale;
  initialMode: 'html' | 'pdf';
  printUnit?: PrintMeasurementUnit;
  settings: ExportPageSettings;
  onSaveSettings: (next: ExportPageSettings) => void;
  onExportHtml: (settings: ExportPageSettings) => void;
  onExportPdf: (settings: ExportPageSettings) => void;
  onClose: () => void;
}

export const ExportOptionsModal: React.FC<ExportOptionsModalProps> = ({
  open,
  locale,
  initialMode,
  printUnit,
  settings,
  onSaveSettings,
  onExportHtml,
  onExportPdf,
  onClose,
}) => {
  const [draft, setDraft] = useState<ExportPageSettings>({
    ...DEFAULT_EXPORT_PAGE_SETTINGS,
    ...settings,
  });
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft({
        ...DEFAULT_EXPORT_PAGE_SETTINGS,
        ...settings,
      });
    }
  }, [open, settings]);

  if (!open) return null;
  const ja = locale === 'ja';
  const effectiveUnit = resolvePrintMeasurementUnit(printUnit, locale);

  const update = <K extends keyof ExportPageSettings>(key: K, value: ExportPageSettings[K]) => {
    const next = { ...draft, [key]: value };
    setDraft(next);
    onSaveSettings(next);
  };

  const marginDisplayValue = (valueMm: number) =>
    effectiveUnit === 'in' ? Math.round((valueMm / 25.4) * 100) / 100 : valueMm;
  const updateMargin = (key: 'marginTop' | 'marginRight' | 'marginBottom' | 'marginLeft', value: number) => {
    update(key, effectiveUnit === 'in' ? Math.round(value * 25.4 * 10) / 10 : value);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card export-options-modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-row">
            {initialMode === 'pdf' ? <Printer size={16} /> : <FileCode size={16} />}
            <h3>
              {ja
                ? initialMode === 'pdf'
                  ? 'PDF / 印刷 ページ設定＆書き出し'
                  : 'HTML デザイン＆ページ設定して書き出し'
                : initialMode === 'pdf'
                  ? 'PDF / Print Page Settings & Export'
                  : 'HTML Design & Page Settings Export'}
            </h3>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={ja ? '閉じる' : 'Close'}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body export-options-body">
          <div className="export-opt-grid">
            <label className="export-opt-field">
              <span>{ja ? 'デザインテーマ' : 'Design Theme'}</span>
              <select
                value={draft.designTheme}
                onChange={(e) => update('designTheme', e.target.value as ExportDesignTheme)}
              >
                <option value="modern">{ja ? 'モダン（標準・バランス重視）' : 'Modern (Clean Default)'}</option>
                <option value="business">{ja ? 'ビジネス（青い見出し・提案書向け）' : 'Business (Blue Accents / Proposals)'}</option>
                <option value="academic">{ja ? '学術・レポート（明朝・両端揃え）' : 'Academic (Serif / Justified)'}</option>
              </select>
            </label>

            <label className="export-opt-field">
              <span>{ja ? '用紙サイズ' : 'Paper Size'}</span>
              <select
                value={draft.paperSize}
                onChange={(e) => update('paperSize', e.target.value as ExportPaperSize)}
              >
                <option value="A4">{formatPaperSizeOptionLabel('A4', effectiveUnit)}</option>
                <option value="Letter">{formatPaperSizeOptionLabel('Letter', effectiveUnit)}</option>
                <option value="B5">{formatPaperSizeOptionLabel('B5', effectiveUnit)}</option>
              </select>
            </label>

            <label className="export-opt-field">
              <span>{ja ? '用紙の向き' : 'Orientation'}</span>
              <select
                value={draft.orientation}
                onChange={(e) => update('orientation', e.target.value as ExportOrientation)}
              >
                <option value="portrait">{ja ? '縦向き (Portrait)' : 'Portrait'}</option>
                <option value="landscape">{ja ? '横向き (Landscape)' : 'Landscape'}</option>
              </select>
            </label>

            <label className="export-opt-field">
              <span>{ja ? '余白' : 'Page Margins'}</span>
              <select
                value={draft.margin}
                onChange={(e) => {
                  const preset = e.target.value as ExportMarginPreset;
                  const presetMm = preset === 'narrow' ? 12 : preset === 'wide' ? 28 : 20;
                  const next: ExportPageSettings = {
                    ...draft,
                    margin: preset,
                    customMargins: false,
                    marginTop: presetMm,
                    marginRight: presetMm,
                    marginBottom: presetMm,
                    marginLeft: presetMm,
                  };
                  setDraft(next);
                  onSaveSettings(next);
                }}
              >
                <option value="narrow">{formatMarginOptionLabel('narrow', effectiveUnit, locale)}</option>
                <option value="normal">{formatMarginOptionLabel('normal', effectiveUnit, locale)}</option>
                <option value="wide">{formatMarginOptionLabel('wide', effectiveUnit, locale)}</option>
              </select>
            </label>
          </div>

          <button
            type="button"
            className="export-opt-advanced-toggle"
            onClick={() => setShowAdvanced((value) => !value)}
          >
            <SlidersHorizontal size={14} />
            <span>{ja ? '詳細な見た目・倍率設定' : 'Advanced appearance & scale'}</span>
            <ChevronDown size={14} className={showAdvanced ? 'is-rotated' : ''} />
          </button>

          {showAdvanced && (
            <div className="export-opt-advanced">
              <div className="export-opt-subtitle">
                {ja ? '本文の表示' : 'Document appearance'}
              </div>
              <div className="export-opt-grid export-opt-grid-3">
                <label className="export-opt-field">
                  <span>{ja ? '出力倍率' : 'Scale'} ({draft.contentScale}%)</span>
                  <div className="export-opt-stepper">
                    <button type="button" aria-label={ja ? '倍率を下げる' : 'Decrease scale'} onClick={() => update('contentScale', Math.max(50, draft.contentScale - 5))}><Minus size={13} /></button>
                    <input type="number" min={50} max={150} step={5} value={draft.contentScale} onChange={(e) => update('contentScale', Math.max(50, Math.min(150, Number(e.target.value) || 100)))} />
                    <button type="button" aria-label={ja ? '倍率を上げる' : 'Increase scale'} onClick={() => update('contentScale', Math.min(150, draft.contentScale + 5))}><Plus size={13} /></button>
                  </div>
                </label>
                <label className="export-opt-field">
                  <span>{ja ? '本文サイズ' : 'Body size'} (pt)</span>
                  <input type="number" min={8} max={28} step={0.5} value={draft.bodyFontSize} onChange={(e) => update('bodyFontSize', Math.max(8, Math.min(28, Number(e.target.value) || 11)))} />
                </label>
                <label className="export-opt-field">
                  <span>{ja ? '行間' : 'Line height'}</span>
                  <input type="number" min={1} max={3} step={0.05} value={draft.bodyLineHeight} onChange={(e) => update('bodyLineHeight', Math.max(1, Math.min(3, Number(e.target.value) || 1.65)))} />
                </label>
              </div>

              <label className="export-opt-field">
                <span>{ja ? '本文の最大幅（0 = 用紙幅いっぱい）' : 'Content max width (0 = full printable width)'} (px)</span>
                <input type="number" min={0} max={1600} step={10} value={draft.contentMaxWidth} onChange={(e) => update('contentMaxWidth', Math.max(0, Math.min(1600, Number(e.target.value) || 0)))} />
              </label>

              <label className="export-opt-checkbox">
                <input type="checkbox" checked={draft.customMargins} onChange={(e) => update('customMargins', e.target.checked)} />
                <span>{ja ? '上下左右の余白を個別に指定する' : 'Set top, right, bottom and left margins individually'}</span>
              </label>
              {draft.customMargins && (
                <div className="export-opt-grid export-opt-grid-4">
                  {([
                    ['marginTop', ja ? '上' : 'Top'],
                    ['marginRight', ja ? '右' : 'Right'],
                    ['marginBottom', ja ? '下' : 'Bottom'],
                    ['marginLeft', ja ? '左' : 'Left'],
                  ] as const).map(([key, label]) => (
                    <label className="export-opt-field" key={key}>
                      <span>{label} ({effectiveUnit})</span>
                      <input type="number" min={0} max={100} step={effectiveUnit === 'in' ? 0.05 : 1} value={marginDisplayValue(draft[key])} onChange={(e) => updateMargin(key, Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          <label className="export-opt-checkbox">
            <input
              type="checkbox"
              checked={draft.showPageNumbers}
              onChange={(e) => update('showPageNumbers', e.target.checked)}
            />
            <span>{ja ? 'ページ番号を表示する（例: 1 / 10）' : 'Show page numbers (e.g. 1 / 10)'}</span>
          </label>

          <label className="export-opt-field">
            <span>{ja ? 'ヘッダー文字列（任意・{{title}} で文書名）' : 'Header Text (optional, {{title}} for doc title)'}</span>
            <input
              type="text"
              value={draft.headerText}
              onChange={(e) => update('headerText', e.target.value)}
              placeholder={ja ? '例: {{title}} — 社外秘' : 'e.g. {{title}} — Confidential'}
            />
          </label>

          <label className="export-opt-field">
            <span>{ja ? 'フッター文字列（任意）' : 'Footer Text (optional)'}</span>
            <input
              type="text"
              value={draft.footerText}
              onChange={(e) => update('footerText', e.target.value)}
              placeholder={ja ? '例: © 2026 StayHomeLabNet' : 'e.g. © 2026 StayHomeLabNet'}
            />
          </label>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              const reset = { ...DEFAULT_EXPORT_PAGE_SETTINGS };
              setDraft(reset);
              onSaveSettings(reset);
            }}
          >
            {ja ? '既定に戻す' : 'Reset'}
          </button>
          <div style={{ flex: 1 }} />
          <button
            type="button"
            className={initialMode === 'html' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => {
              onClose();
              onExportHtml(draft);
            }}
          >
            <Download size={14} />
            <span>{ja ? 'HTML 書き出し' : 'Export HTML'}</span>
          </button>
          <button
            type="button"
            className={initialMode === 'pdf' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => {
              onClose();
              onExportPdf(draft);
            }}
          >
            <Printer size={14} />
            <span>{ja ? 'PDF / 印刷' : 'Export PDF / Print'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
