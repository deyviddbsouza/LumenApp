/**
 * Recuperação de senha via Supabase Auth.
 *
 * O link do e-mail volta para o app com os tokens no fragmento da URL
 * (#access_token=...&type=recovery). Este módulo concentra o parsing desse
 * fragmento, a allowlist de origens para o redirect e as mensagens
 * genéricas — tudo testável sem rede e compartilhado entre front e servidor.
 */

/** Resposta única do "esqueci minha senha": nunca revela se o e-mail existe. */
export const FORGOT_PASSWORD_GENERIC_MESSAGE =
  'Se o e-mail estiver cadastrado, enviamos um link para redefinir a senha. Verifique sua caixa de entrada e o spam.';

export const RESET_LINK_INVALID_MESSAGE =
  'Este link de redefinição é inválido ou expirou. Solicite um novo link em "Esqueci minha senha".';

export const PRODUCTION_APP_ORIGIN = 'https://lumen-app-pied.vercel.app';

/**
 * Origens para onde o link de recuperação pode apontar. O cliente nunca
 * escolhe o redirect livremente: só origens conhecidas do próprio app
 * (produção, aliases da Vercel e dev local) são aceitas.
 */
export const ALLOWED_APP_ORIGINS: readonly string[] = [
  PRODUCTION_APP_ORIGIN,
  'https://lumen-app-deyviddbsouza01-1819.vercel.app',
  'https://lumen-app-git-main-deyviddbsouza01-1819.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
];

/**
 * Resolve a URL de retorno do e-mail de recuperação a partir do header
 * Origin da requisição, validado contra a allowlist. Qualquer origem
 * desconhecida/ausente cai para a produção.
 */
export function resolvePasswordResetRedirectUrl(
  originHeader: string | undefined | null
): string {
  if (originHeader) {
    try {
      const origin = new URL(originHeader).origin;
      if (ALLOWED_APP_ORIGINS.includes(origin)) {
        return `${origin}/`;
      }
    } catch {
      // Origin malformado: usa produção.
    }
  }
  return `${PRODUCTION_APP_ORIGIN}/`;
}

export type RecoveryFragment =
  | { kind: 'recovery'; accessToken: string }
  | { kind: 'error'; message: string };

/**
 * Interpreta o fragmento da URL ao abrir o app.
 * Retorna null quando não é um retorno de recuperação de senha
 * (ex.: fragmento vazio, âncora comum ou outro tipo de token).
 */
export function parseRecoveryFragment(
  hash: string | undefined | null
): RecoveryFragment | null {
  if (!hash) return null;
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return null;

  const params = new URLSearchParams(raw);

  // Link expirado/inválido: o Supabase volta com #error=...&error_code=...
  const error = params.get('error');
  const errorCode = params.get('error_code');
  if (error || errorCode) {
    // Só tratamos como retorno de recuperação se houver sinal disso;
    // erros genéricos de OAuth não devem sequestrar a tela inicial.
    const description = params.get('error_description') ?? '';
    const looksLikeRecovery =
      errorCode === 'otp_expired' ||
      /recovery|password/i.test(description) ||
      params.get('type') === 'recovery';
    if (looksLikeRecovery) {
      return { kind: 'error', message: RESET_LINK_INVALID_MESSAGE };
    }
    return null;
  }

  if (params.get('type') !== 'recovery') return null;

  const accessToken = params.get('access_token')?.trim() ?? '';
  if (!isPlausibleAccessToken(accessToken)) {
    return { kind: 'error', message: RESET_LINK_INVALID_MESSAGE };
  }
  return { kind: 'recovery', accessToken };
}

/** Checagem de formato (JWT de 3 partes) antes de gastar uma chamada de rede. */
export function isPlausibleAccessToken(token: unknown): token is string {
  if (typeof token !== 'string') return false;
  const trimmed = token.trim();
  if (trimmed.length < 20 || trimmed.length > 4096) return false;
  const parts = trimmed.split('.');
  return (
    parts.length === 3 &&
    parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))
  );
}
