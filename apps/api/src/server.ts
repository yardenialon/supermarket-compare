import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import { searchRoutes } from './modules/search/routes.js';
import { productRoutes } from './modules/product/routes.js';
import { listRoutes, sharedListRoutes, onlineListRoutes } from './modules/list/routes.js';
import { storeRoutes } from './modules/store/routes.js';
import { statusRoutes } from './modules/status/routes.js';
import { receiptRoutes } from './modules/receipt/routes.js';
import { receiptHistoryRoutes, receiptSaveRoute } from './modules/receipt/history.js';
import { googleAuthRoutes } from './modules/auth/google.js';
import { dealsRoutes } from './modules/deals/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { adminRoutes } from './modules/auth/admin.js';
import { produceRoutes } from './modules/produce/routes.js';
import { pushRoutes } from './modules/push/routes.js';
import { startCampaignWorker } from './modules/push/campaigns.js';
import { telegramRoutes } from './modules/telegram/routes.js';
import { partnerRoutes } from './modules/partners/routes.js';
import { importRoutes } from './modules/import/routes.js';

const app = Fastify({ logger: true, bodyLimit: 10 * 1024 * 1024 });

async function main() {
  const allowedOrigins = (process.env.CORS_ORIGIN || '*').split(',');
  await app.register(cors, { 
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        cb(null, true);
      } else {
        cb(new Error('Not allowed by CORS'), false);
      }
    },
    credentials: true 
  });
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => { try { done(null, JSON.parse(body as string)); } catch(e) { done(e as Error, undefined); } });
  await app.register(cookie);
  app.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));
  await app.register(searchRoutes, { prefix: '/api' });
  await app.register(productRoutes, { prefix: '/api' });
  await app.register(listRoutes, { prefix: '/api' });
  await app.register(importRoutes, { prefix: '/api' });
  await app.register(sharedListRoutes, { prefix: '/api' });
  await app.register(onlineListRoutes, { prefix: '/api' });
  await app.register(storeRoutes, { prefix: '/api' });
  await app.register(statusRoutes);
  await app.register(receiptRoutes, { prefix: '/api' });
  await app.register(receiptHistoryRoutes, { prefix: '/api' });
  await app.register(receiptSaveRoute, { prefix: '/api' });
  await app.register(googleAuthRoutes, { prefix: '/api' });
  await app.register(dealsRoutes, { prefix: '/api' });
  await app.register(authRoutes, { prefix: '/api' });
  await app.register(adminRoutes, { prefix: '/api' });
  await app.register(produceRoutes, { prefix: '/api' });
  await app.register(telegramRoutes, { prefix: '/api' });
  await app.register(pushRoutes, { prefix: '/api' });
  await app.register(partnerRoutes, { prefix: '/api' });
  startCampaignWorker();
  const port = parseInt(process.env.API_PORT || '3001');
  await app.listen({ port, host: '0.0.0.0' });
}
main().catch(err => { console.error(err); process.exit(1); });
