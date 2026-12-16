import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createApiApp } from '../server.ts';
import { sessionCookieOptions } from '../server/http.ts';
import {
  contentSecurityPolicy,
  HSTS_VALUE,
  isSameOriginUrl,
  PERMISSIONS_POLICY,
} from '../server/security.ts';

/*
 * Ataques cross-site simulados contra o app real (createApiApp):
 * CSRF por formulário, Origin estranha com cookie, preflight CORS,
 * cabeçalhos de segurança e flags do cookie de sessão.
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

const EVIL = 'https://site-malicioso.example';
const COOKIE = 'lumen_session=token-forjado';

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** http.request cru: o preload happy-dom sequestra o fetch global e
 * aplicaria a própria same-origin policy, escondendo o servidor. */
function raw(
  method: string,
  pathname: string,
  headers: Record<string, string> = {},
  body?: string
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      `${base}${pathname}`,
      { method, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c as Buffer));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        );
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function post(pathname: string, headers: Record<string, string> = {}) {
  return raw(
    'POST',
    pathname,
    { 'Content-Type': 'application/json', ...headers },
    JSON.stringify({ email: 'a@b.c', password: 'x' })
  );
}

describe('CSRF / cross-site nas mutações', () => {
  test('POST cross-site sem header CSRF (formulário com cookie) = 403', async () => {
    const res = await post('/api/transactions', {
      Cookie: COOKIE,
      Origin: EVIL,
    });
    expect(res.status).toBe(403);
  });

  test('Origin estranha mesmo com header CSRF e cookie = 403', async () => {
    const res = await post('/api/transactions', {
      Cookie: COOKIE,
      Origin: EVIL,
      'X-Lumen-Client': '1',
    });
    expect(res.status).toBe(403);
  });

  test('Origin: null = 403', async () => {
    const res = await post('/api/auth/login', {
      Origin: 'null',
      'X-Lumen-Client': '1',
    });
    expect(res.status).toBe(403);
  });

  test('Referer estranho sem Origin = 403', async () => {
    const res = await post('/api/auth/logout', {
      Cookie: COOKIE,
      Referer: `${EVIL}/ataque`,
      'X-Lumen-Client': '1',
    });
    expect(res.status).toBe(403);
  });

  test('Sec-Fetch-Site: cross-site = 403', async () => {
    const res = await post('/api/auth/logout', {
      Cookie: COOKIE,
      'Sec-Fetch-Site': 'cross-site',
      'X-Lumen-Client': '1',
    });
    expect(res.status).toBe(403);
  });

  test('sem header CSRF, mesmo same-origin, = 403', async () => {
    const res = await post('/api/auth/login', { Origin: base });
    expect(res.status).toBe(403);
  });

  test('logout cross-site não derruba a sessão (403 antes da rota)', async () => {
    const res = await post('/api/auth/logout', {
      Cookie: COOKIE,
      Origin: EVIL,
    });
    expect(res.status).toBe(403);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  test('mutação legítima same-origin com CSRF chega à rota', async () => {
    const res = await post('/api/auth/login', {
      Origin: base,
      'X-Lumen-Client': '1',
    });
    // Credencial inválida: 401/400 da rota, nunca 403 da guarda.
    expect(res.status).not.toBe(403);
  });

  test('sem Origin/Referer (não-navegador) vale CSRF + cookie', async () => {
    const res = await post('/api/auth/login', { 'X-Lumen-Client': '1' });
    expect(res.status).not.toBe(403);
  });

  test('GET não é bloqueado pela guarda', async () => {
    const res = await raw('GET', '/api/health', { Origin: EVIL });
    expect(res.status).toBe(200);
  });
});

describe('CORS fechado por padrão', () => {
  test('preflight de origem estranha não recebe ACAO', async () => {
    const res = await raw('OPTIONS', '/api/transactions', {
      Origin: EVIL,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'x-lumen-client, content-type',
    });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    expect(res.headers['access-control-allow-headers']).toBeUndefined();
  });

  test('resposta normal também não emite ACAO', async () => {
    const res = await raw('GET', '/api/health', { Origin: EVIL });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('cabeçalhos de segurança', () => {
  test('API traz CSP e demais cabeçalhos', async () => {
    const res = await raw('GET', '/api/health');
    const csp = res.headers['content-security-policy'] ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("connect-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe(
      'strict-origin-when-cross-origin'
    );
    expect(res.headers['permissions-policy']).toBe(PERMISSIONS_POLICY);
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('HSTS só em contexto seguro (https/produção)', async () => {
    const plain = await raw('GET', '/api/health');
    expect(plain.headers['strict-transport-security']).toBeUndefined();
    const https = await raw('GET', '/api/health', {
      'X-Forwarded-Proto': 'https',
    });
    expect(https.headers['strict-transport-security']).toBe(HSTS_VALUE);
    expect(https.headers['content-security-policy']).toContain(
      'upgrade-insecure-requests'
    );
  });

  test('vercel.json (HTML/assets em produção) tem a mesma CSP e HSTS', () => {
    const vercel = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8')
    ) as {
      headers: Array<{
        source: string;
        headers: Array<{ key: string; value: string }>;
      }>;
    };
    const rule = vercel.headers.find((h) =>
      h.headers.some((x) => x.key === 'Content-Security-Policy')
    );
    expect(rule).toBeDefined();
    const get = (key: string) =>
      rule?.headers.find((x) => x.key === key)?.value;
    expect(get('Content-Security-Policy')).toBe(contentSecurityPolicy(true));
    expect(get('Strict-Transport-Security')).toBe(HSTS_VALUE);
    expect(get('X-Frame-Options')).toBe('DENY');
    expect(get('Permissions-Policy')).toBe(PERMISSIONS_POLICY);
  });

  test('index.html sem script inline (CSP script-src self)', () => {
    const html = fs.readFileSync(
      path.resolve(process.cwd(), 'index.html'),
      'utf8'
    );
    expect(html).toContain('<script src="/theme-boot.js"></script>');
    expect(html).not.toMatch(/<script>(?!\s*<\/script>)/);
  });
});

describe('cookie de sessão', () => {
  const fakeReq = (headers: Record<string, string> = {}) =>
    ({ headers, secure: false }) as never;

  test('httpOnly + SameSite=Lax + path=/', () => {
    const opts = sessionCookieOptions(fakeReq());
    expect(opts.httpOnly).toBe(true);
    expect(opts.sameSite).toBe('lax');
    expect(opts.path).toBe('/');
  });

  test('Secure em https; dev http sem Secure', () => {
    expect(
      sessionCookieOptions(fakeReq({ 'x-forwarded-proto': 'https' })).secure
    ).toBe(true);
    // Fora de produção e sem https: false (dev local precisa gravar).
    if (!process.env.VERCEL && process.env.NODE_ENV !== 'production') {
      expect(sessionCookieOptions(fakeReq()).secure).toBe(false);
    }
  });
});

describe('isSameOriginUrl', () => {
  test('mesmo host passa, outro host/esquema não', () => {
    expect(isSameOriginUrl('https://app.example', 'app.example')).toBe(true);
    expect(isSameOriginUrl('https://app.example:8443/x', 'app.example:8443')).toBe(true);
    expect(isSameOriginUrl('https://evil.example', 'app.example')).toBe(false);
    expect(isSameOriginUrl('null', 'app.example')).toBe(false);
    expect(isSameOriginUrl('javascript:alert(1)', 'app.example')).toBe(false);
    expect(isSameOriginUrl('https://app.example', null)).toBe(false);
  });
});
