import { ServiceUnavailableException } from '@nestjs/common';
import { createOpenAI } from '@ai-sdk/openai';

export type ChatbotReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high';

export interface ChatbotRuntimeConfig {
  providerName: string;
  baseURL: string;
  apiKey: string;
  modelId: string;
  temperature: number;
  maxOutputTokens: number;
  reasoningEffort: ChatbotReasoningEffort;
  timeoutMs: number;
  maxHistoryMessages: number;
  maxInputLength: number;
  rateLimitPerMinute: number;
  maxToolSteps: number;
}

const VALID_REASONING_EFFORTS: ReadonlySet<string> = new Set([
  'none',
  'minimal',
  'low',
  'medium',
  'high',
]);

function envNumber(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

function normalizeBaseUrl(rawUrl: string | undefined): string {
  const trimmed = (rawUrl || 'https://api.xingchiapi.com/v1').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return 'https://api.xingchiapi.com/v1';
  }
  return trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`;
}

function normalizeReasoningEffort(value: string | undefined): ChatbotReasoningEffort {
  const normalized = (value || 'none').trim().toLowerCase();
  if (VALID_REASONING_EFFORTS.has(normalized)) {
    return normalized as ChatbotReasoningEffort;
  }
  return 'none';
}

export function getChatbotConfig(): ChatbotRuntimeConfig {
  const apiKey = (process.env.AI_CHAT_API_KEY || '').trim();
  if (!apiKey || apiKey.startsWith('replace-with')) {
    throw new ServiceUnavailableException('AI chatbot API key is not configured');
  }

  return {
    providerName: 'openai',
    baseURL: normalizeBaseUrl(process.env.AI_CHAT_BASE_URL),
    apiKey,
    modelId: (process.env.AI_CHAT_MODEL || 'gpt-6.1-sol').trim(),
    temperature: envNumber('AI_CHAT_TEMPERATURE', 0.4, 0, 1.2),
    maxOutputTokens: Math.floor(envNumber('AI_CHAT_MAX_OUTPUT_TOKENS', 450, 100, 1200)),
    reasoningEffort: normalizeReasoningEffort(process.env.AI_CHAT_REASONING_EFFORT),
    timeoutMs: Math.floor(envNumber('AI_CHAT_TIMEOUT_MS', 35000, 3000, 60000)),
    maxHistoryMessages: Math.floor(envNumber('AI_CHAT_MAX_HISTORY_MESSAGES', 8, 2, 20)),
    maxInputLength: 1000,
    rateLimitPerMinute: Math.floor(envNumber('AI_CHAT_RATE_LIMIT_PER_MINUTE', 20, 5, 120)),
    maxToolSteps: 3,
  };
}

export function createChatbotLanguageModel(config: ChatbotRuntimeConfig) {
  const provider = createOpenAI({
    baseURL: config.baseURL,
    apiKey: config.apiKey,
  });

  const apiMode = (process.env.AI_CHAT_API_MODE || 'chat').trim().toLowerCase();
  return apiMode === 'responses'
    ? provider.responses(config.modelId)
    : provider.chat(config.modelId);
}
