import { Button, IconButton } from './ui/Button';
import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  ShieldCheck,
  User,
} from 'lucide-react';
import { lumenApi, type AuthUser } from '../data/apiClient';
import {
  getPasswordChecks,
  validateEmail,
  validateFullName,
  validatePassword,
} from '../utils/authValidation';
import { formatTitleCaseBR } from '../utils/formatters';
import { PWAInstallButton } from './PWAInstallButton';
import { EntryScreen, WelcomeScreen } from './WelcomeScreen';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser) => void;
  /** Token de recovery vindo do link do e-mail (#access_token&type=recovery). */
  recoveryAccessToken?: string | null;
  /** Link de recuperação inválido/expirado detectado ao abrir o app. */
  recoveryError?: string | null;
  onPasswordReset?: () => void;
}

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onAuthenticated,
  recoveryAccessToken = null,
  recoveryError = null,
  onPasswordReset,
}) => {
  const [mode, setMode] = useState<AuthMode>(
    recoveryAccessToken || recoveryError ? 'reset' : 'login'
  );
  // Boas-vindas -> (Bem-vindo de volta) -> formulário. Link de
  // recuperação pula direto pro formulário, como antes.
  const [step, setStep] = useState<'welcome' | 'entry' | 'form'>(
    recoveryAccessToken || recoveryError ? 'form' : 'welcome'
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [forgotSentMessage, setForgotSentMessage] = useState('');
  const [registerDoneMessage, setRegisterDoneMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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

  const showNameError =
    mode === 'register' && (touched.name || submitted) ? nameValidation.error : null;

  const showEmailError =
    mode !== 'reset' && (touched.email || submitted)
      ? mode === 'register' || mode === 'forgot'
        ? emailValidation.error
        : !email.trim()
        ? 'Informe seu e-mail.'
        : emailValidation.error
      : null;

  const showPasswordError =
    mode !== 'forgot' && (touched.password || submitted)
      ? mode === 'register' || mode === 'reset'
        ? passwordValidation.error
        : !password
        ? 'Informe sua senha.'
        : null
      : null;

  const showConfirmPasswordError =
    mode === 'reset' && submitted && confirmPassword !== password
      ? 'As senhas não conferem.'
      : null;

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
    setTouched({ name: false, email: false, password: false });
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setTouched((prev) => ({ ...prev, email: true }));
    setServerError('');
    if (!emailValidation.valid) return;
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
    if (!passwordValidation.valid || confirmPassword !== password) return;
    setLoading(true);
    try {
      await lumenApi.resetPassword(recoveryAccessToken, password);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setTouched({ name: true, email: true, password: true });
    setServerError('');

    if (mode === 'register') {
      if (
        !nameValidation.valid ||
        !emailValidation.valid ||
        !passwordValidation.valid
      ) {
        return;
      }
    } else {
      if (!emailValidation.valid || !password) {
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'register') {
        // Resposta genérica (e-mail novo ou já cadastrado, sem
        // sessão automática): mostra a mensagem e leva ao login
        // com o e-mail preenchido para entrar/recuperar a senha.
        const res = await lumenApi.register(
          nameValidation.normalized,
          emailValidation.normalized,
          password
        );
        setMode('login');
        setRegisterDoneMessage(res.message);
        setPassword('');
        setShowPassword(false);
        setSubmitted(false);
        setTouched({ name: false, email: false, password: false });
        return;
      }
      const res = await lumenApi.login(emailValidation.normalized, password);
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

  const inputClassName = (hasError: string | null) =>
    `w-full rounded-control border py-3 pl-11 pr-4 text-sm text-ink-deep outline-none transition-colors placeholder:text-ink-placeholder-soft focus:ring-2 ${
      hasError
        ? 'border-danger-border-strong bg-danger-tint focus:border-danger-border-bright focus:ring-danger-bright/10'
        : 'border-border-soft bg-card hover:border-border-strong-soft-hover focus:border-accent-border focus:ring-accent-ring-soft'
    }`;

  const fieldError = (message: string | null) =>
    message ? (
      <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-danger-text-bright">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </p>
    ) : null;

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-surface px-4 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-[calc(env(safe-area-inset-bottom)+2.5rem)] text-ink-max">
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_45%_at_50%_-5%,rgba(251,191,36,0.18),transparent),radial-gradient(ellipse_50%_40%_at_50%_110%,rgba(245,158,11,0.10),transparent)]"
        aria-hidden="true"
      />

      {/* Finance motion backdrop: animated chart, bars and floating cards */}
      {step === 'form' && (
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        aria-hidden="true"
      >
        <svg
          className="absolute bottom-0 left-1/2 h-[46vh] w-[160%] max-w-none -translate-x-1/2 opacity-70"
          viewBox="0 0 1200 420"
          preserveAspectRatio="none"
          fill="none"
        >
          <defs>
            <linearGradient id="lumen-chart-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M0 360 L140 320 L280 345 L420 260 L560 290 L700 200 L840 235 L980 140 L1120 175 L1200 110 L1200 420 L0 420 Z"
            fill="url(#lumen-chart-fill)"
          />
          <path
            className="animate-chart-draw"
            d="M0 360 L140 320 L280 345 L420 260 L560 290 L700 200 L840 235 L980 140 L1120 175 L1200 110"
            stroke="#F59E0B"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M0 395 L180 375 L360 388 L540 340 L720 355 L900 300 L1080 318 L1200 275"
            stroke="#0F172A"
            strokeOpacity="0.14"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>

        <div className="animate-float absolute left-[6%] top-[16%] hidden sm:block rounded-card bg-card/80 backdrop-blur px-4 py-3 shadow-float shadow-elevation/5 [--tilt:-4deg]">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            Saldo
          </p>
          <p className="font-numbers text-base font-bold text-ink">R$ 2.130,78</p>
          <p className="text-xs font-semibold text-success-text">
            ▲ <span className="font-numbers">12%</span> este mês
          </p>
        </div>

        <div className="animate-float-slow absolute right-[6%] top-[22%] hidden sm:flex items-end gap-1.5 rounded-card bg-card/80 backdrop-blur px-4 py-3 shadow-float shadow-elevation/5 [--tilt:3deg]">
          {[26, 40, 32, 52, 44, 64].map((h, i) => (
            <span
              key={i}
              className={`animate-bar-grow w-2.5 rounded-full ${
                i === 5 ? 'bg-accent' : 'bg-track-strong'
              }`}
              style={{ height: `${h}px`, animationDelay: `${i * 0.35}s` }}
            />
          ))}
        </div>

        <div className="animate-float absolute right-[10%] bottom-[18%] hidden lg:block rounded-full bg-primary px-4 py-2 shadow-float shadow-elevation/20 [--tilt:2deg]">
          <p className="text-xs font-bold text-on-solid">
            <span className="font-numbers text-accent">+ R$ 5.400</span> salário
          </p>
        </div>

        <div className="animate-float-slow absolute left-[9%] bottom-[24%] hidden lg:flex h-14 w-14 items-center justify-center rounded-full bg-accent shadow-float shadow-accent-strong/30 [--tilt:-6deg]">
          <span className="font-numbers text-lg font-black text-ink-max">R$</span>
        </div>
      </div>
      )}

      {step === 'welcome' ? (
        <WelcomeScreen
          onRegister={() => {
            switchMode('register');
            setStep('form');
          }}
          onLogin={() => setStep('entry')}
        />
      ) : step === 'entry' ? (
        <EntryScreen
          onEmail={() => {
            switchMode('login');
            setStep('form');
          }}
          onRegister={() => {
            switchMode('register');
            setStep('form');
          }}
          onBack={() => setStep('welcome')}
        />
      ) : (
      <section className="relative w-full max-w-[420px]">
        {mode !== 'reset' && (
        <IconButton
          type="button"
          onClick={() => setStep('welcome')}
          aria-label="Voltar para as boas-vindas"
          className="absolute -top-2 left-0 flex border border-border-soft bg-card text-ink-secondary-soft shadow-sm hover:text-ink-max-hover"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </IconButton>
        )}
        <div className="mb-10 flex flex-col items-center text-center">
          <svg
            viewBox="0 0 28 28"
            className="h-11 w-11 text-accent-text-bright"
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
          <span className="font-display mt-4 text-2xl font-bold tracking-tight">
            Lumen
          </span>
          <span className="mt-1 text-sm text-ink-muted-soft">
            Suas finanças, em um só lugar.
          </span>
        </div>

        <div className="rounded-panel border border-border-soft-faded bg-card p-card-lg shadow-raised shadow-elevation/[0.06] sm:p-card-2xl">
          <h1 className="font-display text-xl font-bold tracking-tight">
            {mode === 'login'
              ? 'Bem-vindo de volta'
              : mode === 'register'
              ? 'Crie sua conta'
              : mode === 'forgot'
              ? 'Esqueci minha senha'
              : 'Definir nova senha'}
          </h1>
          <p className="mt-1.5 text-sm text-ink-faint-soft">
            {mode === 'login'
              ? 'Entre para continuar.'
              : mode === 'register'
              ? 'Leva menos de um minuto.'
              : mode === 'forgot'
              ? 'Informe seu e-mail e enviamos um link seguro para redefinir a senha.'
              : 'Escolha uma nova senha para a sua conta.'}
          </p>

          {(mode === 'login' || mode === 'register') && (
          <div className="mt-7 grid grid-cols-2 rounded-control bg-surface-soft-muted p-1">
            <button
              type="button"
              onClick={() => switchMode('login')}
              aria-pressed={mode === 'login'}
              className={`min-h-10 cursor-pointer rounded-chip px-3 py-2 text-sm font-semibold transition-colors ${
                mode === 'login'
                  ? 'bg-primary-max text-on-solid shadow-sm'
                  : 'text-ink-muted-soft hover:text-ink-max-hover'
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              aria-pressed={mode === 'register'}
              className={`min-h-10 cursor-pointer rounded-chip px-3 py-2 text-sm font-semibold transition-colors ${
                mode === 'register'
                  ? 'bg-primary-max text-on-solid shadow-sm'
                  : 'text-ink-muted-soft hover:text-ink-max-hover'
              }`}
            >
              Criar conta
            </button>
          </div>
          )}

          <form
            onSubmit={
              mode === 'forgot'
                ? handleForgotSubmit
                : mode === 'reset'
                ? handleResetSubmit
                : handleSubmit
            }
            noValidate
            className="mt-6 space-y-4"
          >
            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="mb-2 block text-xs font-semibold text-ink-secondary-soft"
                >
                  Nome completo
                </label>
                <div className="group relative">
                  <User
                    className={`pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 ${
                      showNameError ? 'text-danger-text-bright' : 'text-ink-faint-soft group-focus-within:text-accent-text'
                    }`}
                    aria-hidden="true"
                  />
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (serverError) setServerError('');
                    }}
                    onBlur={() => {
                      setTouched((prev) => ({ ...prev, name: true }));
                      setName((prev) => formatTitleCaseBR(prev));
                    }}
                    placeholder="Ex: Maria Silva"
                    aria-invalid={Boolean(showNameError)}
                    className={inputClassName(showNameError)}
                  />
                </div>
                {fieldError(showNameError)}
              </div>
            )}

            {mode !== 'reset' && (
            <div>
              <label
                htmlFor="auth-email"
                className="mb-2 block text-xs font-semibold text-ink-secondary-soft"
              >
                E-mail
              </label>
              <div className="group relative">
                <Mail
                  className={`pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 ${
                    showEmailError ? 'text-danger-text-bright' : 'text-ink-faint-soft group-focus-within:text-accent-text'
                  }`}
                  aria-hidden="true"
                />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (serverError) setServerError('');
                  }}
                  onBlur={() => {
                    setTouched((prev) => ({ ...prev, email: true }));
                    setEmail((prev) => prev.trim().toLowerCase());
                  }}
                  placeholder="voce@exemplo.com"
                  aria-invalid={Boolean(showEmailError)}
                  className={inputClassName(showEmailError)}
                />
              </div>
              {fieldError(showEmailError)}
            </div>
            )}

            {mode !== 'forgot' && (
            <div>
              <label
                htmlFor="auth-password"
                className="mb-2 block text-xs font-semibold text-ink-secondary-soft"
              >
                {mode === 'reset' ? 'Nova senha' : 'Senha'}
              </label>
              <div className="group relative">
                <Lock
                  className={`pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 ${
                    showPasswordError ? 'text-danger-text-bright' : 'text-ink-faint-soft group-focus-within:text-accent-text'
                  }`}
                  aria-hidden="true"
                />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={
                    mode === 'register' || mode === 'reset'
                      ? 'new-password'
                      : 'current-password'
                  }
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (serverError) setServerError('');
                  }}
                  onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
                  placeholder={
                    mode === 'register' || mode === 'reset'
                      ? 'Mínimo de 8 caracteres'
                      : 'Digite sua senha'
                  }
                  aria-invalid={Boolean(showPasswordError)}
                  className={`${inputClassName(showPasswordError)} pr-12`}
                />
                <IconButton shape="rounded"
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-faint-soft hover:text-ink-secondary-hover"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </IconButton>
              </div>
              {fieldError(showPasswordError)}

              {(mode === 'register' || mode === 'reset') && (
                <ul className="mt-3 space-y-1.5">
                  {passwordRules.map((rule) => {
                    const showFail = (touched.password || submitted) && !rule.met;
                    return (
                      <li
                        key={rule.key}
                        className={`flex items-center gap-2 text-xs ${
                          rule.met
                            ? 'text-success-text-bright'
                            : showFail
                            ? 'text-danger-text-bright'
                             : 'text-ink-muted-soft'
                        }`}
                      >
                        <span
                          className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                            rule.met
                              ? 'border-success-bright/50 bg-success-tint'
                              : showFail
                              ? 'border-danger-border-bright/60'
                              : 'border-border-strong-soft'
                          }`}
                        >
                          {rule.met && <Check className="h-2 w-2" aria-hidden="true" />}
                        </span>
                        <span>{rule.label}</span>
                      </li>
                    );
                  })}
                </ul>
              )}

              {mode === 'login' && (
                <div className="mt-2 text-right">
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="cursor-pointer text-xs font-semibold text-ink-faint-soft transition-colors hover:text-accent-text-hover-soft"
                  >
                    Esqueci minha senha
                  </button>
                </div>
              )}
            </div>
            )}

            {mode === 'reset' && recoveryAccessToken && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="mb-2 block text-xs font-semibold text-ink-secondary-soft"
                >
                  Confirmar nova senha
                </label>
                <div className="group relative">
                  <Lock
                    className={`pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 ${
                      showConfirmPasswordError
                        ? 'text-danger-text-bright'
                        : 'text-ink-faint-soft group-focus-within:text-accent-text'
                    }`}
                    aria-hidden="true"
                  />
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (serverError) setServerError('');
                    }}
                    placeholder="Repita a nova senha"
                    aria-invalid={Boolean(showConfirmPasswordError)}
                    className={inputClassName(showConfirmPasswordError)}
                  />
                </div>
                {fieldError(showConfirmPasswordError)}
              </div>
            )}

            {mode === 'reset' && recoveryError && !recoveryAccessToken && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-control border border-danger-border bg-danger-tint px-4 py-3 text-xs font-medium text-danger-text"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{recoveryError}</span>
              </p>
            )}

            {mode === 'forgot' && forgotSentMessage && (
              <p
                role="status"
                className="flex items-start gap-2 rounded-control border border-success-border bg-success-tint px-4 py-3 text-xs font-medium text-success-text-strong"
              >
                <MailCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{forgotSentMessage}</span>
              </p>
            )}

            {mode === 'login' && registerDoneMessage && (
              <p
                role="status"
                className="flex items-start gap-2 rounded-control border border-success-border bg-success-tint px-4 py-3 text-xs font-medium text-success-text-strong"
              >
                <MailCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{registerDoneMessage}</span>
              </p>
            )}

            {serverError && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-control border border-danger-border bg-danger-tint px-4 py-3 text-xs font-medium text-danger-text"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{serverError}</span>
              </p>
            )}

            {!(mode === 'reset' && !recoveryAccessToken) && (
            <Button size="md" shape="control"
              type="submit"
              disabled={loading}
              className="flex w-full active:scale-[0.99]"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Processando...
                </>
              ) : mode === 'register' ? (
                'Criar conta'
              ) : mode === 'forgot' ? (
                'Enviar link de redefinição'
              ) : mode === 'reset' ? (
                'Redefinir senha'
              ) : (
                'Entrar'
              )}
            </Button>
            )}

            {(mode === 'forgot' || mode === 'reset') && (
              <button
                type="button"
                onClick={() =>
                  switchMode(
                    mode === 'reset' && !recoveryAccessToken
                      ? 'forgot'
                      : 'login'
                  )
                }
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 text-xs font-semibold text-ink-faint-soft transition-colors hover:text-ink-max-hover"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                {mode === 'reset' && !recoveryAccessToken
                  ? 'Solicitar um novo link'
                  : 'Voltar para entrar'}
              </button>
            )}
          </form>

          <PWAInstallButton variant="auth" />
        </div>

        <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs text-ink-muted-soft">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Ambiente privado e isolado. Seus dados não são compartilhados.
        </p>
      </section>
      )}
    </main>
  );
};
