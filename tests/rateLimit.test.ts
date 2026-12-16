import { describe, expect, test } from 'bun:test';
import {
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

  test('RPC falhando (ex.: migração não aplicada) cai para memória sem lançar', async () => {
    const errors: unknown[] = [];
    const rpc: RateLimitRpcCaller = async () => {
      throw new Error('rate limit RPC respondeu 404');
    };
    const limiter = new SharedRateLimiter({
      secret: 's',
      rpcCaller: rpc,
      onFallbackError: (err) => errors.push(err),
    });
    for (let i = 0; i < MAX; i++) {
      expect(await limiter.isLimited('1.2.3.4|a@b.com', MAX, WINDOW_MS)).toBe(false);
    }
    // O fallback continua limitando: a 11ª bloqueia igual ao Map antigo
    expect(await limiter.isLimited('1.2.3.4|a@b.com', MAX, WINDOW_MS)).toBe(true);
    // Log com throttle: 1 registro, não um por tentativa
    expect(errors).toHaveLength(1);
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
