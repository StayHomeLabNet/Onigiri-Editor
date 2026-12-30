import React, { useCallback, useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Image as ImageIcon,
  Link2,
  PanelLeft,
  PanelRight,
  Upload,
  X,
} from 'lucide-react';
import type { Translations } from '../i18n/types';
import type { ImageAlignOption, ImageInsertOptions } from '../types';
import { openImageFileDialog, resolveImageSrc, saveImageAsset } from '../utils/platform';

interface ImageModalProps {
  t: Translations;
  open: boolean;
  docPath?: string;
  workspaceRoot?: string | null;
  imageAssetFolder?: string;
  onProcessImageFile?: (file: File) => Promise<{ src: string; alt: string } | null>;
  onClose: () => void;
  onInsert: (src: string, alt: string, options?: ImageInsertOptions) => void;
}

const IMAGE_FILE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;

const WIDTH_PRESETS: Array<{ value: string; labelKey?: 'sizeAuto'; label?: string }> = [
  { value: '', labelKey: 'sizeAuto' },
  { value: '200', label: '200px' },
  { value: '320', label: '320px' },
  { value: '480', label: '480px' },
  { value: '50%', label: '50%' },
  { value: '100%', label: '100%' },
];

export const ImageModal: React.FC<ImageModalProps> = ({
  t,
  open,
  docPath,
  workspaceRoot,
  imageAssetFolder,
  onProcessImageFile,
  onClose,
  onInsert,
}) => {
  const [tab, setTab] = useState<'file' | 'url'>('file');
  const [src, setSrc] = useState('');
  const [alt, setAlt] = useState('');
  const [width, setWidth] = useState('');
  const [align, setAlign] = useState<ImageAlignOption>('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);

  useEffect(() => {
    if (open) {
      setSrc('');
      setAlt('');
      setWidth('');
      setAlign('');
      setPreviewUrl('');
      setFileName('');
      setTab('file');
      setIsDragOver(false);
    }
  }, [open]);

  useEffect(() => {
    let active = true;
    if (!src.trim()) {
      setPreviewUrl('');
      return;
    }
    resolveImageSrc(src.trim(), docPath || workspaceRoot).then((resolved) => {
      if (active) setPreviewUrl(resolved);
    });
    return () => {
      active = false;
    };
  }, [src, docPath, workspaceRoot]);

  const applyLocalPath = useCallback(
    async (rawPath: string, nameHint?: string) => {
      let finalSrc = rawPath;
      try {
        finalSrc = await saveImageAsset(rawPath, docPath, workspaceRoot, imageAssetFolder);
      } catch {
        finalSrc = rawPath;
      }
      const displayName = nameHint || rawPath.split(/[/\\]/).pop() || 'image';
      setTab('file');
      setSrc(finalSrc);
      setFileName(displayName);
      setAlt((prev) => prev || displayName.replace(/\.[^.]+$/, ''));
    },
    [docPath, workspaceRoot, imageAssetFolder]
  );

  const handleDroppedFile = useCallback(
    async (file: File) => {
      if (onProcessImageFile) {
        const processed = await onProcessImageFile(file);
        if (processed) {
          setTab('file');
          setSrc(processed.src);
          setFileName(file.name);
          setAlt((prev) => prev || processed.alt);
          return;
        }
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(file);
      });
      setTab('file');
      setSrc(dataUrl);
      setFileName(file.name);
      setAlt((prev) => prev || file.name.replace(/\.[^.]+$/, ''));
    },
    [onProcessImageFile]
  );

  useEffect(() => {
    if (!open) return;
    const onTauriModalDrop = (e: Event) => {
      const detail = (e as CustomEvent<{ path?: string }>).detail;
      if (detail?.path) {
        void applyLocalPath(detail.path);
      }
    };
    window.addEventListener('onigiri:image-modal-drop', onTauriModalDrop);
    return () => {
      window.removeEventListener('onigiri:image-modal-drop', onTauriModalDrop);
    };
  }, [open, applyLocalPath]);

  if (!open) return null;

  const handleChooseFile = async () => {
    const picked = await openImageFileDialog();
    if (!picked) return;
    let finalSrc = picked.path;
    if (!picked.dataUrl) {
      try {
        finalSrc = await saveImageAsset(picked.path, docPath, workspaceRoot, imageAssetFolder);
      } catch {
        finalSrc = picked.path;
      }
    }
    setSrc(finalSrc);
    setFileName(picked.name);
    if (!alt) {
      setAlt(picked.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleSelectAlign = (nextAlign: ImageAlignOption) => {
    setAlign(nextAlign);
    if ((nextAlign === 'left' || nextAlign === 'right') && !width.trim()) {
      setWidth('280');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = src.trim();
    if (!cleaned) return;
    const cleanWidth = width.trim();
    onInsert(cleaned, alt.trim(), {
      width: cleanWidth || undefined,
      align: align || undefined,
    });
    onClose();
  };

  const handleZoneDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleZoneDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleZoneDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer?.files || []);
    const imgFile = files.find(
      (f) => f.type.startsWith('image/') || IMAGE_FILE_EXT_RE.test(f.name)
    );
    if (imgFile) {
      void handleDroppedFile(imgFile);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="image-modal"
        data-image-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="image-modal-header">
          <div className="image-modal-title">
            <ImageIcon size={16} />
            <span>{t.imageModal.title}</span>
          </div>
          <button type="button" className="icon-btn-sm" aria-label={t.actions.close} onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="image-modal-tabs">
          <button
            type="button"
            className={`image-tab-btn ${tab === 'file' ? 'is-active' : ''}`}
            onClick={() => setTab('file')}
          >
            <Upload size={13} />
            <span>{t.imageModal.tabFile}</span>
          </button>
          <button
            type="button"
            className={`image-tab-btn ${tab === 'url' ? 'is-active' : ''}`}
            onClick={() => setTab('url')}
          >
            <Link2 size={13} />
            <span>{t.imageModal.tabUrl}</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="image-modal-form">
          {tab === 'file' ? (
            <div className="field-row">
              <div
                className={`image-drop-zone ${isDragOver ? 'is-drag-over' : ''}`}
                data-image-dropzone="true"
                onClick={() => void handleChooseFile()}
                onDragEnter={handleZoneDragOver}
                onDragOver={handleZoneDragOver}
                onDragLeave={handleZoneDragLeave}
                onDrop={handleZoneDrop}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void handleChooseFile();
                  }
                }}
              >
                <Upload size={22} className="image-drop-zone-icon" />
                <div className="image-drop-zone-title">{t.imageModal.dropZoneTitle}</div>
                <div className="image-drop-zone-sub">{t.imageModal.dropZoneSub}</div>
              </div>
              {fileName && (
                <div className="image-selected-info">
                  <span className="muted-label">{t.imageModal.selectedFile}:</span>{' '}
                  <code>{src}</code>
                </div>
              )}
            </div>
          ) : (
            <div className="field-row">
              <label>{t.imageModal.urlLabel}</label>
              <input
                type="text"
                className="text-input"
                value={src}
                onChange={(e) => setSrc(e.target.value)}
                placeholder={t.imageModal.urlPlaceholder}
                autoFocus
              />
            </div>
          )}

          <div className="field-row">
            <label>{t.imageModal.altLabel}</label>
            <input
              type="text"
              className="text-input"
              value={alt}
              onChange={(e) => setAlt(e.target.value)}
              placeholder={t.imageModal.altPlaceholder}
            />
          </div>

          <div className="image-layout-section">
            <div className="field-row">
              <label>{t.imageModal.sizeLabel}</label>
              <div className="image-size-row">
                <div className="image-preset-pills">
                  {WIDTH_PRESETS.map((preset) => {
                    const isActive = width.trim() === preset.value;
                    return (
                      <button
                        key={preset.value || 'auto'}
                        type="button"
                        className={`image-preset-btn ${isActive ? 'is-active' : ''}`}
                        onClick={() => setWidth(preset.value)}
                      >
                        {preset.labelKey ? t.imageModal[preset.labelKey] : preset.label}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  className="text-input image-width-input"
                  value={width}
                  onChange={(e) => setWidth(e.target.value)}
                  placeholder={t.imageModal.sizeCustomPlaceholder}
                />
              </div>
            </div>

            <div className="field-row">
              <label>{t.imageModal.alignLabel}</label>
              <div className="image-align-grid">
                <button
                  type="button"
                  className={`image-align-btn ${align === 'left-block' ? 'is-active' : ''}`}
                  onClick={() => handleSelectAlign('left-block')}
                >
                  <AlignLeft size={13} />
                  <span>{t.imageModal.alignLeft}</span>
                </button>
                <button
                  type="button"
                  className={`image-align-btn ${align === 'center' ? 'is-active' : ''}`}
                  onClick={() => handleSelectAlign('center')}
                >
                  <AlignCenter size={13} />
                  <span>{t.imageModal.alignCenter}</span>
                </button>
                <button
                  type="button"
                  className={`image-align-btn ${align === 'right-block' ? 'is-active' : ''}`}
                  onClick={() => handleSelectAlign('right-block')}
                >
                  <AlignRight size={13} />
                  <span>{t.imageModal.alignRight}</span>
                </button>
                <button
                  type="button"
                  className={`image-align-btn ${align === '' ? 'is-active' : ''}`}
                  onClick={() => handleSelectAlign('')}
                >
                  <AlignJustify size={13} />
                  <span>{t.imageModal.alignDefault}</span>
                </button>
                <button
                  type="button"
                  className={`image-align-btn ${align === 'left' ? 'is-active' : ''}`}
                  onClick={() => handleSelectAlign('left')}
                >
                  <PanelLeft size={13} />
                  <span>{t.imageModal.alignFloatLeft}</span>
                </button>
                <button
                  type="button"
                  className={`image-align-btn ${align === 'right' ? 'is-active' : ''}`}
                  onClick={() => handleSelectAlign('right')}
                >
                  <PanelRight size={13} />
                  <span>{t.imageModal.alignFloatRight}</span>
                </button>
              </div>
            </div>
          </div>

          {previewUrl && (
            <div
              className={`image-modal-preview ${
                align === 'center'
                  ? 'is-center'
                  : align === 'left' || align === 'left-block'
                    ? 'is-left'
                    : align === 'right' || align === 'right-block'
                      ? 'is-right'
                      : ''
              }`}
            >
              <img src={previewUrl} alt={alt || 'Preview'} />
            </div>
          )}

          <p className="image-modal-tip">{t.imageModal.dropTip}</p>

          <div className="image-modal-footer">
            <button type="button" className="secondary-btn" onClick={onClose}>
              {t.actions.cancel}
            </button>
            <button type="submit" className="primary-btn" disabled={!src.trim()}>
              {t.imageModal.insertBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
