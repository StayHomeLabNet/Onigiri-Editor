import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiCleanOptions,
  AiProviderConfig,
  AppMode,
  EditorSettings,
  InlineAiPresetItem,
  Locale,
  ThemeId,
} from '../types';
import {
  getHostOs,
  isTauri,
  openFolderInFileManager,
  pickDirectoryDialog,
  settingsSyncDetectCloudFolders,
  settingsSyncRead,
  settingsSyncWrite,
  type CloudFolderCandidate,
} from '../utils/platform';
import { INLINE_AI_PRESETS_KEY } from '../utils/session';
import type {
  BackupExportOptions,
  BackupImportSelection,
  OnigiriSettingsBackup,
} from '../utils/settingsBackup';
import {
  buildSettingsSyncPayload,
  decideAutoSyncAction,
  getOrCreateSyncDeviceId,
  loadSettingsSyncConfig,
  parseSettingsSyncPayload,
  saveSettingsSyncConfig,
  type SettingsSyncConfig,
} from '../utils/settingsSync';
import type { CustomSnippetRecord } from '../utils/snippets';
import { loadCustomTemplates } from '../utils/templates';

export type SettingsSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export interface SettingsSyncRemoteInfo {
  exists: boolean;
  filePath: string;
  modifiedMs: number;
  size: number;
  deviceName?: string;
  updatedAt?: string;
}

export interface UseSettingsSyncParams {
  mode: AppMode;
  theme: ThemeId;
  locale: Locale;
  settings: EditorSettings;
  aiConfig: AiProviderConfig;
  cleanOptions: AiCleanOptions;
  customSnippets: CustomSnippetRecord[];
  customKeybindings: Record<string, string>;
  onApplyBackupImport: (
    backup: OnigiriSettingsBackup,
    selection: BackupImportSelection
  ) => Promise<void> | void;
  runWithHiddenNativeBrowser: <T>(fn: () => Promise<T>) => Promise<T>;
  notify: (msg: string) => void;
  pulledToast: string;
  pushedToast: string;
  errorPrefix: string;
}

export interface SettingsSyncController {
  config: SettingsSyncConfig;
  status: SettingsSyncStatus;
  lastError: string | null;
  remoteInfo: SettingsSyncRemoteInfo | null;
  detectedFolders: CloudFolderCandidate[];
  updateConfig: (patch: Partial<SettingsSyncConfig>) => void;
  pickFolder: () => Promise<void>;
  selectFolder: (path: string) => Promise<void>;
  refreshRemoteInfo: (folderPath?: string) => Promise<SettingsSyncRemoteInfo | null>;
  syncNow: () => Promise<'pushed' | 'pulled' | 'noop' | 'error'>;
  pushNow: () => Promise<boolean>;
  pullNow: () => Promise<boolean>;
  openFolder: () => Promise<void>;
}

function readInlineAiPresets(): InlineAiPresetItem[] {
  try {
    const raw = localStorage.getItem(INLINE_AI_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as InlineAiPresetItem[]) : [];
  } catch {
    return [];
  }
}

export function useSettingsSync({
  mode,
  theme,
  locale,
  settings,
  aiConfig,
  cleanOptions,
  customSnippets,
  customKeybindings,
  onApplyBackupImport,
  runWithHiddenNativeBrowser,
  notify,
  pulledToast,
  pushedToast,
  errorPrefix,
}: UseSettingsSyncParams): SettingsSyncController {
  const [config, setConfig] = useState<SettingsSyncConfig>(() => loadSettingsSyncConfig());
  const [status, setStatus] = useState<SettingsSyncStatus>('idle');
  const [lastError, setLastError] = useState<string | null>(null);
  const [remoteInfo, setRemoteInfo] = useState<SettingsSyncRemoteInfo | null>(null);
  const [detectedFolders, setDetectedFolders] = useState<CloudFolderCandidate[]>([]);

  const configRef = useRef(config);
  configRef.current = config;

  const deviceIdRef = useRef<string>(getOrCreateSyncDeviceId());
  const deviceName = useMemo(() => {
    const os = getHostOs();
    return os === 'macos' ? 'macOS' : os === 'windows' ? 'Windows' : 'Linux';
  }, []);

  const isApplyingRemoteRef = useRef(false);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Persist sync config locally whenever it changes
  useEffect(() => {
    saveSettingsSyncConfig(config);
  }, [config]);

  // Detect common cloud folders once on desktop startup
  useEffect(() => {
    if (!isTauri()) return;
    void settingsSyncDetectCloudFolders().then((folders) => {
      if (mountedRef.current) setDetectedFolders(folders);
    });
  }, []);

  const buildLocalBundle = useCallback(
    (cfg: SettingsSyncConfig) => {
      const exportOpts: BackupExportOptions = {
        includeAppAndEditor: cfg.includeAppAndEditor,
        includeAi: cfg.includeAi,
        excludeApiKeys: cfg.excludeApiKeys,
        includeSnippets: cfg.includeSnippets,
        includeTemplates: cfg.includeTemplates,
        includeKeybindings: cfg.includeKeybindings,
      };
      return buildSettingsSyncPayload(
        {
          mode,
          theme,
          locale,
          settings,
          aiConfig,
          cleanOptions,
          inlineAiPresets: readInlineAiPresets(),
          customSnippets,
          customTemplates: loadCustomTemplates(),
          customKeybindings,
        },
        exportOpts,
        {
          deviceId: deviceIdRef.current,
          deviceName,
        }
      );
    },
    [
      mode,
      theme,
      locale,
      settings,
      aiConfig,
      cleanOptions,
      customSnippets,
      customKeybindings,
      deviceName,
    ]
  );

  // Keep a ref to latest buildLocalBundle so interval/focus callbacks never go stale
  const buildLocalBundleRef = useRef(buildLocalBundle);
  buildLocalBundleRef.current = buildLocalBundle;

  const onApplyBackupImportRef = useRef(onApplyBackupImport);
  onApplyBackupImportRef.current = onApplyBackupImport;

  const updateConfig = useCallback((patch: Partial<SettingsSyncConfig>) => {
    setConfig((prev) => {
      const next: SettingsSyncConfig = {
        ...prev,
        ...patch,
      };
      if (patch.folderPath !== undefined && patch.folderPath !== prev.folderPath) {
        // Switching folder resets sync baseline so the new folder is inspected cleanly
        next.lastSyncedHash = '';
        next.lastSyncedMtimeMs = 0;
        next.lastSyncedAt = null;
      }
      configRef.current = next;
      return next;
    });
  }, []);

  const refreshRemoteInfo = useCallback(
    async (overrideFolderPath?: string): Promise<SettingsSyncRemoteInfo | null> => {
      if (!isTauri()) return null;
      const cfg = configRef.current;
      const folder = (overrideFolderPath ?? cfg.folderPath).trim();
      if (!folder) {
        setRemoteInfo(null);
        return null;
      }
      try {
        const res = await settingsSyncRead(folder, cfg.fileName);
        let deviceNameMeta: string | undefined;
        let updatedAtMeta: string | undefined;
        if (res.exists && res.content) {
          try {
            const parsed = parseSettingsSyncPayload(res.content);
            deviceNameMeta = parsed.payload.syncMeta?.deviceName;
            updatedAtMeta = parsed.payload.syncMeta?.updatedAt || parsed.payload.exportedAt;
          } catch {
            // malformed json will be surfaced when attempting pull/sync
          }
        }
        const info: SettingsSyncRemoteInfo = {
          exists: res.exists,
          filePath: res.filePath,
          modifiedMs: res.modifiedMs,
          size: res.size,
          deviceName: deviceNameMeta,
          updatedAt: updatedAtMeta,
        };
        if (mountedRef.current) setRemoteInfo(info);
        return info;
      } catch (err) {
        if (mountedRef.current) {
          setLastError(err instanceof Error ? err.message : String(err));
        }
        return null;
      }
    },
    []
  );

  const pushNow = useCallback(
    async (silent = false): Promise<boolean> => {
      if (!isTauri()) return false;
      const cfg = configRef.current;
      const folder = cfg.folderPath.trim();
      if (!folder) return false;
      if (inFlightRef.current) return false;
      inFlightRef.current = true;
      if (mountedRef.current) {
        setStatus('syncing');
        setLastError(null);
      }
      try {
        const { contentHash, jsonText } = buildLocalBundleRef.current(cfg);
        const res = await settingsSyncWrite(folder, jsonText, cfg.fileName);
        const nowIso = new Date().toISOString();
        if (mountedRef.current) {
          setConfig((prev) => {
            const next = {
              ...prev,
              lastSyncedAt: nowIso,
              lastSyncedMtimeMs: res.modifiedMs,
              lastSyncedHash: contentHash,
            };
            configRef.current = next;
            return next;
          });
          setRemoteInfo({
            exists: true,
            filePath: res.filePath,
            modifiedMs: res.modifiedMs,
            size: res.size,
            deviceName,
            updatedAt: nowIso,
          });
          setStatus('synced');
        }
        if (!silent) notify(pushedToast);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (mountedRef.current) {
          setStatus('error');
          setLastError(msg);
        }
        if (!silent) notify(`${errorPrefix}${msg}`);
        return false;
      } finally {
        inFlightRef.current = false;
      }
    },
    [deviceName, errorPrefix, notify, pushedToast]
  );

  const pullNow = useCallback(
    async (silent = false): Promise<boolean> => {
      if (!isTauri()) return false;
      const cfg = configRef.current;
      const folder = cfg.folderPath.trim();
      if (!folder) return false;
      if (inFlightRef.current) return false;
      inFlightRef.current = true;
      if (mountedRef.current) {
        setStatus('syncing');
        setLastError(null);
      }
      try {
        const res = await settingsSyncRead(folder, cfg.fileName);
        if (!res.exists || !res.content) {
          if (mountedRef.current) {
            setStatus('idle');
            setRemoteInfo({
              exists: false,
              filePath: res.filePath,
              modifiedMs: 0,
              size: 0,
            });
          }
          return false;
        }
        const { payload, contentHash } = parseSettingsSyncPayload(res.content);
        const selection: BackupImportSelection = {
          restoreAppAndEditor: cfg.includeAppAndEditor && Boolean(payload.app || payload.editorSettings),
          restoreAi: cfg.includeAi && Boolean(payload.ai),
          restoreSnippets: cfg.includeSnippets && Array.isArray(payload.customSnippets),
          restoreTemplates: cfg.includeTemplates && Array.isArray(payload.customTemplates),
          restoreKeybindings: cfg.includeKeybindings && Boolean(payload.customKeybindings),
          mergeCustomItems: cfg.mergeCustomItems,
        };

        isApplyingRemoteRef.current = true;
        try {
          await onApplyBackupImportRef.current(payload, selection);
        } finally {
          window.setTimeout(() => {
            isApplyingRemoteRef.current = false;
          }, 800);
        }

        const nowIso = new Date().toISOString();
        if (mountedRef.current) {
          setConfig((prev) => {
            const next = {
              ...prev,
              lastSyncedAt: nowIso,
              lastSyncedMtimeMs: res.modifiedMs,
              lastSyncedHash: contentHash,
            };
            configRef.current = next;
            return next;
          });
          setRemoteInfo({
            exists: true,
            filePath: res.filePath,
            modifiedMs: res.modifiedMs,
            size: res.size,
            deviceName: payload.syncMeta?.deviceName,
            updatedAt: payload.syncMeta?.updatedAt || payload.exportedAt,
          });
          setStatus('synced');
        }
        if (!silent) notify(pulledToast);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (mountedRef.current) {
          setStatus('error');
          setLastError(msg);
        }
        if (!silent) notify(`${errorPrefix}${msg}`);
        return false;
      } finally {
        inFlightRef.current = false;
      }
    },
    [errorPrefix, notify, pulledToast]
  );

  const runAutoSync = useCallback(
    async (
      trigger: 'poll' | 'local-change' | 'manual',
      silent: boolean
    ): Promise<'pushed' | 'pulled' | 'noop' | 'error'> => {
      if (!isTauri()) return 'noop';
      const cfg = configRef.current;
      const folder = cfg.folderPath.trim();
      if (!folder) return 'noop';
      if (trigger !== 'manual' && !cfg.enabled) return 'noop';
      if (inFlightRef.current) return 'noop';

      inFlightRef.current = true;
      if (mountedRef.current && trigger === 'manual') {
        setStatus('syncing');
        setLastError(null);
      }

      try {
        const local = buildLocalBundleRef.current(cfg);
        const remoteRes = await settingsSyncRead(folder, cfg.fileName);

        let remoteHash: string | null = null;
        let remotePayload: ReturnType<typeof parseSettingsSyncPayload>['payload'] | null = null;
        if (remoteRes.exists && remoteRes.content) {
          const parsed = parseSettingsSyncPayload(remoteRes.content);
          remoteHash = parsed.contentHash;
          remotePayload = parsed.payload;
          if (mountedRef.current) {
            setRemoteInfo({
              exists: true,
              filePath: remoteRes.filePath,
              modifiedMs: remoteRes.modifiedMs,
              size: remoteRes.size,
              deviceName: parsed.payload.syncMeta?.deviceName,
              updatedAt: parsed.payload.syncMeta?.updatedAt || parsed.payload.exportedAt,
            });
          }
        } else if (mountedRef.current) {
          setRemoteInfo({
            exists: false,
            filePath: remoteRes.filePath,
            modifiedMs: 0,
            size: 0,
          });
        }

        const decision = decideAutoSyncAction({
          localHash: local.contentHash,
          lastSyncedHash: cfg.lastSyncedHash,
          lastSyncedMtimeMs: cfg.lastSyncedMtimeMs,
          remoteExists: remoteRes.exists,
          remoteHash,
          remoteMtimeMs: remoteRes.modifiedMs,
          trigger,
        });

        if (decision === 'conflict') {
          throw new Error(locale === 'ja'
            ? '両方の設定が変更されています。自動同期を保留しました。「クラウドへ保存」または「クラウドから読込」で選択してください。'
            : 'Both copies changed. Sync paused. Choose Save to cloud or Load from cloud.');
        }
        if (decision === 'noop') {
          if (remoteRes.exists && remoteHash === local.contentHash && cfg.lastSyncedHash !== local.contentHash) {
            const nowIso = new Date().toISOString();
            if (mountedRef.current) {
              setConfig((prev) => {
                const next = {
                  ...prev,
                  lastSyncedAt: nowIso,
                  lastSyncedMtimeMs: remoteRes.modifiedMs,
                  lastSyncedHash: local.contentHash,
                };
                configRef.current = next;
                return next;
              });
            }
          }
          if (mountedRef.current) {
            setStatus('synced');
            setLastError(null);
          }
          return 'noop';
        }

        if (decision === 'push') {
          if (mountedRef.current) setStatus('syncing');
          const writeRes = await settingsSyncWrite(folder, local.jsonText, cfg.fileName);
          const nowIso = new Date().toISOString();
          if (mountedRef.current) {
            setConfig((prev) => {
              const next = {
                ...prev,
                lastSyncedAt: nowIso,
                lastSyncedMtimeMs: writeRes.modifiedMs,
                lastSyncedHash: local.contentHash,
              };
              configRef.current = next;
              return next;
            });
            setRemoteInfo({
              exists: true,
              filePath: writeRes.filePath,
              modifiedMs: writeRes.modifiedMs,
              size: writeRes.size,
              deviceName,
              updatedAt: nowIso,
            });
            setStatus('synced');
            setLastError(null);
          }
          if (!silent) notify(pushedToast);
          return 'pushed';
        }

        // decision === 'pull'
        if (remotePayload && remoteHash) {
          if (mountedRef.current) setStatus('syncing');
          const selection: BackupImportSelection = {
            restoreAppAndEditor:
              cfg.includeAppAndEditor && Boolean(remotePayload.app || remotePayload.editorSettings),
            restoreAi: cfg.includeAi && Boolean(remotePayload.ai),
            restoreSnippets: cfg.includeSnippets && Array.isArray(remotePayload.customSnippets),
            restoreTemplates: cfg.includeTemplates && Array.isArray(remotePayload.customTemplates),
            restoreKeybindings: cfg.includeKeybindings && Boolean(remotePayload.customKeybindings),
            mergeCustomItems: cfg.mergeCustomItems,
          };
          isApplyingRemoteRef.current = true;
          try {
            await onApplyBackupImportRef.current(remotePayload, selection);
          } finally {
            window.setTimeout(() => {
              isApplyingRemoteRef.current = false;
            }, 800);
          }
          const nowIso = new Date().toISOString();
          if (mountedRef.current) {
            setConfig((prev) => {
              const next = {
                ...prev,
                lastSyncedAt: nowIso,
                lastSyncedMtimeMs: remoteRes.modifiedMs,
                lastSyncedHash: remoteHash,
              };
              configRef.current = next;
              return next;
            });
            setStatus('synced');
            setLastError(null);
          }
          notify(pulledToast);
          return 'pulled';
        }
        return 'noop';
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (mountedRef.current) {
          setStatus('error');
          setLastError(msg);
        }
        if (!silent) notify(`${errorPrefix}${msg}`);
        return 'error';
      } finally {
        inFlightRef.current = false;
      }
    },
    [deviceName, errorPrefix, notify, pulledToast, pushedToast, locale]
  );

  // Refresh remote metadata whenever folderPath changes
  useEffect(() => {
    if (!isTauri()) return;
    if (config.folderPath.trim()) {
      void refreshRemoteInfo(config.folderPath);
    } else {
      setRemoteInfo(null);
    }
  }, [config.folderPath, config.fileName, refreshRemoteInfo]);

  const [templateRevision, setTemplateRevision] = useState(0);
  useEffect(() => {
    const changed = () => {
      if (!isApplyingRemoteRef.current && config.includeTemplates) setTemplateRevision(v => v + 1);
    };
    window.addEventListener('onigiri:templates-changed', changed);
    return () => window.removeEventListener('onigiri:templates-changed', changed);
  }, [config.includeTemplates]);

  // Debounced auto-push when local settings change
  useEffect(() => {
    if (!isTauri() || !config.enabled || !config.folderPath.trim()) return;
    if (isApplyingRemoteRef.current) return;

    const timer = window.setTimeout(() => {
      if (isApplyingRemoteRef.current) return;
      void runAutoSync('local-change', true);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [
    config.enabled,
    config.folderPath,
    config.fileName,
    config.includeAppAndEditor,
    config.includeAi,
    templateRevision,
    config.excludeApiKeys,
    config.includeSnippets,
    config.includeTemplates,
    config.includeKeybindings,
    mode,
    theme,
    locale,
    settings,
    aiConfig,
    cleanOptions,
    customSnippets,
    customKeybindings,
    runAutoSync,
  ]);

  // Periodic polling + window focus check when enabled
  useEffect(() => {
    if (!isTauri() || !config.enabled || !config.folderPath.trim()) return;

    // Run initial poll shortly after enabling or app startup
    const startupTimer = window.setTimeout(() => {
      void runAutoSync('poll', true);
    }, 1200);

    const intervalMs = Math.max(5, config.pollIntervalSec) * 1000;
    const interval = window.setInterval(() => {
      void runAutoSync('poll', true);
    }, intervalMs);

    const onFocus = () => {
      void runAutoSync('poll', true);
    };
    window.addEventListener('focus', onFocus);

    return () => {
      window.clearTimeout(startupTimer);
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [config.enabled, config.folderPath, config.fileName, config.pollIntervalSec, runAutoSync]);

  const selectFolder = useCallback(
    async (path: string) => {
      const trimmed = path.trim();
      updateConfig({ folderPath: trimmed });
      if (trimmed) {
        await refreshRemoteInfo(trimmed);
      }
    },
    [refreshRemoteInfo, updateConfig]
  );

  const pickFolder = useCallback(async () => {
    if (!isTauri()) return;
    const selected = await runWithHiddenNativeBrowser(() => pickDirectoryDialog());
    if (selected) {
      await selectFolder(selected);
    }
  }, [runWithHiddenNativeBrowser, selectFolder]);

  const openFolder = useCallback(async () => {
    const folder = configRef.current.folderPath.trim();
    if (!folder) return;
    await openFolderInFileManager(folder);
  }, []);

  return {
    config,
    status,
    lastError,
    remoteInfo,
    detectedFolders,
    updateConfig,
    pickFolder,
    selectFolder,
    refreshRemoteInfo,
    syncNow: () => runAutoSync('manual', false),
    pushNow: () => pushNow(false),
    pullNow: () => pullNow(false),
    openFolder,
  };
}
