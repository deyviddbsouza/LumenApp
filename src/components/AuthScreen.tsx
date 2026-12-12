import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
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

  return (
    <div className="min-h-screen bg-[#F7F3EE] flex items-center justify-center p-3.5 sm:p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#E6DDD3] bg-white shadow-xl shadow-[#3E1E0C]/10 overflow-hidden">
        {/* Dominant Banking Brown Header */}
        <div className="bg-gradient-to-br from-[#3E1E0C] via-[#522912] to-[#6E3818] px-5 py-5 sm:px-8 sm:py-6 text-white">
          <div className="flex items-center gap-3">
            <svg
              viewBox="0 0 28 28"
              className="h-9 w-9 shrink-0 text-[#F2C88A]"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="14"
                cy="14"
                r="11"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeDasharray="44 12"
              />
              <circle cx="14" cy="14" r="5" fill="currentColor" fillOpacity="0.9" />
            </svg>
            <div>
              <span className="font-display text-2xl font-bold tracking-tight block leading-none">
                Lumen
              </span>
              <span className="text-xs text-[#F2E6DA]/80 mt-1 block">
                Controle financeiro pessoal e conta individual segura
              </span>
            </div>
          </div>
        </div>

        <div className="p-5 sm:p-8">
          {/* Mode Switch */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F3ECE4] border border-[#E6DDD3] mb-6">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                mode === 'login'
                  ? 'bg-[#5C2E14] text-white shadow-xs'
                  : 'text-[#5C4636] hover:text-[#231710]'
              }`}
            >
              Entrar na minha conta
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                mode === 'register'
                  ? 'bg-[#5C2E14] text-white shadow-xs'
                  : 'text-[#5C4636] hover:text-[#231710]'
              }`}
            >
              Criar nova conta
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
                >
                  Seu nome completo
                </label>
                <div className="relative">
                  <User
                    className={`h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                      showNameError ? 'text-rose-500' : 'text-[#8C6D56]'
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
                    className={`w-full rounded-lg border pl-9 pr-3 py-2.5 text-sm text-[#231710] placeholder:text-[#9A8473] focus:outline-none focus:ring-2 transition-colors ${
                      showNameError
                        ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20 focus:border-rose-500'
                        : 'border-[#DDD1C4] bg-[#FAF7F3] focus:ring-[#5C2E14]/35 focus:border-[#5C2E14]'
                    }`}
                  />
                </div>
                {showNameError && (
                  <p className="mt-1.5 flex items-start gap-1.5 text-[11px] font-medium text-rose-700">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{showNameError}</span>
                  </p>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
              >
                E-mail
              </label>
              <div className="relative">
                <Mail
                  className={`h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                    showEmailError ? 'text-rose-500' : 'text-[#8C6D56]'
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
                  className={`w-full rounded-lg border pl-9 pr-3 py-2.5 text-sm text-[#231710] placeholder:text-[#9A8473] focus:outline-none focus:ring-2 transition-colors ${
                    showEmailError
                      ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20 focus:border-rose-500'
                      : 'border-[#DDD1C4] bg-[#FAF7F3] focus:ring-[#5C2E14]/35 focus:border-[#5C2E14]'
                  }`}
                />
              </div>
              {showEmailError && (
                <p className="mt-1.5 flex items-start gap-1.5 text-[11px] font-medium text-rose-700">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{showEmailError}</span>
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
              >
                Senha
              </label>
              <div className="relative">
                <Lock
                  className={`h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                    showPasswordError ? 'text-rose-500' : 'text-[#8C6D56]'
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
                  className={`w-full rounded-lg border pl-9 pr-10 py-2.5 text-sm text-[#231710] placeholder:text-[#9A8473] focus:outline-none focus:ring-2 transition-colors ${
                    showPasswordError
                      ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20 focus:border-rose-500'
                      : 'border-[#DDD1C4] bg-[#FAF7F3] focus:ring-[#5C2E14]/35 focus:border-[#5C2E14]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#8C6D56] hover:text-[#5C2E14] cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              {showPasswordError && (
                <p className="mt-1.5 flex items-start gap-1.5 text-[11px] font-medium text-rose-700">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{showPasswordError}</span>
                </p>
              )}

              {mode === 'register' && (
                <div className="mt-2.5 rounded-xl border border-[#EAE0D5] bg-[#FAF7F3] p-3">
                  <p className="text-[11px] font-semibold text-[#5C4636] mb-2">
                    Requisitos de segurança da senha:
                  </p>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {passwordRules.map((rule) => {
                      const showFail = (touched.password || submitted) && !rule.met;
                      return (
                        <li
                          key={rule.key}
                          className={`flex items-center gap-1.5 text-[11px] font-medium ${
                            rule.met
                              ? 'text-emerald-700'
                              : showFail
                              ? 'text-rose-700'
                              : 'text-[#7A5E4B]'
                          }`}
                        >
                          <span
                            className={`h-3.5 w-3.5 rounded-full flex items-center justify-center shrink-0 ${
                              rule.met
                                ? 'bg-emerald-600 text-white'
                                : showFail
                                ? 'bg-rose-100 text-rose-600 border border-rose-300'
                                : 'bg-[#EFE7DE] border border-[#D8CBBF]'
                            }`}
                          >
                            {rule.met && <Check className="h-2.5 w-2.5" aria-hidden="true" />}
                          </span>
                          <span>{rule.label}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>

            {serverError && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {serverError}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] rounded-lg bg-[#5C2E14] hover:bg-[#46220D] active:scale-[0.99] disabled:opacity-50 py-2.5 text-sm font-semibold text-white transition-all shadow-sm cursor-pointer"
            >
              {loading
                ? 'Processando...'
                : mode === 'register'
                ? 'Criar minha conta privada'
                : 'Acessar minhas finanças'}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#EFE7DE] flex items-start gap-2.5 text-xs text-[#6B5444] leading-relaxed">
            <ShieldCheck className="h-4 w-4 text-[#5C2E14] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Cada usuário possui ambiente financeiro privado e isolado. Seus dados nunca são compartilhados com terceiros.
            </span>
          </div>

          <PWAInstallButton variant="auth" />
        </div>
      </div>
    </div>
  );
};
