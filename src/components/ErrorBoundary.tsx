import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Ocorreu um erro inesperado na aplicação.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('FluxGram ErrorBoundary:', error, info);
  }

  handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h1 className="text-lg font-semibold text-slate-900">
              Algo interrompeu esta tela
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">
              Não foi possível concluir a operação solicitada. Recarregue para restaurar a sessão.
            </p>
            <pre className="p-3 text-xs font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded-md overflow-x-auto max-h-36">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors"
            >
              Recarregar FluxGram
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
