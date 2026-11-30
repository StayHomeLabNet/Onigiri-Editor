import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Check,
  CheckCircle2,
  Clock,
  CornerUpLeft,
  Edit3,
  Folder,
  GitBranch,
  GitFork,
  GitPullRequest,
  Loader2,
  MailWarning,
  MessageSquare,
  MoreHorizontal,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Translations } from '../../i18n/types';
import type { HarnessThread, Locale } from '../../types';

export type ThreadFilterTab = 'active' | 'settled' | 'snoozed' | 'archived' | 'all';

interface ThreadSidebarProps {
  t: Translations;
  locale?: Locale;
  threads: HarnessThread[];
  activeThreadId: string | null;
  workspaceRoot: string | null;
  queuedCountByThread?: Record<string, number>;
  onSelectThread: (threadId: string) => void;
  onCreateThread: (opts?: { createWorktree?: boolean; branch?: string }) => void;
  onDeleteThread: (threadId: string) => void;
  onUpdateThread?: (
    threadId: string,
    patch: {
      title?: string;
      unread?: boolean;
      pinned?: boolean;
      settled?: boolean;
      archived?: boolean;
      snoozedUntil?: number;
      clearSnooze?: boolean;
    }
  ) => void;
  onForkThread?: (threadId: string) => void;
  onMergeBackThread?: (threadId: string, targetThreadId: string) => void;
}

function formatRelativeShort(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return `${Math.floor(diffSec / 86400)}d`;
}

export const ThreadSidebar: React.FC<ThreadSidebarProps> = ({
  t,
  locale = 'ja',
  threads,
  activeThreadId,
  workspaceRoot,
  queuedCountByThread = {},
  onSelectThread,
  onCreateThread,
  onDeleteThread,
  onUpdateThread,
  onForkThread,
  onMergeBackThread,
}) => {
  const ja = locale === 'ja';
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<ThreadFilterTab>('active');
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [menuThreadId, setMenuThreadId] = useState<string | null>(null);
  const [showNewWtForm, setShowNewWtForm] = useState(false);
  const [newWtBranch, setNewWtBranch] = useState('');

  const now = Date.now();

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads.filter((th) => {
      const isSnoozed = Boolean(th.snoozedUntil && th.snoozedUntil > now);
      if (filterTab === 'active') {
        if (th.archived || th.settled || isSnoozed) return false;
      } else if (filterTab === 'settled') {
        if (!th.settled || th.archived) return false;
      } else if (filterTab === 'snoozed') {
        if (!isSnoozed) return false;
      } else if (filterTab === 'archived') {
        if (!th.archived) return false;
      }

      if (!q) return true;
      const inTitle = th.title.toLowerCase().includes(q);
      const inBranch = (th.branch || '').toLowerCase().includes(q);
      const inProv = (th.provider || '').toLowerCase().includes(q);
      const inWs = (th.workspaceRoot || '').toLowerCase().includes(q);
      const inPr = (th.prUrls || []).some((u) => u.toLowerCase().includes(q));
      const inIssue = (th.issueUrls || []).some((u) => u.toLowerCase().includes(q));
      return inTitle || inBranch || inProv || inWs || inPr || inIssue;
    });
  }, [threads, filterTab, searchQuery, now]);

  const grouped = useMemo(() => {
    const map = new Map<string, HarnessThread[]>();
    for (const th of filteredThreads) {
      const key = th.workspaceRoot || '';
      const arr = map.get(key) ?? [];
      arr.push(th);
      map.set(key, arr);
    }
    for (const [, list] of map) {
      list.sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) {
          return a.pinned ? -1 : 1;
        }
        return b.updatedAt - a.updatedAt;
      });
    }
    const entries = Array.from(map.entries());
    entries.sort(([a], [b]) => {
      if (workspaceRoot && a === workspaceRoot) return -1;
      if (workspaceRoot && b === workspaceRoot) return 1;
      return 0;
    });
    return entries;
  }, [filteredThreads, workspaceRoot]);

  const counts = useMemo(() => {
    let active = 0;
    let settled = 0;
    let snoozed = 0;
    let archived = 0;
    for (const th of threads) {
      const isSnz = Boolean(th.snoozedUntil && th.snoozedUntil > now);
      if (th.archived) archived++;
      else if (isSnz) snoozed++;
      else if (th.settled) settled++;
      else active++;
    }
    return { active, settled, snoozed, archived };
  }, [threads, now]);

  const commitRename = (threadId: string) => {
    const trimmed = editingTitle.trim();
    setEditingThreadId(null);
    if (trimmed && onUpdateThread) {
      onUpdateThread(threadId, { title: trimmed });
    }
  };

  const renderStatusIcon = (status: HarnessThread['status']) => {
    switch (status) {
      case 'running':
        return (
          <span className="harness-thread-status-icon is-running" title={t.harness.statusRunning}>
            <Loader2 size={14} className="harness-spin" />
          </span>
        );
      case 'waiting_approval':
        return (
          <span className="harness-thread-status-icon is-waiting" title={t.harness.statusWaiting}>
            <Clock size={14} />
          </span>
        );
      case 'completed':
        return (
          <span className="harness-thread-status-icon is-done" title={t.harness.statusCompleted}>
            <CheckCircle2 size={14} />
          </span>
        );
      case 'error':
        return (
          <span className="harness-thread-status-icon is-error" title={t.harness.statusError}>
            <AlertCircle size={14} />
          </span>
        );
      default:
        return (
          <span className="harness-thread-status-icon" title={t.harness.statusIdle}>
            <MessageSquare size={14} />
          </span>
        );
    }
  };

  return (
    <aside className="harness-sidebar" onClick={() => setMenuThreadId(null)}>
      <div className="harness-sidebar-header">
        <span className="harness-sidebar-title">{t.harness.threadsHeading}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            className="harness-new-thread-btn"
            disabled={!workspaceRoot}
            onClick={() => onCreateThread()}
            title={t.harness.newThread}
          >
            <Plus size={13} />
            <span>{t.harness.newThread}</span>
          </button>
          <button
            type="button"
            className={`icon-btn ${showNewWtForm ? 'is-active' : ''}`}
            style={{ width: 26, height: 26 }}
            disabled={!workspaceRoot}
            onClick={(e) => {
              e.stopPropagation();
              setShowNewWtForm((v) => !v);
            }}
            title={ja ? 'Git Worktree で新規スレッド作成' : 'New Thread in Git Worktree'}
          >
            <GitBranch size={13} />
          </button>
        </div>
      </div>

      {showNewWtForm && (
        <div
          style={{
            padding: '8px 10px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-elevated)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--fg-secondary)' }}>
            {ja ? '新規 Worktree スレッド (分離ブランチ)' : 'New Worktree Thread (Isolated Branch)'}
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            <input
              type="text"
              value={newWtBranch}
              onChange={(e) => setNewWtBranch(e.target.value)}
              placeholder={ja ? '例: feat/agent-task' : 'e.g. feat/agent-task'}
              style={{
                flex: 1,
                fontSize: 11.5,
                padding: '4px 7px',
                borderRadius: 5,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-primary)',
                color: 'var(--fg-primary)',
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  onCreateThread({
                    createWorktree: true,
                    branch: newWtBranch.trim() || undefined,
                  });
                  setNewWtBranch('');
                  setShowNewWtForm(false);
                }
              }}
            />
            <button
              type="button"
              className="primary-btn compact-btn"
              style={{ padding: '4px 8px', fontSize: 11 }}
              onClick={() => {
                onCreateThread({
                  createWorktree: true,
                  branch: newWtBranch.trim() || undefined,
                });
                setNewWtBranch('');
                setShowNewWtForm(false);
              }}
            >
              {ja ? '作成' : 'Create'}
            </button>
          </div>
        </div>
      )}

      {/* Search & Organize Filter Bar */}
      <div
        style={{
          padding: '6px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 8px',
            borderRadius: 6,
            background: 'var(--bg-primary)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <Search size={12} style={{ color: 'var(--fg-muted)', flexShrink: 0 }} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={ja ? 'スレッド・ブランチ・PRを検索…' : 'Search threads, branch, PR…'}
            style={{
              border: 'none',
              background: 'transparent',
              color: 'var(--fg-primary)',
              fontSize: 11.5,
              width: '100%',
              outline: 'none',
            }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--fg-muted)',
                padding: 0,
                cursor: 'pointer',
                display: 'inline-flex',
              }}
            >
              <X size={11} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
          {(
            [
              { id: 'active', label: ja ? '進行中' : 'Active', count: counts.active },
              { id: 'settled', label: ja ? '完了' : 'Settled', count: counts.settled },
              { id: 'snoozed', label: ja ? 'スヌーズ' : 'Snoozed', count: counts.snoozed },
              { id: 'archived', label: ja ? '保管' : 'Archived', count: counts.archived },
              { id: 'all', label: ja ? 'すべて' : 'All', count: threads.length },
            ] as Array<{ id: ThreadFilterTab; label: string; count: number }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              style={{
                fontSize: 10.5,
                padding: '2px 6px',
                borderRadius: 4,
                border: '1px solid',
                borderColor: filterTab === tab.id ? 'var(--accent)' : 'transparent',
                background: filterTab === tab.id ? 'var(--accent-subtle, rgba(59,130,246,0.14))' : 'transparent',
                color: filterTab === tab.id ? 'var(--fg-primary)' : 'var(--fg-muted)',
                cursor: 'pointer',
                fontWeight: filterTab === tab.id ? 600 : 400,
              }}
            >
              {tab.label}
              {tab.count > 0 ? ` (${tab.count})` : ''}
            </button>
          ))}
        </div>
      </div>

      <div className="harness-thread-list">
        {grouped.length === 0 ? (
          <div style={{ padding: '20px 10px', fontSize: 12, color: 'var(--fg-muted)', textAlign: 'center' }}>
            {searchQuery
              ? ja
                ? '一致するスレッドがありません'
                : 'No matching threads'
              : t.harness.noThreads}
          </div>
        ) : (
          grouped.map(([wsPath, groupThreads]) => {
            const folderName = wsPath.split(/[/\\]/).filter(Boolean).pop() || wsPath;
            return (
              <div key={wsPath} className="harness-project-group">
                <div className="harness-project-group-header" title={wsPath}>
                  <Folder size={12} />
                  <span>{folderName}</span>
                </div>
                {groupThreads.map((th) => {
                  const isActive = th.id === activeThreadId;
                  const qCount = queuedCountByThread[th.id] || 0;
                  const prCount = (th.prUrls?.length || 0) + (th.issueUrls?.length || 0);
                  const isMenuOpen = menuThreadId === th.id;

                  return (
                    <div
                      key={th.id}
                      role="button"
                      tabIndex={0}
                      className={`harness-thread-item ${isActive ? 'is-active' : ''}`}
                      style={{ position: 'relative' }}
                      onClick={() => onSelectThread(th.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setMenuThreadId(isMenuOpen ? null : th.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectThread(th.id);
                        }
                      }}
                    >
                      {renderStatusIcon(th.status)}
                      <div className="harness-thread-item-body">
                        {editingThreadId === th.id ? (
                          <input
                            type="text"
                            value={editingTitle}
                            autoFocus
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            onBlur={() => commitRename(th.id)}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') commitRename(th.id);
                              if (e.key === 'Escape') setEditingThreadId(null);
                            }}
                            style={{
                              width: '100%',
                              fontSize: 12,
                              padding: '1px 4px',
                              borderRadius: 4,
                              border: '1px solid var(--accent)',
                              background: 'var(--bg-primary)',
                              color: 'var(--fg-primary)',
                            }}
                          />
                        ) : (
                          <div
                            className="harness-thread-item-title"
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setEditingThreadId(th.id);
                              setEditingTitle(th.title);
                            }}
                            style={{ display: 'flex', alignItems: 'center', gap: 4 }}
                          >
                            {th.pinned && (
                              <Pin size={10} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                            )}
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {th.title}
                            </span>
                          </div>
                        )}
                        <div className="harness-thread-item-meta" style={{ flexWrap: 'wrap', gap: 4 }}>
                          <span>{th.provider}</span>
                          {th.branch && <span>· {th.branch}</span>}
                          {th.worktreePath && (
                            <span
                              title={th.worktreePath}
                              style={{
                                fontSize: 9.5,
                                padding: '0 4px',
                                borderRadius: 3,
                                background: 'rgba(16, 185, 129, 0.15)',
                                color: '#10b981',
                                fontWeight: 600,
                              }}
                            >
                              WT
                            </span>
                          )}
                          {prCount > 0 && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 2,
                                fontSize: 9.5,
                                color: 'var(--accent)',
                              }}
                            >
                              <GitPullRequest size={10} />
                              {prCount}
                            </span>
                          )}
                          {qCount > 0 && (
                            <span
                              style={{
                                fontSize: 9.5,
                                padding: '0 4px',
                                borderRadius: 3,
                                background: 'rgba(245, 158, 11, 0.16)',
                                color: '#f59e0b',
                                fontWeight: 600,
                              }}
                            >
                              Q:{qCount}
                            </span>
                          )}
                          <span style={{ marginLeft: 'auto' }}>{formatRelativeShort(th.updatedAt)}</span>
                        </div>
                      </div>
                      {th.unread && <span className="harness-unread-dot" />}
                      <button
                        type="button"
                        className="harness-thread-delete-btn"
                        title={ja ? 'スレッド操作' : 'Thread Actions'}
                        aria-label="Thread Actions"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuThreadId(isMenuOpen ? null : th.id);
                        }}
                      >
                        <MoreHorizontal size={13} />
                      </button>

                      {isMenuOpen && (
                        <div
                          className="editor-context-menu"
                          style={{
                            position: 'absolute',
                            top: 32,
                            right: 8,
                            zIndex: 120,
                            minWidth: 175,
                          }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="editor-ctx-item"
                            onClick={() => {
                              setMenuThreadId(null);
                              setEditingThreadId(th.id);
                              setEditingTitle(th.title);
                            }}
                          >
                            <Edit3 size={12} />
                            <span className="editor-ctx-label">{ja ? '名前を変更' : 'Rename'}</span>
                          </button>

                          {onUpdateThread && (
                            <>
                              <button
                                type="button"
                                className="editor-ctx-item"
                                onClick={() => {
                                  setMenuThreadId(null);
                                  onUpdateThread(th.id, { pinned: !th.pinned });
                                }}
                              >
                                <Pin size={12} />
                                <span className="editor-ctx-label">
                                  {th.pinned
                                    ? ja
                                      ? 'ピン留め解除'
                                      : 'Unpin'
                                    : ja
                                      ? 'ピン留め'
                                      : 'Pin'}
                                </span>
                              </button>

                              <button
                                type="button"
                                className="editor-ctx-item"
                                onClick={() => {
                                  setMenuThreadId(null);
                                  onUpdateThread(th.id, { settled: !th.settled });
                                }}
                              >
                                <Check size={12} />
                                <span className="editor-ctx-label">
                                  {th.settled
                                    ? ja
                                      ? '進行中に戻す (Unsettle)'
                                      : 'Unsettle'
                                    : ja
                                      ? '完了にする (Settle)'
                                      : 'Settle'}
                                </span>
                              </button>

                              <button
                                type="button"
                                className="editor-ctx-item"
                                onClick={() => {
                                  setMenuThreadId(null);
                                  if (th.snoozedUntil && th.snoozedUntil > now) {
                                    onUpdateThread(th.id, { clearSnooze: true });
                                  } else {
                                    onUpdateThread(th.id, {
                                      snoozedUntil: Date.now() + 3600 * 1000,
                                    });
                                  }
                                }}
                              >
                                <Clock size={12} />
                                <span className="editor-ctx-label">
                                  {th.snoozedUntil && th.snoozedUntil > now
                                    ? ja
                                      ? 'スヌーズ解除'
                                      : 'Unsnooze'
                                    : ja
                                      ? '1時間スヌーズ'
                                      : 'Snooze 1h'}
                                </span>
                              </button>

                              <button
                                type="button"
                                className="editor-ctx-item"
                                onClick={() => {
                                  setMenuThreadId(null);
                                  onUpdateThread(th.id, { archived: !th.archived });
                                }}
                              >
                                <Archive size={12} />
                                <span className="editor-ctx-label">
                                  {th.archived
                                    ? ja
                                      ? 'アーカイブ解除'
                                      : 'Unarchive'
                                    : ja
                                      ? 'アーカイブ'
                                      : 'Archive'}
                                </span>
                              </button>

                              <button
                                type="button"
                                className="editor-ctx-item"
                                onClick={() => {
                                  setMenuThreadId(null);
                                  onUpdateThread(th.id, { unread: !th.unread });
                                }}
                              >
                                <MailWarning size={12} />
                                <span className="editor-ctx-label">
                                  {th.unread
                                    ? ja
                                      ? '既読にする'
                                      : 'Mark Read'
                                    : ja
                                      ? '未読にする'
                                      : 'Mark Unread'}
                                </span>
                              </button>
                            </>
                          )}

                          {onForkThread && (
                            <>
                              <div className="editor-ctx-sep" />
                              <button
                                type="button"
                                className="editor-ctx-item"
                                onClick={() => {
                                  setMenuThreadId(null);
                                  onForkThread(th.id);
                                }}
                              >
                                <GitFork size={12} />
                                <span className="editor-ctx-label">
                                  {ja ? 'スレッドをフォーク (Fork)' : 'Fork Thread'}
                                </span>
                              </button>
                            </>
                          )}

                          {onMergeBackThread && th.parentThreadId && (
                            <button
                              type="button"
                              className="editor-ctx-item"
                              onClick={() => {
                                setMenuThreadId(null);
                                if (th.parentThreadId) {
                                  onMergeBackThread(th.id, th.parentThreadId);
                                }
                              }}
                            >
                              <CornerUpLeft size={12} />
                              <span className="editor-ctx-label">
                                {ja ? '親スレッドへ結果をマージ' : 'Merge Back to Parent'}
                              </span>
                            </button>
                          )}

                          <div className="editor-ctx-sep" />
                          <button
                            type="button"
                            className="editor-ctx-item"
                            style={{ color: '#ef4444' }}
                            onClick={() => {
                              setMenuThreadId(null);
                              if (window.confirm(t.harness.deleteThreadConfirm)) {
                                onDeleteThread(th.id);
                              }
                            }}
                          >
                            <Trash2 size={12} />
                            <span className="editor-ctx-label">{ja ? '削除' : 'Delete'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
