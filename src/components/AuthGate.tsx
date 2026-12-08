import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowRight } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase.ts';

export function AuthGate() {
  const [signingIn, setSigningIn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    setErrorMessage(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const message =
        error instanceof Error && error.message.includes('popup-closed-by-user')
          ? 'Login cancelado antes da conclusão.'
          : 'Não foi possível concluir a autenticação. Verifique se popups estão permitidos.';
      setErrorMessage(message);
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between">
        <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
          FluxGram
        </span>
        <span className="text-xs text-slate-500">Automação de Instagram Direct</span>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-4">
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900 text-balance leading-tight">
              Conecte seu Instagram Comercial e gerencie automações em um só painel
            </h1>
            <p className="text-sm leading-relaxed text-slate-600 max-w-xl">
              Entre com sua conta para salvar contas conectadas via Meta OAuth, acompanhar
              métricas de mensagens e leads em tempo real e testar o Webhook do Instagram.
            </p>
            <div className="pt-2 grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-slate-200">
              <div>
                <div className="text-xs font-semibold text-slate-900">Conexão Meta OAuth</div>
                <p className="mt-1 text-xs text-slate-500">
                  Login unificado com token cifrado no servidor.
                </p>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-900">CRM de Leads</div>
                <p className="mt-1 text-xs text-slate-500">
                  Histórico persistido e pausa para atendimento humano.
                </p>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-900">Webhook Verificado</div>
                <p className="mt-1 text-xs text-slate-500">
                  Assinatura HMAC-SHA256 e proteção contra eco.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900">Acessar workspace</h2>
              <p className="text-xs leading-relaxed text-slate-600">
                Use sua conta Google para criar ou acessar seu ambiente privado no FluxGram.
              </p>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md"
              >
                {errorMessage}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              disabled={signingIn}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <span>{signingIn ? 'Autenticando...' : 'Entrar com Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <p className="text-xs text-slate-500 leading-relaxed">
              Seus dados de contas e leads são isolados por usuário autenticado.
            </p>
          </div>
        </div>
      </main>

      <footer className="py-4 px-6 border-t border-slate-200 bg-white text-xs text-slate-500">
        FluxGram · Plataforma de Automação de Instagram
      </footer>
    </div>
  );
}
