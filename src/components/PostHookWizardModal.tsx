import { useEffect, useState } from 'react';
import {
  Check,
  Gift,
  Image as ImageIcon,
  Link2,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  Tag,
  Video,
  X,
} from 'lucide-react';
import type { InstagramAccountRecord } from '../lib/fluxgram-repository.ts';
import type {
  AiAgentRecord,
  TargetPostScope,
  WorkflowRecord,
  WorkflowStep,
} from '../lib/stage3-repository.ts';
import type { InstagramMediaPost } from './InstagramPostsModal.tsx';

interface PostHookWizardModalProps {
  open: boolean;
  onClose: () => void;
  account: InstagramAccountRecord | null;
  agents: AiAgentRecord[];
  existingWorkflows: WorkflowRecord[];
  onCreateHookFlow: (payload: {
    name: string;
    instagramAccountId: string;
    triggerKeywords: string[];
    targetPostScope: TargetPostScope;
    targetPostId: string;
    targetPostCaption: string;
    targetPostPermalink: string;
    steps: WorkflowStep[];
    isActive: boolean;
  }) => Promise<void>;
}

const HOOK_PRESETS = [
  {
    id: 'ebook',
    label: 'E-book / PDF Gratuito',
    name: 'Material Gratuito — E-book',
    keywords: 'ebook, pdf, quero, material',
    commentReply: 'Acabei de enviar o E-book gratuito no seu Direct! Dá uma olhada lá 👇',
    dmText: 'Oi! Aqui está o E-book gratuito que você pediu nos comentários 👇',
    buttonLabel: 'Baixar E-book',
    crmTag: 'Lead E-book',
  },
  {
    id: 'aula',
    label: 'Aula / Masterclass Grátis',
    name: 'Gancho — Aula Gratuita',
    keywords: 'aula, quero, assistir, link',
    commentReply: 'Enviei o acesso da aula gratuita no seu Direct agora mesmo! 🚀',
    dmText: 'Que bom ter você aqui! Clique no botão abaixo para assistir à aula gratuita 👇',
    buttonLabel: 'Assistir Aula',
    crmTag: 'Lead Aula Grátis',
  },
  {
    id: 'planilha',
    label: 'Checklist / Planilha / Guia',
    name: 'Gancho — Guia Prático',
    keywords: 'guia, planilha, lista, quero',
    commentReply: 'Mandei o guia completo no seu Direct! Confere lá ✅',
    dmText: 'Aqui está o guia prático que você comentou no post! Aproveite 👇',
    buttonLabel: 'Acessar Guia',
    crmTag: 'Lead Guia Prático',
  },
];

export function PostHookWizardModal({
  open,
  onClose,
  account,
  agents,
  existingWorkflows,
  onCreateHookFlow,
}: PostHookWizardModalProps) {
  const [name, setName] = useState('Material Gratuito — Novo Post');
  const [keywordsText, setKeywordsText] = useState('quero, material, link');
  const [commentReply, setCommentReply] = useState(
    'Acabei de enviar o material gratuito no seu Direct! Dá uma olhada lá 👇',
  );
  const [dmText, setDmText] = useState(
    'Oi! Aqui está o material gratuito que você pediu nos comentários 👇',
  );
  const [buttonLabel, setButtonLabel] = useState('Baixar Material');
  const [buttonUrl, setButtonUrl] = useState('https://fluent-classes.vercel.app');
  const [crmTag, setCrmTag] = useState('Material Gratuito');
  const [includeAiFollowup, setIncludeAiFollowup] = useState(true);

  const [postScope, setPostScope] = useState<TargetPostScope>('specific');
  const [selectedPostId, setSelectedPostId] = useState('');
  const [selectedPostCaption, setSelectedPostCaption] = useState('');
  const [selectedPostPermalink, setSelectedPostPermalink] = useState('');
  const [manualPostUrl, setManualPostUrl] = useState('');

  const [posts, setPosts] = useState<InstagramMediaPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [postsLoaded, setPostsLoaded] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const hookedPostIds = new Set(
    existingWorkflows
      .filter((w) => w.isActive && w.targetPostScope === 'specific' && w.targetPostId)
      .map((w) => w.targetPostId),
  );

  useEffect(() => {
    if (!open) return;
    setErrorText(null);
    setSelectedPostId('');
    setSelectedPostCaption('');
    setSelectedPostPermalink('');
    setManualPostUrl('');
    setPostScope('specific');
  }, [open]);

  useEffect(() => {
    if (!open || !account) return;
    if (!postsLoaded || posts.length === 0) {
      void loadPosts(account.igBusinessAccountId);
    }
  }, [open, account]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  async function loadPosts(igBusinessAccountId: string) {
    setLoadingPosts(true);
    try {
      const resp = await fetch(
        `/api/instagram/media?igBusinessAccountId=${encodeURIComponent(igBusinessAccountId)}`,
      );
      const data = (await resp.json()) as {
        source?: string;
        posts?: InstagramMediaPost[];
      };
      if (data.source === 'meta_live' && Array.isArray(data.posts)) {
        setPosts(data.posts);
      } else {
        setPosts([]);
      }
      setPostsLoaded(true);
    } catch {
      setPosts([]);
    } finally {
      setLoadingPosts(false);
    }
  }

  function applyPreset(preset: (typeof HOOK_PRESETS)[number]) {
    setName(preset.name);
    setKeywordsText(preset.keywords);
    setCommentReply(preset.commentReply);
    setDmText(preset.dmText);
    setButtonLabel(preset.buttonLabel);
    setCrmTag(preset.crmTag);
  }

  function resetForAnotherHook() {
    setName('Material Gratuito — Próximo Post');
    setSelectedPostId('');
    setSelectedPostCaption('');
    setSelectedPostPermalink('');
    setManualPostUrl('');
    setErrorText(null);
  }

  async function handleSubmit(e: React.FormEvent, keepOpenForNext = false) {
    e.preventDefault();
    setErrorText(null);

    const parsedKeywords = keywordsText
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    if (parsedKeywords.length === 0) {
      setErrorText('Informe pelo menos 1 palavra-chave para o gatilho (ex.: ebook, quero).');
      return;
    }

    const trimmedUrl = buttonUrl.trim();
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      setErrorText('Informe um link válido começando com https:// para entregar o material.');
      return;
    }

    let finalScope: TargetPostScope = postScope;
    let finalPostId = selectedPostId;
    let finalPostCaption = selectedPostCaption;
    let finalPostPermalink = selectedPostPermalink;

    if (postScope === 'specific' && !finalPostId) {
      if (manualPostUrl.trim()) {
        finalPostId = `url_${Date.now()}`;
        finalPostCaption = name.trim() || 'Post vinculado por link';
        finalPostPermalink = manualPostUrl.trim();
      } else {
        finalScope = 'any';
      }
    }

    const now = Date.now();
    const steps: WorkflowStep[] = [
      {
        id: `step_${now}_1`,
        type: 'reply_comment',
        label: 'Responder no Comentário',
        content: commentReply.trim() || 'Enviei o material no seu Direct! 👇',
        buttonLabel: '',
        buttonUrl: '',
        crmTag: '',
        aiAgentId: '',
      },
      {
        id: `step_${now}_2`,
        type: 'send_button_link',
        label: 'Entregar Material no DM',
        content: dmText.trim() || 'Aqui está o material gratuito que você pediu 👇',
        buttonLabel: buttonLabel.trim() || 'Baixar Material',
        buttonUrl: trimmedUrl,
        crmTag: '',
        aiAgentId: '',
      },
      {
        id: `step_${now}_3`,
        type: 'save_crm',
        label: 'Salvar Tag no CRM',
        content: '',
        buttonLabel: '',
        buttonUrl: '',
        crmTag: crmTag.trim() || 'Material Gratuito',
        aiAgentId: '',
      },
    ];

    if (includeAiFollowup) {
      steps.push({
        id: `step_${now}_4`,
        type: 'ai_agent',
        label: 'Agente de IA',
        content: `Tire dúvidas sobre "${name.trim() || 'o material enviado'}" e conduza o lead com cordialidade.`,
        buttonLabel: '',
        buttonUrl: '',
        crmTag: '',
        aiAgentId: agents[0]?.id ?? '',
      });
    }

    setSubmitting(true);
    try {
      await onCreateHookFlow({
        name: name.trim() || 'Gancho de Material Gratuito',
        instagramAccountId: account?.id ?? '',
        triggerKeywords: parsedKeywords,
        targetPostScope: finalScope,
        targetPostId: finalScope === 'specific' ? finalPostId : '',
        targetPostCaption: finalScope === 'specific' ? finalPostCaption : '',
        targetPostPermalink: finalScope === 'specific' ? finalPostPermalink : '',
        steps,
        isActive: true,
      });

      if (keepOpenForNext) {
        resetForAnotherHook();
      } else {
        onClose();
      }
    } catch {
      setErrorText('Não foi possível criar o novo gancho agora. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Criar novo gancho de material gratuito para post"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] bg-white border border-violet-200 rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="px-6 py-4 border-b border-violet-100 bg-gradient-to-r from-[#5B35F5]/8 via-[#7C3AED]/8 to-[#EC4899]/8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#5B35F5] via-[#7C3AED] to-[#EC4899] text-white inline-flex items-center justify-center shrink-0 shadow-xs">
              <Gift className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                Novo Gancho de Material Gratuito (Post Ilimitado)
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Crie quantos fluxos quiser — cada post entrega seu próprio link, resposta e tag no CRM.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar assistente"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-violet-50 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo */}
        <form
          onSubmit={(e) => void handleSubmit(e, false)}
          className="flex-1 overflow-y-auto p-6 space-y-5"
        >
          {/* Atalhos rápidos de gancho */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-violet-700">
              Modelos rápidos de gancho
            </div>
            <div className="flex flex-wrap gap-2">
              {HOOK_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="px-3 py-1.5 text-xs font-semibold text-violet-800 bg-violet-50 hover:bg-violet-100 border border-violet-200 rounded-xl transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {errorText && (
            <div className="px-3.5 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl">
              {errorText}
            </div>
          )}

          {/* Passo 1: Nome & Palavra-chave */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                1. Nome da Campanha / Material
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                placeholder="Ex.: E-book 100 Frases de Viagem"
                className="w-full px-3.5 py-2.5 text-xs text-slate-900 bg-slate-50 border border-violet-100 rounded-xl focus:bg-white focus:border-violet-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                2. Palavras-chave no Comentário (separadas por vírgula)
              </label>
              <input
                type="text"
                required
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                placeholder="Ex.: viagem, ebook, quero"
                className="w-full px-3.5 py-2.5 text-xs text-slate-900 bg-slate-50 border border-violet-100 rounded-xl focus:bg-white focus:border-violet-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Passo 2: Escolher Postagem */}
          <div className="p-4 rounded-2xl bg-violet-50/45 border border-violet-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-pink-500" />
                <span>3. Em qual post ou Reel este gancho vai disparar?</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPostScope('specific')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors ${
                    postScope === 'specific'
                      ? 'bg-violet-700 text-white border-violet-700'
                      : 'bg-white text-slate-600 border-violet-200 hover:bg-violet-50'
                  }`}
                >
                  Post específico (recomendado)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPostScope('any');
                    setSelectedPostId('');
                    setSelectedPostCaption('');
                    setSelectedPostPermalink('');
                  }}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors ${
                    postScope === 'any'
                      ? 'bg-violet-700 text-white border-violet-700'
                      : 'bg-white text-slate-600 border-violet-200 hover:bg-violet-50'
                  }`}
                >
                  Qualquer post
                </button>
              </div>
            </div>

            {postScope === 'specific' && (
              <div className="space-y-3">
                {account && (
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      Selecione um post recente de <strong className="text-violet-800">@{account.username}</strong> ou cole o link abaixo:
                    </span>
                    <button
                      type="button"
                      onClick={() => void loadPosts(account.igBusinessAccountId)}
                      disabled={loadingPosts}
                      className="inline-flex items-center gap-1 font-semibold text-violet-700 hover:text-violet-900"
                    >
                      <RefreshCw className={`w-3 h-3 ${loadingPosts ? 'animate-spin' : ''}`} />
                      <span>Atualizar posts</span>
                    </button>
                  </div>
                )}

                {loadingPosts ? (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {[1, 2, 3, 4].map((n) => (
                      <div key={n} className="h-24 rounded-xl bg-white/80 animate-pulse border border-violet-100" />
                    ))}
                  </div>
                ) : posts.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-48 overflow-y-auto pr-1">
                    {posts.map((post) => {
                      const isPicked = selectedPostId === post.id;
                      const alreadyHasHook = hookedPostIds.has(post.id);
                      return (
                        <button
                          key={post.id}
                          type="button"
                          onClick={() => {
                            setSelectedPostId(post.id);
                            setSelectedPostCaption(post.caption);
                            setSelectedPostPermalink(post.permalink);
                            setManualPostUrl('');
                          }}
                          className={`group relative text-left rounded-xl overflow-hidden border-2 transition-all bg-white ${
                            isPicked
                              ? 'border-violet-600 ring-2 ring-violet-200'
                              : 'border-violet-100 hover:border-violet-300'
                          }`}
                        >
                          <div className="h-20 bg-slate-100 relative overflow-hidden">
                            {post.thumbnailUrl ? (
                              <img
                                src={post.thumbnailUrl}
                                alt={post.caption}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-slate-400">
                                {post.mediaType === 'VIDEO' || post.mediaType === 'REELS' ? (
                                  <Video className="w-5 h-5" />
                                ) : (
                                  <ImageIcon className="w-5 h-5" />
                                )}
                              </div>
                            )}
                            {isPicked && (
                              <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-violet-600 text-white inline-flex items-center justify-center shadow-xs">
                                <Check className="w-3 h-3" />
                              </span>
                            )}
                            {alreadyHasHook && !isPicked && (
                              <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-emerald-600/90 text-white text-[9px] font-bold">
                                Já tem fluxo
                              </span>
                            )}
                          </div>
                          <div className="p-1.5 text-[10px] font-medium text-slate-700 line-clamp-2 leading-snug">
                            {post.caption}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">
                    Galeria ao vivo não disponível nesta sessão — cole o link do post/Reel abaixo (ou escolha &ldquo;Qualquer post&rdquo; com uma palavra-chave exclusiva para esse material!).
                  </p>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Ou cole o link do Post / Reel (opcional)
                  </label>
                  <div className="flex items-center gap-2">
                    <Link2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <input
                      type="url"
                      value={manualPostUrl}
                      onChange={(e) => {
                        setManualPostUrl(e.target.value);
                        if (e.target.value.trim()) {
                          setSelectedPostId('');
                        }
                      }}
                      placeholder="https://www.instagram.com/reel/..."
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-violet-200 rounded-xl focus:border-violet-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Passo 3: Entrega do Material (DM + Link + Resposta Pública + Tag) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Send className="w-3.5 h-3.5 text-blue-600" />
                <span>4. Link do Material Gratuito (PDF, Drive, Página, Aula)</span>
              </label>
              <input
                type="url"
                required
                value={buttonUrl}
                onChange={(e) => setButtonUrl(e.target.value)}
                placeholder="https://seusite.com/ebook-gratis"
                className="w-full px-3.5 py-2.5 text-xs font-mono text-slate-900 bg-slate-50 border border-violet-100 rounded-xl focus:bg-white focus:border-violet-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Texto do Botão na DM
              </label>
              <input
                type="text"
                value={buttonLabel}
                onChange={(e) => setButtonLabel(e.target.value)}
                maxLength={20}
                placeholder="Baixar Material"
                className="w-full px-3.5 py-2.5 text-xs text-slate-900 bg-slate-50 border border-violet-100 rounded-xl focus:bg-white focus:border-violet-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-violet-600" />
                <span>Etiqueta (Tag) no CRM para este Lead</span>
              </label>
              <input
                type="text"
                value={crmTag}
                onChange={(e) => setCrmTag(e.target.value)}
                maxLength={40}
                placeholder="Ex.: Lead E-book Viagem"
                className="w-full px-3.5 py-2.5 text-xs text-slate-900 bg-slate-50 border border-violet-100 rounded-xl focus:bg-white focus:border-violet-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5 text-amber-600" />
                <span>Resposta Pública no Comentário</span>
              </label>
              <textarea
                rows={2}
                value={commentReply}
                onChange={(e) => setCommentReply(e.target.value)}
                className="w-full px-3.5 py-2 text-xs text-slate-900 bg-slate-50 border border-violet-100 rounded-xl focus:bg-white focus:border-violet-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Mensagem da DM que acompanha o Botão
              </label>
              <textarea
                rows={2}
                value={dmText}
                onChange={(e) => setDmText(e.target.value)}
                className="w-full px-3.5 py-2 text-xs text-slate-900 bg-slate-50 border border-violet-100 rounded-xl focus:bg-white focus:border-violet-500 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeAiFollowup}
              onChange={(e) => setIncludeAiFollowup(e.target.checked)}
              className="w-4 h-4 rounded border-violet-300 text-violet-600 focus:ring-violet-500"
            />
            <span>
              Incluir <strong>Agente de IA</strong> no final para responder dúvidas de quem receber o material
            </span>
          </label>

          {/* Rodapé de ações */}
          <div className="pt-3 border-t border-violet-100 flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50"
            >
              Cancelar
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={(e) => void handleSubmit(e, true)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-violet-800 bg-violet-50 border border-violet-200 rounded-xl hover:bg-violet-100 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Salvar e Criar Outro Post</span>
              </button>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-gradient-to-r from-[#5B35F5] via-[#7C3AED] to-[#EC4899] rounded-xl shadow-sm hover:opacity-95 disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{submitting ? 'Criando...' : 'Criar e Ativar Gancho'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
