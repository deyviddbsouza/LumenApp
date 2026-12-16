import React from 'react';
import { AlertCircle } from 'lucide-react';

interface SyncErrorBannerProps {
  /** true quando já houve um carregamento bom (dado na tela pode estar velho). */
  hasLoadedData: boolean;
  onRetry: () => void;
}

/**
 * Falha ao carregar/sincronizar: banner visível com Tentar de novo,
 * em vez de silêncio com dado velho ou tela vazia fingindo conta nova.
 */
export const SyncErrorBanner: React.FC<SyncErrorBannerProps> = ({
  hasLoadedData,
  onRetry,
}) => (
  <div
    role="alert"
    className="mb-3.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control border border-danger-border bg-danger-tint px-4 py-3"
  >
    <AlertCircle
      className="h-4 w-4 shrink-0 text-danger-text"
      aria-hidden="true"
    />
    <p className="min-w-0 flex-1 text-xs font-medium text-danger-text">
      {hasLoadedData
        ? 'Não foi possível atualizar seus dados. Mostrando a última versão carregada.'
        : 'Não foi possível carregar seus dados. Verifique sua conexão.'}
    </p>
    <button
      type="button"
      onClick={onRetry}
      className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-danger-border bg-card px-4 py-2 text-xs font-bold text-danger-text transition-colors hover:bg-danger-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
    >
      Tentar de novo
    </button>
  </div>
);
