import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCopy,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Play,
  RefreshCw,
  Settings2,
  Terminal,
  Zap,
} from 'lucide-react';
import type { Translations } from '../../i18n/types';
import type { AiCapabilities, AiProviderConfig, AiProviderId } from '../../types';
import {
  API_KEY_URLS,
  APPLE_FM_MODELS,
  CLOUD_API_MODELS,
  CURATED_SUBSCRIPTION_MODELS,
  DEFAULT_BASE_URLS,
  DEFAULT_MODELS,
  PROVIDER_LABELS,
  computeProviderStatus,
  getOllamaInstallCmd,
  getProviderProblemDescription,
  getProviderSetupInfo,
  getReadyAlternativeProviders,
  isLocalModelProvider,
  isSubscriptionCliProvider,
  providerNeedsApiKey,
  providerSupportsBaseUrl,
} from '../../utils/aiProviderHelpers';
import {
  assistAiConnection,
  getHostOs,
  listLocalModels,
  listSubscriptionModels,
  sendAiChat,
} from '../../utils/platform';

interface AiConnectionSectionProps {
  t: Translations;
  aiConfig: AiProviderConfig;
  onAiConfigChange: (next: AiProviderConfig) => void;
  aiCapabilities: AiCapabilities | null;
  detectingAi?: boolean;
  onRefreshAiCapabilities?: () => Promise<void> | void;
}

export const AiConnectionSection: React.FC<AiConnectionSectionProps> = ({
  t,
  aiConfig,
  onAiConfigChange,
  aiCapabilities,
  detectingAi = false,
  onRefreshAiCapabilities,
}) => {
  const hostOs = getHostOs();
  const latest = React.useRef(aiConfig);
  latest.current = aiConfig;
  useEffect(() => { setShowKey(false); setAssistFeedback(null); }, [aiConfig.provider]);
  const [showKey, setShowKey] = useState(false);
  const [localModels, setLocalModels] = useState<string[]>([]);
  const [subscriptionModels, setSubscriptionModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [customModelInputMode, setCustomModelInputMode] = useState(false);
  const [assistBusy, setAssistBusy] = useState<string | null>(null);
  const [assistFeedback, setAssistFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!aiCapabilities) return;
    if (aiConfig.provider === 'ollama') {
      setLocalModels(aiCapabilities.ollamaModels);
      setSubscriptionModels([]);
    } else if (aiConfig.provider === 'lmstudio') {
      setLocalModels(aiCapabilities.lmstudioModels);
      setSubscriptionModels([]);
    } else if (aiConfig.provider === 'codex-cli') {
      setSubscriptionModels(
        aiCapabilities.codexModels.length > 0
          ? aiCapabilities.codexModels
          : CURATED_SUBSCRIPTION_MODELS['codex-cli'] || []
      );
      setLocalModels([]);
    } else if (aiConfig.provider === 'claude-cli') {
      setSubscriptionModels(
        aiCapabilities.claudeModels.length > 0
          ? aiCapabilities.claudeModels
          : CURATED_SUBSCRIPTION_MODELS['claude-cli'] || []
      );
      setLocalModels([]);
    } else if (aiConfig.provider === 'gemini-cli') {
      setSubscriptionModels(
        aiCapabilities.geminiModels.length > 0
          ? aiCapabilities.geminiModels
          : CURATED_SUBSCRIPTION_MODELS['gemini-cli'] || []
      );
      setLocalModels([]);
    } else if (aiConfig.provider === 'antigravity-cli') {
      setSubscriptionModels(
        aiCapabilities.antigravityModels.length > 0
          ? aiCapabilities.antigravityModels
          : CURATED_SUBSCRIPTION_MODELS['antigravity-cli'] || []
      );
      setLocalModels([]);
    } else {
      setLocalModels([]);
      setSubscriptionModels([]);
    }
  }, [aiConfig.provider, aiCapabilities]);

  const updateModelChoice = (nextModel: string) => {
    onAiConfigChange({
      ...aiConfig,
      model: nextModel,
      models: {
        ...(aiConfig.models || {}),
        [aiConfig.provider]: nextModel,
      },
    });
  };

  const handleProviderChange = (nextProvider: AiProviderId) => {
    const rememberedModel = aiConfig.models?.[nextProvider] ?? '';
    setCustomModelInputMode(false);
    setAssistFeedback(null);
    onAiConfigChange({
      ...aiConfig,
      provider: nextProvider,
      model: rememberedModel,
      models: {
        ...(aiConfig.models || {}),
        [aiConfig.provider]: aiConfig.model,
      },
    });
  };

  const handleRefreshModels = async () => {
    setLoadingModels(true);
    setAssistFeedback(null);
    try {
      if (isSubscriptionCliProvider(aiConfig.provider)) {
        const models = await listSubscriptionModels(aiConfig.provider);
        if (latest.current !== aiConfig) return;
        if (models.length > 0) setSubscriptionModels(models);
      } else if (isLocalModelProvider(aiConfig.provider)) {
        const models = await listLocalModels(
          aiConfig.provider,
          aiConfig.baseUrls[aiConfig.provider] || DEFAULT_BASE_URLS[aiConfig.provider],
          aiConfig.apiKeys[aiConfig.provider]
        );
        if (latest.current !== aiConfig) return;
        setLocalModels(models);
        if (models.length > 0 && !aiConfig.model) {
          updateModelChoice(models[0]);
        }
      }
    } catch {
      if (latest.current !== aiConfig) return;
      if (isLocalModelProvider(aiConfig.provider)) {
        setLocalModels([]);
      }
    } finally {
      setLoadingModels(false);
    }
  };

  const availableModelOptions = useMemo(() => {
    if (aiConfig.provider === 'apple-foundation-models') {
      return [...APPLE_FM_MODELS];
    }
    if (isSubscriptionCliProvider(aiConfig.provider)) {
      if (subscriptionModels.length > 0) return subscriptionModels;
      return CURATED_SUBSCRIPTION_MODELS[aiConfig.provider] || [];
    }
    if (
      aiConfig.provider === 'openai-api' ||
      aiConfig.provider === 'anthropic-api' ||
      aiConfig.provider === 'gemini-api'
    ) {
      return CLOUD_API_MODELS[aiConfig.provider] || [];
    }
    if (isLocalModelProvider(aiConfig.provider)) {
      return localModels;
    }
    return [];
  }, [aiConfig.provider, subscriptionModels, localModels]);

  const isCustomModelValue =
    aiConfig.provider !== 'apple-foundation-models' &&
    (customModelInputMode ||
      (Boolean(aiConfig.model.trim()) &&
        availableModelOptions.length > 0 &&
        !availableModelOptions.includes(aiConfig.model.trim())));

  const providerStatus = useMemo(
    () =>
      computeProviderStatus({
        provider: aiConfig.provider,
        caps: aiCapabilities,
        config: aiConfig,
        localModels,
        hostOs,
        aiChatLabels: t.aiChat,
      }),
    [aiCapabilities, aiConfig, localModels, hostOs, t.aiChat]
  );

  const readyAlternatives = useMemo(
    () =>
      getReadyAlternativeProviders({
        caps: aiCapabilities,
        config: aiConfig,
        hostOs,
      }),
    [aiCapabilities, aiConfig, hostOs]
  );

  const needsApiKey = providerNeedsApiKey(aiConfig.provider);
  const supportsBaseUrl = providerSupportsBaseUrl(aiConfig.provider);
  const canRefreshModels =
    isSubscriptionCliProvider(aiConfig.provider) || isLocalModelProvider(aiConfig.provider);

  const setupInfo = useMemo(
    () => getProviderSetupInfo(aiConfig.provider, hostOs),
    [aiConfig.provider, hostOs]
  );
  const ollamaInstallCmd = getOllamaInstallCmd(hostOs);

  const handleAssistAction = async (
    action: string,
    target?: string,
    copyFallbackCmd?: string
  ) => {
    setAssistBusy(target || action);
    setAssistFeedback(null);
    try {
      const res = await assistAiConnection(action, target);
      if (action === 'start-ollama') {
        await onRefreshAiCapabilities?.();
        if (latest.current !== aiConfig) return;
        setAssistFeedback({ ok: true, text: res });
      } else if (action === 'run-terminal-setup') {
        setAssistFeedback({ ok: true, text: `$ ${res}` });
      } else {
        setAssistFeedback({ ok: true, text: res });
      }
    } catch (err) {
      if (copyFallbackCmd) {
        try {
          await navigator.clipboard.writeText(copyFallbackCmd);
        } catch {
          // ignore
        }
      }
      setAssistFeedback({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setAssistBusy(null);
    }
  };

  const handleCopyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setAssistFeedback({ ok: true, text: `${t.aiChat.commandCopied}: ${cmd}` });
    } catch {
      setAssistFeedback({ ok: false, text: cmd });
    }
  };

  const handleTestConnection = async () => {
    setAssistBusy('test');
    setAssistFeedback(null);
    try {
      if (isLocalModelProvider(aiConfig.provider)) {
        const models = await listLocalModels(
          aiConfig.provider,
          aiConfig.baseUrls[aiConfig.provider] || DEFAULT_BASE_URLS[aiConfig.provider],
          aiConfig.apiKeys[aiConfig.provider]
        );
        if (latest.current !== aiConfig) return;
        setLocalModels(models);
        await onRefreshAiCapabilities?.();
        if (latest.current !== aiConfig) return;
        setAssistFeedback({
          ok: true,
          text: `${t.aiChat.connectionOk} (${models.length})`,
        });
      } else {
        const effectiveModel =
          aiConfig.model.trim() || DEFAULT_MODELS[aiConfig.provider] || undefined;
        const res = await sendAiChat({
          provider: aiConfig.provider,
          model: effectiveModel,
          apiKey: aiConfig.apiKeys[aiConfig.provider],
          baseUrl: aiConfig.baseUrls[aiConfig.provider] || DEFAULT_BASE_URLS[aiConfig.provider],
          customCliCmd: aiConfig.customCliCmd,
          systemPrompt: 'Reply concisely with OK.',
          messages: [{ role: 'user', content: 'OK' }],
          workspaceDir: null,
          allowWorkspaceWrite: false,
        });
        await onRefreshAiCapabilities?.();
        if (latest.current !== aiConfig) return;
        setAssistFeedback({
          ok: true,
          text: `${t.aiChat.connectionOk} (${res.modelUsed})`,
        });
      }
    } catch (err) {
      setAssistFeedback({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setAssistBusy(null);
    }
  };

  const reason = providerStatus?.reason;
  const problemText =
    providerStatus && !providerStatus.ok
      ? getProviderProblemDescription(
          aiConfig.provider,
          providerStatus.reason,
          providerStatus.text,
          t.aiChat
        )
      : null;

  const authHint =
    aiConfig.provider === 'codex-cli'
      ? t.aiChat.authHintCodex
      : aiConfig.provider === 'claude-cli'
        ? t.aiChat.authHintClaude
        : aiConfig.provider === 'gemini-cli'
          ? t.aiChat.authHintGemini
          : aiConfig.provider === 'antigravity-cli'
            ? t.aiChat.authHintAntigravity
            : null;

  return (
    <div className="settings-card">
      <div className="settings-data-card-header">
        <div>
          <div className="settings-data-card-title">
            <KeyRound size={14} />
            <span>{t.settingsModal.aiConnection.title}</span>
            {providerStatus && (
              <span
                className={`ai-status-pill ${providerStatus.ok ? 'is-ok' : 'is-warn'}`}
                style={{ marginLeft: 6 }}
              >
                {providerStatus.ok ? <CheckCircle2 size={11} /> : <AlertCircle size={11} />}
                <span>{providerStatus.text}</span>
              </span>
            )}
          </div>
          <p className="ai-hint-text" style={{ margin: '4px 0 0' }}>
            {t.settingsModal.aiConnection.desc}
          </p>
        </div>
        {onRefreshAiCapabilities && (
          <button
            type="button"
            className="mini-pill-btn"
            disabled={detectingAi}
            onClick={() => void onRefreshAiCapabilities()}
            title={t.aiChat.detectRefresh}
          >
            <RefreshCw size={11} className={detectingAi ? 'spin' : ''} />
            <span>{t.aiChat.detectRefresh}</span>
          </button>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
        <div className="settings-grid-2">
          <div className="field-row">
            <label>{t.aiChat.providerLabel}</label>
            <select
              className="select-input"
              value={aiConfig.provider}
              onChange={(e) => handleProviderChange(e.target.value as AiProviderId)}
            >
              <optgroup label={t.aiChat.catSubscription}>
                <option value="codex-cli">
                  Codex CLI{' '}
                  {aiCapabilities?.codexCli ? (aiCapabilities.codexLoggedIn ? '✓' : '!') : ''}
                </option>
                <option value="claude-cli">
                  Claude Code CLI{' '}
                  {aiCapabilities?.claudeCli ? (aiCapabilities.claudeLoggedIn ? '✓' : '!') : ''}
                </option>
                <option value="gemini-cli">
                  Gemini CLI{' '}
                  {aiCapabilities?.geminiCli ? (aiCapabilities.geminiLoggedIn ? '✓' : '!') : ''}
                </option>
                <option value="antigravity-cli">
                  Antigravity CLI{' '}
                  {aiCapabilities?.antigravityCli
                    ? aiCapabilities.antigravityLoggedIn
                      ? '✓'
                      : '!'
                    : ''}
                </option>
                <option value="custom-cli">Custom CLI...</option>
              </optgroup>
              <optgroup label={t.aiChat.catCloudApi}>
                <option value="openai-api">OpenAI API</option>
                <option value="anthropic-api">Anthropic Claude API</option>
                <option value="gemini-api">Google Gemini API</option>
              </optgroup>
              <optgroup label={t.aiChat.catLocal}>
                {hostOs === 'macos' && (
                  <option value="apple-foundation-models">
                    Apple Foundation Models{' '}
                    {aiCapabilities?.appleFoundationModelsAvailable ? '●' : ''}
                  </option>
                )}
                <option value="ollama">
                  Ollama {aiCapabilities?.ollamaRunning ? '●' : ''}
                </option>
                <option value="lmstudio">
                  LM Studio {aiCapabilities?.lmstudioRunning ? '●' : ''}
                </option>
                <option value="openai-compat">OpenAI-Compatible</option>
              </optgroup>
            </select>
          </div>

          {aiConfig.provider !== 'custom-cli' && (
            <div className="field-row">
              <label>{t.aiChat.modelLabel}</label>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <Cpu size={13} style={{ opacity: 0.7, flexShrink: 0 }} />
                {availableModelOptions.length > 0 ? (
                  <select
                    className="select-input"
                    style={{ flex: 1 }}
                    value={
                      aiConfig.provider === 'apple-foundation-models'
                        ? aiConfig.model === 'permissive'
                          ? 'permissive'
                          : 'default'
                        : isCustomModelValue
                          ? '__custom__'
                          : aiConfig.model
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__custom__') {
                        setCustomModelInputMode(true);
                      } else {
                        setCustomModelInputMode(false);
                        updateModelChoice(val);
                      }
                    }}
                  >
                    {isSubscriptionCliProvider(aiConfig.provider) && (
                      <option value="">
                        {aiConfig.provider === 'codex-cli' && aiCapabilities?.codexDefaultModel
                          ? `${t.aiChat.defaultModelOption} (${aiCapabilities.codexDefaultModel})`
                          : aiConfig.provider === 'antigravity-cli' &&
                              aiCapabilities?.antigravityDefaultModel
                            ? `${t.aiChat.defaultModelOption} (${aiCapabilities.antigravityDefaultModel})`
                            : t.aiChat.defaultModelOption}
                      </option>
                    )}
                    {availableModelOptions.map((m) => (
                      <option key={m} value={m}>
                        {aiConfig.provider === 'apple-foundation-models'
                          ? m === 'permissive'
                            ? t.aiChat.appleFmModelPermissive
                            : t.aiChat.appleFmModelDefault
                          : m}
                      </option>
                    ))}
                    {aiConfig.provider !== 'apple-foundation-models' && (
                      <option value="__custom__">{t.aiChat.customModelOption}</option>
                    )}
                  </select>
                ) : (
                  <input
                    type="text"
                    className="text-input"
                    style={{ flex: 1 }}
                    value={aiConfig.model}
                    onChange={(e) => updateModelChoice(e.target.value)}
                    placeholder={DEFAULT_MODELS[aiConfig.provider] || t.aiChat.modelPlaceholder}
                  />
                )}
                {canRefreshModels && (
                  <button
                    type="button"
                    className="icon-btn-sm"
                    onClick={handleRefreshModels}
                    disabled={loadingModels}
                    title={t.aiChat.refreshModels}
                  >
                    <RefreshCw size={12} className={loadingModels ? 'spin' : ''} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {aiConfig.provider !== 'custom-cli' &&
          availableModelOptions.length > 0 &&
          isCustomModelValue && (
            <div className="field-row">
              <label>{t.aiChat.customModelOption}</label>
              <input
                type="text"
                className="text-input"
                value={aiConfig.model}
                onChange={(e) => updateModelChoice(e.target.value)}
                placeholder={t.aiChat.modelPlaceholder}
              />
            </div>
          )}

        {aiConfig.provider === 'custom-cli' && (
          <div className="field-row">
            <label>{t.aiChat.customCliLabel}</label>
            <input
              type="text"
              className="text-input"
              value={aiConfig.customCliCmd}
              onChange={(e) => onAiConfigChange({ ...aiConfig, customCliCmd: e.target.value })}
              placeholder="codex exec - || ollama run llama3.2"
            />
            <span className="ai-hint-text">{t.aiChat.customCliHint}</span>
          </div>
        )}

        {needsApiKey && (
          <div className="field-row">
            <label>{t.aiChat.apiKeyLabel}</label>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <div className="ai-key-input-wrap" style={{ flex: 1, minWidth: 220 }}>
                <KeyRound size={12} />
                <input
                  type={showKey ? 'text' : 'password'}
                  className="text-input"
                  value={aiConfig.apiKeys[aiConfig.provider] || ''}
                  onChange={(e) =>
                    onAiConfigChange({
                      ...aiConfig,
                      apiKeys: {
                        ...aiConfig.apiKeys,
                        [aiConfig.provider]: e.target.value,
                      },
                    })
                  }
                  placeholder={t.aiChat.apiKeyPlaceholder}
                />
                <button
                  type="button"
                  className="icon-btn-sm"
                  onClick={() => setShowKey((v) => !v)}
                >
                  {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </div>
              {API_KEY_URLS[aiConfig.provider] && (
                <button
                  type="button"
                  className="mini-pill-btn"
                  onClick={() => handleAssistAction('open-url', API_KEY_URLS[aiConfig.provider])}
                >
                  <ExternalLink size={11} />
                  <span>{t.aiChat.getApiKeyBtn}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {supportsBaseUrl && (
          <div className="field-row">
            <label>{t.aiChat.baseUrlLabel}</label>
            {aiConfig.apiKeys[aiConfig.provider] && <small>{t.actions.close === '閉じる'
              ? '接続先を変更するには、先にAPIキー欄を空にしてください。'
              : 'Clear the API key before changing the endpoint.'}</small>}
            <input
              type="text"
              className="text-input"
              readOnly={!!aiConfig.apiKeys[aiConfig.provider]}
              value={
                aiConfig.baseUrls[aiConfig.provider] ?? DEFAULT_BASE_URLS[aiConfig.provider] ?? ''
              }
              onChange={(e) =>
                onAiConfigChange({
                  ...aiConfig,
                  baseUrls: {
                    ...aiConfig.baseUrls,
                    [aiConfig.provider]: e.target.value,
                  },
                })
              }
            />
          </div>
        )}

        {aiConfig.provider === 'apple-foundation-models' && providerStatus?.ok && (
          <div className="platform-hint-note">
            <span>{t.aiChat.appleFmContextHint}</span>
          </div>
        )}

        {/* Setup / Troubleshooting Guide when not ready */}
        {problemText && (
          <div className="ai-connect-card" style={{ marginTop: 2 }}>
            <p className="ai-connect-desc" style={{ marginTop: 0 }}>
              {problemText}
            </p>
            <div className="ai-connect-actions">
              {reason === 'missing-cli' && setupInfo && (
                <>
                  <code className="ai-connect-cmd">{setupInfo.installCmd}</code>
                  {aiConfig.provider !== 'antigravity-cli' &&
                    aiCapabilities &&
                    aiCapabilities.nodeInstalled === false && (
                      <div className="ai-node-prereq-box">
                        <AlertCircle size={12} />
                        <span>{t.aiChat.nodeRequiredHint}</span>
                      </div>
                    )}
                  <div className="ai-connect-btn-row">
                    <button
                      type="button"
                      className="mini-pill-btn is-active"
                      disabled={Boolean(assistBusy)}
                      onClick={() =>
                        handleAssistAction(
                          'run-terminal-setup',
                          setupInfo.installKey,
                          setupInfo.installCmd
                        )
                      }
                    >
                      <Terminal size={11} />
                      <span>{t.aiChat.openTerminalSetupBtn}</span>
                    </button>
                    {aiConfig.provider !== 'antigravity-cli' &&
                      aiCapabilities &&
                      aiCapabilities.nodeInstalled === false && (
                        <button
                          type="button"
                          className="mini-pill-btn"
                          onClick={() => handleAssistAction('open-url', 'https://nodejs.org/')}
                        >
                          <ExternalLink size={11} />
                          <span>{t.aiChat.downloadNodeBtn}</span>
                        </button>
                      )}
                    {aiConfig.provider === 'antigravity-cli' && aiCapabilities?.antigravityApp && (
                      <button
                        type="button"
                        className="mini-pill-btn"
                        disabled={Boolean(assistBusy)}
                        onClick={() => handleAssistAction('open-antigravity')}
                      >
                        <Play size={11} />
                        <span>{hostOs === 'macos' ? 'Antigravity.app' : 'Antigravity'}</span>
                      </button>
                    )}
                    {aiConfig.provider === 'antigravity-cli' && (
                      <button
                        type="button"
                        className="mini-pill-btn"
                        onClick={() =>
                          handleAssistAction('open-url', 'https://antigravity.google/download')
                        }
                      >
                        <ExternalLink size={11} />
                        <span>antigravity.google</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="mini-pill-btn"
                      onClick={() => handleCopyCommand(setupInfo.installCmd)}
                    >
                      <ClipboardCopy size={11} />
                      <span>{t.aiChat.copyCommandBtn}</span>
                    </button>
                  </div>
                </>
              )}

              {reason === 'missing-auth' && setupInfo && (
                <>
                  {authHint && (
                    <div className="platform-hint-note">
                      <span>{authHint}</span>
                    </div>
                  )}
                  <div className="ai-connect-btn-row">
                    <button
                      type="button"
                      className="mini-pill-btn is-active"
                      disabled={Boolean(assistBusy)}
                      onClick={() =>
                        handleAssistAction(
                          'run-terminal-setup',
                          setupInfo.loginKey,
                          setupInfo.loginCmd
                        )
                      }
                    >
                      <Terminal size={11} />
                      <span>{t.aiChat.openTerminalLoginBtn}</span>
                    </button>
                    <button
                      type="button"
                      className="mini-pill-btn"
                      onClick={() => handleCopyCommand(setupInfo.loginCmd)}
                    >
                      <ClipboardCopy size={11} />
                      <span>{setupInfo.loginCmd}</span>
                    </button>
                  </div>
                </>
              )}

              {reason === 'ollama-not-running' && (
                <div className="ai-connect-btn-row">
                  <button
                    type="button"
                    className="mini-pill-btn is-active"
                    disabled={Boolean(assistBusy)}
                    onClick={() => handleAssistAction('start-ollama')}
                  >
                    {assistBusy === 'start-ollama' ? (
                      <Loader2 size={11} className="spin" />
                    ) : (
                      <Play size={11} />
                    )}
                    <span>
                      {assistBusy === 'start-ollama'
                        ? t.aiChat.startingOllama
                        : t.aiChat.startOllamaBtn}
                    </span>
                  </button>
                </div>
              )}

              {reason === 'ollama-no-models' && (
                <>
                  <div className="platform-hint-note">
                    <span>{t.aiChat.ollamaNoModelsHint}</span>
                  </div>
                  <div className="ai-connect-btn-row">
                    <button
                      type="button"
                      className="mini-pill-btn is-active"
                      disabled={Boolean(assistBusy)}
                      onClick={() =>
                        handleAssistAction(
                          'run-terminal-setup',
                          'ollama-pull-llama3.2',
                          'ollama pull llama3.2'
                        )
                      }
                    >
                      <Terminal size={11} />
                      <span>{t.aiChat.pullLlamaBtn}</span>
                    </button>
                    <button
                      type="button"
                      className="mini-pill-btn"
                      disabled={Boolean(assistBusy)}
                      onClick={() =>
                        handleAssistAction(
                          'run-terminal-setup',
                          'ollama-pull-qwen2.5',
                          'ollama pull qwen2.5:7b'
                        )
                      }
                    >
                      <Terminal size={11} />
                      <span>{t.aiChat.pullQwenBtn}</span>
                    </button>
                  </div>
                </>
              )}

              {reason === 'ollama-not-installed' && (
                <div className="ai-connect-btn-row">
                  <button
                    type="button"
                    className="mini-pill-btn is-active"
                    onClick={() => handleAssistAction('open-url', 'https://ollama.com/download')}
                  >
                    <ExternalLink size={11} />
                    <span>{t.aiChat.downloadOllamaBtn}</span>
                  </button>
                  <button
                    type="button"
                    className="mini-pill-btn"
                    onClick={() => handleCopyCommand(ollamaInstallCmd)}
                  >
                    <ClipboardCopy size={11} />
                    <span>{ollamaInstallCmd}</span>
                  </button>
                </div>
              )}

              {reason === 'lmstudio-not-running' && (
                <>
                  <div className="platform-hint-note">
                    <span>{t.aiChat.lmstudioServerSteps}</span>
                  </div>
                  <div className="ai-connect-btn-row">
                    {aiCapabilities?.lmstudioInstalled ? (
                      <button
                        type="button"
                        className="mini-pill-btn is-active"
                        disabled={Boolean(assistBusy)}
                        onClick={() => handleAssistAction('open-lmstudio')}
                      >
                        <Play size={11} />
                        <span>{t.aiChat.openLmStudioBtn}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="mini-pill-btn is-active"
                        onClick={() => handleAssistAction('open-url', 'https://lmstudio.ai/')}
                      >
                        <ExternalLink size={11} />
                        <span>LM Studio</span>
                      </button>
                    )}
                  </div>
                </>
              )}

              {(reason === 'apple-fm-not-enabled' || reason === 'apple-fm-model-not-ready') && (
                <div className="ai-connect-btn-row">
                  <button
                    type="button"
                    className="mini-pill-btn is-active"
                    disabled={Boolean(assistBusy)}
                    onClick={() => handleAssistAction('open-apple-intelligence-settings')}
                  >
                    <Settings2 size={11} />
                    <span>{t.aiChat.appleFmOpenSettingsBtn}</span>
                  </button>
                </div>
              )}

              {(reason === 'missing-cli' ||
                reason === 'missing-auth' ||
                reason === 'ollama-not-installed' ||
                reason === 'ollama-no-models') && (
                <div className="platform-hint-note">
                  <span>
                    {hostOs === 'windows'
                      ? t.aiChat.platformNoteWindows
                      : hostOs === 'linux'
                        ? t.aiChat.platformNoteLinux
                        : t.aiChat.platformNoteMacos}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="ai-connect-btn-row">
          <button
            type="button"
            className="mini-pill-btn"
            disabled={Boolean(assistBusy)}
            onClick={handleTestConnection}
          >
            {assistBusy === 'test' ? <Loader2 size={11} className="spin" /> : <Zap size={11} />}
            <span>
              {assistBusy === 'test' ? t.aiChat.testingConnection : t.aiChat.testConnectionBtn}
            </span>
          </button>
        </div>

        {assistFeedback && (
          <div className={`ai-connect-feedback ${assistFeedback.ok ? 'is-ok' : 'is-err'}`}>
            {assistFeedback.text}
          </div>
        )}

        {readyAlternatives.length > 0 && (
          <div className="ai-switch-section">
            <div className="ai-switch-title">{t.aiChat.availableSwitchTitle}</div>
            <div className="ai-switch-chips">
              {readyAlternatives.map((alt) => (
                <button
                  key={alt}
                  type="button"
                  className="ai-switch-pill"
                  onClick={() => handleProviderChange(alt)}
                >
                  <CheckCircle2 size={11} />
                  <span>
                    {PROVIDER_LABELS[alt]} {t.aiChat.switchToProvider}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
