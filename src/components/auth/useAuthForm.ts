import type React from 'react';
import { useMemo, useState } from 'react';
import { lumenApi, type AuthUser } from '../../data/apiClient';
import {
  getPasswordChecks,
  validateEmail,
  validateFullName,
  validatePassword,
} from '../../utils/authValidation';
import { formatTitleCaseBR } from '../../utils/formatters';
import { markHasEntered } from '../../utils/returningUser';

export type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

interface UseAuthFormOptions {
  onAuthenticated: (user: AuthUser) => void;
  /** Token de recovery vindo do link do e-mail (#access_token&type=recovery). */
  recoveryAccessToken?: string | null;
  /** Link de recuperação inválido/expirado detectado ao abrir o app. */
  recoveryError?: string | null;
  onPasswordReset?: () => void;
  /** E-mail de quem estava logado (logout/expiração), só memória. */
  initialEmail?: string;
  /** Aviso persistente na tela (ex.: sessão expirada). */
  sessionNotice?: string;
}

/**
 * Estado e envio dos quatro modos de autenticação (login, cadastro,
 * esqueci, redefinir). Os formulários (LoginForm etc.) só renderizam
 * campos a partir daqui; a regra de quando mostrar cada erro e o
 * que cada submit faz vive neste hook, num lugar só.
 */
export function useAuthForm({
  onAuthenticated,
  recoveryAccessToken = null,
  recoveryError = null,
  onPasswordReset,
  initialEmail = '',
  sessionNotice = '',
}: UseAuthFormOptions) {
  const [mode, setMode] = useState<AuthMode>(
    recoveryAccessToken || recoveryError ? 'reset' : 'login'
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [forgotSentMessage, setForgotSentMessage] = useState('');
  const [notice, setNotice] = useState(sessionNotice);
  const [registerDoneMessage, setRegisterDoneMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // "Manter conectado" marcado por padrão: app financeiro pessoal
  // no aparelho do dono — mantém o comportamento de quem já usa
  // (sessão longa) e desmarcar é a escolha explícita de sessão
  // curta (12h), ex. num computador compartilhado.
  const [rememberMe, setRememberMe] = useState(true);
  // Aceite de Termos/Privacidade: desmarcado por padrão e exigido
  // no cadastro (front e servidor). Trocar de modo zera — o aceite
  // é uma ação explícita de cada tentativa de cadastro.
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [touched, setTouched] = useState({
    name: false,
    email: false,
    password: false,
  });
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState('');

  const nameValidation = useMemo(() => validateFullName(name), [name]);
  const emailValidation = useMemo(() => validateEmail(email), [email]);
  const passwordValidation = useMemo(() => validatePassword(password), [password]);
  const passwordChecks = useMemo(() => getPasswordChecks(password), [password]);

  // Erro visível por campo: só depois de tocar no campo ou tentar
  // enviar, e com a regra de cada modo explícita (sem ternário
  // aninhado). Login não impõe força de senha nem formato além do
  // básico — quem já tem conta entra com a senha que tem.
  const showNameError = ((): string | null => {
    if (mode !== 'register') return null;
    if (!touched.name && !submitted) return null;
    return nameValidation.error;
  })();

  const showEmailError = ((): string | null => {
    if (mode === 'reset') return null;
    if (!touched.email && !submitted) return null;
    if (mode === 'login' && !email.trim()) return 'Informe seu e-mail.';
    return emailValidation.error;
  })();

  const showPasswordError = ((): string | null => {
    if (mode === 'forgot') return null;
    if (!touched.password && !submitted) return null;
    if (mode === 'login') return password ? null : 'Informe sua senha.';
    return passwordValidation.error;
  })();

  const showTermsError =
    mode === 'register' && submitted && !acceptedTerms
      ? 'Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.'
      : null;

  const showConfirmPasswordError =
    mode === 'reset' && submitted && confirmPassword !== password
      ? 'As senhas não conferem.'
      : null;

  const passwordRules = [
    { key: 'minLength', label: 'Mínimo de 8 caracteres', met: passwordChecks.minLength },
    { key: 'hasUppercase', label: '1 letra maiúscula (A-Z)', met: passwordChecks.hasUppercase },
    { key: 'hasLowercase', label: '1 letra minúscula (a-z)', met: passwordChecks.hasLowercase },
    { key: 'hasNumber', label: '1 número (0-9)', met: passwordChecks.hasNumber },
    {
      key: 'hasSpecial',
      label: '1 caractere especial (!@#$...)',
      met: passwordChecks.hasSpecial,
    },
  ];

  const switchMode = (nextMode: AuthMode) => {
    if (loading) return;
    setShowPassword(false);
    setMode(nextMode);
    setServerError('');
    setSubmitted(false);
    setForgotSentMessage('');
    setRegisterDoneMessage('');
    setPassword('');
    setConfirmPassword('');
    setAcceptedTerms(false);
    setTouched({ name: false, email: false, password: false });
  };

  /** Digitar em qualquer campo limpa o erro vindo do servidor. */
  const clearServerError = () => {
    if (serverError) setServerError('');
  };

  /**
   * Editar o e-mail invalida mensagens sobre o e-mail anterior
   * ("enviamos o link", cadastro concluído, sessão expirada):
   * banner velho afirmando algo de outro endereço confunde.
   */
  const handleEmailChange = (value: string) => {
    setEmail(value);
    clearServerError();
    if (forgotSentMessage) setForgotSentMessage('');
    if (registerDoneMessage) setRegisterDoneMessage('');
    if (notice) setNotice('');
  };

  /** Submit inválido: foco vai ao primeiro campo com erro. */
  const focusFirstInvalid = (ids: string[]) => {
    const id = ids.find((candidate) =>
      document.getElementById(candidate)
    );
    if (id) document.getElementById(id)?.focus();
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setTouched((prev) => ({ ...prev, email: true }));
    setServerError('');
    if (!emailValidation.valid) {
      focusFirstInvalid(['auth-email']);
      return;
    }
    setLoading(true);
    try {
      const res = await lumenApi.forgotPassword(emailValidation.normalized);
      setForgotSentMessage(res.message);
    } catch (err) {
      setServerError(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar o link. Tente novamente.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setTouched((prev) => ({ ...prev, password: true }));
    setServerError('');
    if (!recoveryAccessToken) return;
    if (!passwordValidation.valid || confirmPassword !== password) {
      focusFirstInvalid(
        !passwordValidation.valid
          ? ['auth-password']
          : ['auth-confirm-password']
      );
      return;
    }
    setLoading(true);
    try {
      await lumenApi.resetPassword(recoveryAccessToken, password);
      // Redefiniu a senha: daqui em diante volta direto ao login.
      markHasEntered();
      switchMode('login');
      onPasswordReset?.();
    } catch (err) {
      setServerError(
        err instanceof Error
          ? err.message
          : 'Não foi possível redefinir a senha. Tente novamente.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setTouched({ name: true, email: true, password: true });
    setServerError('');
    if (!emailValidation.valid || !password) {
      focusFirstInvalid(
        !emailValidation.valid ? ['auth-email'] : ['auth-password']
      );
      return;
    }
    setLoading(true);
    try {
      const res = await lumenApi.login(
        emailValidation.normalized,
        password,
        rememberMe
      );
      // Entrou de verdade: próximas aberturas deslogado vão direto
      // ao formulário, sem carrossel.
      markHasEntered();
      onAuthenticated(res.user);
    } catch (err) {
      setServerError(
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir a autenticação.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setTouched({ name: true, email: true, password: true });
    setServerError('');
    if (
      !nameValidation.valid ||
      !emailValidation.valid ||
      !passwordValidation.valid ||
      !acceptedTerms
    ) {
      focusFirstInvalid(
        !nameValidation.valid
          ? ['auth-name']
          : !emailValidation.valid
            ? ['auth-email']
            : !passwordValidation.valid
              ? ['auth-password']
              : ['auth-terms']
      );
      return;
    }
    setLoading(true);
    try {
      // Resposta genérica (e-mail novo ou já cadastrado, sem
      // sessão automática): mostra a mensagem e leva ao login
      // com o e-mail preenchido para entrar/recuperar a senha.
      const res = await lumenApi.register(
        nameValidation.normalized,
        emailValidation.normalized,
        password,
        acceptedTerms
      );
      // Cadastro concluído (resposta genérica, sem sessão): quem
      // voltar deslogado abre direto no login para entrar.
      markHasEntered();
      setMode('login');
      setRegisterDoneMessage(res.message);
      setPassword('');
      setAcceptedTerms(false);
      setShowPassword(false);
      setSubmitted(false);
      setTouched({ name: false, email: false, password: false });
    } catch (err) {
      setServerError(
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir a autenticação.'
      );
    } finally {
      setLoading(false);
    }
  };

  return {
    mode,
    switchMode,
    recoveryAccessToken,
    recoveryError,
    name,
    setName,
    email,
    setEmail,
    handleEmailChange,
    notice,
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    showPassword,
    setShowPassword,
    rememberMe,
    setRememberMe,
    acceptedTerms,
    setAcceptedTerms,
    showTermsError,
    touched,
    setTouched,
    submitted,
    loading,
    serverError,
    clearServerError,
    forgotSentMessage,
    registerDoneMessage,
    showNameError,
    showEmailError,
    showPasswordError,
    showConfirmPasswordError,
    passwordRules,
    /** Nome sai do campo já em Title Case, como sempre. */
    handleNameBlur: () => {
      setTouched((prev) => ({ ...prev, name: true }));
      setName((prev) => formatTitleCaseBR(prev));
    },
    handleEmailBlur: () => {
      setTouched((prev) => ({ ...prev, email: true }));
      setEmail((prev) => prev.trim().toLowerCase());
    },
    handlePasswordBlur: () =>
      setTouched((prev) => ({ ...prev, password: true })),
    handleLoginSubmit,
    handleRegisterSubmit,
    handleForgotSubmit,
    handleResetSubmit,
  };
}

export type AuthFormState = ReturnType<typeof useAuthForm>;
