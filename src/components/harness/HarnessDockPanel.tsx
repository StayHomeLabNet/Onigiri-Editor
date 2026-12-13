import React from 'react';
import { Maximize2, Minimize2, Plus } from 'lucide-react';
import type { Translations } from '../../i18n/types';
import type {
  AiCapabilities,
  AiProviderConfig,
  AiProviderId,
  HarnessPermissionMode,
  HarnessQueuedMessage,
  HarnessSkillItem,
  HarnessThread,
  HarnessTimelineEntry,
  Locale,
  WorkspaceEntry,
} from '../../types';
import { HarnessComposer, type AttachedImageItem } from './HarnessComposer';
import { ThreadTimeline } from './ThreadTimeline';

export interface HarnessDockPanelProps {
  t: Translations;
  locale: Locale;
  workspaceRoot: string | null;
  workspaceEntries: WorkspaceEntry[];
  activeEditorFilePath?: string | null;
  activeEditorFileTitle?: string;
  activeEditorSelection?: string;
  aiConfig: AiProviderConfig;
  onAiConfigChange: (next: AiProviderConfig) => void;
  capabilities: AiCapabilities | null;
  threads: HarnessThread[];
  activeThread: HarnessThread | null;
  activeTimeline: HarnessTimelineEntry[];
  activeQueue?: HarnessQueuedMessage[];
  skills?: HarnessSkillItem[];
  onChooseFolder: () => void;
  onSelectThread: (threadId: string) => void;
  onCreateThread: () => void;
  onExpandToFullHarness: () => void;
  onUpdateThreadSettings: (
    threadId: string,
    patch: { provider?: string; model?: string; permissionMode?: HarnessPermissionMode }
  ) => Promise<HarnessThread>;
  onSendPrompt: (params: {
    threadId?: string | null;
    workspaceRoot: string;
    content: string;
    provider?: string;
    model?: string;
    permissionMode?: HarnessPermissionMode;
    contextFiles?: string[];
    images?: AttachedImageItem[];
    executePlanEntryId?: string;
    freshContext?: boolean;
  }) => Promise<HarnessThread>;
  onSteerPrompt?: (params: {
    threadId: string;
    workspaceRoot: string;
    content: string;
    provider?: string;
    model?: string;
    permissionMode?: HarnessPermissionMode;
    contextFiles?: string[];
    images?: AttachedImageItem[];
    freshContext?: boolean;
  }) => Promise<HarnessThread>;
  onEnqueuePrompt?: (
    threadId: string,
    item: {
      text: string;
      contextFiles?: string[];
      images?: AttachedImageItem[];
      freshContext?: boolean;
    }
  ) => void;
  onCancelTurn: (threadId: string) => Promise<void>;
  onRespondApproval: (approvalId: string, decision: string) => Promise<void>;
  onAddCommandAllowPrefix?: (prefix: string) => void;
  onAcceptTurn: (threadId: string, diffEntryId: string) => Promise<void>;
  onRevertTurn: (threadId: string, diffEntryId: string) => Promise<string[]>;
  onRevertSingleFile?: (threadId: string, diffEntryId: string, filePath: string) => Promise<string>;
  onCompactThread?: (threadId: string) => Promise<HarnessThread>;
  onOpenFileInEditor: (filePath: string) => void;
  onInsertCodeToEditor: (code: string) => void;
  onCopyText: (text: string) => void;
  onNotify: (msg: string) => void;
}

export const HarnessDockPanel: React.FC<HarnessDockPanelProps> = ({
  t,
  locale,
  workspaceRoot,
  workspaceEntries,
  activeEditorFilePath,
  activeEditorFileTitle,
  activeEditorSelection,
  aiConfig,
  onAiConfigChange,
  capabilities,
  threads,
  activeThread,
  activeTimeline,
  activeQueue = [],
  skills = [],
  onChooseFolder,
  onSelectThread,
  onCreateThread,
  onExpandToFullHarness,
  onUpdateThreadSettings,
  onSendPrompt,
  onSteerPrompt,
  onEnqueuePrompt,
  onCancelTurn,
  onRespondApproval,
  onAddCommandAllowPrefix,
  onAcceptTurn,
  onRevertTurn,
  onRevertSingleFile,
  onCompactThread,
  onOpenFileInEditor,
  onInsertCodeToEditor,
  onCopyText,
  onNotify,
}) => {
  const ja = locale === 'ja';
  const effectiveWorkspaceRoot =
    activeThread?.worktreePath || activeThread?.workspaceRoot || workspaceRoot;
  const effectiveProvider = (activeThread?.provider || aiConfig.provider) as AiProviderId;
  const effectiveModel =
    activeThread?.model ??
    aiConfig.models?.[effectiveProvider] ??
    aiConfig.model ??
    '';
  const effectivePermMode: HarnessPermissionMode = activeThread?.permissionMode || 'auto-edits';
  const isRunning =
    activeThread?.status === 'running' || activeThread?.status === 'waiting_approval';

  const handleSend = (
    content: string,
    contextFiles: string[],
    opts?: {
      images?: AttachedImageItem[];
      freshContext?: boolean;
      mode?: 'auto' | 'queue' | 'steer';
    }
  ) => {
    if (!effectiveWorkspaceRoot) return;
    const mode = opts?.mode ?? 'auto';
    if (mode === 'queue' && activeThread && onEnqueuePrompt) {
      onEnqueuePrompt(activeThread.id, {
        text: content,
        contextFiles,
        images: opts?.images,
        freshContext: opts?.freshContext,
      });
      return;
    }
    if (mode === 'steer' && activeThread && onSteerPrompt) {
      void onSteerPrompt({
        threadId: activeThread.id,
        workspaceRoot: effectiveWorkspaceRoot,
        content,
        provider: effectiveProvider,
        model: effectiveModel,
        permissionMode: effectivePermMode,
        contextFiles,
        images: opts?.images,
        freshContext: opts?.freshContext,
      }).catch((err) => onNotify(String(err)));
      return;
    }
    void onSendPrompt({
      threadId: activeThread?.id ?? null,
      workspaceRoot: effectiveWorkspaceRoot,
      content,
      provider: effectiveProvider,
      model: effectiveModel,
      permissionMode: effectivePermMode,
      contextFiles,
      images: opts?.images,
      freshContext: opts?.freshContext,
    }).catch((err) => onNotify(String(err)));
  };

  return (
    <div className="harness-dock-shell">
      <div className="harness-dock-bar">
        <select
          className="harness-dock-select"
          value={activeThread?.id || ''}
          onChange={(e) => {
            if (e.target.value) onSelectThread(e.target.value);
          }}
          aria-label={t.harness.threadsHeading}
        >
          {threads.length === 0 ? (
            <option value="">{t.harness.noThreads}</option>
          ) : (
            threads
              .filter((th) => !th.archived)
              .slice(0, 40)
              .map((th) => (
                <option key={th.id} value={th.id}>
                  {th.title}
                </option>
              ))
          )}
        </select>

        <button
          type="button"
          className="icon-btn"
          style={{ width: 26, height: 26 }}
          disabled={!workspaceRoot}
          onClick={onCreateThread}
          title={t.harness.newThread}
        >
          <Plus size={13} />
        </button>

        {activeThread && onCompactThread && (
          <button
            type="button"
            className="icon-btn"
            style={{ width: 26, height: 26 }}
            onClick={() => {
              void onCompactThread(activeThread.id)
                .then(() =>
                  onNotify(
                    ja ? 'コンテキストを圧縮しました (/compact)' : 'Compacted context (/compact)'
                  )
                )
                .catch((err) => onNotify(String(err)));
            }}
            title={ja ? '会話を要約・圧縮 (/compact)' : 'Compact context (/compact)'}
          >
            <Minimize2 size={13} />
          </button>
        )}

        <button
          type="button"
          className="icon-btn"
          style={{ width: 26, height: 26 }}
          onClick={onExpandToFullHarness}
          title={ja ? 'AI エージェント画面（フル画面）で開く' : 'Open in full AI Agent workspace'}
        >
          <Maximize2 size={13} />
        </button>
      </div>

      <ThreadTimeline
        t={t}
        locale={locale}
        workspaceRoot={effectiveWorkspaceRoot}
        activeFilePath={activeEditorFilePath}
        activeFileTitle={activeEditorFileTitle}
        thread={activeThread}
        entries={activeTimeline}
        compact
        onChooseFolder={onChooseFolder}
        onExecutePlan={(entryId, rawPlan) => {
          if (!effectiveWorkspaceRoot || !activeThread) return;
          void onSendPrompt({
            threadId: activeThread.id,
            workspaceRoot: effectiveWorkspaceRoot,
            content: `Execute the approved plan:\n\n${rawPlan}`,
            permissionMode: 'auto-edits',
            executePlanEntryId: entryId,
          }).catch((err) => onNotify(String(err)));
        }}
        onRespondApproval={(aid, dec) => {
          void onRespondApproval(aid, dec).catch((err) => onNotify(String(err)));
        }}
        onAllowCommandPrefix={(aid, prefix) => {
          onAddCommandAllowPrefix?.(prefix);
          void onRespondApproval(aid, 'allow').catch((err) => onNotify(String(err)));
        }}
        onAcceptDiff={(diffId) => {
          if (!activeThread) return;
          void onAcceptTurn(activeThread.id, diffId).catch((err) => onNotify(String(err)));
        }}
        onRevertDiff={(diffId) => {
          if (!activeThread) return;
          void onRevertTurn(activeThread.id, diffId)
            .then(() => onNotify(t.harness.revertedToast))
            .catch((err) => onNotify(String(err)));
        }}
        onRevertSingleFile={
          onRevertSingleFile
            ? (diffId, fp) => {
                if (!activeThread) return;
                void onRevertSingleFile(activeThread.id, diffId, fp)
                  .then(() =>
                    onNotify(
                      ja
                        ? `ファイルを元に戻しました: ${fp.split(/[/\\]/).pop()}`
                        : `Reverted: ${fp.split(/[/\\]/).pop()}`
                    )
                  )
                  .catch((err) => onNotify(String(err)));
              }
            : undefined
        }
        onContinueSteps={() =>
          handleSend(
            ja ? '残りのステップを続けて完了させてください。' : 'Continue and finish the remaining steps.',
            []
          )
        }
        onInspectFile={onOpenFileInEditor}
        onInspectDiffFile={(f) => onOpenFileInEditor(f.path)}
        onCopyText={onCopyText}
        onInsertCodeToEditor={onInsertCodeToEditor}
        onSelectChildThread={onSelectThread}
      />

      <HarnessComposer
        t={t}
        locale={locale}
        disabled={!effectiveWorkspaceRoot}
        isRunning={isRunning}
        provider={effectiveProvider}
        model={effectiveModel}
        permissionMode={effectivePermMode}
        aiConfig={aiConfig}
        capabilities={capabilities}
        workspaceEntries={workspaceEntries}
        activeEditorFilePath={activeEditorFilePath}
        activeEditorFileTitle={activeEditorFileTitle}
        activeEditorSelection={activeEditorSelection}
        skills={skills}
        queuedMessages={activeQueue}
        onSelectProviderAndModel={(nextProv, nextModel) => {
          onAiConfigChange({
            ...aiConfig,
            provider: nextProv,
            model: nextModel,
            models: { ...(aiConfig.models || {}), [nextProv]: nextModel },
          });
          if (activeThread) {
            void onUpdateThreadSettings(activeThread.id, {
              provider: nextProv,
              model: nextModel,
            }).catch(() => {});
          }
        }}
        onChangePermissionMode={(nextMode) => {
          if (activeThread) {
            void onUpdateThreadSettings(activeThread.id, { permissionMode: nextMode }).catch(
              () => {}
            );
          }
        }}
        onSend={handleSend}
        onStop={() => {
          if (activeThread) void onCancelTurn(activeThread.id);
        }}
        onSlashAction={(act) => {
          if (act === 'compact' && activeThread && onCompactThread) {
            void onCompactThread(activeThread.id).catch((err) => onNotify(String(err)));
          } else {
            onExpandToFullHarness();
          }
        }}
      />
    </div>
  );
};
