import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import http from 'http';
import { createApiApp } from '../server.ts';
import {
  mergePreferences,
  sanitizeStoredPreferences,
  validatePreferencesPatch,
} from '../src/utils/preferences.ts';

/*
 * Preferências na conta (tema + lembretes):
 * - validação estrita do patch (chave desconhecida/lixo = 400);
 * - leitura tolerante do gravado ('{}'/null = ainda não sincronizou);
 * - PATCH parcial com merge no servidor (um aparelho não apaga a
 *   escolha do outro) e isolamento entre contas.
 */

describe('preferências: validação e leitura', () => {
  test('patch válido parcial passa; lixo é rejeitado', () => {
    expect(validatePreferencesPatch({ theme: 'dark' })).toEqual({
      valid: true,
      patch: { theme: 'dark' },
    });
    expect(
      validatePreferencesPatch({ reminders: { 'card-due': false } })
    ).toEqual({
      valid: true,
      patch: { reminders: { 'card-due': false } },
    });
    for (const bad of [
      null,
      'dark',
      {},
      { theme: 'violeta' },
      { theme: 1 },
      { reminders: {} },
      { reminders: { 'card-due': 'não' } },
      { reminders: { outro: true } },
      { theme: 'dark', extra: true },
      { preferences: { theme: 'dark' } },
    ]) {
      expect(validatePreferencesPatch(bad).valid, JSON.stringify(bad)).toBe(
        false
      );
    }
  });

  test('gravado vazio/lixo é null; parcial completa com padrão', () => {
    expect(sanitizeStoredPreferences(null)).toBeNull();
    expect(sanitizeStoredPreferences({})).toBeNull();
    expect(sanitizeStoredPreferences('lixo')).toBeNull();
    expect(sanitizeStoredPreferences({ theme: 'violeta' })).toBeNull();
    expect(sanitizeStoredPreferences({ theme: 'dark' })).toEqual({
      theme: 'dark',
      reminders: {
        'card-due': true,
        'overdue-pending': true,
        'budget-limit': true,
        'goal-overdue': true,
        'subscription-renewal': true,
        'negative-projected-balance': true,
        'card-limit': true,
      },
    });
    expect(
      sanitizeStoredPreferences({
        theme: 'system',
        reminders: { 'budget-limit': false, lixo: true },
      })
    ).toEqual({
      theme: 'system',
      reminders: {
        'card-due': true,
        'overdue-pending': true,
        'budget-limit': false,
        'goal-overdue': true,
        'subscription-renewal': true,
        'negative-projected-balance': true,
        'card-limit': true,
      },
    });
  });

  test('merge parcial preserva o resto', () => {
    const base = mergePreferences(null, { theme: 'dark' });
    expect(base.theme).toBe('dark');
    const next = mergePreferences(base, {
      reminders: { 'overdue-pending': false },
    });
    expect(next).toEqual({
      theme: 'dark',
      reminders: {
        'card-due': true,
        'overdue-pending': false,
        'budget-limit': true,
        'goal-overdue': true,
        'subscription-renewal': true,
        'negative-projected-balance': true,
        'card-limit': true,
      },
    });
  });
});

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
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<
              string,
              unknown
            >;
          } catch {
            // corpo não-JSON
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, json });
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

async function register(email: string, name: string): Promise<string> {
  const res = await raw('POST', '/api/auth/register', CSRF, {
    name,
    email,
    password: 'SenhaForte1!',
    acceptedTerms: true,
  });
  expect(res.status).toBe(200);
  // Cadastro não emite sessão (anti-enumeração): entra pelo login.
  const login = await raw('POST', '/api/auth/login', CSRF, {
    email,
    password: 'SenhaForte1!',
  });
  expect(login.status).toBe(200);
  expect(login.json.user.preferences).toBeNull();
  const setCookie = login.headers['set-cookie'] ?? [];
  const found = setCookie.find((c) => c.startsWith('lumen_session='));
  if (!found) throw new Error('resposta sem cookie lumen_session');
  return found.split(';')[0] ?? '';
}

describe('preferências na conta (servidor)', () => {
  test('patch parcial mescla, lixo é 400 sem gravar, contas isoladas', async () => {
    const anon = await raw('PATCH', '/api/auth/preferences', CSRF, {
      theme: 'dark',
    });
    expect(anon.status).toBe(401);

    const cookieA = await register(`prefs-a-${suffix}@example.com`, 'Dona Prefs');
    const cookieB = await register(`prefs-b-${suffix}@example.com`, 'Outro Prefs');

    const theme = await raw(
      'PATCH',
      '/api/auth/preferences',
      { Cookie: cookieA, ...CSRF },
      { theme: 'dark' }
    );
    expect(theme.status).toBe(200);
    expect(theme.json.preferences).toEqual({
      theme: 'dark',
      reminders: {
        'card-due': true,
        'overdue-pending': true,
        'budget-limit': true,
        'goal-overdue': true,
        'subscription-renewal': true,
        'negative-projected-balance': true,
        'card-limit': true,
      },
    });

    // Outro aparelho mexe só num lembrete: o tema escuro fica.
    const reminder = await raw(
      'PATCH',
      '/api/auth/preferences',
      { Cookie: cookieA, ...CSRF },
      { reminders: { 'budget-limit': false } }
    );
    expect(reminder.status).toBe(200);
    expect(reminder.json.preferences.theme).toBe('dark');
    expect(reminder.json.preferences.reminders['budget-limit']).toBe(false);
    expect(reminder.json.preferences.reminders['card-due']).toBe(true);

    for (const bad of [
      { theme: 'violeta' },
      { reminders: { 'card-due': 'não' } },
      { desconhecido: true },
      {},
    ]) {
      const res = await raw(
        'PATCH',
        '/api/auth/preferences',
        { Cookie: cookieA, ...CSRF },
        bad
      );
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }

    const meA = await raw('GET', '/api/auth/me', { Cookie: cookieA });
    expect(meA.json.user.preferences.theme).toBe('dark');
    expect(meA.json.user.preferences.reminders['budget-limit']).toBe(false);

    const meB = await raw('GET', '/api/auth/me', { Cookie: cookieB });
    expect(meB.json.user.preferences).toBeNull();
  });
});
