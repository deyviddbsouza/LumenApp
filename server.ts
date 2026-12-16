import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { pathToFileURL } from 'url';
import {
  DbHttpError,
  hashPassword,
  isProductionRuntime,
  lumenDb,
  toUserMetadataPayload,
  verifyPassword,
  type UserProfile,
} from './server/db.ts';
import {
  createSupabaseAnonClient,
  getSupabaseRuntimeConfig,
} from './server/supabaseConfig.ts';
import type {
  Account,
  Budget,
  CreditCard,
  Goal,
  Subscription,
  Transaction,
} from './src/types/lumen.ts';
import {
  validateEmail,
  validateFullName,
  validatePassword,
} from './src/utils/authValidation.ts';
import {
  FORGOT_PASSWORD_GENERIC_MESSAGE,
  isPlausibleAccessToken,
  RESET_LINK_INVALID_MESSAGE,
  resolvePasswordResetRedirectUrl,
} from './src/utils/passwordRecovery.ts';
import { resolveEmailConfirmationRedirectUrl } from './src/utils/emailConfirmation.ts';
import { logError, logNotice } from './server/logError.ts';
import { shouldUseSecureCookie } from './server/sessionCookie.ts';

const PORT = Number(process.env.PORT) || 3000;

function resolveSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) {
    if (isProductionRuntime() && explicit.length < 32) {
      throw new Error(
        'SESSION_SECRET muito curto para produção (mínimo 32 caracteres).'
      );
    }
    return explicit;
  }
  const cfg = getSupabaseRuntimeConfig();
  // Só derivar de segredos de verdade (service role / URL do banco).
  // Publishable key e VERCEL_URL são públicos: derivar deles permitiria
  // forjar tokens.
  const seed = cfg.serviceRoleKey || cfg.dbUrl;
  if (seed) {
    return crypto
      .createHash('sha256')
      .update(`lumen-session-v1:${cfg.url}:${seed}`)
      .digest('hex');
  }
  if (isProductionRuntime()) {
    throw new Error(
      'SESSION_SECRET não configurado em produção. Defina SESSION_SECRET ' +
        '(32+ caracteres) ou SUPABASE_SERVICE_ROLE_KEY/SUPABASE_DB_URL.'
    );
  }
  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = resolveSessionSecret();

const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface TokenPayload {
  sub: string;
  email: string;
  exp: number;
  /** Versão de sessão; tokens antigos sem o campo valem como 0. */
  ver?: number;
}

async function issueToken(
  req: Request,
  res: Response,
  user: { id: string; email: string }
): Promise<string> {
  const ver = await lumenDb.getSessionVersion(user.id);
  const token = signToken({
    sub: user.id,
    email: user.email,
    exp: Date.now() + SESSION_MAX_AGE_MS,
    ver,
  });
  setSessionCookie(req, res, token);
  return token;
}

function signToken(payload: TokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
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
    if (!parsed.sub || !parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

interface AuthenticatedRequest extends Request {
  userId?: string;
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

function setSessionCookie(req: Request, res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureCookieRequest(req),
    path: '/',
    maxAge: SESSION_MAX_AGE_MS,
  });
}

function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureCookieRequest(req),
    path: '/',
  });
}

function readSessionCookie(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : null;
  const cookieToken = bearerToken ? null : readSessionCookie(req);
  const token = bearerToken ?? cookieToken;
  if (!token) {
    res.status(401).json({ error: 'Sessão não autenticada.' });
    return;
  }
  // CSRF guard for cookie-authenticated mutations: the real client always
  // sends this header, which cross-site forms cannot.
  if (
    cookieToken &&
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
    const user = await lumenDb.findUserById(payload.sub);
    if (!user) {
      res.status(401).json({ error: 'Usuário não encontrado.' });
      return;
    }
    const currentVersion = await lumenDb.getSessionVersion(user.id);
    if ((payload.ver ?? 0) !== currentVersion) {
      res.status(401).json({ error: 'Sessão invalidada. Entre novamente.' });
      return;
    }
    req.userId = user.id;
    next();
  } catch (err) {
    next(err);
  }
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function isValidCents(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && Number.isInteger(val);
}

/** Teto razoável: R$ 100 milhões em centavos. */
const MAX_CENTS = 10_000_000_000;

function isPositiveCents(val: unknown): val is number {
  return isValidCents(val) && val > 0 && val <= MAX_CENTS;
}

function isNonNegativeCents(val: unknown): val is number {
  return isValidCents(val) && val >= 0 && val <= MAX_CENTS;
}

function isBoundedCents(val: unknown): val is number {
  return isValidCents(val) && Math.abs(val) <= MAX_CENTS;
}

/** Data real no formato YYYY-MM-DD (rejeita 2026-02-31, "banana" etc.). */
function isValidISODate(val: unknown): val is string {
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

type AsyncRouteHandler = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => Promise<void>;

/** Express 4 não captura rejeições async: encaminha para o error handler. */
function asyncHandler(handler: AsyncRouteHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req as AuthenticatedRequest, res, next).catch(next);
  };
}

/* Rate limit em memória por IP+e-mail para login/registro. */
const AUTH_RATE_LIMIT_MAX = 10;
const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const authAttempts = new Map<string, { count: number; resetAt: number }>();

function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress ?? 'unknown';
}

/** Retorna true se a tentativa deve ser bloqueada (429). */
function isAuthRateLimited(req: Request, email: string): boolean {
  const now = Date.now();
  if (authAttempts.size > 10_000) {
    for (const [key, entry] of authAttempts) {
      if (entry.resetAt <= now) authAttempts.delete(key);
    }
  }
  const key = `${clientIp(req)}|${email.trim().toLowerCase()}`;
  const entry = authAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    authAttempts.set(key, { count: 1, resetAt: now + AUTH_RATE_LIMIT_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > AUTH_RATE_LIMIT_MAX;
}

function sendRateLimited(res: Response): void {
  res.status(429).json({
    error: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
  });
}

/* ---------------- Recuperação de senha (Supabase Auth) ---------------- */

const SUPABASE_AUTH_TIMEOUT_MS = 8_000;

/** fetch com timeout para o GoTrue; nunca loga token/senha/corpo. */
async function supabaseAuthFetch(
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

/** Tempo mínimo de resposta do forgot-password (anti-enumeração por timing). */
async function waitMinimumResponseTime(startedAt: number): Promise<void> {
  const elapsed = Date.now() - startedAt;
  const minimumMs = 400;
  if (elapsed < minimumMs) {
    await new Promise((resolve) => setTimeout(resolve, minimumMs - elapsed));
  }
}

function getTodayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

let dbInitPromise: Promise<void> | null = null;

async function ensureDbInitialized(): Promise<void> {
  if (!dbInitPromise) {
    dbInitPromise = lumenDb.init().catch((err) => {
      dbInitPromise = null;
      throw err;
    });
  }
  await dbInitPromise;
}

function isSensitivePublicRequest(reqPath: string): boolean {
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

export async function createApiApp(): Promise<express.Express> {
  await ensureDbInitialized();

  const app = express();
  app.disable('x-powered-by');
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (isSensitivePublicRequest(req.path)) {
      res.status(404).end();
      return;
    }
    next();
  });

  app.use((req: Request, _res: Response, next: NextFunction) => {
    const desc = Object.getOwnPropertyDescriptor(req, 'body');
    if (desc && 'value' in desc && desc.value !== undefined && typeof desc.value === 'object') {
      (req as Request & { _body?: boolean })._body = true;
    }
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  // Em produção sem Postgres/REST: 503 em vez de gravar em arquivo efêmero.
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    if (lumenDb.isStorageUnavailableInProduction()) {
      res.status(503).json({
        error:
          'Serviço temporariamente indisponível. Tente novamente em instantes.',
      });
      return;
    }
    next();
  });

  /* ---------------- AUTH ROUTES ---------------- */
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    try {
      const { name, email, password } = req.body ?? {};
      const nameStr = typeof name === 'string' ? name : '';
      const emailStr = typeof email === 'string' ? email : '';
      const passwordStr = typeof password === 'string' ? password : '';

      if (isAuthRateLimited(req, emailStr)) {
        sendRateLimited(res);
        return;
      }
      const nameCheck = validateFullName(nameStr);
      const emailCheck = validateEmail(emailStr);
      const passwordCheck = validatePassword(passwordStr);

      if (!nameCheck.valid || !emailCheck.valid || !passwordCheck.valid) {
        const firstError =
          nameCheck.error || emailCheck.error || passwordCheck.error || 'Verifique os campos informados.';
        res.status(400).json({
          error: firstError,
          fieldErrors: {
            ...(nameCheck.error ? { name: nameCheck.error } : {}),
            ...(emailCheck.error ? { email: emailCheck.error } : {}),
            ...(passwordCheck.error ? { password: passwordCheck.error } : {}),
          },
        });
        return;
      }

      const existing = await lumenDb.findUserByEmail(emailCheck.normalized);
      if (existing) {
        res.status(409).json({ error: 'Já existe uma conta cadastrada com este e-mail.' });
        return;
      }

      let supabaseUserId: string | undefined;
      const supabase = createSupabaseAnonClient();
      if (supabase) {
        const { data, error } = await supabase.auth.signUp({
          email: emailCheck.normalized,
          password: passwordStr,
          options: {
            // Link de confirmação volta para a origem do app
            // (allowlist), não para o site_url do Supabase.
            emailRedirectTo: resolveEmailConfirmationRedirectUrl(
              req.headers.origin
            ),
            data: toUserMetadataPayload({ name: nameCheck.normalized }),
          },
        });
        if (error) {
          lumenDb.setLastAuthError(error.message);
          const msg = error.message?.toLowerCase() ?? '';
          if (msg.includes('already registered') || msg.includes('already exists')) {
            res.status(409).json({ error: 'Já existe uma conta cadastrada com este e-mail.' });
            return;
          }
          if (msg.includes('password') || msg.includes('weak')) {
            res.status(400).json({
              error:
                'A senha não atende aos requisitos mínimos de segurança (8 caracteres, maiúscula, minúscula, número e especial).',
            });
            return;
          }
          if (msg.includes('invalid') && msg.includes('email')) {
            res.status(400).json({ error: 'Informe um e-mail válido (ex: nome@dominio.com).' });
            return;
          }
          logNotice('[Lumen Auth] Supabase signUp fallback:', error);
        } else if (data.user?.id) {
          lumenDb.setLastAuthError(null);
          supabaseUserId = data.user.id;
          if (data.session?.access_token) {
            lumenDb.setUserSupabaseSession(
              data.user.id,
              data.session.access_token,
              data.session.refresh_token ?? ''
            );
          }
        }
      }

      const user: UserProfile = await lumenDb.createUser({
        id: supabaseUserId,
        name: nameCheck.normalized,
        email: emailCheck.normalized,
        passwordHash: await hashPassword(passwordStr),
      });

      const token = await issueToken(req, res, user);

      res.status(201).json({
        token,
        user,
      });
    } catch (err) {
      logError('Register error:', err);
      res.status(500).json({ error: 'Erro ao criar conta.' });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { email, password } = req.body ?? {};
      if (!isNonEmptyString(email) || typeof password !== 'string' || password.length === 0) {
        res.status(400).json({ error: 'Informe e-mail e senha.' });
        return;
      }

      const normalizedEmail = email.trim().toLowerCase();
      if (isAuthRateLimited(req, normalizedEmail)) {
        sendRateLimited(res);
        return;
      }
      const storedUser = await lumenDb.findUserByEmail(normalizedEmail);
      const supabase = createSupabaseAnonClient();

      const localPasswordMatched = Boolean(
        storedUser && (await verifyPassword(password, storedUser.passwordHash))
      );

      // If user isn't in lumen_users yet OR their local password_hash is empty/outdated,
      // authenticate directly against Supabase Auth and re-sync the database row.
      if (!localPasswordMatched) {
        if (supabase) {
          const { data, error } = await supabase.auth.signInWithPassword({
            email: normalizedEmail,
            password,
          });

          if (!error && data.user) {
            lumenDb.setLastAuthError(null);

            if (storedUser) {
              await lumenDb.updateUserPassword(
                storedUser.id,
                await hashPassword(password),
                password
              );
              let syncedUser: UserProfile = {
                id: storedUser.id,
                name: storedUser.name,
                email: storedUser.email,
                avatarColor: storedUser.avatarColor,
                phone: storedUser.phone,
                city: storedUser.city,
                occupation: storedUser.occupation,
                birthDate: storedUser.birthDate,
                monthlyIncomeCents: storedUser.monthlyIncomeCents ?? null,
                bio: storedUser.bio,
                customFields: storedUser.customFields ?? [],
                createdAt: storedUser.createdAt,
                updatedAt: storedUser.updatedAt,
              };
              if (data.user.id !== storedUser.id) {
                const rekeyed = await lumenDb.rekeyLocalUserId(
                  storedUser.id,
                  data.user.id
                );
                if (rekeyed) syncedUser = rekeyed;
              }
              if (data.session?.access_token) {
                lumenDb.setUserSupabaseSession(
                  syncedUser.id,
                  data.session.access_token,
                  data.session.refresh_token ?? ''
                );
              }
              const token = await issueToken(req, res, syncedUser);
              res.json({
                token,
                user: syncedUser,
              });
              return;
            }

            // No row matched normalizedEmail; check if UUID already exists (e.g. email updated in Auth)
            const existingById = await lumenDb.findUserById(data.user.id);
            const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>;
            const displayName =
              typeof meta.name === 'string' && meta.name.trim()
                ? meta.name.trim()
                : existingById?.name || normalizedEmail.split('@')[0];

            let profile: UserProfile;
            if (existingById) {
              await lumenDb.updateUserPassword(
                existingById.id,
                await hashPassword(password),
                password
              );
              profile =
                (await lumenDb.updateUserProfile(existingById.id, {
                  email: normalizedEmail,
                  name: displayName,
                })) ?? existingById;
            } else {
              profile = await lumenDb.createUser({
                id: data.user.id,
                name: displayName,
                email: normalizedEmail,
                passwordHash: await hashPassword(password),
                phone: typeof meta.phone === 'string' ? meta.phone : undefined,
                city: typeof meta.city === 'string' ? meta.city : undefined,
                occupation: typeof meta.occupation === 'string' ? meta.occupation : undefined,
                birthDate: typeof meta.birth_date === 'string' ? meta.birth_date : undefined,
                monthlyIncomeCents:
                  typeof meta.monthly_income_cents === 'number'
                    ? meta.monthly_income_cents
                    : null,
                bio: typeof meta.bio === 'string' ? meta.bio : undefined,
                customFields: Array.isArray(meta.custom_fields) ? meta.custom_fields : [],
                avatarColor:
                  typeof meta.avatar_color === 'string' ? meta.avatar_color : undefined,
              });
            }

            if (data.session?.access_token) {
              lumenDb.setUserSupabaseSession(
                profile.id,
                data.session.access_token,
                data.session.refresh_token ?? ''
              );
            }

            const token = await issueToken(req, res, profile);
            res.json({
              token,
              user: profile,
            });
            return;
          }

          if (error) {
            const msg = error.message?.toLowerCase() ?? '';
            if (
              msg.includes('email not confirmed') ||
              (await lumenDb.isAuthEmailUnconfirmed(normalizedEmail))
            ) {
              res.status(401).json({
                error:
                  'Confirme o seu e-mail no link enviado antes de entrar.',
              });
              return;
            }
            if (msg.includes('rate limit') || msg.includes('too many')) {
              res.status(429).json({
                error:
                  'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.',
              });
              return;
            }
          }
        }

        if (!supabase && lumenDb.getProvider() === 'isolated_local' && process.env.VERCEL) {
          res.status(503).json({
            error:
              'Serviço de autenticação temporariamente indisponível. Tente novamente em instantes.',
          });
          return;
        }

        res.status(401).json({ error: 'E-mail ou senha incorretos.' });
        return;
      }

      if (!storedUser) {
        res.status(401).json({ error: 'E-mail ou senha incorretos.' });
        return;
      }

      let user: UserProfile = {
        id: storedUser.id,
        name: storedUser.name,
        email: storedUser.email,
        avatarColor: storedUser.avatarColor,
        phone: storedUser.phone,
        city: storedUser.city,
        occupation: storedUser.occupation,
        birthDate: storedUser.birthDate,
        monthlyIncomeCents: storedUser.monthlyIncomeCents ?? null,
        bio: storedUser.bio,
        customFields: storedUser.customFields ?? [],
        createdAt: storedUser.createdAt,
        updatedAt: storedUser.updatedAt,
      };

      // Auto-sync & migrate existing local accounts into Supabase Auth on login
      if (supabase) {
        try {
          let authUser = null;
          let authSession = null;

          const { data: signInData, error: signInErr } =
            await supabase.auth.signInWithPassword({
              email: normalizedEmail,
              password,
            });

          if (!signInErr && signInData.user) {
            authUser = signInData.user;
            authSession = signInData.session;
          } else {
            // Sincroniza conta local no Supabase Auth. Se o e-mail
            // ainda não foi confirmado, o signUp de um usuário não
            // confirmado reenvia o e-mail de confirmação (com o
            // rate limit do Supabase) — é o caminho de reenvio que
            // a tela de link expirado orienta.
            const emailNotConfirmed = signInErr?.message
              ?.toLowerCase()
              .includes('email not confirmed');
            const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
              email: normalizedEmail,
              password,
              options: {
                emailRedirectTo: resolveEmailConfirmationRedirectUrl(
                  req.headers.origin
                ),
                data: toUserMetadataPayload(user),
              },
            });
            if (!signUpErr && signUpData.user && !emailNotConfirmed) {
              lumenDb.setLastAuthError(null);
              authUser = signUpData.user;
              authSession = signUpData.session;
            } else if (signUpErr) {
              lumenDb.setLastAuthError(signUpErr.message);
              logNotice('[Lumen Auth] Supabase login signUp sync notice:', signUpErr);
            } else if (emailNotConfirmed) {
              lumenDb.setLastAuthError(signInErr?.message ?? null);
            }
          }

          if (authUser?.id) {
            lumenDb.setLastAuthError(null);
            if (authUser.id !== user.id) {
              const rekeyed = await lumenDb.rekeyLocalUserId(user.id, authUser.id);
              if (rekeyed) {
                user = rekeyed;
              }
            }
            if (authSession?.access_token) {
              lumenDb.setUserSupabaseSession(
                user.id,
                authSession.access_token,
                authSession.refresh_token ?? ''
              );
              await lumenDb.syncUserWithRlsIfAvailable(user.id).catch(() => {});
            }
          }
        } catch (syncErr) {
          lumenDb.setLastAuthError(
            syncErr instanceof Error ? syncErr.message : String(syncErr)
          );
          logNotice('[Lumen Auth] Supabase login sync notice:', syncErr);
        }
      }

      const token = await issueToken(req, res, user);

      res.json({
        token,
        user,
      });
    } catch (err) {
      logError('Login error:', err);
      res.status(500).json({ error: 'Erro ao autenticar.' });
    }
  });

  app.post(
    '/api/auth/logout',
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      // Invalida todos os tokens emitidos (versão de sessão) e limpa o cookie.
      const authHeader = req.headers.authorization;
      const token =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : readSessionCookie(req);
      if (token) {
        const payload = verifyToken(token);
        if (payload) {
          await lumenDb.bumpSessionVersion(payload.sub).catch(() => {});
          lumenDb.clearUserSupabaseSession(payload.sub);
        }
      }
      clearSessionCookie(req, res);
      res.json({ ok: true });
    })
  );

  /*
   * Esqueci minha senha: resposta SEMPRE genérica (200), exista ou não a
   * conta, para não virar oráculo de enumeração de e-mails. O e-mail com o
   * link seguro é enviado pelo Supabase Auth; erros dele não vazam.
   */
  app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email : '';
    const emailCheck = validateEmail(emailRaw);

    if (isAuthRateLimited(req, emailCheck.normalized || emailRaw)) {
      sendRateLimited(res);
      return;
    }

    try {
      if (emailCheck.valid) {
        const existing = await lumenDb.findUserByEmail(emailCheck.normalized);
        if (existing) {
          const redirectTo = resolvePasswordResetRedirectUrl(
            req.headers.origin
          );
          const recoverRes = await supabaseAuthFetch(
            `/recover?redirect_to=${encodeURIComponent(redirectTo)}`,
            {
              method: 'POST',
              body: JSON.stringify({ email: emailCheck.normalized }),
            }
          );
          if (!recoverRes || !recoverRes.ok) {
            // Sem e-mail/token no log: só o status para diagnóstico.
            console.log(
              '[Lumen Auth] Password recovery e-mail not sent (status:',
              recoverRes?.status ?? 'network',
              ')'
            );
          }
        }
      }
    } catch (err) {
      logError('Forgot password error:', err);
    }

    await waitMinimumResponseTime(startedAt);
    res.json({ ok: true, message: FORGOT_PASSWORD_GENERIC_MESSAGE });
  });

  /*
   * Redefinir senha a partir do link do e-mail: o access_token de recovery
   * é validado no Supabase, a senha nova vale no Supabase Auth e no login
   * local, e todas as sessões antigas são encerradas (session_version).
   */
  app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
    try {
      if (isAuthRateLimited(req, 'reset-password')) {
        sendRateLimited(res);
        return;
      }

      const accessToken =
        typeof req.body?.accessToken === 'string'
          ? req.body.accessToken.trim()
          : '';
      const newPassword =
        typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

      if (!isPlausibleAccessToken(accessToken)) {
        res.status(400).json({ error: RESET_LINK_INVALID_MESSAGE });
        return;
      }
      const passwordCheck = validatePassword(newPassword);
      if (!passwordCheck.valid) {
        res.status(400).json({
          error: passwordCheck.error,
          fieldErrors: { password: passwordCheck.error },
        });
        return;
      }

      // 1) Token precisa ser válido no Supabase Auth.
      const userRes = await supabaseAuthFetch('/user', {
        method: 'GET',
        accessToken,
      });
      if (!userRes || !userRes.ok) {
        res.status(400).json({ error: RESET_LINK_INVALID_MESSAGE });
        return;
      }
      const supabaseUser = (await userRes.json().catch(() => null)) as {
        id?: unknown;
        email?: unknown;
      } | null;
      const supabaseUserId =
        typeof supabaseUser?.id === 'string' ? supabaseUser.id : '';
      const supabaseEmail =
        typeof supabaseUser?.email === 'string'
          ? supabaseUser.email.trim().toLowerCase()
          : '';
      if (!supabaseUserId || !supabaseEmail) {
        res.status(400).json({ error: RESET_LINK_INVALID_MESSAGE });
        return;
      }

      // 2) O token precisa corresponder a um usuário local (id + e-mail).
      //    Contas legadas (id usr_*) ainda não sincronizadas casam pelo
      //    e-mail — o token prova a posse dele — e são rekeyadas.
      let localUser = await lumenDb.findUserById(supabaseUserId);
      if (localUser && localUser.email.toLowerCase() !== supabaseEmail) {
        res.status(400).json({ error: RESET_LINK_INVALID_MESSAGE });
        return;
      }
      if (!localUser) {
        const byEmail = await lumenDb.findUserByEmail(supabaseEmail);
        if (!byEmail) {
          res.status(400).json({ error: RESET_LINK_INVALID_MESSAGE });
          return;
        }
        if (!byEmail.id.startsWith('usr_')) {
          // UUID local diferente do Supabase: não é a mesma conta.
          res.status(400).json({ error: RESET_LINK_INVALID_MESSAGE });
          return;
        }
        const rekeyed = await lumenDb.rekeyLocalUserId(
          byEmail.id,
          supabaseUserId
        );
        localUser = rekeyed ?? byEmail;
      }

      // 3) Senha nova no Supabase Auth (com o próprio token de recovery).
      const updateRes = await supabaseAuthFetch('/user', {
        method: 'PUT',
        accessToken,
        body: JSON.stringify({ password: newPassword }),
      });
      if (!updateRes || !updateRes.ok) {
        res.status(400).json({
          error:
            updateRes?.status === 422
              ? 'A nova senha não atende aos requisitos de segurança. Escolha outra e tente novamente.'
              : RESET_LINK_INVALID_MESSAGE,
        });
        return;
      }

      // 4) Senha nova no login local + encerra sessões antigas.
      await lumenDb.updateUserPassword(
        localUser.id,
        await hashPassword(newPassword),
        newPassword
      );
      await lumenDb.bumpSessionVersion(localUser.id);
      lumenDb.clearUserSupabaseSession(localUser.id);
      clearSessionCookie(req, res);
      res.json({ ok: true });
    } catch (err) {
      logError('Reset password error:', err);
      res.status(500).json({
        error: 'Não foi possível redefinir a senha. Tente novamente.',
      });
    }
  });

  app.get('/api/auth/me', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = await lumenDb.findUserById(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    res.json({
      user,
    });
  }));

  app.patch('/api/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const b = req.body ?? {};
      let normalizedName: string | undefined;
      if (b.name !== undefined) {
        if (typeof b.name !== 'string') {
          res.status(400).json({ error: 'Informe um nome completo válido.' });
          return;
        }
        const nameCheck = validateFullName(b.name);
        if (!nameCheck.valid) {
          res.status(400).json({ error: nameCheck.error });
          return;
        }
        normalizedName = nameCheck.normalized;
      }

      const currentUser = await lumenDb.findUserById(req.userId!);
      if (!currentUser) {
        res.status(404).json({ error: 'Usuário não encontrado.' });
        return;
      }

      let normalizedEmail: string | undefined;
      let emailChanged = false;
      if (b.email !== undefined) {
        if (typeof b.email !== 'string') {
          res.status(400).json({ error: 'Informe um e-mail válido.' });
          return;
        }
        const emailCheck = validateEmail(b.email);
        if (!emailCheck.valid) {
          res.status(400).json({ error: emailCheck.error });
          return;
        }
        const existingWithEmail = await lumenDb.findUserByEmail(emailCheck.normalized);
        if (existingWithEmail && existingWithEmail.id !== req.userId) {
          res.status(409).json({ error: 'Este e-mail já está em uso por outra conta.' });
          return;
        }
        normalizedEmail = emailCheck.normalized;
        emailChanged = normalizedEmail !== currentUser.email.toLowerCase();
        if (emailChanged) {
          // Troca de e-mail exige reautenticação com a senha atual.
          const stored = await lumenDb.findUserWithHashById(req.userId!);
          if (
            !isNonEmptyString(b.currentPassword) ||
            !stored ||
            !(await verifyPassword(b.currentPassword, stored.passwordHash))
          ) {
            res.status(401).json({
              error: 'Informe a senha atual para trocar o e-mail.',
            });
            return;
          }
        }
      }

      if (
        b.monthlyIncomeCents !== undefined &&
        b.monthlyIncomeCents !== null &&
        !isNonNegativeCents(b.monthlyIncomeCents)
      ) {
        res.status(400).json({ error: 'Renda mensal inválida.' });
        return;
      }
      if (
        b.customFields !== undefined &&
        !Array.isArray(b.customFields)
      ) {
        res.status(400).json({ error: 'Campos personalizados inválidos.' });
        return;
      }

      const updated = await lumenDb.updateUserProfile(req.userId!, {
        name: normalizedName,
        email: normalizedEmail,
        avatarColor: typeof b.avatarColor === 'string' ? b.avatarColor : undefined,
        phone: b.phone === null ? null : typeof b.phone === 'string' ? b.phone : undefined,
        city: b.city === null ? null : typeof b.city === 'string' ? b.city : undefined,
        occupation:
          b.occupation === null ? null : typeof b.occupation === 'string' ? b.occupation : undefined,
        birthDate:
          b.birthDate === null ? null : typeof b.birthDate === 'string' ? b.birthDate : undefined,
        monthlyIncomeCents:
          b.monthlyIncomeCents === null
            ? null
            : typeof b.monthlyIncomeCents === 'number'
            ? b.monthlyIncomeCents
            : undefined,
        bio: b.bio === null ? null : typeof b.bio === 'string' ? b.bio : undefined,
        customFields: Array.isArray(b.customFields) ? b.customFields : undefined,
      });

      if (!updated) {
        res.status(404).json({ error: 'Usuário não encontrado.' });
        return;
      }
      if (emailChanged) {
        // Invalida tokens antigos e reemite o cookie desta sessão.
        await lumenDb.bumpSessionVersion(req.userId!);
        await issueToken(req, res, updated);
      }
      res.json({
        user: updated,
      });
    } catch (err) {
      if ((err as { code?: string })?.code === '23505') {
        res.status(409).json({ error: 'Este e-mail já está em uso por outra conta.' });
        return;
      }
      logError('Update profile error:', err);
      res.status(500).json({ error: 'Erro ao atualizar perfil.' });
    }
  });

  app.post('/api/auth/password', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { currentPassword, newPassword } = req.body ?? {};
      if (!isNonEmptyString(currentPassword) || typeof newPassword !== 'string' || !newPassword) {
        res.status(400).json({ error: 'Informe a senha atual e a nova senha.' });
        return;
      }
      const passwordCheck = validatePassword(newPassword);
      if (!passwordCheck.valid) {
        res.status(400).json({ error: passwordCheck.error });
        return;
      }
      const stored = await lumenDb.findUserWithHashById(req.userId!);
      if (!stored || !(await verifyPassword(currentPassword, stored.passwordHash))) {
        res.status(401).json({ error: 'Senha atual incorreta.' });
        return;
      }
      await lumenDb.updateUserPassword(
        req.userId!,
        await hashPassword(newPassword),
        newPassword
      );
      // Invalida tokens antigos (outros aparelhos) e reemite esta sessão.
      await lumenDb.bumpSessionVersion(req.userId!);
      await issueToken(req, res, stored);
      res.json({ ok: true });
    } catch (err) {
      logError('Change password error:', err);
      res.status(500).json({ error: 'Erro ao alterar senha.' });
    }
  });

  app.delete('/api/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await lumenDb.deleteUserAccount(req.userId!);
      clearSessionCookie(req, res);
      res.json({ ok: true });
    } catch (err) {
      logError('Delete account error:', err);
      res.status(500).json({ error: 'Erro ao excluir conta.' });
    }
  });

  /* ---------------- HEALTH CHECK ---------------- */
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      status: 'healthy',
    });
  });

  /* ---------------- ISOLATED FINANCIAL DATA ---------------- */
  app.get('/api/data', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const data = await lumenDb.getUserData(req.userId!);
      res.json(data);
    } catch (err) {
      logError('Load data error:', err);
      res.status(500).json({ error: 'Erro ao carregar dados financeiros.' });
    }
  });

  app.post('/api/data/clear', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await lumenDb.clearUserData(req.userId!);
      res.json({ ok: true });
    } catch (err) {
      logError('Clear data error:', err);
      res.status(500).json({ error: 'Erro ao limpar dados.' });
    }
  });

  /* ---------------- VALIDAÇÃO DE INTEGRIDADE ---------------- */
  async function loadUserRefs(userId: string) {
    const data = await lumenDb.getUserData(userId);
    return {
      accountIds: new Set(data.accounts.map((a) => a.id)),
      cardIds: new Set(data.cards.map((c) => c.id)),
    };
  }

  function parseTransactionInput(
    b: Record<string, unknown>,
    refs: { accountIds: Set<string>; cardIds: Set<string> }
  ): Omit<Transaction, 'id'> | string {
    if (!isNonEmptyString(b.title)) return 'Informe o título do lançamento.';
    if (!isPositiveCents(b.amountCents)) {
      return 'Valor inválido: informe um valor maior que zero.';
    }
    if (!isValidISODate(b.date)) return 'Data inválida.';
    const type = b.type;
    if (type !== 'income' && type !== 'expense' && type !== 'transfer') {
      return 'Tipo de lançamento inválido.';
    }
    if (b.status !== undefined && b.status !== 'paid' && b.status !== 'pending') {
      return 'Status inválido.';
    }
    const accountId = typeof b.accountId === 'string' ? b.accountId : '';
    const targetAccountId = isNonEmptyString(b.targetAccountId)
      ? b.targetAccountId
      : undefined;
    const cardId = isNonEmptyString(b.cardId) ? b.cardId : undefined;

    if (cardId && !refs.cardIds.has(cardId)) return 'Cartão não encontrado.';
    if (type === 'transfer') {
      if (!refs.accountIds.has(accountId)) return 'Conta de origem não encontrada.';
      if (!targetAccountId || !refs.accountIds.has(targetAccountId)) {
        return 'Conta de destino não encontrada.';
      }
      if (targetAccountId === accountId) {
        return 'A conta de destino precisa ser diferente da origem.';
      }
      if (cardId) return 'Transferência não pode usar cartão de crédito.';
    } else {
      if (accountId && !refs.accountIds.has(accountId)) {
        return 'Conta não encontrada.';
      }
      if (!accountId && !cardId) return 'Informe a conta ou o cartão.';
      if (targetAccountId) return 'Destino só é permitido em transferências.';
    }

    const installmentCurrent =
      b.installmentCurrent === undefined ? undefined : b.installmentCurrent;
    const installmentTotal =
      b.installmentTotal === undefined ? undefined : b.installmentTotal;
    for (const value of [installmentCurrent, installmentTotal]) {
      if (
        value !== undefined &&
        (!isValidCents(value) || value < 1 || value > 60)
      ) {
        return 'Parcelas inválidas.';
      }
    }
    if (
      typeof installmentCurrent === 'number' &&
      typeof installmentTotal === 'number' &&
      installmentCurrent > installmentTotal
    ) {
      return 'Parcela atual maior que o total de parcelas.';
    }

    return {
      title: b.title.trim().slice(0, 160),
      amountCents: b.amountCents,
      type,
      category: isNonEmptyString(b.category) ? b.category.trim().slice(0, 80) : 'Outros',
      accountId,
      targetAccountId,
      cardId,
      date: b.date,
      status: b.status === 'pending' ? 'pending' : 'paid',
      isRecurring: Boolean(b.isRecurring),
      installmentCurrent:
        typeof installmentCurrent === 'number' ? installmentCurrent : undefined,
      installmentTotal:
        typeof installmentTotal === 'number' ? installmentTotal : undefined,
      notes: isNonEmptyString(b.notes) ? b.notes.trim().slice(0, 500) : undefined,
    };
  }

  /* ---------------- ACCOUNTS CRUD ---------------- */
  app.post(
    '/api/accounts',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const b = req.body ?? {};
      if (
        !isNonEmptyString(b.name) ||
        !isNonEmptyString(b.institution) ||
        !isBoundedCents(b.initialBalanceCents)
      ) {
        res.status(400).json({ error: 'Dados da conta inválidos.' });
        return;
      }
      const account: Account = {
        id: `acc_${crypto.randomUUID()}`,
        name: b.name.trim().slice(0, 80),
        institution: b.institution.trim().slice(0, 80),
        kind: ['checking', 'savings', 'investment', 'wallet'].includes(b.kind) ? b.kind : 'checking',
        initialBalanceCents: b.initialBalanceCents,
        yieldLabel: isNonEmptyString(b.yieldLabel) ? b.yieldLabel.trim().slice(0, 80) : undefined,
      };
      const saved = await lumenDb.upsertAccount(req.userId!, account, false);
      res.status(201).json(saved);
    })
  );

  app.put(
    '/api/accounts/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const b = req.body ?? {};
      if (
        !isNonEmptyString(b.name) ||
        !isNonEmptyString(b.institution) ||
        !isBoundedCents(b.initialBalanceCents)
      ) {
        res.status(400).json({ error: 'Dados da conta inválidos.' });
        return;
      }
      const account: Account = {
        id: req.params.id,
        name: b.name.trim().slice(0, 80),
        institution: b.institution.trim().slice(0, 80),
        kind: ['checking', 'savings', 'investment', 'wallet'].includes(b.kind) ? b.kind : 'checking',
        initialBalanceCents: b.initialBalanceCents,
        yieldLabel: isNonEmptyString(b.yieldLabel) ? b.yieldLabel.trim().slice(0, 80) : undefined,
      };
      const saved = await lumenDb.upsertAccount(req.userId!, account, true);
      res.json(saved);
    })
  );

  app.delete(
    '/api/accounts/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await lumenDb.deleteAccount(req.userId!, req.params.id);
      res.json({ ok: true });
    })
  );

  /* ---------------- CARDS CRUD ---------------- */
  function parseCardInput(
    b: Record<string, unknown>,
    id: string
  ): CreditCard | string {
    if (!isNonEmptyString(b.name) || !isNonEmptyString(b.issuer)) {
      return 'Dados do cartão inválidos.';
    }
    if (!isPositiveCents(b.limitCents)) return 'Limite do cartão inválido.';
    const closingDay = b.closingDay === undefined ? 10 : b.closingDay;
    const dueDay = b.dueDay === undefined ? 17 : b.dueDay;
    if (
      !isValidCents(closingDay) || closingDay < 1 || closingDay > 31 ||
      !isValidCents(dueDay) || dueDay < 1 || dueDay > 31
    ) {
      return 'Dia de fechamento/vencimento inválido.';
    }
    return {
      id,
      name: b.name.trim().slice(0, 80),
      issuer: b.issuer.trim().slice(0, 80),
      lastFour: String(b.lastFour ?? '0000').replace(/\D/g, '').slice(-4).padStart(4, '0'),
      limitCents: b.limitCents,
      closingDay,
      dueDay,
      network: ['Mastercard', 'Visa', 'Elo', 'Amex'].includes(b.network as string)
        ? (b.network as CreditCard['network'])
        : 'Mastercard',
    };
  }

  app.post(
    '/api/cards',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const parsed = parseCardInput(req.body ?? {}, `card_${crypto.randomUUID()}`);
      if (typeof parsed === 'string') {
        res.status(400).json({ error: parsed });
        return;
      }
      const saved = await lumenDb.upsertCard(req.userId!, parsed, false);
      res.status(201).json(saved);
    })
  );

  app.put(
    '/api/cards/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const parsed = parseCardInput(req.body ?? {}, req.params.id);
      if (typeof parsed === 'string') {
        res.status(400).json({ error: parsed });
        return;
      }
      const saved = await lumenDb.upsertCard(req.userId!, parsed, true);
      res.json(saved);
    })
  );

  app.delete(
    '/api/cards/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await lumenDb.deleteCard(req.userId!, req.params.id);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/cards/:id/pay',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const { accountId } = req.body ?? {};
      if (!isNonEmptyString(accountId)) {
        res.status(400).json({ error: 'Informe a conta pagadora.' });
        return;
      }
      const paymentTx = await lumenDb.payCardInvoice(
        req.userId!,
        req.params.id,
        accountId,
        getTodayISO()
      );
      res.json({ ok: true, paymentTx });
    })
  );

  /* ---------------- TRANSACTIONS CRUD ---------------- */
  app.post(
    '/api/transactions',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const refs = await loadUserRefs(req.userId!);
      const parsed = parseTransactionInput(req.body ?? {}, refs);
      if (typeof parsed === 'string') {
        res.status(400).json({ error: parsed });
        return;
      }
      const tx: Transaction = { id: `tx_${crypto.randomUUID()}`, ...parsed };
      const saved = await lumenDb.upsertTransaction(req.userId!, tx, false);
      res.status(201).json(saved);
    })
  );

  app.post(
    '/api/transactions/bulk',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const items = Array.isArray(req.body?.transactions)
        ? req.body.transactions
        : null;
      if (!items || items.length === 0 || items.length > 500) {
        res.status(400).json({ error: 'Envie entre 1 e 500 lançamentos para importar.' });
        return;
      }
      // Valida TODOS antes de inserir qualquer um (nada parcial).
      const refs = await loadUserRefs(req.userId!);
      const txs: Transaction[] = [];
      for (const item of items) {
        const parsed = parseTransactionInput(
          (item ?? {}) as Record<string, unknown>,
          refs
        );
        if (typeof parsed === 'string') {
          res.status(400).json({
            error: `Um dos lançamentos do extrato é inválido: ${parsed}`,
          });
          return;
        }
        txs.push({ id: `tx_${crypto.randomUUID()}`, ...parsed });
      }
      const created = await lumenDb.insertTransactionsBulk(req.userId!, txs);
      res.status(201).json({ created });
    })
  );

  app.put(
    '/api/transactions/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const refs = await loadUserRefs(req.userId!);
      const parsed = parseTransactionInput(req.body ?? {}, refs);
      if (typeof parsed === 'string') {
        res.status(400).json({ error: parsed });
        return;
      }
      const tx: Transaction = { id: req.params.id, ...parsed };
      const saved = await lumenDb.upsertTransaction(req.userId!, tx, true);
      res.json(saved);
    })
  );

  app.patch(
    '/api/transactions/:id/toggle',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await lumenDb.toggleTransactionStatus(req.userId!, req.params.id);
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/transactions/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await lumenDb.deleteTransaction(req.userId!, req.params.id);
      res.json({ ok: true });
    })
  );

  // Desfazer exclusão: limpa o soft delete e devolve a transação com o
  // mesmo id (404 se não existe ou é de outro usuário).
  app.post(
    '/api/transactions/:id/restore',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const restored = await lumenDb.restoreTransaction(
        req.userId!,
        req.params.id
      );
      res.json(restored);
    })
  );

  /* ---------------- SUBSCRIPTIONS CRUD ---------------- */
  async function parseSubscriptionInput(
    userId: string,
    b: Record<string, unknown>,
    id: string
  ): Promise<Subscription | string> {
    if (!isNonEmptyString(b.name)) return 'Dados da assinatura inválidos.';
    if (!isPositiveCents(b.amountCents)) return 'Valor da assinatura inválido.';
    if (!isValidISODate(b.nextBillingDate)) return 'Data de cobrança inválida.';
    const refs = await loadUserRefs(userId);
    const cardId = isNonEmptyString(b.cardId) ? b.cardId : undefined;
    const accountId = isNonEmptyString(b.accountId) ? b.accountId : undefined;
    if (cardId && !refs.cardIds.has(cardId)) return 'Cartão não encontrado.';
    if (accountId && !refs.accountIds.has(accountId)) return 'Conta não encontrada.';
    return {
      id,
      name: b.name.trim().slice(0, 80),
      category: isNonEmptyString(b.category) ? b.category.trim().slice(0, 80) : 'Assinaturas',
      amountCents: b.amountCents,
      billingCycle: b.billingCycle === 'yearly' ? 'yearly' : 'monthly',
      nextBillingDate: b.nextBillingDate,
      cardId,
      accountId,
      status: b.status === 'canceled' ? 'canceled' : 'active',
    };
  }

  app.post(
    '/api/subscriptions',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const parsed = await parseSubscriptionInput(
        req.userId!,
        req.body ?? {},
        `sub_${crypto.randomUUID()}`
      );
      if (typeof parsed === 'string') {
        res.status(400).json({ error: parsed });
        return;
      }
      const saved = await lumenDb.upsertSubscription(req.userId!, parsed, false);
      res.status(201).json(saved);
    })
  );

  app.put(
    '/api/subscriptions/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const parsed = await parseSubscriptionInput(
        req.userId!,
        req.body ?? {},
        req.params.id
      );
      if (typeof parsed === 'string') {
        res.status(400).json({ error: parsed });
        return;
      }
      const saved = await lumenDb.upsertSubscription(req.userId!, parsed, true);
      res.json(saved);
    })
  );

  app.patch(
    '/api/subscriptions/:id/toggle',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await lumenDb.toggleSubscriptionStatus(req.userId!, req.params.id);
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/subscriptions/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await lumenDb.deleteSubscription(req.userId!, req.params.id);
      res.json({ ok: true });
    })
  );

  /* ---------------- BUDGETS CRUD ---------------- */
  function parseBudgetInput(
    b: Record<string, unknown>,
    id: string
  ): Budget | string {
    if (!isNonEmptyString(b.category)) return 'Dados do orçamento inválidos.';
    if (!isPositiveCents(b.limitCents)) return 'Limite do orçamento inválido.';
    return {
      id,
      category: b.category.trim().slice(0, 80),
      limitCents: b.limitCents,
    };
  }

  app.post(
    '/api/budgets',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const parsed = parseBudgetInput(req.body ?? {}, `bud_${crypto.randomUUID()}`);
      if (typeof parsed === 'string') {
        res.status(400).json({ error: parsed });
        return;
      }
      const saved = await lumenDb.upsertBudget(req.userId!, parsed, false);
      res.status(201).json(saved);
    })
  );

  app.put(
    '/api/budgets/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const parsed = parseBudgetInput(req.body ?? {}, req.params.id);
      if (typeof parsed === 'string') {
        res.status(400).json({ error: parsed });
        return;
      }
      const saved = await lumenDb.upsertBudget(req.userId!, parsed, true);
      res.json(saved);
    })
  );

  app.delete(
    '/api/budgets/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await lumenDb.deleteBudget(req.userId!, req.params.id);
      res.json({ ok: true });
    })
  );

  /* ---------------- GOALS CRUD ---------------- */
  function parseGoalInput(b: Record<string, unknown>, id: string): Goal | string {
    if (!isNonEmptyString(b.title)) return 'Dados da meta inválidos.';
    if (!isPositiveCents(b.targetCents)) return 'Valor alvo da meta inválido.';
    if (!isValidISODate(b.targetDate)) return 'Data alvo da meta inválida.';
    const currentCents = b.currentCents === undefined ? 0 : b.currentCents;
    const monthlyTargetCents =
      b.monthlyTargetCents === undefined ? 0 : b.monthlyTargetCents;
    if (!isNonNegativeCents(currentCents) || !isNonNegativeCents(monthlyTargetCents)) {
      return 'Valores da meta inválidos.';
    }
    return {
      id,
      title: b.title.trim().slice(0, 80),
      targetCents: b.targetCents,
      currentCents,
      monthlyTargetCents,
      targetDate: b.targetDate,
    };
  }

  app.post(
    '/api/goals',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const parsed = parseGoalInput(req.body ?? {}, `goal_${crypto.randomUUID()}`);
      if (typeof parsed === 'string') {
        res.status(400).json({ error: parsed });
        return;
      }
      const saved = await lumenDb.upsertGoal(req.userId!, parsed, false);
      res.status(201).json(saved);
    })
  );

  app.put(
    '/api/goals/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const parsed = parseGoalInput(req.body ?? {}, req.params.id);
      if (typeof parsed === 'string') {
        res.status(400).json({ error: parsed });
        return;
      }
      const saved = await lumenDb.upsertGoal(req.userId!, parsed, true);
      res.json(saved);
    })
  );

  app.post(
    '/api/goals/:id/contribute',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const { amountCents } = req.body ?? {};
      // Negativo é o "Desfazer" de um aporte; o saldo da meta é
      // clampado entre 0 e o alvo na camada de dados, que devolve o
      // delta realmente aplicado para o Desfazer reverter exatamente
      // esse valor (nunca o digitado, que pode passar do que falta).
      if (!isBoundedCents(amountCents) || amountCents === 0) {
        res.status(400).json({ error: 'Valor de aporte inválido.' });
        return;
      }
      const appliedCents = await lumenDb.contributeGoal(
        req.userId!,
        req.params.id,
        amountCents
      );
      res.json({ ok: true, appliedCents });
    })
  );

  app.delete(
    '/api/goals/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await lumenDb.deleteGoal(req.userId!, req.params.id);
      res.json({ ok: true });
    })
  );

  /* ---------------- CUSTOM CATEGORIES CRUD ---------------- */
  app.get(
    '/api/categories',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const categories = await lumenDb.listCategories(req.userId!);
      res.json({ categories });
    })
  );

  app.post(
    '/api/categories',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const b = req.body ?? {};
      const saved = await lumenDb.createCategory(req.userId!, {
        name: b.name,
        kind: b.kind,
        icon: b.icon,
      });
      res.status(201).json(saved);
    })
  );

  app.put(
    '/api/categories/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const b = req.body ?? {};
      const saved = await lumenDb.updateCategory(req.userId!, req.params.id, {
        name: b.name,
        kind: b.kind,
        icon: b.icon,
      });
      res.json(saved);
    })
  );

  app.delete(
    '/api/categories/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const usage = await lumenDb.deleteCategory(req.userId!, req.params.id);
      res.json({ ok: true, usage });
    })
  );

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint da API não encontrado.' });
  });

  // Error handler JSON: DbHttpError, violação de unicidade (409),
  // JSON inválido (400) e fallback 500 sem vazar detalhes internos.
  app.use(
    (err: unknown, _req: Request, res: Response, next: NextFunction) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      const e = err as { code?: string; type?: string };
      if (err instanceof DbHttpError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      if (e?.code === '23505') {
        res.status(409).json({ error: 'Registro já existente.' });
        return;
      }
      if (e?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
        res.status(400).json({ error: 'JSON inválido no corpo da requisição.' });
        return;
      }
      logError('Unhandled API error:', err);
      res.status(500).json({ error: 'Erro interno do servidor.' });
    }
  );

  return app;
}

async function startStandaloneServer() {
  const app = await createApiApp();
  const httpServer = http.createServer(app);

  /* ---------------- VITE / STATIC SERVING ---------------- */
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest' ||
            base === 'index.html'
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[Lumen Server] Running on http://0.0.0.0:${PORT}`);
  });
}

const isDirectExecution =
  !process.env.VERCEL &&
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  startStandaloneServer().catch((err) => {
    logError('Fatal server startup error:', err);
    process.exit(1);
  });
}
