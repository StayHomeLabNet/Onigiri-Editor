import {
  buildSettingsBackupPayload,
  parseSettingsBackupJson,
  type BackupExportOptions,
  type OnigiriSettingsBackup,
} from './settingsBackup';
import type {
  AiCleanOptions,
  AiProviderConfig,
  AppMode,
  DocumentTemplate,
  EditorSettings,
  InlineAiPresetItem,
  Locale,
  ThemeId,
} from '../types';
import type { CustomSnippetRecord } from './snippets';

export const SETTINGS_SYNC_CONFIG_KEY = 'onigiri-markdown.settings-sync-config';
export const SETTINGS_SYNC_DEVICE_ID_KEY = 'onigiri-markdown.settings-sync-device-id';
export const DEFAULT_SYNC_FILE_NAME = 'onigiri-settings-sync.json';

export interface SettingsSyncMeta {
  deviceId: string;
  deviceName: string;
  contentHash: string;
  updatedAt: string;
}

export interface OnigiriSettingsSyncPayload extends OnigiriSettingsBackup {
  syncMeta?: SettingsSyncMeta;
}

export interface SettingsSyncConfig {
  enabled: boolean;
  folderPath: string;
  fileName: string;
  includeAppAndEditor: boolean;
  includeAi: boolean;
  excludeApiKeys: boolean;
  includeSnippets: boolean;
  includeTemplates: boolean;
  includeKeybindings: boolean;
  mergeCustomItems: boolean;
  pollIntervalSec: number;
  lastSyncedAt: string | null;
  lastSyncedMtimeMs: number;
  lastSyncedHash: string;
}

export const DEFAULT_SETTINGS_SYNC_CONFIG: SettingsSyncConfig = {
  enabled: false,
  folderPath: '',
  fileName: DEFAULT_SYNC_FILE_NAME,
  includeAppAndEditor: true,
  includeAi: true,
  excludeApiKeys: true,
  includeSnippets: true,
  includeTemplates: true,
  includeKeybindings: true,
  mergeCustomItems: true,
  pollIntervalSec: 15,
  lastSyncedAt: null,
  lastSyncedMtimeMs: 0,
  lastSyncedHash: '',
};

export function loadSettingsSyncConfig(): SettingsSyncConfig {
  try {
    const raw = localStorage.getItem(SETTINGS_SYNC_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS_SYNC_CONFIG };
    const parsed = JSON.parse(raw) as Partial<SettingsSyncConfig>;
    const poll =
      typeof parsed.pollIntervalSec === 'number' && Number.isFinite(parsed.pollIntervalSec)
        ? Math.max(5, Math.min(300, Math.round(parsed.pollIntervalSec)))
        : DEFAULT_SETTINGS_SYNC_CONFIG.pollIntervalSec;
    return {
      ...DEFAULT_SETTINGS_SYNC_CONFIG,
      ...parsed,
      folderPath: typeof parsed.folderPath === 'string' ? parsed.folderPath : '',
      fileName:
        typeof parsed.fileName === 'string' && parsed.fileName.trim().endsWith('.json')
          ? parsed.fileName.trim()
          : DEFAULT_SYNC_FILE_NAME,
      pollIntervalSec: poll,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      lastSyncedMtimeMs:
        typeof parsed.lastSyncedMtimeMs === 'number' && Number.isFinite(parsed.lastSyncedMtimeMs)
          ? parsed.lastSyncedMtimeMs
          : 0,
      lastSyncedHash: typeof parsed.lastSyncedHash === 'string' ? parsed.lastSyncedHash : '',
    };
  } catch {
    return { ...DEFAULT_SETTINGS_SYNC_CONFIG };
  }
}

export function saveSettingsSyncConfig(config: SettingsSyncConfig): void {
  try {
    localStorage.setItem(SETTINGS_SYNC_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

export function getOrCreateSyncDeviceId(): string {
  try {
    const existing = localStorage.getItem(SETTINGS_SYNC_DEVICE_ID_KEY);
    if (existing && existing.trim().length >= 8) {
      return existing.trim();
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(SETTINGS_SYNC_DEVICE_ID_KEY, generated);
    return generated;
  } catch {
    return `dev-${Date.now().toString(36)}`;
  }
}

/**
 * Deterministic JSON serialization with sorted object keys so identical settings
 * always produce the exact same hash regardless of property insertion order.
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : stableStringify(item))).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

/**
 * Computes a deterministic 64-bit hex fingerprint (dual 32-bit FNV-1a) of the
 * backup payload excluding volatile metadata (`exportedAt` and `syncMeta`).
 */
export function computeCanonicalSyncHash(backup: OnigiriSettingsBackup): string {
  const { exportedAt: _ignoredExportedAt, ...rest } = backup as OnigiriSettingsSyncPayload;
  const cleaned: Record<string, unknown> = { ...rest };
  delete cleaned.syncMeta;
  const canonical = stableStringify(cleaned);

  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < canonical.length; i++) {
    const c = canonical.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hex1}${hex2}`;
}

export function buildSettingsSyncPayload(
  source: {
    mode: AppMode;
    theme: ThemeId;
    locale: Locale;
    settings: EditorSettings;
    aiConfig: AiProviderConfig;
    cleanOptions: AiCleanOptions;
    inlineAiPresets: InlineAiPresetItem[];
    customSnippets: CustomSnippetRecord[];
    customTemplates: DocumentTemplate[];
    customKeybindings: Record<string, string>;
  },
  options: BackupExportOptions,
  device: { deviceId: string; deviceName: string }
): { payload: OnigiriSettingsSyncPayload; contentHash: string; jsonText: string } {
  const base = buildSettingsBackupPayload(source, options);
  protectSync(base);
  const contentHash = computeCanonicalSyncHash(base);
  const nowIso = base.exportedAt;
  const payload: OnigiriSettingsSyncPayload = {
    ...base,
    syncMeta: {
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      contentHash,
      updatedAt: nowIso,
    },
  };
  return {
    payload,
    contentHash,
    jsonText: `${JSON.stringify(payload, null, 2)}\n`,
  };
}

function protectSync(payload: OnigiriSettingsBackup) {
  if (payload.ai) {
    payload.ai.apiKeysExcluded = true;
    const config = payload.ai.aiConfig;
    if (config) {
      delete config.apiKeys;
      delete config.baseUrls;
      delete config.customCliCmd;
    }
  }
}

export function parseSettingsSyncPayload(rawText: string): {
  payload: OnigiriSettingsSyncPayload;
  contentHash: string;
} {
  const parsed = parseSettingsBackupJson(rawText) as OnigiriSettingsSyncPayload;
  protectSync(parsed);
  const contentHash = computeCanonicalSyncHash(parsed);
  return { payload: parsed, contentHash };
}

export type AutoSyncDecision = 'noop' | 'pull' | 'push' | 'conflict';

export interface SyncDecisionInput {
  localHash: string;
  lastSyncedHash: string;
  lastSyncedMtimeMs: number;
  remoteExists: boolean;
  remoteHash: string | null;
  remoteMtimeMs: number;
  trigger: 'poll' | 'local-change' | 'manual';
}

/**
 * Pure decision function for automatic cloud-folder synchronization.
 * Guarantees no infinite write loops: when localHash === remoteHash, always returns 'noop'.
 */
export function decideAutoSyncAction(input: SyncDecisionInput): AutoSyncDecision {
  const {
    localHash,
    lastSyncedHash,
    lastSyncedMtimeMs,
    remoteExists,
    remoteHash,
    remoteMtimeMs,
    trigger,
  } = input;

  if (!remoteExists || !remoteHash) {
    // Remote file doesn't exist yet -> push local settings to initialize it.
    return 'push';
  }

  if (localHash === remoteHash) {
    return 'noop';
  }

  const remoteChangedSinceLastSync = remoteHash !== lastSyncedHash;
  const localChangedSinceLastSync = lastSyncedHash !== '' && localHash !== lastSyncedHash;
  if (localChangedSinceLastSync && remoteChangedSinceLastSync) return 'conflict';
  if (!lastSyncedHash) return 'pull';

  if (trigger === 'poll') {
    // Background poll only pulls when remote actually differs from last synced baseline.
    if (remoteChangedSinceLastSync && remoteMtimeMs >= lastSyncedMtimeMs) {
      return 'pull';
    }
    return 'noop';
  }

  if (trigger === 'local-change') {
    // Local settings changed; only push if local actually diverged from lastSyncedHash.
    if (!localChangedSinceLastSync && lastSyncedHash !== '') {
      return 'noop';
    }
    // If remote also changed externally while we weren't looking and is newer than last sync,
    // still push the user's explicit just-made local change (last-writer-wins on explicit edit).
    return 'push';
  }

  // Manual "Sync Now":
  // - If never synced before and remote exists, pull remote? Wait: if localChanged && !remoteChanged -> push.
  // - If remoteChanged && !localChanged -> pull.
  // - If both changed or never synced -> if remote has a newer mtime than lastSyncedMtimeMs and local wasn't edited, pull; otherwise push.
  if (localChangedSinceLastSync && !remoteChangedSinceLastSync) {
    return 'push';
  }
  if (remoteChangedSinceLastSync && !localChangedSinceLastSync) {
    return 'pull';
  }
  return lastSyncedHash === '' ? 'pull' : 'push';
}
