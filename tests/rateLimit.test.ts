import { describe, expect, test } from 'bun:test';
import {
  AuthRateLimiter,
  AUTH_EMAIL_ATTEMPT_DEGRADED_MAX,
  AUTH_EMAIL_ATTEMPT_MAX,
  AUTH_IP_ATTEMPT_DEGRADED_MAX,
  AUTH_IP_ATTEMPT_MAX,
  AUTH_PAIR_ATTEMPT_DEGRADED_MAX,
  AUTH_PAIR_ATTEMPT_MAX,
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

describe('AuthRateLimiter (três baldes)', () => {
  /** RPC falsa com contagem compartilhada por chave, como a real. */
  function fakeSharedRpc(calls?: Array<[string, number, number]>): RateLimitRpcCaller {
    const counts = new Map<string, number>();
    return async (keyHash, windowSeconds, maxHits) => {
      calls?.push([keyHash, windowSeconds, maxHits]);
      const count = (counts.get(keyHash) ?? 0) + 1;
      counts.set(keyHash, count);
      return {
        blocked: count > maxHits,
        count,
        resetAt: Date.now() + windowSeconds * 1000,
      };
    };
  }

  test('password spraying: mesmo IP em muitos e-mails bate no limite por IP', async () => {
    const calls: Array<[string, number, number]> = [];
    const limiter = new AuthRateLimiter({ secret: 's', rpcCaller: fakeSharedRpc(calls) });
    // Cada e-mail é novo (par e e-mail nunca bloqueiam), mas o IP soma.
    for (let i = 0; i < AUTH_IP_ATTEMPT_MAX; i++) {
      expect(await limiter.isLimited('203.0.113.7', `vitima${i}@exemplo.com`)).toBe(false);
    }
    expect(await limiter.isLimited('203.0.113.7', 'mais-uma@exemplo.com')).toBe(true);
    // Outro IP não é afetado pelo spraying alheio.
    expect(await limiter.isLimited('198.51.100.9', 'mais-uma@exemplo.com')).toBe(false);
    // Três baldes de tentativa, limites 20/40/120 (o dobro dos de
    // falha: sucesso não conta como falha), chaves só em HMAC.
    expect(calls.slice(0, 3).map(([, , max]) => max)).toEqual([
      AUTH_PAIR_ATTEMPT_MAX,
      AUTH_EMAIL_ATTEMPT_MAX,
      AUTH_IP_ATTEMPT_MAX,
    ]);
    for (const [keyHash] of calls) {
      expect(keyHash).toMatch(/^[0-9a-f]{64}$/);
      expect(keyHash).not.toContain('exemplo.com');
      expect(keyHash).not.toContain('203.0.113.7');
    }
    expect(new Set(calls.slice(0, 3).map(([k]) => k)).size).toBe(3);
  });

  test('ataque distribuído: muitos IPs num e-mail bate no limite por e-mail', async () => {
    const limiter = new AuthRateLimiter({ secret: 's', rpcCaller: fakeSharedRpc() });
    // Cada IP é novo (par e IP nunca bloqueiam), mas o e-mail soma.
    // Caixa/espaços variados contam como o mesmo e-mail.
    for (let i = 0; i < AUTH_EMAIL_ATTEMPT_MAX; i++) {
      const email = i % 2 === 0 ? 'vitima@exemplo.com' : ' Vitima@Exemplo.com ';
      expect(await limiter.isLimited(`203.0.113.${i}`, email)).toBe(false);
    }
    expect(await limiter.isLimited('198.51.100.1', 'vitima@exemplo.com')).toBe(true);
    // Outro e-mail, de IP novo, não é afetado.
    expect(await limiter.isLimited('198.51.100.2', 'outra@exemplo.com')).toBe(false);
  });

  test('um IP só não trava a vítima: par bloqueia sem inflar o balde do e-mail', async () => {
    const limiter = new AuthRateLimiter({ secret: 's', rpcCaller: fakeSharedRpc() });
    for (let i = 0; i < AUTH_PAIR_ATTEMPT_MAX; i++) {
      expect(await limiter.isLimited('203.0.113.7', 'vitima@exemplo.com')).toBe(false);
    }
    // Atacante continua martelando do mesmo IP: bloqueado pelo par e
    // essas tentativas NÃO somam no balde do e-mail (curto-circuito).
    for (let i = 0; i < 30; i++) {
      expect(await limiter.isLimited('203.0.113.7', 'vitima@exemplo.com')).toBe(true);
    }
    // A dona, de outro IP, ainda entra: o balde do e-mail só tem as
    // contribuições que o par permitiu, abaixo do teto de tentativa.
    expect(await limiter.isLimited('198.51.100.9', 'vitima@exemplo.com')).toBe(false);
  });

  test('uso normal não é afetado (erros de senha, vários aparelhos, NAT)', async () => {
    const limiter = new AuthRateLimiter({ secret: 's', rpcCaller: fakeSharedRpc() });
    // Dona errando a senha algumas vezes no celular e no computador.
    for (let i = 0; i < 4; i++) {
      expect(await limiter.isLimited('203.0.113.7', 'dona@exemplo.com')).toBe(false);
      expect(await limiter.isLimited('198.51.100.9', 'dona@exemplo.com')).toBe(false);
    }
    // Família/escritório atrás do mesmo IP: várias contas, poucas
    // tentativas cada — bem abaixo do teto do balde por IP.
    for (let pessoa = 0; pessoa < 8; pessoa++) {
      for (let i = 0; i < 3; i++) {
        expect(
          await limiter.isLimited('203.0.113.7', `pessoa${pessoa}@exemplo.com`)
        ).toBe(false);
      }
    }
  });

  test('sem e-mail (reset-password): vale par + IP, sem balde global', async () => {
    const limiter = new AuthRateLimiter({ secret: 's', rpcCaller: null });
    for (let i = 0; i < AUTH_PAIR_ATTEMPT_MAX; i++) {
      expect(await limiter.isLimited('203.0.113.7', null)).toBe(false);
    }
    expect(await limiter.isLimited('203.0.113.7', null)).toBe(true);
    // Outro IP continua conseguindo redefinir: nada de trava global.
    expect(await limiter.isLimited('198.51.100.9', null)).toBe(false);
    // E-mail vazio segue o mesmo caminho (registro/forgot inválidos).
    expect(await limiter.isLimited('198.51.100.9', '   ')).toBe(false);
  });

  test('fallback degradado continua estrito nos três baldes', async () => {
    const failingRpc: RateLimitRpcCaller = async () => {
      throw new Error('rate limit RPC respondeu 404');
    };
    const degraded = () =>
      new AuthRateLimiter({
        secret: 's',
        rpcCaller: failingRpc,
        retryDelayMs: 0,
        onFallbackError: () => {},
      });

    // Par: teto degradado proporcional ao de tentativa.
    const pair = degraded();
    for (let i = 0; i < AUTH_PAIR_ATTEMPT_DEGRADED_MAX; i++) {
      expect(await pair.isLimited('203.0.113.7', 'a@exemplo.com')).toBe(false);
    }
    expect(await pair.isLimited('203.0.113.7', 'a@exemplo.com')).toBe(true);

    // Spraying degradado: teto por IP proporcional, não o cheio.
    const spraying = degraded();
    for (let i = 0; i < AUTH_IP_ATTEMPT_DEGRADED_MAX; i++) {
      expect(await spraying.isLimited('203.0.113.7', `v${i}@exemplo.com`)).toBe(false);
    }
    expect(await spraying.isLimited('203.0.113.7', 'mais@exemplo.com')).toBe(true);

    // Distribuído degradado: teto por e-mail proporcional, não o cheio.
    const distributed = degraded();
    for (let i = 0; i < AUTH_EMAIL_ATTEMPT_DEGRADED_MAX; i++) {
      expect(await distributed.isLimited(`203.0.113.${i}`, 'vitima@exemplo.com')).toBe(
        false
      );
    }
    expect(await distributed.isLimited('198.51.100.1', 'vitima@exemplo.com')).toBe(true);
  });
});
