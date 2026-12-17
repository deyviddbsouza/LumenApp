import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import http from 'http';
import { createApiApp } from '../server.ts';

/*
 * Exportação completa (LGPD) e "sair de todos os aparelhos":
 * - GET /api/data/export exige sessão, baixa JSON com
 *   Content-Disposition, traz perfil sem hash + todos os dados e
 *   NADA de outra conta (isolamento).
 * - POST /api/auth/logout-all exige a senha atual (400 sem, 403
 *   errada sem deslogar) e revoga TODAS as sessões, inclusive a
 *   atual (cookie antigo morre em rota de dados).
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
});

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  json: Record<string, any>;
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
          const text = Buffer.concat(chunks).toString('utf8');
          let json: Record<string, any> = {};
          try {
            json = JSON.parse(text) as Record<string, any>;
          } catch {
            // corpo não-JSON
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text, json });
        });
      }
    );
    req.on('error', reject);
    req.setTimeout(10_000, () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

const CSRF = { 'X-Lumen-Client': '1' };
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = 'SenhaForte1!';

function cookieOf(res: RawResponse): string {
  const setCookie = res.headers['set-cookie'] ?? [];
  const found = setCookie.find((c) => c.startsWith('lumen_session='));
  if (!found) throw new Error('resposta sem cookie lumen_session');
  return found.split(';')[0] ?? '';
}

async function register(email: string, name: string): Promise<string> {
  const res = await raw('POST', '/api/auth/register', CSRF, {
    name,
    email,
    password,
    acceptedTerms: true,
  });
  expect(res.status).toBe(200);
  // Cadastro não emite sessão (anti-enumeração): entra pelo login.
  const login = await raw('POST', '/api/auth/login', CSRF, { email, password });
  expect(login.status).toBe(200);
  return cookieOf(login);
}

describe('exportação de dados e sair de todos os aparelhos', () => {
  test('export exige sessão e traz só os dados do dono, sem hash', async () => {
    const anon = await raw('GET', '/api/data/export');
    expect(anon.status).toBe(401);

    const cookieA = await register(`export-a-${suffix}@example.com`, 'Dona Exporta');
    const cookieB = await register(`export-b-${suffix}@example.com`, 'Outro Usuário');

    // Conta A: uma conta + um lançamento pendente.
    const acc = await raw('POST', '/api/accounts', { Cookie: cookieA, ...CSRF }, {
      name: 'Conta da A',
      institution: 'Banco A',
      kind: 'checking',
      initialBalanceCents: 1000,
    });
    expect(acc.status).toBeLessThan(300);
    const tx = await raw('POST', '/api/transactions', { Cookie: cookieA, ...CSRF }, {
      title: 'Pendente da A',
      amountCents: 12345,
      type: 'expense',
      category: 'Moradia',
      accountId: acc.json.id,
      date: '2026-12-20',
      status: 'pending',
    });
    expect(tx.status).toBeLessThan(300);

    // Conta B: dado que não pode vazar no export da A.
    const accB = await raw('POST', '/api/accounts', { Cookie: cookieB, ...CSRF }, {
      name: 'Conta secreta da B',
      institution: 'Banco B',
      kind: 'checking',
      initialBalanceCents: 999,
    });
    expect(accB.status).toBeLessThan(300);

    const exported = await raw('GET', '/api/data/export', { Cookie: cookieA });
    expect(exported.status).toBe(200);
    expect(exported.headers['content-disposition']).toContain('attachment');
    expect(exported.headers['content-disposition']).toMatch(
      /lumen-dados-\d{4}-\d{2}-\d{2}\.json/
    );
    expect(exported.headers['cache-control']).toContain('no-store');

    const payload = exported.json;
    expect(payload.formatVersion).toBe(1);
    expect(payload.profile.email).toBe(`export-a-${suffix}@example.com`);
    expect(payload.profile.passwordHash).toBeUndefined();
    expect(exported.body).not.toContain('passwordHash');
    expect(payload.accounts.map((a: any) => a.name)).toEqual(['Conta da A']);
    expect(payload.transactions).toHaveLength(1);
    expect(payload.transactions[0].title).toBe('Pendente da A');
    expect(payload.transactions[0].status).toBe('pending');
    for (const key of ['cards', 'budgets', 'goals', 'subscriptions', 'categories']) {
      expect(Array.isArray(payload[key])).toBe(true);
    }
    expect(exported.body).not.toContain('Conta secreta da B');
    expect(exported.body).not.toContain(`export-b-${suffix}@example.com`);

    // Limpeza das contas de teste.
    for (const cookie of [cookieA, cookieB]) {
      const deleted = await raw('DELETE', '/api/auth/profile', { Cookie: cookie, ...CSRF }, {
        currentPassword: password,
      });
      expect(deleted.status).toBe(200);
    }
  });

  test('logout-all: 400 sem senha, 403 errada sem deslogar, certa revoga tudo', async () => {
    const email = `logout-all-${suffix}@example.com`;
    const cookie = await register(email, 'Sai De Todos');

    const semSenha = await raw('POST', '/api/auth/logout-all', { Cookie: cookie, ...CSRF }, {});
    expect(semSenha.status).toBe(400);

    const errada = await raw('POST', '/api/auth/logout-all', { Cookie: cookie, ...CSRF }, {
      currentPassword: 'SenhaErrada1!',
    });
    expect(errada.status).toBe(403);
    // Senha errada não desloga: sessão continua viva.
    const stillAlive = await raw('GET', '/api/data', { Cookie: cookie });
    expect(stillAlive.status).toBe(200);

    const ok = await raw('POST', '/api/auth/logout-all', { Cookie: cookie, ...CSRF }, {
      currentPassword: password,
    });
    expect(ok.status).toBe(200);
    // Inclusive este aparelho: o cookie apresentado morreu.
    const after = await raw('GET', '/api/data', { Cookie: cookie });
    expect(after.status).toBe(401);
    const exportAfter = await raw('GET', '/api/data/export', { Cookie: cookie });
    expect(exportAfter.status).toBe(401);

    // Entrar de novo funciona; limpeza da conta de teste.
    const relogin = await raw('POST', '/api/auth/login', CSRF, { email, password });
    expect(relogin.status).toBe(200);
    const deleted = await raw(
      'DELETE',
      '/api/auth/profile',
      { Cookie: cookieOf(relogin), ...CSRF },
      { currentPassword: password }
    );
    expect(deleted.status).toBe(200);
  });
});
