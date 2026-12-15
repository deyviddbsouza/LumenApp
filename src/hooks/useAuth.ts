import { useEffect, useRef, useState } from 'react';
import {
  SESSION_EXPIRED_EVENT,
  lumenApi,
  setAuthToken,
  type AuthUser,
} from '../data/apiClient';
import {
  parseRecoveryFragment,
  type RecoveryFragment,
} from '../utils/passwordRecovery';
import { markSessionResolved } from '../utils/sessionReady';

interface UseAuthParams {
  refreshData: (silent?: boolean) => Promise<void>;
  showToast: (message: string, kind?: 'success' | 'error') => void;
  /** Zera os dados financeiros e invalida refresh em andamento. */
  resetData: () => void;
  /** Volta a UI ao estado inicial (seção, filtro, modais, menu). */
  resetUi: () => void;
  /** Ajustes de UI ao entrar (seção inicial, filtro limpo). */
  onAuthenticatedUi: () => void;
}

/**
 * Sessão: restauração pelo cookie httpOnly, expiração, login, logout e
 * retorno do link de recuperação de senha. Comportamento idêntico ao
 * que vivia no App.
 */
export function useAuth({
  refreshData,
  showToast,
  resetData,
  resetUi,
  onAuthenticatedUi,
}: UseAuthParams) {
  // Retorno do link "esqueci minha senha": tokens vêm no fragmento.
  // Captura uma vez e limpa a URL para o token não ficar no histórico.
  const [recovery, setRecovery] = useState<RecoveryFragment | null>(() => {
    if (typeof window === 'undefined') return null;
    const parsed = parseRecoveryFragment(window.location.hash);
    if (parsed) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`
      );
    }
    return parsed;
  });
  const [user, setUser] = useState<AuthUser | null>(null);
  const [restoringSession, setRestoringSession] = useState(true);

  // Callbacks sempre atuais sem reassinar os listeners de sessão.
  const callbacksRef = useRef({ resetData, resetUi, onAuthenticatedUi });
  callbacksRef.current = { resetData, resetUi, onAuthenticatedUi };

  // Avisa a tela de intro que a sessão inicial resolveu (login ou
  // principal), para ela encerrar o fade-out sem atrasar o uso.
  useEffect(() => {
    if (!restoringSession) markSessionResolved();
  }, [restoringSession]);

  const userRef = useRef<AuthUser | null>(null);
  userRef.current = user;
  useEffect(() => {
    const handleSessionExpired = () => {
      if (!userRef.current) return; // already logged out; avoid loops
      setAuthToken(null);
      setUser(null);
      callbacksRef.current.resetData();
      callbacksRef.current.resetUi();
      showToast('Sua sessão expirou. Entre novamente.', 'error');
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () =>
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
  }, [showToast]);

  // Restore the session from the httpOnly cookie so refreshing the app
  // does not log the user out.
  useEffect(() => {
    if (recovery) {
      setRestoringSession(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      const restored = await lumenApi.me();
      if (cancelled) return;
      if (restored) {
        setUser(restored);
        await refreshData(false).catch(() => undefined);
      }
      if (!cancelled) setRestoringSession(false);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAuthenticated = async (authedUser: AuthUser) => {
    setUser(authedUser);
    callbacksRef.current.onAuthenticatedUi();
    try {
      await refreshData(false);
    } catch {
      showToast(
        'Você entrou, mas não foi possível carregar seus dados. Verifique a conexão.',
        'error'
      );
    }
  };

  const handleLogout = () => {
    void lumenApi.logout().catch(() => undefined);
    // Invalidate any in-flight refresh so it cannot repopulate state.
    setAuthToken(null);
    setUser(null);
    callbacksRef.current.resetData();
    callbacksRef.current.resetUi();
  };

  const handlePasswordReset = () => {
    setRecovery(null);
    setAuthToken(null);
    setUser(null);
    callbacksRef.current.resetData();
    showToast('Senha redefinida. Entre com a nova senha.');
  };

  return {
    recovery,
    user,
    setUser,
    restoringSession,
    handleAuthenticated,
    handleLogout,
    handlePasswordReset,
  };
}
