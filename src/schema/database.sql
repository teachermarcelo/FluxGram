-- =============================================================================
-- FluxGram — Schema Relacional PostgreSQL (Etapa 1 Blueprint)
-- Compatível com Supabase (PostgreSQL), Cloud SQL PostgreSQL ou Self-Hosted
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Usuários / Tenants da plataforma SaaS ou Self-Hosted
CREATE TABLE users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email           TEXT NOT NULL UNIQUE,
  full_name       TEXT NOT NULL,
  password_hash   TEXT, -- Opcional quando autenticado via OAuth/Firebase Auth
  role            TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'agent')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Contas do Instagram Comercial conectadas via OAuth da Meta
CREATE TABLE instagram_accounts (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  meta_page_id             TEXT NOT NULL,               -- ID da Página do Facebook vinculada
  ig_business_account_id   TEXT NOT NULL UNIQUE,        -- ID da conta Instagram Business (entry.id)
  username                 TEXT NOT NULL,
  profile_picture_url      TEXT,
  access_token_encrypted   TEXT NOT NULL,               -- Token de longa duração cifrado (AES-256-GCM)
  token_expires_at         TIMESTAMPTZ,
  webhook_subscribed       BOOLEAN NOT NULL DEFAULT FALSE,
  is_active                BOOLEAN NOT NULL DEFAULT TRUE,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ig_accounts_user_id ON instagram_accounts(user_id);

-- 3. Configuração dos Agentes de IA (OpenAI) por usuário ou conta
CREATE TABLE ai_agents (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  instagram_account_id     UUID REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  name                     TEXT NOT NULL,
  openai_api_key_encrypted TEXT,                        -- Cifrada em repouso (AES-256-GCM); NULL usa chave padrão
  model                    TEXT NOT NULL DEFAULT 'gpt-4o-mini',
  system_prompt            TEXT NOT NULL,
  temperature              NUMERIC(3, 2) NOT NULL DEFAULT 0.70 CHECK (temperature >= 0 AND temperature <= 2),
  max_tokens               INTEGER NOT NULL DEFAULT 500,
  fallback_message         TEXT NOT NULL DEFAULT 'Um instante, vou chamar um especialista para te ajudar.',
  is_active                BOOLEAN NOT NULL DEFAULT TRUE,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ai_agents_account ON ai_agents(instagram_account_id);

-- 4. Fluxos de Automação (Visual Flow Builder)
CREATE TABLE workflows (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instagram_account_id UUID NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  name                 TEXT NOT NULL,
  description          TEXT,
  trigger_type         TEXT NOT NULL CHECK (
    trigger_type IN ('dm_keyword', 'comment_keyword', 'first_message', 'story_reply')
  ),
  trigger_config       JSONB NOT NULL DEFAULT '{}'::jsonb, -- Ex: {"keywords": ["quero", "preço"], "match": "contains"}
  flow_graph           JSONB NOT NULL DEFAULT '{"nodes": [], "edges": []}'::jsonb, -- Grafo React Flow
  is_active            BOOLEAN NOT NULL DEFAULT FALSE,
  priority             INTEGER NOT NULL DEFAULT 0,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_workflows_account_active ON workflows(instagram_account_id, is_active);

-- 5. Nós estruturados de execução (opcional para consultas analíticas por etapa)
CREATE TABLE workflow_nodes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id  UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  node_key     TEXT NOT NULL, -- ID do nó no canvas do React Flow
  node_type    TEXT NOT NULL CHECK (
    node_type IN ('trigger', 'send_text', 'send_button_link', 'save_crm', 'ai_agent', 'delay', 'condition')
  ),
  config       JSONB NOT NULL DEFAULT '{}'::jsonb,
  ai_agent_id  UUID REFERENCES ai_agents(id) ON DELETE SET NULL,
  position_x   DOUBLE PRECISION NOT NULL DEFAULT 0,
  position_y   DOUBLE PRECISION NOT NULL DEFAULT 0,
  UNIQUE (workflow_id, node_key)
);

-- 6. Leads / Contatos do Instagram (CRM + Controle de Live Chat / Handoff Humano)
CREATE TABLE leads (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instagram_account_id UUID NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  ig_scoped_id         TEXT NOT NULL,                   -- IGSID enviado pela Meta (sender.id)
  username             TEXT,
  full_name            TEXT,
  tags                 TEXT[] NOT NULL DEFAULT '{}',
  custom_fields        JSONB NOT NULL DEFAULT '{}'::jsonb,
  handoff_to_human     BOOLEAN NOT NULL DEFAULT FALSE,  -- TRUE pausa a IA e libera controle no Live Chat
  last_interaction_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (instagram_account_id, ig_scoped_id)
);

CREATE INDEX idx_leads_account_last_msg ON leads(instagram_account_id, last_interaction_at DESC);

-- 7. Histórico de Mensagens (Live Chat + Memória de Contexto da IA)
CREATE TABLE messages (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instagram_account_id UUID NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  lead_id              UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  meta_message_id      TEXT UNIQUE,                     -- `mid` da Meta para idempotência
  direction            TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  sender_type          TEXT NOT NULL CHECK (sender_type IN ('lead', 'workflow', 'ai_agent', 'human')),
  content_type         TEXT NOT NULL DEFAULT 'text' CHECK (content_type IN ('text', 'button_link', 'media')),
  body                 TEXT,
  metadata             JSONB NOT NULL DEFAULT '{}'::jsonb,
  sent_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_messages_lead_sent_at ON messages(lead_id, sent_at DESC);

-- 8. Log de Idempotência e Auditoria de Webhooks da Meta
CREATE TABLE webhook_events (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_hash   TEXT NOT NULL UNIQUE,
  object_type  TEXT NOT NULL,
  payload      JSONB NOT NULL,
  status       TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'processed', 'failed', 'ignored')),
  error_detail TEXT,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);
