import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createApiApp } from '../server.ts';

/*
 * Autenticação cookie-only (auditoria: token no JSON/memória JS):
 * a sessão vive só no cookie httpOnly. Nenhuma resposta de auth
 * devolve token, o cliente não guarda nem envia Authorization, e o
 * servidor recusa Bearer mesmo com um valor de sessão válido.
 * Quem já tinha cookie continua logado via /api/auth/me.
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
  json: Record<string, unknown>;
}

/** http.request cru, como em crossSiteSecurity (happy-dom sequestra fetch). */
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
                // Sem Content-Length o cliente http do Node descarta
                // o corpo de DELETE (o fetch do navegador envia).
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
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text, json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const CSRF = { 'X-Lumen-Client': '1' };

function sessionCookie(res: RawResponse): { header: string; value: string; raw: string } {
  const setCookie = res.headers['set-cookie'] ?? [];
  const found = setCookie.find((c) => c.startsWith('lumen_session='));
  if (!found) throw new Error('resposta sem cookie lumen_session');
  const pair = found.split(';')[0] ?? '';
  return { header: pair, value: pair.slice('lumen_session='.length), raw: found };
}

describe('cookie-only: fluxo completo', () => {
  const email = `cookie-only-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = 'SenhaForte1!';

  test('registro/login/me sem token no JSON; Bearer válido recusado; logout limpa o cookie sem derrubar outras sessões', async () => {
    // Registro: resposta genérica anti-enumeração, sem usuário,
    // sem token e SEM cookie (sessão automática só para e-mail
    // novo revelaria a existência pelo header).
    const register = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Usuária Teste',
      email,
      password,
      acceptedTerms: true,
    });
    expect(register.status).toBe(200);
    expect(register.json.token).toBeUndefined();
    expect(register.json.user).toBeUndefined();
    expect(register.headers['set-cookie']).toBeUndefined();

    // A entrada é pelo login, com a senha recém-cadastrada.
    const firstLogin = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password,
    });
    expect(firstLogin.status).toBe(200);
    const registered = sessionCookie(firstLogin);
    expect(registered.raw).toContain('HttpOnly');
    expect(registered.raw).toContain('SameSite=Lax');
    expect(registered.raw).toContain('Path=/');
    expect(registered.raw).toContain('Max-Age=');
    // O valor da sessão não aparece no corpo (JS não tem o que ler).
    expect(firstLogin.body).not.toContain(registered.value);

    // Cliente antigo em cache / sessão existente: cookie restaura via /me.
    const me = await raw('GET', '/api/auth/me', { Cookie: registered.header });
    expect(me.status).toBe(200);
    expect(me.json.token).toBeUndefined();
    expect((me.json.user as { email?: string })?.email).toBe(email);

    // Bearer com o valor VÁLIDO da sessão, sem cookie: 401.
    const bearerOnly = await raw('GET', '/api/auth/me', {
      Authorization: `Bearer ${decodeURIComponent(registered.value)}`,
    });
    expect(bearerOnly.status).toBe(401);

    // Login: idem, sem token, cookie novo.
    const login = await raw('POST', '/api/auth/login', CSRF, { email, password });
    expect(login.status).toBe(200);
    expect(login.json.token).toBeUndefined();
    expect(Object.keys(login.json)).toEqual(['user']);
    const logged = sessionCookie(login);
    expect(logged.raw).toContain('HttpOnly');
    expect(login.body).not.toContain(logged.value);

    // Mutação com cookie + CSRF: ok.
    const created = await raw(
      'POST',
      '/api/accounts',
      { Cookie: logged.header, ...CSRF },
      {
        name: 'Conta cookie-only',
        institution: 'Banco Teste',
        kind: 'checking',
        initialBalanceCents: 1000,
      }
    );
    expect(created.status).toBe(201);

    // Mutação com cookie sem CSRF: 403.
    const noCsrf = await raw('POST', '/api/accounts', { Cookie: logged.header }, {
      name: 'Conta sem CSRF',
      institution: 'Banco Teste',
      kind: 'checking',
      initialBalanceCents: 1000,
    });
    expect(noCsrf.status).toBe(403);

    // Logout comum: limpa o cookie deste aparelho, sem bump de
    // session_version — outra sessão do mesmo usuário continua viva
    // (revogar tudo é logout-all, com senha).
    const logout = await raw('POST', '/api/auth/logout', {
      Cookie: logged.header,
      ...CSRF,
    });
    expect(logout.status).toBe(200);
    const cleared = sessionCookie(logout);
    expect(
      cleared.raw.includes('Expires=Thu, 01 Jan 1970') ||
        cleared.raw.includes('Max-Age=0')
    ).toBe(true);

    const meAfterLogout = await raw('GET', '/api/auth/me', {
      Cookie: registered.header,
    });
    expect(meAfterLogout.status).toBe(200);

    // Limpeza: entra de novo e exclui a conta de teste.
    const relogin = await raw('POST', '/api/auth/login', CSRF, { email, password });
    expect(relogin.status).toBe(200);
    const relogged = sessionCookie(relogin);
    const deleted = await raw(
      'DELETE',
      '/api/auth/profile',
      { Cookie: relogged.header, ...CSRF },
      { currentPassword: password }
    );
    expect(deleted.status).toBe(200);
  });
});

describe('cookie-only: cliente e respostas sem token (estático)', () => {
  const read = (rel: string) =>
    fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

  test('apiClient não guarda nem envia Authorization', () => {
    const client = read('src/data/apiClient.ts');
    expect(client).not.toContain('headers.Authorization');
    expect(client).not.toContain('Bearer');
    expect(client).not.toContain('setAuthToken');
    expect(client).not.toContain('memoryBearerToken');
    expect(client).toContain("credentials: 'same-origin'");
    expect(client).toContain("'X-Lumen-Client': '1'");
  });

  test('rotas de auth não devolvem token (login/registro/me/reset)', () => {
    const auth = read('server/routes/auth.ts');
    expect(auth).not.toMatch(/^\s*token,\s*$/m);
    expect(auth).not.toContain('Bearer');
    // Reset e me já respondiam sem token e continuam assim.
    expect(auth).toContain('res.json({ ok: true });');
  });
});
