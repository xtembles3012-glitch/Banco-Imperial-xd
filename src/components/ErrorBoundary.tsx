import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let message = 'Ocurrió un error inesperado al comunicarse con la base de datos.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed?.error?.includes('Quota exceeded')) {
        message = 'Se alcanzó el límite diario gratuito de la base de datos. Intenta mañana.';
      } else if (parsed?.error?.includes('Missing or insufficient permissions')) {
        message = 'Permiso denegado al acceder a los datos de la cuenta.';
      }
    } catch {
      if (error.message && error.message.length < 180) {
        message = error.message;
      }
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) {
      console.error('ErrorBoundary caught:', error, info);
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6">
          <div className="bios-frame-double max-w-xl w-full">
            <div className="bios-bar px-4 py-2 font-semibold text-sm">
              Imperial Bank — Aviso de error
            </div>
            <div className="p-6 space-y-4">
              <p className="text-sm leading-relaxed">{this.state.message}</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="bios-btn px-4 py-2 text-sm font-semibold cursor-pointer whitespace-nowrap"
              >
                Recargar aplicación
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
