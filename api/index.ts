import express from 'express';
import {
  createInstagramWebhookRouter,
  type RawBodyRequest,
} from '../src/server/routes/instagram-webhook.route.ts';
import {
  createMetaOAuthRouter,
  hydrateMetaTokensMiddleware,
} from '../src/server/routes/meta-oauth.route.ts';
import { createAiAgentRouter } from '../src/server/routes/ai-agent.route.ts';
import { createLegalPagesRouter } from '../src/server/routes/legal-pages.route.ts';

const app = express();
app.set('trust proxy', 1);

// Captura o rawBody exato para validação HMAC-SHA256 dos Webhooks da Meta
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as RawBodyRequest).rawBody = buf;
    },
  }),
);

app.use(createLegalPagesRouter());
app.use('/api', hydrateMetaTokensMiddleware);
app.use('/api', createInstagramWebhookRouter());
app.use('/api', createMetaOAuthRouter());
app.use('/api', createAiAgentRouter());

export default app;
