import type express from 'express';
import type { Request, Response } from 'express';
import {
  DbHttpError,
  hashPassword,
  lumenDb,
  toPublicProfile,
  toUserMetadataPayload,
  verifyPassword,
  type StoredUserRecord,
  type UserProfile,
} from '../db.ts';
// Direto de shared.ts (a fachada db.ts não reexporta estes dois):
// rehash transparente e blocklist são server-side.
import {
  needsPasswordRehash,
  weakPasswordError,
} from '../db/shared.ts';
import { createSupabaseAnonClient } from '../supabaseConfig.ts';
import {
  PASSWORD_INPUT_MAX_LENGTH,
  validateEmail,
  validateFullName,
  validatePassword,
} from '../../src/utils/authValidation.ts';
import {
  FORGOT_PASSWORD_GENERIC_MESSAGE,
  isPlausibleAccessToken,
  RESET_LINK_INVALID_MESSAGE,
  resolvePasswordResetRedirectUrl,
} from '../../src/utils/passwordRecovery.ts';
import { resolveEmailConfirmationRedirectUrl } from '../../src/utils/emailConfirmation.ts';
import { validateProfilePatchFields } from '../../src/utils/profileValidation.ts';
import { validatePreferencesPatch } from '../../src/utils/preferences.ts';
import { TERMS_VERSION } from '../../src/utils/termsVersion.ts';
import { logError, logNotice } from '../logError.ts';
import {
  accessTokenAmrMethods,
  asyncHandler,
  clearSessionCookie,
  getTodayISO,
  isAuthRateLimited,
  isEmailProofAccessToken,
  isNonEmptyString,
  isNonNegativeCents,
  issueSessionCookie,
  logAuthAudit,
  recordAuthFailure,
  requireAuth,
  requireCurrentPassword,
  sendRateLimited,
  signOutSupabaseGlobal,
  supabaseAuthFetch,
  waitMinimumResponseTime,
  type AuthenticatedRequest,
} from '../http.ts';

/*
 * Resposta única do cadastro: e-mail novo e e-mail que já tem conta
 * recebem o MESMO status e corpo, sem sessão automática para nenhum
 * dos dois — senão o 409 (ou o cookie) vira oráculo de enumeração,
 * contradizendo o forgot-password genérico. Quem cadastrou entra
 * logo em seguida pelo login com a senha que acabou de escolher;
 * quem já tinha conta não ganha sessão, a conta não é alterada e a
 * senha digitada no cadastro repetido não vira a senha dela.
 * (Sem depender de e-mail: SMTP está pausado por decisão do dono.)
 */
export const REGISTER_GENERIC_MESSAGE =
  'Se o e-mail estiver disponível, sua conta foi criada. Entre com o e-mail e a senha que você cadastrou; se você já tinha uma conta, entre normalmente ou recupere a senha.';

/**
 * Piso de tempo da resposta de login recusado: cobre a verificação
 * scrypt v2 (~0,5s) para conta existente e inexistente responderem
 * no mesmo tempo (anti-enumeração por relógio).
 */
const LOGIN_FAILURE_FLOOR_MS = 900;

/* ---------------- LOGIN: caminhos de autenticação ----------------
 * A rota /login só orquestra: authenticateLocal (hash local +
 * sincronização), authenticateViaSupabase (senha conhecida pelo
 * Supabase Auth, linha local re-sincronizada) e syncToSupabase
 * (migração de conta local antiga). O perfil público sai sempre de
 * toPublicProfile — montá-lo à mão em cada caminho já esqueceu
 * campo novo uma vez (preferences).
 */

type SupabaseAnonClient = NonNullable<
  ReturnType<typeof createSupabaseAnonClient>
>;
type SupabaseSession = { access_token: string; refresh_token?: string | null };

interface LoginContext {
  req: Request;
  email: string;
  password: string;
  storedUser: StoredUserRecord | null;
  supabase: SupabaseAnonClient | null;
}

type SupabaseLoginResult =
  | { kind: 'authenticated'; user: UserProfile }
  | { kind: 'rejected'; status: number; error: string }
  | { kind: 'no-match' };

async function persistSupabaseSession(
  userId: string,
  session: SupabaseSession | null | undefined
): Promise<void> {
  if (!session?.access_token) return;
  await lumenDb.setUserSupabaseSession(
    userId,
    session.access_token,
    session.refresh_token ?? ''
  );
}

/**
 * Senha confere com o hash local? Devolve o perfil público já
 * sincronizado com o Supabase Auth; null se não há linha local ou
 * a senha não confere (aí quem decide é authenticateViaSupabase).
 */
async function authenticateLocal(
  ctx: LoginContext
): Promise<UserProfile | null> {
  if (!ctx.storedUser) return null;
  const matched = await verifyPassword(ctx.password, ctx.storedUser.passwordHash);
  if (!matched) return null;
  // Rehash transparente: hash legado (salt:hash, custo antigo) vira
  // v2 com custo atual agora que a senha em texto puro conferiu.
  // Sem plainPasswordForAuthSync — a senha não mudou no Auth.
  // Falha aqui não tranca o login: loga e tenta de novo no próximo.
  if (needsPasswordRehash(ctx.storedUser.passwordHash)) {
    try {
      await lumenDb.updateUserPassword(
        ctx.storedUser.id,
        await hashPassword(ctx.password)
      );
    } catch (rehashErr) {
      logNotice('[Lumen Auth] Rehash de senha no login falhou:', rehashErr);
    }
  }
  return syncToSupabase(ctx, toPublicProfile(ctx.storedUser));
}

/**
 * Auto-sync & migrate existing local accounts into Supabase Auth on
 * login. Falha de sincronização nunca impede a entrada: registra o
 * aviso e devolve o perfil como está (rekeyado, se o Auth tiver
 * outro id para o mesmo e-mail).
 */
async function syncToSupabase(
  ctx: LoginContext,
  profile: UserProfile
): Promise<UserProfile> {
  const { supabase, email, password } = ctx;
  if (!supabase) return profile;
  let user = profile;
  try {
    let authUser = null;
    let authSession = null;

    const { data: signInData, error: signInErr } =
      await supabase.auth.signInWithPassword({ email, password });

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
        email,
        password,
        options: {
          emailRedirectTo: resolveEmailConfirmationRedirectUrl(
            ctx.req.headers.origin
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
        await persistSupabaseSession(user.id, authSession);
        await lumenDb.syncUserWithRlsIfAvailable(user.id).catch(() => {});
      }
    }
  } catch (syncErr) {
    lumenDb.setLastAuthError(
      syncErr instanceof Error ? syncErr.message : String(syncErr)
    );
    logNotice('[Lumen Auth] Supabase login sync notice:', syncErr);
  }
  return user;
}

/**
 * If user isn't in lumen_users yet OR their local password_hash is
 * empty/outdated, authenticate directly against Supabase Auth and
 * re-sync the database row. 'rejected' é resposta definitiva do
 * Auth (e-mail não confirmado, rate limit dele); 'no-match' cai no
 * 401 genérico da rota, com tempo mínimo.
 */
async function authenticateViaSupabase(
  ctx: LoginContext
): Promise<SupabaseLoginResult> {
  const { supabase, email, password, storedUser } = ctx;
  if (!supabase) return { kind: 'no-match' };

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (!error && data.user) {
    lumenDb.setLastAuthError(null);
    const user = storedUser
      ? await resyncStoredUser(ctx, data.user.id, data.session)
      : await adoptSupabaseUser(ctx, data.user, data.session);
    return { kind: 'authenticated', user };
  }

  const msg = error?.message?.toLowerCase() ?? '';
  if (msg.includes('email not confirmed')) {
    // Só chega aqui com a senha certa no Supabase: revelar a
    // confirmação pendente não vira oráculo para quem não sabe a
    // senha (a mensagem genérica cobre esse caso).
    return {
      kind: 'rejected',
      status: 401,
      error: 'Confirme o seu e-mail no link enviado antes de entrar.',
    };
  }
  if (msg.includes('rate limit') || msg.includes('too many')) {
    return {
      kind: 'rejected',
      status: 429,
      error:
        'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.',
    };
  }
  return { kind: 'no-match' };
}

/** Linha local existe, mas a senha válida é a do Supabase: atualiza o hash e rekeya se preciso. */
async function resyncStoredUser(
  ctx: LoginContext,
  supabaseUserId: string,
  session: SupabaseSession | null
): Promise<UserProfile> {
  const storedUser = ctx.storedUser!;
  await lumenDb.updateUserPassword(
    storedUser.id,
    await hashPassword(ctx.password),
    ctx.password
  );
  let syncedUser = toPublicProfile(storedUser);
  if (supabaseUserId !== storedUser.id) {
    const rekeyed = await lumenDb.rekeyLocalUserId(
      storedUser.id,
      supabaseUserId
    );
    if (rekeyed) syncedUser = rekeyed;
  }
  await persistSupabaseSession(syncedUser.id, session);
  return syncedUser;
}

/**
 * Nenhuma linha com esse e-mail: ou o UUID já existe localmente
 * (e-mail trocado no Auth — atualiza a linha) ou a conta nasce
 * agora a partir dos metadados do Supabase.
 */
async function adoptSupabaseUser(
  ctx: LoginContext,
  supabaseUser: { id: string; user_metadata?: Record<string, unknown> },
  session: SupabaseSession | null
): Promise<UserProfile> {
  const { email, password } = ctx;
  // No row matched the e-mail; check if UUID already exists (e.g. email updated in Auth)
  const existingById = await lumenDb.findUserById(supabaseUser.id);
  const meta = supabaseUser.user_metadata ?? {};
  const displayName =
    typeof meta.name === 'string' && meta.name.trim()
      ? meta.name.trim()
      : existingById?.name || (email.split('@')[0] ?? '');

  let profile: UserProfile;
  if (existingById) {
    await lumenDb.updateUserPassword(
      existingById.id,
      await hashPassword(password),
      password
    );
    profile =
      (await lumenDb.updateUserProfile(existingById.id, {
        email,
        name: displayName,
      })) ?? existingById;
  } else {
    profile = await lumenDb.createUser({
      id: supabaseUser.id,
      name: displayName,
      email,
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

  await persistSupabaseSession(profile.id, session);
  return profile;
}

export function registerAuthRoutes(app: express.Express): void {
/* ---------------- AUTH ROUTES ---------------- */
app.post('/api/auth/register', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const { name, email, password, acceptedTerms } = req.body ?? {};
    const nameStr = typeof name === 'string' ? name : '';
    const emailStr = typeof email === 'string' ? email : '';
    const passwordStr = typeof password === 'string' ? password : '';

    if (await isAuthRateLimited(req, emailStr, 'register')) {
      sendRateLimited(res, req, 'register', emailStr);
      return;
    }
    const nameCheck = validateFullName(nameStr);
    const emailCheck = validateEmail(emailStr);
    const passwordCheck = validatePassword(passwordStr);
    // Blocklist server-side (comuns PT/EN, nome/e-mail/"lumen"):
    // validada junto com os campos, antes de olhar se o e-mail
    // existe — mesma resposta para conta nova ou repetida.
    const weakError = passwordCheck.valid
      ? weakPasswordError(passwordStr, {
          email: emailCheck.normalized,
          name: nameCheck.normalized,
        })
      : null;
    if (weakError) {
      passwordCheck.valid = false;
      passwordCheck.error = weakError;
    }
    // Aceite explícito de Termos/Privacidade, validado junto com os
    // campos e ANTES de olhar se o e-mail existe: sem aceite, a
    // resposta é o mesmo 400 para e-mail novo ou já cadastrado —
    // a anti-enumeração da resposta genérica fica intacta.
    const termsError =
      acceptedTerms === true
        ? null
        : 'Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.';

    if (
      !nameCheck.valid ||
      !emailCheck.valid ||
      !passwordCheck.valid ||
      termsError
    ) {
      const firstError =
        nameCheck.error ||
        emailCheck.error ||
        passwordCheck.error ||
        termsError ||
        'Verifique os campos informados.';
      res.status(400).json({
        error: firstError,
        fieldErrors: {
          ...(nameCheck.error ? { name: nameCheck.error } : {}),
          ...(emailCheck.error ? { email: emailCheck.error } : {}),
          ...(passwordCheck.error ? { password: passwordCheck.error } : {}),
          ...(termsError ? { terms: termsError } : {}),
        },
      });
      return;
    }

    const existing = await lumenDb.findUserByEmail(emailCheck.normalized);
    if (existing) {
      // Mesmo custo de CPU (scrypt) e mesmo tempo mínimo do caminho
      // de conta nova: nada de revelar pelo relógio. O hash é
      // descartado — a senha digitada NÃO altera a conta existente.
      await hashPassword(passwordStr);
      await waitMinimumResponseTime(startedAt, 1000);
      res.json({ ok: true, message: REGISTER_GENERIC_MESSAGE });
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
          // Existe no Supabase Auth mas não localmente: mesma
          // resposta genérica e NENHUMA conta local criada com a
          // senha digitada (isso viraria a senha de outra pessoa).
          await hashPassword(passwordStr);
          await waitMinimumResponseTime(startedAt, 1000);
          res.json({ ok: true, message: REGISTER_GENERIC_MESSAGE });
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
          await lumenDb.setUserSupabaseSession(
            data.user.id,
            data.session.access_token,
            data.session.refresh_token ?? ''
          );
        }
      }
    }

    const createdUser: UserProfile = await lumenDb.createUser({
      id: supabaseUserId,
      name: nameCheck.normalized,
      email: emailCheck.normalized,
      passwordHash: await hashPassword(passwordStr),
      // Prova do aceite (migração 010): só nasce aqui, no cadastro
      // com aceite explícito — login/adoção via Supabase não grava.
      termsAcceptedAt: new Date().toISOString(),
      termsVersion: TERMS_VERSION,
    });
    // A sessão foi guardada antes de o usuário existir (FK da linha
    // persistida); agora que ele existe, persiste de verdade.
    await lumenDb.persistUserSupabaseSession(createdUser.id);

    // Sem sessão automática: emitir cookie só para e-mail novo
    // revelaria a existência pelo header. A entrada é pelo login,
    // com a senha recém-cadastrada.
    await waitMinimumResponseTime(startedAt, 1000);
    res.json({ ok: true, message: REGISTER_GENERIC_MESSAGE });
  } catch (err) {
    // Corrida de dois cadastros simultâneos com o mesmo e-mail: o
    // perdedor recebe a mesma resposta genérica, não um 500/409
    // que revelaria a conta recém-criada.
    const code = (err as { code?: unknown })?.code;
    const message = err instanceof Error ? err.message.toLowerCase() : '';
    if (
      code === '23505' ||
      message.includes('duplicate') ||
      message.includes('already exists') ||
      message.includes('unique')
    ) {
      await waitMinimumResponseTime(startedAt, 1000);
      res.json({ ok: true, message: REGISTER_GENERIC_MESSAGE });
      return;
    }
    logError('Register error:', err);
    res.status(500).json({ error: 'Erro ao criar conta.' });
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const { email, password, rememberMe } = req.body ?? {};
    if (!isNonEmptyString(email) || typeof password !== 'string' || password.length === 0) {
      res.status(400).json({ error: 'Informe e-mail e senha.' });
      return;
    }
    if (rememberMe !== undefined && typeof rememberMe !== 'boolean') {
      res.status(400).json({ error: 'Informe e-mail e senha.' });
      return;
    }
    // "Manter conectado": marcado (padrão da tela e de quem não
    // manda o campo) = 30 dias deslizante; desmarcado = 12 horas.
    // O tipo vai assinado no token — o cliente não estica o prazo.
    const sessionKind = rememberMe === false ? 'short' : 'long';

    const normalizedEmail = email.trim().toLowerCase();
    if (await isAuthRateLimited(req, normalizedEmail, 'login')) {
      sendRateLimited(res, req, 'login', normalizedEmail);
      return;
    }
    // Teto de entrada (senha/e-mail gigantes não gastam scrypt nem
    // consulta): mesma resposta genérica de credencial incorreta,
    // com piso de tempo e falha registrada no rate limit.
    if (
      password.length > PASSWORD_INPUT_MAX_LENGTH ||
      normalizedEmail.length > 254
    ) {
      const crossed = await recordAuthFailure(req, normalizedEmail);
      logAuthAudit('login_failure', req, { email: normalizedEmail });
      await waitMinimumResponseTime(startedAt, LOGIN_FAILURE_FLOOR_MS);
      if (crossed) {
        sendRateLimited(res, req, 'login', normalizedEmail);
        return;
      }
      res.status(401).json({ error: 'E-mail ou senha incorretos.' });
      return;
    }
    const ctx: LoginContext = {
      req,
      email: normalizedEmail,
      password,
      storedUser: await lumenDb.findUserByEmail(normalizedEmail),
      supabase: createSupabaseAnonClient(),
    };

    // 1) Senha confere com o hash local: entra e sincroniza a conta
    //    com o Supabase Auth (migração de contas antigas). Sucesso
    //    não soma no rate limit de falhas.
    const localUser = await authenticateLocal(ctx);
    if (localUser) {
      logAuthAudit('login_success', req, {
        email: normalizedEmail,
        userId: localUser.id,
      });
      await issueSessionCookie(req, res, localUser, sessionKind);
      res.json({ user: localUser });
      return;
    }

    // 2) Não confere (ou não há linha local): o Supabase Auth pode
    //    conhecer a senha — autentica lá e re-sincroniza a linha.
    const viaSupabase = await authenticateViaSupabase(ctx);
    if (viaSupabase.kind === 'authenticated') {
      logAuthAudit('login_success', req, {
        email: normalizedEmail,
        userId: viaSupabase.user.id,
      });
      await issueSessionCookie(req, res, viaSupabase.user, sessionKind);
      res.json({ user: viaSupabase.user });
      return;
    }
    if (viaSupabase.kind === 'rejected') {
      // E-mail não confirmado = senha certa: não conta como falha.
      res.status(viaSupabase.status).json({ error: viaSupabase.error });
      return;
    }

    if (!ctx.supabase && lumenDb.getProvider() === 'isolated_local' && process.env.VERCEL) {
      res.status(503).json({
        error:
          'Serviço de autenticação temporariamente indisponível. Tente novamente em instantes.',
      });
      return;
    }

    // Senha errada (ou conta inexistente): registra a falha nos
    // baldes compartilhados; se cruzou o teto, já responde 429.
    // Mesma resposta e tempo mínimo exista ou não a conta: sem
    // usuário local não há scrypt, e o relógio não pode virar
    // oráculo de enumeração. O piso cobre a verificação v2
    // (~0,5s medidos) com folga.
    const crossed = await recordAuthFailure(req, normalizedEmail);
    logAuthAudit('login_failure', req, { email: normalizedEmail });
    await waitMinimumResponseTime(startedAt, LOGIN_FAILURE_FLOOR_MS);
    if (crossed) {
      sendRateLimited(res, req, 'login', normalizedEmail);
      return;
    }
    res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  } catch (err) {
    logError('Login error:', err);
    res.status(500).json({ error: 'Erro ao autenticar.' });
  }
});

/*
 * Logout comum sai SÓ deste aparelho: limpa o cookie e pronto.
 * Não bumpa session_version nem apaga a sessão Supabase persistida
 * — sair no celular não pode derrubar o computador (auditoria 1e).
 * Revogar tudo é o "Sair de todos os aparelhos" (logout-all, com
 * senha), troca de senha e reset.
 */
app.post(
  '/api/auth/logout',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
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

  // Namespace e tetos próprios, mais estritos que o login: cada
  // tentativa pode disparar e-mail para a vítima.
  if (await isAuthRateLimited(req, emailCheck.normalized || emailRaw, 'forgot')) {
    sendRateLimited(res, req, 'forgot', emailCheck.normalized || emailRaw);
    return;
  }
  // Audit igual exista ou não a conta (e-mail só hasheado).
  logAuthAudit('password_forgot_requested', req, {
    email: emailCheck.normalized || emailRaw,
  });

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
    // Sem e-mail conhecido antes de validar o token: null pula o
    // balde por e-mail (nada de balde global) e valem par + IP, no
    // namespace próprio do reset.
    if (await isAuthRateLimited(req, null, 'reset')) {
      sendRateLimited(res, req, 'reset');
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
    // O token precisa provar posse do e-mail (claim amr de
    // recovery/otp/magiclink): sessão comum de senha/OAuth roubada
    // não redefine a senha sem saber a atual. Claim ausente não
    // bloqueia (formato do GoTrue pode mudar), mas fica auditado.
    if (!isEmailProofAccessToken(accessToken)) {
      logAuthAudit('password_reset_failure', req, { action: 'amr_not_email_proof' });
      res.status(400).json({ error: RESET_LINK_INVALID_MESSAGE });
      return;
    }
    if (!accessTokenAmrMethods(accessToken)) {
      logAuthAudit('password_reset_no_amr_claim', req, {});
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

    // 2b) Blocklist e "nova diferente da atual" antes de tocar no
    //     Auth: quem tem o link não troca para senha comum nem para
    //     a mesma senha (a atual é conferida contra o hash local).
    const weakError = weakPasswordError(newPassword, {
      email: supabaseEmail,
      name: localUser.name,
    });
    if (weakError) {
      res.status(400).json({
        error: weakError,
        fieldErrors: { password: weakError },
      });
      return;
    }
    const storedForReset = await lumenDb.findUserWithHashById(localUser.id);
    if (
      storedForReset?.passwordHash &&
      (await verifyPassword(newPassword, storedForReset.passwordHash))
    ) {
      const sameError = 'A nova senha precisa ser diferente da senha atual.';
      res.status(400).json({
        error: sameError,
        fieldErrors: { password: sameError },
      });
      return;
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

    // 4) Senha nova no login local + encerra sessões antigas. O
    //    sync dentro de updateUserPassword é redundante aqui (o PUT
    //    acima já gravou no Auth), então não é exigido: se a
    //    gravação local falhar, o erro propaga e a senha nova entra
    //    pelo caminho do Supabase, re-sincronizando o hash.
    await lumenDb.updateUserPassword(
      localUser.id,
      await hashPassword(newPassword),
      newPassword
    );
    await lumenDb.bumpSessionVersion(localUser.id);
    // Revoga também as sessões do GoTrue (refresh tokens antigos e
    // o próprio token de recovery), best-effort.
    await signOutSupabaseGlobal(localUser.id, accessToken);
    await lumenDb.clearUserSupabaseSession(localUser.id);
    logAuthAudit('password_reset', req, {
      email: supabaseEmail,
      userId: localUser.id,
    });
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
      normalizedEmail = emailCheck.normalized;
      emailChanged = normalizedEmail !== currentUser.email.toLowerCase();
      if (emailChanged) {
        // Troca de e-mail exige reautenticação com a senha atual,
        // com rate limit por usuário+IP (requireCurrentPassword):
        // 400 sem senha, 403 errada sem deslogar, 429 se insistir.
        if (
          !(await requireCurrentPassword(
            req,
            res,
            'Informe a senha atual para trocar o e-mail.'
          ))
        ) {
          return;
        }
        // O conflito só é revelado DEPOIS da reautenticação: antes
        // dela, qualquer sessão (aparelho desbloqueado, conta
        // descartável) sondava quais e-mails têm conta pelo 409.
        const existingWithEmail =
          await lumenDb.findUserByEmail(emailCheck.normalized);
        if (existingWithEmail && existingWithEmail.id !== req.userId) {
          res.status(409).json({
            error: 'Este e-mail já está em uso por outra conta.',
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
    // Campos livres (cor do avatar, telefone, cidade, ocupação,
    // nascimento, bio, campos personalizados): formato e tamanho
    // validados antes de gravar — inválido é 400 sem tocar no perfil.
    // A cor do avatar só aceita a lista permitida da UI.
    const patchCheck = validateProfilePatchFields(b, getTodayISO());
    if (!patchCheck.valid) {
      res.status(400).json({ error: patchCheck.error });
      return;
    }

    const updated = await lumenDb.updateUserProfile(req.userId!, {
      name: normalizedName,
      email: normalizedEmail,
      ...patchCheck.fields,
      monthlyIncomeCents:
        b.monthlyIncomeCents === null
          ? null
          : typeof b.monthlyIncomeCents === 'number'
          ? b.monthlyIncomeCents
          : undefined,
    });

    if (!updated) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    if (emailChanged) {
      // Invalida sessões antigas e reemite o cookie desta sessão.
      await lumenDb.bumpSessionVersion(req.userId!);
      logAuthAudit('email_change', req, {
        email: updated.email,
        userId: req.userId,
      });
      await issueSessionCookie(req, res, updated);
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

/**
 * Preferências na conta (tema, lembretes, privacidade), patch parcial com merge
 * no servidor: mudar o tema no celular não apaga os lembretes
 * escolhidos no computador. Rota dedicada (não o PATCH de perfil)
 * para o toggle não passar pela lógica de e-mail/senha nem pela
 * sincronização de metadados do Auth. Chave desconhecida ou valor
 * inválido é 400 sem gravar — ignorar em silêncio esconderia bug.
 */
app.patch('/api/auth/preferences', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const check = validatePreferencesPatch(req.body ?? {});
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    const preferences = await lumenDb.updateUserPreferences(
      req.userId!,
      check.patch
    );
    if (!preferences) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    res.json({ preferences });
  } catch (err) {
    logError('Update preferences error:', err);
    res.status(500).json({ error: 'Erro ao salvar preferências.' });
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
    // Reautenticação com rate limit por usuário+IP: 403 senha
    // errada sem deslogar, 429 se insistir.
    if (
      !(await requireCurrentPassword(
        req,
        res,
        'Informe a senha atual e a nova senha.'
      ))
    ) {
      return;
    }
    if (newPassword === currentPassword) {
      res.status(400).json({
        error: 'A nova senha precisa ser diferente da senha atual.',
      });
      return;
    }
    const stored = await lumenDb.findUserWithHashById(req.userId!);
    if (!stored) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    const weakError = weakPasswordError(newPassword, {
      email: stored.email,
      name: stored.name,
    });
    if (weakError) {
      res.status(400).json({ error: weakError });
      return;
    }
    // Sync com o Auth exigido e ANTES do hash local (ver
    // usersPassword): se o GoTrue não confirmar, nada muda e a
    // senha atual continua valendo — nunca sucesso fingido com a
    // senha antiga viva no Supabase.
    await lumenDb.updateUserPassword(
      req.userId!,
      await hashPassword(newPassword),
      newPassword,
      { requireAuthSync: true }
    );
    // Revoga as sessões do GoTrue (refresh tokens de outros
    // aparelhos), best-effort, antes de apagar a sessão guardada.
    await signOutSupabaseGlobal(req.userId!);
    await lumenDb.clearUserSupabaseSession(req.userId!);
    // Invalida sessões antigas (outros aparelhos) e reemite esta sessão.
    await lumenDb.bumpSessionVersion(req.userId!);
    logAuthAudit('password_change', req, {
      email: stored.email,
      userId: req.userId,
    });
    await issueSessionCookie(req, res, stored);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof DbHttpError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    logError('Change password error:', err);
    res.status(500).json({ error: 'Erro ao alterar senha.' });
  }
});

/*
 * "Sair de todos os aparelhos": bump de session_version revoga
 * TODAS as sessões — inclusive a deste aparelho, como o rótulo
 * promete — e o cookie atual é limpo. Exige a senha atual
 * (400 sem senha, 403 errada sem deslogar), igual às outras ações
 * sensíveis: quem pegou o aparelho desbloqueado não derruba as
 * sessões do dono sem saber a senha.
 */
app.post('/api/auth/logout-all', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (
      !(await requireCurrentPassword(
        req,
        res,
        'Informe a senha atual para sair de todos os aparelhos.'
      ))
    ) {
      return;
    }
    await lumenDb.bumpSessionVersion(req.userId!);
    // Revoga também as sessões do GoTrue em todos os aparelhos.
    await signOutSupabaseGlobal(req.userId!);
    await lumenDb.clearUserSupabaseSession(req.userId!);
    logAuthAudit('logout_all', req, { userId: req.userId });
    clearSessionCookie(req, res);
    res.json({ ok: true });
  } catch (err) {
    logError('Logout all error:', err);
    res.status(500).json({ error: 'Erro ao sair de todos os aparelhos.' });
  }
});

app.delete('/api/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    // Excluir a conta exige reautenticação: digitar EXCLUIR num
    // aparelho desbloqueado não pode apagar tudo sem a senha.
    if (
      !(await requireCurrentPassword(
        req,
        res,
        'Informe a senha atual para excluir a conta.'
      ))
    ) {
      return;
    }
    // Captura o JWT do Auth antes da exclusão (ela apaga a sessão
    // guardada) para revogar as sessões do GoTrue depois.
    const supabaseSession = await lumenDb
      .getUserSupabaseSession(req.userId!)
      .catch(() => null);
    await lumenDb.deleteUserAccount(req.userId!);
    await signOutSupabaseGlobal(
      req.userId!,
      supabaseSession?.accessToken ?? null
    );
    logAuthAudit('account_delete', req, { userId: req.userId });
    clearSessionCookie(req, res);
    res.json({ ok: true });
  } catch (err) {
    logError('Delete account error:', err);
    res.status(500).json({ error: 'Erro ao excluir conta.' });
  }
});
}
