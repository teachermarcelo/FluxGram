import { Router, type Request, type Response } from 'express';

const PRIVACY_POLICY_HTML = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Política de Privacidade — FluxGram AI</title>
    <style>
      body {
        margin: 0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #f8fafc;
        color: #0f172a;
        line-height: 1.65;
      }
      .wrap {
        max-width: 780px;
        margin: 48px auto;
        padding: 36px 32px;
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 16px;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.04);
      }
      h1 {
        margin: 0 0 8px;
        font-size: 28px;
        color: #1e1b4b;
      }
      .updated {
        margin: 0 0 28px;
        font-size: 13px;
        color: #64748b;
      }
      h2 {
        margin-top: 28px;
        margin-bottom: 10px;
        font-size: 18px;
        color: #312e81;
      }
      p, li {
        font-size: 15px;
        color: #334155;
      }
      ul {
        padding-left: 20px;
      }
      a {
        color: #4f46e5;
      }
    </style>
  </head>
  <body>
    <main class="wrap">
      <h1>Política de Privacidade — FluxGram AI</h1>
      <p class="updated">Última atualização: 2026</p>

      <p>
        O <strong>FluxGram AI</strong> respeita a privacidade de seus usuários e clientes.
        Esta Política de Privacidade explica como coletamos, utilizamos, armazenamos e protegemos
        os dados autorizados por meio das APIs oficiais da Meta (Instagram Graph API e Login
        Unificado da Meta).
      </p>

      <h2>1. Dados coletados</h2>
      <ul>
        <li>Informações básicas de autenticação da conta do administrador (nome e e-mail).</li>
        <li>Identificador da conta Profissional do Instagram conectada, nome de usuário (<code>@handle</code>) e lista de publicações/Reels selecionados para automação.</li>
        <li>Comentários e mensagens diretas (DMs) recebidos via Webhooks oficiais da Meta exclusivamente para disparar os fluxos de atendimento configurados pelo titular da conta.</li>
        <li>Tokens de acesso OAuth emitidos pela Meta, armazenados exclusivamente no servidor e protegidos com criptografia AES-256-GCM.</li>
      </ul>

      <h2>2. Finalidade do uso dos dados</h2>
      <ul>
        <li>Permitir que o titular da conta conectada responda automaticamente a comentários e mensagens diretas no Instagram.</li>
        <li>Organizar contatos (leads) e etiquetas configuradas pelo próprio titular no painel CRM.</li>
        <li>Publicar conteúdos autorizados explicitamente pelo usuário na conta conectada.</li>
      </ul>

      <h2>3. Compartilhamento e segurança</h2>
      <p>
        Não vendemos, alugamos ou compartilhamos dados de usuários ou seguidores com terceiros para fins
        publicitários. Todas as comunicações com as APIs da Meta utilizam HTTPS e validação criptográfica
        de assinatura (HMAC-SHA256) nos Webhooks.
      </p>

      <h2>4. Retenção e exclusão de dados</h2>
      <p>
        O usuário pode desconectar sua conta do Instagram ou solicitar a exclusão completa de seus dados
        a qualquer momento seguindo as instruções disponíveis em
        <a href="/exclusao-de-dados">Exclusão de Dados do Usuário</a>.
      </p>

      <h2>5. Contato</h2>
      <p>
        Em caso de dúvidas sobre esta Política de Privacidade ou solicitações relacionadas à LGPD,
        entre em contato pelo e-mail do administrador da plataforma cadastrado no painel Meta Developers.
      </p>
    </main>
  </body>
</html>`;

const DATA_DELETION_HTML = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Exclusão de Dados — FluxGram AI</title>
    <style>
      body {
        margin: 0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #f8fafc;
        color: #0f172a;
        line-height: 1.65;
      }
      .wrap {
        max-width: 780px;
        margin: 48px auto;
        padding: 36px 32px;
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 16px;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.04);
      }
      h1 {
        margin: 0 0 12px;
        font-size: 28px;
        color: #1e1b4b;
      }
      h2 {
        margin-top: 24px;
        margin-bottom: 10px;
        font-size: 18px;
        color: #312e81;
      }
      p, li {
        font-size: 15px;
        color: #334155;
      }
      ol {
        padding-left: 20px;
      }
      a {
        color: #4f46e5;
      }
    </style>
  </head>
  <body>
    <main class="wrap">
      <h1>Instruções para Exclusão de Dados — FluxGram AI</h1>
      <p>
        Você tem controle total sobre os dados vinculados à sua conta no <strong>FluxGram AI</strong>.
        Para revogar o acesso e remover permanentemente seus dados, siga os passos abaixo:
      </p>

      <h2>1. Remoção direta pelo painel FluxGram AI</h2>
      <ol>
        <li>Acesse sua conta no painel do FluxGram AI.</li>
        <li>Abra a aba <strong>Conexão Instagram</strong> e remova a conta vinculada.</li>
        <li>Na aba <strong>Flow Builder</strong>, exclua os fluxos de automação desejados.</li>
      </ol>

      <h2>2. Revogação diretamente no Instagram / Meta</h2>
      <ol>
        <li>No Instagram, acesse <strong>Configurações e privacidade &gt; Permissões do site &gt; Apps e sites</strong>.</li>
        <li>Localize o aplicativo <strong>Flux / FluxGram AI</strong> e clique em <strong>Remover</strong>.</li>
      </ol>

      <p>
        Após a remoção, os tokens de acesso são invalidados imediatamente e os registros associados
        são descartados conforme nossa <a href="/privacidade">Política de Privacidade</a>.
      </p>
    </main>
  </body>
</html>`;

export function createLegalPagesRouter(): Router {
  const router = Router();

  router.get(['/privacidade', '/privacy', '/politica-de-privacidade'], (_req: Request, res: Response) => {
    res.status(200).type('text/html; charset=utf-8').send(PRIVACY_POLICY_HTML);
  });

  router.get(['/exclusao-de-dados', '/data-deletion'], (_req: Request, res: Response) => {
    res.status(200).type('text/html; charset=utf-8').send(DATA_DELETION_HTML);
  });

  return router;
}
