import { Router, type Request, type Response } from 'express';
import {
  generateAgentReply,
  type AgentChatTurn,
  type AgentReplyLength,
  type AgentResponseStyle,
} from '../services/ai-agent.service.ts';

const VALID_STYLES = new Set<AgentResponseStyle>(['precise', 'balanced', 'creative']);
const VALID_LENGTHS = new Set<AgentReplyLength>(['short', 'medium', 'detailed']);

export function createAiAgentRouter(): Router {
  const router = Router();

  router.post('/ai-agent/reply', async (req: Request, res: Response) => {
    const body = req.body as {
      persona?: unknown;
      responseStyle?: unknown;
      maxReplyLength?: unknown;
      userMessage?: unknown;
      history?: unknown;
      contextNote?: unknown;
    };

    if (typeof body?.persona !== 'string' || body.persona.trim().length === 0) {
      res.status(400).json({ error: 'Informe a Persona (System Prompt) do agente.' });
      return;
    }

    if (typeof body?.userMessage !== 'string' || body.userMessage.trim().length === 0) {
      res.status(400).json({ error: 'Informe uma mensagem de texto para gerar a resposta.' });
      return;
    }

    const responseStyle: AgentResponseStyle =
      typeof body.responseStyle === 'string' &&
      VALID_STYLES.has(body.responseStyle as AgentResponseStyle)
        ? (body.responseStyle as AgentResponseStyle)
        : 'balanced';

    const maxReplyLength: AgentReplyLength =
      typeof body.maxReplyLength === 'string' &&
      VALID_LENGTHS.has(body.maxReplyLength as AgentReplyLength)
        ? (body.maxReplyLength as AgentReplyLength)
        : 'short';

    const history: AgentChatTurn[] = [];
    if (Array.isArray(body.history)) {
      for (const item of body.history.slice(-12)) {
        if (
          item &&
          typeof item === 'object' &&
          (item.role === 'user' || item.role === 'model') &&
          typeof item.text === 'string' &&
          item.text.trim().length > 0
        ) {
          history.push({ role: item.role, text: item.text.slice(0, 1500) });
        }
      }
    }

    const contextNote =
      typeof body.contextNote === 'string' ? body.contextNote.slice(0, 400) : undefined;

    try {
      const reply = await generateAgentReply({
        persona: body.persona.slice(0, 4000),
        responseStyle,
        maxReplyLength,
        history,
        userMessage: body.userMessage.slice(0, 1500),
        contextNote,
      });

      res.json({ reply });
    } catch (error) {
      console.error('AI Agent reply error:', error);
      const rawMessage = error instanceof Error ? error.message : 'Erro ao consultar o agente de IA.';
      const status =
        rawMessage.includes('API_KEY') || rawMessage.includes('PERMISSION_DENIED') ? 502 : 500;
      res.status(status).json({ error: rawMessage });
    }
  });

  return router;
}
