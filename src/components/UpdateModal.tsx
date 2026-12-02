import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  Power,
  RefreshCw,
  Rocket,
  ShieldCheck,
  SkipForward,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AppUpdateDownloadResult,
  AppUpdateInfo,
  AppUpdateProgressEvent,
  AppUpdateTrack,
  EditorSettings,
  Locale,
  UpdateAvailableBehavior,
} from '../types';
import type { Translations } from '../i18n/types';
import { renderMarkdownToHtml } from '../utils/markdown';

export function normalizeVersionString(raw: string | undefined | null): string {
  return (raw || '').trim().replace(/^[vV]+/, '');
}

export function isNewerSemver(
  currentVersion: string | undefined | null,
  candidateVersion: string | undefined | null
): boolean {
  const curParts = normalizeVersionString(currentVersion)
    .split('.')
    .map((p) => Number.parseInt(p, 10));
  const candParts = normalizeVersionString(candidateVersion)
    .split('.')
    .map((p) => Number.parseInt(p, 10));
  if (
    curParts.length < 3 ||
    candParts.length < 3 ||
    curParts.slice(0, 3).some(Number.isNaN) ||
    candParts.slice(0, 3).some(Number.isNaN)
  ) {
    return false;
  }
  for (let i = 0; i < 3; i += 1) {
    if (candParts[i] !== curParts[i]) {
      return candParts[i] > curParts[i];
    }
  }
  return false;
}

export function isVersionSkipped(
  latestVersion: string | undefined | null,
  skippedVersion: string | undefined | null
): boolean {
  const lat = normalizeVersionString(latestVersion);
  const skip = normalizeVersionString(skippedVersion);
  if (!lat || !skip) return false;
  return lat === skip;
}

export function shouldShowAutoUpdateNotification(
  info: AppUpdateInfo | null | undefined,
  skippedVersion: string | undefined | null,
  dismissed: boolean
): boolean {
  if (!info || !info.hasUpdate) return false;
  if (dismissed) return false;
  if (isVersionSkipped(info.latestVersion, skippedVersion)) return false;
  return true;
}

export function computeCheckIntervalMs(hours: number | undefined | null): number | null {
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours <= 0) {
    return null;
  }
  const clampedHours = Math.max(1, Math.min(168, hours));
  return Math.round(clampedHours * 60 * 60 * 1000);
}

export function shouldTriggerPeriodicUpdateCheck(params: {
  autoCheckEnabled: boolean;
  intervalHours?: number | null;
  lastCheckedAtMs?: number | null;
  nowMs: number;
  isChecking: boolean;
}): boolean {
  if (!params.autoCheckEnabled || params.isChecking) return false;
  const intervalMs = computeCheckIntervalMs(params.intervalHours);
  if (intervalMs === null) return false;
  if (!params.lastCheckedAtMs || params.lastCheckedAtMs <= 0) return true;
  return params.nowMs - params.lastCheckedAtMs >= intervalMs;
}

export function formatUpdateCheckTime(
  checkedAtMs: number | undefined | null,
  locale: Locale
): string | null {
  if (!checkedAtMs || !Number.isFinite(checkedAtMs) || checkedAtMs <= 0) return null;
  try {
    const dt = new Date(checkedAtMs);
    return dt.toLocaleTimeString(locale === 'ja' ? 'ja-JP' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return null;
  }
}

export function formatAssetSize(bytes: number | undefined | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function resolvePrimaryAutoUpdateUrl(info: AppUpdateInfo | null | undefined): string | null {
  if (!info) return null;
  return info.autoUpdateUrl || info.downloadUrl || null;
}

export function findExpectedSha256ForUrl(
  info: AppUpdateInfo | null | undefined,
  url: string | null | undefined
): string | null {
  if (!info || !url) return null;
  const directMatch = info.assets?.find((a) => a.downloadUrl === url);
  if (directMatch?.digest) return directMatch.digest;
  if (info.tracks) {
    for (const track of info.tracks) {
      const trackMatch = track.assets?.find((a) => a.downloadUrl === url);
      if (trackMatch?.digest) return trackMatch.digest;
    }
  }
  return null;
}

export function parseMajorVersion(raw: string | undefined | null): number | null {
  const norm = normalizeVersionString(raw);
  if (!norm) return null;
  const majorStr = norm.split('.')[0];
  const n = Number.parseInt(majorStr, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function selectUpdateMajorTrack(
  info: AppUpdateInfo | null | undefined,
  targetMajor: number | null | undefined
): AppUpdateInfo | null {
  if (!info) return null;
  if (!targetMajor || !info.tracks || info.tracks.length === 0) return info;
  const track = info.tracks.find((t) => t.major === targetMajor);
  if (!track) return info;
  return {
    ...info,
    latestVersion: track.latestVersion,
    hasUpdate: track.hasUpdate,
    releaseUrl: track.releaseUrl,
    releaseName: track.releaseName,
    publishedAt: track.publishedAt,
    notes: track.notes,
    downloadUrl: track.downloadUrl,
    autoUpdateUrl: track.autoUpdateUrl,
    canInPlaceUpdate: track.canInPlaceUpdate,
    assets: track.assets ?? [],
  };
}

export function buildReleaseNotesDocument(info: AppUpdateInfo, locale: Locale): {
  title: string;
  content: string;
} {
  const version = normalizeVersionString(info.latestVersion) || info.latestVersion;
  const title = `Release Notes v${version}.md`;
  const publishedLine = info.publishedAt
    ? locale === 'ja'
      ? `> 公開日: ${info.publishedAt.slice(0, 10)} / GitHub: ${info.releaseUrl}\n\n`
      : `> Published: ${info.publishedAt.slice(0, 10)} / GitHub: ${info.releaseUrl}\n\n`
    : `> GitHub: ${info.releaseUrl}\n\n`;
  const body = (info.notes || '').trim();
  const header = `# ${info.releaseName || `Onigiri Editor v${version}`}\n\n`;
  return {
    title,
    content: `${header}${publishedLine}${body || (locale === 'ja' ? '（詳細ノートなし）' : '(No release notes)')}\n`,
  };
}

export interface UpdateModalProps {
  t: Translations;
  locale: Locale;
  open: boolean;
  onClose: () => void;
  updateInfo: AppUpdateInfo | null;
  checkingUpdates: boolean;
  onCheckUpdates: () => void;
  updateProgress: AppUpdateProgressEvent | null;
  downloadedUpdate: AppUpdateDownloadResult | null;
  downloadedVersion?: string | null;
  applyOnQuitPath?: string | null;
  isDownloadingUpdate: boolean;
  isApplyingUpdate: boolean;
  dirtyTabCount?: number;
  pendingRestartFilePath?: string | null;
  onCancelDownload?: () => void;
  onToggleApplyOnQuit?: (filePath?: string | null) => void;
  onConfirmSaveAllAndUpdate?: () => void;
  onConfirmRestartWithoutSaving?: () => void;
  onCancelPendingRestart?: () => void;
  onAutoUpdateNow: (targetInfo?: AppUpdateInfo, forceRedownload?: boolean) => void;
  onDownloadInstaller: (url?: string, fileName?: string) => void;
  onApplyDownloadedUpdate: (filePath: string, restartApp: boolean) => void;
  onRevealDownloadedUpdate: (filePath: string) => void;
  onOpenReleaseNotesInTab: (info: AppUpdateInfo) => void;
  onOpenInBuiltinBrowser?: (url: string) => void;
  onOpenExternalUrl: (url: string) => void;
  onCopyUrl: (url: string) => void;
  onSkipVersion: (version: string) => void;
  onUnskipVersion: () => void;
  onRemindLater: () => void;
  settings: EditorSettings;
  onSettingsChange: (next: EditorSettings) => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  t,
  locale,
  open,
  onClose,
  updateInfo,
  checkingUpdates,
  onCheckUpdates,
  updateProgress,
  downloadedUpdate,
  downloadedVersion,
  applyOnQuitPath,
  isDownloadingUpdate,
  isApplyingUpdate,
  dirtyTabCount = 0,
  pendingRestartFilePath,
  onCancelDownload,
  onToggleApplyOnQuit,
  onConfirmSaveAllAndUpdate,
  onConfirmRestartWithoutSaving,
  onCancelPendingRestart,
  onAutoUpdateNow,
  onDownloadInstaller,
  onApplyDownloadedUpdate,
  onRevealDownloadedUpdate,
  onOpenReleaseNotesInTab,
  onOpenInBuiltinBrowser,
  onOpenExternalUrl,
  onCopyUrl,
  onSkipVersion,
  onUnskipVersion,
  onRemindLater,
  settings,
  onSettingsChange,
}) => {
  const [showAllAssets, setShowAllAssets] = useState(false);
  const [renderedNotesHtml, setRenderedNotesHtml] = useState('');
  const [selectedMajor, setSelectedMajor] = useState<number | null>(() =>
    parseMajorVersion(updateInfo?.latestVersion || updateInfo?.currentVersion)
  );

  useEffect(() => {
    if (!updateInfo) return;
    const tracks = updateInfo.tracks ?? [];
    if (tracks.length === 0) {
      setSelectedMajor(parseMajorVersion(updateInfo.latestVersion || updateInfo.currentVersion));
      return;
    }
    setSelectedMajor((prev) => {
      if (prev && tracks.some((tr) => tr.major === prev)) return prev;
      return (
        parseMajorVersion(updateInfo.latestVersion) ??
        parseMajorVersion(updateInfo.currentVersion) ??
        tracks[0].major
      );
    });
  }, [updateInfo]);

  const activeInfo = selectUpdateMajorTrack(updateInfo, selectedMajor);

  useEffect(() => {
    let cancelled = false;
    const raw = activeInfo?.notes?.trim();
    if (!raw) {
      setRenderedNotesHtml('');
      return;
    }
    void renderMarkdownToHtml(raw)
      .then((html) => {
        if (!cancelled) setRenderedNotesHtml(html);
      })
      .catch(() => {
        if (!cancelled) setRenderedNotesHtml('');
      });
    return () => {
      cancelled = true;
    };
  }, [activeInfo?.notes]);

  if (!open) return null;

  const ja = locale === 'ja';
  const currentVersion =
    activeInfo?.currentVersion || t.versionLabel.replace(/^v/i, '');
  const currentMajor = parseMajorVersion(currentVersion);
  const latestVersion = activeInfo?.latestVersion || currentVersion;
  const activeMajor = parseMajorVersion(latestVersion) ?? currentMajor;
  const isDifferentMajorTrack =
    currentMajor !== null && activeMajor !== null && currentMajor !== activeMajor;
  const hasUpdate = Boolean(activeInfo?.hasUpdate);
  const isSameVersion = Boolean(activeInfo && !hasUpdate && !isDifferentMajorTrack);
  const isSkipped = isVersionSkipped(latestVersion, settings.skippedUpdateVersion);
  const lastCheckedTime = formatUpdateCheckTime(activeInfo?.checkedAtMs, locale);
  const publishedDate = activeInfo?.publishedAt
    ? activeInfo.publishedAt.slice(0, 10)
    : null;
  const assets = activeInfo?.assets || [];
  const tracks: AppUpdateTrack[] = updateInfo?.tracks || [];
  const percent = updateProgress?.percent ?? 0;
  const isApplyOnQuitScheduled = Boolean(
    applyOnQuitPath && downloadedUpdate?.filePath && applyOnQuitPath === downloadedUpdate.filePath
  );

  const handleNotesClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const anchor = (e.target as HTMLElement | null)?.closest('a');
    if (anchor) {
      const href = anchor.getAttribute('href');
      if (href && /^https?:\/\//i.test(href)) {
        e.preventDefault();
        onOpenExternalUrl(href);
      }
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="update-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={t.updates.modalTitle}
      >
        <div className="update-modal-header">
          <div className="update-modal-title-row">
            <Sparkles size={18} className="update-modal-title-icon" />
            <h3>{t.updates.modalTitle}</h3>
            {hasUpdate ? (
              <span className="update-pill-badge is-new">
                {t.updates.statusBadgeAvailable.replace('{version}', latestVersion)}
              </span>
            ) : updateInfo ? (
              <span className="update-pill-badge is-ok">
                <CheckCircle2 size={12} />
                <span>{t.updates.upToDateLabel.replace('{version}', currentVersion)}</span>
              </span>
            ) : null}
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="update-modal-body">
          {/* Unsaved Changes Guard before restart */}
          {pendingRestartFilePath && dirtyTabCount > 0 && (
            <div className="update-unsaved-guard-card" role="alert">
              <div className="update-unsaved-guard-head">
                <AlertTriangle size={16} className="update-unsaved-guard-icon" />
                <div>
                  <div className="update-unsaved-guard-title">
                    {t.updates.unsavedGuardTitle.replace('{count}', String(dirtyTabCount))}
                  </div>
                  <div className="update-unsaved-guard-desc">{t.updates.unsavedGuardDesc}</div>
                </div>
              </div>
              <div className="update-unsaved-guard-actions">
                <button
                  type="button"
                  className="primary-btn compact-btn"
                  disabled={isApplyingUpdate}
                  onClick={onConfirmSaveAllAndUpdate}
                >
                  <Rocket size={13} />
                  <span>{t.updates.saveAllAndUpdateBtn}</span>
                </button>
                <button
                  type="button"
                  className="secondary-btn compact-btn"
                  disabled={isApplyingUpdate}
                  onClick={onConfirmRestartWithoutSaving}
                >
                  <span>{t.updates.restartWithoutSavingBtn}</span>
                </button>
                <button
                  type="button"
                  className="secondary-btn compact-btn"
                  onClick={onCancelPendingRestart}
                >
                  <span>{t.updates.cancelRestartBtn}</span>
                </button>
              </div>
            </div>
          )}

          {/* Major Version Series Selector (v1.x vs v2.x etc.) */}
          {tracks.length > 0 && (
            <div
              className="update-major-tracks-card"
              style={{
                padding: '10px 12px',
                borderRadius: 9,
                border: '1px solid var(--border)',
                background: 'var(--bg-elevated)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--fg-secondary)',
                }}
              >
                <span>
                  {ja
                    ? 'メジャーバージョン系列の選択（v1系 / v2系）'
                    : 'Select Major Version Series (v1.x / v2.x)'}
                </span>
                <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--fg-muted)' }}>
                  {ja
                    ? `現在ご利用中: v${currentVersion} (v${currentMajor ?? 1}系)`
                    : `Installed: v${currentVersion} (v${currentMajor ?? 1}.x)`}
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${Math.min(tracks.length, 3)}, minmax(0, 1fr))`,
                  gap: 8,
                }}
                role="tablist"
              >
                {tracks.map((tr) => {
                  const isSelected = tr.major === activeMajor;
                  const seriesDesc =
                    tr.major === 1
                      ? ja
                        ? '標準エディタ系列（AIエージェントなし）'
                        : 'Standard Editor Series'
                      : tr.major === 2
                        ? ja
                          ? 'AIエージェント搭載系列'
                          : 'AI Agent Workspace Series'
                        : `${tr.channelLabel} Series`;
                  return (
                    <button
                      key={tr.major}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setSelectedMajor(tr.major)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: 4,
                        padding: '9px 11px',
                        borderRadius: 8,
                        border: isSelected
                          ? '1.5px solid var(--accent)'
                          : '1px solid var(--border)',
                        background: isSelected ? 'var(--bg-panel)' : 'transparent',
                        color: 'var(--fg-primary)',
                        cursor: 'pointer',
                        textAlign: 'left',
                        boxShadow: isSelected ? 'var(--shadow-sm)' : 'none',
                        transition: 'all 0.14s ease',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          width: '100%',
                          gap: 6,
                        }}
                      >
                        <strong style={{ fontSize: 13 }}>
                          {ja ? `v${tr.major}系` : `v${tr.major}.x`}{' '}
                          <span style={{ color: 'var(--accent)' }}>v{tr.latestVersion}</span>
                        </strong>
                        <div style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
                          {tr.isCurrentMajor && (
                            <span
                              style={{
                                fontSize: 10,
                                padding: '1px 6px',
                                borderRadius: 999,
                                background: 'rgba(148, 163, 184, 0.16)',
                                color: 'var(--fg-secondary)',
                                fontWeight: 600,
                              }}
                            >
                              {ja ? '現在の系列' : 'Current Series'}
                            </span>
                          )}
                          {tr.isMajorUpgrade && (
                            <span
                              style={{
                                fontSize: 10,
                                padding: '1px 6px',
                                borderRadius: 999,
                                background: 'rgba(139, 92, 246, 0.18)',
                                color: 'var(--accent)',
                                fontWeight: 600,
                              }}
                            >
                              {ja ? 'メジャー更新' : 'Major Upgrade'}
                            </span>
                          )}
                          {tr.hasUpdate ? (
                            <span
                              style={{
                                fontSize: 10,
                                padding: '1px 6px',
                                borderRadius: 999,
                                background: 'rgba(16, 185, 129, 0.16)',
                                color: '#10b981',
                                fontWeight: 600,
                              }}
                            >
                              {ja ? '更新あり' : 'Update Available'}
                            </span>
                          ) : tr.isCurrentMajor ? (
                            <span
                              style={{
                                fontSize: 10,
                                padding: '1px 6px',
                                borderRadius: 999,
                                background: 'rgba(16, 185, 129, 0.12)',
                                color: '#10b981',
                              }}
                            >
                              {ja ? '最新' : 'Up to date'}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{seriesDesc}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Version summary card */}
          <div className="update-summary-card">
            <div className="update-version-grid">
              <div className="update-version-box">
                <span className="update-version-label">{t.updates.currentVersionLabel}</span>
                <strong className="update-version-val">v{currentVersion}</strong>
              </div>
              <div className="update-version-arrow">→</div>
              <div className={`update-version-box ${hasUpdate ? 'is-highlight' : ''}`}>
                <span className="update-version-label">{t.updates.latestVersionLabel}</span>
                <strong className="update-version-val">v{latestVersion}</strong>
              </div>
              {publishedDate && (
                <div className="update-version-box">
                  <span className="update-version-label">{t.updates.publishedAtLabel}</span>
                  <span className="update-version-meta">{publishedDate}</span>
                </div>
              )}
            </div>

            <div className="update-status-meta-row">
              <span className="update-last-checked">
                <Clock size={12} />
                <span>
                  {lastCheckedTime
                    ? t.updates.lastCheckedLabel.replace('{time}', lastCheckedTime)
                    : t.updates.notCheckedYetLabel}
                </span>
              </span>
              <button
                type="button"
                className="secondary-btn compact-btn"
                disabled={checkingUpdates || isDownloadingUpdate || isApplyingUpdate}
                onClick={onCheckUpdates}
              >
                <RefreshCw size={12} className={checkingUpdates ? 'spin' : ''} />
                <span>{checkingUpdates ? t.updates.checkingBtn : t.updates.checkBtn}</span>
              </button>
            </div>
          </div>

          {/* Progress bar when downloading, verifying, or applying */}
          {(isDownloadingUpdate || isApplyingUpdate) && (
            <div className="update-progress-card">
              <div className="update-progress-header">
                <RefreshCw size={13} className="spin" />
                <span>
                  {updateProgress?.phase === 'verifying'
                    ? t.updates.verifyingLabel
                    : updateProgress?.phase === 'extracting'
                      ? t.updates.extractingLabel
                      : updateProgress?.phase === 'installing' || isApplyingUpdate
                        ? t.updates.installingLabel
                        : t.updates.downloadingProgressLabel.replace('{percent}', String(percent))}
                </span>
                {updateProgress?.downloadedBytes ? (
                  <span className="update-progress-bytes">
                    {formatAssetSize(updateProgress.downloadedBytes)}
                    {updateProgress.totalBytes
                      ? ` / ${formatAssetSize(updateProgress.totalBytes)}`
                      : ''}
                  </span>
                ) : null}
                {isDownloadingUpdate && onCancelDownload && (
                  <button
                    type="button"
                    className="mini-pill-btn"
                    onClick={onCancelDownload}
                  >
                    <X size={11} />
                    <span>{t.updates.cancelDownloadBtn}</span>
                  </button>
                )}
              </div>
              <div className="update-progress-track">
                <div
                  className="update-progress-fill"
                  style={{ width: `${Math.max(4, Math.min(100, percent))}%` }}
                />
              </div>
            </div>
          )}

          {/* Downloaded & Ready card */}
          {downloadedUpdate &&
            !isDownloadingUpdate &&
            (!downloadedVersion ||
              normalizeVersionString(downloadedVersion) ===
                normalizeVersionString(latestVersion)) && (
            <div className="update-ready-card">
              <div className="update-ready-info">
                <CheckCircle2 size={15} className="update-ready-icon" />
                <div>
                  <div className="update-ready-title">
                    {t.updates.readyToInstallLabel.replace('{version}', latestVersion)}
                    {downloadedUpdate.verified && (
                      <span className="update-verified-pill">
                        <ShieldCheck size={11} />
                        <span>{t.updates.sha256VerifiedBadge}</span>
                      </span>
                    )}
                    {isApplyOnQuitScheduled && (
                      <span className="update-quit-scheduled-pill">
                        <Power size={10} />
                        <span>{t.updates.applyOnQuitScheduledBadge}</span>
                      </span>
                    )}
                  </div>
                  <div className="update-ready-file">
                    {downloadedUpdate.fileName} ({formatAssetSize(downloadedUpdate.bytes)})
                  </div>
                </div>
              </div>
              <div className="update-ready-actions">
                <button
                  type="button"
                  className="primary-btn compact-btn"
                  disabled={isApplyingUpdate}
                  onClick={() => onApplyDownloadedUpdate(downloadedUpdate.filePath, true)}
                >
                  <Rocket size={13} />
                  <span>{t.updates.applyAndRestartBtn}</span>
                </button>
                {onToggleApplyOnQuit && (
                  <button
                    type="button"
                    className={`secondary-btn compact-btn ${isApplyOnQuitScheduled ? 'is-active' : ''}`}
                    disabled={isApplyingUpdate}
                    onClick={() => onToggleApplyOnQuit(downloadedUpdate.filePath)}
                  >
                    <Power size={13} />
                    <span>
                      {isApplyOnQuitScheduled
                        ? t.updates.cancelApplyOnQuitBtn
                        : t.updates.applyOnQuitBtn}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className="secondary-btn compact-btn"
                  disabled={isApplyingUpdate}
                  onClick={() => onApplyDownloadedUpdate(downloadedUpdate.filePath, false)}
                >
                  <Download size={13} />
                  <span>{t.updates.openInstallerBtn}</span>
                </button>
                <button
                  type="button"
                  className="secondary-btn compact-btn"
                  onClick={() => onRevealDownloadedUpdate(downloadedUpdate.filePath)}
                >
                  <FolderOpen size={13} />
                  <span>{t.updates.revealInstallerBtn}</span>
                </button>
              </div>
            </div>
          )}

          {/* Rich action buttons when an update, another major track, or same-version reinstall is available */}
          {activeInfo &&
            (hasUpdate ||
              isDifferentMajorTrack ||
              Boolean(resolvePrimaryAutoUpdateUrl(activeInfo)) ||
              Boolean(activeInfo.downloadUrl)) && (
            <div className="update-actions-panel">
              <div className="update-primary-actions">
                {resolvePrimaryAutoUpdateUrl(activeInfo) && (
                  <button
                    type="button"
                    className={`${isSameVersion ? 'secondary-btn' : 'primary-btn'} compact-btn`}
                    disabled={isDownloadingUpdate || isApplyingUpdate}
                    onClick={() => onAutoUpdateNow(activeInfo, isSameVersion || isDifferentMajorTrack)}
                  >
                    {isSameVersion ? <RefreshCw size={13} /> : <Rocket size={13} />}
                    <span>
                      {isDownloadingUpdate || isApplyingUpdate
                        ? t.updates.updatingBtn
                        : isDifferentMajorTrack
                          ? ja
                            ? `v${latestVersion} (v${activeMajor}系) を今すぐ適用`
                            : `Switch / Update to v${latestVersion} (v${activeMajor}.x)`
                          : isSameVersion
                            ? t.updates.reinstallSameVersionBtn.replace('{version}', latestVersion)
                            : t.updates.autoUpdateNowBtn}
                    </span>
                  </button>
                )}

                {(activeInfo.downloadUrl || activeInfo.autoUpdateUrl) && (
                  <button
                    type="button"
                    className="secondary-btn compact-btn"
                    disabled={isDownloadingUpdate || isApplyingUpdate}
                    onClick={() =>
                      onDownloadInstaller(
                        activeInfo.downloadUrl || activeInfo.autoUpdateUrl || undefined
                      )
                    }
                  >
                    <Download size={13} />
                    <span>{t.updates.downloadInstallerBtn}</span>
                  </button>
                )}

                <button
                  type="button"
                  className="secondary-btn compact-btn"
                  onClick={() => {
                    onOpenReleaseNotesInTab(activeInfo);
                    onClose();
                  }}
                >
                  <FileText size={13} />
                  <span>{t.updates.openNotesInTabBtn}</span>
                </button>

                {onOpenInBuiltinBrowser && activeInfo.releaseUrl && (
                  <button
                    type="button"
                    className="secondary-btn compact-btn"
                    onClick={() => {
                      onOpenInBuiltinBrowser(activeInfo.releaseUrl);
                      onClose();
                    }}
                  >
                    <Globe size={13} />
                    <span>{t.updates.openInBuiltinBrowserBtn}</span>
                  </button>
                )}

                <button
                  type="button"
                  className="secondary-btn compact-btn"
                  onClick={() => onOpenExternalUrl(activeInfo.releaseUrl)}
                >
                  <ExternalLink size={13} />
                  <span>{t.updates.openOnGithubBtn}</span>
                </button>
              </div>

              {(hasUpdate || isDifferentMajorTrack) && (
                <div className="update-secondary-actions">
                  <button
                    type="button"
                    className="mini-pill-btn"
                    onClick={() => {
                      onRemindLater();
                      onClose();
                    }}
                  >
                    <Clock size={12} />
                    <span>{t.updates.remindLaterBtn}</span>
                  </button>
                  {isSkipped ? (
                    <button
                      type="button"
                      className="mini-pill-btn is-active"
                      onClick={onUnskipVersion}
                    >
                      <span>
                        {t.updates.skippedVersionLabel.replace('{version}', latestVersion)} (
                        {t.updates.unskipVersionBtn})
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="mini-pill-btn"
                      onClick={() => {
                        onSkipVersion(latestVersion);
                        onClose();
                      }}
                    >
                      <SkipForward size={12} />
                      <span>{t.updates.skipVersionBtn.replace('{version}', latestVersion)}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* In-App Rich Markdown Release Notes Viewer */}
          {activeInfo && (
            <div className="update-notes-section">
              <div className="update-notes-header">
                <h4>{t.updates.releaseNotesHeading.replace('{version}', latestVersion)}</h4>
                <div className="update-notes-header-actions">
                  <button
                    type="button"
                    className="mini-pill-btn"
                    onClick={() => {
                      onOpenReleaseNotesInTab(activeInfo);
                      onClose();
                    }}
                  >
                    <FileText size={11} />
                    <span>{t.updates.openNotesInTabBtn}</span>
                  </button>
                  <button
                    type="button"
                    className="mini-pill-btn"
                    onClick={() => onOpenExternalUrl(activeInfo.releaseUrl)}
                  >
                    <ExternalLink size={11} />
                    <span>GitHub</span>
                  </button>
                </div>
              </div>
              {renderedNotesHtml ? (
                <div
                  className="update-notes-rendered"
                  onClick={handleNotesClick}
                  dangerouslySetInnerHTML={{ __html: renderedNotesHtml }}
                />
              ) : (
                <pre className="update-notes-content">
                  {activeInfo.notes?.trim() ? activeInfo.notes : t.updates.noReleaseNotes}
                </pre>
              )}
            </div>
          )}

          {/* All Platform Binaries List */}
          {assets.length > 0 && (
            <div className="update-assets-section">
              <button
                type="button"
                className="update-assets-toggle"
                onClick={() => setShowAllAssets((v) => !v)}
              >
                <span>
                  {showAllAssets ? '▼' : '▶'} {t.updates.allAssetsHeading} ({assets.length})
                </span>
              </button>
              {showAllAssets && (
                <div className="update-assets-list">
                  {assets.map((asset) => (
                    <div key={asset.name} className="update-asset-row">
                      <div className="update-asset-info">
                        <span className={`update-asset-os is-${asset.platform}`}>
                          {asset.platform}
                        </span>
                        <span className="update-asset-name" title={asset.name}>
                          {asset.name}
                        </span>
                        {asset.size > 0 && (
                          <span className="update-asset-size">{formatAssetSize(asset.size)}</span>
                        )}
                      </div>
                      <div className="update-asset-actions">
                        <button
                          type="button"
                          className="mini-pill-btn"
                          disabled={isDownloadingUpdate}
                          onClick={() => onDownloadInstaller(asset.downloadUrl, asset.name)}
                        >
                          <Download size={11} />
                          <span>{t.updates.downloadBtn}</span>
                        </button>
                        <button
                          type="button"
                          className="mini-pill-btn"
                          onClick={() => onCopyUrl(asset.downloadUrl)}
                        >
                          <Copy size={11} />
                          <span>{t.updates.copyDownloadUrlBtn}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Quick Auto-Check & Auto-Update Settings */}
          <div className="update-quick-settings-card">
            <div className="update-quick-settings-title">
              <Sliders size={13} />
              <span>{t.updates.quickSettingsHeading}</span>
            </div>

            <div className="check-list">
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={settings.checkUpdatesOnStartup ?? true}
                  onChange={(e) =>
                    onSettingsChange({
                      ...settings,
                      checkUpdatesOnStartup: e.target.checked,
                    })
                  }
                />
                <span>{t.inspector.settingsLabels.checkUpdatesOnStartup}</span>
              </label>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={settings.autoUpdateEnabled ?? false}
                  onChange={(e) =>
                    onSettingsChange({
                      ...settings,
                      autoUpdateEnabled: e.target.checked,
                    })
                  }
                />
                <span>{t.inspector.settingsLabels.autoUpdateEnabled}</span>
              </label>
            </div>

            <div className="settings-grid-2" style={{ marginTop: 8 }}>
              <div className="field-row">
                <label>{t.inspector.settingsLabels.updateCheckInterval}</label>
                <select
                  className="select-input"
                  disabled={settings.checkUpdatesOnStartup === false}
                  value={String(settings.updateCheckIntervalHours ?? 6)}
                  onChange={(e) =>
                    onSettingsChange({
                      ...settings,
                      updateCheckIntervalHours: Number(e.target.value),
                    })
                  }
                >
                  <option value="0">{t.inspector.settingsLabels.updateIntervalStartupOnly}</option>
                  <option value="1">{t.inspector.settingsLabels.updateInterval1h}</option>
                  <option value="6">{t.inspector.settingsLabels.updateInterval6h}</option>
                  <option value="12">{t.inspector.settingsLabels.updateInterval12h}</option>
                  <option value="24">{t.inspector.settingsLabels.updateInterval24h}</option>
                </select>
              </div>

              <div className="field-row">
                <label>{t.inspector.settingsLabels.updateAvailableBehavior}</label>
                <select
                  className="select-input"
                  value={settings.updateAvailableBehavior ?? 'banner'}
                  onChange={(e) =>
                    onSettingsChange({
                      ...settings,
                      updateAvailableBehavior: e.target.value as UpdateAvailableBehavior,
                    })
                  }
                >
                  <option value="banner">{t.inspector.settingsLabels.updateBehaviorBanner}</option>
                  <option value="modal">{t.inspector.settingsLabels.updateBehaviorModal}</option>
                  <option value="badge-only">
                    {t.inspector.settingsLabels.updateBehaviorBadgeOnly}
                  </option>
                  <option value="auto-install">
                    {t.inspector.settingsLabels.updateBehaviorAutoInstall}
                  </option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
