import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export type AgentResponseStyle = 'precise' | 'balanced' | 'creative';
export type AgentReplyLength = 'short' | 'medium' | 'detailed';

export interface AgentChatTurn {
  role: 'user' | 'model';
  text: string;
}

export interface GenerateAgentReplyInput {
  persona: string;
  responseStyle: AgentResponseStyle;
  maxReplyLength: AgentReplyLength;
  history: AgentChatTurn[];
  userMessage: string;
  contextNote?: string;
}

const STYLE_DIRECTIVES: Record<AgentResponseStyle, string> = {
  precise:
    'Seja objetivo, factual e direto ao ponto. Evite divagações e responda exatamente o que foi perguntado.',
  balanced:
    'Mantenha tom natural, cordial e consultivo, equilibrando clareza prática com empatia.',
  creative:
    'Use linguagem calorosa, persuasiva e envolvente, com boa fluidez conversacional adequada para Instagram Direct.',
};

const LENGTH_DIRECTIVES: Record<AgentReplyLength, string> = {
  short: 'Mantenha a resposta curta (1 a 2 frases curtas, ideal para leitura rápida no celular).',
  medium: 'Mantenha a resposta concisa em 2 a 4 frases, fácil de ler no Instagram Direct.',
  detailed: 'Forneça uma resposta completa e estruturada em até 2 parágrafos curtos.',
};

function getGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'Chave de IA do servidor não configurada. Verifique a chave em Settings > Secrets.',
    );
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function generateAgentReply(input: GenerateAgentReplyInput): Promise<string> {
  const ai = getGenAIClient();

  const systemParts = [
    'Você é um agente de atendimento respondendo mensagens do Instagram Direct em português do Brasil (ou no idioma do cliente).',
    `Persona e regras definidas pelo proprietário:\n${input.persona.trim()}`,
    `Estilo de resposta: ${STYLE_DIRECTIVES[input.responseStyle]}`,
    `Tamanho ideal: ${LENGTH_DIRECTIVES[input.maxReplyLength]}`,
    'Não invente preços, prazos ou links que não estejam nas instruções da persona. Responda apenas com o texto pronto para envio na DM, sem markdown complexo.',
  ];

  if (input.contextNote?.trim()) {
    systemParts.push(`Contexto adicional do fluxo: ${input.contextNote.trim()}`);
  }

  const boundedHistory = input.history.slice(-12).map((turn) => ({
    role: turn.role,
    parts: [{ text: turn.text.slice(0, 1500) }],
  }));

  const contents = [
    ...boundedHistory,
    {
      role: 'user' as const,
      parts: [{ text: input.userMessage.trim().slice(0, 1500) }],
    },
  ];

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents,
    config: {
      systemInstruction: systemParts.join('\n\n'),
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.LOW,
      },
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error('O agente não retornou texto para esta mensagem.');
  }

  return text;
}
