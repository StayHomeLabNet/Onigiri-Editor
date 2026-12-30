import { describe, expect, it } from 'vitest';
import {
  computeCanonicalSyncHash,
  decideAutoSyncAction,
  parseSettingsSyncPayload,
  stableStringify,
} from '../utils/settingsSync';
import { SETTINGS_BACKUP_FORMAT, type OnigiriSettingsBackup } from '../utils/settingsBackup';

describe('cloud folder settings sync utilities', () => {
  it('stableStringify produces identical output regardless of key order', () => {
    const a = { z: 1, a: { c: 3, b: 2 }, arr: [1, { y: 2, x: 1 }] };
    const b = { a: { b: 2, c: 3 }, arr: [1, { x: 1, y: 2 }], z: 1 };
    expect(stableStringify(a)).toBe(stableStringify(b));
  });

  it('computeCanonicalSyncHash ignores exportedAt and syncMeta timestamps', () => {
    const base1: OnigiriSettingsBackup = {
      format: SETTINGS_BACKUP_FORMAT,
      version: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      app: { mode: 'advanced', theme: 'dark', locale: 'ja' },
      customKeybindings: { save: '⌘S', 'open-file': '⌘O' },
    };
    const base2: OnigiriSettingsBackup & { syncMeta: unknown } = {
      format: SETTINGS_BACKUP_FORMAT,
      version: 1,
      exportedAt: '2026-12-31T23:59:59.000Z',
      customKeybindings: { 'open-file': '⌘O', save: '⌘S' },
      app: { locale: 'ja', theme: 'dark', mode: 'advanced' },
      syncMeta: {
        deviceId: 'dev-other',
        deviceName: 'Windows',
        contentHash: 'ignored',
        updatedAt: '2026-12-31T23:59:59.000Z',
      },
    };
    expect(computeCanonicalSyncHash(base1)).toBe(computeCanonicalSyncHash(base2));

    const modified: OnigiriSettingsBackup = {
      ...base1,
      app: { mode: 'advanced', theme: 'light', locale: 'ja' },
    };
    expect(computeCanonicalSyncHash(base1)).not.toBe(computeCanonicalSyncHash(modified));
  });

  it('keeps keys, endpoints and commands local even for old sync files', () => {
    const { payload } = parseSettingsSyncPayload(JSON.stringify({
      format: SETTINGS_BACKUP_FORMAT, version: 1, exportedAt: new Date().toISOString(),
      ai: { apiKeysExcluded: false, aiConfig: { apiKeys: { a: 'secret' }, baseUrls: { a: 'other' }, customCliCmd: 'command', model: 'local' } },
    }));
    expect(payload.ai?.aiConfig).toEqual({ model: 'local' });
    expect(payload.ai?.apiKeysExcluded).toBe(true);
  });

  it('pauses conflicting updates regardless of trigger', () => {
    for (const trigger of ['poll', 'local-change', 'manual'] as const) {
      expect(decideAutoSyncAction({ trigger, localHash: 'local', lastSyncedHash: 'base',
        remoteExists: true, remoteHash: 'remote', remoteMtimeMs: 20, lastSyncedMtimeMs: 10 })).toBe('conflict');
    }
  });

  it('parseSettingsSyncPayload validates format and returns hash', () => {
    const raw = JSON.stringify({
      format: SETTINGS_BACKUP_FORMAT,
      version: 1,
      exportedAt: '2026-12-17T00:00:00.000Z',
      app: { mode: 'basic', theme: 'sepia', locale: 'en' },
    });
    const parsed = parseSettingsSyncPayload(raw);
    expect(parsed.payload.app?.theme).toBe('sepia');
    expect(parsed.contentHash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('decideAutoSyncAction prevents write loops and chooses pull/push accurately', () => {
    // Remote missing -> always push to initialize
    expect(
      decideAutoSyncAction({
        localHash: 'aaaa1111aaaa1111',
        lastSyncedHash: '',
        lastSyncedMtimeMs: 0,
        remoteExists: false,
        remoteHash: null,
        remoteMtimeMs: 0,
        trigger: 'poll',
      })
    ).toBe('push');

    // Identical hashes -> always noop (no ping-pong loop!)
    expect(
      decideAutoSyncAction({
        localHash: 'aaaa1111aaaa1111',
        lastSyncedHash: 'aaaa1111aaaa1111',
        lastSyncedMtimeMs: 1000,
        remoteExists: true,
        remoteHash: 'aaaa1111aaaa1111',
        remoteMtimeMs: 2000,
        trigger: 'local-change',
      })
    ).toBe('noop');

    // Remote updated by another device -> poll pulls
    expect(
      decideAutoSyncAction({
        localHash: 'aaaa1111aaaa1111',
        lastSyncedHash: 'aaaa1111aaaa1111',
        lastSyncedMtimeMs: 1000,
        remoteExists: true,
        remoteHash: 'bbbb2222bbbb2222',
        remoteMtimeMs: 2000,
        trigger: 'poll',
      })
    ).toBe('pull');

    // Local edited while remote unchanged -> local-change pushes
    expect(
      decideAutoSyncAction({
        localHash: 'cccc3333cccc3333',
        lastSyncedHash: 'aaaa1111aaaa1111',
        lastSyncedMtimeMs: 1000,
        remoteExists: true,
        remoteHash: 'aaaa1111aaaa1111',
        remoteMtimeMs: 1000,
        trigger: 'local-change',
      })
    ).toBe('push');

    // First manual sync against existing cloud file -> pulls remote
    expect(
      decideAutoSyncAction({
        localHash: 'aaaa1111aaaa1111',
        lastSyncedHash: '',
        lastSyncedMtimeMs: 0,
        remoteExists: true,
        remoteHash: 'bbbb2222bbbb2222',
        remoteMtimeMs: 5000,
        trigger: 'manual',
      })
    ).toBe('pull');
  });
});
