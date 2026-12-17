import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import http from 'http';
import { createApiApp } from '../server.ts';

/*
 * Anti-enumeração no cadastro (auditoria): /register respondia 409
 * "já existe uma conta" para e-mail cadastrado e 201 + sessão para
 * e-mail novo — oráculo trivial de quem tem conta, contradizendo o
 * forgot-password genérico. Agora os dois casos recebem o mesmo
 * status e corpo, sem sessão automática para nenhum; quem cadastrou
 * entra pelo login, e o cadastro repetido não altera a conta nem
 * transforma a senha digitada na senha dela.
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
const email = `enum-${stamp}@example.com`;
const password = 'SenhaForte1!';
const otherPassword = 'OutraSenha2!';

function cookieOf(res: RawResponse): string {
  const setCookie = res.headers['set-cookie'] ?? [];
  const found = setCookie.find((c) => c.startsWith('lumen_session='));
  if (!found) throw new Error('resposta sem cookie lumen_session');
  return found.split(';')[0] ?? '';
}

describe('cadastro anti-enumeração', () => {
  test('e-mail novo e existente: mesmo status/corpo, sem sessão, conta intacta', async () => {
    const created = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Dona Original',
      email,
      password,
      acceptedTerms: true,
    });
    expect(created.status).toBe(200);
    expect(created.json.ok).toBe(true);
    expect(String(created.json.message)).toContain('Se o e-mail estiver disponível');
    expect(created.json.user).toBeUndefined();
    expect(created.headers['set-cookie']).toBeUndefined();

    // Cadastro repetido com outro nome e outra senha: indistinguível.
    const repeated = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Impostora Teste',
      email,
      password: otherPassword,
      acceptedTerms: true,
    });
    expect(repeated.status).toBe(created.status);
    expect(repeated.body).toBe(created.body);
    expect(repeated.headers['set-cookie']).toBeUndefined();

    // A senha do cadastro repetido NÃO virou a senha da conta.
    const loginOther = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password: otherPassword,
    });
    expect(loginOther.status).toBe(401);
    expect(loginOther.headers['set-cookie']).toBeUndefined();

    // Quem cadastrou entra pelo login; nome original intacto.
    const login = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password,
    });
    expect(login.status).toBe(200);
    expect(login.json.user.name).toBe('Dona Original');
    expect(login.json.user.email).toBe(email);

    // Limpeza da conta de teste.
    const deleted = await raw(
      'DELETE',
      '/api/auth/profile',
      { Cookie: cookieOf(login), ...CSRF },
      { currentPassword: password }
    );
    expect(deleted.status).toBe(200);
  });

  test('vizinhos: login e forgot não revelam existência', async () => {
    const ghost = `ghost-${stamp}@example.com`;

    const loginGhost = await raw('POST', '/api/auth/login', CSRF, {
      email: ghost,
      password,
    });
    expect(loginGhost.status).toBe(401);
    expect(loginGhost.json.error).toBe('E-mail ou senha incorretos.');

    // Conta real, senha errada: mesma resposta do e-mail inexistente.
    const realEmail = `enum-real-${stamp}@example.com`;
    const created = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Usuária Real',
      email: realEmail,
      password,
      acceptedTerms: true,
    });
    expect(created.status).toBe(200);
    const loginWrong = await raw('POST', '/api/auth/login', CSRF, {
      email: realEmail,
      password: otherPassword,
    });
    expect(loginWrong.status).toBe(loginGhost.status);
    expect(loginWrong.body).toBe(loginGhost.body);

    const forgotGhost = await raw('POST', '/api/auth/forgot-password', CSRF, {
      email: ghost,
    });
    const forgotReal = await raw('POST', '/api/auth/forgot-password', CSRF, {
      email: realEmail,
    });
    expect(forgotReal.status).toBe(forgotGhost.status);
    expect(forgotReal.body).toBe(forgotGhost.body);

    const login = await raw('POST', '/api/auth/login', CSRF, {
      email: realEmail,
      password,
    });
    expect(login.status).toBe(200);
    const deleted = await raw(
      'DELETE',
      '/api/auth/profile',
      { Cookie: cookieOf(login), ...CSRF },
      { currentPassword: password }
    );
    expect(deleted.status).toBe(200);
  });

  test('troca de e-mail no perfil: conflito só depois da reautenticação', async () => {
    const ownerEmail = `enum-owner-${stamp}@example.com`;
    const proberEmail = `enum-prober-${stamp}@example.com`;
    for (const [name, mail] of [
      ['Dona Do Email', ownerEmail],
      ['Sondadora Teste', proberEmail],
    ] as const) {
      const res = await raw('POST', '/api/auth/register', CSRF, {
        name,
        email: mail,
        password,
        acceptedTerms: true,
      });
      expect(res.status).toBe(200);
    }
    const login = await raw('POST', '/api/auth/login', CSRF, {
      email: proberEmail,
      password,
    });
    expect(login.status).toBe(200);
    const auth = { Cookie: cookieOf(login), ...CSRF };

    // Sem senha: 400 pedindo a senha — não o 409 que revelava a conta.
    const missing = await raw('PATCH', '/api/auth/profile', auth, {
      email: ownerEmail,
    });
    expect(missing.status).toBe(400);
    expect(String(missing.json.error)).toContain('senha atual');

    // Senha errada: 403, ainda sem revelar o conflito.
    const wrong = await raw('PATCH', '/api/auth/profile', auth, {
      email: ownerEmail,
      currentPassword: otherPassword,
    });
    expect(wrong.status).toBe(403);

    // Só após reautenticar o conflito aparece (UX da troca legítima).
    const conflict = await raw('PATCH', '/api/auth/profile', auth, {
      email: ownerEmail,
      currentPassword: password,
    });
    expect(conflict.status).toBe(409);

    const deleted = await raw('DELETE', '/api/auth/profile', auth, {
      currentPassword: password,
    });
    expect(deleted.status).toBe(200);
    const ownerLogin = await raw('POST', '/api/auth/login', CSRF, {
      email: ownerEmail,
      password,
    });
    const ownerDeleted = await raw(
      'DELETE',
      '/api/auth/profile',
      { Cookie: cookieOf(ownerLogin), ...CSRF },
      { currentPassword: password }
    );
    expect(ownerDeleted.status).toBe(200);
  });
});
