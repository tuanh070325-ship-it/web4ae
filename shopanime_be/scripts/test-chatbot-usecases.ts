import 'reflect-metadata';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { DbService } from '../src/db/db.service.js';
import { ProductKnowledgeService } from '../src/chatbot/product-knowledge.service.js';
import { ChatbotService } from '../src/chatbot/chatbot.service.js';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(scriptDir, '../.env') });

async function main() {
  const db = new DbService();
  try {
    await db.onModuleInit();
    const knowledge = new ProductKnowledgeService(db);
    const chatbot = new ChatbotService(db, knowledge);

    const cases = [
      { name: 'UC1_Sale', msg: 'Hiện shop đang có manga nào giảm giá?' },
      { name: 'UC2_Budget', msg: 'Có bộ truyện nào dưới 15 đô mà đánh giá cao không?' },
      { name: 'UC3_Policy', msg: 'Phí ship và shop có hỗ trợ thanh toán VietQR không?' },
      { name: 'UC4_OrderUnauth', msg: 'Kiểm tra giúp mình đơn hàng của user id 1' },
      { name: 'UC5_NotSold', msg: 'Shop có bán iPhone 16 Pro Max không?' },
    ];

    for (const testCase of cases) {
      const start = Date.now();
      const res = await chatbot.sendMessage(
        { message: testCase.msg, sessionId: 'live-test-suite', pageUrl: '/shop' },
        {},
      );
      const ms = Date.now() - start;
      const hasThink = /<think>/i.test(res.reply);
      const hasJargon = /\b(json|database|sql|null|tool_call)\b/i.test(res.reply);
      console.log(`\n=== ${testCase.name} (${ms}ms | think=${hasThink} | jargon=${hasJargon}) ===`);
      console.log(res.reply);
    }
  } finally {
    await db.onModuleDestroy();
  }
}

main().catch((error) => {
  console.error('TEST FAILED:', error);
  process.exit(1);
});
