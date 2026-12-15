import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ModalPortal } from './ModalPortal';

/**
 * Rede de segurança contra tela em branco: se um componente lançar erro ao
 * renderizar, só o trecho envolvido cai no fallback — o resto do app
 * (navegação, outras abas, dados já salvos) continua funcionando.
 *
 * Variantes:
 * - `view` (padrão): card na área de conteúdo, para as telas principais.
 * - `compact`: fallback pequeno, para gráficos e blocos secundários.
 * - `modal`: overlay no padrão dos modais, para formulários/importação.
 * - `fullscreen`: último recurso em volta do app inteiro.
 *
 * "Tentar novamente" limpa o erro e remonta os filhos do zero. Trocar
 * `resetKeys` (ex.: a aba ativa ou o mês selecionado) também reseta
 * automaticamente, para ninguém ficar preso no fallback.
 */

export type ErrorBoundaryVariant = 'view' | 'compact' | 'modal' | 'fullscreen';

export interface ErrorBoundaryProps {
  children: ReactNode;
  variant?: ErrorBoundaryVariant;
  /** Nome do trecho protegido, usado só no log do console. */
  label?: string;
  title?: string;
  description?: string;
  /** Quando algum valor muda, um fallback aberto é limpo automaticamente. */
  resetKeys?: readonly unknown[];
  /** Chamado ao clicar em "Tentar novamente", antes de remontar os filhos. */
  onReset?: () => void;
  /**
   * Ação secundária opcional (ex.: voltar ao início, fechar o modal).
   * Clicar nela também limpa o erro. Na variante `fullscreen`, sem esta
   * ação o botão secundário recarrega a página.
   */
  onSecondaryAction?: () => void;
  secondaryLabel?: string;
  /** Fallback customizado; `null` esconde o trecho que falhou. */
  fallback?: ReactNode;
}

export interface ErrorBoundaryState {
  hasError: boolean;
}

const DEFAULT_COPY: Record<
  ErrorBoundaryVariant,
  { title: string; description: string }
> = {
  view: {
    title: 'Algo deu errado nesta tela',
    description:
      'Seus dados estão salvos. Tente novamente ou volte ao início para continuar usando o Lumen.',
  },
  compact: {
    title: 'Não foi possível mostrar este gráfico',
    description: 'O restante da tela continua funcionando normalmente.',
  },
  modal: {
    title: 'Algo deu errado aqui',
    description:
      'Nada foi salvo a partir desta tela. Tente novamente ou feche e abra de novo.',
  },
  fullscreen: {
    title: 'Algo deu errado',
    description:
      'O Lumen encontrou um problema inesperado. Seus dados estão salvos — tente novamente ou recarregue a página.',
  },
};

/** Marca do Lumen: arco âmbar aberto à direita com o círculo slate no centro. */
function LumenMark({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="14"
        cy="14"
        r="10"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray="47 16"
        transform="rotate(-25 14 14)"
      />
      <circle cx="14" cy="14" r="4.5" fill="#0F172A" />
    </svg>
  );
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Só nome/mensagem e a pilha de componentes: nada de dados do usuário.
    console.error(
      `[Lumen] Erro de renderização${this.props.label ? ` em ${this.props.label}` : ''}:`,
      error.name,
      error.message,
      info.componentStack
    );
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (!this.state.hasError) return;
    const prevKeys = prevProps.resetKeys ?? [];
    const nextKeys = this.props.resetKeys ?? [];
    const changed =
      prevKeys.length !== nextKeys.length ||
      prevKeys.some((key, index) => !Object.is(key, nextKeys[index]));
    if (changed) {
      this.setState({ hasError: false });
    }
  }

  private handleRetry = () => {
    this.props.onReset?.();
    this.setState({ hasError: false });
  };

  private handleSecondary = () => {
    if (this.props.onSecondaryAction) {
      this.props.onSecondaryAction();
      this.setState({ hasError: false });
    } else if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.fallback !== undefined) {
      return this.props.fallback;
    }

    const variant = this.props.variant ?? 'view';
    const copy = DEFAULT_COPY[variant];
    const title = this.props.title ?? copy.title;
    const description = this.props.description ?? copy.description;
    const secondaryLabel =
      this.props.secondaryLabel ??
      (this.props.onSecondaryAction
        ? 'Voltar ao início'
        : variant === 'fullscreen'
          ? 'Recarregar página'
          : null);

    const buttons = (
      <div
        className={`flex flex-wrap items-center justify-center gap-2.5 ${
          variant === 'compact' ? 'mt-3' : 'mt-5'
        }`}
      >
        <button
          type="button"
          onClick={this.handleRetry}
          className="min-h-[44px] inline-flex items-center justify-center rounded-full bg-amber-400 hover:bg-amber-300 px-6 py-2.5 text-sm font-bold text-slate-950 shadow-sm transition-colors cursor-pointer"
        >
          Tentar novamente
        </button>
        {secondaryLabel && (
          <button
            type="button"
            onClick={this.handleSecondary}
            className="min-h-[44px] inline-flex items-center justify-center rounded-full border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] px-6 py-2.5 text-sm font-semibold text-[#0F172A] transition-colors cursor-pointer"
          >
            {secondaryLabel}
          </button>
        )}
      </div>
    );

    if (variant === 'compact') {
      return (
        <div role="alert" className="px-4 py-6 text-center">
          <LumenMark className="mx-auto h-9 w-9 text-amber-500" />
          <p className="mt-3 text-sm font-bold text-[#0F172A]">{title}</p>
          <p className="mx-auto mt-1 max-w-sm text-xs text-[#475569]">
            {description}
          </p>
          {buttons}
        </div>
      );
    }

    const card = (
      <div
        role="alert"
        className="w-full max-w-md rounded-3xl bg-white p-6 sm:p-8 text-center shadow-sm shadow-slate-900/5"
      >
        <LumenMark className="mx-auto h-12 w-12 text-amber-500" />
        <h2 className="mt-4 text-lg font-bold text-[#0F172A]">{title}</h2>
        <p className="mx-auto mt-2 max-w-sm text-sm text-[#475569]">
          {description}
        </p>
        {buttons}
      </div>
    );

    if (variant === 'fullscreen') {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-[#F7F7F4] px-3.5 py-8">
          {card}
        </div>
      );
    }

    if (variant === 'modal') {
      return (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3">
            {card}
          </div>
        </ModalPortal>
      );
    }

    return <div className="flex justify-center py-6 sm:py-10">{card}</div>;
  }
}
