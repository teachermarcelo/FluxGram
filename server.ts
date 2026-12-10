import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  createInstagramWebhookRouter,
  type RawBodyRequest,
} from './src/server/routes/instagram-webhook.route.ts';
import {
  createMetaOAuthRouter,
  hydrateMetaTokensMiddleware,
} from './src/server/routes/meta-oauth.route.ts';
import { createAiAgentRouter } from './src/server/routes/ai-agent.route.ts';
import { createLegalPagesRouter } from './src/server/routes/legal-pages.route.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const PORT = Number(process.env.PORT) || 3000;

  // Captura o rawBody exato para validação criptográfica HMAC-SHA256 dos Webhooks da Meta
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = buf;
      },
    }),
  );

  // Páginas públicas exigidas pela Meta (Política de Privacidade e Exclusão de Dados)
  app.use(createLegalPagesRouter());

  // Restaura automaticamente o token Meta de 60 dias do cookie HttpOnly criptografado antes de qualquer rota /api
  app.use('/api', hydrateMetaTokensMiddleware);

  // Rotas da API (Webhook do Instagram + OAuth Meta + Agente de IA + Laboratório)
  app.use('/api', createInstagramWebhookRouter());
  app.use('/api', createMetaOAuthRouter());
  app.use('/api', createAiAgentRouter());

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FluxGram server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((error) => {
  console.error('Failed to start FluxGram server:', error);
  process.exit(1);
});
