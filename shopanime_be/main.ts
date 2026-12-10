import 'reflect-metadata';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './src/app.module.js';
import { validateEnvironment } from './src/common/env-validation.js';

const backendDir = path.dirname(fileURLToPath(import.meta.url));
const envFiles = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(backendDir, '.env'),
];

for (const envFile of envFiles) {
  if (fs.existsSync(envFile)) {
    dotenv.config({ path: envFile });
  }
}

validateEnvironment();

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const port = Number(process.env.PORT || 4000);
  const apiPrefix = (process.env.API_PREFIX || 'api').replace(/^\/+|\/+$/g, '');
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3003,http://localhost:3000';

  app.setGlobalPrefix(apiPrefix);
  app.enableCors({
    origin: frontendUrl.split(',').map((origin) => origin.trim()),
    credentials: true,
  });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));

  const swaggerConfig = new DocumentBuilder()
    .setTitle('AkibaCore RESTful API')
    .setDescription(
      'Live OpenAPI 3.0 specification for AkibaCore Manga & Anime E-Commerce Platform — auto-generated from NestJS controllers (Auth & Anti-Spam Password Reset, Catalog, Cart, Wishlist, Locations, Shipping Quotes, Orders, SePay/VietQR & Customer Wallet, Community, SDK-AI Chatbot & Knowledge Sync, Product AI, Analytics, Settings).',
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Session-bound JWT token returned by POST /api/auth/login',
      },
      'bearer',
    )
    .addApiKey(
      {
        type: 'apiKey',
        in: 'header',
        name: 'Authorization',
        description: 'SePay Webhook secret header: Apikey <PAYMENT_WEBHOOK_SECRET>',
      },
      'sepay-apikey',
    )
    .build();

  const swaggerDoc = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup(`${apiPrefix}/docs`, app, swaggerDoc, {
    jsonDocumentUrl: `/${apiPrefix}/docs-json`,
    customSiteTitle: 'AkibaCore API Docs — Swagger UI',
    customCss: `
      .swagger-ui .topbar { background-color: #0c1114; border-bottom: 1px solid #273037; padding: 10px 0; }
      .swagger-ui .topbar .download-url-wrapper .select-label span { color: #e4e4e7; }
      .swagger-ui .info .title { color: #111827; font-weight: 900; }
      .swagger-ui .info .title small.version-stamp { background-color: #e63946; }
      .swagger-ui .btn.authorize { border-color: #e63946; color: #e63946; }
      .swagger-ui .btn.authorize svg { fill: #e63946; }
    `,
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'list',
      filter: true,
      displayRequestDuration: true,
    },
  });

  await app.listen(port, '0.0.0.0');
  console.log(`Backend API running on http://localhost:${port}/${apiPrefix}`);
  console.log(`Swagger UI available at http://localhost:${port}/${apiPrefix}/docs`);
}

bootstrap();
