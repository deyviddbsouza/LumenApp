import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  return (
    <div
      role="status"
      aria-live="polite"
      className={isOnline ? 'sr-only' : "fixed bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] md:bottom-4 left-3 right-3 sm:left-4 sm:right-auto z-40 inline-flex items-center gap-2 rounded-control border border-accent-border-softer bg-primary px-3.5 py-2 text-xs font-medium text-ink-inverse shadow-float"}
    >
      {!isOnline && (
        <>
          <WifiOff className="h-3.5 w-3.5 text-accent-soft-text shrink-0" aria-hidden="true" />
          <span>Sem conexão — exibindo interface em modo offline.</span>
        </>
      )}
    </div>
  );
};
