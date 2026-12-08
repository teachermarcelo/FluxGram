export interface ArchitectureNode {
  id: string;
  path: string;
  kind: 'folder' | 'file';
  depth: number;
  stage: 'Etapa 1' | 'Etapa 2' | 'Etapa 3' | 'Etapa 4';
  layer: 'Infraestrutura' | 'Backend API' | 'Domínio & Fluxos' | 'Frontend UI' | 'Banco de Dados';
  summary: string;
  details: string;
}

export interface TableColumn {
  name: string;
  type: string;
  constraints: string;
  description: string;
}

export interface DatabaseTableSpec {
  name: string;
  domain: string;
  summary: string;
  relations: string[];
  columns: TableColumn[];
}

export interface EnvVarSpec {
  key: string;
  group: 'Meta Graph API' | 'OpenAI API' | 'Banco de Dados' | 'Segurança & App';
  required: boolean;
  scope: 'Apenas Servidor';
  example: string;
  description: string;
  whereToGet: string;
}

export const ARCHITECTURE_TREE: ArchitectureNode[] = [
  {
    id: 'server-entry',
    path: 'server.ts',
    kind: 'file',
    depth: 0,
    stage: 'Etapa 1',
    layer: 'Infraestrutura',
    summary: 'Entrada Express + captura de rawBody para validação HMAC',
    details:
      'Inicializa o servidor HTTP na porta 3000, preserva o Buffer bruto da requisição (rawBody) antes do JSON.parse para validação criptográfica da Meta e monta as rotas da API junto ao frontend React.',
  },
  {
    id: 'env-example',
    path: '.env.example',
    kind: 'file',
    depth: 0,
    stage: 'Etapa 1',
    layer: 'Infraestrutura',
    summary: 'Contrato de variáveis de ambiente (sem segredos commitados)',
    details:
      'Documenta todas as chaves necessárias de servidor: credenciais do Meta Developers, token de verificação do Webhook, chave da OpenAI, chave AES-256-GCM e conexão PostgreSQL.',
  },
  {
    id: 'src-folder',
    path: 'src/',
    kind: 'folder',
    depth: 0,
    stage: 'Etapa 1',
    layer: 'Infraestrutura',
    summary: 'Código-fonte modular separado por responsabilidades',
    details:
      'Separa claramente servidor (webhooks, serviços Meta/OpenAI, motor de fluxo), schema de banco de dados e interface React, mantendo tipos compartilhados fortemente tipados em TypeScript.',
  },
  {
    id: 'src-server',
    path: 'src/server/',
    kind: 'folder',
    depth: 1,
    stage: 'Etapa 1',
    layer: 'Backend API',
    summary: 'Camada backend Node.js + Express com Clean Architecture',
    details:
      'Isola rotas HTTP, validação de segurança, clientes externos (Meta Graph API / OpenAI) e o motor de automação de qualquer código de apresentação.',
  },
  {
    id: 'webhook-route',
    path: 'src/server/routes/instagram-webhook.route.ts',
    kind: 'file',
    depth: 2,
    stage: 'Etapa 1',
    layer: 'Backend API',
    summary: 'Endpoints GET (hub.challenge) e POST (eventos de DM)',
    details:
      'Implementa a verificação oficial da Meta com retorno text/plain do challenge e a recepção de DMs com validação X-Hub-Signature-256 e resposta imediata HTTP 200 (< 20s SLA).',
  },
  {
    id: 'webhook-service',
    path: 'src/server/services/instagram-webhook.service.ts',
    kind: 'file',
    depth: 2,
    stage: 'Etapa 1',
    layer: 'Domínio & Fluxos',
    summary: 'Criptografia HMAC-SHA256, filtro de eco e idempotência',
    details:
      'Usa crypto.timingSafeEqual para mitigar ataques de temporização, ignora mensagens is_echo (evita loop infinito do bot) e deduplica eventos repetidos pelo campo mid.',
  },
  {
    id: 'meta-types',
    path: 'src/server/types/meta-webhook.ts',
    kind: 'file',
    depth: 2,
    stage: 'Etapa 1',
    layer: 'Backend API',
    summary: 'Tipagem estrita do payload oficial do Instagram Graph API',
    details:
      'Define interfaces TypeScript para entry, messaging, message, attachments, quick_reply e o objeto normalizado NormalizedIncomingDM.',
  },
  {
    id: 'meta-oauth-service',
    path: 'src/server/services/meta-oauth.service.ts',
    kind: 'file',
    depth: 2,
    stage: 'Etapa 2',
    layer: 'Backend API',
    summary: 'Fluxo OAuth Meta, troca por Long-Lived Token e cifra AES-256',
    details:
      'Gerencia login com Facebook/Instagram Business, lista páginas disponíveis do usuário, inscreve o Webhook da conta e cifra o access_token antes de salvar no banco.',
  },
  {
    id: 'flow-engine',
    path: 'src/server/engine/flow-runner.service.ts',
    kind: 'file',
    depth: 2,
    stage: 'Etapa 3',
    layer: 'Domínio & Fluxos',
    summary: 'Motor de execução de gatilhos, condições e ações do fluxo',
    details:
      'Recebe uma DM normalizada, verifica se o lead está em modo Live Chat humano, avalia palavras-chave nos workflows ativos e executa ações em sequência (texto, botão com link, CRM ou IA).',
  },
  {
    id: 'openai-service',
    path: 'src/server/services/openai-agent.service.ts',
    kind: 'file',
    depth: 2,
    stage: 'Etapa 3',
    layer: 'Domínio & Fluxos',
    summary: 'Orquestração do agente ChatGPT com memória de conversa',
    details:
      'Carrega o system_prompt e a temperatura configurados, busca as últimas mensagens do lead na tabela messages, chama a OpenAI API com timeout seguro e devolve a resposta pela Meta Send API.',
  },
  {
    id: 'schema-sql',
    path: 'src/schema/database.sql',
    kind: 'file',
    depth: 1,
    stage: 'Etapa 1',
    layer: 'Banco de Dados',
    summary: 'DDL PostgreSQL completo com índices e integridade referencial',
    details:
      'Define as 8 tabelas centrais: users, instagram_accounts, ai_agents, workflows, workflow_nodes, leads, messages e webhook_events.',
  },
  {
    id: 'ui-dashboard',
    path: 'src/components/dashboard/',
    kind: 'folder',
    depth: 1,
    stage: 'Etapa 2',
    layer: 'Frontend UI',
    summary: 'Autenticação, métricas e módulo de conexão Instagram',
    details:
      'Telas de login, indicadores de DMs enviadas, leads capturados, conversas ativas e assistente de conexão OAuth com a Meta.',
  },
  {
    id: 'ui-flow-builder',
    path: 'src/components/flow-builder/',
    kind: 'folder',
    depth: 1,
    stage: 'Etapa 3',
    layer: 'Frontend UI',
    summary: 'Visual Flow Builder (React Flow) + Painel de Agentes IA',
    details:
      'Canvas visual para conectar gatilhos (comentário, DM, primeira mensagem) e ações (enviar texto, link/botão, salvar CRM, ativar agente de IA).',
  },
  {
    id: 'ui-live-chat',
    path: 'src/components/live-chat/',
    kind: 'folder',
    depth: 1,
    stage: 'Etapa 4',
    layer: 'Frontend UI',
    summary: 'Live Chat em tempo real com pausa/retomada da IA',
    details:
      'Caixa de entrada unificada para visualizar conversas do Instagram, assumir o atendimento manual (handoff_to_human = true) e responder diretamente pela Send API.',
  },
];

export const DATABASE_TABLES: DatabaseTableSpec[] = [
  {
    name: 'users',
    domain: 'Autenticação & Multi-Tenant',
    summary: 'Armazena os proprietários e operadores da conta (SaaS ou Self-Hosted).',
    relations: ['1:N com instagram_accounts', '1:N com ai_agents'],
    columns: [
      { name: 'id', type: 'UUID', constraints: 'PK · DEFAULT gen_random_uuid()', description: 'Identificador único do usuário' },
      { name: 'email', type: 'TEXT', constraints: 'NOT NULL · UNIQUE', description: 'E-mail de login do operador' },
      { name: 'full_name', type: 'TEXT', constraints: 'NOT NULL', description: 'Nome exibido no painel e Live Chat' },
      { name: 'password_hash', type: 'TEXT', constraints: 'NULLABLE', description: 'Hash scrypt/bcrypt (nulo se OAuth externo)' },
      { name: 'role', type: 'TEXT', constraints: "CHECK ('owner','admin','agent')", description: 'Papel de acesso no workspace' },
      { name: 'created_at', type: 'TIMESTAMPTZ', constraints: 'NOT NULL · DEFAULT NOW()', description: 'Data de criação da conta' },
    ],
  },
  {
    name: 'instagram_accounts',
    domain: 'Integração Meta OAuth',
    summary: 'Contas comerciais do Instagram vinculadas via Facebook/Meta OAuth.',
    relations: ['N:1 com users', '1:N com workflows', '1:N com leads', '1:N com messages'],
    columns: [
      { name: 'id', type: 'UUID', constraints: 'PK', description: 'ID interno da conta conectada' },
      { name: 'user_id', type: 'UUID', constraints: 'FK -> users(id) · CASCADE', description: 'Proprietário da integração' },
      { name: 'meta_page_id', type: 'TEXT', constraints: 'NOT NULL', description: 'ID da Página do Facebook vinculada' },
      { name: 'ig_business_account_id', type: 'TEXT', constraints: 'NOT NULL · UNIQUE', description: 'ID recebido em entry[].id no Webhook' },
      { name: 'username', type: 'TEXT', constraints: 'NOT NULL', description: '@usuario da conta do Instagram' },
      { name: 'access_token_encrypted', type: 'TEXT', constraints: 'NOT NULL', description: 'Token OAuth cifrado com AES-256-GCM' },
      { name: 'token_expires_at', type: 'TIMESTAMPTZ', constraints: 'NULLABLE', description: 'Expiração do Long-Lived Token (60 dias)' },
      { name: 'webhook_subscribed', type: 'BOOLEAN', constraints: 'DEFAULT FALSE', description: 'Indica se a assinatura Meta está ativa' },
    ],
  },
  {
    name: 'ai_agents',
    domain: 'Módulo de IA (OpenAI)',
    summary: 'Configuração de persona, temperatura, modelo e chave OpenAI por conta.',
    relations: ['N:1 com users', 'N:1 com instagram_accounts', '1:N com workflow_nodes'],
    columns: [
      { name: 'id', type: 'UUID', constraints: 'PK', description: 'ID do agente de IA' },
      { name: 'instagram_account_id', type: 'UUID', constraints: 'FK -> instagram_accounts(id)', description: 'Conta Instagram atendida pelo agente' },
      { name: 'name', type: 'TEXT', constraints: 'NOT NULL', description: 'Nome amigável (ex: Consultor Comercial)' },
      { name: 'openai_api_key_encrypted', type: 'TEXT', constraints: 'NULLABLE', description: 'Chave BYOK cifrada em repouso (opcional)' },
      { name: 'model', type: 'TEXT', constraints: "DEFAULT 'gpt-4o-mini'", description: 'Modelo OpenAI selecionado' },
      { name: 'system_prompt', type: 'TEXT', constraints: 'NOT NULL', description: 'Instruções de persona, tom e regras de negócio' },
      { name: 'temperature', type: 'NUMERIC(3,2)', constraints: 'DEFAULT 0.70 · 0..2', description: 'Nível de criatividade das respostas' },
      { name: 'fallback_message', type: 'TEXT', constraints: 'NOT NULL', description: 'Mensagem segura caso a OpenAI falhe' },
    ],
  },
  {
    name: 'workflows',
    domain: 'Visual Flow Builder',
    summary: 'Define gatilhos e o grafo visual completo das automações de DM e comentários.',
    relations: ['N:1 com instagram_accounts', '1:N com workflow_nodes'],
    columns: [
      { name: 'id', type: 'UUID', constraints: 'PK', description: 'ID do fluxo de automação' },
      { name: 'instagram_account_id', type: 'UUID', constraints: 'FK -> instagram_accounts(id)', description: 'Conta dona do fluxo' },
      { name: 'name', type: 'TEXT', constraints: 'NOT NULL', description: 'Título do fluxo (ex: Entrega E-book)' },
      { name: 'trigger_type', type: 'TEXT', constraints: "CHECK ('dm_keyword','comment_keyword','first_message','story_reply')", description: 'Tipo de evento que dispara o fluxo' },
      { name: 'trigger_config', type: 'JSONB', constraints: 'NOT NULL', description: 'Palavras-chave, tipo de match e post_id alvo' },
      { name: 'flow_graph', type: 'JSONB', constraints: 'NOT NULL', description: 'Serialização de nodes e edges do React Flow' },
      { name: 'is_active', type: 'BOOLEAN', constraints: 'DEFAULT FALSE', description: 'Habilita ou pausa a automação' },
    ],
  },
  {
    name: 'workflow_nodes',
    domain: 'Motor de Execução',
    summary: 'Tabela normalizada de ações para auditoria e vinculação direta a agentes de IA.',
    relations: ['N:1 com workflows', 'N:1 com ai_agents'],
    columns: [
      { name: 'id', type: 'UUID', constraints: 'PK', description: 'ID do bloco de ação' },
      { name: 'workflow_id', type: 'UUID', constraints: 'FK -> workflows(id) · CASCADE', description: 'Fluxo ao qual o nó pertence' },
      { name: 'node_key', type: 'TEXT', constraints: 'NOT NULL · UNIQUE(workflow_id, node_key)', description: 'Chave do nó no canvas visual' },
      { name: 'node_type', type: 'TEXT', constraints: "CHECK ('trigger','send_text','send_button_link','save_crm','ai_agent','delay','condition')", description: 'Comportamento executado pelo runner' },
      { name: 'config', type: 'JSONB', constraints: 'NOT NULL', description: 'Texto da DM, URL do botão, campo do CRM' },
      { name: 'ai_agent_id', type: 'UUID', constraints: 'FK -> ai_agents(id) · SET NULL', description: 'Agente vinculado quando node_type = ai_agent' },
    ],
  },
  {
    name: 'leads',
    domain: 'CRM & Handoff Humano',
    summary: 'Representa cada cliente que interagiu via Instagram Direct ou comentário.',
    relations: ['N:1 com instagram_accounts', '1:N com messages'],
    columns: [
      { name: 'id', type: 'UUID', constraints: 'PK', description: 'ID interno do lead' },
      { name: 'instagram_account_id', type: 'UUID', constraints: 'FK -> instagram_accounts(id)', description: 'Conta onde o lead conversou' },
      { name: 'ig_scoped_id', type: 'TEXT', constraints: 'NOT NULL · UNIQUE(account, igsid)', description: 'IGSID fornecido pela Meta (sender.id)' },
      { name: 'username', type: 'TEXT', constraints: 'NULLABLE', description: '@usuario obtido via Graph API' },
      { name: 'tags', type: 'TEXT[]', constraints: "DEFAULT '{}'", description: 'Etiquetas de segmentação do CRM' },
      { name: 'custom_fields', type: 'JSONB', constraints: "DEFAULT '{}'", description: 'Dados capturados no fluxo (email, WhatsApp)' },
      { name: 'handoff_to_human', type: 'BOOLEAN', constraints: 'DEFAULT FALSE', description: 'Quando TRUE, pausa a IA para o Live Chat' },
    ],
  },
  {
    name: 'messages',
    domain: 'Live Chat & Histórico IA',
    summary: 'Armazena cada mensagem trocada para exibir no Live Chat e dar contexto ao ChatGPT.',
    relations: ['N:1 com instagram_accounts', 'N:1 com leads'],
    columns: [
      { name: 'id', type: 'UUID', constraints: 'PK', description: 'ID interno da mensagem' },
      { name: 'lead_id', type: 'UUID', constraints: 'FK -> leads(id) · CASCADE', description: 'Lead participante da conversa' },
      { name: 'meta_message_id', type: 'TEXT', constraints: 'UNIQUE', description: 'Campo mid da Meta (garante idempotência)' },
      { name: 'direction', type: 'TEXT', constraints: "CHECK ('inbound','outbound')", description: 'Entrada (cliente) ou saída (bot/humano)' },
      { name: 'sender_type', type: 'TEXT', constraints: "CHECK ('lead','workflow','ai_agent','human')", description: 'Origem exata da mensagem' },
      { name: 'body', type: 'TEXT', constraints: 'NULLABLE', description: 'Conteúdo textual da DM' },
      { name: 'sent_at', type: 'TIMESTAMPTZ', constraints: 'NOT NULL · DEFAULT NOW()', description: 'Timestamp original da mensagem' },
    ],
  },
  {
    name: 'webhook_events',
    domain: 'Confiabilidade & Auditoria',
    summary: 'Registra payloads brutos da Meta para reprocessamento e deduplicação de retries.',
    relations: ['Independente (log de ingestão)'],
    columns: [
      { name: 'id', type: 'UUID', constraints: 'PK', description: 'ID do registro de evento' },
      { name: 'event_hash', type: 'TEXT', constraints: 'NOT NULL · UNIQUE', description: 'SHA-256 do payload ou mid para evitar duplicação' },
      { name: 'object_type', type: 'TEXT', constraints: 'NOT NULL', description: 'Objeto Meta (normalmente "instagram")' },
      { name: 'payload', type: 'JSONB', constraints: 'NOT NULL', description: 'Payload JSON recebido para depuração' },
      { name: 'status', type: 'TEXT', constraints: "CHECK ('received','processed','failed','ignored')", description: 'Estado do processamento assíncrono' },
      { name: 'received_at', type: 'TIMESTAMPTZ', constraints: 'NOT NULL · DEFAULT NOW()', description: 'Momento da chegada no servidor' },
    ],
  },
];

export const ENV_VARS_CATALOG: EnvVarSpec[] = [
  {
    key: 'META_APP_ID',
    group: 'Meta Graph API',
    required: true,
    scope: 'Apenas Servidor',
    example: '104928374650192',
    description: 'Identificador público do aplicativo criado no portal Meta for Developers (usado no fluxo OAuth).',
    whereToGet: 'developers.facebook.com > Meu App > Configurações do app > Básico',
  },
  {
    key: 'META_APP_SECRET',
    group: 'Meta Graph API',
    required: true,
    scope: 'Apenas Servidor',
    example: '9f8e7d6c5b4a3210fedcba9876543210',
    description: 'Chave secreta obrigatória para validar a assinatura HMAC-SHA256 (X-Hub-Signature-256) de todo POST do Webhook.',
    whereToGet: 'developers.facebook.com > Configurações do app > Básico > Chave secreta do app',
  },
  {
    key: 'META_WEBHOOK_VERIFY_TOKEN',
    group: 'Meta Graph API',
    required: true,
    scope: 'Apenas Servidor',
    example: 'fluxgram_verify_7a9c4e21b8f0',
    description: 'String aleatória definida por você e colada no painel da Meta para aprovar o handshake GET (hub.challenge).',
    whereToGet: 'Gerado localmente (ex: openssl rand -hex 24) e colado em Produtos > Webhooks',
  },
  {
    key: 'META_GRAPH_API_VERSION',
    group: 'Meta Graph API',
    required: false,
    scope: 'Apenas Servidor',
    example: 'v21.0',
    description: 'Versão da Graph API usada nas chamadas de envio de DM e consulta de perfil.',
    whereToGet: 'Documentação Meta Graph API (padrão atual: v21.0)',
  },
  {
    key: 'OPENAI_API_KEY',
    group: 'OpenAI API',
    required: false,
    scope: 'Apenas Servidor',
    example: 'sk-proj-...',
    description: 'Chave padrão do servidor para o Agente de IA caso o usuário não cadastre sua própria chave (BYOK).',
    whereToGet: 'platform.openai.com > API Keys',
  },
  {
    key: 'OPENAI_DEFAULT_MODEL',
    group: 'OpenAI API',
    required: false,
    scope: 'Apenas Servidor',
    example: 'gpt-4o-mini',
    description: 'Modelo padrão com baixa latência e ótimo custo-benefício para atendimento via DM.',
    whereToGet: 'Definido conforme orçamento (gpt-4o-mini ou gpt-4o)',
  },
  {
    key: 'DB_HOST / DB_PORT / DB_NAME / DB_USER / DB_PASSWORD',
    group: 'Banco de Dados',
    required: true,
    scope: 'Apenas Servidor',
    example: 'db.xxxx.supabase.co : 5432 / fluxgram',
    description: 'Credenciais do PostgreSQL (Supabase, Cloud SQL ou servidor próprio) usadas pelo pool de conexões.',
    whereToGet: 'Painel do provedor PostgreSQL (Supabase Settings > Database ou Cloud SQL)',
  },
  {
    key: 'TOKEN_ENCRYPTION_KEY',
    group: 'Segurança & App',
    required: true,
    scope: 'Apenas Servidor',
    example: '64 caracteres hexadecimais (32 bytes)',
    description: 'Chave AES-256-GCM usada para cifrar access_token do Instagram e chaves OpenAI dos usuários no banco.',
    whereToGet: 'Gerado localmente com: openssl rand -hex 32',
  },
  {
    key: 'APP_URL',
    group: 'Segurança & App',
    required: true,
    scope: 'Apenas Servidor',
    example: 'https://app.seudominio.com',
    description: 'Domínio HTTPS público obrigatório pela Meta para callbacks OAuth e recepção de Webhooks.',
    whereToGet: 'URL do deploy em produção ou túnel HTTPS (ngrok/Cloudflare Tunnel) em dev',
  },
];

export const ENV_TEMPLATE_TEXT = `# FluxGram — Variáveis de Ambiente (Servidor Apenas)
APP_URL="https://seu-dominio.com"

# Meta / Instagram Graph API
META_APP_ID=""
META_APP_SECRET=""
META_WEBHOOK_VERIFY_TOKEN=""
META_GRAPH_API_VERSION="v21.0"

# OpenAI API (Etapa 3+)
OPENAI_API_KEY=""
OPENAI_DEFAULT_MODEL="gpt-4o-mini"

# Segurança & Criptografia (AES-256-GCM)
TOKEN_ENCRYPTION_KEY=""
AUTH_SESSION_SECRET=""

# Banco de Dados PostgreSQL
DB_HOST=""
DB_PORT="5432"
DB_NAME="fluxgram"
DB_USER=""
DB_PASSWORD=""`;

export const SQL_SCHEMA_TEXT = `CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email           TEXT NOT NULL UNIQUE,
  full_name       TEXT NOT NULL,
  password_hash   TEXT,
  role            TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'agent')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE instagram_accounts (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  meta_page_id             TEXT NOT NULL,
  ig_business_account_id   TEXT NOT NULL UNIQUE,
  username                 TEXT NOT NULL,
  profile_picture_url      TEXT,
  access_token_encrypted   TEXT NOT NULL,
  token_expires_at         TIMESTAMPTZ,
  webhook_subscribed       BOOLEAN NOT NULL DEFAULT FALSE,
  is_active                BOOLEAN NOT NULL DEFAULT TRUE,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ai_agents (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  instagram_account_id     UUID REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  name                     TEXT NOT NULL,
  openai_api_key_encrypted TEXT,
  model                    TEXT NOT NULL DEFAULT 'gpt-4o-mini',
  system_prompt            TEXT NOT NULL,
  temperature              NUMERIC(3, 2) NOT NULL DEFAULT 0.70 CHECK (temperature >= 0 AND temperature <= 2),
  max_tokens               INTEGER NOT NULL DEFAULT 500,
  fallback_message         TEXT NOT NULL DEFAULT 'Um instante, vou chamar um especialista para te ajudar.',
  is_active                BOOLEAN NOT NULL DEFAULT TRUE,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE workflows (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instagram_account_id UUID NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  name                 TEXT NOT NULL,
  description          TEXT,
  trigger_type         TEXT NOT NULL CHECK (
    trigger_type IN ('dm_keyword', 'comment_keyword', 'first_message', 'story_reply')
  ),
  trigger_config       JSONB NOT NULL DEFAULT '{}'::jsonb,
  flow_graph           JSONB NOT NULL DEFAULT '{"nodes": [], "edges": []}'::jsonb,
  is_active            BOOLEAN NOT NULL DEFAULT FALSE,
  priority             INTEGER NOT NULL DEFAULT 0,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE workflow_nodes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id  UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  node_key     TEXT NOT NULL,
  node_type    TEXT NOT NULL CHECK (
    node_type IN ('trigger', 'send_text', 'send_button_link', 'save_crm', 'ai_agent', 'delay', 'condition')
  ),
  config       JSONB NOT NULL DEFAULT '{}'::jsonb,
  ai_agent_id  UUID REFERENCES ai_agents(id) ON DELETE SET NULL,
  position_x   DOUBLE PRECISION NOT NULL DEFAULT 0,
  position_y   DOUBLE PRECISION NOT NULL DEFAULT 0,
  UNIQUE (workflow_id, node_key)
);

CREATE TABLE leads (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instagram_account_id UUID NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  ig_scoped_id         TEXT NOT NULL,
  username             TEXT,
  full_name            TEXT,
  tags                 TEXT[] NOT NULL DEFAULT '{}',
  custom_fields        JSONB NOT NULL DEFAULT '{}'::jsonb,
  handoff_to_human     BOOLEAN NOT NULL DEFAULT FALSE,
  last_interaction_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (instagram_account_id, ig_scoped_id)
);

CREATE TABLE messages (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instagram_account_id UUID NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  lead_id              UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  meta_message_id      TEXT UNIQUE,
  direction            TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  sender_type          TEXT NOT NULL CHECK (sender_type IN ('lead', 'workflow', 'ai_agent', 'human')),
  content_type         TEXT NOT NULL DEFAULT 'text' CHECK (content_type IN ('text', 'button_link', 'media')),
  body                 TEXT,
  metadata             JSONB NOT NULL DEFAULT '{}'::jsonb,
  sent_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE webhook_events (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_hash   TEXT NOT NULL UNIQUE,
  object_type  TEXT NOT NULL,
  payload      JSONB NOT NULL,
  status       TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'processed', 'failed', 'ignored')),
  error_detail TEXT,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);`;

export const WEBHOOK_CODE_SNIPPET = `import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

function safeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function verifySignature(rawBody: Buffer | undefined, header: string | undefined, secret: string): boolean {
  if (!rawBody || !header?.startsWith('sha256=') || !secret) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEquals(header, expected);
}

export const instagramWebhookRouter = Router();

// 1. Handshake de verificação da Meta (GET /api/webhooks/instagram)
instagramWebhookRouter.get('/webhooks/instagram', (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expectedToken = process.env.META_WEBHOOK_VERIFY_TOKEN ?? '';

  if (
    mode === 'subscribe' &&
    typeof token === 'string' &&
    typeof challenge === 'string' &&
    expectedToken.length > 0 &&
    safeEquals(token, expectedToken)
  ) {
    res.status(200).type('text/plain; charset=utf-8').send(challenge);
    return;
  }

  res.status(403).type('text/plain').send('Forbidden');
});

// 2. Recebimento de eventos de DM (POST /api/webhooks/instagram)
instagramWebhookRouter.post('/webhooks/instagram', (req: RawBodyRequest, res: Response) => {
  const signature = req.header('X-Hub-Signature-256');
  const appSecret = process.env.META_APP_SECRET ?? '';

  if (!verifySignature(req.rawBody, signature, appSecret)) {
    res.status(401).json({ error: 'Invalid X-Hub-Signature-256 signature' });
    return;
  }

  // Responde HTTP 200 imediatamente para respeitar o timeout de 20s da Meta
  res.status(200).type('text/plain').send('EVENT_RECEIVED');

  // Processamento assíncrono das mensagens de texto recebidas
  const payload = req.body;
  if (payload?.object !== 'instagram' || !Array.isArray(payload.entry)) return;

  for (const entry of payload.entry) {
    for (const event of entry.messaging ?? []) {
      const msg = event.message;
      if (!msg || msg.is_echo || msg.is_deleted || typeof msg.text !== 'string') {
        continue; // Ignora ecos do próprio bot e eventos sem texto
      }

      const incomingDm = {
        messageId: msg.mid,
        instagramAccountId: entry.id,
        senderIgsid: event.sender?.id,
        text: msg.text.trim(),
        timestamp: event.timestamp,
      };

      // Etapa 2/3: enfileirar para Flow Engine + Agente OpenAI
      console.info('[Instagram DM]', incomingDm);
    }
  }
});`;
