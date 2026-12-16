import { describe, expect, test } from 'bun:test';
import {
  BREAKER_OPEN_MS,
  DEGRADED_FALLBACK_MAX,
  hashRateLimitKey,
  MemoryRateLimiter,
  SharedRateLimiter,
  type RateLimitRpcCaller,
} from '../server/rateLimit.ts';

const MAX = 10;
const WINDOW_MS = 15 * 60 * 1000;

describe('hashRateLimitKey', () => {
  test('não expõe e-mail/IP e é estável', () => {
    const raw = '203.0.113.7|alguem@exemplo.com';
    const hash = hashRateLimitKey(raw, 'segredo-de-teste');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain('alguem');
    expect(hash).not.toContain('203.0.113.7');
    expect(hashRateLimitKey(raw, 'segredo-de-teste')).toBe(hash);
    // Segredo diferente => chave diferente (HMAC, não hash puro do e-mail)
    expect(hashRateLimitKey(raw, 'outro-segredo')).not.toBe(hash);
    // Sem segredo também hasheia (SHA-256 com domínio)
    expect(hashRateLimitKey(raw)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRateLimitKey(raw)).not.toBe(hash);
  });
});

describe('MemoryRateLimiter (fallback)', () => {
  test('bloqueia só depois do máximo, na mesma janela', () => {
    const limiter = new MemoryRateLimiter();
    const t0 = 1_000_000;
    for (let i = 1; i <= MAX; i++) {
      const r = limiter.hit('k', MAX, WINDOW_MS, t0 + i);
      expect(r.blocked).toBe(false);
      expect(r.count).toBe(i);
      expect(r.resetAt).toBe(t0 + 1 + WINDOW_MS);
    }
    expect(limiter.hit('k', MAX, WINDOW_MS, t0 + 99).blocked).toBe(true);
    // Outra chave não é afetada
    expect(limiter.hit('outra', MAX, WINDOW_MS, t0 + 99).blocked).toBe(false);
  });

  test('janela vencida reinicia a contagem', () => {
    const limiter = new MemoryRateLimiter();
    const t0 = 1_000_000;
    for (let i = 0; i <= MAX; i++) limiter.hit('k', MAX, WINDOW_MS, t0);
    expect(limiter.hit('k', MAX, WINDOW_MS, t0).blocked).toBe(true);
    const after = limiter.hit('k', MAX, WINDOW_MS, t0 + WINDOW_MS);
    expect(after.blocked).toBe(false);
    expect(after.count).toBe(1);
  });
});

describe('SharedRateLimiter', () => {
  test('usa a RPC compartilhada com chave hasheada e janela em segundos', async () => {
    const calls: Array<[string, number, number]> = [];
    let count = 0;
    const rpc: RateLimitRpcCaller = async (keyHash, windowSeconds, maxHits) => {
      calls.push([keyHash, windowSeconds, maxHits]);
      count += 1;
      return { blocked: count > maxHits, count, resetAt: Date.now() + windowSeconds * 1000 };
    };
    const limiter = new SharedRateLimiter({ secret: 's', rpcCaller: rpc });
    for (let i = 0; i < MAX; i++) {
      expect(await limiter.isLimited('1.2.3.4|a@b.com', MAX, WINDOW_MS)).toBe(false);
    }
    expect(await limiter.isLimited('1.2.3.4|a@b.com', MAX, WINDOW_MS)).toBe(true);
    expect(calls).toHaveLength(MAX + 1);
    for (const [keyHash, windowSeconds, maxHits] of calls) {
      expect(keyHash).toMatch(/^[0-9a-f]{64}$/);
      expect(keyHash).not.toContain('a@b.com');
      expect(windowSeconds).toBe(900);
      expect(maxHits).toBe(MAX);
    }
  });

  test('RPC configurada mas falhando: fallback estrito bloqueia na 4ª', async () => {
    const errors: unknown[] = [];
    let rpcCalls = 0;
    const rpc: RateLimitRpcCaller = async () => {
      rpcCalls += 1;
      throw new Error('rate limit RPC respondeu 404');
    };
    const limiter = new SharedRateLimiter({
      secret: 's',
      rpcCaller: rpc,
      retryDelayMs: 0,
      onFallbackError: (err) => errors.push(err),
    });
    // Sem a contagem compartilhada, o teto local é DEGRADED_FALLBACK_MAX
    for (let i = 0; i < DEGRADED_FALLBACK_MAX; i++) {
      expect(await limiter.isLimited('1.2.3.4|a@b.com', MAX, WINDOW_MS)).toBe(false);
    }
    expect(await limiter.isLimited('1.2.3.4|a@b.com', MAX, WINDOW_MS)).toBe(true);
    // Log com throttle: 1 registro, não um por tentativa
    expect(errors).toHaveLength(1);
    // Breaker abriu após 3 falhas: a 4ª nem chamou a RPC
    expect(rpcCalls).toBe(3 * 2); // 3 tentativas × (chamada + retry)
  });

  test('falha transitória única: retry resolve e não degrada nem bloqueia', async () => {
    let calls = 0;
    const errors: unknown[] = [];
    const rpc: RateLimitRpcCaller = async (_k, _w, maxHits) => {
      calls += 1;
      if (calls === 1) throw new Error('rede piscou');
      return { blocked: 1 > maxHits, count: 1, resetAt: Date.now() + WINDOW_MS };
    };
    const limiter = new SharedRateLimiter({
      secret: 's',
      rpcCaller: rpc,
      retryDelayMs: 0,
      onFallbackError: (err) => errors.push(err),
    });
    expect(await limiter.isLimited('k', MAX, WINDOW_MS)).toBe(false);
    expect(calls).toBe(2);
    expect(errors).toHaveLength(0);
  });

  test('breaker pula a RPC e, vencido o prazo, recuperação volta ao compartilhado', async () => {
    let now = 1_000_000;
    let fail = true;
    let rpcCalls = 0;
    let count = 0;
    const rpc: RateLimitRpcCaller = async (_k, _w, maxHits) => {
      rpcCalls += 1;
      if (fail) throw new Error('RPC fora do ar');
      count += 1;
      return { blocked: count > maxHits, count, resetAt: now + WINDOW_MS };
    };
    const limiter = new SharedRateLimiter({
      secret: 's',
      rpcCaller: rpc,
      retryDelayMs: 0,
      now: () => now,
      onFallbackError: () => {},
    });
    // 3 falhas seguidas abrem o breaker; limite estrito já vale
    for (let i = 0; i < DEGRADED_FALLBACK_MAX; i++) {
      expect(await limiter.isLimited('k', MAX, WINDOW_MS)).toBe(false);
    }
    const callsWhenOpen = rpcCalls;
    expect(await limiter.isLimited('k', MAX, WINDOW_MS)).toBe(true);
    expect(rpcCalls).toBe(callsWhenOpen); // não martelou a RPC
    // RPC volta, mas breaker ainda aberto: continua estrito sem chamar
    fail = false;
    expect(await limiter.isLimited('k', MAX, WINDOW_MS)).toBe(true);
    expect(rpcCalls).toBe(callsWhenOpen);
    // Prazo vencido: sonda a RPC, sucesso restaura o limite compartilhado
    now += BREAKER_OPEN_MS;
    expect(await limiter.isLimited('k', MAX, WINDOW_MS)).toBe(false);
    expect(rpcCalls).toBe(callsWhenOpen + 1);
    for (let i = count; i < MAX; i++) {
      expect(await limiter.isLimited('k', MAX, WINDOW_MS)).toBe(false);
    }
    expect(await limiter.isLimited('k', MAX, WINDOW_MS)).toBe(true);
  });

  test('sem Supabase configurado usa só memória', async () => {
    const limiter = new SharedRateLimiter({ secret: 's', rpcCaller: null });
    for (let i = 0; i < MAX; i++) {
      expect(await limiter.isLimited('k', MAX, WINDOW_MS)).toBe(false);
    }
    expect(await limiter.isLimited('k', MAX, WINDOW_MS)).toBe(true);
  });

  test('RPC caindo no meio da janela não zera a contagem (espelho em memória)', async () => {
    let count = 0;
    let fail = false;
    const resetAt = Date.now() + WINDOW_MS;
    const rpc: RateLimitRpcCaller = async (_k, _w, maxHits) => {
      if (fail) throw new Error('rede caiu');
      count += 1;
      return { blocked: count > maxHits, count, resetAt };
    };
    const limiter = new SharedRateLimiter({
      secret: 's',
      rpcCaller: rpc,
      onFallbackError: () => {},
    });
    for (let i = 0; i < MAX; i++) {
      expect(await limiter.isLimited('k', MAX, WINDOW_MS)).toBe(false);
    }
    fail = true;
    // Espelho tinha count=10; o fallback soma a 11ª e bloqueia
    expect(await limiter.isLimited('k', MAX, WINDOW_MS)).toBe(true);
  });
});
