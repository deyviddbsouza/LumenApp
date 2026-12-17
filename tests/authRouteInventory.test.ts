import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createApiApp } from '../server.ts';

/*
 * Inventário de autenticação (auditoria Bearer x cookie):
 *
 * - Toda rota /api ou está na allowlist pública explícita abaixo ou
 *   tem requireAuth na cadeia de handlers. Rota nova sem auth QUEBRA
 *   este teste — para ser pública, precisa entrar na allowlist de
 *   propósito, com revisão.
 * - A versão de sessão (session_version) é conferida em toda
 *   requisição autenticada: token antigo (logout-all/troca de senha)
 *   recebe 401 também em rota de DADOS, não só em /api/auth/me.
 * - Bearer não é credencial em nenhuma rota; cookie malformado é
 *   401 (não 500 nem requisição pendurada).
 */

const PUBLIC_ROUTES = new Set([
  'GET /api/health',
  'POST /api/auth/register',
  'POST /api/auth/login',
  // Logout é público por desenho (limpa o cookie e revoga a sessão
  // do próprio cookie apresentado), mas continua atrás da guarda
  // cross-site/CSRF de mutações montada em /api.
  'POST /api/auth/logout',
  'POST /api/auth/forgot-password',
  'POST /api/auth/reset-password',
]);

let server: http.Server;
let base: string;
let app: Awaited<ReturnType<typeof createApiApp>>;

beforeAll(async () => {
  app = await createApiApp();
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
    req.setTimeout(10_000, () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

const CSRF = { 'X-Lumen-Client': '1' };

function sessionCookie(res: RawResponse): { header: string; value: string } {
  const setCookie = res.headers['set-cookie'] ?? [];
  const found = setCookie.find((c) => c.startsWith('lumen_session='));
  if (!found) throw new Error('resposta sem cookie lumen_session');
  const pair = found.split(';')[0] ?? '';
  return { header: pair, value: pair.slice('lumen_session='.length) };
}

interface RouteInfo {
  method: string;
  path: string;
  handlerNames: string[];
}

/** Inventário real das rotas registradas no Express (não grep). */
function routeInventory(): RouteInfo[] {
  const router = (app as unknown as { _router?: { stack?: unknown[] } })._router;
  const stack = (router?.stack ?? []) as Array<{
    route?: {
      path?: string;
      methods?: Record<string, boolean>;
      stack?: Array<{ handle?: { name?: string } }>;
    };
  }>;
  const routes: RouteInfo[] = [];
  for (const layer of stack) {
    const route = layer.route;
    if (!route?.path || !route.methods) continue;
    const handlerNames = (route.stack ?? []).map((h) => h.handle?.name ?? '');
    for (const [method, enabled] of Object.entries(route.methods)) {
      if (!enabled) continue;
      routes.push({ method: method.toUpperCase(), path: route.path, handlerNames });
    }
  }
  return routes;
}

describe('inventário de rotas /api', () => {
  test('públicas são exatamente a allowlist; o resto exige requireAuth', () => {
    const routes = routeInventory().filter((r) => r.path.startsWith('/api/'));
    expect(routes.length).toBeGreaterThan(30);

    const publicFound = new Set<string>();
    for (const route of routes) {
      const key = `${route.method} ${route.path}`;
      if (PUBLIC_ROUTES.has(key)) {
        publicFound.add(key);
        continue;
      }
      expect(
        route.handlerNames,
        `${key} sem requireAuth (handlers: ${route.handlerNames.join(',')})`
      ).toContain('requireAuth');
    }
    // Nenhuma pública sumiu nem entrou sem passar pela allowlist.
    expect(publicFound).toEqual(PUBLIC_ROUTES);
  });

  test('nenhum caminho lê Authorization como credencial do cliente', () => {
    const read = (rel: string) =>
      fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    const routeFiles = fs
      .readdirSync(path.resolve(process.cwd(), 'server/routes'))
      .filter((f) => f.endsWith('.ts'))
      .map((f) => `server/routes/${f}`);
    for (const file of [...routeFiles, 'server/http.ts', 'server/security.ts', 'api/index.ts']) {
      const code = read(file);
      expect(code, file).not.toMatch(/headers\.authorization/i);
      expect(code, file).not.toMatch(/headers\[['"]authorization['"]\]/i);
    }
    // Bearer só existe servidor -> Supabase (service role/publishable)
    // e no redator de logs; nunca como credencial aceita do navegador.
    const client = read('src/data/apiClient.ts');
    expect(client).not.toMatch(/headers\.Authorization/);
    expect(client).not.toMatch(/['"]Authorization['"]\s*:/);
    expect(client).not.toContain('Bearer');
  });
});

describe('versão de sessão em rota de dados', () => {
  const email = `inventory-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = 'SenhaForte1!';
  const newPassword = 'OutraSenha2!';

  test('troca de senha revoga o cookie antigo em /api/data; logout comum não derruba outra sessão', async () => {
    const register = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Usuário Inventário',
      email,
      password,
      acceptedTerms: true,
    });
    expect(register.status).toBe(200);
    const firstLogin = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password,
    });
    expect(firstLogin.status).toBe(200);
    const cookieA = sessionCookie(firstLogin);

    const dataA = await raw('GET', '/api/data', { Cookie: cookieA.header });
    expect(dataA.status).toBe(200);

    // Bearer com o valor válido, sem cookie, em rota de dados: 401.
    const bearer = await raw('GET', '/api/data', {
      Authorization: `Bearer ${cookieA.value}`,
    });
    expect(bearer.status).toBe(401);

    // Cookie malformado: 401 limpo, sem 500 nem pendurar.
    const malformed = await raw('GET', '/api/data', {
      Cookie: 'lumen_session=%E0%A4%A',
    });
    expect(malformed.status).toBe(401);

    // Troca de senha: bump de session_version + cookie novo.
    const changed = await raw(
      'POST',
      '/api/auth/password',
      { Cookie: cookieA.header, ...CSRF },
      { currentPassword: password, newPassword }
    );
    expect(changed.status).toBe(200);
    const cookieB = sessionCookie(changed);
    expect(cookieB.value).not.toBe(cookieA.value);

    // Cookie antigo (versão velha) morre em leitura E mutação de dados.
    const dataOld = await raw('GET', '/api/data', { Cookie: cookieA.header });
    expect(dataOld.status).toBe(401);
    const mutateOld = await raw(
      'POST',
      '/api/accounts',
      { Cookie: cookieA.header, ...CSRF },
      { name: 'Conta', institution: 'Banco', kind: 'checking', initialBalanceCents: 0 }
    );
    expect(mutateOld.status).toBe(401);

    // Cookie novo funciona.
    const dataB = await raw('GET', '/api/data', { Cookie: cookieB.header });
    expect(dataB.status).toBe(200);

    // Logout comum sai só deste aparelho: não bumpa session_version,
    // então o cookie de outra sessão continua válido em /api/data.
    // Revogar tudo é logout-all/troca de senha (acima).
    const logout = await raw('POST', '/api/auth/logout', {
      Cookie: cookieB.header,
      ...CSRF,
    });
    expect(logout.status).toBe(200);
    const dataAfterLogout = await raw('GET', '/api/data', {
      Cookie: cookieB.header,
    });
    expect(dataAfterLogout.status).toBe(200);

    // Limpeza: entra com a senha nova e exclui a conta de teste.
    const relogin = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password: newPassword,
    });
    expect(relogin.status).toBe(200);
    const cookieC = sessionCookie(relogin);
    const deleted = await raw(
      'DELETE',
      '/api/auth/profile',
      { Cookie: cookieC.header, ...CSRF },
      { currentPassword: newPassword }
    );
    expect(deleted.status).toBe(200);
  });

  test('troca de e-mail exige senha atual sem virar sessão expirada', async () => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const oldEmail = `email-change-${stamp}@example.com`;
    const newEmail = `email-changed-${stamp}@example.com`;
    const register = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Usuária Troca Email',
      email: oldEmail,
      password,
      acceptedTerms: true,
    });
    expect(register.status).toBe(200);
    const firstLogin = await raw('POST', '/api/auth/login', CSRF, {
      email: oldEmail,
      password,
    });
    expect(firstLogin.status).toBe(200);
    const cookie = sessionCookie(firstLogin);
    const auth = { Cookie: cookie.header, ...CSRF };

    // Sem senha: 400 pedindo a senha (não 401 = sessão expirada).
    const missing = await raw('PATCH', '/api/auth/profile', auth, {
      email: newEmail,
    });
    expect(missing.status).toBe(400);
    expect(String(missing.json.error)).toContain('senha atual');

    // Senha errada: 403, sessão continua viva.
    const wrong = await raw('PATCH', '/api/auth/profile', auth, {
      email: newEmail,
      currentPassword: 'SenhaErrada1!',
    });
    expect(wrong.status).toBe(403);
    expect(String(wrong.json.error)).toContain('incorreta');
    const stillAlive = await raw('GET', '/api/data', {
      Cookie: cookie.header,
    });
    expect(stillAlive.status).toBe(200);

    // Só nome (sem mudar e-mail): salva sem senha nenhuma.
    const nameOnly = await raw('PATCH', '/api/auth/profile', auth, {
      name: 'Usuária Nome Novo',
      email: oldEmail,
    });
    expect(nameOnly.status).toBe(200);

    // Troca de senha com atual errada também é 403, não 401.
    const wrongPasswordChange = await raw(
      'POST',
      '/api/auth/password',
      auth,
      { currentPassword: 'SenhaErrada1!', newPassword }
    );
    expect(wrongPasswordChange.status).toBe(403);

    // Com a senha certa a troca acontece e reemite o cookie.
    const changed = await raw('PATCH', '/api/auth/profile', auth, {
      email: newEmail,
      currentPassword: password,
    });
    expect(changed.status).toBe(200);
    const user = changed.json.user as { email?: string } | undefined;
    expect(user?.email).toBe(newEmail);
    const newCookie = sessionCookie(changed);
    const me = await raw('GET', '/api/auth/me', {
      Cookie: newCookie.header,
    });
    expect(me.status).toBe(200);

    // Limpeza.
    const deleted = await raw(
      'DELETE',
      '/api/auth/profile',
      { Cookie: newCookie.header, ...CSRF },
      { currentPassword: password }
    );
    expect(deleted.status).toBe(200);
  });
  test('excluir conta e limpar dados exigem senha atual sem deslogar', async () => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const register = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Usuária Destrutiva',
      email: `destructive-${stamp}@example.com`,
      password,
      acceptedTerms: true,
    });
    expect(register.status).toBe(200);
    const firstLogin = await raw('POST', '/api/auth/login', CSRF, {
      email: `destructive-${stamp}@example.com`,
      password,
    });
    expect(firstLogin.status).toBe(200);
    const cookie = sessionCookie(firstLogin);
    const auth = { Cookie: cookie.header, ...CSRF };

    const created = await raw('POST', '/api/accounts', auth, {
      name: 'Conta',
      institution: 'Banco',
      kind: 'checking',
      initialBalanceCents: 1000,
    });
    expect(created.status).toBe(201);

    // Limpar dados sem senha: 400 e nada é apagado.
    const clearMissing = await raw('POST', '/api/data/clear', auth, {});
    expect(clearMissing.status).toBe(400);
    expect(String(clearMissing.json.error)).toContain('senha atual');

    // Senha errada: 403 (não 401), sessão viva e dados intactos.
    const clearWrong = await raw('POST', '/api/data/clear', auth, {
      currentPassword: 'SenhaErrada1!',
    });
    expect(clearWrong.status).toBe(403);
    expect(String(clearWrong.json.error)).toContain('incorreta');
    const dataAfterWrong = await raw('GET', '/api/data', {
      Cookie: cookie.header,
    });
    expect(dataAfterWrong.status).toBe(200);
    expect(
      (dataAfterWrong.json.accounts as unknown[] | undefined)?.length
    ).toBe(1);

    // Com a senha certa, limpa de verdade (conta de acesso continua).
    const cleared = await raw('POST', '/api/data/clear', auth, {
      currentPassword: password,
    });
    expect(cleared.status).toBe(200);
    const dataAfterClear = await raw('GET', '/api/data', {
      Cookie: cookie.header,
    });
    expect(dataAfterClear.status).toBe(200);
    expect(
      (dataAfterClear.json.accounts as unknown[] | undefined)?.length
    ).toBe(0);

    // Excluir conta sem senha: 400; errada: 403 e sessão continua viva.
    const deleteMissing = await raw('DELETE', '/api/auth/profile', auth, {});
    expect(deleteMissing.status).toBe(400);
    expect(String(deleteMissing.json.error)).toContain('senha atual');
    const deleteWrong = await raw('DELETE', '/api/auth/profile', auth, {
      currentPassword: 'SenhaErrada1!',
    });
    expect(deleteWrong.status).toBe(403);
    const meAfterWrong = await raw('GET', '/api/auth/me', {
      Cookie: cookie.header,
    });
    expect(meAfterWrong.status).toBe(200);

    // Com a senha certa, exclui e a sessão morre.
    const deleted = await raw('DELETE', '/api/auth/profile', auth, {
      currentPassword: password,
    });
    expect(deleted.status).toBe(200);
    const meAfterDelete = await raw('GET', '/api/auth/me', {
      Cookie: cookie.header,
    });
    expect(meAfterDelete.status).toBe(401);
  });

  test('avatarColor fora da lista e campo livre gigante são 400 sem gravar', async () => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const register = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Usuária Cor Perfil',
      email: `avatar-color-${stamp}@example.com`,
      password,
      acceptedTerms: true,
    });
    expect(register.status).toBe(200);
    const firstLogin = await raw('POST', '/api/auth/login', CSRF, {
      email: `avatar-color-${stamp}@example.com`,
      password,
    });
    expect(firstLogin.status).toBe(200);
    const cookie = sessionCookie(firstLogin);
    const auth = { Cookie: cookie.header, ...CSRF };
    const initialColor = (firstLogin.json.user as { avatarColor?: string })
      .avatarColor;
    expect(initialColor).toBeTruthy();

    // Lixo, hex fora da lista e tipo errado: 400 claro, cor intacta.
    for (const avatarColor of ['red', '#F59E0B', 'url(x)', '', 42, null]) {
      const rejected = await raw('PATCH', '/api/auth/profile', auth, {
        avatarColor,
      });
      expect(rejected.status).toBe(400);
      expect(String(rejected.json.error)).toContain('Cor do perfil inválida');
    }
    const meAfterJunk = await raw('GET', '/api/auth/me', {
      Cookie: cookie.header,
    });
    expect(
      (meAfterJunk.json.user as { avatarColor?: string }).avatarColor
    ).toBe(initialColor);

    // Cor da UI em minúsculas salva normalizada; cor de cadastro também.
    const uiColor = await raw('PATCH', '/api/auth/profile', auth, {
      avatarColor: '#d97706',
    });
    expect(uiColor.status).toBe(200);
    expect(
      (uiColor.json.user as { avatarColor?: string }).avatarColor
    ).toBe('#D97706');
    const assignmentColor = await raw('PATCH', '/api/auth/profile', auth, {
      avatarColor: '#1D4ED8',
    });
    expect(assignmentColor.status).toBe(200);

    // Vizinhos livres: excesso/formato inválido é 400 sem gravar.
    for (const body of [
      { bio: 'a'.repeat(1001) },
      { city: 'a'.repeat(81) },
      { phone: 'ligue pra mim' },
      { birthDate: '1990-02-30' },
      {
        customFields: Array.from({ length: 51 }, (_, i) => ({
          id: `pf_${i}`,
          label: 'L',
          value: 'V',
        })),
      },
    ]) {
      const rejected = await raw('PATCH', '/api/auth/profile', auth, body);
      expect(rejected.status).toBe(400);
    }

    // Payload típico da UI continua salvando.
    const saved = await raw('PATCH', '/api/auth/profile', auth, {
      phone: '(11) 99999-9999',
      city: 'São Paulo, SP',
      occupation: 'Engenheira',
      birthDate: '1990-05-20',
      bio: 'Reserva de emergência',
      customFields: [{ id: 'pf_1', label: 'Chave PIX', value: 'a@b.com' }],
    });
    expect(saved.status).toBe(200);
    const savedUser = saved.json.user as {
      city?: string;
      customFields?: unknown[];
    };
    expect(savedUser.city).toBe('São Paulo, SP');
    expect(savedUser.customFields).toHaveLength(1);

    // Limpeza.
    const deleted = await raw('DELETE', '/api/auth/profile', auth, {
      currentPassword: password,
    });
    expect(deleted.status).toBe(200);
  });

});
