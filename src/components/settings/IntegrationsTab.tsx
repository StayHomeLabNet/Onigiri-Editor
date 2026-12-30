import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Info,
  KeyRound,
  Play,
  QrCode,
  RefreshCw,
  Server,
  Square,
} from 'lucide-react';
import { AiConnectionSection } from './AiConnectionSection';
import { QrCodeCard } from '../LanUrlList';
import type { McpServerController } from '../../hooks/useMcpServerBridge';
import type { Translations } from '../../i18n/types';
import type {
  AiCapabilities,
  AiFolderMode,
  AiProviderConfig,
  EditorSettings,
  ProjectServerStatus,
} from '../../types';
import { buildMcpClientSnippets } from '../../utils/mcpServerHelpers';
import { getHostOs, isTauri, writeClipboardText } from '../../utils/platform';

interface IntegrationsTabProps {
  t: Translations;
  settings: EditorSettings;
  onSettingsChange: (next: EditorSettings) => void;
  aiConfig?: AiProviderConfig;
  onAiConfigChange?: (next: AiProviderConfig) => void;
  aiCapabilities?: AiCapabilities | null;
  detectingAi?: boolean;
  onRefreshAiCapabilities?: () => Promise<void> | void;
  externalPreviewUrl: string | null;
  externalPreviewLanUrls: string[];
  onToggleExternalPreview: () => void;
  onCopyLanUrl?: (url: string) => void;
  projectServer?: ProjectServerStatus | null;
  mcpServer?: McpServerController;
}

export const IntegrationsTab: React.FC<IntegrationsTabProps> = ({
  t,
  settings,
  onSettingsChange,
  aiConfig,
  onAiConfigChange,
  aiCapabilities = null,
  detectingAi = false,
  onRefreshAiCapabilities,
  externalPreviewUrl,
  externalPreviewLanUrls,
  onToggleExternalPreview,
  onCopyLanUrl,
  projectServer,
  mcpServer,
}) => {
  const [activeLanQrUrl, setActiveLanQrUrl] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<'claudeCode' | 'stdio' | 'http'>('claudeCode');
  const [copiedTag, setCopiedTag] = useState<string | null>(null);
  const desktopApp = isTauri();

  const mcpSnippets = useMemo(() => {
    if (!mcpServer) return null;
    const st = mcpServer.status;
    return buildMcpClientSnippets({
      port: st?.port ?? mcpServer.prefs.port,
      url: st?.url ?? `http://127.0.0.1:${mcpServer.prefs.port}/mcp`,
      requireAuth: st?.requireAuth ?? mcpServer.prefs.requireAuth,
      token: st?.token ?? '<token>',
      executablePath: st?.executablePath ?? 'onigiri-editor',
    });
  }, [mcpServer]);

  const handleCopyMcpText = async (tag: string, text: string) => {
    await writeClipboardText(text);
    setCopiedTag(tag);
    window.setTimeout(() => {
      setCopiedTag((cur) => (cur === tag ? null : cur));
    }, 1800);
  };

  return (
    <div className="settings-section">
      {aiConfig && onAiConfigChange && (
        <AiConnectionSection
          t={t}
          aiConfig={aiConfig}
          onAiConfigChange={onAiConfigChange}
          aiCapabilities={aiCapabilities}
          detectingAi={detectingAi}
          onRefreshAiCapabilities={onRefreshAiCapabilities}
        />
      )}

      <div className="settings-card">
        <div className="field-row">
          <label>{t.inspector.settingsLabels.aiFolderMode}</label>
          <select
            className="select-input"
            value={settings.aiFolderMode}
            onChange={(e) =>
              onSettingsChange({
                ...settings,
                aiFolderMode: e.target.value as AiFolderMode,
              })
            }
          >
            <option value="disabled">{t.inspector.settingsLabels.aiFolderModes.disabled}</option>
            <option value="read-only">{t.inspector.settingsLabels.aiFolderModes.readOnly}</option>
            <option value="read-write-approve">
              {t.inspector.settingsLabels.aiFolderModes.readWriteApprove}
            </option>
            <option value="cli-direct">{t.inspector.settingsLabels.aiFolderModes.cliDirect}</option>
          </select>
        </div>
      </div>

      <div className="settings-card">
        <label className="check-row">
          <input
            type="checkbox"
            checked={settings.builtinBrowserEnabled}
            onChange={(e) =>
              onSettingsChange({
                ...settings,
                builtinBrowserEnabled: e.target.checked,
              })
            }
          />
          <span>{t.inspector.settingsLabels.builtinBrowserEnabled}</span>
        </label>

        <div className="field-row">
          <label>{t.inspector.settingsLabels.builtinBrowserDefaultUrl}</label>
          <input
            type="text"
            className="text-input"
            value={settings.builtinBrowserDefaultUrl}
            onChange={(e) =>
              onSettingsChange({
                ...settings,
                builtinBrowserDefaultUrl: e.target.value,
              })
            }
            placeholder="https://www.google.com"
          />
        </div>
        <div className="ai-hint-text">
          {t.inspector.settingsLabels.builtinBrowserDefaultUrlHint}
        </div>

        <div className="platform-hint-note">
          <Info size={12} />
          <span>
            {getHostOs() === 'windows'
              ? t.browser.platformNoteWebView2
              : getHostOs() === 'linux'
                ? t.browser.platformNoteWebKitGtk
                : t.browser.platformNoteWebKit}
          </span>
        </div>
      </div>

      <div className="settings-card">
        <label className="check-row">
          <input
            type="checkbox"
            checked={settings.externalBrowserPreviewEnabled}
            onChange={(e) =>
              onSettingsChange({
                ...settings,
                externalBrowserPreviewEnabled: e.target.checked,
              })
            }
          />
          <span>{t.inspector.settingsLabels.externalBrowserPreviewEnabled}</span>
        </label>

        <div className="settings-grid-2">
          <div className="field-row">
            <label>{t.inspector.settingsLabels.externalBrowserPort}</label>
            <input
              type="number"
              min={1024}
              max={65535}
              className="text-input"
              value={settings.externalBrowserPort}
              onChange={(e) =>
                onSettingsChange({
                  ...settings,
                  externalBrowserPort: Math.max(
                    1024,
                    Math.min(65535, Number(e.target.value) || 49123)
                  ),
                })
              }
            />
          </div>
          <div className="field-row" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className={externalPreviewUrl ? 'secondary-btn' : 'primary-btn'}
              onClick={onToggleExternalPreview}
            >
              {externalPreviewUrl ? <Square size={13} /> : <ExternalLink size={13} />}
              <span>
                {externalPreviewUrl ? t.browser.externalStopBtn : t.browser.externalLiveBtn}
              </span>
            </button>
          </div>
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={settings.externalBrowserAllowLan}
            onChange={(e) =>
              onSettingsChange({
                ...settings,
                externalBrowserAllowLan: e.target.checked,
              })
            }
          />
          <span>{t.inspector.settingsLabels.externalBrowserAllowLan}</span>
        </label>
        <div className="ai-hint-text">
          {t.inspector.settingsLabels.externalBrowserAllowLanHint}
        </div>
        {externalPreviewUrl && (
          <div className="lan-url-list">
            <div className="lan-url-row">
              <span className="lan-url-badge">Local</span>
              <code>{externalPreviewUrl}</code>
            </div>
            {settings.externalBrowserAllowLan &&
              externalPreviewLanUrls.map((lanUrl) => (
                <div key={lanUrl} className="lan-url-row">
                  <span className="lan-url-badge is-lan">LAN</span>
                  <code>{lanUrl}</code>
                  {onCopyLanUrl && (
                    <button
                      type="button"
                      className="mini-pill-btn"
                      onClick={() => onCopyLanUrl(lanUrl)}
                      title={t.actions.copyLanUrl}
                    >
                      <Copy size={11} />
                      <span>{t.actions.copyLanUrl}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={`mini-pill-btn ${activeLanQrUrl === lanUrl ? 'is-active' : ''}`}
                    onClick={() =>
                      setActiveLanQrUrl((cur) => (cur === lanUrl ? null : lanUrl))
                    }
                    title={
                      activeLanQrUrl === lanUrl ? t.project.qrHideTitle : t.project.qrShowTitle
                    }
                  >
                    <QrCode size={11} />
                  </button>
                </div>
              ))}
            {activeLanQrUrl && externalPreviewLanUrls.includes(activeLanQrUrl) && (
              <QrCodeCard
                url={activeLanQrUrl}
                scanHint={t.project.qrScanHint}
                copyTitle={t.actions.copyLanUrl}
                closeTitle={t.project.qrHideTitle}
                onCopyUrl={onCopyLanUrl}
                onClose={() => setActiveLanQrUrl(null)}
              />
            )}
          </div>
        )}
        <div className="ai-hint-text">{t.settingsModal.externalPreviewCrossPlatformNote}</div>
      </div>

      <div className="settings-card">
        <label className="check-row">
          <input
            type="checkbox"
            checked={Boolean(settings.projectServerAllowLan)}
            onChange={(e) =>
              onSettingsChange({
                ...settings,
                projectServerAllowLan: e.target.checked,
              })
            }
          />
          <span>{t.inspector.settingsLabels.projectServerAllowLan}</span>
        </label>
        <div className="ai-hint-text">
          {t.inspector.settingsLabels.projectServerAllowLanHint}
        </div>
        {projectServer?.running && projectServer.url && (
          <div className="lan-url-list">
            <div className="lan-url-row">
              <span className="lan-url-badge">Local</span>
              <code>{projectServer.url}</code>
            </div>
            {settings.projectServerAllowLan &&
              (projectServer.lanUrls ?? []).map((lanUrl) => (
                <div key={lanUrl} className="lan-url-row">
                  <span className="lan-url-badge is-lan">LAN</span>
                  <code>{lanUrl}</code>
                  {onCopyLanUrl && (
                    <button
                      type="button"
                      className="mini-pill-btn"
                      onClick={() => onCopyLanUrl(lanUrl)}
                      title={t.project.lanUrlCopyTitle}
                    >
                      <Copy size={11} />
                      <span>{t.actions.copyLanUrl}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={`mini-pill-btn ${activeLanQrUrl === lanUrl ? 'is-active' : ''}`}
                    onClick={() =>
                      setActiveLanQrUrl((cur) => (cur === lanUrl ? null : lanUrl))
                    }
                    title={
                      activeLanQrUrl === lanUrl ? t.project.qrHideTitle : t.project.qrShowTitle
                    }
                  >
                    <QrCode size={11} />
                  </button>
                </div>
              ))}
            {activeLanQrUrl && (projectServer.lanUrls ?? []).includes(activeLanQrUrl) && (
              <QrCodeCard
                url={activeLanQrUrl}
                scanHint={t.project.qrScanHint}
                copyTitle={t.project.lanUrlCopyTitle}
                closeTitle={t.project.qrHideTitle}
                onCopyUrl={onCopyLanUrl}
                onClose={() => setActiveLanQrUrl(null)}
              />
            )}
            {settings.projectServerAllowLan &&
              projectServer.external &&
              (!projectServer.lanUrls || projectServer.lanUrls.length === 0) && (
                <div className="ai-hint-text">{t.project.externalLanUnavailableHint}</div>
              )}
          </div>
        )}
      </div>

      {mcpServer && (
        <div className="settings-card">
          <div className="settings-data-card-header">
            <div>
              <div className="settings-data-card-title">
                <Server size={14} />
                <span>{t.settingsModal.mcpServer.title}</span>
                {desktopApp && (
                  <span
                    className="lan-url-badge"
                    style={{
                      marginLeft: 6,
                      background: mcpServer.status?.running
                        ? 'rgba(16, 185, 129, 0.16)'
                        : undefined,
                      color: mcpServer.status?.running ? '#10b981' : undefined,
                    }}
                  >
                    {mcpServer.status?.running
                      ? t.settingsModal.mcpServer.statusRunning
                      : t.settingsModal.mcpServer.statusStopped}
                  </span>
                )}
              </div>
              <p className="ai-hint-text" style={{ margin: '4px 0 0' }}>
                {t.settingsModal.mcpServer.desc}
              </p>
            </div>
          </div>

          {!desktopApp ? (
            <div className="ai-hint-text" style={{ marginTop: 8 }}>
              {t.settingsModal.mcpServer.desktopOnlyNote}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
              <div className="settings-grid-2">
                <div className="field-row">
                  <label>{t.settingsModal.mcpServer.portLabel}</label>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    className="text-input"
                    disabled={Boolean(mcpServer.status?.running)}
                    value={mcpServer.prefs.port}
                    onChange={(e) =>
                      void mcpServer.updatePrefs({
                        port: Math.max(
                          1024,
                          Math.min(65535, Number(e.target.value) || 49131)
                        ),
                      })
                    }
                  />
                </div>
                <div className="field-row" style={{ justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className={mcpServer.status?.running ? 'secondary-btn' : 'primary-btn'}
                    disabled={mcpServer.busy}
                    onClick={() =>
                      void (mcpServer.status?.running
                        ? mcpServer.stopServer()
                        : mcpServer.startServer())
                    }
                  >
                    {mcpServer.status?.running ? <Square size={13} /> : <Play size={13} />}
                    <span>
                      {mcpServer.status?.running
                        ? t.settingsModal.mcpServer.stopBtn
                        : t.settingsModal.mcpServer.startBtn}
                    </span>
                  </button>
                </div>
              </div>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={mcpServer.prefs.autoStart}
                  onChange={(e) => void mcpServer.updatePrefs({ autoStart: e.target.checked })}
                />
                <span>{t.settingsModal.mcpServer.autoStartLabel}</span>
              </label>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={mcpServer.prefs.allowWrite}
                  onChange={(e) => void mcpServer.updatePrefs({ allowWrite: e.target.checked })}
                />
                <span>{t.settingsModal.mcpServer.allowWriteLabel}</span>
              </label>
              <div className="ai-hint-text" style={{ margin: '-6px 0 0 22px' }}>
                {t.settingsModal.mcpServer.allowWriteHint}
              </div>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={mcpServer.prefs.requireAuth}
                  onChange={(e) => void mcpServer.updatePrefs({ requireAuth: e.target.checked })}
                />
                <span>{t.settingsModal.mcpServer.requireAuthLabel}</span>
              </label>

              {mcpServer.prefs.requireAuth && mcpServer.status?.token && (
                <div className="field-row">
                  <label>{t.settingsModal.mcpServer.tokenLabel}</label>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <code
                      style={{
                        flex: 1,
                        minWidth: 180,
                        padding: '5px 8px',
                        borderRadius: 6,
                        background: 'var(--bg-subtle, rgba(128,128,128,0.1))',
                        fontSize: 12,
                        wordBreak: 'break-all',
                      }}
                    >
                      {mcpServer.status.token}
                    </code>
                    <button
                      type="button"
                      className="mini-pill-btn"
                      onClick={() => void handleCopyMcpText('token', mcpServer.status!.token)}
                    >
                      {copiedTag === 'token' ? <Check size={11} /> : <Copy size={11} />}
                      <span>
                        {copiedTag === 'token'
                          ? t.settingsModal.mcpServer.copiedToast
                          : t.settingsModal.mcpServer.copyBtn}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="mini-pill-btn"
                      disabled={mcpServer.busy}
                      onClick={() => void mcpServer.regenerateToken()}
                    >
                      <KeyRound size={11} />
                      <span>{t.settingsModal.mcpServer.regenerateTokenBtn}</span>
                    </button>
                  </div>
                </div>
              )}

              {mcpServer.error && <div className="grep-error">{mcpServer.error}</div>}

              {mcpServer.status?.running && mcpServer.status.url && (
                <div className="lan-url-list">
                  <div className="lan-url-row">
                    <span className="lan-url-badge is-lan">MCP</span>
                    <code>{mcpServer.status.url}</code>
                    <button
                      type="button"
                      className="mini-pill-btn"
                      onClick={() => void handleCopyMcpText('url', mcpServer.status!.url!)}
                    >
                      {copiedTag === 'url' ? <Check size={11} /> : <Copy size={11} />}
                      <span>
                        {copiedTag === 'url'
                          ? t.settingsModal.mcpServer.copiedToast
                          : t.settingsModal.mcpServer.copyBtn}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {mcpSnippets && (
                <div className="backup-subcard" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div className="backup-subcard-title" style={{ margin: 0 }}>
                      {t.settingsModal.mcpServer.setupTitle}
                    </div>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className={`mini-pill-btn ${snippetTab === 'claudeCode' ? 'is-active' : ''}`}
                        onClick={() => setSnippetTab('claudeCode')}
                      >
                        {t.settingsModal.mcpServer.tabClaudeCode}
                      </button>
                      <button
                        type="button"
                        className={`mini-pill-btn ${snippetTab === 'stdio' ? 'is-active' : ''}`}
                        onClick={() => setSnippetTab('stdio')}
                      >
                        {t.settingsModal.mcpServer.tabStdioJson}
                      </button>
                      <button
                        type="button"
                        className={`mini-pill-btn ${snippetTab === 'http' ? 'is-active' : ''}`}
                        onClick={() => setSnippetTab('http')}
                      >
                        {t.settingsModal.mcpServer.tabHttpJson}
                      </button>
                    </div>
                  </div>

                  {(() => {
                    const activeText =
                      snippetTab === 'claudeCode'
                        ? mcpSnippets.claudeCodeCli
                        : snippetTab === 'stdio'
                          ? mcpSnippets.stdioJson
                          : mcpSnippets.streamableHttpJson;
                    return (
                      <>
                        <pre
                          style={{
                            margin: 0,
                            padding: '8px 10px',
                            borderRadius: 6,
                            background: 'var(--bg-subtle, rgba(128,128,128,0.1))',
                            fontSize: 11.5,
                            overflowX: 'auto',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-all',
                          }}
                        >
                          {activeText}
                        </pre>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <span className="ai-hint-text" style={{ margin: 0 }}>
                            {snippetTab === 'stdio'
                              ? t.settingsModal.mcpServer.stdioHint
                              : t.settingsModal.mcpServer.toolsSummary}
                          </span>
                          <button
                            type="button"
                            className="mini-pill-btn"
                            onClick={() => void handleCopyMcpText(`snippet-${snippetTab}`, activeText)}
                          >
                            {copiedTag === `snippet-${snippetTab}` ? (
                              <Check size={11} />
                            ) : (
                              <Copy size={11} />
                            )}
                            <span>
                              {copiedTag === `snippet-${snippetTab}`
                                ? t.settingsModal.mcpServer.copiedToast
                                : t.settingsModal.mcpServer.copyBtn}
                            </span>
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              {mcpServer.status && (
                <div className="backup-subcard" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span className="backup-subcard-title" style={{ margin: 0 }}>
                      {t.settingsModal.mcpServer.activityTitle} ({t.settingsModal.mcpServer.requestCountLabel}{' '}
                      {mcpServer.status.requestCount})
                    </span>
                    <button
                      type="button"
                      className="mini-pill-btn"
                      onClick={() => void mcpServer.refreshStatus()}
                    >
                      <RefreshCw size={11} />
                      <span>{t.settingsModal.mcpServer.refreshBtn}</span>
                    </button>
                  </div>
                  {mcpServer.status.recentLogs.length === 0 ? (
                    <div className="ai-hint-text" style={{ margin: 0 }}>
                      {t.settingsModal.mcpServer.noActivityNote}
                    </div>
                  ) : (
                    <div style={{ maxHeight: 140, overflowY: 'auto', fontSize: 11.5, display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {mcpServer.status.recentLogs.slice(0, 10).map((entry) => (
                        <div
                          key={entry.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: 8,
                            opacity: 0.9,
                          }}
                        >
                          <span>
                            <strong>{entry.ok ? '✓' : '✗'}</strong>{' '}
                            <code>{entry.toolName ? `${entry.method}:${entry.toolName}` : entry.method}</code>
                            {entry.detail ? ` — ${entry.detail}` : ''}
                          </span>
                          <span style={{ opacity: 0.65, whiteSpace: 'nowrap' }}>
                            {entry.durationMs}ms · {new Date(entry.timestampMs).toLocaleTimeString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="platform-hint-note">
                <Info size={12} />
                <span>{t.settingsModal.mcpServer.securityNote}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
