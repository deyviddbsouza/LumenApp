import { useEffect, useState } from 'react';
import {
  NETWORK_REACHABLE_EVENT,
  NETWORK_UNREACHABLE_EVENT,
} from '../utils/connection';

export interface OnlineStatus {
  /** O aparelho se considera online (navigator.onLine). */
  isOnline: boolean;
  /**
   * Aparelho online, mas a última chamada de rede falhou (Wi-Fi sem
   * internet, servidor inalcançável). Limpa na primeira resposta do
   * servidor ou quando o navegador avisa que a conexão voltou.
   */
  isServerUnreachable: boolean;
  /** Sem conexão utilizável, por qualquer um dos dois sinais. */
  isOffline: boolean;
}

export function useOnlineStatus(): OnlineStatus {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isServerUnreachable, setIsServerUnreachable] = useState(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setIsServerUnreachable(false);
    };
    const handleOffline = () => setIsOnline(false);
    const handleUnreachable = () => setIsServerUnreachable(true);
    const handleReachable = () => setIsServerUnreachable(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener(NETWORK_UNREACHABLE_EVENT, handleUnreachable);
    window.addEventListener(NETWORK_REACHABLE_EVENT, handleReachable);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener(NETWORK_UNREACHABLE_EVENT, handleUnreachable);
      window.removeEventListener(NETWORK_REACHABLE_EVENT, handleReachable);
    };
  }, []);

  return {
    isOnline,
    isServerUnreachable,
    isOffline: !isOnline || isServerUnreachable,
  };
}
