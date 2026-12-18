import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import http from 'http';
import { createApiApp } from '../server.ts';
import { sanitizeLogMessage } from '../server/logError.ts';
import {
  BODY_TOO_LARGE_MESSAGE,
  MAX_JSON_BODY_BYTES,
  preParsedBodyLimitGuard,
} from '../server/security.ts';
import {
  MAX_STATEMENT_FILE_BYTES,
  MAX_STATEMENT_LINES,
  STATEMENT_FILE_TOO_LARGE_MESSAGE,
  StatementImportTooLargeError,
  decodeStatementBytes,
  parsePdfStatementText,
  parseStatement,
} from '../src/utils/statementImport.ts';
import {
  MAX_PDF_PAGES,
  PDF_TOO_MANY_PAGES_MESSAGE,
  parsePdfStatement,
  type PdfReader,
} from '../src/utils/pdfStatement.ts';

/*
 * Lote A6: no-store em /api sem quebrar o ETag/304 do sync, teto de
 * body de 1 MiB também com corpo pré-parseado pela Vercel (413, não
 * 500), tetos de importação de extrato e sanitizador de log cobrindo
 * sb_secret_/sb_publishable_, e-mail e CPF/CNPJ.
 */

describe('sanitizador de log', () => {
  test('redige sb_secret_, sb_publishable_ e sbp_', () => {
    const out = sanitizeLogMessage(
      'falha com sb_secret_abc123XYZ_-def e sb_publishable_ghi456JKL e sbp_0123456789abcdef0123 no header'
    );
    expect(out).not.toContain('sb_secret_abc123XYZ');
    expect(out).not.toContain('sb_publishable_ghi456JKL');
    expect(out).not.toContain('sbp_0123456789abcdef0123');
    expect(out).toContain('[key-redacted]');
  });

  test('redige e-mail, inclusive no detalhe do Postgres, mantendo a constraint', () => {
    const out = sanitizeLogMessage(
      'duplicate key value violates unique constraint "lumen_users_email_key" Key (email)=(maria.silva@exemplo.com.br) already exists.'
    );
    expect(out).not.toContain('maria.silva@exemplo.com.br');
    expect(out).toContain('[email-redacted]');
    // Diagnóstico útil preservado.
    expect(out).toContain('lumen_users_email_key');
    expect(sanitizeLogMessage('Key (email)=(a@b.c) already exists.')).not.toContain(
      'a@b.c'
    );
  });

  test('redige CPF/CNPJ formatados e rotulados, sem apagar número solto útil', () => {
    const out = sanitizeLogMessage(
      'documento 123.456.789-09 e empresa 12.345.678/0001-90, cpf 98765432100, cpf=11122233344'
    );
    expect(out).not.toContain('123.456.789-09');
    expect(out).not.toContain('12.345.678/0001-90');
    expect(out).not.toContain('98765432100');
    expect(out).not.toContain('11122233344');
    expect(out).toContain('[cpf-redacted]');
    expect(out).toContain('[cnpj-redacted]');
    // 11 dígitos sem máscara nem rótulo pode ser id/valor: fica.
    expect(sanitizeLogMessage('transacao 12345678901 nao encontrada')).toContain(
      '12345678901'
    );
  });
});

describe('guarda de body pré-parseado (Vercel)', () => {
  function runGuard(req: Record<string, unknown>) {
    let status = 0;
    let payload: unknown;
    let nextCalled = false;
    const res = {
      status(code: number) {
        status = code;
        return this;
      },
      json(body: unknown) {
        payload = body;
        return this;
      },
    };
    preParsedBodyLimitGuard(
      req as never,
      res as never,
      () => {
        nextCalled = true;
      }
    );
    return { status, payload, nextCalled };
  }

  test('corpo pré-parseado acima de 1 MiB serializado vira 413 pt-BR', () => {
    const req = {
      headers: {},
      body: { data: 'x'.repeat(MAX_JSON_BODY_BYTES) },
    };
    const out = runGuard(req);
    expect(out.status).toBe(413);
    expect(out.payload).toEqual({ error: BODY_TOO_LARGE_MESSAGE });
    expect(out.nextCalled).toBe(false);
  });

  test('mede bytes UTF-8, não caracteres', () => {
    // 600 mil 'á' = 600 mil caracteres, mas 1,2 MB em UTF-8.
    const req = { headers: {}, body: { data: 'á'.repeat(600_000) } };
    expect(runGuard(req).status).toBe(413);
  });

  test('exatamente no teto passa e marca _body; um byte acima rejeita', () => {
    const overhead = JSON.stringify({ data: '' }).length;
    const atLimit = {
      headers: {},
      body: { data: 'x'.repeat(MAX_JSON_BODY_BYTES - overhead) },
    } as Record<string, unknown>;
    const ok = runGuard(atLimit);
    expect(ok.nextCalled).toBe(true);
    expect(atLimit._body).toBe(true);

    const overLimit = {
      headers: {},
      body: { data: 'x'.repeat(MAX_JSON_BODY_BYTES - overhead + 1) },
    };
    expect(runGuard(overLimit).status).toBe(413);
  });

  test('Content-Length acima do teto rejeita mesmo com corpo pequeno', () => {
    const req = {
      headers: { 'content-length': String(MAX_JSON_BODY_BYTES + 1) },
      body: { ok: true },
    };
    expect(runGuard(req).status).toBe(413);
  });

  test('sem corpo pré-parseado e pequeno segue para o express.json', () => {
    expect(runGuard({ headers: {} }).nextCalled).toBe(true);
    const small = { headers: {}, body: { email: 'a@b.com' } } as Record<
      string,
      unknown
    >;
    expect(runGuard(small).nextCalled).toBe(true);
    expect(small._body).toBe(true);
  });
});

describe('tetos de importação de extrato', () => {
  test('valores dos tetos', () => {
    expect(MAX_STATEMENT_FILE_BYTES).toBe(10 * 1024 * 1024);
    expect(MAX_STATEMENT_LINES).toBe(50_000);
    expect(MAX_PDF_PAGES).toBe(100);
  });

  test('CSV acima do teto de linhas lança erro pt-BR; abaixo importa', () => {
    const header = 'Data;Descrição;Valor';
    const row = '01/12/2026;Mercado;-10,00';
    const tooMany = [header, ...Array(MAX_STATEMENT_LINES).fill(row)].join('\n');
    expect(() => parseStatement(tooMany)).toThrow(StatementImportTooLargeError);
    expect(() => parseStatement(tooMany)).toThrow(/linhas demais/);

    const ok = parseStatement([header, row].join('\n'));
    expect(ok.entries).toHaveLength(1);
  });

  test('OFX acima do teto de lançamentos e texto de PDF acima do teto de linhas', () => {
    const ofx = `<OFX>${'<STMTTRN>'.repeat(MAX_STATEMENT_LINES + 1)}`;
    expect(() => parseStatement(ofx)).toThrow(StatementImportTooLargeError);

    const pdfText = 'linha qualquer\n'.repeat(MAX_STATEMENT_LINES + 1);
    expect(() => parsePdfStatementText(pdfText)).toThrow(
      StatementImportTooLargeError
    );
  });

  test('arquivo acima de 10 MiB é rejeitado no decode e no PDF sem baixar o leitor', async () => {
    const big = new ArrayBuffer(MAX_STATEMENT_FILE_BYTES + 1);
    expect(() => decodeStatementBytes(big)).toThrow(
      STATEMENT_FILE_TOO_LARGE_MESSAGE
    );

    const loader = mock(async () => {
      throw new Error('não deveria baixar o leitor');
    });
    await expect(
      parsePdfStatement(big, { loader: loader as never, online: true })
    ).rejects.toThrow(STATEMENT_FILE_TOO_LARGE_MESSAGE);
    expect(loader).not.toHaveBeenCalled();
  });

  test('PDF acima do teto de páginas é rejeitado antes de extrair texto', async () => {
    const getPage = mock(async () => {
      throw new Error('não deveria abrir página');
    });
    const fakeReader = {
      pdfjs: {
        GlobalWorkerOptions: { workerSrc: '' },
        getDocument: () => ({
          promise: Promise.resolve({
            numPages: MAX_PDF_PAGES + 1,
            getPage,
          }),
          destroy: async () => {},
        }),
      },
      workerUrl: 'fake-worker',
    } as unknown as PdfReader;

    await expect(
      parsePdfStatement(new ArrayBuffer(8), {
        loader: async () => fakeReader,
        online: true,
      })
    ).rejects.toThrow(PDF_TOO_MANY_PAGES_MESSAGE);
    expect(getPage).not.toHaveBeenCalled();
  });
});

describe('HTTP: no-store, ETag/304 e 413', () => {
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    const app = await createApiApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve)
    );
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    base = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  interface RawResult {
    status: number;
    cacheControl: string | null;
    etag: string | null;
    text: string;
    json: any;
    setCookie: string[];
  }

  function rawCall(
    method: string,
    pathname: string,
    headers: Record<string, string>,
    payload?: string
  ): Promise<RawResult> {
    return new Promise((resolve, reject) => {
      const req = http.request(
        `${base}${pathname}`,
        {
          method,
          headers: {
            'X-Lumen-Client': '1',
            'Content-Type': 'application/json',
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
              cacheControl:
                (res.headers['cache-control'] as string | undefined) ?? null,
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

  const jsonCall = (
    method: string,
    pathname: string,
    headers: Record<string, string>,
    body?: unknown
  ) =>
    rawCall(
      method,
      pathname,
      headers,
      body === undefined ? undefined : JSON.stringify(body)
    );

  test('toda /api sai com no-store, inclusive 404', async () => {
    const health = await jsonCall('GET', '/api/health', {});
    expect(health.status).toBe(200);
    expect(health.cacheControl).toBe('no-store');

    const missing = await jsonCall('GET', '/api/nao-existe', {});
    expect(missing.status).toBe(404);
    expect(missing.cacheControl).toBe('no-store');
  });

  test('corpo em stream acima de 1 MiB vira 413 pt-BR (não 500), com no-store', async () => {
    const big = JSON.stringify({
      email: 'a@exemplo.com',
      password: 'x'.repeat(MAX_JSON_BODY_BYTES),
    });
    const res = await rawCall('POST', '/api/auth/login', {}, big);
    expect(res.status).toBe(413);
    expect(res.json.error).toBe(BODY_TOO_LARGE_MESSAGE);
    expect(res.cacheControl).toBe('no-store');

    const invalid = await rawCall('POST', '/api/auth/login', {}, '{invalido');
    expect(invalid.status).toBe(400);
  });

  test('GET /api/data: no-store com ETag, 304 com If-None-Match, export no-store', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const email = `lot-a6-${suffix}@example.com`;
    const password = 'SenhaForte1!';

    const reg = await jsonCall('POST', '/api/auth/register', {}, {
      name: 'Lote Seis',
      email,
      password,
      acceptedTerms: true,
    });
    expect(reg.status).toBe(200);
    expect(reg.cacheControl).toBe('no-store');

    const login = await jsonCall('POST', '/api/auth/login', {}, {
      email,
      password,
    });
    expect(login.status).toBe(200);
    const found = login.setCookie.find((c) => c.startsWith('lumen_session='));
    if (!found) throw new Error('login sem cookie lumen_session');
    const cookie = found.split(';')[0] ?? '';

    const first = await jsonCall('GET', '/api/data', { Cookie: cookie });
    expect(first.status).toBe(200);
    expect(first.cacheControl).toBe('no-store');
    expect(first.etag).toBeTruthy();

    // Cliente guarda o ETag em memória: 304 continua mesmo no-store.
    const unchanged = await jsonCall('GET', '/api/data', {
      Cookie: cookie,
      'If-None-Match': first.etag!,
    });
    expect(unchanged.status).toBe(304);
    expect(unchanged.text).toBe('');
    expect(unchanged.cacheControl).toBe('no-store');
    expect(unchanged.etag).toBe(first.etag);

    const exported = await jsonCall('GET', '/api/data/export', {
      Cookie: cookie,
    });
    expect(exported.status).toBe(200);
    expect(exported.cacheControl).toBe('no-store');

    const deleted = await jsonCall('DELETE', '/api/auth/profile', {
      Cookie: cookie,
    }, { currentPassword: password });
    expect(deleted.status).toBe(200);
  });
});
