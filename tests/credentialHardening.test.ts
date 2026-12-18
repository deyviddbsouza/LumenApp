import { describe, expect, test } from 'bun:test';
import { DbHttpError, throwIfRestError } from '../server/db.ts';
import {
  formatErrorForLog,
  sanitizeLogMessage,
} from '../server/logError.ts';
import { shouldUseSecureCookie } from '../server/sessionCookie.ts';
import { resolveSessionSecret } from '../server/sessionSecret.ts';
import { getSupabaseRuntimeConfig } from '../server/supabaseConfig.ts';

describe('erro REST não vaza detalhe interno ao cliente', () => {
  test('500 vira mensagem genérica por contexto, sem tabela/coluna/constraint', () => {
    const logged: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => logged.push(args.join(' '));
    try {
      throwIfRestError(
        {
          message:
            'duplicate key value violates unique constraint "lumen_transactions_pkey" on column user_id',
          code: 'XX000',
        },
        'Erro ao sincronizar lumen_transactions'
      );
      throw new Error('deveria ter lançado');
    } catch (err) {
      expect(err).toBeInstanceOf(DbHttpError);
      const e = err as DbHttpError;
      expect(e.statusCode).toBe(500);
      expect(e.message).not.toContain('lumen_transactions');
      expect(e.message).not.toContain('constraint');
      expect(e.message).not.toContain('user_id');
      expect(e.message).toContain('Tente novamente');
    } finally {
      console.error = original;
    }
    // detalhe fica no log do servidor
    expect(logged.join(' ')).toContain('lumen_transactions_pkey');
  });

  test('409 e 404 mantêm status com mensagem genérica', () => {
    const original = console.error;
    console.error = () => {};
    try {
      expect(() =>
        throwIfRestError(
          { message: 'Key (email)=(a@b.c) already exists.', code: '23505' },
          'Erro ao criar conta'
        )
      ).toThrow('Registro já existente.');
      try {
        throwIfRestError(
          { message: 'JSON object requested, multiple rows', code: 'PGRST116' },
          'Erro ao buscar transação'
        );
        throw new Error('deveria ter lançado');
      } catch (err) {
        expect((err as DbHttpError).statusCode).toBe(404);
        expect((err as DbHttpError).message).toBe('Registro não encontrado.');
      }
    } finally {
      console.error = original;
    }
  });

  test('sem erro não lança', () => {
    expect(() => throwIfRestError(null, 'ctx')).not.toThrow();
    expect(() => throwIfRestError(undefined, 'ctx')).not.toThrow();
  });
});

describe('log sanitizado', () => {
  test('redige URI de banco com senha', () => {
    const out = sanitizeLogMessage(
      'connect failed postgres://postgres:senha-secreta@db.example.com:5432/postgres timeout'
    );
    expect(out).not.toContain('senha-secreta');
    expect(out).toContain('[uri-redacted]');
  });

  test('redige Bearer, JWT, chave de provedor e pares sensíveis', () => {
    const jwt =
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.assinatura123';
    const out = sanitizeLogMessage(
      `Authorization: Bearer ${jwt} password=hunter2 token: abc123 xsmtpsib-1234abcd`
    );
    expect(out).not.toContain(jwt);
    expect(out).not.toContain('hunter2');
    expect(out).not.toContain('abc123');
    expect(out).not.toContain('xsmtpsib-1234abcd');
  });

  test('formatErrorForLog usa só nome/código/mensagem, sem stack nem objeto', () => {
    const err = new Error('falha postgres://u:p@host/db');
    (err as { code?: string }).code = 'ECONNREFUSED';
    const out = formatErrorForLog(err);
    expect(out).toContain('Error [ECONNREFUSED]');
    expect(out).not.toContain('u:p@host');
    expect(out).not.toContain('at ');
    expect(formatErrorForLog({ message: 'boom', details: 'segredo' })).toBe(
      'Error: boom'
    );
  });
});

describe('cookie Secure', () => {
  test('produção força Secure mesmo sem HTTPS detectado', () => {
    expect(
      shouldUseSecureCookie({ isProduction: true, reqSecure: false })
    ).toBe(true);
    expect(
      shouldUseSecureCookie({
        isProduction: true,
        forwardedProto: 'http',
      })
    ).toBe(true);
  });

  test('fora de produção segue o protocolo', () => {
    expect(shouldUseSecureCookie({ isProduction: false })).toBe(false);
    expect(
      shouldUseSecureCookie({ isProduction: false, reqSecure: true })
    ).toBe(true);
    expect(
      shouldUseSecureCookie({
        isProduction: false,
        forwardedProto: 'https, http',
      })
    ).toBe(true);
  });
});

describe('credenciais canônicas, sem apelidos', () => {
  const KEYS = [
    'NODE_ENV',
    'VERCEL',
    'SESSION_SECRET',
    'SUPABASE_URL',
    'SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_DB_URL',
    'SUPABASE_ANON_KEY',
    'SUPABASE_SECRET_KEY',
    'SUPABASE_DATABASE_URL',
    'DATABASE_URL',
    'POSTGRES_URL',
    'POSTGRESQL_URL',
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'VITE_SUPABASE_URL',
    'VITE_SUPABASE_ANON_KEY',
  ] as const;

  function withEnv(
    env: Record<string, string>,
    run: () => void
  ): void {
    const saved = new Map<string, string | undefined>();
    for (const key of KEYS) {
      saved.set(key, process.env[key]);
      delete process.env[key];
    }
    Object.assign(process.env, env);
    try {
      run();
    } finally {
      for (const key of KEYS) {
        const value = saved.get(key);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }

  test('só apelidos configurados = config vazia', () => {
    withEnv(
      {
        SUPABASE_ANON_KEY: 'anon',
        SUPABASE_SECRET_KEY: 'secret',
        SUPABASE_DATABASE_URL: 'postgres://a',
        DATABASE_URL: 'postgres://b',
        POSTGRES_URL: 'postgres://c',
        POSTGRESQL_URL: 'postgres://d',
        NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon',
        VITE_SUPABASE_URL: 'https://x.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'anon',
      },
      () => {
        expect(getSupabaseRuntimeConfig()).toEqual({
          url: '',
          publishableKey: '',
          serviceRoleKey: '',
          dbUrl: '',
          source: 'none',
        });
      }
    );
  });

  test('nomes canônicos são lidos', () => {
    withEnv(
      {
        SUPABASE_URL: ' https://x.supabase.co ',
        SUPABASE_PUBLISHABLE_KEY: 'pub',
        SUPABASE_SERVICE_ROLE_KEY: 'svc',
        SUPABASE_DB_URL: 'postgres://local',
      },
      () => {
        expect(getSupabaseRuntimeConfig()).toEqual({
          url: 'https://x.supabase.co',
          publishableKey: 'pub',
          serviceRoleKey: 'svc',
          dbUrl: 'postgres://local',
          source: 'env',
        });
      }
    );
  });

  test('produção sem SESSION_SECRET falha, mesmo com service role/DB_URL', () => {
    withEnv(
      {
        NODE_ENV: 'production',
        SUPABASE_URL: 'https://x.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'svc',
        SUPABASE_DB_URL: 'postgres://local',
      },
      () => {
        expect(() => resolveSessionSecret()).toThrow(
          'SESSION_SECRET não configurado em produção'
        );
      }
    );
  });

  test('produção com SESSION_SECRET curto falha; com 32+ usa o explícito', () => {
    withEnv(
      { NODE_ENV: 'production', SESSION_SECRET: 'curto' },
      () => {
        expect(() => resolveSessionSecret()).toThrow('muito curto');
      }
    );
    const strong = 'a'.repeat(32);
    withEnv(
      { NODE_ENV: 'production', SESSION_SECRET: strong },
      () => {
        expect(resolveSessionSecret()).toBe(strong);
      }
    );
  });

  test('dev sem SESSION_SECRET usa aleatório, nunca derivado de outra chave', () => {
    withEnv(
      {
        SUPABASE_URL: 'https://x.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'svc',
        SUPABASE_DB_URL: 'postgres://local',
      },
      () => {
        const a = resolveSessionSecret();
        const b = resolveSessionSecret();
        expect(a).toHaveLength(64);
        expect(a).not.toBe(b);
      }
    );
  });
});
