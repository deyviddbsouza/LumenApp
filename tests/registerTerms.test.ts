import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import http from 'http';
import { createApiApp } from '../server.ts';
import { hashPassword, lumenDb } from '../server/db.ts';
import { TERMS_VERSION } from '../src/utils/termsVersion.ts';

/*
 * Aceite de Termos/Privacidade no cadastro (auditoria): o
 * formulário não pedia aceite nem linkava os textos do Sobre.
 * Agora o servidor exige acceptedTerms === true, validado junto
 * com os campos e ANTES de olhar se o e-mail existe — sem aceite,
 * e-mail novo e e-mail já cadastrado recebem o mesmo 400, e a
 * resposta genérica anti-enumeração continua intacta com aceite.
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
            // corpo não-JSON: json fica {}
          }
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: text,
            json,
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
const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = 'SenhaForte1!';
const TERMS_ERROR =
  'Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.';

function cookieOf(res: RawResponse): string {
  const setCookie = res.headers['set-cookie'] ?? [];
  const found = setCookie.find((c) => c.startsWith('lumen_session='));
  if (!found) throw new Error('resposta sem cookie lumen_session');
  return found.split(';')[0] ?? '';
}

describe('cadastro exige aceite de Termos/Privacidade', () => {
  test('sem aceite não cadastra (ausente, false ou string) e não cria conta', async () => {
    const email = `terms-none-${stamp}@example.com`;
    for (const acceptedTerms of [undefined, false, 'true', 1]) {
      const res = await raw('POST', '/api/auth/register', CSRF, {
        name: 'Sem Aceite',
        email,
        password,
        ...(acceptedTerms === undefined ? {} : { acceptedTerms }),
      });
      expect(res.status).toBe(400);
      expect(res.json.error).toBe(TERMS_ERROR);
      expect(res.json.fieldErrors?.terms).toBe(TERMS_ERROR);
      expect(res.headers['set-cookie']).toBeUndefined();
    }

    // Nenhuma conta foi criada nas tentativas sem aceite.
    const login = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password,
    });
    expect(login.status).toBe(401);
  });

  test('com aceite cadastra; sem aceite, e-mail existente recebe o mesmo 400 do novo', async () => {
    const email = `terms-ok-${stamp}@example.com`;
    const created = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Com Aceite',
      email,
      password,
      acceptedTerms: true,
    });
    expect(created.status).toBe(200);
    expect(String(created.json.message)).toContain(
      'Se o e-mail estiver disponível'
    );
    expect(created.headers['set-cookie']).toBeUndefined();

    // Repetido COM aceite: mesma resposta genérica (enumeração intacta).
    const repeated = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Com Aceite',
      email,
      password,
      acceptedTerms: true,
    });
    expect(repeated.status).toBe(created.status);
    expect(repeated.body).toBe(created.body);

    // Sem aceite: o 400 é idêntico para e-mail existente e novo —
    // a validação do aceite não vira oráculo de existência.
    const existingNoTerms = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Com Aceite',
      email,
      password,
    });
    const newNoTerms = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Com Aceite',
      email: `terms-ghost-${stamp}@example.com`,
      password,
    });
    expect(existingNoTerms.status).toBe(400);
    expect(newNoTerms.status).toBe(400);
    expect(existingNoTerms.body).toBe(newNoTerms.body);

    // Prova do aceite gravada (migração 010): a exportação LGPD
    // traz data/versão, mas o perfil público não expõe os campos.
    const login = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password,
    });
    expect(login.status).toBe(200);
    expect(login.json.user.termsAcceptedAt).toBeUndefined();
    expect(login.json.user.termsVersion).toBeUndefined();
    const exported = await raw('GET', '/api/data/export', {
      Cookie: cookieOf(login),
    });
    expect(exported.status).toBe(200);
    expect(exported.json.termsAcceptance.termsVersion).toBe(TERMS_VERSION);
    const acceptedAt = Date.parse(
      exported.json.termsAcceptance.termsAcceptedAt
    );
    expect(Number.isFinite(acceptedAt)).toBe(true);
    expect(Math.abs(Date.now() - acceptedAt)).toBeLessThan(5 * 60 * 1000);
    expect(exported.json.profile.termsAcceptedAt).toBeUndefined();

    // Limpeza da conta de teste.
    const deleted = await raw(
      'DELETE',
      '/api/auth/profile',
      { Cookie: cookieOf(login), ...CSRF },
      { currentPassword: password }
    );
    expect(deleted.status).toBe(200);
  });
  test('conta criada sem aceite (adoção/sincronização) fica com registro null', async () => {
    const email = `terms-adopted-${stamp}@example.com`;
    const adopted = await lumenDb.createUser({
      name: 'Conta Adotada',
      email,
      passwordHash: await hashPassword(password),
    });
    try {
      // Sem acceptedTerms no caminho de criação: nada de aceite falso.
      expect(await lumenDb.getTermsAcceptance(adopted.id)).toEqual({
        termsAcceptedAt: null,
        termsVersion: null,
      });
    } finally {
      await lumenDb.deleteUserAccount(adopted.id);
    }
  });
});
