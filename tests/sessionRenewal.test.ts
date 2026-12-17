import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import crypto from 'crypto';
import http from 'http';
import { createApiApp } from '../server.ts';
import { SESSION_LIFETIME_MS } from '../server/http.ts';
import { getSessionSecret } from '../server/sessionSecret.ts';

/*
 * Sessão com renovação deslizante + "Manter conectado":
 * marcado (padrão) = 30 dias, desmarcado = 12 horas, tipo assinado
 * dentro do token. Sessão ativa renova só quando a janela do tipo
 * passou (24h longa/legada, 6h curta) — nunca a cada requisição.
 * Token legado (7 dias, sem iat/rem) renova no teto antigo.
 * Revogação por session_version continua derrubando tudo.
 *
 * Tokens "envelhecidos" são assinados com o segredo do processo
 * (getSessionSecret, mesmo cache do servidor) para simular a
 * passagem do tempo sem esperar dias.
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
            json = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<
              string,
              unknown
            >;
          } catch {
            // corpo não-JSON: json fica {}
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

const CSRF = { 'X-Lumen-Client': '1' };
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

interface Payload {
  sub: string;
  email: string;
  exp: number;
  ver?: number;
  iat?: number;
  rem?: boolean;
}

function sessionSetCookie(res: RawResponse): string | null {
  const found = (res.headers['set-cookie'] ?? []).find((c) =>
    c.startsWith('lumen_session=')
  );
  return found ?? null;
}

function cookieHeader(setCookie: string): string {
  return setCookie.split(';')[0] ?? '';
}

function decodePayload(setCookie: string): Payload {
  const value = decodeURIComponent(cookieHeader(setCookie).slice('lumen_session='.length));
  const encoded = value.split('.')[0] ?? '';
  return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Payload;
}

/** Assina um payload como o servidor faria (simula token antigo). */
function sign(payload: Payload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `lumen_session=${encoded}.${sig}`;
}

function maxAgeSeconds(setCookie: string): number {
  const match = /Max-Age=(\d+)/.exec(setCookie);
  return match ? Number(match[1]) : -1;
}

describe('sessão: manter conectado + renovação deslizante', () => {
  const email = `session-renewal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = 'SenhaForte1!';
  const newPassword = 'OutraSenha2!';

  test('prazos por tipo, renovação só quando devida, teto, adulteração e revogação', async () => {
    const register = await raw('POST', '/api/auth/register', CSRF, {
      name: 'Usuária Sessão',
      email,
      password,
      acceptedTerms: true,
    });
    expect(register.status).toBe(200);
    expect(sessionSetCookie(register)).toBeNull();

    // --- Desmarcado: 12 horas, tipo assinado no token ---
    const shortLogin = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password,
      rememberMe: false,
    });
    expect(shortLogin.status).toBe(200);
    const shortCookie = sessionSetCookie(shortLogin);
    expect(shortCookie).not.toBeNull();
    expect(shortCookie).toContain('HttpOnly');
    expect(shortCookie).toContain('SameSite=Lax');
    expect(maxAgeSeconds(shortCookie!)).toBe(SESSION_LIFETIME_MS.short / 1000);
    const shortPayload = decodePayload(shortCookie!);
    expect(shortPayload.rem).toBe(false);
    expect(shortPayload.exp - (shortPayload.iat ?? 0)).toBe(SESSION_LIFETIME_MS.short);

    // Sessão recém-emitida não renova (nada de Set-Cookie sempre).
    const meFresh = await raw('GET', '/api/auth/me', {
      Cookie: cookieHeader(shortCookie!),
    });
    expect(meFresh.status).toBe(200);
    expect(sessionSetCookie(meFresh)).toBeNull();

    // Curta com 1h de idade (< 6h): ainda não renova.
    const shortYoung = sign({
      ...shortPayload,
      iat: Date.now() - HOUR,
      exp: Date.now() - HOUR + SESSION_LIFETIME_MS.short,
    });
    const meYoung = await raw('GET', '/api/auth/me', { Cookie: shortYoung });
    expect(meYoung.status).toBe(200);
    expect(sessionSetCookie(meYoung)).toBeNull();

    // Curta com 7h de idade (≥ 6h): renova mantendo o tipo curto.
    const shortAged = sign({
      ...shortPayload,
      iat: Date.now() - 7 * HOUR,
      exp: Date.now() - 7 * HOUR + SESSION_LIFETIME_MS.short,
    });
    const meAged = await raw('GET', '/api/auth/me', { Cookie: shortAged });
    expect(meAged.status).toBe(200);
    const renewedShort = sessionSetCookie(meAged);
    expect(renewedShort).not.toBeNull();
    expect(maxAgeSeconds(renewedShort!)).toBe(SESSION_LIFETIME_MS.short / 1000);
    const renewedShortPayload = decodePayload(renewedShort!);
    expect(renewedShortPayload.rem).toBe(false);
    expect(renewedShortPayload.exp - (renewedShortPayload.iat ?? 0)).toBe(
      SESSION_LIFETIME_MS.short
    );
    expect(renewedShortPayload.iat ?? 0).toBeGreaterThan(Date.now() - 60_000);

    // Curta expirada (passou das 12h sem uso): 401, sem renovação.
    const shortExpired = sign({
      ...shortPayload,
      iat: Date.now() - 13 * HOUR,
      exp: Date.now() - HOUR,
    });
    const meExpired = await raw('GET', '/api/auth/me', { Cookie: shortExpired });
    expect(meExpired.status).toBe(401);

    // Troca de senha reemite preservando o tipo curto (não promove)
    // e revoga os tokens anteriores (session_version).
    const changed = await raw(
      'POST',
      '/api/auth/password',
      { Cookie: cookieHeader(shortCookie!), ...CSRF },
      { currentPassword: password, newPassword }
    );
    expect(changed.status).toBe(200);
    const changedCookie = sessionSetCookie(changed);
    expect(changedCookie).not.toBeNull();
    expect(decodePayload(changedCookie!).rem).toBe(false);
    expect(maxAgeSeconds(changedCookie!)).toBe(SESSION_LIFETIME_MS.short / 1000);
    const meOldAfterChange = await raw('GET', '/api/auth/me', { Cookie: shortAged });
    expect(meOldAfterChange.status).toBe(401);

    // --- Marcado: 30 dias ---
    const longLogin = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password: newPassword,
      rememberMe: true,
    });
    expect(longLogin.status).toBe(200);
    const longCookie = sessionSetCookie(longLogin);
    expect(longCookie).not.toBeNull();
    expect(maxAgeSeconds(longCookie!)).toBe(SESSION_LIFETIME_MS.long / 1000);
    const longPayload = decodePayload(longCookie!);
    expect(longPayload.rem).toBe(true);
    expect(longPayload.exp - (longPayload.iat ?? 0)).toBe(SESSION_LIFETIME_MS.long);

    // Longa com 1h: não renova. Com 25h: renova mantendo 30 dias.
    const longYoung = sign({
      ...longPayload,
      iat: Date.now() - HOUR,
      exp: Date.now() - HOUR + SESSION_LIFETIME_MS.long,
    });
    const meLongYoung = await raw('GET', '/api/auth/me', { Cookie: longYoung });
    expect(meLongYoung.status).toBe(200);
    expect(sessionSetCookie(meLongYoung)).toBeNull();

    const longAged = sign({
      ...longPayload,
      iat: Date.now() - 25 * HOUR,
      exp: Date.now() - 25 * HOUR + SESSION_LIFETIME_MS.long,
    });
    const meLongAged = await raw('GET', '/api/auth/me', { Cookie: longAged });
    expect(meLongAged.status).toBe(200);
    const renewedLong = sessionSetCookie(meLongAged);
    expect(renewedLong).not.toBeNull();
    expect(decodePayload(renewedLong!).rem).toBe(true);
    expect(maxAgeSeconds(renewedLong!)).toBe(SESSION_LIFETIME_MS.long / 1000);

    // Sem o campo (cliente antigo): padrão é sessão longa.
    const defaultLogin = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password: newPassword,
    });
    expect(defaultLogin.status).toBe(200);
    expect(decodePayload(sessionSetCookie(defaultLogin)!).rem).toBe(true);

    // rememberMe não-booleano: 400, sem sessão.
    const invalidRemember = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password: newPassword,
      rememberMe: 'sim',
    });
    expect(invalidRemember.status).toBe(400);
    expect(sessionSetCookie(invalidRemember)).toBeNull();

    // --- Legado (7 dias, sem iat/rem): renova no teto antigo ---
    const legacy = sign({
      sub: longPayload.sub,
      email,
      exp: Date.now() + 6 * DAY,
      ver: longPayload.ver,
    });
    const meLegacy = await raw('GET', '/api/auth/me', { Cookie: legacy });
    expect(meLegacy.status).toBe(200);
    const renewedLegacy = sessionSetCookie(meLegacy);
    expect(renewedLegacy).not.toBeNull();
    const legacyPayload = decodePayload(renewedLegacy!);
    expect(legacyPayload.rem).toBeUndefined();
    expect(legacyPayload.exp - (legacyPayload.iat ?? 0)).toBe(
      SESSION_LIFETIME_MS.legacy
    );
    expect(maxAgeSeconds(renewedLegacy!)).toBe(SESSION_LIFETIME_MS.legacy / 1000);

    // Legado já renovado (iat fresco): não renova de novo.
    const meLegacyFresh = await raw('GET', '/api/auth/me', {
      Cookie: cookieHeader(renewedLegacy!),
    });
    expect(meLegacyFresh.status).toBe(200);
    expect(sessionSetCookie(meLegacyFresh)).toBeNull();

    // --- Adulteração não estica o prazo ---
    // Trocar rem/exp mantendo a assinatura antiga: 401.
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        ...shortPayload,
        ver: longPayload.ver,
        rem: true,
        iat: Date.now(),
        exp: Date.now() + SESSION_LIFETIME_MS.long,
      }),
      'utf8'
    ).toString('base64url');
    const originalSig = cookieHeader(shortCookie!).split('.')[1] ?? '';
    const meTampered = await raw('GET', '/api/auth/me', {
      Cookie: `lumen_session=${tamperedPayload}.${originalSig}`,
    });
    expect(meTampered.status).toBe(401);

    // Mesmo assinado, exp além do teto do tipo é recusado.
    const overCapShort = sign({
      ...longPayload,
      rem: false,
      iat: Date.now(),
      exp: Date.now() + SESSION_LIFETIME_MS.long,
    });
    expect(
      (await raw('GET', '/api/auth/me', { Cookie: overCapShort })).status
    ).toBe(401);
    const overCapLong = sign({
      ...longPayload,
      rem: true,
      iat: Date.now(),
      exp: Date.now() + SESSION_LIFETIME_MS.long + DAY,
    });
    expect(
      (await raw('GET', '/api/auth/me', { Cookie: overCapLong })).status
    ).toBe(401);

    // --- Revogação: logout-all derruba também o cookie renovado ---
    const logoutAll = await raw(
      'POST',
      '/api/auth/logout-all',
      { Cookie: cookieHeader(longCookie!), ...CSRF },
      { currentPassword: newPassword }
    );
    expect(logoutAll.status).toBe(200);
    const cleared = sessionSetCookie(logoutAll);
    expect(cleared).not.toBeNull();
    expect(
      cleared!.includes('Expires=Thu, 01 Jan 1970') || cleared!.includes('Max-Age=0')
    ).toBe(true);
    expect(
      (await raw('GET', '/api/auth/me', { Cookie: longAged })).status
    ).toBe(401);
    expect(
      (
        await raw('GET', '/api/auth/me', {
          Cookie: cookieHeader(renewedLegacy!),
        })
      ).status
    ).toBe(401);

    // Limpeza: entra de novo e exclui a conta de teste.
    const relogin = await raw('POST', '/api/auth/login', CSRF, {
      email,
      password: newPassword,
      rememberMe: false,
    });
    expect(relogin.status).toBe(200);
    const deleted = await raw(
      'DELETE',
      '/api/auth/profile',
      { Cookie: cookieHeader(sessionSetCookie(relogin)!), ...CSRF },
      { currentPassword: newPassword }
    );
    expect(deleted.status).toBe(200);
  });
});
