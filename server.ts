import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { pathToFileURL } from 'url';
import {
  hashPassword,
  lumenDb,
  toUserMetadataPayload,
  UUID_REGEX,
  verifyPassword,
  type UserProfile,
} from './server/db.ts';
import { LUMEN_SCHEMA_SQL } from './server/schema.ts';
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

const PORT = Number(process.env.PORT) || 3000;

function resolveSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) return explicit;
  const cfg = getSupabaseRuntimeConfig();
  const seed =
    cfg.serviceRoleKey ||
    cfg.dbUrl ||
    cfg.publishableKey ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_URL;
  if (seed) {
    return crypto
      .createHash('sha256')
      .update(`lumen-session-v1:${cfg.url}:${seed}`)
      .digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = resolveSessionSecret();

interface TokenPayload {
  sub: string;
  email: string;
  exp: number;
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

async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sessão não autenticada.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    return;
  }

  const user = await lumenDb.findUserById(payload.sub);
  if (!user) {
    res.status(401).json({ error: 'Usuário não encontrado.' });
    return;
  }

  req.userId = user.id;
  next();
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function isValidCents(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && Number.isInteger(val);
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

export async function createApiApp(): Promise<express.Express> {
  await ensureDbInitialized();

  const app = express();
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const desc = Object.getOwnPropertyDescriptor(req, 'body');
    if (desc && 'value' in desc && desc.value !== undefined && typeof desc.value === 'object') {
      (req as Request & { _body?: boolean })._body = true;
    }
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  /* ---------------- AUTH ROUTES ---------------- */
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    try {
      const { name, email, password } = req.body ?? {};
      const nameStr = typeof name === 'string' ? name : '';
      const emailStr = typeof email === 'string' ? email : '';
      const passwordStr = typeof password === 'string' ? password : '';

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
          console.log('[Lumen Auth] Supabase signUp fallback:', error.message);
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
        passwordHash: hashPassword(passwordStr),
      });

      const token = signToken({
        sub: user.id,
        email: user.email,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
      });

      res.status(201).json({
        token,
        user,
        databaseProvider: lumenDb.getProvider(),
        supabaseAuthSynced: UUID_REGEX.test(user.id),
        lastAuthError: lumenDb.getLastAuthError(),
      });
    } catch (err) {
      console.error('Register error:', err);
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
      const storedUser = await lumenDb.findUserByEmail(normalizedEmail);
      const supabase = createSupabaseAnonClient();

      const localPasswordMatched = Boolean(
        storedUser && verifyPassword(password, storedUser.passwordHash)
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
                hashPassword(password),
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
              const token = signToken({
                sub: syncedUser.id,
                email: syncedUser.email,
                exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
              });
              res.json({
                token,
                user: syncedUser,
                databaseProvider: lumenDb.getProvider(),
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
                hashPassword(password),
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
                passwordHash: hashPassword(password),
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

            const token = signToken({
              sub: profile.id,
              email: profile.email,
              exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
            });
            res.json({
              token,
              user: profile,
              databaseProvider: lumenDb.getProvider(),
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
                  'Confirme o seu e-mail no link enviado pelo Supabase antes de entrar.',
              });
              return;
            }
            if (msg.includes('rate limit') || msg.includes('too many')) {
              res.status(429).json({
                error:
                  'Muitas tentativas seguidas no Supabase Auth. Aguarde alguns instantes e tente novamente.',
              });
              return;
            }
          }
        }

        if (!supabase && lumenDb.getProvider() === 'isolated_local' && process.env.VERCEL) {
          res.status(503).json({
            error:
              'Variáveis do Supabase não configuradas no Vercel (SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY e SUPABASE_DB_URL).',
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
          } else if (
            !signInErr?.message?.toLowerCase().includes('email not confirmed')
          ) {
            const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
              email: normalizedEmail,
              password,
              options: {
                data: toUserMetadataPayload(user),
              },
            });
            if (!signUpErr && signUpData.user) {
              lumenDb.setLastAuthError(null);
              authUser = signUpData.user;
              authSession = signUpData.session;
            } else if (signUpErr) {
              lumenDb.setLastAuthError(signUpErr.message);
              console.log('[Lumen Auth] Supabase login signUp sync notice:', signUpErr.message);
            }
          } else if (signInErr) {
            lumenDb.setLastAuthError(signInErr.message);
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
          console.log('[Lumen Auth] Supabase login sync notice:', syncErr);
        }
      }

      const token = signToken({
        sub: user.id,
        email: user.email,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
      });

      res.json({
        token,
        user,
        databaseProvider: lumenDb.getProvider(),
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Erro ao autenticar.' });
    }
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = await lumenDb.findUserById(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    res.json({
      user,
      databaseProvider: lumenDb.getProvider(),
    });
  });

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

      let normalizedEmail: string | undefined;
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
      }

      if (
        b.monthlyIncomeCents !== undefined &&
        b.monthlyIncomeCents !== null &&
        (!isValidCents(b.monthlyIncomeCents) || b.monthlyIncomeCents < 0)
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
      res.json({
        user: updated,
        databaseProvider: lumenDb.getProvider(),
      });
    } catch (err) {
      console.error('Update profile error:', err);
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
      if (!stored || !verifyPassword(currentPassword, stored.passwordHash)) {
        res.status(401).json({ error: 'Senha atual incorreta.' });
        return;
      }
      await lumenDb.updateUserPassword(
        req.userId!,
        hashPassword(newPassword),
        newPassword
      );
      res.json({ ok: true, databaseProvider: lumenDb.getProvider() });
    } catch (err) {
      console.error('Change password error:', err);
      res.status(500).json({ error: 'Erro ao alterar senha.' });
    }
  });

  app.post('/api/auth/link-supabase', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { password } = req.body ?? {};
      if (!isNonEmptyString(password)) {
        res.status(400).json({ error: 'Informe sua senha atual para vincular ao Supabase Auth.' });
        return;
      }
      const stored = await lumenDb.findUserWithHashById(req.userId!);
      if (!stored || !verifyPassword(password, stored.passwordHash)) {
        res.status(401).json({ error: 'Senha atual incorreta.' });
        return;
      }

      const supabase = createSupabaseAnonClient();
      if (!supabase) {
        res.status(400).json({ error: 'Configuração do Supabase Auth não encontrada.' });
        return;
      }

      let authUser = null;
      let authSession = null;

      const { data: signInData, error: signInErr } =
        await supabase.auth.signInWithPassword({
          email: stored.email,
          password,
        });

      if (!signInErr && signInData.user) {
        authUser = signInData.user;
        authSession = signInData.session;
      } else if (signInErr?.message?.toLowerCase().includes('email not confirmed')) {
        res.status(400).json({
          error:
            'Este e-mail já foi criado no Supabase Auth e aguarda confirmação no link enviado para sua caixa de entrada.',
        });
        return;
      } else {
        const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
          email: stored.email,
          password,
          options: {
            data: toUserMetadataPayload(stored),
          },
        });
        if (signUpErr) {
          lumenDb.setLastAuthError(signUpErr.message);
          res.status(400).json({
            error: `O Supabase Auth recusou o cadastro: ${signUpErr.message}`,
          });
          return;
        }
        if (signUpData.user) {
          authUser = signUpData.user;
          authSession = signUpData.session;
        }
      }

      if (!authUser?.id) {
        res.status(400).json({ error: 'Não foi possível obter o ID do usuário no Supabase Auth.' });
        return;
      }

      lumenDb.setLastAuthError(null);
      let finalUser: UserProfile = {
        id: stored.id,
        name: stored.name,
        email: stored.email,
        avatarColor: stored.avatarColor,
        phone: stored.phone,
        city: stored.city,
        occupation: stored.occupation,
        birthDate: stored.birthDate,
        monthlyIncomeCents: stored.monthlyIncomeCents ?? null,
        bio: stored.bio,
        customFields: stored.customFields ?? [],
        createdAt: stored.createdAt,
        updatedAt: stored.updatedAt,
      };

      if (authUser.id !== stored.id) {
        const rekeyed = await lumenDb.rekeyLocalUserId(stored.id, authUser.id);
        if (rekeyed) {
          finalUser = rekeyed;
        }
      }

      if (authSession?.access_token) {
        lumenDb.setUserSupabaseSession(
          finalUser.id,
          authSession.access_token,
          authSession.refresh_token ?? ''
        );
      }

      const token = signToken({
        sub: finalUser.id,
        email: finalUser.email,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
      });

      res.json({
        token,
        user: finalUser,
        supabaseAuthSynced: true,
        databaseProvider: lumenDb.getProvider(),
      });
    } catch (err) {
      console.error('Link Supabase error:', err);
      res.status(500).json({ error: 'Erro ao vincular conta ao Supabase Auth.' });
    }
  });

  app.delete('/api/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await lumenDb.deleteUserAccount(req.userId!);
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete account error:', err);
      res.status(500).json({ error: 'Erro ao excluir conta.' });
    }
  });

  /* ---------------- HEALTH & SCHEMA STATUS ---------------- */
  app.get('/api/health', async (_req: Request, res: Response) => {
    const [tablesReady, counts] = await Promise.all([
      lumenDb.checkSupabaseTablesReady(),
      lumenDb.getRowCountDiagnostics(),
    ]);
    res.json({
      ok: true,
      provider: lumenDb.getProvider(),
      supabaseAuthConfigured: lumenDb.isSupabaseAuthConfigured(),
      hasDbUrlConfigured: lumenDb.hasDbUrlConfigured(),
      postgresActive: lumenDb.isPostgresActive(),
      postgresError: lumenDb.getLastPostgresError(),
      lastAuthError: lumenDb.getLastAuthError(),
      tablesReady,
      projectHost: lumenDb.getProjectHost(),
      ...counts,
    });
  });

  app.get('/api/schema/status', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const [tablesReady, supabaseAuthSynced] = await Promise.all([
      lumenDb.checkSupabaseTablesReady(req.userId!),
      lumenDb.isUserInAuthUsers(req.userId!),
    ]);
    res.json({
      provider: lumenDb.getProvider(),
      supabaseConnected: lumenDb.isSupabaseActive(),
      supabaseAuthConfigured: lumenDb.isSupabaseAuthConfigured(),
      supabaseAuthSynced,
      hasDbUrlConfigured: lumenDb.hasDbUrlConfigured(),
      postgresError: lumenDb.getLastPostgresError(),
      lastAuthError: lumenDb.getLastAuthError(),
      tablesReady,
      projectHost: lumenDb.getProjectHost(),
      tablesCount: 7,
    });
  });

  app.get('/api/schema/sql', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    res.json({ sql: LUMEN_SCHEMA_SQL });
  });

  app.post('/api/schema/sync', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await lumenDb.syncSchema(req.userId!);
      res.json(result);
    } catch (err) {
      console.error('Schema sync error:', err);
      res.status(500).json({ error: 'Falha ao sincronizar tabelas e dados no Supabase.' });
    }
  });

  /* ---------------- ISOLATED FINANCIAL DATA ---------------- */
  app.get('/api/data', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const data = await lumenDb.getUserData(req.userId!);
      res.json(data);
    } catch (err) {
      console.error('Load data error:', err);
      res.status(500).json({ error: 'Erro ao carregar dados financeiros.' });
    }
  });

  app.post('/api/data/clear', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await lumenDb.clearUserData(req.userId!);
      res.json({ ok: true });
    } catch (err) {
      console.error('Clear data error:', err);
      res.status(500).json({ error: 'Erro ao limpar dados.' });
    }
  });

  /* ---------------- ACCOUNTS CRUD ---------------- */
  app.post('/api/accounts', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!isNonEmptyString(b.name) || !isNonEmptyString(b.institution) || !isValidCents(b.initialBalanceCents)) {
      res.status(400).json({ error: 'Dados da conta inválidos.' });
      return;
    }
    const account: Account = {
      id: `acc_${crypto.randomUUID()}`,
      name: b.name.trim(),
      institution: b.institution.trim(),
      kind: ['checking', 'savings', 'investment', 'wallet'].includes(b.kind) ? b.kind : 'checking',
      initialBalanceCents: b.initialBalanceCents,
      yieldLabel: isNonEmptyString(b.yieldLabel) ? b.yieldLabel.trim() : undefined,
    };
    const saved = await lumenDb.upsertAccount(req.userId!, account, false);
    res.status(201).json(saved);
  });

  app.put('/api/accounts/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!isNonEmptyString(b.name) || !isNonEmptyString(b.institution) || !isValidCents(b.initialBalanceCents)) {
      res.status(400).json({ error: 'Dados da conta inválidos.' });
      return;
    }
    const account: Account = {
      id: req.params.id,
      name: b.name.trim(),
      institution: b.institution.trim(),
      kind: ['checking', 'savings', 'investment', 'wallet'].includes(b.kind) ? b.kind : 'checking',
      initialBalanceCents: b.initialBalanceCents,
      yieldLabel: isNonEmptyString(b.yieldLabel) ? b.yieldLabel.trim() : undefined,
    };
    const saved = await lumenDb.upsertAccount(req.userId!, account, true);
    res.json(saved);
  });

  app.delete('/api/accounts/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    await lumenDb.deleteAccount(req.userId!, req.params.id);
    res.json({ ok: true });
  });

  /* ---------------- CARDS CRUD ---------------- */
  app.post('/api/cards', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!isNonEmptyString(b.name) || !isNonEmptyString(b.issuer) || !isValidCents(b.limitCents)) {
      res.status(400).json({ error: 'Dados do cartão inválidos.' });
      return;
    }
    const card: CreditCard = {
      id: `card_${crypto.randomUUID()}`,
      name: b.name.trim(),
      issuer: b.issuer.trim(),
      lastFour: String(b.lastFour ?? '0000').replace(/\D/g, '').slice(-4).padStart(4, '0'),
      limitCents: Math.max(100, b.limitCents),
      closingDay: Math.min(31, Math.max(1, Number(b.closingDay) || 10)),
      dueDay: Math.min(31, Math.max(1, Number(b.dueDay) || 17)),
      network: ['Mastercard', 'Visa', 'Elo', 'Amex'].includes(b.network) ? b.network : 'Mastercard',
    };
    const saved = await lumenDb.upsertCard(req.userId!, card, false);
    res.status(201).json(saved);
  });

  app.put('/api/cards/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!isNonEmptyString(b.name) || !isNonEmptyString(b.issuer) || !isValidCents(b.limitCents)) {
      res.status(400).json({ error: 'Dados do cartão inválidos.' });
      return;
    }
    const card: CreditCard = {
      id: req.params.id,
      name: b.name.trim(),
      issuer: b.issuer.trim(),
      lastFour: String(b.lastFour ?? '0000').replace(/\D/g, '').slice(-4).padStart(4, '0'),
      limitCents: Math.max(100, b.limitCents),
      closingDay: Math.min(31, Math.max(1, Number(b.closingDay) || 10)),
      dueDay: Math.min(31, Math.max(1, Number(b.dueDay) || 17)),
      network: ['Mastercard', 'Visa', 'Elo', 'Amex'].includes(b.network) ? b.network : 'Mastercard',
    };
    const saved = await lumenDb.upsertCard(req.userId!, card, true);
    res.json(saved);
  });

  app.delete('/api/cards/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    await lumenDb.deleteCard(req.userId!, req.params.id);
    res.json({ ok: true });
  });

  app.post('/api/cards/:id/pay', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { accountId } = req.body ?? {};
    if (!isNonEmptyString(accountId)) {
      res.status(400).json({ error: 'Informe a conta pagadora.' });
      return;
    }
    const data = await lumenDb.getUserData(req.userId!);
    const card = data.cards.find((c) => c.id === req.params.id);
    if (!card) {
      res.status(404).json({ error: 'Cartão não encontrado.' });
      return;
    }
    const openAmount = data.transactions
      .filter((t) => t.cardId === card.id && t.type === 'expense' && t.status === 'pending')
      .reduce((sum, t) => sum + t.amountCents, 0);

    if (openAmount <= 0) {
      res.status(400).json({ error: 'Não há fatura em aberto para este cartão.' });
      return;
    }

    const paymentTx: Transaction = {
      id: `tx_${crypto.randomUUID()}`,
      title: `Pagamento Fatura ${card.issuer} ${card.name}`,
      amountCents: openAmount,
      type: 'expense',
      category: 'Cartão de Crédito',
      accountId,
      date: getTodayISO(),
      status: 'paid',
    };
    await lumenDb.payCardInvoice(req.userId!, card.id, paymentTx);
    res.json({ ok: true, paymentTx });
  });

  /* ---------------- TRANSACTIONS CRUD ---------------- */
  app.post('/api/transactions', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!isNonEmptyString(b.title) || !isValidCents(b.amountCents) || !isNonEmptyString(b.date)) {
      res.status(400).json({ error: 'Dados da transação inválidos.' });
      return;
    }
    const tx: Transaction = {
      id: `tx_${crypto.randomUUID()}`,
      title: b.title.trim(),
      amountCents: Math.abs(b.amountCents),
      type: ['income', 'expense', 'transfer'].includes(b.type) ? b.type : 'expense',
      category: isNonEmptyString(b.category) ? b.category.trim() : 'Outros',
      accountId: String(b.accountId ?? ''),
      targetAccountId: isNonEmptyString(b.targetAccountId) ? b.targetAccountId : undefined,
      cardId: isNonEmptyString(b.cardId) ? b.cardId : undefined,
      date: b.date,
      status: b.status === 'pending' ? 'pending' : 'paid',
      isRecurring: Boolean(b.isRecurring),
      installmentCurrent: typeof b.installmentCurrent === 'number' ? b.installmentCurrent : undefined,
      installmentTotal: typeof b.installmentTotal === 'number' ? b.installmentTotal : undefined,
      notes: isNonEmptyString(b.notes) ? b.notes.trim() : undefined,
    };
    const saved = await lumenDb.upsertTransaction(req.userId!, tx, false);
    res.status(201).json(saved);
  });

  app.put('/api/transactions/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!isNonEmptyString(b.title) || !isValidCents(b.amountCents) || !isNonEmptyString(b.date)) {
      res.status(400).json({ error: 'Dados da transação inválidos.' });
      return;
    }
    const tx: Transaction = {
      id: req.params.id,
      title: b.title.trim(),
      amountCents: Math.abs(b.amountCents),
      type: ['income', 'expense', 'transfer'].includes(b.type) ? b.type : 'expense',
      category: isNonEmptyString(b.category) ? b.category.trim() : 'Outros',
      accountId: String(b.accountId ?? ''),
      targetAccountId: isNonEmptyString(b.targetAccountId) ? b.targetAccountId : undefined,
      cardId: isNonEmptyString(b.cardId) ? b.cardId : undefined,
      date: b.date,
      status: b.status === 'pending' ? 'pending' : 'paid',
      isRecurring: Boolean(b.isRecurring),
      installmentCurrent: typeof b.installmentCurrent === 'number' ? b.installmentCurrent : undefined,
      installmentTotal: typeof b.installmentTotal === 'number' ? b.installmentTotal : undefined,
      notes: isNonEmptyString(b.notes) ? b.notes.trim() : undefined,
    };
    const saved = await lumenDb.upsertTransaction(req.userId!, tx, true);
    res.json(saved);
  });

  app.patch('/api/transactions/:id/toggle', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    await lumenDb.toggleTransactionStatus(req.userId!, req.params.id);
    res.json({ ok: true });
  });

  app.delete('/api/transactions/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    await lumenDb.deleteTransaction(req.userId!, req.params.id);
    res.json({ ok: true });
  });

  /* ---------------- SUBSCRIPTIONS CRUD ---------------- */
  app.post('/api/subscriptions', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!isNonEmptyString(b.name) || !isValidCents(b.amountCents) || !isNonEmptyString(b.nextBillingDate)) {
      res.status(400).json({ error: 'Dados da assinatura inválidos.' });
      return;
    }
    const sub: Subscription = {
      id: `sub_${crypto.randomUUID()}`,
      name: b.name.trim(),
      category: isNonEmptyString(b.category) ? b.category.trim() : 'Assinaturas',
      amountCents: Math.abs(b.amountCents),
      billingCycle: b.billingCycle === 'yearly' ? 'yearly' : 'monthly',
      nextBillingDate: b.nextBillingDate,
      cardId: isNonEmptyString(b.cardId) ? b.cardId : undefined,
      accountId: isNonEmptyString(b.accountId) ? b.accountId : undefined,
      status: b.status === 'canceled' ? 'canceled' : 'active',
    };
    const saved = await lumenDb.upsertSubscription(req.userId!, sub, false);
    res.status(201).json(saved);
  });

  app.put('/api/subscriptions/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!isNonEmptyString(b.name) || !isValidCents(b.amountCents) || !isNonEmptyString(b.nextBillingDate)) {
      res.status(400).json({ error: 'Dados da assinatura inválidos.' });
      return;
    }
    const sub: Subscription = {
      id: req.params.id,
      name: b.name.trim(),
      category: isNonEmptyString(b.category) ? b.category.trim() : 'Assinaturas',
      amountCents: Math.abs(b.amountCents),
      billingCycle: b.billingCycle === 'yearly' ? 'yearly' : 'monthly',
      nextBillingDate: b.nextBillingDate,
      cardId: isNonEmptyString(b.cardId) ? b.cardId : undefined,
      accountId: isNonEmptyString(b.accountId) ? b.accountId : undefined,
      status: b.status === 'canceled' ? 'canceled' : 'active',
    };
    const saved = await lumenDb.upsertSubscription(req.userId!, sub, true);
    res.json(saved);
  });

  app.patch('/api/subscriptions/:id/toggle', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    await lumenDb.toggleSubscriptionStatus(req.userId!, req.params.id);
    res.json({ ok: true });
  });

  app.delete('/api/subscriptions/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    await lumenDb.deleteSubscription(req.userId!, req.params.id);
    res.json({ ok: true });
  });

  /* ---------------- BUDGETS CRUD ---------------- */
  app.post('/api/budgets', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!isNonEmptyString(b.category) || !isValidCents(b.limitCents)) {
      res.status(400).json({ error: 'Dados do orçamento inválidos.' });
      return;
    }
    const budget: Budget = {
      id: `bud_${crypto.randomUUID()}`,
      category: b.category.trim(),
      limitCents: Math.max(100, b.limitCents),
    };
    const saved = await lumenDb.upsertBudget(req.userId!, budget, false);
    res.status(201).json(saved);
  });

  app.put('/api/budgets/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!isNonEmptyString(b.category) || !isValidCents(b.limitCents)) {
      res.status(400).json({ error: 'Dados do orçamento inválidos.' });
      return;
    }
    const budget: Budget = {
      id: req.params.id,
      category: b.category.trim(),
      limitCents: Math.max(100, b.limitCents),
    };
    const saved = await lumenDb.upsertBudget(req.userId!, budget, true);
    res.json(saved);
  });

  app.delete('/api/budgets/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    await lumenDb.deleteBudget(req.userId!, req.params.id);
    res.json({ ok: true });
  });

  /* ---------------- GOALS CRUD ---------------- */
  app.post('/api/goals', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!isNonEmptyString(b.title) || !isValidCents(b.targetCents) || !isNonEmptyString(b.targetDate)) {
      res.status(400).json({ error: 'Dados da meta inválidos.' });
      return;
    }
    const goal: Goal = {
      id: `goal_${crypto.randomUUID()}`,
      title: b.title.trim(),
      targetCents: Math.max(100, b.targetCents),
      currentCents: isValidCents(b.currentCents) ? Math.max(0, b.currentCents) : 0,
      monthlyTargetCents: isValidCents(b.monthlyTargetCents) ? Math.max(0, b.monthlyTargetCents) : 0,
      targetDate: b.targetDate,
    };
    const saved = await lumenDb.upsertGoal(req.userId!, goal, false);
    res.status(201).json(saved);
  });

  app.put('/api/goals/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (!isNonEmptyString(b.title) || !isValidCents(b.targetCents) || !isNonEmptyString(b.targetDate)) {
      res.status(400).json({ error: 'Dados da meta inválidos.' });
      return;
    }
    const goal: Goal = {
      id: req.params.id,
      title: b.title.trim(),
      targetCents: Math.max(100, b.targetCents),
      currentCents: isValidCents(b.currentCents) ? Math.max(0, b.currentCents) : 0,
      monthlyTargetCents: isValidCents(b.monthlyTargetCents) ? Math.max(0, b.monthlyTargetCents) : 0,
      targetDate: b.targetDate,
    };
    const saved = await lumenDb.upsertGoal(req.userId!, goal, true);
    res.json(saved);
  });

  app.post('/api/goals/:id/contribute', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { amountCents } = req.body ?? {};
    if (!isValidCents(amountCents) || amountCents <= 0) {
      res.status(400).json({ error: 'Valor de aporte inválido.' });
      return;
    }
    await lumenDb.contributeGoal(req.userId!, req.params.id, amountCents);
    res.json({ ok: true });
  });

  app.delete('/api/goals/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    await lumenDb.deleteGoal(req.userId!, req.params.id);
    res.json({ ok: true });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint da API não encontrado.' });
  });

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
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
