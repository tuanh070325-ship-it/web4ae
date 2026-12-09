import 'reflect-metadata';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DbService } from '../src/db/db.service.js';
import { ProductKnowledgeService } from '../src/chatbot/product-knowledge.service.js';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(scriptDir, '..');
const envFiles = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(backendDir, '.env'),
];

for (const envFile of envFiles) {
  if (fs.existsSync(envFile)) {
    dotenv.config({ path: envFile });
  }
}

async function main() {
  const db = new DbService();
  try {
    await db.onModuleInit();
    const knowledgeService = new ProductKnowledgeService(db);
    const syncedCount = await knowledgeService.syncAllProducts();
    console.log(`Synced ${syncedCount} products into ai_product_knowledge.`);
  } finally {
    await db.onModuleDestroy();
  }
}

main().catch((error) => {
  console.error('Failed to sync AI product knowledge:', error);
  process.exit(1);
});
