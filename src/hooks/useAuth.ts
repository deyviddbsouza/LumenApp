import { useEffect, useRef, useState } from 'react';
import {
  SESSION_EXPIRED_EVENT,
  lumenApi,
  type AuthUser,
} from '../data/apiClient';
import {
  parseRecoveryFragment,
  type RecoveryFragment,
} from '../utils/passwordRecovery';
import {
  parseEmailConfirmationReturn,
  type EmailConfirmationReturn,
} from '../utils/emailConfirmation';
import { markSessionResolved } from '../utils/sessionReady';
import { markHasEntered } from '../utils/returningUser';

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
  // Retornos de link de e-mail (confirmação de cadastro e "esqueci
  // minha senha"): tokens vêm no fragmento. Captura uma vez e limpa
  // a URL para o token não ficar no histórico. A confirmação é
  // checada primeiro: um link de confirmação expirado volta com
  // ?confirmed=1#error=...&error_code=otp_expired, que o parser de
  // recovery também reconheceria como erro dele.
  const [initialEmailReturn] = useState<{
    recovery: RecoveryFragment | null;
    emailConfirmation: EmailConfirmationReturn | null;
  }>(() => {
    if (typeof window === 'undefined') {
      return { recovery: null, emailConfirmation: null };
    }
    const { hash, search, pathname } = window.location;
    const emailConfirmation = parseEmailConfirmationReturn(hash, search);
    if (emailConfirmation) {
      const params = new URLSearchParams(search);
      params.delete('confirmed');
      const rest = params.toString();
      window.history.replaceState(
        null,
        '',
        `${pathname}${rest ? `?${rest}` : ''}`
      );
      return { recovery: null, emailConfirmation };
    }
    // ?confirmed=1 forjado/sem token: sem tela, só limpa o marcador.
    if (new URLSearchParams(search).get('confirmed') === '1') {
      const params = new URLSearchParams(search);
      params.delete('confirmed');
      const rest = params.toString();
      window.history.replaceState(
        null,
        '',
        `${pathname}${rest ? `?${rest}` : ''}${hash}`
      );
    }
    const recovery = parseRecoveryFragment(hash);
    if (recovery) {
      window.history.replaceState(
        null,
        '',
        `${pathname}${window.location.search}`
      );
    }
    return { recovery, emailConfirmation: null };
  });
  const [recovery, setRecovery] = useState<RecoveryFragment | null>(
    initialEmailReturn.recovery
  );
  const [emailConfirmation, setEmailConfirmation] =
    useState<EmailConfirmationReturn | null>(
      initialEmailReturn.emailConfirmation
    );
  const [user, setUser] = useState<AuthUser | null>(null);
  // Retorno ao login (logout/expiração): e-mail de quem estava
  // logado, só em memória — nada novo em localStorage — para
  // pré-preencher o campo (senha nunca). O aviso de expiração
  // também fica na tela, não só no toast.
  const [loginPrefillEmail, setLoginPrefillEmail] = useState('');
  const [sessionNotice, setSessionNotice] = useState('');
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
      setLoginPrefillEmail(userRef.current.email);
      setSessionNotice('Sua sessão expirou. Entre novamente.');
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
  // does not log the user out. A tela de confirmação de e-mail NÃO
  // bloqueia a restauração: quem já tem sessão local válida cai no
  // app ao tocar em "Entrar no Lumen".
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
        // Sessão salva entra direto no app, como sempre — e grava a
        // flag "já entrou aqui", para quem já usava o app antes dela
        // existir não rever o carrossel quando sair da conta.
        markHasEntered();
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
    markHasEntered();
    // Login correto encerra qualquer retorno de link pendente:
    // sem limpar, link expirado -> "Voltar para entrar" -> login
    // certo prendia a pessoa no AuthScreen (App renderiza a tela
    // se (!user || recovery)) até recarregar a página.
    setRecovery(null);
    setEmailConfirmation(null);
    setSessionNotice('');
    setUser(authedUser);
    callbacksRef.current.onAuthenticatedUi();
    // Falha aqui aparece no banner de sync com Tentar de novo
    // (useData.syncError) — sem toast duplicado nem tela vazia muda.
    await refreshData(false).catch(() => undefined);
  };

  const handleLogout = () => {
    // A flag "já entrou aqui" fica de propósito: ao sair, a tela de
    // entrada abre direto no login, sem rever o carrossel.
    void lumenApi.logout().catch(() => undefined);
    if (userRef.current) setLoginPrefillEmail(userRef.current.email);
    setSessionNotice('');
    // Invalidate any in-flight refresh so it cannot repopulate state.
    setUser(null);
    callbacksRef.current.resetData();
    callbacksRef.current.resetUi();
  };

  const handlePasswordReset = () => {
    setRecovery(null);
    setUser(null);
    callbacksRef.current.resetData();
    showToast('Senha redefinida. Entre com a nova senha.');
  };

  const dismissEmailConfirmation = () => setEmailConfirmation(null);

  return {
    recovery,
    emailConfirmation,
    dismissEmailConfirmation,
    user,
    setUser,
    restoringSession,
    handleAuthenticated,
    handleLogout,
    handlePasswordReset,
    loginPrefillEmail,
    sessionNotice,
  };
}
