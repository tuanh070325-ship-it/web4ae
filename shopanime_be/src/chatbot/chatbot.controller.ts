import { Body, Controller, Headers, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { bindControllerMethods } from '../common/bind-controller-methods.js';
import { AdminGuard, AuthGuard } from '../db/auth.guard.js';
import type {
  ChatbotMessageRequestBody,
  ChatbotStreamRequestBody,
} from './chatbot.service.js';
import { ChatbotService } from './chatbot.service.js';
import { ProductKnowledgeService } from './product-knowledge.service.js';

@ApiTags('SDK-AI Chatbot & Knowledge Sync')
@ApiBearerAuth('bearer')
@Controller('chatbot')
export class ChatbotController {
  constructor(
    @Inject(ChatbotService) private readonly chatbotService: ChatbotService,
    @Inject(ProductKnowledgeService) private readonly productKnowledgeService: ProductKnowledgeService,
  ) {
    bindControllerMethods(this, ['streamMessage', 'sendMessage', 'syncKnowledge']);
  }

  @Post('stream')
  async streamMessage(
    @Body() body: ChatbotStreamRequestBody,
    @Headers('authorization') authorization: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.chatbotService.streamChat(body, res, {
      authorization,
      clientIp: req.ip,
    });
  }

  @Post('message')
  async sendMessage(
    @Body() body: ChatbotMessageRequestBody,
    @Headers('authorization') authorization: string | undefined,
    @Req() req: Request,
  ) {
    return {
      data: await this.chatbotService.sendMessage(body, {
        authorization,
        clientIp: req.ip,
      }),
    };
  }

  @Post('admin/sync-knowledge')
  @UseGuards(AuthGuard, AdminGuard)
  async syncKnowledge() {
    const syncedCount = await this.productKnowledgeService.syncAllProducts();
    return { data: { syncedCount } };
  }
}
