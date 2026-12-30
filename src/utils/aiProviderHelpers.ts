import type { Translations } from '../i18n/types';
import type { AiCapabilities, AiProviderConfig, AiProviderId } from '../types';
import type { HostOs } from './platform';

export const DEFAULT_BASE_URLS: Partial<Record<AiProviderId, string>> = {
  'openai-api': 'https://api.openai.com/v1',
  'anthropic-api': 'https://api.anthropic.com',
  ollama: 'http://127.0.0.1:11434',
  lmstudio: 'http://127.0.0.1:1234/v1',
  'openai-compat': 'http://127.0.0.1:8080/v1',
};

export const DEFAULT_MODELS: Partial<Record<AiProviderId, string>> = {
  'openai-api': 'gpt-4.1',
  'anthropic-api': 'claude-sonnet-4-5',
  'gemini-api': 'gemini-2.5-flash',
  'apple-foundation-models': 'default',
};

export const APPLE_FM_MODELS = ['default', 'permissive'] as const;

export const CURATED_SUBSCRIPTION_MODELS: Partial<Record<AiProviderId, string[]>> = {
  'codex-cli': ['gpt-5.4', 'gpt-5.3-codex', 'gpt-5.2-codex', 'o4-mini', 'o3'],
  'claude-cli': [
    'sonnet',
    'opus',
    'haiku',
    'claude-sonnet-4-5',
    'claude-opus-4-1',
    'claude-haiku-4-5',
  ],
  'gemini-cli': [
    'auto',
    'gemini-3.8-flash',
    'gemini-3.5-flash',
    'gemini-3.1-pro-preview',
    'gemini-3-flash-preview',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-2.5-pro',
  ],
  'antigravity-cli': [
    'gemini-4-hydrogen-high',
    'gemini-4-hydrogen-medium',
    'gemini-4-argon-high',
    'gemini-4-argon-medium',
    'gemini-3.8-flash-high',
    'gemini-3.8-flash-medium',
    'claude-opus-5-5-high',
    'claude-sonnet-5-5-medium',
    'gpt-oss-120b-medium',
  ],
};

export const CLOUD_API_MODELS: Partial<Record<AiProviderId, string[]>> = {
  'openai-api': ['gpt-4.1', 'gpt-4.1-mini', 'o4-mini', 'gpt-4o'],
  'anthropic-api': ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-haiku-4-5'],
  'gemini-api': [
    'gemini-2.5-flash',
    'gemini-2.5-pro',
    'gemini-3.1-pro-preview',
    'gemini-3-flash-preview',
    'gemini-2.5-flash-lite',
  ],
};

export const PROVIDER_LABELS: Record<AiProviderId, string> = {
  'codex-cli': 'Codex CLI',
  'claude-cli': 'Claude Code CLI',
  'gemini-cli': 'Gemini CLI',
  'antigravity-cli': 'Antigravity CLI',
  'custom-cli': 'Custom CLI',
  'openai-api': 'OpenAI API',
  'anthropic-api': 'Anthropic API',
  'gemini-api': 'Gemini API',
  'apple-foundation-models': 'Apple Foundation Models',
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  'openai-compat': 'OpenAI-Compat',
};

export const API_KEY_URLS: Partial<Record<AiProviderId, string>> = {
  'openai-api': 'https://platform.openai.com/api-keys',
  'anthropic-api': 'https://console.anthropic.com/settings/keys',
  'gemini-api': 'https://aistudio.google.com/apikey',
};

export function isSubscriptionCliProvider(provider: AiProviderId): boolean {
  return (
    provider === 'codex-cli' ||
    provider === 'claude-cli' ||
    provider === 'gemini-cli' ||
    provider === 'antigravity-cli'
  );
}

export function isLocalModelProvider(provider: AiProviderId): boolean {
  return provider === 'ollama' || provider === 'lmstudio' || provider === 'openai-compat';
}

export function providerNeedsApiKey(provider: AiProviderId): boolean {
  return (
    provider === 'openai-api' ||
    provider === 'anthropic-api' ||
    provider === 'gemini-api' ||
    provider === 'openai-compat'
  );
}

export function providerSupportsBaseUrl(provider: AiProviderId): boolean {
  return (
    provider === 'openai-api' ||
    provider === 'anthropic-api' ||
    provider === 'ollama' ||
    provider === 'lmstudio' ||
    provider === 'openai-compat'
  );
}

export interface ProviderSetupInfo {
  installKey: string;
  loginKey: string;
  installCmd: string;
  loginCmd: string;
}

export function getProviderSetupInfo(
  provider: AiProviderId,
  hostOs: HostOs
): ProviderSetupInfo | null {
  switch (provider) {
    case 'codex-cli':
      return {
        installKey: 'codex-install',
        loginKey: 'codex-login',
        installCmd: 'npm install -g @openai/codex && codex login',
        loginCmd: 'codex login',
      };
    case 'claude-cli':
      return {
        installKey: 'claude-install',
        loginKey: 'claude-login',
        installCmd: 'npm install -g @anthropic-ai/claude-code && claude',
        loginCmd: 'claude',
      };
    case 'gemini-cli':
      return {
        installKey: 'gemini-install',
        loginKey: 'gemini-login',
        installCmd: 'npm install -g @google/gemini-cli && gemini',
        loginCmd: 'gemini',
      };
    case 'antigravity-cli':
      return {
        installKey: 'antigravity-install',
        loginKey: 'antigravity-login',
        installCmd:
          hostOs === 'windows'
            ? 'powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://antigravity.google/cli/install.ps1 | iex"'
            : 'curl -fsSL https://antigravity.google/cli/install.sh | bash && agy',
        loginCmd: 'agy',
      };
    default:
      return null;
  }
}

export function getOllamaInstallCmd(hostOs: HostOs): string {
  if (hostOs === 'windows') return 'winget install Ollama.Ollama';
  if (hostOs === 'linux') return 'curl -fsSL https://ollama.com/install.sh | sh';
  return 'brew install ollama';
}

export type ProviderStatusReason =
  | 'ok'
  | 'missing-cli'
  | 'missing-auth'
  | 'apple-fm-unavailable'
  | 'apple-fm-not-enabled'
  | 'apple-fm-model-not-ready'
  | 'apple-fm-device-not-eligible'
  | 'apple-fm-unsupported-os'
  | 'ollama-not-running'
  | 'ollama-not-installed'
  | 'ollama-no-models'
  | 'lmstudio-not-running'
  | 'missing-apikey'
  | 'missing-custom-cli';

export interface ProviderStatusResult {
  ok: boolean;
  reason: ProviderStatusReason;
  text: string;
}

export function computeProviderStatus(params: {
  provider: AiProviderId;
  caps: AiCapabilities | null;
  config: AiProviderConfig;
  localModels?: string[];
  hostOs: HostOs;
  aiChatLabels: Translations['aiChat'];
}): ProviderStatusResult | null {
  const { provider, caps, config, localModels = [], hostOs, aiChatLabels } = params;
  if (!caps) return null;

  switch (provider) {
    case 'codex-cli':
      if (!caps.codexCli) return { ok: false, reason: 'missing-cli', text: aiChatLabels.notFound };
      if (!caps.codexLoggedIn) return { ok: false, reason: 'missing-auth', text: aiChatLabels.loginNeeded };
      return { ok: true, reason: 'ok', text: aiChatLabels.detected };
    case 'claude-cli':
      if (!caps.claudeCli) return { ok: false, reason: 'missing-cli', text: aiChatLabels.notFound };
      if (!caps.claudeLoggedIn) return { ok: false, reason: 'missing-auth', text: aiChatLabels.loginNeeded };
      return { ok: true, reason: 'ok', text: aiChatLabels.detected };
    case 'gemini-cli':
      if (!caps.geminiCli) return { ok: false, reason: 'missing-cli', text: aiChatLabels.notFound };
      if (!caps.geminiLoggedIn) return { ok: false, reason: 'missing-auth', text: aiChatLabels.loginNeeded };
      return { ok: true, reason: 'ok', text: aiChatLabels.detected };
    case 'antigravity-cli':
      if (!caps.antigravityCli) return { ok: false, reason: 'missing-cli', text: aiChatLabels.notFound };
      if (!caps.antigravityLoggedIn) return { ok: false, reason: 'missing-auth', text: aiChatLabels.loginNeeded };
      return { ok: true, reason: 'ok', text: aiChatLabels.detected };
    case 'apple-foundation-models': {
      if (hostOs !== 'macos') {
        return { ok: false, reason: 'apple-fm-unavailable', text: aiChatLabels.appleFmUnavailable };
      }
      if (caps.appleFoundationModelsAvailable) {
        return { ok: true, reason: 'ok', text: aiChatLabels.appleFmReady };
      }
      const status = caps.appleFoundationModelsStatus;
      if (status === 'apple_intelligence_not_enabled') {
        return { ok: false, reason: 'apple-fm-not-enabled', text: aiChatLabels.appleFmUnavailable };
      }
      if (status === 'model_not_ready') {
        return { ok: false, reason: 'apple-fm-model-not-ready', text: aiChatLabels.appleFmUnavailable };
      }
      if (status === 'device_not_eligible') {
        return { ok: false, reason: 'apple-fm-device-not-eligible', text: aiChatLabels.appleFmUnavailable };
      }
      if (status === 'unsupported_os') {
        return { ok: false, reason: 'apple-fm-unsupported-os', text: aiChatLabels.appleFmUnavailable };
      }
      return { ok: false, reason: 'apple-fm-unavailable', text: aiChatLabels.appleFmUnavailable };
    }
    case 'ollama':
      if (!caps.ollamaRunning) {
        return {
          ok: false,
          reason: caps.ollamaInstalled ? 'ollama-not-running' : 'ollama-not-installed',
          text: aiChatLabels.offline,
        };
      }
      if (caps.ollamaModels.length === 0) {
        return { ok: false, reason: 'ollama-no-models', text: `${aiChatLabels.running} (0)` };
      }
      return {
        ok: true,
        reason: 'ok',
        text: `${aiChatLabels.running} (${caps.ollamaModels.length})`,
      };
    case 'lmstudio':
      if (!caps.lmstudioRunning) {
        return { ok: false, reason: 'lmstudio-not-running', text: aiChatLabels.offline };
      }
      return {
        ok: true,
        reason: 'ok',
        text: `${aiChatLabels.running} (${caps.lmstudioModels.length})`,
      };
    case 'openai-api':
    case 'anthropic-api':
    case 'gemini-api': {
      const hasKey = Boolean(config.apiKeys[provider]?.trim());
      return {
        ok: hasKey,
        reason: hasKey ? 'ok' : 'missing-apikey',
        text: hasKey ? 'API Key OK' : 'API Key ?',
      };
    }
    case 'custom-cli': {
      const hasCmd = Boolean(config.customCliCmd.trim());
      return {
        ok: hasCmd,
        reason: hasCmd ? 'ok' : 'missing-custom-cli',
        text: hasCmd ? 'CLI OK' : aiChatLabels.notFound,
      };
    }
    case 'openai-compat': {
      const count = localModels.length;
      return {
        ok: count > 0 || Boolean(config.baseUrls['openai-compat']?.trim()),
        reason: 'ok',
        text: count > 0 ? `${aiChatLabels.running} (${count})` : 'OpenAI-Compat',
      };
    }
    default:
      return null;
  }
}

export function getProviderProblemDescription(
  provider: AiProviderId,
  reason: ProviderStatusReason,
  statusText: string,
  aiChatLabels: Translations['aiChat']
): string {
  if (reason === 'missing-cli') {
    if (provider === 'codex-cli') return aiChatLabels.missingCliCodex;
    if (provider === 'claude-cli') return aiChatLabels.missingCliClaude;
    if (provider === 'gemini-cli') return aiChatLabels.missingCliGemini;
    if (provider === 'antigravity-cli') return aiChatLabels.missingCliAntigravity;
    return aiChatLabels.notInstalledCli;
  }
  if (reason === 'missing-auth') return aiChatLabels.notLoggedInCli;
  if (reason === 'ollama-not-running') return aiChatLabels.ollamaNotRunningDesc;
  if (reason === 'ollama-no-models') return aiChatLabels.ollamaNoModelsDesc;
  if (reason === 'ollama-not-installed') return aiChatLabels.ollamaNotInstalledDesc;
  if (reason === 'lmstudio-not-running') return aiChatLabels.lmstudioNotRunningDesc;
  if (reason === 'apple-fm-not-enabled') return aiChatLabels.appleFmNotEnabledDesc;
  if (reason === 'apple-fm-model-not-ready') return aiChatLabels.appleFmModelNotReadyDesc;
  if (reason === 'apple-fm-device-not-eligible') return aiChatLabels.appleFmDeviceNotEligibleDesc;
  if (reason === 'apple-fm-unsupported-os') return aiChatLabels.appleFmUnsupportedOsDesc;
  if (reason === 'apple-fm-unavailable') return aiChatLabels.appleFmUnavailableDesc;
  if (reason === 'missing-apikey') return aiChatLabels.apiKeyMissingDesc;
  if (reason === 'missing-custom-cli') return aiChatLabels.customCliMissingDesc;
  return `${PROVIDER_LABELS[provider]} (${statusText})`;
}

export function getReadyAlternativeProviders(params: {
  caps: AiCapabilities | null;
  config: AiProviderConfig;
  hostOs: HostOs;
}): AiProviderId[] {
  const { caps, config, hostOs } = params;
  if (!caps) return [];
  const list: AiProviderId[] = [];
  if (caps.codexCli && caps.codexLoggedIn) list.push('codex-cli');
  if (caps.claudeCli && caps.claudeLoggedIn) list.push('claude-cli');
  if (caps.geminiCli && caps.geminiLoggedIn) list.push('gemini-cli');
  if (caps.antigravityCli && caps.antigravityLoggedIn) list.push('antigravity-cli');
  if (hostOs === 'macos' && caps.appleFoundationModelsAvailable) {
    list.push('apple-foundation-models');
  }
  if (caps.ollamaRunning && caps.ollamaModels.length > 0) list.push('ollama');
  if (caps.lmstudioRunning && caps.lmstudioModels.length > 0) list.push('lmstudio');
  if (config.apiKeys['openai-api']?.trim()) list.push('openai-api');
  if (config.apiKeys['anthropic-api']?.trim()) list.push('anthropic-api');
  if (config.apiKeys['gemini-api']?.trim()) list.push('gemini-api');
  return list.filter((id) => id !== config.provider);
}
