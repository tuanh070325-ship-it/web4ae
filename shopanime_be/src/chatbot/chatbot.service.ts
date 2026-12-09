import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  convertToModelMessages,
  generateText,
  stepCountIs,
  streamText,
  type ModelMessage,
  type UIMessage,
} from 'ai';
import type { Response } from 'express';
import { verifyAuthToken } from '../auth/token.js';
import { resolveVerifiedTokenUser } from '../db/auth.guard.js';
import { DbService } from '../db/db.service.js';
import {
  createChatbotLanguageModel,
  getChatbotConfig,
  type ChatbotRuntimeConfig,
} from './chatbot.config.js';
import {
  buildChatbotSystemPrompt,
  CHATBOT_FALLBACK_REPLY,
  DEFAULT_CHATBOT_SUGGESTIONS,
} from './chatbot.prompts.js';
import { createChatbotTools } from './chatbot.tools.js';
import { ProductKnowledgeService } from './product-knowledge.service.js';

export interface ChatbotMessageRequestBody {
  message?: unknown;
  sessionId?: unknown;
  pageUrl?: unknown;
  history?: Array<{
    role?: unknown;
    content?: unknown;
  }>;
}

export interface ChatbotStreamRequestBody {
  messages?: UIMessage[];
  sessionId?: unknown;
  pageUrl?: unknown;
}

export interface ChatbotResponse {
  reply: string;
  suggestions: string[];
  handoff: boolean;
}

interface AuthContext {
  userId: number | null;
  username: string | undefined;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed || undefined;
}

function stripThinkingTags(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\/?think>/gi, '')
    .trim();
}

function buildFollowUpSuggestions(reply: string, userMessage: string): string[] {
  const combined = `${userMessage} ${reply}`.toLowerCase();
  if (combined.includes('đơn hàng') || combined.includes('order')) {
    return [
      'Phí ship và thời gian giao hàng thế nào?',
      'Shop hỗ trợ thanh toán VietQR không?',
      'Hiện có manga nào đang giảm giá?',
    ];
  }
  if (combined.includes('giảm giá') || combined.includes('sale')) {
    return [
      'Gợi ý thêm manga hành động bán chạy',
      'Có truyện nào dưới $15 không?',
      'Chính sách freeship của shop thế nào?',
    ];
  }
  return DEFAULT_CHATBOT_SUGGESTIONS;
}

@Injectable()
export class ChatbotService {
  private readonly logger = new Logger(ChatbotService.name);
  private readonly rateLimits = new Map<string, RateLimitBucket>();

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ProductKnowledgeService) private readonly productKnowledge: ProductKnowledgeService,
  ) {}

  async resolveAuthContext(authorizationHeader: string | undefined): Promise<AuthContext> {
    if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
      return { userId: null, username: undefined };
    }
    const token = authorizationHeader.slice(7).trim();
    if (!token) {
      return { userId: null, username: undefined };
    }
    const payload = verifyAuthToken(token);
    if (!payload) {
      return { userId: null, username: undefined };
    }
    const verifiedUser = await resolveVerifiedTokenUser(this.db, payload);
    if (!verifiedUser) {
      return { userId: null, username: undefined };
    }
    return {
      userId: verifiedUser.id,
      username: verifiedUser.username,
    };
  }

  private assertRateLimit(clientKey: string, limitPerMinute: number): void {
    const now = Date.now();
    const existing = this.rateLimits.get(clientKey);

    if (!existing || existing.resetAt <= now) {
      this.rateLimits.set(clientKey, { count: 1, resetAt: now + 60_000 });
      if (this.rateLimits.size > 2000) {
        for (const [key, bucket] of this.rateLimits.entries()) {
          if (bucket.resetAt <= now) {
            this.rateLimits.delete(key);
          }
        }
      }
      return;
    }

    if (existing.count >= limitPerMinute) {
      throw new HttpException(
        'Bạn đang gửi tin nhắn hơi nhanh, vui lòng chờ một lát rồi thử lại nhé.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    existing.count += 1;
  }

  private buildProviderOptions(config: ChatbotRuntimeConfig) {
    const isReasoningModel = /^(o1|o3|o4|gpt-5|gpt-6)/i.test(config.modelId);
    if (!isReasoningModel) {
      return undefined;
    }
    return {
      openai: {
        reasoningEffort: config.reasoningEffort,
        store: false,
      },
    };
  }

  private trimUiMessages(messages: UIMessage[], maxHistory: number): UIMessage[] {
    if (!Array.isArray(messages)) {
      return [];
    }
    return messages.slice(-maxHistory);
  }

  private buildHistoryMessages(
    history: ChatbotMessageRequestBody['history'],
    currentMessage: string,
    maxHistory: number,
  ): ModelMessage[] {
    const items: ModelMessage[] = [];
    if (Array.isArray(history)) {
      const recent = history.slice(-(maxHistory - 1));
      for (const item of recent) {
        const content = optionalString(item?.content);
        if (!content) {
          continue;
        }
        if (item?.role === 'user') {
          items.push({ role: 'user', content: content.slice(0, 1000) });
        } else if (item?.role === 'assistant') {
          items.push({ role: 'assistant', content: content.slice(0, 1200) });
        }
      }
    }
    items.push({ role: 'user', content: currentMessage });
    return items;
  }

  async streamChat(
    body: ChatbotStreamRequestBody,
    res: Response,
    context: { authorization?: string; clientIp?: string },
  ): Promise<void> {
    const config = getChatbotConfig();
    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    if (rawMessages.length === 0) {
      throw new BadRequestException('Messages are required');
    }

    const lastMessage = rawMessages[rawMessages.length - 1];
    const lastText = Array.isArray(lastMessage?.parts)
      ? lastMessage.parts
          .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
          .map((part) => part.text)
          .join('')
          .trim()
      : '';

    if (!lastText) {
      throw new BadRequestException('Message content cannot be empty');
    }
    if (lastText.length > config.maxInputLength) {
      throw new BadRequestException(
        `Message must be ${config.maxInputLength} characters or fewer`,
      );
    }

    const rateKey = optionalString(body.sessionId) || context.clientIp || 'anonymous';
    this.assertRateLimit(rateKey, config.rateLimitPerMinute);

    const authContext = await this.resolveAuthContext(context.authorization);
    const trimmedMessages = this.trimUiMessages(rawMessages, config.maxHistoryMessages);
    const modelMessages = await convertToModelMessages(trimmedMessages);
    const model = createChatbotLanguageModel(config);
    const tools = createChatbotTools({
      db: this.db,
      productKnowledge: this.productKnowledge,
      authenticatedUserId: authContext.userId,
    });

    const result = streamText({
      model,
      system: buildChatbotSystemPrompt({
        pageUrl: optionalString(body.pageUrl),
        username: authContext.username,
        isAuthenticated: Boolean(authContext.userId),
      }),
      messages: modelMessages,
      tools,
      stopWhen: stepCountIs(config.maxToolSteps),
      temperature: config.temperature,
      maxOutputTokens: config.maxOutputTokens,
      providerOptions: this.buildProviderOptions(config),
      timeout: config.timeoutMs,
      onError: ({ error }) => {
        this.logger.error(
          `AI chatbot stream error: ${error instanceof Error ? error.message : String(error)}`,
        );
      },
    });

    result.pipeUIMessageStreamToResponse(res, {
      sendReasoning: false,
      onError: () => CHATBOT_FALLBACK_REPLY,
    });
  }

  async sendMessage(
    body: ChatbotMessageRequestBody,
    context: { authorization?: string; clientIp?: string },
  ): Promise<ChatbotResponse> {
    const config = getChatbotConfig();
    const message = optionalString(body.message);
    if (!message) {
      throw new BadRequestException('Message is required');
    }
    if (message.length > config.maxInputLength) {
      throw new BadRequestException(
        `Message must be ${config.maxInputLength} characters or fewer`,
      );
    }

    const rateKey = optionalString(body.sessionId) || context.clientIp || 'anonymous';
    this.assertRateLimit(rateKey, config.rateLimitPerMinute);

    const authContext = await this.resolveAuthContext(context.authorization);
    const model = createChatbotLanguageModel(config);
    const tools = createChatbotTools({
      db: this.db,
      productKnowledge: this.productKnowledge,
      authenticatedUserId: authContext.userId,
    });

    try {
      const result = await generateText({
        model,
        system: buildChatbotSystemPrompt({
          pageUrl: optionalString(body.pageUrl),
          username: authContext.username,
          isAuthenticated: Boolean(authContext.userId),
        }),
        messages: this.buildHistoryMessages(body.history, message, config.maxHistoryMessages),
        tools,
        stopWhen: stepCountIs(config.maxToolSteps),
        temperature: config.temperature,
        maxOutputTokens: config.maxOutputTokens,
        providerOptions: this.buildProviderOptions(config),
        timeout: config.timeoutMs,
      });

      const cleanedReply = stripThinkingTags(result.text || '');
      if (!cleanedReply) {
        return {
          reply: CHATBOT_FALLBACK_REPLY,
          suggestions: DEFAULT_CHATBOT_SUGGESTIONS,
          handoff: true,
        };
      }

      return {
        reply: cleanedReply,
        suggestions: buildFollowUpSuggestions(cleanedReply, message),
        handoff: false,
      };
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof HttpException) {
        throw error;
      }
      this.logger.error(
        `AI chatbot generateText failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new ServiceUnavailableException(CHATBOT_FALLBACK_REPLY);
    }
  }
}
