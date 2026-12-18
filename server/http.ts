import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { resolveClientIp } from './clientIp.ts';
import { isProductionRuntime, lumenDb, verifyPassword } from './db.ts';
import { logNotice } from './logError.ts';
import {
  AuthRateLimiter,
  type AuthRateLimitAction,
} from './rateLimit.ts';
import {
  createSupabaseAdminClient,
  createSupabaseAnonClient,
  getSupabaseRuntimeConfig,
} from './supabaseConfig.ts';
import { PASSWORD_INPUT_MAX_LENGTH } from '../src/utils/authValidation.ts';
import { shouldUseSecureCookie } from './sessionCookie.ts';
import { getSessionSecret } from './sessionSecret.ts';

/*
 * Helpers HTTP compartilhados: sessão/cookie, autenticação, validação,
 * rate limit e utilidades. Estado em memória (rate limit, init do banco)
 * vive aqui em instância única, importado por todas as rotas.
 */

const SESSION_SECRET = getSessionSecret();

/*
 * Tipos de sessão ("Manter conectado" no login):
 * - 'long'  (marcado, padrão): 30 dias, renovação deslizante;
 * - 'short' (desmarcado): 12 horas, renovação deslizante — prazo
 *   curto explícito em vez de cookie de sessão do navegador, que
 *   no PWA do iOS pode sumir ao fechar o app e deslogar no meio
 *   do uso;
 * - 'legacy': tokens emitidos antes desta mudança (7 dias fixos,
 *   sem iat/rem). Continuam válidos e passam a renovar no teto
 *   antigo de 7 dias até o próximo login, quando a escolha do
 *   checkbox vale — ninguém é deslogado nem promovido em silêncio.
 * O tipo viaja DENTRO do payload assinado (rem): o cliente não
 * consegue esticar o prazo adulterando o cookie, e a renovação
 * reemite sempre o mesmo tipo.
 */
export type SessionKind = 'long' | 'short' | 'legacy';

export const SESSION_LIFETIME_MS: Record<SessionKind, number> = {
  long: 30 * 24 * 60 * 60 * 1000,
  short: 12 * 60 * 60 * 1000,
  legacy: 7 * 24 * 60 * 60 * 1000,
};

/*
 * Renovação deslizante: sessão ativa renova quando já passou deste
 * tempo desde a emissão (iat) — 24h nas longas/legadas, metade da
 * validade (6h) na curta. Não é a cada requisição: Set-Cookie só
 * quando a renovação é devida. Quem usa o app ao menos uma vez
 * por janela nunca cai na tela de login por expiração; quem some
 * por mais que o teto do tipo expira normalmente.
 */
const SESSION_RENEW_AFTER_MS: Record<SessionKind, number> = {
  long: 24 * 60 * 60 * 1000,
  short: SESSION_LIFETIME_MS.short / 2,
  legacy: 24 * 60 * 60 * 1000,
};

/** Folga para relógio levemente adiantado entre instâncias. */
const SESSION_CLOCK_SKEW_MS = 5 * 60 * 1000;

interface TokenPayload {
  sub: string;
  email: string;
  exp: number;
  /** Versão de sessão; tokens antigos sem o campo valem como 0. */
  ver?: number;
  /** Emissão (ms). Ausente só nos tokens legados de 7 dias. */
  iat?: number;
  /** "Manter conectado": true = 30 dias, false = 12 horas. */
  rem?: boolean;
}

function sessionKindOf(payload: TokenPayload): SessionKind {
  // Sem rem = legado (original sem iat, ou já renovado com iat):
  // o tipo só nasce da escolha no login.
  if (payload.rem === undefined) return 'legacy';
  return payload.rem ? 'long' : 'short';
}

function buildTokenPayload(
  user: { id: string; email: string },
  ver: number,
  kind: SessionKind,
  now: number
): TokenPayload {
  return {
    sub: user.id,
    email: user.email,
    iat: now,
    exp: now + SESSION_LIFETIME_MS[kind],
    ver,
    // Legado renovado continua legado (sem rem): o teto de 7 dias
    // só muda no próximo login, com a escolha do checkbox.
    ...(kind === 'legacy' ? {} : { rem: kind === 'long' }),
  };
}

/**
 * Emite a sessão SOMENTE no cookie httpOnly. O valor assinado nunca é
 * devolvido no corpo JSON nem exposto ao JavaScript: um XSS não tem
 * credencial reutilizável para ler/exfiltrar (cookie-only).
 *
 * Sem `kind` explícito (reemissão dentro de requisição autenticada:
 * troca de senha/e-mail), preserva o tipo da sessão atual — uma
 * sessão curta nunca vira longa por trocar a senha. O login passa
 * o tipo escolhido no checkbox.
 */
export async function issueSessionCookie(
  req: Request,
  res: Response,
  user: { id: string; email: string },
  kind?: SessionKind
): Promise<void> {
  const ver = await lumenDb.getSessionVersion(user.id);
  const effectiveKind =
    kind ?? (req as AuthenticatedRequest).sessionKind ?? 'long';
  const token = signToken(
    buildTokenPayload(user, ver, effectiveKind, Date.now())
  );
  setSessionCookie(req, res, token, SESSION_LIFETIME_MS[effectiveKind]);
}

function signToken(payload: TokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (encoded === undefined || sig === undefined) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as TokenPayload;
    if (typeof parsed.sub !== 'string' || !parsed.sub) return null;
    if (typeof parsed.email !== 'string' || !parsed.email) return null;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    if (
      parsed.ver !== undefined &&
      (!Number.isInteger(parsed.ver) || parsed.ver < 0)
    ) {
      return null;
    }
    if (parsed.rem !== undefined && typeof parsed.rem !== 'boolean') {
      return null;
    }
    if (parsed.iat !== undefined) {
      // iat íntegro e coerente com o teto do tipo: mesmo um token
      // assinado fora do fluxo normal não estica o prazo além do
      // tipo que carrega.
      if (!Number.isInteger(parsed.iat) || parsed.iat <= 0) return null;
      if (parsed.iat > Date.now() + SESSION_CLOCK_SKEW_MS) return null;
      if (parsed.exp <= parsed.iat) return null;
      const lifetime = SESSION_LIFETIME_MS[sessionKindOf(parsed)];
      if (parsed.exp - parsed.iat > lifetime + SESSION_CLOCK_SKEW_MS) {
        return null;
      }
    } else if (parsed.rem !== undefined) {
      // rem sem iat não é emitido por nenhum caminho: malformado.
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Rotas com parâmetro declaram o formato (ex.: AuthenticatedRequest<{ id: string }>
 * numa rota '/:id'): o Express só casa a rota com o segmento presente, então
 * req.params.id é string garantida — sem assertion nem fallback inventado.
 */
export interface AuthenticatedRequest<
  Params extends Record<string, string> = Record<string, string>,
> extends Request<Params> {
  userId?: string;
  /** Tipo da sessão autenticada (para reemissão preservar o prazo). */
  sessionKind?: SessionKind;
}

const SESSION_COOKIE = 'lumen_session';

function isSecureCookieRequest(req: Request): boolean {
  // Secure forçado em produção, sem depender do proxy detectar HTTPS.
  return shouldUseSecureCookie({
    isProduction: isProductionRuntime(),
    reqSecure: req.secure,
    forwardedProto: req.headers['x-forwarded-proto'],
  });
}

/*
 * Flags do cookie de sessão: httpOnly (JS não lê), SameSite=Lax
 * (não viaja em POST cross-site, mas viaja no clique do link de
 * confirmação/recuperação — Strict quebraria esse retorno logado),
 * Secure forçado em produção. Sem __Host-: ele exige Secure sempre,
 * o que quebraria o dev local em http.
 */
export function sessionCookieOptions(req: Request) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isSecureCookieRequest(req),
    path: '/',
  };
}

function setSessionCookie(
  req: Request,
  res: Response,
  token: string,
  maxAgeMs: number
): void {
  res.cookie(SESSION_COOKIE, token, {
    ...sessionCookieOptions(req),
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE, sessionCookieOptions(req));
}

export function readSessionCookie(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) {
      try {
        return decodeURIComponent(rest.join('='));
      } catch {
        // Cookie malformado (% inválido): sem sessão, não 500/hang.
        return null;
      }
    }
  }
  return null;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  // Cookie-only: Authorization/Bearer NÃO é credencial aceita, mesmo
  // com um valor de sessão válido — só o cookie httpOnly autentica.
  const token = readSessionCookie(req);
  if (!token) {
    res.status(401).json({ error: 'Sessão não autenticada.' });
    return;
  }
  // CSRF guard for cookie-authenticated mutations: the real client always
  // sends this header, which cross-site forms cannot.
  if (
    req.method !== 'GET' &&
    req.headers['x-lumen-client'] !== '1'
  ) {
    res.status(403).json({ error: 'Requisição não autorizada.' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    return;
  }

  try {
    // Uma consulta só (usuário + session_version), sem cache: a versão
    // é conferida em TODA requisição autenticada, então logout/troca
    // de senha/reset revogam o token antigo já na requisição seguinte,
    // em qualquer instância. Erro de banco propaga (fail-closed).
    const state = await lumenDb.findUserSessionState(payload.sub);
    if (!state) {
      res.status(401).json({ error: 'Usuário não encontrado.' });
      return;
    }
    const { user, sessionVersion: currentVersion } = state;
    if ((payload.ver ?? 0) !== currentVersion) {
      res.status(401).json({ error: 'Sessão invalidada. Entre novamente.' });
      return;
    }
    req.userId = user.id;
    req.sessionKind = sessionKindOf(payload);
    maybeRenewSessionCookie(req, res, payload, user, currentVersion);
    next();
  } catch (err) {
    next(err);
  }
}

/*
 * Rotas autenticadas que limpam ou reemitem o cookie por conta
 * própria: renovar antes delas geraria dois Set-Cookie na mesma
 * resposta. A renovação espera a próxima requisição comum.
 */
const SESSION_RENEWAL_SKIP = new Set([
  'POST /api/auth/logout',
  'POST /api/auth/logout-all',
  'POST /api/auth/password',
  'PATCH /api/auth/profile',
  'DELETE /api/auth/profile',
]);

/**
 * Renovação deslizante: sessão válida e ativa há mais que a janela
 * do tipo ganha cookie novo (mesmo tipo, mesma session_version já
 * conferida acima) na resposta desta requisição. Revogação não
 * enfraquece: a versão continua conferida em toda requisição, e
 * logout-all/troca/reset bumpam a versão e derrubam também o
 * cookie renovado. Token legado sem iat renova na primeira
 * requisição (passa a ter iat) e depois segue a janela de 24h.
 */
function maybeRenewSessionCookie(
  req: AuthenticatedRequest,
  res: Response,
  payload: TokenPayload,
  user: { id: string; email: string },
  currentVersion: number
): void {
  if (SESSION_RENEWAL_SKIP.has(`${req.method} ${req.path}`)) return;
  const kind = sessionKindOf(payload);
  const now = Date.now();
  const issuedAt = payload.iat ?? 0;
  if (now - issuedAt < SESSION_RENEW_AFTER_MS[kind]) return;
  const token = signToken(buildTokenPayload(user, currentVersion, kind, now));
  setSessionCookie(req, res, token, SESSION_LIFETIME_MS[kind]);
}

export function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

/** Ação sensível pela rota, para rate limit/audit da reautenticação. */
function reauthActionOf(req: Request): string {
  const route = `${req.method} ${req.path}`;
  switch (route) {
    case 'POST /api/auth/password':
      return 'password_change';
    case 'PATCH /api/auth/profile':
      return 'email_change';
    case 'POST /api/auth/logout-all':
      return 'logout_all';
    case 'DELETE /api/auth/profile':
      return 'account_delete';
    case 'POST /api/data/clear':
      return 'data_clear';
    default:
      return 'reauth';
  }
}

/**
 * Reautenticação para ações destrutivas/irreversíveis (excluir conta,
 * limpar dados, trocar senha/e-mail, sair de todos): sessão ativa
 * não basta — quem pegar um aparelho desbloqueado não apaga tudo sem
 * a senha, e as tentativas são limitadas por usuário+IP (falhas
 * contam, sucessos não) para a sessão roubada não virar oráculo
 * ilimitado de senha. Sem senha = 400; senha errada = 403, nunca 401
 * (o cliente trata 401 como sessão expirada e deslogaria quem só
 * digitou a senha errada; a sessão continua viva); tentativas demais
 * = 429 genérico. Retorna true só quando a senha confere; caso
 * contrário já respondeu.
 */
export async function requireCurrentPassword(
  req: AuthenticatedRequest,
  res: Response,
  missingMessage: string
): Promise<boolean> {
  const action = reauthActionOf(req);
  const currentPassword = (req.body ?? {}).currentPassword;
  if (!isNonEmptyString(currentPassword)) {
    res.status(400).json({ error: missingMessage });
    return false;
  }
  if (await authRateLimiter.isReauthLimited(req.userId!, clientIp(req))) {
    logAuthAudit('rate_limited', req, { userId: req.userId, action });
    sendRateLimited(res);
    return false;
  }
  // Teto de tamanho: senha gigante não gasta scrypt; a resposta é a
  // mesma de senha incorreta (e conta como falha no rate limit).
  const tooLong = currentPassword.length > PASSWORD_INPUT_MAX_LENGTH;
  const stored = tooLong
    ? null
    : await lumenDb.findUserWithHashById(req.userId!);
  if (
    tooLong ||
    !stored ||
    !(await verifyPassword(currentPassword, stored.passwordHash))
  ) {
    const crossed = await authRateLimiter.recordReauthFailure(
      req.userId!,
      clientIp(req)
    );
    logAuthAudit('reauth_failure', req, { userId: req.userId, action });
    if (crossed) {
      logAuthAudit('rate_limited', req, { userId: req.userId, action });
      sendRateLimited(res);
      return false;
    }
    res.status(403).json({
      error: 'Senha atual incorreta. Confira e tente de novo.',
    });
    return false;
  }
  logAuthAudit('reauth_success', req, { userId: req.userId, action });
  return true;
}

export function isValidCents(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && Number.isInteger(val);
}

/** Teto razoável: R$ 100 milhões em centavos. */
const MAX_CENTS = 10_000_000_000;

export function isPositiveCents(val: unknown): val is number {
  return isValidCents(val) && val > 0 && val <= MAX_CENTS;
}

export function isNonNegativeCents(val: unknown): val is number {
  return isValidCents(val) && val >= 0 && val <= MAX_CENTS;
}

export function isBoundedCents(val: unknown): val is number {
  return isValidCents(val) && Math.abs(val) <= MAX_CENTS;
}

/** Data real no formato YYYY-MM-DD (rejeita 2026-02-31, "banana" etc.). */
export function isValidISODate(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

type AsyncRouteHandler<
  Params extends Record<string, string> = Record<string, string>,
> = (
  req: AuthenticatedRequest<Params>,
  res: Response,
  next: NextFunction
) => Promise<void>;

/** Express 4 não captura rejeições async: encaminha para o error handler. */
export function asyncHandler<
  Params extends Record<string, string> = Record<string, string>,
>(handler: AsyncRouteHandler<Params>) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req as AuthenticatedRequest<Params>, res, next).catch(next);
  };
}

/*
 * Rate limit por ação (login/register/forgot/reset/reauth) em três
 * baldes por 15 min — números e justificativa em rateLimit.ts
 * (AuthRateLimiter). Login e reauth contam falhas (sucesso não
 * bloqueia uso legítimo); register/forgot/reset contam tentativas,
 * forgot mais estrito. A contagem é compartilhada entre instâncias
 * via RPC no Supabase (migração 004), com fallback local estrito
 * proporcional se a RPC falhar. As chaves são hasheadas com o
 * segredo de sessão antes de sair do processo.
 */
const authRateLimiter = new AuthRateLimiter({ secret: SESSION_SECRET });

function clientIp(req: Request): string {
  // Headers de IP só são confiáveis atrás da borda da Vercel, que os
  // sobrescreve com o endereço da conexão; fora dela (dev/standalone)
  // qualquer cliente poderia forjá-los para zerar o rate limit, então
  // resolveClientIp ignora os headers e usa o socket. Ver clientIp.ts.
  return resolveClientIp(req, {
    trustVercelHeaders: Boolean(process.env.VERCEL),
  });
}

/**
 * Retorna true se a tentativa deve ser bloqueada (429). Nunca lança.
 * `email` null quando a rota não conhece o e-mail (reset-password):
 * valem os baldes do par e do IP, sem balde global por e-mail.
 */
export async function isAuthRateLimited(
  req: Request,
  email: string | null,
  action: AuthRateLimitAction = 'login'
): Promise<boolean> {
  return authRateLimiter.isLimited(clientIp(req), email, action);
}

/**
 * Registra uma falha de login (senha errada) e retorna true se ela
 * cruzou o teto — a resposta passa a ser 429. Sucesso nunca chama
 * isto, então logins certos não bloqueiam o próximo.
 */
export async function recordAuthFailure(
  req: Request,
  email: string | null
): Promise<boolean> {
  return authRateLimiter.recordFailure(clientIp(req), email, 'login');
}

/* ---------------- Audit log de ações sensíveis ----------------
 * Uma linha JSON estruturada por evento (login sucesso/falha, 429,
 * reauth, troca de senha/e-mail, reset, exclusão, limpar dados,
 * logout-all) no console — é o que a Vercel coleta. IP, e-mail e
 * userId vão SOMENTE como HMAC com o segredo de sessão: dá para
 * correlacionar eventos do mesmo ator sem gravar PII no log.
 */
export function hashAuditIdentifier(value: string): string {
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`lumen-audit-v1:${value.trim().toLowerCase()}`)
    .digest('hex');
}

export function logAuthAudit(
  event: string,
  req: Request,
  opts: { email?: string | null; userId?: string | null; action?: string } = {}
): void {
  try {
    console.log(
      JSON.stringify({
        type: 'lumen_auth_audit',
        event,
        ...(opts.action ? { action: opts.action } : {}),
        at: new Date().toISOString(),
        ipHash: hashAuditIdentifier(clientIp(req)),
        ...(opts.email ? { emailHash: hashAuditIdentifier(opts.email) } : {}),
        ...(opts.userId
          ? { userIdHash: hashAuditIdentifier(opts.userId) }
          : {}),
      })
    );
  } catch {
    // Audit nunca derruba a requisição.
  }
}

/**
 * Só para testes: zera os contadores em memória do rate limit de
 * auth. Sem isto, o teste de password spraying (65 tentativas do
 * 127.0.0.1) estoura o balde por IP do processo e os arquivos de
 * teste que rodarem depois dele recebem 429 — a ordem dos arquivos
 * no `bun test` não é garantida, então a suíte virava loteria.
 * Contadores compartilhados via RPC não são tocados.
 */
export function resetAuthRateLimiterForTests(): void {
  authRateLimiter.resetMemory();
}

/**
 * Mesma mensagem genérica qualquer que seja o balde que bloqueou.
 * Com req/ação, registra o 429 no audit log (identificadores
 * hasheados, sem PII).
 */
export function sendRateLimited(
  res: Response,
  req?: Request,
  action?: string,
  email?: string | null
): void {
  if (req) logAuthAudit('rate_limited', req, { action, email });
  res.status(429).json({
    error: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
  });
}

/**
 * Revoga TODAS as sessões do usuário no Supabase Auth (GoTrue,
 * scope global), best-effort: troca de senha, reset, logout-all e
 * exclusão já revogam a sessão local (session_version), mas sem isto
 * um refresh token do Auth capturado continuaria renovável.
 *
 * A API admin signOut(jwt, 'global') exige um JWT válido DO usuário
 * (não aceita userId): usa o token informado (ex.: o de recovery no
 * reset) ou a sessão persistida do usuário; se o access token
 * estiver vencido, tenta renovar com o refresh token guardado e
 * repete. Falha só loga (sem token no log) — a revogação local já
 * aconteceu e travar a ação por causa do GoTrue seria pior.
 */
export async function signOutSupabaseGlobal(
  userId: string,
  accessToken?: string | null
): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  if (!admin) return false;
  try {
    const stored = accessToken
      ? null
      : await lumenDb.getUserSupabaseSession(userId).catch(() => null);
    const jwt = accessToken ?? stored?.accessToken;
    if (jwt) {
      const { error } = await admin.auth.admin.signOut(jwt, 'global');
      if (!error) return true;
    }
    // Access token vencido/ausente: renova com o refresh guardado.
    const refreshToken = stored?.refreshToken;
    if (refreshToken) {
      const anon = createSupabaseAnonClient();
      if (anon) {
        const { data, error: refreshErr } = await anon.auth.refreshSession({
          refresh_token: refreshToken,
        });
        const freshJwt = data.session?.access_token;
        if (!refreshErr && freshJwt) {
          const { error } = await admin.auth.admin.signOut(freshJwt, 'global');
          if (!error) return true;
        }
      }
    }
    logNotice(
      '[Lumen Auth] signOut global no Supabase não confirmado (best-effort):',
      new Error('sem JWT válido para revogar')
    );
    return false;
  } catch (err) {
    logNotice('[Lumen Auth] signOut global no Supabase falhou (best-effort):', err);
    return false;
  }
}

/**
 * Métodos de autenticação (claim `amr`) de um access token do
 * GoTrue, ou null se o claim não existir/for ilegível. NÃO verifica
 * assinatura — quem valida o token é o próprio Supabase (GET /user);
 * isto só lê o claim de um token já validado para decidir se ele
 * prova posse do e-mail (recovery/otp/magiclink) ou é uma sessão
 * comum de senha/OAuth, que não pode redefinir a senha sem a atual.
 */
export function accessTokenAmrMethods(token: string): string[] | null {
  try {
    const payloadPart = token.split('.')[1];
    if (!payloadPart) return null;
    const payload = JSON.parse(
      Buffer.from(payloadPart, 'base64url').toString('utf8')
    ) as { amr?: unknown };
    if (!Array.isArray(payload.amr)) return null;
    const methods = payload.amr
      .map((entry) =>
        typeof entry === 'string'
          ? entry
          : entry && typeof entry === 'object'
            ? (entry as { method?: unknown }).method
            : null
      )
      .filter((m): m is string => typeof m === 'string')
      .map((m) => m.toLowerCase());
    return methods.length > 0 ? methods : null;
  } catch {
    return null;
  }
}

const EMAIL_PROOF_AMR_METHODS = new Set(['recovery', 'otp', 'magiclink', 'email']);

/**
 * O token prova posse do e-mail (link de recuperação/OTP/magic
 * link)? Claim ausente/ilegível devolve true para não quebrar o
 * fluxo se o GoTrue mudar o formato — mas claim presente SEM método
 * de e-mail (sessão comum de senha/OAuth) devolve false: token de
 * login roubado não redefine senha. O chamador audita o caso
 * "sem claim" para a decisão ser revisável com dado real.
 */
export function isEmailProofAccessToken(token: string): boolean {
  const methods = accessTokenAmrMethods(token);
  if (!methods) return true;
  return methods.some((m) => EMAIL_PROOF_AMR_METHODS.has(m));
}

/* ---------------- Recuperação de senha (Supabase Auth) ---------------- */

const SUPABASE_AUTH_TIMEOUT_MS = 8_000;

/** fetch com timeout para o GoTrue; nunca loga token/senha/corpo. */
export async function supabaseAuthFetch(
  path: string,
  init: RequestInit & { accessToken?: string }
): Promise<globalThis.Response | null> {
  const cfg = getSupabaseRuntimeConfig();
  if (!cfg.url || !cfg.publishableKey) return null;
  const { accessToken, ...rest } = init;
  try {
    return await fetch(`${cfg.url.replace(/\/$/, '')}/auth/v1${path}`, {
      ...rest,
      headers: {
        apikey: cfg.publishableKey,
        Authorization: `Bearer ${accessToken ?? cfg.publishableKey}`,
        'Content-Type': 'application/json',
        ...((rest.headers as Record<string, string>) ?? {}),
      },
      signal: AbortSignal.timeout(SUPABASE_AUTH_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
}

/** Tempo mínimo de resposta (anti-enumeração por timing). */
export async function waitMinimumResponseTime(
  startedAt: number,
  minimumMs = 400
): Promise<void> {
  const elapsed = Date.now() - startedAt;
  if (elapsed < minimumMs) {
    await new Promise((resolve) => setTimeout(resolve, minimumMs - elapsed));
  }
}

export function getTodayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

/**
 * "Hoje" do cliente, limitado a ±1 dia do hoje do servidor.
 *
 * As telas calculam a fatura com o dia civil do aparelho; o servidor
 * (UTC na Vercel) pode estar um dia à frente na virada da noite e
 * cobrar um conjunto diferente do exibido (ex.: parcela datada de
 * amanhã no aparelho já "ocorrida" para o servidor). Aceitar o dia
 * do cliente dentro de ±1 dia alinha exibido == cobrado sem abrir
 * brecha para datar o pagamento longe do presente: fora da janela
 * ou formato inválido, vale o hoje do servidor.
 */
export function resolveClientTodayISO(
  clientToday: unknown,
  serverToday: string = getTodayISO()
): string {
  if (typeof clientToday !== 'string') return serverToday;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clientToday);
  if (!match) return serverToday;
  const [sy = 0, sm = 1, sd = 1] = serverToday.split('-').map(Number);
  const clientMs = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  // Data inexistente (2026-02-30) rola no Date.UTC: confere a volta.
  const roundTrip = new Date(clientMs);
  if (
    roundTrip.getUTCFullYear() !== Number(match[1]) ||
    roundTrip.getUTCMonth() + 1 !== Number(match[2]) ||
    roundTrip.getUTCDate() !== Number(match[3])
  ) {
    return serverToday;
  }
  const diffDays = Math.round((clientMs - Date.UTC(sy, sm - 1, sd)) / 86_400_000);
  return Math.abs(diffDays) <= 1 ? clientToday : serverToday;
}

let dbInitPromise: Promise<void> | null = null;

export async function ensureDbInitialized(): Promise<void> {
  if (!dbInitPromise) {
    dbInitPromise = lumenDb.init().catch((err) => {
      dbInitPromise = null;
      throw err;
    });
  }
  await dbInitPromise;
}

export function isSensitivePublicRequest(reqPath: string): boolean {
  let decoded = reqPath;
  try {
    decoded = decodeURIComponent(reqPath);
  } catch {
    return true;
  }
  const normalized = decoded.replace(/\\/g, '/').toLowerCase();
  if (normalized.includes('..')) return true;

  const segments = normalized.split('/').filter(Boolean);
  if (
    segments.some(
      (seg) =>
        seg.startsWith('.env') ||
        seg === '.git' ||
        seg === '.aistudio' ||
        seg.startsWith('.lumen_server_data') ||
        seg.startsWith('.gitignore')
    )
  ) {
    return true;
  }

  if (
    normalized.startsWith('/@fs/') &&
    (normalized.includes('/server') ||
      normalized.includes('/supabase') ||
      normalized.includes('/api/') ||
      normalized.includes('/package.json') ||
      normalized.includes('/tsconfig.json') ||
      normalized.includes('/vite.config') ||
      normalized.includes('/vercel.json') ||
      normalized.includes('/metadata.json'))
  ) {
    return true;
  }

  if (
    normalized === '/server.ts' ||
    normalized === '/server.js' ||
    normalized === '/server' ||
    normalized.startsWith('/server/') ||
    normalized === '/supabase' ||
    normalized.startsWith('/supabase/') ||
    normalized === '/api/index.ts' ||
    normalized === '/api/index.js' ||
    normalized === '/package.json' ||
    normalized === '/package-lock.json' ||
    normalized === '/bun.lock' ||
    normalized === '/tsconfig.json' ||
    normalized === '/vite.config.ts' ||
    normalized === '/vercel.json' ||
    normalized === '/metadata.json' ||
    normalized.endsWith('.map')
  ) {
    return true;
  }

  return false;
}
