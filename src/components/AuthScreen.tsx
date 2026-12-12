import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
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

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
    touched.email || submitted
      ? mode === 'register'
        ? emailValidation.error
        : !email.trim()
        ? 'Informe seu e-mail.'
        : emailValidation.error
      : null;

  const showPasswordError =
    touched.password || submitted
      ? mode === 'register'
        ? passwordValidation.error
        : !password
        ? 'Informe sua senha.'
        : null
      : null;

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setServerError('');
    setSubmitted(false);
    setTouched({ name: false, email: false, password: false });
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
      const res =
        mode === 'register'
          ? await lumenApi.register(
              nameValidation.normalized,
              emailValidation.normalized,
              password
            )
          : await lumenApi.login(emailValidation.normalized, password);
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
    `w-full rounded-xl border py-3 pl-11 pr-4 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:ring-2 ${
      hasError
        ? 'border-rose-300 bg-rose-50 focus:border-rose-400 focus:ring-rose-500/10'
        : 'border-slate-200 bg-white hover:border-slate-300 focus:border-amber-400 focus:ring-amber-400/15'
    }`;

  const fieldError = (message: string | null) =>
    message ? (
      <p className="mt-2 flex items-start gap-1.5 text-[11px] font-medium text-rose-600">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </p>
    ) : null;

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#F7F7F4] px-4 py-10 text-slate-950">
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_45%_at_50%_-5%,rgba(251,191,36,0.16),transparent),radial-gradient(ellipse_50%_40%_at_50%_110%,rgba(34,211,238,0.08),transparent)]"
        aria-hidden="true"
      />

      <section className="relative w-full max-w-[420px]">
        <div className="mb-10 flex flex-col items-center text-center">
          <svg
            viewBox="0 0 28 28"
            className="h-11 w-11 text-amber-500"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="14"
              cy="14"
              r="11"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeDasharray="44 12"
            />
            <circle cx="14" cy="14" r="4.5" fill="currentColor" />
          </svg>
          <span className="font-display mt-4 text-2xl font-bold tracking-tight">
            Lumen
          </span>
          <span className="mt-1 text-sm text-slate-500">
            Suas finanças, em um só lugar.
          </span>
        </div>

        <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xl shadow-slate-900/[0.06] sm:p-8">
          <h1 className="font-display text-xl font-bold tracking-tight">
            {mode === 'login' ? 'Bem-vindo de volta' : 'Crie sua conta'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            {mode === 'login'
              ? 'Entre para continuar.'
              : 'Leva menos de um minuto.'}
          </p>

          <div className="mt-7 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => switchMode('login')}
              aria-pressed={mode === 'login'}
              className={`min-h-10 cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                mode === 'login'
                  ? 'bg-slate-950 text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-950'
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              aria-pressed={mode === 'register'}
              className={`min-h-10 cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                mode === 'register'
                  ? 'bg-slate-950 text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-950'
              }`}
            >
              Criar conta
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="mb-2 block text-xs font-semibold text-slate-700"
                >
                  Nome completo
                </label>
                <div className="group relative">
                  <User
                    className={`pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 ${
                      showNameError ? 'text-rose-600' : 'text-slate-400 group-focus-within:text-amber-500'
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

            <div>
              <label
                htmlFor="auth-email"
                className="mb-2 block text-xs font-semibold text-slate-700"
              >
                E-mail
              </label>
              <div className="group relative">
                <Mail
                  className={`pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 ${
                    showEmailError ? 'text-rose-600' : 'text-slate-400 group-focus-within:text-amber-500'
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

            <div>
              <label
                htmlFor="auth-password"
                className="mb-2 block text-xs font-semibold text-slate-700"
              >
                Senha
              </label>
              <div className="group relative">
                <Lock
                  className={`pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 ${
                    showPasswordError ? 'text-rose-600' : 'text-slate-400 group-focus-within:text-amber-500'
                  }`}
                  aria-hidden="true"
                />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (serverError) setServerError('');
                  }}
                  onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
                  placeholder={
                    mode === 'register' ? 'Mínimo de 8 caracteres' : 'Digite sua senha'
                  }
                  aria-invalid={Boolean(showPasswordError)}
                  className={`${inputClassName(showPasswordError)} pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:text-slate-700"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {fieldError(showPasswordError)}

              {mode === 'register' && (
                <ul className="mt-3 space-y-1.5">
                  {passwordRules.map((rule) => {
                    const showFail = (touched.password || submitted) && !rule.met;
                    return (
                      <li
                        key={rule.key}
                        className={`flex items-center gap-2 text-[11px] ${
                          rule.met
                            ? 'text-emerald-600'
                            : showFail
                            ? 'text-rose-600'
                             : 'text-slate-500'
                        }`}
                      >
                        <span
                          className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                            rule.met
                              ? 'border-emerald-500/50 bg-emerald-50'
                              : showFail
                              ? 'border-rose-400/60'
                              : 'border-slate-300'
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
            </div>

            {serverError && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{serverError}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-300 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Processando...
                </>
              ) : mode === 'register' ? (
                'Criar conta'
              ) : (
                'Entrar'
              )}
            </button>
          </form>

          <PWAInstallButton variant="auth" />
        </div>

        <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-[11px] text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Ambiente privado e isolado. Seus dados não são compartilhados.
        </p>
      </section>
    </main>
  );
};
