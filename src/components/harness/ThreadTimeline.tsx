import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  Code2,
  ExternalLink,
  FileCode2,
  FileText,
  FolderOpen,
  GitCompare,
  GitFork,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { Translations } from '../../i18n/types';
import type {
  HarnessThread,
  HarnessTimelineEntry,
  Locale,
  TurnChangedFile,
} from '../../types';
import {
  extractCommandPrefix,
  formatTokenCount,
  groupTimelineEntries,
  summarizeToolGroup,
} from '../../utils/harnessHelpers';
import { renderMarkdownToHtml } from '../../utils/markdown';
import { isTauri } from '../../utils/platform';

interface ThreadTimelineProps {
  t: Translations;
  locale?: Locale;
  workspaceRoot: string | null;
  activeFilePath?: string | null;
  activeFileTitle?: string;
  thread: HarnessThread | null;
  entries: HarnessTimelineEntry[];
  compact?: boolean;
  onChooseFolder: () => void;
  onUseCurrentFileFolder?: () => void;
  onStarterPrompt?: (prompt: string) => void;
  onExecutePlan: (entryId: string, rawPlan: string) => void;
  onRespondApproval: (approvalId: string, decision: 'allow' | 'allow_session' | 'deny' | string) => void;
  onAllowCommandPrefix?: (approvalId: string, prefix: string) => void;
  onAcceptDiff: (diffEntryId: string) => void;
  onRevertDiff: (diffEntryId: string) => void;
  onRevertSingleFile?: (diffEntryId: string, filePath: string) => void;
  onContinueSteps?: () => void;
  onInspectFile: (filePath: string) => void;
  onInspectDiffFile: (file: TurnChangedFile) => void;
  onCopyText: (text: string) => void;
  onInsertCodeToEditor?: (code: string) => void;
  onForkFromEntry?: (entryId: string) => void;
  onSelectChildThread?: (childThreadId: string) => void;
}

const MarkdownBubble: React.FC<{
  markdown: string;
  ja: boolean;
  onCopyText: (text: string) => void;
  onInsertCodeToEditor?: (code: string) => void;
}> = ({ markdown, ja, onCopyText, onInsertCodeToEditor }) => {
  const [html, setHtml] = useState<string>('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void renderMarkdownToHtml(markdown, { breaks: true })
        .then((rendered) => {
          if (!cancelled) setHtml(rendered);
        })
        .catch(() => {
          if (!cancelled) setHtml('');
        });
    }, 35);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [markdown]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root || !html) return;
    const pres = Array.from(root.querySelectorAll('pre'));
    pres.forEach((pre) => {
      if (pre.querySelector('.harness-code-actions')) return;
      const codeEl = pre.querySelector('code');
      const codeText = codeEl?.textContent ?? pre.textContent ?? '';
      if (!codeText.trim()) return;

      const bar = document.createElement('div');
      bar.className = 'harness-code-actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'harness-code-action-btn';
      copyBtn.textContent = ja ? 'コピー' : 'Copy';
      copyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onCopyText(codeText);
      });
      bar.appendChild(copyBtn);

      if (onInsertCodeToEditor) {
        const insertBtn = document.createElement('button');
        insertBtn.type = 'button';
        insertBtn.className = 'harness-code-action-btn';
        insertBtn.textContent = ja ? 'エディタへ挿入' : 'Insert';
        insertBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          onInsertCodeToEditor(codeText);
        });
        bar.appendChild(insertBtn);
      }

      pre.appendChild(bar);
    });
  }, [html, ja, onCopyText, onInsertCodeToEditor]);

  if (!html) {
    return <div style={{ whiteSpace: 'pre-wrap' }}>{markdown}</div>;
  }

  return (
    <div
      ref={containerRef}
      className="harness-assistant-md"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

export const ThreadTimeline: React.FC<ThreadTimelineProps> = ({
  t,
  locale = 'ja',
  workspaceRoot,
  activeFilePath,
  activeFileTitle,
  thread,
  entries,
  compact = false,
  onChooseFolder,
  onUseCurrentFileFolder,
  onStarterPrompt,
  onExecutePlan,
  onRespondApproval,
  onAllowCommandPrefix,
  onAcceptDiff,
  onRevertDiff,
  onRevertSingleFile,
  onContinueSteps,
  onInspectFile,
  onInspectDiffFile,
  onCopyText,
  onInsertCodeToEditor,
  onForkFromEntry,
  onSelectChildThread,
}) => {
  const ja = locale === 'ja';
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [selectedQuestionOpts, setSelectedQuestionOpts] = useState<Record<string, string[]>>({});
  const [customQuestionAnswers, setCustomQuestionAnswers] = useState<Record<string, string>>({});
  const [elapsedSec, setElapsedSec] = useState<number>(0);

  const isRunning = thread?.status === 'running';

  const latestUserTs = useMemo(() => {
    for (let i = entries.length - 1; i >= 0; i--) {
      if (entries[i].kind === 'user_message') return entries[i].timestamp;
    }
    return thread?.updatedAt ?? Date.now();
  }, [entries, thread?.updatedAt]);

  useEffect(() => {
    if (!isRunning) {
      setElapsedSec(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, (Date.now() - latestUserTs) / 1000);
      setElapsedSec(diff);
    };
    tick();
    const id = window.setInterval(tick, 300);
    return () => window.clearInterval(id);
  }, [isRunning, latestUserTs]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 260) {
      el.scrollTop = el.scrollHeight;
    }
  }, [entries]);

  const groupedItems = useMemo(() => groupTimelineEntries(entries), [entries]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderSingleToolCall = (entry: Extract<HarnessTimelineEntry, { kind: 'tool_call' }>) => {
    const open = Boolean(expandedIds[entry.id]);
    return (
      <div key={entry.id} className="harness-tool-row">
        <button
          type="button"
          className="harness-compact-toggle"
          onClick={() => toggleExpand(entry.id)}
        >
          {entry.status === 'running' ? (
            <Loader2 size={13} className="harness-spin" />
          ) : entry.status === 'done' ? (
            <CheckCircle2 size={13} style={{ color: '#10b981' }} />
          ) : (
            <XCircle size={13} style={{ color: '#ef4444' }} />
          )}
          <Terminal size={12} />
          <span className="harness-tool-summary">{entry.summary}</span>
          {entry.targetPath && (
            <span
              className="harness-file-chip"
              onClick={(e) => {
                e.stopPropagation();
                if (entry.targetPath) onInspectFile(entry.targetPath);
              }}
            >
              {t.harness.tabPreview}
            </span>
          )}
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
        {open && (entry.argsPreview || entry.outputPreview) && (
          <div className="harness-expand-body">
            {entry.argsPreview ? `Args: ${entry.argsPreview}\n` : ''}
            {entry.outputPreview ? `\n${entry.outputPreview}` : ''}
          </div>
        )}
      </div>
    );
  };

  const starterCards = useMemo(() => {
    const activeLabel = activeFileTitle || activeFilePath?.split(/[/\\]/).pop();
    return [
      {
        icon: FileText,
        title: ja ? 'ドキュメントを推敲・構成改善' : 'Proofread & Structure Document',
        desc: activeLabel
          ? ja
            ? `「${activeLabel}」を読みやすく推敲し、見出し構成と表現を改善`
            : `Polish "${activeLabel}" for clarity, tone, and heading structure`
          : ja
            ? 'ワークスペース内の主要 Markdown 文書を読みやすく推敲・整理'
            : 'Polish and organize key Markdown documents in this workspace',
        prompt: activeLabel
          ? ja
            ? `「${activeLabel}」を確認し、構成・分かりやすさ・誤字脱字の観点から改善案を提案して編集してください。`
            : `Review "${activeLabel}" and improve its structure, clarity, and phrasing.`
          : ja
            ? 'このワークスペースの主要な Markdown ドキュメントを確認し、構成や表現の改善点を提案してください。'
            : 'Inspect the main Markdown documents in this workspace and suggest structural and writing improvements.',
      },
      {
        icon: Code2,
        title: ja ? 'プロジェクト全体を解説' : 'Explain This Workspace',
        desc: ja
          ? 'ディレクトリ構成・主要ファイル・技術スタックを簡潔に整理'
          : 'Summarize architecture, key files, and how everything fits together',
        prompt: ja
          ? 'このワークスペースの構成・主要ファイル・処理の流れを分かりやすくまとめてください。'
          : 'Summarize the directory structure, key files, and overall architecture of this workspace.',
      },
      {
        icon: Wrench,
        title: ja ? 'テスト実行＆エラー修正' : 'Run Tests & Fix Issues',
        desc: ja
          ? 'テストやビルドを実行し、失敗原因を特定して修正案を作成'
          : 'Run project tests/checks, diagnose failures, and fix them safely',
        prompt: ja
          ? 'プロジェクトのテストまたはビルドチェックを実行し、問題があれば原因を特定して修正してください。'
          : 'Run the project tests or build checks, diagnose any failures, and fix them.',
      },
      {
        icon: GitCompare,
        title: ja ? '現在の変更差分をレビュー' : 'Review Current Git Diff',
        desc: ja
          ? '未コミットの変更を確認し、バグ・抜け漏れ・改善点を指摘'
          : 'Inspect uncommitted Git changes for bugs, edge cases, and polish',
        prompt: ja
          ? '現在の Git の変更状態（git status / git diff）を確認し、バグや改善点がないかレビューしてください。'
          : 'Check git status and git diff, and review the current changes for potential bugs or improvements.',
      },
    ];
  }, [ja, activeFilePath, activeFileTitle]);

  if (!isTauri()) {
    return (
      <div className="harness-timeline-scroll">
        <div className="harness-empty-state">
          <div className="harness-empty-icon">
            <Bot size={22} />
          </div>
          <h3 className="harness-empty-title">{t.harness.desktopOnlyTitle}</h3>
          <p className="harness-empty-desc">{t.harness.desktopOnlyDesc}</p>
        </div>
      </div>
    );
  }

  if (!workspaceRoot && !thread) {
    return (
      <div className="harness-timeline-scroll">
        <div className="harness-empty-state">
          <div className="harness-empty-icon">
            <FolderOpen size={22} />
          </div>
          <h3 className="harness-empty-title">{t.harness.selectFolderTitle}</h3>
          <p className="harness-empty-desc">{t.harness.selectFolderDesc}</p>
          <div className="harness-empty-actions">
            <button type="button" className="primary-btn" onClick={onChooseFolder}>
              <FolderOpen size={14} />
              <span>{t.harness.openFolderBtn}</span>
            </button>
            {activeFilePath && onUseCurrentFileFolder && (
              <button
                type="button"
                className="secondary-btn"
                onClick={onUseCurrentFileFolder}
              >
                <FileCode2 size={14} />
                <span>{t.harness.useCurrentDocFolderBtn}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="harness-timeline-scroll" ref={scrollRef}>
      <div className="harness-timeline-inner">
        {entries.length === 0 ? (
          <div className="harness-empty-state" style={{ marginTop: compact ? 12 : 24 }}>
            <div className="harness-empty-icon">
              <Sparkles size={22} />
            </div>
            <h3 className="harness-empty-title">{t.harness.modeLabel}</h3>
            <p className="harness-empty-desc">{t.harness.modeHint}</p>
            {onStarterPrompt && !compact && (
              <div className="harness-starter-grid">
                {starterCards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      type="button"
                      className="harness-starter-card"
                      onClick={() => onStarterPrompt(card.prompt)}
                    >
                      <span className="harness-starter-title">
                        <Icon size={14} style={{ color: 'var(--accent)' }} />
                        <span>{card.title}</span>
                      </span>
                      <span className="harness-starter-desc">{card.desc}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          groupedItems.map((item) => {
            if (item.kind === 'tool_group') {
              const open = Boolean(expandedIds[item.id]);
              const anyRunning = item.entries.some((e) => e.status === 'running');
              const anyFailed = item.entries.some((e) => e.status === 'failed' || e.status === 'rejected');
              const summaryText = summarizeToolGroup(item.entries, ja);
              return (
                <div key={item.id} className="harness-tool-group">
                  <button
                    type="button"
                    className="harness-tool-group-toggle"
                    onClick={() => toggleExpand(item.id)}
                  >
                    {anyRunning ? (
                      <Loader2 size={13} className="harness-spin" />
                    ) : anyFailed ? (
                      <XCircle size={13} style={{ color: '#ef4444' }} />
                    ) : (
                      <CheckCircle2 size={13} style={{ color: '#10b981' }} />
                    )}
                    <Layers size={12} />
                    <span>{summaryText}</span>
                    <span className="harness-tool-group-pill">
                      {item.entries.length} {ja ? 'ステップ' : 'steps'}
                    </span>
                    {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                  {open && (
                    <div className="harness-tool-group-list">
                      {item.entries.map((sub) => renderSingleToolCall(sub))}
                    </div>
                  )}
                </div>
              );
            }

            const entry = item.entry;
            switch (entry.kind) {
              case 'user_message':
                return (
                  <div key={entry.id} className="harness-user-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div style={{ flex: 1, whiteSpace: 'pre-wrap' }}>{entry.content}</div>
                      {onForkFromEntry && (
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 22, height: 22, opacity: 0.7, flexShrink: 0 }}
                          title={ja ? 'この時点からスレッドをフォーク' : 'Fork thread from this point'}
                          onClick={() => onForkFromEntry(entry.id)}
                        >
                          <GitFork size={11} />
                        </button>
                      )}
                    </div>
                    {(entry.contextFiles.length > 0 || entry.imagesCount > 0) && (
                      <div className="harness-context-chips">
                        {entry.contextFiles.map((fp) => {
                          const name = fp.split(/[/\\]/).pop() || fp;
                          return (
                            <button
                              key={fp}
                              type="button"
                              className="harness-file-chip"
                              onClick={() => onInspectFile(fp)}
                              title={fp}
                            >
                              <FileCode2 size={11} />
                              <span>{name}</span>
                            </button>
                          );
                        })}
                        {entry.imagesCount > 0 && (
                          <span className="harness-file-chip">
                            <ImageIcon size={11} />
                            <span>
                              {entry.imagesCount} {ja ? '枚の画像' : 'image(s)'}
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );

              case 'thinking': {
                const open = Boolean(expandedIds[entry.id]);
                return (
                  <div key={entry.id} className="harness-thinking-box">
                    <button
                      type="button"
                      className="harness-compact-toggle"
                      onClick={() => toggleExpand(entry.id)}
                    >
                      {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      <Sparkles size={13} />
                      <span>{t.harness.thinkingLabel}</span>
                      {entry.streaming && <Loader2 size={11} className="harness-spin" />}
                    </button>
                    {open && <div className="harness-expand-body">{entry.content}</div>}
                  </div>
                );
              }

              case 'tool_call':
                return renderSingleToolCall(entry);

              case 'assistant_message': {
                const totalTokens = (entry.inputTokens || 0) + (entry.outputTokens || 0);
                return (
                  <div key={entry.id} className="harness-assistant-card">
                    <div className="harness-assistant-header">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Bot size={13} />
                        <span>{entry.model || thread?.provider || 'Assistant'}</span>
                        {entry.streaming && <Loader2 size={11} className="harness-spin" />}
                        {!entry.streaming && entry.durationMs && entry.durationMs > 0 ? (
                          <span className="harness-tool-group-pill" style={{ marginLeft: 0 }}>
                            {(entry.durationMs / 1000).toFixed(1)}s
                          </span>
                        ) : null}
                        {!entry.streaming && totalTokens > 0 ? (
                          <span
                            className="harness-tool-group-pill"
                            style={{ marginLeft: 0 }}
                            title={`in: ${entry.inputTokens || 0} / out: ${entry.outputTokens || 0}`}
                          >
                            {formatTokenCount(totalTokens)} tok
                          </span>
                        ) : null}
                      </span>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        {onForkFromEntry && !entry.streaming && (
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 24, height: 24 }}
                            onClick={() => onForkFromEntry(entry.id)}
                            title={ja ? 'この回答までを新しいスレッドへフォーク' : 'Fork thread up to this response'}
                          >
                            <GitFork size={12} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 24, height: 24 }}
                          onClick={() => onCopyText(entry.content)}
                          title={t.actions.copy}
                          aria-label={t.actions.copy}
                        >
                          <ClipboardCopy size={12} />
                        </button>
                      </div>
                    </div>
                    <MarkdownBubble
                      markdown={entry.content}
                      ja={ja}
                      onCopyText={onCopyText}
                      onInsertCodeToEditor={onInsertCodeToEditor}
                    />
                  </div>
                );
              }

              case 'plan_card':
                return (
                  <div key={entry.id} className="harness-plan-card">
                    <div className="harness-card-head">
                      <span className="harness-card-title">
                        <Sparkles size={14} style={{ color: 'var(--accent)' }} />
                        <span>{t.harness.planCardTitle}</span>
                      </span>
                      {entry.executed && (
                        <span className="harness-branch-chip">{t.harness.planExecutedBadge}</span>
                      )}
                    </div>
                    {entry.summary && (
                      <div style={{ fontSize: 12.5, color: 'var(--fg-secondary)' }}>
                        {entry.summary}
                      </div>
                    )}
                    {entry.steps.length > 0 && (
                      <ol className="harness-plan-steps">
                        {entry.steps.map((st, idx) => (
                          <li key={idx}>{st}</li>
                        ))}
                      </ol>
                    )}
                    {!entry.executed && (
                      <div className="harness-card-actions">
                        <button
                          type="button"
                          className="primary-btn compact-btn"
                          disabled={thread?.status === 'running'}
                          onClick={() => onExecutePlan(entry.id, entry.rawPlan)}
                        >
                          <Play size={12} />
                          <span>{t.harness.executePlanBtn}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );

              case 'approval_request': {
                const resolved = Boolean(entry.decision);
                const cmdPrefix = entry.command ? extractCommandPrefix(entry.command) : '';
                return (
                  <div key={entry.id} className="harness-approval-card">
                    <div className="harness-card-head">
                      <span className="harness-card-title">
                        <ShieldAlert size={15} style={{ color: '#f59e0b' }} />
                        <span>{entry.summary}</span>
                      </span>
                      {entry.decision && (
                        <span className="harness-branch-chip">{entry.decision}</span>
                      )}
                    </div>
                    {entry.isDirtyConflict && (
                      <div className="harness-conflict-banner">
                        <AlertTriangle size={14} />
                        <span>{t.harness.dirtyConflictWarn}</span>
                      </div>
                    )}
                    {entry.command && (
                      <pre className="harness-expand-body" style={{ margin: 0, borderRadius: 6 }}>
                        $ {entry.command}
                      </pre>
                    )}
                    {entry.diffPreview && (
                      <pre className="harness-expand-body" style={{ margin: 0, borderRadius: 6 }}>
                        {entry.diffPreview}
                      </pre>
                    )}
                    {!resolved && (
                      <div className="harness-card-actions" style={{ flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="primary-btn compact-btn"
                          onClick={() => onRespondApproval(entry.approvalId, 'allow')}
                        >
                          <Check size={12} />
                          <span>{t.harness.approveAllowBtn}</span>
                        </button>
                        {!entry.isDirtyConflict && entry.toolName !== 'run_command' && (
                          <button
                            type="button"
                            className="secondary-btn compact-btn"
                            onClick={() => onRespondApproval(entry.approvalId, 'allow_session')}
                          >
                            <span>{t.harness.approveSessionBtn}</span>
                          </button>
                        )}
                        {entry.toolName === 'run_command' && cmdPrefix && onAllowCommandPrefix && (
                          <button
                            type="button"
                            className="secondary-btn compact-btn"
                            onClick={() => onAllowCommandPrefix(entry.approvalId, cmdPrefix)}
                            title={
                              ja
                                ? `「${cmdPrefix}」で始まるコマンドを今後自動許可に追加`
                                : `Always allow commands starting with "${cmdPrefix}"`
                            }
                          >
                            <ShieldCheck size={12} />
                            <span>
                              {ja ? `「${cmdPrefix}」を今後許可` : `Always allow "${cmdPrefix}"`}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="secondary-btn compact-btn"
                          onClick={() => onRespondApproval(entry.approvalId, 'deny')}
                        >
                          <span>{t.harness.approveDenyBtn}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              }

              case 'turn_diff':
                return (
                  <div key={entry.id} className="harness-diff-card">
                    <div className="harness-card-head">
                      <span className="harness-card-title">
                        <GitCompare size={14} />
                        <span>
                          {t.harness.diffCardTitle} ({entry.files.length})
                        </span>
                      </span>
                      {entry.reverted ? (
                        <span className="harness-branch-chip">{t.harness.revertedBadge}</span>
                      ) : entry.accepted ? (
                        <span className="harness-branch-chip">{t.harness.acceptedBadge}</span>
                      ) : null}
                    </div>

                    {entry.dirtyConflicts.length > 0 && !entry.reverted && (
                      <div className="harness-conflict-banner">
                        <AlertTriangle size={14} />
                        <span>{t.harness.dirtyConflictWarn}</span>
                      </div>
                    )}

                    <div className="harness-diff-file-list">
                      {entry.files.map((f) => (
                        <div
                          key={f.path}
                          className="harness-diff-file-row"
                          role="button"
                          tabIndex={0}
                          onClick={() => onInspectDiffFile(f)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') onInspectDiffFile(f);
                          }}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {f.relativePath}
                          </span>
                          <span className="harness-diff-file-actions">
                            <span className="harness-diff-counts">
                              <span className="harness-add-count">+{f.additions}</span>
                              <span className="harness-del-count">-{f.deletions}</span>
                            </span>
                            {!entry.reverted && onRevertSingleFile && entry.files.length > 1 && (
                              <button
                                type="button"
                                className="harness-file-revert-btn"
                                title={ja ? 'このファイルだけ元に戻す' : 'Revert only this file'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRevertSingleFile(entry.id, f.path);
                                }}
                              >
                                <RotateCcw size={10} />
                                <span>{ja ? '戻す' : 'Revert'}</span>
                              </button>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>

                    {!entry.reverted && (
                      <div className="harness-card-actions">
                        {!entry.accepted && (
                          <button
                            type="button"
                            className="primary-btn compact-btn"
                            onClick={() => onAcceptDiff(entry.id)}
                          >
                            <Check size={12} />
                            <span>{t.harness.acceptChangesBtn}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="secondary-btn compact-btn"
                          onClick={() => onRevertDiff(entry.id)}
                        >
                          <RotateCcw size={12} />
                          <span>{t.harness.revertTurnBtn}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );

              case 'question_request': {
                const resolved = Boolean(entry.answer);
                const selectedOpts = selectedQuestionOpts[entry.questionId] || [];
                const customAns = customQuestionAnswers[entry.questionId] || '';

                const toggleOpt = (opt: string) => {
                  if (resolved) return;
                  if (!entry.multiSelect) {
                    onRespondApproval(entry.questionId, opt);
                    return;
                  }
                  setSelectedQuestionOpts((prev) => {
                    const cur = prev[entry.questionId] || [];
                    const next = cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt];
                    return { ...prev, [entry.questionId]: next };
                  });
                };

                const submitQuestion = () => {
                  const parts = [...selectedOpts];
                  if (customAns.trim()) parts.push(customAns.trim());
                  const finalAnswer = parts.join(', ');
                  if (!finalAnswer) return;
                  onRespondApproval(entry.questionId, finalAnswer);
                };

                return (
                  <div key={entry.id} className="harness-approval-card">
                    <div className="harness-card-head">
                      <span className="harness-card-title">
                        <HelpCircle size={15} style={{ color: 'var(--accent)' }} />
                        <span>{ja ? 'AIエージェントからの確認・質問' : 'Question from AI Agent'}</span>
                      </span>
                      {entry.answer && (
                        <span className="harness-branch-chip">{entry.answer}</span>
                      )}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--fg-primary)', margin: '6px 0 10px' }}>
                      {entry.question}
                    </div>
                    {!resolved && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {entry.options.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {entry.options.map((opt) => {
                              const isSel = selectedOpts.includes(opt);
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  className={isSel ? 'primary-btn compact-btn' : 'secondary-btn compact-btn'}
                                  onClick={() => toggleOpt(opt)}
                                >
                                  {entry.multiSelect && isSel && <Check size={11} />}
                                  <span>{opt}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                        <div style={{ display: 'flex', gap: 6 }}>
                          <input
                            type="text"
                            className="harness-popover-input"
                            value={customAns}
                            onChange={(e) =>
                              setCustomQuestionAnswers((prev) => ({
                                ...prev,
                                [entry.questionId]: e.target.value,
                              }))
                            }
                            placeholder={
                              ja ? '回答を入力（または上の選択肢をクリック）…' : 'Type an answer or pick an option above…'
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                submitQuestion();
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="primary-btn compact-btn"
                            disabled={!customAns.trim() && selectedOpts.length === 0}
                            onClick={submitQuestion}
                          >
                            <Send size={11} />
                            <span>{ja ? '回答を送信' : 'Respond'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              case 'delegated_task':
                return (
                  <div key={entry.id} className="harness-plan-card">
                    <div className="harness-card-head">
                      <span className="harness-card-title">
                        <Bot size={14} style={{ color: 'var(--accent)' }} />
                        <span>
                          {ja ? '委任サブエージェント' : 'Delegated Subagent'}: {entry.title}
                        </span>
                      </span>
                      <span className="harness-branch-chip">
                        {entry.role || 'general'} · {entry.isolation} · {entry.status}
                      </span>
                    </div>
                    {entry.summary && (
                      <div style={{ fontSize: 12.5, color: 'var(--fg-secondary)', marginTop: 4 }}>
                        {entry.summary}
                      </div>
                    )}
                    {onSelectChildThread && (
                      <div className="harness-card-actions" style={{ marginTop: 8 }}>
                        <button
                          type="button"
                          className="secondary-btn compact-btn"
                          onClick={() => onSelectChildThread(entry.childThreadId)}
                        >
                          <ExternalLink size={12} />
                          <span>{ja ? '子スレッドを開く' : 'Open Child Thread'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );

              case 'notice': {
                const isStepLimit =
                  Boolean(entry.stepLimitReached) ||
                  entry.message.includes('maximum tool steps');
                return (
                  <div
                    key={entry.id}
                    className={`harness-notice-banner ${entry.level === 'error' ? 'is-error' : ''}`}
                    style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <AlertTriangle size={14} />
                      <span>{entry.message}</span>
                    </span>
                    {isStepLimit && onContinueSteps && !isRunning && (
                      <button
                        type="button"
                        className="primary-btn compact-btn"
                        onClick={onContinueSteps}
                      >
                        <Play size={11} />
                        <span>{ja ? '続けて実行 (+16 ステップ)' : 'Continue (+16 steps)'}</span>
                      </button>
                    )}
                  </div>
                );
              }
            }
          })
        )}

        {isRunning && (
          <div className="harness-run-meta">
            <span className="harness-run-meta-dot" />
            <span>{t.harness.statusRunning}</span>
            <span>· {elapsedSec.toFixed(1)}s</span>
            {thread?.currentStep && thread.currentStep > 0 ? (
              <span>
                · Step {thread.currentStep}/{thread.maxSteps || 16}
              </span>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
};
