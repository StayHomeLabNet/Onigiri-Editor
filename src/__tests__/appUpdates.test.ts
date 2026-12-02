import { describe, expect, it } from 'vitest';
import {
  buildReleaseNotesDocument,
  computeCheckIntervalMs,
  findExpectedSha256ForUrl,
  formatAssetSize,
  isNewerSemver,
  isVersionSkipped,
  normalizeVersionString,
  parseMajorVersion,
  resolvePrimaryAutoUpdateUrl,
  selectUpdateMajorTrack,
  shouldShowAutoUpdateNotification,
  shouldTriggerPeriodicUpdateCheck,
} from '../components/UpdateModal';
import type { AppUpdateInfo } from '../types';

const SAMPLE_UPDATE: AppUpdateInfo = {
  currentVersion: '1.3.3',
  latestVersion: '1.4.0',
  hasUpdate: true,
  releaseUrl: 'https://github.com/StayHomeLabNet/Onigiri-Editor/releases/tag/v1.4.0',
  releaseName: 'Onigiri Editor v1.4.0',
  publishedAt: '2026-11-22T00:00:00Z',
  notes: '### New Features\n- Auto-update support',
  downloadUrl: 'https://example.com/Onigiri.Editor_1.4.0_universal.dmg',
  autoUpdateUrl: 'https://example.com/Onigiri_Editor_v1.4.0_macos-universal.app.tar.gz',
  canInPlaceUpdate: true,
  assets: [],
  checkedAtMs: 1_700_000_000_000,
};

describe('App update & auto-update helpers', () => {
  it('normalizes version strings and checks skipped versions accurately', () => {
    expect(normalizeVersionString('v1.4.0')).toBe('1.4.0');
    expect(normalizeVersionString(' V1.4.0 ')).toBe('1.4.0');
    expect(isVersionSkipped('v1.4.0', '1.4.0')).toBe(true);
    expect(isVersionSkipped('1.4.0', 'v1.4.0')).toBe(true);
    expect(isVersionSkipped('1.4.1', '1.4.0')).toBe(false);
    expect(isVersionSkipped('1.4.0', '')).toBe(false);
  });

  it('determines whether to show auto-update notifications based on skip & dismiss state', () => {
    expect(shouldShowAutoUpdateNotification(SAMPLE_UPDATE, '', false)).toBe(true);
    expect(shouldShowAutoUpdateNotification(SAMPLE_UPDATE, '', true)).toBe(false);
    expect(shouldShowAutoUpdateNotification(SAMPLE_UPDATE, '1.4.0', false)).toBe(false);
    expect(shouldShowAutoUpdateNotification(SAMPLE_UPDATE, '1.3.9', false)).toBe(true);
    expect(
      shouldShowAutoUpdateNotification({ ...SAMPLE_UPDATE, hasUpdate: false }, '', false)
    ).toBe(false);
  });

  it('computes periodic check intervals and triggers periodic checks when elapsed', () => {
    expect(computeCheckIntervalMs(0)).toBeNull();
    expect(computeCheckIntervalMs(-1)).toBeNull();
    expect(computeCheckIntervalMs(6)).toBe(6 * 3600 * 1000);

    const sixHoursMs = 6 * 3600 * 1000;
    const baseTime = 1_700_000_000_000;

    expect(
      shouldTriggerPeriodicUpdateCheck({
        autoCheckEnabled: true,
        intervalHours: 6,
        lastCheckedAtMs: baseTime,
        nowMs: baseTime + sixHoursMs - 1000,
        isChecking: false,
      })
    ).toBe(false);

    expect(
      shouldTriggerPeriodicUpdateCheck({
        autoCheckEnabled: true,
        intervalHours: 6,
        lastCheckedAtMs: baseTime,
        nowMs: baseTime + sixHoursMs + 1000,
        isChecking: false,
      })
    ).toBe(true);

    expect(
      shouldTriggerPeriodicUpdateCheck({
        autoCheckEnabled: false,
        intervalHours: 6,
        lastCheckedAtMs: baseTime,
        nowMs: baseTime + sixHoursMs * 2,
        isChecking: false,
      })
    ).toBe(false);

    expect(
      shouldTriggerPeriodicUpdateCheck({
        autoCheckEnabled: true,
        intervalHours: 0,
        lastCheckedAtMs: baseTime,
        nowMs: baseTime + sixHoursMs * 2,
        isChecking: false,
      })
    ).toBe(false);
  });

  it('resolves primary auto-update URL and formats release notes document for editor tabs', () => {
    expect(resolvePrimaryAutoUpdateUrl(SAMPLE_UPDATE)).toBe(
      'https://example.com/Onigiri_Editor_v1.4.0_macos-universal.app.tar.gz'
    );
    expect(
      resolvePrimaryAutoUpdateUrl({
        ...SAMPLE_UPDATE,
        autoUpdateUrl: null,
      })
    ).toBe('https://example.com/Onigiri.Editor_1.4.0_universal.dmg');

    const docJa = buildReleaseNotesDocument(SAMPLE_UPDATE, 'ja');
    expect(docJa.title).toBe('Release Notes v1.4.0.md');
    expect(docJa.content).toContain('# Onigiri Editor v1.4.0');
    expect(docJa.content).toContain('Auto-update support');
    expect(formatAssetSize(21_505_280)).toBe('20.5 MB');
  });

  it('finds matching SHA-256 digest for a selected release asset URL', () => {
    const withAssets: AppUpdateInfo = {
      ...SAMPLE_UPDATE,
      assets: [
        {
          name: 'Onigiri.Editor_1.4.0_universal.dmg',
          downloadUrl: 'https://example.com/Onigiri.Editor_1.4.0_universal.dmg',
          size: 21_500_000,
          platform: 'macos',
          kind: 'dmg',
          digest: 'sha256:902be4c5d15dec9831dbd5c79161b15304277e0e03649f530205b78670986c28',
        },
      ],
    };
    expect(
      findExpectedSha256ForUrl(
        withAssets,
        'https://example.com/Onigiri.Editor_1.4.0_universal.dmg'
      )
    ).toBe('sha256:902be4c5d15dec9831dbd5c79161b15304277e0e03649f530205b78670986c28');
    expect(findExpectedSha256ForUrl(withAssets, 'https://example.com/other.dmg')).toBeNull();
  });

  it('switches between major version tracks (v1.x vs v2.x) in UpdateModal', () => {
    expect(parseMajorVersion('v1.5.8')).toBe(1);
    expect(parseMajorVersion('2.0.1')).toBe(2);

    const multiTrackInfo: AppUpdateInfo = {
      ...SAMPLE_UPDATE,
      currentVersion: '1.5.7',
      latestVersion: '1.5.8',
      tracks: [
        {
          major: 1,
          channelLabel: 'v1.x',
          latestVersion: '1.5.8',
          hasUpdate: true,
          isCurrentMajor: true,
          isMajorUpgrade: false,
          releaseUrl: 'https://github.com/StayHomeLabNet/Onigiri-Editor/releases/tag/v1.5.8',
          releaseName: 'Onigiri Editor v1.5.8',
          publishedAt: '2026-11-30T00:00:00Z',
          notes: 'v1.5.8 security fixes',
          downloadUrl: 'https://example.com/v1.5.8.dmg',
          autoUpdateUrl: 'https://example.com/v1.5.8.app.tar.gz',
          canInPlaceUpdate: true,
          assets: [],
        },
        {
          major: 2,
          channelLabel: 'v2.x',
          latestVersion: '2.0.1',
          hasUpdate: true,
          isCurrentMajor: false,
          isMajorUpgrade: true,
          releaseUrl: 'https://github.com/StayHomeLabNet/Onigiri-Editor/releases/tag/v2.0.1',
          releaseName: 'Onigiri Editor v2.0.1',
          publishedAt: '2026-11-30T00:00:00Z',
          notes: 'v2.0.1 AI Agent mode',
          downloadUrl: 'https://example.com/v2.0.1.dmg',
          autoUpdateUrl: 'https://example.com/v2.0.1.app.tar.gz',
          canInPlaceUpdate: true,
          assets: [
            {
              name: 'Onigiri.Editor_2.0.1_universal.dmg',
              downloadUrl: 'https://example.com/v2.0.1.dmg',
              size: 22_000_000,
              platform: 'macos',
              kind: 'dmg',
              digest: 'sha256:1111111111111111111111111111111111111111111111111111111111111111',
            },
          ],
        },
      ],
    };

    const v1Selected = selectUpdateMajorTrack(multiTrackInfo, 1);
    expect(v1Selected?.latestVersion).toBe('1.5.8');
    expect(v1Selected?.notes).toBe('v1.5.8 security fixes');

    const v2Selected = selectUpdateMajorTrack(multiTrackInfo, 2);
    expect(v2Selected?.latestVersion).toBe('2.0.1');
    expect(v2Selected?.notes).toBe('v2.0.1 AI Agent mode');
    expect(v2Selected?.downloadUrl).toBe('https://example.com/v2.0.1.dmg');

    expect(findExpectedSha256ForUrl(multiTrackInfo, 'https://example.com/v2.0.1.dmg')).toBe(
      'sha256:1111111111111111111111111111111111111111111111111111111111111111'
    );
  });

  it('compares semver strings accurately to avoid stale update ready badges', () => {
    expect(isNewerSemver('1.6.2', '2.0.4')).toBe(true);
    expect(isNewerSemver('2.0.4', '2.0.4')).toBe(false);
    expect(isNewerSemver('v2.0.4', 'v2.0.4')).toBe(false);
    expect(isNewerSemver('2.0.4', '1.6.2')).toBe(false);
    expect(isNewerSemver('2.0.4', '2.0.5')).toBe(true);
    expect(isNewerSemver('2.0.4', '')).toBe(false);
  });
});
