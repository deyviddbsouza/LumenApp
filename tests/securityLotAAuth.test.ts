import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import crypto from 'crypto';
import http from 'http';
import { createApiApp } from '../server.ts';
import { lumenDb } from '../server/db.ts';
import {
  hashPassword,
  needsPasswordRehash,
  toUserMetadataPayload,
  verifyPassword,
  weakPasswordError,
} from '../server/db/shared.ts';
import {
  accessTokenAmrMethods,
  hashAuditIdentifier,
  isEmailProofAccessToken,
  logAuthAudit,
  resetAuthRateLimiterForTests,
} from '../server/http.ts';
import { AuthRateLimiter } from '../server/rateLimit.ts';

/*
 * Lote A de segurança (auth): scrypt v2 + rehash, blocklist,
 * metadados mínimos no Supabase Auth, rate limit por ação contando
 * falhas (sucesso não bloqueia), reautenticação limitada, claim amr
 * no reset e audit log sem PII.
 */

function legacyHash(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err) reject(err);
      else resolve(`${salt}:${derived.toString('hex')}`);
    });
  });
}

describe('scrypt v2 versionado', () => {
  test('hash novo é v2:N:r:p:salt:hash e verifica', async () => {
    const hash = await hashPassword('Cavalo#Trilha9');
    expect(hash).toMatch(/^v2:131072:8:1:[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(await verifyPassword('Cavalo#Trilha9', hash)).toBe(true);
    expect(await verifyPassword('Cavalo#Trilha8', hash)).toBe(false);
    expect(needsPasswordRehash(hash)).toBe(false);
  });

  test('hash legado salt:hash continua verificando e pede rehash', async () => {
    const hash = await legacyHash('SenhaAntiga1!');
    expect(await verifyPassword('SenhaAntiga1!', hash)).toBe(true);
    expect(await verifyPassword('outra', hash)).toBe(false);
    expect(needsPasswordRehash(hash)).toBe(true);
  });

  test('parâmetros adulterados não viram DoS nem verificam', async () => {
    const salt = 'a'.repeat(32);
    const key = 'b'.repeat(128);
    // N absurdo / não-potência-de-dois / formato quebrado: rejeita
    // antes de derivar (resposta rápida, sem alocar memória).
    const started = Date.now();
    expect(await verifyPassword('x', `v2:1073741824:8:1:${salt}:${key}`)).toBe(false);
    expect(await verifyPassword('x', `v2:100000:8:1:${salt}:${key}`)).toBe(false);
    expect(await verifyPassword('x', 'v2:131072:8:1:zz:yy')).toBe(false);
    expect(await verifyPassword('x', '')).toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('blocklist de senhas comuns (server-side)', () => {
  test('barra comuns PT/EN mesmo com enfeite e leetspeak', () => {
    for (const weak of [
      'Senha123!',
      'S3nha#2024',
      'Password1!',
      'Flamengo2024!',
      'Qwerty123!',
      'Brasil#123',
      'Teamo123!',
      'Admin123!',
    ]) {
      expect(weakPasswordError(weak)).not.toBeNull();
    }
  });

  test('barra conter e-mail, nome ou lumen', () => {
    expect(
      weakPasswordError('Deyvid#Forte9', { email: 'deyvid@exemplo.com' })
    ).not.toBeNull();
    expect(
      weakPasswordError('Souza#Forte99', { name: 'Deyvid Souza' })
    ).not.toBeNull();
    expect(weakPasswordError('Lumen#2026x')).not.toBeNull();
  });

  test('senha forte e sem relação pessoal passa', () => {
    expect(
      weakPasswordError('Cavalo#Trilha9Z', {
        email: 'deyvid@exemplo.com',
        name: 'Deyvid Souza',
      })
    ).toBeNull();
  });
});

describe('metadados do Supabase Auth mínimos', () => {
  test('só nome e cor do avatar; nada de CPF/PIX/telefone/renda', () => {
    const payload = toUserMetadataPayload({
      name: 'Deyvid Souza',
      avatarColor: 'amber',
      phone: '11999998888',
      city: 'São Paulo',
      occupation: 'Dev',
      birthDate: '1990-01-01',
      monthlyIncomeCents: 500000,
      bio: 'oi',
      customFields: [{ id: '1', label: 'CPF', value: '123.456.789-09' }],
    });
    expect(Object.keys(payload).sort()).toEqual(['avatar_color', 'name']);
    expect(JSON.stringify(payload)).not.toContain('123.456');
    expect(JSON.stringify(payload)).not.toContain('11999998888');
  });
});

describe('rate limit por ação contando falhas', () => {
  test('10 logins certos não bloqueiam o 11º (sucesso não conta)', async () => {
    const limiter = new AuthRateLimiter({ secret: 's', rpcCaller: null });
    for (let i = 0; i < 15; i++) {
      // Tentativa sem recordFailure = sucesso.
      expect(await limiter.isLimited('203.0.113.7', 'dona@exemplo.com', 'login')).toBe(false);
    }
  });

  test('falhas de login bloqueiam ao cruzar o teto', async () => {
    const limiter = new AuthRateLimiter({ secret: 's', rpcCaller: null });
    for (let i = 0; i < 10; i++) {
      expect(await limiter.isLimited('203.0.113.7', 'vitima@exemplo.com', 'login')).toBe(false);
      expect(await limiter.recordFailure('203.0.113.7', 'vitima@exemplo.com', 'login')).toBe(false);
    }
    // 11ª falha cruza o teto do par (10) e já responde bloqueado.
    expect(await limiter.isLimited('203.0.113.7', 'vitima@exemplo.com', 'login')).toBe(false);
    expect(await limiter.recordFailure('203.0.113.7', 'vitima@exemplo.com', 'login')).toBe(true);
    // Seguinte é barrada antes de conferir a senha (peek).
    expect(await limiter.isLimited('203.0.113.7', 'vitima@exemplo.com', 'login')).toBe(true);
    // Outro IP da dona não é barrado pelo par do atacante.
    expect(await limiter.isLimited('198.51.100.9', 'vitima@exemplo.com', 'login')).toBe(false);
  });

  test('forgot é mais estrito e tem namespace próprio', async () => {
    const limiter = new AuthRateLimiter({ secret: 's', rpcCaller: null });
    for (let i = 0; i < 5; i++) {
      expect(await limiter.isLimited('203.0.113.7', 'a@exemplo.com', 'forgot')).toBe(false);
    }
    expect(await limiter.isLimited('203.0.113.7', 'a@exemplo.com', 'forgot')).toBe(true);
    // Estourar o forgot não bloqueia login nem register do mesmo par.
    expect(await limiter.isLimited('203.0.113.7', 'a@exemplo.com', 'login')).toBe(false);
    expect(await limiter.isLimited('203.0.113.7', 'a@exemplo.com', 'register')).toBe(false);
  });

  test('reauth: falhas por usuário+IP bloqueiam; sucessos não', async () => {
    const limiter = new AuthRateLimiter({ secret: 's', rpcCaller: null });
    for (let i = 0; i < 15; i++) {
      expect(await limiter.isReauthLimited('user-1', '203.0.113.7')).toBe(false);
    }
    for (let i = 0; i < 5; i++) {
      expect(await limiter.recordReauthFailure('user-1', '203.0.113.7')).toBe(false);
    }
    expect(await limiter.recordReauthFailure('user-1', '203.0.113.7')).toBe(true);
    expect(await limiter.isReauthLimited('user-1', '203.0.113.7')).toBe(true);
    // Outro usuário no mesmo IP e o mesmo usuário em outro IP (ainda
    // abaixo do teto por usuário) não são barrados pelo par.
    expect(await limiter.isReauthLimited('user-2', '203.0.113.7')).toBe(false);
  });
});

describe('claim amr do token de reset', () => {
  function fakeJwt(payload: Record<string, unknown>): string {
    const enc = (obj: unknown) =>
      Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
    return `${enc({ alg: 'HS256' })}.${enc(payload)}.assinatura`;
  }

  test('sessão comum de senha não prova posse do e-mail', () => {
    const token = fakeJwt({ amr: [{ method: 'password', timestamp: 1 }] });
    expect(accessTokenAmrMethods(token)).toEqual(['password']);
    expect(isEmailProofAccessToken(token)).toBe(false);
  });

  test('recovery/otp/magiclink provam; sem claim não bloqueia', () => {
    expect(isEmailProofAccessToken(fakeJwt({ amr: [{ method: 'recovery' }] }))).toBe(true);
    expect(isEmailProofAccessToken(fakeJwt({ amr: ['otp'] }))).toBe(true);
    expect(isEmailProofAccessToken(fakeJwt({ amr: ['magiclink'] }))).toBe(true);
    expect(accessTokenAmrMethods(fakeJwt({ sub: 'x' }))).toBeNull();
    expect(isEmailProofAccessToken(fakeJwt({ sub: 'x' }))).toBe(true);
  });
});

describe('audit log sem PII', () => {
  test('identificadores hasheados e linha JSON sem e-mail/IP crus', () => {
    const lines: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => lines.push(args.join(' '));
    try {
      logAuthAudit(
        'login_failure',
        { headers: {}, socket: { remoteAddress: '203.0.113.7' } } as never,
        { email: 'alguem@exemplo.com', userId: 'user-123' }
      );
    } finally {
      console.log = original;
    }
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? '{}') as Record<string, string>;
    expect(parsed.type).toBe('lumen_auth_audit');
    expect(parsed.event).toBe('login_failure');
    expect(lines[0]).not.toContain('alguem@exemplo.com');
    expect(lines[0]).not.toContain('203.0.113.7');
    expect(lines[0]).not.toContain('user-123');
    expect(parsed.emailHash).toBe(hashAuditIdentifier('alguem@exemplo.com'));
    expect(parsed.ipHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

/* ---------------- HTTP ---------------- */

let server: http.Server;
let base: string;
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const CSRF = { 'X-Lumen-Client': '1' };
const strongPassword = 'Cavalo#Trilha9Z';

beforeAll(async () => {
  resetAuthRateLimiterForTests();
  const app = await createApiApp();
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  resetAuthRateLimiterForTests();
});

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  json: Record<string, unknown>;
}

function raw(
  method: string,
  pathname: string,
  headers: Record<string, string> = {},
  body?: unknown
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      `${base}${pathname}`,
      {
        method,
        headers: {
          ...(payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': String(Buffer.byteLength(payload)),
              }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c as Buffer));
        res.on('end', () => {
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
          } catch {
            // corpo não-JSON
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function sessionCookie(res: RawResponse): string {
  const setCookie = res.headers['set-cookie'] ?? [];
  const found = setCookie.find((c) => c.startsWith('lumen_session='));
  if (!found) throw new Error('resposta sem cookie lumen_session');
  return found.split(';')[0] ?? '';
}

async function registerAndLogin(email: string): Promise<string> {
  const register = await raw('POST', '/api/auth/register', CSRF, {
    name: 'Usuária Teste Silva',
    email,
    password: strongPassword,
    acceptedTerms: true,
  });
  expect(register.status).toBe(200);
  const login = await raw('POST', '/api/auth/login', CSRF, {
    email,
    password: strongPassword,
  });
  expect(login.status).toBe(200);
  return sessionCookie(login);
}

describe('HTTP: cadastro/troca de senha com blocklist e nova≠atual', () => {
  test('cadastro com senha comum é 400; forte entra', async () => {
    const weak = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Usuária Teste Silva',
      email: `fraca-${suffix}@example.com`,
      password: 'Senha123!',
      acceptedTerms: true,
    });
    expect(weak.status).toBe(400);
    expect(String(weak.json.error)).toContain('muito comum');
  });

  test('troca para a mesma senha ou comum é 400; troca válida vale', async () => {
    const email = `troca-${suffix}@example.com`;
    const cookie = await registerAndLogin(email);

    const same = await raw('POST', '/api/auth/password', { Cookie: cookie, ...CSRF }, {
      currentPassword: strongPassword,
      newPassword: strongPassword,
    });
    expect(same.status).toBe(400);
    expect(String(same.json.error)).toContain('diferente da senha atual');

    const weak = await raw('POST', '/api/auth/password', { Cookie: cookie, ...CSRF }, {
      currentPassword: strongPassword,
      newPassword: 'Flamengo2024!',
    });
    expect(weak.status).toBe(400);

    const wrongCurrent = await raw('POST', '/api/auth/password', { Cookie: cookie, ...CSRF }, {
      currentPassword: 'Errada#12345',
      newPassword: 'Trilha#Nova88Q',
    });
    expect(wrongCurrent.status).toBe(403);

  });

  test('troca válida vale: antiga para de entrar, nova entra', async () => {
    const email = `troca-ok-${suffix}@example.com`;
    const cookie = await registerAndLogin(email);
    const changed = await raw('POST', '/api/auth/password', { Cookie: cookie, ...CSRF }, {
      currentPassword: strongPassword,
      newPassword: 'Trilha#Nova88Q',
    });
    expect(changed.status).toBe(200);

    const oldLogin = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password: strongPassword,
    });
    expect(oldLogin.status).toBe(401);
    const newLogin = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password: 'Trilha#Nova88Q',
    });
    expect(newLogin.status).toBe(200);
  });
});

describe('HTTP: reauth limitada e rehash no login', () => {
  test('excluir conta com senha errada repetida vira 429 sem deslogar antes', async () => {
    const email = `reauth-${suffix}@example.com`;
    const cookie = await registerAndLogin(email);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await raw('DELETE', '/api/auth/profile', { Cookie: cookie, ...CSRF }, {
        currentPassword: 'Errada#12345',
      });
      statuses.push(res.status);
    }
    // 403 nas primeiras, 429 ao cruzar o teto de falhas (5) e depois.
    expect(statuses.slice(0, 5)).toEqual([403, 403, 403, 403, 403]);
    expect(statuses[5]).toBe(429);
    // Sessão continua viva (403/429 não deslogam).
    const me = await raw('GET', '/api/auth/me', { Cookie: cookie });
    expect(me.status).toBe(200);
  });

  test('login com hash legado faz rehash transparente para v2', async () => {
    const email = `legado-${suffix}@example.com`;
    await lumenDb.createUser({
      name: 'Usuário Legado',
      email,
      passwordHash: await legacyHash(strongPassword),
    });
    const login = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password: strongPassword,
    });
    expect(login.status).toBe(200);
    const stored = await lumenDb.findUserByEmail(email);
    expect(stored?.passwordHash).toMatch(/^v2:131072:8:1:/);
  });

  test('senha gigante no login é 401 genérico sem derivar', async () => {
    const started = Date.now();
    const res = await raw('POST', '/api/auth/login', CSRF, {
      email: `gigante-${suffix}@example.com`,
      password: 'x'.repeat(5000),
    });
    expect(res.status).toBe(401);
    expect(res.json).toEqual({ error: 'E-mail ou senha incorretos.' });
    // Piso anti-enumeração (900ms) sem custo de scrypt gigante.
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
