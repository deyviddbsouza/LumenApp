/**
 * Confirmação de e-mail via Supabase Auth.
 *
 * No cadastro, o link do e-mail volta para o app em
 * `/?confirmed=1#access_token=...&type=signup` (sucesso) ou
 * `/?confirmed=1#error=access_denied&error_code=otp_expired...`
 * (link expirado/inválido). O marcador `confirmed=1` na query é o que
 * distingue um retorno de confirmação de outros erros de auth — mas,
 * sozinho, ele não prova nada: a tela de sucesso exige
 * `type=signup` + access_token plausível no fragmento.
 *
 * Compartilhado entre front (parse do retorno) e servidor (redirect
 * do signUp), reaproveitando a allowlist de origens do recovery.
 */
import {
  isPlausibleAccessToken,
  resolvePasswordResetRedirectUrl,
} from './passwordRecovery.ts';

export const CONFIRMATION_LINK_INVALID_MESSAGE =
  'Este link de confirmação é inválido ou expirou. Solicite um novo e-mail de confirmação e tente de novo.';

/**
 * URL de retorno do e-mail de confirmação a partir do header Origin,
 * validado contra a mesma allowlist do recovery (origem desconhecida
 * ou ausente cai para produção, sem open redirect).
 */
export function resolveEmailConfirmationRedirectUrl(
  originHeader: string | undefined | null
): string {
  return `${resolvePasswordResetRedirectUrl(originHeader)}?confirmed=1`;
}

export type EmailConfirmationReturn =
  | { kind: 'confirmed' }
  | { kind: 'error'; message: string };

/**
 * Interpreta o retorno do link de confirmação de e-mail.
 * Retorna null quando não é um retorno de confirmação — inclusive
 * recovery (`type=recovery` é do parseRecoveryFragment, intocado) e
 * `?confirmed=1` forjado sem token (não mostra tela nenhuma).
 */
export function parseEmailConfirmationReturn(
  hash: string | undefined | null,
  search: string | undefined | null
): EmailConfirmationReturn | null {
  const rawHash = hash?.startsWith('#') ? hash.slice(1) : (hash ?? '');
  const hashParams = new URLSearchParams(rawHash);
  const rawSearch = search?.startsWith('?') ? search.slice(1) : (search ?? '');
  const searchParams = new URLSearchParams(rawSearch);

  const type = hashParams.get('type') ?? searchParams.get('type');
  // Recovery tem tela própria; nunca sequestrar esse retorno.
  if (type === 'recovery') return null;

  const hasConfirmationMarker = searchParams.get('confirmed') === '1';
  const isSignupReturn = type === 'signup';

  // Link expirado/inválido: erro no fragmento (ou, em alguns fluxos,
  // na query). Só é retorno de confirmação se houver sinal disso —
  // o marcador confirmed=1 do nosso redirect ou type=signup.
  const error =
    hashParams.get('error') ??
    hashParams.get('error_code') ??
    searchParams.get('error') ??
    searchParams.get('error_code');
  if (error) {
    if (hasConfirmationMarker || isSignupReturn) {
      return { kind: 'error', message: CONFIRMATION_LINK_INVALID_MESSAGE };
    }
    return null;
  }

  if (!isSignupReturn) return null;

  const accessToken = hashParams.get('access_token')?.trim() ?? '';
  if (!isPlausibleAccessToken(accessToken)) {
    return { kind: 'error', message: CONFIRMATION_LINK_INVALID_MESSAGE };
  }
  return { kind: 'confirmed' };
}
