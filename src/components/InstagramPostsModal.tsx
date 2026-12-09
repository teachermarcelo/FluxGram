import { useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  Image as ImageIcon,
  Instagram,
  Link2,
  PlusCircle,
  RefreshCw,
  Send,
  Video,
  X,
} from 'lucide-react';
import type { InstagramAccountRecord } from '../lib/fluxgram-repository.ts';
import type { WorkflowRecord } from '../lib/stage3-repository.ts';

export interface InstagramMediaPost {
  id: string;
  caption: string;
  mediaType: string;
  thumbnailUrl: string;
  permalink: string;
  timestamp: string;
}

interface InstagramPostsModalProps {
  open: boolean;
  onClose: () => void;
  account: InstagramAccountRecord | null;
  existingWorkflows?: WorkflowRecord[];
  selectedPostId: string;
  selectedPostPermalink: string;
  selectedPostCaption: string;
  onSelectAnyPost: () => void;
  onSelectSpecificPost: (post: {
    id: string;
    caption: string;
    permalink: string;
  }) => void;
  onNavigateToConnect: () => void;
}

type ModalTab = 'gallery' | 'publish';
type GalleryFilter = 'all' | 'with_flow' | 'without_flow';

export function InstagramPostsModal({
  open,
  onClose,
  account,
  existingWorkflows = [],
  selectedPostId,
  selectedPostPermalink,
  selectedPostCaption,
  onSelectAnyPost,
  onSelectSpecificPost,
  onNavigateToConnect,
}: InstagramPostsModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('gallery');
  const [galleryFilter, setGalleryFilter] = useState<GalleryFilter>('all');
  const [posts, setPosts] = useState<InstagramMediaPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [postsSource, setPostsSource] = useState<'idle' | 'meta_live' | 'no_token' | 'error'>(
    'idle',
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Manual URL bind state
  const [manualUrl, setManualUrl] = useState(selectedPostPermalink);
  const [manualLabel, setManualLabel] = useState(selectedPostCaption);

  // Create / Publish Post state
  const [publishMediaType, setPublishMediaType] = useState<'IMAGE' | 'REELS'>('IMAGE');
  const [publishMediaUrl, setPublishMediaUrl] = useState('');
  const [publishCaption, setPublishCaption] = useState(
    'Comente "QUERO" abaixo que eu te envio o link agora mesmo no Direct!',
  );
  const [publishing, setPublishing] = useState(false);
  const [publishFeedback, setPublishFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setManualUrl(selectedPostPermalink);
    setManualLabel(selectedPostCaption);
    setPublishFeedback(null);
    if (account) {
      void fetchPosts(account.igBusinessAccountId);
    } else {
      setPosts([]);
      setPostsSource('error');
      setStatusMessage('Conecte primeiro uma conta do Instagram para listar suas postagens.');
    }
  }, [open, account, selectedPostPermalink, selectedPostCaption]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  async function fetchPosts(igBusinessAccountId: string) {
    setLoadingPosts(true);
    setStatusMessage(null);
    try {
      const resp = await fetch(
        `/api/instagram/media?igBusinessAccountId=${encodeURIComponent(igBusinessAccountId)}`,
      );
      const data = (await resp.json()) as {
        source?: 'meta_live' | 'no_token' | 'error';
        posts?: InstagramMediaPost[];
        message?: string;
        error?: string;
      };

      if (data.source === 'meta_live' && Array.isArray(data.posts)) {
        setPosts(data.posts);
        setPostsSource('meta_live');
        if (data.posts.length === 0) {
          setStatusMessage('Nenhuma postagem encontrada no feed desta conta.');
        }
      } else if (data.source === 'no_token') {
        setPosts([]);
        setPostsSource('no_token');
        setStatusMessage(
          data.message ||
            'Para puxar a galeria real do Instagram automaticamente, conecte sua conta pelo OAuth oficial da Meta.',
        );
      } else {
        setPosts([]);
        setPostsSource('error');
        setStatusMessage(data.error || 'Não foi possível buscar as postagens agora.');
      }
    } catch {
      setPosts([]);
      setPostsSource('error');
      setStatusMessage('Erro de comunicação ao consultar as postagens.');
    } finally {
      setLoadingPosts(false);
    }
  }

  function handleBindManualUrl(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = manualUrl.trim();
    if (!trimmed) return;
    const isSameUrl = trimmed === selectedPostPermalink && selectedPostId;
    onSelectSpecificPost({
      id: isSameUrl ? selectedPostId : `url_${Date.now()}`,
      caption: manualLabel.trim() || 'Post / Reel vinculado por link',
      permalink: trimmed,
    });
    onClose();
  }

  async function handlePublishPost(e: React.FormEvent) {
    e.preventDefault();
    if (!account) {
      setPublishFeedback({
        kind: 'error',
        text: 'Selecione ou conecte uma conta do Instagram antes de publicar.',
      });
      return;
    }

    setPublishing(true);
    setPublishFeedback(null);
    try {
      const resp = await fetch('/api/instagram/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          igBusinessAccountId: account.igBusinessAccountId,
          mediaType: publishMediaType,
          mediaUrl: publishMediaUrl,
          caption: publishCaption,
        }),
      });
      const data = (await resp.json()) as {
        mode?: 'meta_live' | 'sandbox_draft';
        post?: InstagramMediaPost;
        message?: string;
        error?: string;
      };

      if (!resp.ok || !data.post) {
        setPublishFeedback({
          kind: 'error',
          text: data.error || 'Não foi possível publicar a postagem.',
        });
        return;
      }

      setPosts((prev) => [data.post as InstagramMediaPost, ...prev]);
      onSelectSpecificPost({
        id: data.post.id,
        caption: data.post.caption,
        permalink: data.post.permalink,
      });
      setPublishFeedback({
        kind: 'success',
        text: data.message || 'Postagem criada e vinculada à automação!',
      });
      setTimeout(() => {
        onClose();
      }, 900);
    } catch {
      setPublishFeedback({
        kind: 'error',
        text: 'Erro de comunicação ao enviar a publicação.',
      });
    } finally {
      setPublishing(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="posts-modal-title"
    >
      <div className="w-full max-w-3xl max-h-[88vh] bg-white border border-violet-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Cabeçalho do Popup */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#35117F] via-[#5B21B6] to-[#9333EA] text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <Instagram className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 id="posts-modal-title" className="text-base font-bold truncate">
                Postagens e Reels da Conta
              </h2>
              <p className="text-xs text-violet-100 truncate">
                {account
                  ? `Conta selecionada: @${account.username} (${account.displayName})`
                  : 'Nenhuma conta selecionada'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de postagens"
            className="p-2 rounded-xl text-violet-100 hover:bg-white/15 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Abas do Popup */}
        <div className="px-6 pt-4 pb-3 border-b border-violet-100 flex flex-wrap items-center justify-between gap-3 bg-[#FAF9FF]">
          <div className="inline-flex items-center gap-1.5 p-1 bg-white border border-violet-100 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('gallery')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'gallery'
                  ? 'bg-gradient-to-r from-[#5B35F5] to-[#7C3AED] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Escolher Post / Reel</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('publish')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'publish'
                  ? 'bg-gradient-to-r from-[#5B35F5] to-[#EC4899] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Criar e Publicar Post daqui</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onSelectAnyPost();
                onClose();
              }}
              className="px-3 py-2 text-xs font-semibold text-violet-800 bg-violet-100/80 hover:bg-violet-200/70 rounded-xl transition-colors whitespace-nowrap"
            >
              Usar em qualquer post / Reel
            </button>

            {activeTab === 'gallery' && account && (
              <button
                type="button"
                onClick={() => void fetchPosts(account.igBusinessAccountId)}
                disabled={loadingPosts}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-violet-200 hover:bg-violet-50 rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingPosts ? 'animate-spin' : ''}`} />
                <span>Atualizar</span>
              </button>
            )}
          </div>
        </div>

        {/* Corpo com scroll */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {activeTab === 'gallery' ? (
            <>
              {loadingPosts ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="h-44 rounded-2xl bg-violet-50 animate-pulse" />
                  <div className="h-44 rounded-2xl bg-violet-50 animate-pulse" />
                  <div className="h-44 rounded-2xl bg-violet-50 animate-pulse" />
                </div>
              ) : posts.length > 0 ? (
                (() => {
                  const normalizeUrl = (u: string) => u.trim().replace(/\/+$/, '').toLowerCase();
                  const getLinkedFlows = (post: InstagramMediaPost) =>
                    existingWorkflows.filter(
                      (wf) =>
                        wf.triggerType === 'comment_keyword' &&
                        wf.targetPostScope === 'specific' &&
                        ((wf.targetPostId && wf.targetPostId === post.id) ||
                          (wf.targetPostPermalink &&
                            post.permalink &&
                            normalizeUrl(wf.targetPostPermalink) === normalizeUrl(post.permalink))),
                    );

                  const withFlowCount = posts.filter((p) => getLinkedFlows(p).length > 0).length;
                  const withoutFlowCount = posts.length - withFlowCount;
                  const visiblePosts = posts.filter((p) => {
                    const hasFlow = getLinkedFlows(p).length > 0;
                    if (galleryFilter === 'with_flow') return hasFlow;
                    if (galleryFilter === 'without_flow') return !hasFlow;
                    return true;
                  });

                  return (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-700">
                          Clique na postagem ou Reel que deve disparar sua automação:
                        </div>

                        <div className="inline-flex items-center gap-1 p-0.5 bg-violet-50 border border-violet-100 rounded-xl text-[11px] font-semibold">
                          <button
                            type="button"
                            onClick={() => setGalleryFilter('all')}
                            className={`px-2.5 py-1 rounded-lg transition-colors ${
                              galleryFilter === 'all'
                                ? 'bg-white text-violet-900 shadow-xs'
                                : 'text-slate-500 hover:text-violet-800'
                            }`}
                          >
                            Todas ({posts.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setGalleryFilter('with_flow')}
                            className={`px-2.5 py-1 rounded-lg transition-colors ${
                              galleryFilter === 'with_flow'
                                ? 'bg-white text-emerald-700 shadow-xs'
                                : 'text-slate-500 hover:text-emerald-700'
                            }`}
                          >
                            Com fluxo ({withFlowCount})
                          </button>
                          <button
                            type="button"
                            onClick={() => setGalleryFilter('without_flow')}
                            className={`px-2.5 py-1 rounded-lg transition-colors ${
                              galleryFilter === 'without_flow'
                                ? 'bg-white text-violet-900 shadow-xs'
                                : 'text-slate-500 hover:text-violet-800'
                            }`}
                          >
                            Sem fluxo ({withoutFlowCount})
                          </button>
                        </div>
                      </div>

                      {visiblePosts.length === 0 ? (
                        <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-500 text-center">
                          Nenhuma postagem encontrada neste filtro.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          {visiblePosts.map((post) => {
                            const isSelected = selectedPostId === post.id;
                            const linkedFlows = getLinkedFlows(post);
                            const hasActiveFlow = linkedFlows.some((w) => w.isActive);
                            return (
                              <button
                                key={post.id}
                                type="button"
                                onClick={() => {
                                  onSelectSpecificPost({
                                    id: post.id,
                                    caption: post.caption,
                                    permalink: post.permalink,
                                  });
                                  onClose();
                                }}
                                className={`group text-left rounded-2xl overflow-hidden border-2 transition-all bg-white hover:shadow-md ${
                                  isSelected
                                    ? 'border-pink-500 ring-4 ring-pink-500/15'
                                    : linkedFlows.length > 0
                                      ? 'border-emerald-300 hover:border-emerald-400'
                                      : 'border-violet-100 hover:border-violet-300'
                                }`}
                              >
                                <div className="relative h-36 bg-gradient-to-br from-violet-100 via-fuchsia-50 to-pink-100 overflow-hidden">
                                  {post.thumbnailUrl ? (
                                    <img
                                      src={post.thumbnailUrl}
                                      alt={post.caption}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                    />
                                  ) : (
                                    <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-violet-500">
                                      {post.mediaType === 'VIDEO' || post.mediaType === 'REELS' ? (
                                        <Video className="w-6 h-6" />
                                      ) : (
                                        <ImageIcon className="w-6 h-6" />
                                      )}
                                      <span className="text-[11px] font-medium">
                                        {post.mediaType}
                                      </span>
                                    </div>
                                  )}

                                  <span className="absolute bottom-2 left-2 px-2 py-0.5 text-[10px] font-bold text-white bg-slate-900/75 rounded-md">
                                    {post.mediaType === 'VIDEO' || post.mediaType === 'REELS'
                                      ? 'Reel / Vídeo'
                                      : post.mediaType === 'CAROUSEL_ALBUM'
                                        ? 'Carrossel'
                                        : 'Foto'}
                                  </span>

                                  {linkedFlows.length > 0 && (
                                    <span
                                      className={`absolute top-2 left-2 px-2 py-0.5 text-[10px] font-bold text-white rounded-md shadow-xs ${
                                        hasActiveFlow ? 'bg-emerald-600' : 'bg-slate-600'
                                      }`}
                                    >
                                      {linkedFlows.length === 1
                                        ? hasActiveFlow
                                          ? 'Com fluxo ativo'
                                          : 'Fluxo pausado'
                                        : `${linkedFlows.length} fluxos`}
                                    </span>
                                  )}

                                  {isSelected && (
                                    <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-pink-500 text-white flex items-center justify-center shadow-sm">
                                      <Check className="w-3.5 h-3.5" />
                                    </span>
                                  )}
                                </div>

                                <div className="p-3 space-y-1">
                                  <div className="text-xs font-medium text-slate-800 line-clamp-2 leading-snug">
                                    {post.caption}
                                  </div>
                                  {linkedFlows.length > 0 && (
                                    <div className="text-[10px] font-semibold text-emerald-700 truncate">
                                      Fluxo: {linkedFlows[0].name}
                                    </div>
                                  )}
                                  <div className="text-[11px] font-semibold text-violet-700">
                                    {isSelected ? 'Selecionado' : 'Selecionar postagem'}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()
              ) : (
                <div className="space-y-4">
                  <div className="p-5 rounded-2xl bg-violet-50/70 border border-violet-200/80 space-y-3">
                    <div className="text-sm font-bold text-slate-900">
                      {postsSource === 'no_token'
                        ? 'Conecte via Meta OAuth para ver a grade com suas fotos e Reels'
                        : 'Nenhuma postagem carregada automaticamente ainda'}
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {statusMessage ||
                        'Assim que sua conta estiver conectada pelo botão oficial da Meta (com o convite de Testador aceito), todas as suas postagens e Reels do Instagram aparecem aqui em grade para clicar.'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateToConnect();
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#5B35F5] to-[#EC4899] rounded-xl hover:opacity-95 transition-opacity"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Ir para Conexão Instagram (OAuth)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('publish')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-violet-800 bg-white border border-violet-200 rounded-xl hover:bg-violet-50 transition-colors"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        <span>Ou criar uma postagem agora</span>
                      </button>
                    </div>
                  </div>

                  {/* Mostra os posts que já possuem fluxos salvos mesmo sem a grade da Meta carregada */}
                  {(() => {
                    const specificFlowPosts = existingWorkflows.filter(
                      (wf) => wf.triggerType === 'comment_keyword' && wf.targetPostScope === 'specific',
                    );
                    if (specificFlowPosts.length === 0) return null;
                    return (
                      <div className="p-4 rounded-2xl bg-white border border-emerald-200/80 space-y-2.5">
                        <div className="text-xs font-bold text-slate-900">
                          Postagens que já têm fluxo salvo ({specificFlowPosts.length})
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {specificFlowPosts.map((wf) => (
                            <button
                              key={wf.id}
                              type="button"
                              onClick={() => {
                                onSelectSpecificPost({
                                  id: wf.targetPostId || `url_${Date.now()}`,
                                  caption: wf.targetPostCaption || wf.name,
                                  permalink: wf.targetPostPermalink || '',
                                });
                                onClose();
                              }}
                              className="text-left p-3 rounded-xl border border-emerald-100 bg-emerald-50/40 hover:border-emerald-300 transition-colors space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {wf.targetPostCaption || 'Post específico'}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                                    wf.isActive
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-slate-400 text-white'
                                  }`}
                                >
                                  {wf.isActive ? 'Ativo' : 'Pausado'}
                                </span>
                              </div>
                              <div className="text-[11px] text-emerald-800 truncate">
                                Fluxo: {wf.name}
                              </div>
                              {wf.triggerKeywords.length > 0 && (
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  {wf.triggerKeywords.slice(0, 4).map((kw) => (
                                    <span
                                      key={kw}
                                      className="px-1.5 py-0.5 rounded bg-white text-violet-800 border border-violet-100 text-[10px] font-semibold"
                                    >
                                      {kw}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Atalho: Vincular qualquer Post ou Reel colando o link */}
              <form
                onSubmit={handleBindManualUrl}
                className="p-5 rounded-2xl bg-white border border-violet-100 space-y-3.5"
              >
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-violet-600" />
                  <h3 className="text-xs font-bold text-slate-900">
                    Vincular post ou Reel específico pelo link do Instagram
                  </h3>
                </div>
                <p className="text-xs text-slate-500">
                  Abra o post no seu Instagram, copie o link e cole abaixo para prender a automação
                  somente nele:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="modal-post-url"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Link do Post ou Reel
                    </label>
                    <input
                      id="modal-post-url"
                      type="url"
                      value={manualUrl}
                      onChange={(e) => setManualUrl(e.target.value)}
                      required
                      placeholder="https://www.instagram.com/reel/..."
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="modal-post-label"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Nome curto para identificar
                    </label>
                    <input
                      id="modal-post-label"
                      type="text"
                      value={manualLabel}
                      onChange={(e) => setManualLabel(e.target.value)}
                      placeholder="Ex: Reel 100 English Phrases"
                      maxLength={200}
                      className="w-full px-3 py-2 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Vincular este link à automação</span>
                </button>
              </form>
            </>
          ) : (
            /* Aba 2: Criar e Publicar Post / Reel direto do FluxGram */
            <form onSubmit={(e) => void handlePublishPost(e)} className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">
                  Criar e Publicar direto no Instagram + Vincular Automação
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Quando sua conta está autenticada via Meta OAuth (com a permissão{' '}
                  <code className="font-mono text-violet-700">instagram_content_publish</code>), o
                  FluxGram publica a foto ou Reel no seu feed e já conecta a automação de
                  comentários nele na mesma hora.
                </p>
              </div>

              {publishFeedback && (
                <div
                  role="status"
                  className={`px-4 py-3 text-xs font-medium rounded-xl border ${
                    publishFeedback.kind === 'success'
                      ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                      : 'text-red-700 bg-red-50 border-red-200'
                  }`}
                >
                  {publishFeedback.text}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPublishMediaType('IMAGE')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold rounded-xl border-2 transition-all ${
                    publishMediaType === 'IMAGE'
                      ? 'border-violet-500 bg-violet-50 text-violet-900'
                      : 'border-violet-100 bg-white text-slate-600 hover:border-violet-200'
                  }`}
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>Post de Foto (JPG/PNG)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPublishMediaType('REELS')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold rounded-xl border-2 transition-all ${
                    publishMediaType === 'REELS'
                      ? 'border-pink-500 bg-pink-50 text-pink-900'
                      : 'border-violet-100 bg-white text-slate-600 hover:border-violet-200'
                  }`}
                >
                  <Video className="w-4 h-4" />
                  <span>Reel (Vídeo MP4)</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="publish-media-url"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {publishMediaType === 'REELS'
                    ? 'URL pública do vídeo MP4 (https://)'
                    : 'URL pública da imagem JPG/PNG (https://)'}
                </label>
                <input
                  id="publish-media-url"
                  type="url"
                  value={publishMediaUrl}
                  onChange={(e) => setPublishMediaUrl(e.target.value)}
                  required
                  placeholder={
                    publishMediaType === 'REELS'
                      ? 'https://seusite.com/videos/meu-reel.mp4'
                      : 'https://seusite.com/imagens/capa-post.jpg'
                  }
                  className="w-full px-3.5 py-2.5 text-xs font-mono bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                />
                <p className="text-[11px] text-slate-500">
                  A API oficial da Meta exige uma URL HTTPS direta para baixar a imagem ou vídeo ao
                  publicar.
                </p>
              </div>

              {publishMediaType === 'IMAGE' && publishMediaUrl.startsWith('https://') && (
                <div className="w-40 h-40 rounded-xl overflow-hidden border border-violet-200 bg-violet-50">
                  <img
                    src={publishMediaUrl}
                    alt="Prévia da imagem"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="publish-caption"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Legenda da postagem (inclua a chamada para comentar a palavra-chave!)
                </label>
                <textarea
                  id="publish-caption"
                  value={publishCaption}
                  onChange={(e) => setPublishCaption(e.target.value)}
                  rows={4}
                  maxLength={2200}
                  className="w-full px-3.5 py-2.5 text-xs leading-relaxed bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                />
              </div>

              <button
                type="submit"
                disabled={publishing}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-xs font-semibold text-white bg-gradient-to-r from-[#5B35F5] via-[#7C3AED] to-[#EC4899] rounded-xl shadow-sm hover:opacity-95 disabled:opacity-50 transition-opacity"
              >
                <Send className="w-4 h-4" />
                <span>
                  {publishing
                    ? 'Enviando publicação...'
                    : 'Publicar Post e Vincular a esta Automação'}
                </span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
