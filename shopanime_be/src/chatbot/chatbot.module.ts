import { Module } from '@nestjs/common';
import { ChatbotController } from './chatbot.controller.js';
import { ChatbotService } from './chatbot.service.js';
import { ProductKnowledgeService } from './product-knowledge.service.js';

@Module({
  controllers: [ChatbotController],
  providers: [ProductKnowledgeService, ChatbotService],
  exports: [ProductKnowledgeService, ChatbotService],
})
export class ChatbotModule {}
