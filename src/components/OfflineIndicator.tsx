import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

/**
 * Indicador de sem conexão: aparece quando o aparelho fica offline
 * ou quando uma chamada de rede falha com o aparelho "online"
 * (Wi-Fi sem internet, servidor inalcançável) e some sozinho quando
 * a conexão volta. A frase é honesta: não há fila de sincronização,
 * então alteração feita agora pode não salvar.
 */
export const OfflineIndicator: React.FC<{
  /** 'auth': sem barra inferior, offset menor para não cobrir o rodapé. */
  variant?: 'app' | 'auth';
}> = ({ variant = 'app' }) => {
  const { isOnline, isOffline } = useOnlineStatus();

  return (
    <div
      role="status"
      aria-live="polite"
      className={isOffline ? `fixed ${variant === 'auth' ? 'bottom-[calc(env(safe-area-inset-bottom)+1rem)]' : 'bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] md:bottom-4'} left-3 right-3 sm:left-4 sm:right-auto z-40 inline-flex items-center gap-2 rounded-control border border-accent-border-softer bg-primary px-3.5 py-2 text-xs font-medium text-ink-inverse shadow-float` : 'sr-only'}
    >
      {isOffline && (
        <>
          <WifiOff className="h-3.5 w-3.5 text-accent-soft-text shrink-0" aria-hidden="true" />
          <span>
            {isOnline
              ? 'Sem conexão com o servidor — alterações podem não salvar.'
              : 'Sem conexão — alterações podem não salvar até a internet voltar.'}
          </span>
        </>
      )}
    </div>
  );
};
