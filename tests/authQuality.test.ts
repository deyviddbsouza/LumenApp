import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import http from 'http';
import { createApiApp } from '../server.ts';
import { hashPassword, lumenDb } from '../server/db.ts';
import { AUTH_IP_RATE_LIMIT_MAX } from '../server/rateLimit.ts';
import { resetAuthRateLimiterForTests } from '../server/http.ts';

/*
 * Testes pedidos na auditoria de qualidade (1a/1d/1e), em nível
 * HTTP (os baldes em si já têm teste unitário em rateLimit.test):
 * - 1a: password spraying — mesmo IP, e-mails diferentes — bate no
 *   balde por IP e recebe 429, mesmo sem repetir e-mail;
 * - 1d: login com usuário existente (senha errada) e inexistente
 *   respondem igual e nenhum dos dois volta antes do piso de tempo
 *   mínimo (o relógio não vira oráculo de enumeração);
 * - 1e: logout comum sai só do aparelho atual — outra sessão do
 *   mesmo usuário continua viva; quem revoga tudo é o logout-all.
 * E o teto novo de senha (1f) não tranca quem já tinha senha longa:
 * cadastro/troca impõem o limite, login continua aceitando.
 *
 * O teste de spraying consome o balde por IP do 127.0.0.1, então ele
 * roda por último neste arquivo E o afterAll zera os contadores em
 * memória: sem isso, os arquivos que rodassem depois deste na suíte
 * (ordem não garantida) recebiam 429 no registro/login.
 */

let server: http.Server;
let base: string;

beforeAll(async () => {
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
  body: string;
  json: Record<string, unknown>;
  elapsedMs: number;
}

function raw(
  method: string,
  pathname: string,
  headers: Record<string, string> = {},
  body?: unknown
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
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
          const text = Buffer.concat(chunks).toString('utf8');
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(text) as Record<string, unknown>;
          } catch {
            // corpo não-JSON: json fica {}
          }
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: text,
            json,
            elapsedMs: Date.now() - startedAt,
          });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const CSRF = { 'X-Lumen-Client': '1' };
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = 'SenhaForte1!';

function sessionCookie(res: RawResponse): string {
  const setCookie = res.headers['set-cookie'] ?? [];
  const found = setCookie.find((c) => c.startsWith('lumen_session='));
  if (!found) throw new Error('resposta sem cookie lumen_session');
  return found.split(';')[0] ?? '';
}

async function registerAndLogin(email: string): Promise<string> {
  const register = await raw('POST', '/api/auth/register', CSRF, {
    name: 'Usuária Qualidade',
    email,
    password,
    acceptedTerms: true,
  });
  expect(register.status).toBe(200);
  const login = await raw('POST', '/api/auth/login', CSRF, { email, password });
  expect(login.status).toBe(200);
  return sessionCookie(login);
}

describe('logout comum não derruba outras sessões (1e)', () => {
  test('sair num aparelho mantém o outro; logout-all revoga tudo', async () => {
    const email = `logout-sessoes-${suffix}@example.com`;
    const cookieA = await registerAndLogin(email);
    // Segundo aparelho: login novo, cookie novo, mesma conta.
    const secondLogin = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password,
    });
    expect(secondLogin.status).toBe(200);
    const cookieB = sessionCookie(secondLogin);

    const logout = await raw('POST', '/api/auth/logout', {
      Cookie: cookieA,
      ...CSRF,
    });
    expect(logout.status).toBe(200);
    const cleared = (logout.headers['set-cookie'] ?? []).find((c) =>
      c.startsWith('lumen_session=')
    );
    expect(
      cleared?.includes('Expires=Thu, 01 Jan 1970') ||
        cleared?.includes('Max-Age=0')
    ).toBe(true);

    // O outro aparelho continua logado.
    const meB = await raw('GET', '/api/auth/me', { Cookie: cookieB });
    expect(meB.status).toBe(200);

    // Sair de todos (com senha) revoga também o outro aparelho.
    const logoutAll = await raw(
      'POST',
      '/api/auth/logout-all',
      { Cookie: cookieB, ...CSRF },
      { currentPassword: password }
    );
    expect(logoutAll.status).toBe(200);
    const meBAfter = await raw('GET', '/api/auth/me', { Cookie: cookieB });
    expect(meBAfter.status).toBe(401);

    // Limpeza.
    const relogin = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password,
    });
    const deleted = await raw(
      'DELETE',
      '/api/auth/profile',
      { Cookie: sessionCookie(relogin), ...CSRF },
      { currentPassword: password }
    );
    expect(deleted.status).toBe(200);
  });
});

describe('tempo de resposta do login não revela a conta (1d)', () => {
  test('existente com senha errada e inexistente: mesmo 401, mesmo piso', async () => {
    const email = `timing-${suffix}@example.com`;
    const cookie = await registerAndLogin(email);

    const existing = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password: 'SenhaErrada1!',
    });
    const missing = await raw('POST', '/api/auth/login', CSRF, {
      email: `ninguem-${suffix}@example.com`,
      password: 'SenhaErrada1!',
    });

    expect(existing.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(missing.json).toEqual(existing.json);
    // Piso de waitMinimumResponseTime é 400ms; 350 dá folga para o
    // relógio do teste sem deixar passar resposta "instantânea" de
    // usuário inexistente (sem scrypt, seria ~0ms sem o piso).
    expect(existing.elapsedMs).toBeGreaterThanOrEqual(350);
    expect(missing.elapsedMs).toBeGreaterThanOrEqual(350);

    const deleted = await raw(
      'DELETE',
      '/api/auth/profile',
      { Cookie: cookie, ...CSRF },
      { currentPassword: password }
    );
    expect(deleted.status).toBe(200);
  });
});

describe('teto de senha não tranca conta antiga (1f)', () => {
  test('cadastro com senha acima do teto é 400; login com senha longa antiga funciona', async () => {
    const longPassword = `Aa1!${'x'.repeat(140)}`;
    const register = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Usuária Qualidade',
      email: `senha-longa-${suffix}@example.com`,
      password: longPassword,
      acceptedTerms: true,
    });
    expect(register.status).toBe(400);

    // Conta criada antes do teto (semeada direto, como uma legada):
    // o login não usa validatePassword e continua aceitando.
    const legacyEmail = `legada-${suffix}@example.com`;
    await lumenDb.createUser({
      name: 'Usuária Legada',
      email: legacyEmail,
      passwordHash: await hashPassword(longPassword),
    });
    const login = await raw('POST', '/api/auth/login', CSRF, {
      email: legacyEmail,
      password: longPassword,
    });
    expect(login.status).toBe(200);

    const deleted = await raw(
      'DELETE',
      '/api/auth/profile',
      { Cookie: sessionCookie(login), ...CSRF },
      { currentPassword: longPassword }
    );
    expect(deleted.status).toBe(200);
  });
});

// Por último neste arquivo; o afterAll zera o balde para a suíte.
describe('rate limit por IP com e-mails diferentes (1a)', () => {
  test('password spraying do mesmo IP recebe 429 sem repetir e-mail', async () => {
    // Tentativas anteriores deste arquivo já somaram no balde do IP;
    // o que importa é o teto existir: depois de estourar, e-mail
    // novo do mesmo IP também é barrado (par e e-mail estão limpos).
    const attempts = AUTH_IP_RATE_LIMIT_MAX + 5;
    const results = await Promise.all(
      Array.from({ length: attempts }, (_, i) =>
        raw('POST', '/api/auth/login', CSRF, {
          email: `spray-${suffix}-${i}@example.com`,
          password: 'SenhaErrada1!',
        })
      )
    );
    const blocked = results.filter((r) => r.status === 429);
    const answered = results.filter((r) => r.status === 401);
    expect(blocked.length).toBeGreaterThan(0);
    expect(answered.length).toBeGreaterThan(0);
    expect(blocked.length + answered.length).toBe(attempts);

    const oneMore = await raw('POST', '/api/auth/login', CSRF, {
      email: `spray-${suffix}-extra@example.com`,
      password: 'SenhaErrada1!',
    });
    expect(oneMore.status).toBe(429);
  });
});
