import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Code2,
  ExternalLink,
  Eye,
  FileCode2,
  FolderTree,
  GitCompare,
  Globe,
  Layers,
  RotateCcw,
  X,
} from 'lucide-react';
import type { Translations } from '../../i18n/types';
import type {
  EditorSettings,
  Locale,
  ProjectInfo,
  ProjectServerStatus,
  TextEncodingId,
  ThemeId,
  TurnChangedFile,
  WorkspaceEntry,
} from '../../types';
import { parseUnifiedDiffHunks, revertHunkFromText } from '../../utils/harnessHelpers';
import { getDocumentPreviewKind } from '../../utils/markdown';
import { readFileByPath, saveMarkdownFile } from '../../utils/platform';
import { CodePreviewPane } from '../CodePreviewPane';
import { DataPreviewPane } from '../DataPreviewPane';
import { PreviewPane } from '../PreviewPane';
import { DiffPreviewPane } from '../previews/DiffPreviewPane';
import { RightBrowserPane } from '../RightBrowserPane';

export type WorkbenchTabId = 'diff' | 'preview' | 'files' | 'browser';

interface HarnessWorkbenchPaneProps {
  t: Translations;
  locale: Locale;
  theme: ThemeId;
  settings: EditorSettings;
  widthPercent: number;
  activeTab: WorkbenchTabId;
  onTabChange: (tab: WorkbenchTabId) => void;
  onClose: () => void;
  workspaceRoot: string | null;
  workspaceEntries: WorkspaceEntry[];
  inspectedFilePath: string | null;
  onSelectFilePath: (filePath: string) => void;
  inspectedDiff: TurnChangedFile | null;
  onOpenInEditor: (filePath: string) => void;
  browserUrl: string;
  onBrowserUrlChange: (url: string) => void;
  browserVisible: boolean;
  projectInfo?: ProjectInfo | null;
  projectServer?: ProjectServerStatus | null;
  onNotify: (msg: string) => void;
}

export const HarnessWorkbenchPane: React.FC<HarnessWorkbenchPaneProps> = ({
  t,
  locale,
  theme,
  settings,
  widthPercent,
  activeTab,
  onTabChange,
  onClose,
  workspaceRoot,
  workspaceEntries,
  inspectedFilePath,
  onSelectFilePath,
  inspectedDiff,
  onOpenInEditor,
  browserUrl,
  onBrowserUrlChange,
  browserVisible,
  projectInfo,
  projectServer,
  onNotify,
}) => {
  const [fileContent, setFileContent] = useState<string>('');
  const [fileEncoding, setFileEncoding] = useState<TextEncodingId>('utf-8');
  const [fileEol, setFileEol] = useState<'\n' | '\r\n'>('\n');
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileFilter, setFileFilter] = useState('');
  const [diffViewMode, setDiffViewMode] = useState<'code' | 'hunks' | 'rich'>('code');
  const [revertedHunkIndices, setRevertedHunkIndices] = useState<Record<string, number[]>>({});
  const ja = locale === 'ja';

  const isMarkdownDiff = Boolean(
    inspectedDiff?.relativePath && /\.(md|markdown|mdx|txt)$/i.test(inspectedDiff.relativePath)
  );
  const parsedHunks = useMemo(
    () => (inspectedDiff?.unifiedDiff ? parseUnifiedDiffHunks(inspectedDiff.unifiedDiff) : []),
    [inspectedDiff?.unifiedDiff]
  );

  useEffect(() => {
    if (!isMarkdownDiff && diffViewMode === 'rich') {
      setDiffViewMode('code');
    }
  }, [isMarkdownDiff, diffViewMode]);

  const handleRevertHunk = async (hunkIdx: number) => {
    if (!inspectedDiff?.path) return;
    const hunk = parsedHunks[hunkIdx];
    if (!hunk) return;
    try {
      const opened = await readFileByPath(inspectedDiff.path);
      const next = revertHunkFromText(opened.content, hunk);
      if (next === null) {
        onNotify(
          ja
            ? 'この変更ブロックは既に編集されているため自動復元できませんでした'
            : 'This hunk no longer matches the current file and could not be reverted automatically.'
        );
        return;
      }
      const normalized =
        opened.eol === '\r\n'
          ? next.replace(/\r?\n/g, '\r\n')
          : next.replace(/\r\n/g, '\n');
      const targetName = inspectedDiff.path.split(/[/\\]/).pop() || 'file';
      await saveMarkdownFile(normalized, inspectedDiff.path, targetName, opened.encoding);
      setRevertedHunkIndices((prev) => ({
        ...prev,
        [inspectedDiff.path]: [...(prev[inspectedDiff.path] || []), hunkIdx],
      }));
      onNotify(ja ? `変更ブロック #${hunkIdx + 1} を元に戻しました` : `Reverted hunk #${hunkIdx + 1}`);
    } catch (err) {
      onNotify(String(err));
    }
  };

  useEffect(() => {
    if (!inspectedFilePath || activeTab !== 'preview') return;
    let cancelled = false;
    setLoadingFile(true);
    void readFileByPath(inspectedFilePath)
      .then((opened) => {
        if (!cancelled) {
          setFileContent(opened.content);
          setFileEncoding(opened.encoding);
          setFileEol(opened.eol);
        }
      })
      .catch(() => {
        if (!cancelled) setFileContent('');
      })
      .finally(() => {
        if (!cancelled) setLoadingFile(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inspectedFilePath, activeTab]);

  const filteredFiles = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    const filesOnly = workspaceEntries.filter((e) => !e.isDir);
    if (!q) return filesOnly.slice(0, 250);
    return filesOnly
      .filter(
        (e) =>
          e.relativePath.toLowerCase().includes(q) ||
          e.name.toLowerCase().includes(q)
      )
      .slice(0, 250);
  }, [workspaceEntries, fileFilter]);

  const currentTargetFile =
    activeTab === 'diff'
      ? inspectedDiff?.path || inspectedFilePath
      : inspectedFilePath || inspectedDiff?.path || null;

  const fileName = currentTargetFile
    ? currentTargetFile.split(/[/\\]/).pop() || currentTargetFile
    : '';

  const previewKind = useMemo(
    () =>
      currentTargetFile
        ? getDocumentPreviewKind(fileName, currentTargetFile, null, fileContent)
        : 'markdown',
    [currentTargetFile, fileName, fileContent]
  );

  const handleSaveInlineEdit = async (nextContent: string) => {
    setFileContent(nextContent);
    if (inspectedFilePath) {
      try {
        const normalized =
          fileEol === '\r\n'
            ? nextContent.replace(/\r?\n/g, '\r\n')
            : nextContent.replace(/\r\n/g, '\n');
        await saveMarkdownFile(normalized, inspectedFilePath, fileName || 'Untitled.md', fileEncoding);
      } catch {
        // ignore transient write errors
      }
    }
  };

  return (
    <section
      className="harness-workbench"
      style={{ width: `${widthPercent}%` }}
    >
      <div className="harness-workbench-header">
        <div className="segmented-control">
          <button
            type="button"
            className={`seg-btn ${activeTab === 'diff' ? 'is-active' : ''}`}
            onClick={() => onTabChange('diff')}
          >
            <GitCompare size={13} />
            <span>{t.harness.tabDiff}</span>
          </button>
          <button
            type="button"
            className={`seg-btn ${activeTab === 'preview' ? 'is-active' : ''}`}
            onClick={() => onTabChange('preview')}
          >
            <Eye size={13} />
            <span>{t.harness.tabPreview}</span>
          </button>
          <button
            type="button"
            className={`seg-btn ${activeTab === 'files' ? 'is-active' : ''}`}
            onClick={() => onTabChange('files')}
          >
            <FolderTree size={13} />
            <span>{t.harness.tabFiles}</span>
          </button>
          <button
            type="button"
            className={`seg-btn ${activeTab === 'browser' ? 'is-active' : ''}`}
            onClick={() => onTabChange('browser')}
          >
            <Globe size={13} />
            <span>{t.harness.tabBrowser}</span>
          </button>
        </div>

        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          title={t.actions.close}
          aria-label={t.actions.close}
        >
          <X size={14} />
        </button>
      </div>

      {currentTargetFile && activeTab !== 'files' && activeTab !== 'browser' && (
        <div className="harness-workbench-subheader">
          <span
            style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            title={currentTargetFile}
          >
            {fileName}
          </span>
          <button
            type="button"
            className="mini-pill-btn is-primary"
            onClick={() => onOpenInEditor(currentTargetFile)}
          >
            <ExternalLink size={11} />
            <span>{t.harness.openInEditorBtn}</span>
          </button>
        </div>
      )}

      <div className="harness-workbench-body">
        {activeTab === 'diff' && (
          inspectedDiff?.unifiedDiff ? (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
              <div className="harness-diff-mode-bar">
                <div className="segmented-control">
                  <button
                    type="button"
                    className={`seg-btn ${diffViewMode === 'code' ? 'is-active' : ''}`}
                    onClick={() => setDiffViewMode('code')}
                  >
                    <Code2 size={12} />
                    <span>{ja ? 'ソース差分' : 'Unified'}</span>
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${diffViewMode === 'hunks' ? 'is-active' : ''}`}
                    onClick={() => setDiffViewMode('hunks')}
                  >
                    <Layers size={12} />
                    <span>{ja ? `ブロック別 (${parsedHunks.length})` : `Hunks (${parsedHunks.length})`}</span>
                  </button>
                  {isMarkdownDiff && (
                    <button
                      type="button"
                      className={`seg-btn ${diffViewMode === 'rich' ? 'is-active' : ''}`}
                      onClick={() => setDiffViewMode('rich')}
                    >
                      <BookOpen size={12} />
                      <span>{ja ? 'リッチ差分' : 'Rich MD'}</span>
                    </button>
                  )}
                </div>
                <span className="harness-diff-counts" style={{ fontSize: 11.5 }}>
                  <span className="harness-add-count">+{inspectedDiff.additions}</span>
                  <span className="harness-del-count">-{inspectedDiff.deletions}</span>
                </span>
              </div>

              {diffViewMode === 'code' && (
                <DiffPreviewPane locale={locale} content={inspectedDiff.unifiedDiff} />
              )}

              {diffViewMode === 'hunks' && (
                <div className="harness-rich-diff">
                  {parsedHunks.map((hunk) => {
                    const isRev = (revertedHunkIndices[inspectedDiff.path] || []).includes(hunk.index);
                    return (
                      <div key={hunk.index} className="harness-hunk-card">
                        <div className="harness-hunk-header">
                          <span>{hunk.header}</span>
                          {isRev ? (
                            <span className="harness-branch-chip">{ja ? '復元済' : 'Reverted'}</span>
                          ) : (
                            <button
                              type="button"
                              className="harness-file-revert-btn"
                              onClick={() => void handleRevertHunk(hunk.index)}
                            >
                              <RotateCcw size={10} />
                              <span>{ja ? 'このブロックを戻す' : 'Revert Hunk'}</span>
                            </button>
                          )}
                        </div>
                        <div style={{ padding: '6px 8px', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                          {hunk.lines.map((ln, idx) => (
                            <div
                              key={idx}
                              className={`harness-rich-diff-line ${
                                ln.type === 'add'
                                  ? 'is-added'
                                  : ln.type === 'del'
                                    ? 'is-removed'
                                    : 'is-context'
                              }`}
                              style={{ whiteSpace: 'pre-wrap' }}
                            >
                              {ln.type === 'add' ? '+ ' : ln.type === 'del' ? '- ' : '  '}
                              {ln.text || ' '}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {diffViewMode === 'rich' && (
                <div className="harness-rich-diff">
                  {parsedHunks.map((hunk) => {
                    const isRev = (revertedHunkIndices[inspectedDiff.path] || []).includes(hunk.index);
                    return (
                      <div key={hunk.index} className="harness-hunk-card">
                        <div className="harness-hunk-header">
                          <span>
                            {ja ? `変更箇所 #${hunk.index + 1}` : `Section #${hunk.index + 1}`} (L{hunk.newStart})
                          </span>
                          {isRev ? (
                            <span className="harness-branch-chip">{ja ? '復元済' : 'Reverted'}</span>
                          ) : (
                            <button
                              type="button"
                              className="harness-file-revert-btn"
                              onClick={() => void handleRevertHunk(hunk.index)}
                            >
                              <RotateCcw size={10} />
                              <span>{ja ? 'この箇所を戻す' : 'Revert Section'}</span>
                            </button>
                          )}
                        </div>
                        <div style={{ padding: '10px 12px' }}>
                          {hunk.lines.map((ln, idx) => (
                            <div
                              key={idx}
                              className={`harness-rich-diff-line ${
                                ln.type === 'add'
                                  ? 'is-added'
                                  : ln.type === 'del'
                                    ? 'is-removed'
                                    : 'is-context'
                              }`}
                            >
                              {ln.text.trim() ? ln.text : '\u00A0'}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div style={{ padding: 24, fontSize: 12.5, color: 'var(--fg-secondary)', textAlign: 'center' }}>
              {t.harness.diffCardTitle}
            </div>
          )
        )}

        {activeTab === 'preview' && (
          !inspectedFilePath ? (
            <div style={{ padding: 24, fontSize: 12.5, color: 'var(--fg-secondary)', textAlign: 'center' }}>
              {t.harness.tabFiles}
            </div>
          ) : loadingFile ? (
            <div style={{ padding: 24, fontSize: 12.5, color: 'var(--fg-secondary)', textAlign: 'center' }}>
              Loading…
            </div>
          ) : previewKind === 'data' ? (
            <DataPreviewPane
              t={t}
              fileName={fileName}
              content={fileContent}
              activeLine={1}
              onUpdateContent={(next) => void handleSaveInlineEdit(next)}
              onCopyNotify={() => onNotify(t.toasts.copiedMarkdown)}
            />
          ) : previewKind === 'markdown' ? (
            <PreviewPane
              docId={`harness-${inspectedFilePath}`}
              markdown={fileContent}
              docPath={inspectedFilePath}
              workspaceRoot={workspaceRoot}
              theme={theme}
              settings={settings}
              onMarkdownChange={(next) => void handleSaveInlineEdit(next)}
              onCopyNotify={() => onNotify(t.toasts.copiedMarkdown)}
            />
          ) : (
            <CodePreviewPane
              t={t}
              locale={locale}
              fileName={fileName}
              content={fileContent}
              activeLine={1}
              settings={settings}
              onCopyNotify={() => onNotify(t.toasts.copiedMarkdown)}
            />
          )
        )}

        {activeTab === 'files' && (
          <div className="harness-files-pane">
            <input
              type="text"
              className="harness-files-filter"
              placeholder={t.sidebar.filterFiles}
              value={fileFilter}
              onChange={(e) => setFileFilter(e.target.value)}
            />
            <div>
              {filteredFiles.map((entry) => (
                <div
                  key={entry.path}
                  role="button"
                  tabIndex={0}
                  className="harness-files-row"
                  onClick={() => {
                    onSelectFilePath(entry.path);
                    onTabChange('preview');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      onSelectFilePath(entry.path);
                      onTabChange('preview');
                    }
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <FileCode2 size={13} style={{ flexShrink: 0, color: 'var(--fg-muted)' }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.relativePath}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="mini-pill-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenInEditor(entry.path);
                    }}
                  >
                    {t.harness.editorLabel}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'browser' && (
          <RightBrowserPane
            t={t}
            locale={locale}
            url={browserUrl}
            homeUrl={settings.builtinBrowserDefaultUrl}
            onUrlChange={onBrowserUrlChange}
            visible={browserVisible && activeTab === 'browser'}
            projectInfo={projectInfo}
            projectServer={projectServer}
            projectServerAllowLan={settings.projectServerAllowLan}
          />
        )}
      </div>
    </section>
  );
};
