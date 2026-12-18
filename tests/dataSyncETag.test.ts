import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import http from 'http';
import { createApiApp } from '../server.ts';

/*
 * Sync incremental de GET /api/data (ETag/304):
 * - carga devolve ETag; repetir com If-None-Match sem mudança = 304
 *   sem corpo (o sync de 10s não baixa o histórico de novo);
 * - qualquer escrita muda a versão: ETag velho recebe 200 completo;
 * - ocorrência de assinatura vencida para gerar proíbe o 304: a
 *   carga gera o pendente mesmo com ETag "atual".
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

const CSRF = { 'X-Lumen-Client': '1', 'Content-Type': 'application/json' };
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = 'SenhaForte1!';

interface RawResult {
  status: number;
  etag: string | null;
  text: string;
  json: any;
  setCookie: string[];
}

function rawCall(
  method: string,
  pathname: string,
  headers: Record<string, string>,
  body?: unknown
): Promise<RawResult> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      `${base}${pathname}`,
      {
        method,
        headers: {
          ...CSRF,
          ...(payload
            ? { 'Content-Length': String(Buffer.byteLength(payload)) }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c as Buffer));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: any = {};
          try {
            json = JSON.parse(text);
          } catch {
            // 304 sem corpo
          }
          resolve({
            status: res.statusCode ?? 0,
            etag: (res.headers.etag as string | undefined) ?? null,
            text,
            json,
            setCookie: res.headers['set-cookie'] ?? [],
          });
        });
      }
    );
    req.on('error', reject);
    req.setTimeout(10_000, () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

async function call(
  method: string,
  pathname: string,
  cookie: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): Promise<RawResult> {
  return rawCall(method, pathname, { Cookie: cookie, ...extraHeaders }, body);
}

async function register(email: string): Promise<string> {
  const reg = await rawCall('POST', '/api/auth/register', {}, {
    name: 'Sync ETag',
    email,
    password,
    acceptedTerms: true,
  });
  expect(reg.status).toBe(200);
  const login = await rawCall('POST', '/api/auth/login', {}, {
    email,
    password,
  });
  expect(login.status).toBe(200);
  const found = login.setCookie.find((c) => c.startsWith('lumen_session='));
  if (!found) throw new Error('login sem cookie lumen_session');
  return found.split(';')[0] ?? '';
}

describe('sync incremental com ETag', () => {
  test('304 sem mudança, 200 após escrita, geração vencida nunca é 304', async () => {
    const cookie = await register(`etag-${suffix}@example.com`);

    const first = await call('GET', '/api/data', cookie);
    expect(first.status).toBe(200);
    expect(first.etag).toBeTruthy();

    const unchanged = await call('GET', '/api/data', cookie, undefined, {
      'If-None-Match': first.etag!,
    });
    expect(unchanged.status).toBe(304);
    expect(unchanged.text).toBe('');

    // Escrita muda a versão: ETag velho não segura o dado novo.
    const acc = await call('POST', '/api/accounts', cookie, {
      name: 'Conta Sync',
      institution: 'Banco',
      kind: 'checking',
      initialBalanceCents: 1000,
    });
    expect(acc.status).toBeLessThan(300);
    const afterWrite = await call('GET', '/api/data', cookie, undefined, {
      'If-None-Match': first.etag!,
    });
    expect(afterWrite.status).toBe(200);
    expect(afterWrite.etag).not.toBe(first.etag);
    expect(afterWrite.json.accounts).toHaveLength(1);

    // Assinatura vencida: mesmo com o ETag da última carga, o GET
    // precisa gerar a ocorrência — 304 aqui esconderia o pendente.
    const yesterday = new Date(Date.now() - 86_400_000)
      .toISOString()
      .slice(0, 10);
    const sub = await call('POST', '/api/subscriptions', cookie, {
      name: 'Streaming',
      category: 'Assinaturas',
      amountCents: 4990,
      billingCycle: 'monthly',
      nextBillingDate: yesterday,
      accountId: acc.json.id,
      status: 'active',
    });
    expect(sub.status).toBeLessThan(300);

    const stable = await call('GET', '/api/data', cookie);
    expect(stable.status).toBe(200);
    expect(stable.json.generatedOccurrences?.count).toBeGreaterThanOrEqual(1);
    expect(
      stable.json.transactions.some(
        (tx: any) => tx.title === 'Streaming' && tx.status === 'pending'
      )
    ).toBe(true);

    // Depois de gerar, o sync volta a economizar: em no máximo uma
    // carga completa extra (ETag é o da sonda pré-carga), 304.
    let etag = stable.etag!;
    let status = 0;
    for (let i = 0; i < 3 && status !== 304; i += 1) {
      const res = await call('GET', '/api/data', cookie, undefined, {
        'If-None-Match': etag,
      });
      status = res.status;
      if (res.etag) etag = res.etag;
    }
    expect(status).toBe(304);

    const deleted = await call('DELETE', '/api/auth/profile', cookie, {
      currentPassword: password,
    });
    expect(deleted.status).toBe(200);
  });
});
