import { describe, expect, test } from 'bun:test';
import {
  decryptRefreshToken,
  encryptRefreshToken,
  InvalidRefreshTokenError,
  SupabaseSessionStore,
  type EncryptedRefreshToken,
  type SupabaseSessionBackend,
  type SupabaseSessionRefresher,
} from '../server/supabaseSessionStore.ts';

const SECRET = 'segredo-de-sessao-de-teste-com-32+chars';
const USER = 'usr_teste';

function jwt(expSeconds: number): string {
  const enc = (o: unknown) =>
    Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${enc({ alg: 'HS256' })}.${enc({ sub: USER, exp: expSeconds })}.assinatura`;
}

class MemoryBackend implements SupabaseSessionBackend {
  rows = new Map<string, EncryptedRefreshToken>();
  failLoad = false;
  failSave = false;
  async load(userId: string) {
    if (this.failLoad) throw new Error('RPC respondeu 404');
    return this.rows.get(userId) ?? null;
  }
  async save(userId: string, row: EncryptedRefreshToken) {
    if (this.failSave) throw new Error('RPC respondeu 404');
    this.rows.set(userId, row);
  }
  async remove(userId: string) {
    this.rows.delete(userId);
  }
}

function makeStore(
  backend: SupabaseSessionBackend | null,
  refresher: SupabaseSessionRefresher | null,
  now: () => number = Date.now
) {
  return new SupabaseSessionStore({
    secret: SECRET,
    backend,
    refresher,
    now,
    onError: () => {},
  });
}

describe('cifra do refresh token', () => {
  test('round-trip sem texto puro; segredo/AAD errados falham', () => {
    const row = encryptRefreshToken(
      'refresh-secreto-123',
      SECRET,
      USER,
      new Date(Date.now() + 1000).toISOString()
    );
    expect(JSON.stringify(row)).not.toContain('refresh-secreto-123');
    expect(decryptRefreshToken(row, SECRET, USER)).toBe('refresh-secreto-123');
    expect(() => decryptRefreshToken(row, 'outro-segredo', USER)).toThrow();
    // AAD amarra a linha ao usuário: copiar p/ outro user não decifra.
    expect(() => decryptRefreshToken(row, SECRET, 'outro-user')).toThrow();
    // IV aleatório: mesma entrada, ciphertext diferente.
    const again = encryptRefreshToken('refresh-secreto-123', SECRET, USER, row.expiresAt);
    expect(again.ciphertext).not.toBe(row.ciphertext);
  });
});

describe('SupabaseSessionStore', () => {
  test('remember persiste cifrado; instância nova carrega e renova', async () => {
    const backend = new MemoryBackend();
    const exp = Math.floor(Date.now() / 1000) + 3600;
    await makeStore(backend, null).remember(USER, jwt(exp), 'refresh-1');
    const row = backend.rows.get(USER)!;
    expect(row.ciphertext).not.toContain('refresh-1');
    expect(decryptRefreshToken(row, SECRET, USER)).toBe('refresh-1');

    // Instância nova (memória vazia): renova no GoTrue e salva o rotacionado.
    const seen: string[] = [];
    const refresher: SupabaseSessionRefresher = async (rt) => {
      seen.push(rt);
      return { accessToken: jwt(exp + 3600), refreshToken: 'refresh-2', expiresInSeconds: 3600 };
    };
    const fresh = makeStore(backend, refresher);
    const sess = await fresh.get(USER);
    expect(seen).toEqual(['refresh-1']);
    expect(sess?.refreshToken).toBe('refresh-2');
    expect(decryptRefreshToken(backend.rows.get(USER)!, SECRET, USER)).toBe('refresh-2');
    // Segunda chamada usa a memória, sem renovar de novo.
    await fresh.get(USER);
    expect(seen).toHaveLength(1);
  });

  test('access vencido em memória renova com o refresh da memória', async () => {
    const backend = new MemoryBackend();
    let now = Date.now();
    const store = makeStore(
      backend,
      async () => ({ accessToken: jwt(Math.floor(now / 1000) + 3600), refreshToken: 'refresh-2' }),
      () => now
    );
    await store.remember(USER, jwt(Math.floor(now / 1000) + 60), 'refresh-1');
    now += 120_000;
    const sess = await store.get(USER);
    expect(sess?.refreshToken).toBe('refresh-2');
    expect(decryptRefreshToken(backend.rows.get(USER)!, SECRET, USER)).toBe('refresh-2');
  });

  test('invalid_grant por rotação concorrente recarrega e tenta o token novo', async () => {
    const backend = new MemoryBackend();
    const exp = Math.floor(Date.now() / 1000) + 3600;
    await makeStore(backend, null).remember(USER, jwt(exp), 'refresh-velho');

    const store = makeStore(backend, async (rt) => {
      if (rt === 'refresh-velho') {
        // Outra instância rotacionou e salvou enquanto tentávamos.
        backend.rows.set(
          USER,
          encryptRefreshToken('refresh-novo', SECRET, USER, new Date(Date.now() + 1000).toISOString())
        );
        throw new InvalidRefreshTokenError();
      }
      return { accessToken: jwt(exp), refreshToken: 'refresh-3' };
    });
    const sess = await store.get(USER);
    expect(sess?.refreshToken).toBe('refresh-3');
  });

  test('invalid_grant definitivo limpa memória e linha', async () => {
    const backend = new MemoryBackend();
    const exp = Math.floor(Date.now() / 1000) + 3600;
    await makeStore(backend, null).remember(USER, jwt(exp), 'refresh-morto');
    const store = makeStore(backend, async () => {
      throw new InvalidRefreshTokenError();
    });
    expect(await store.get(USER)).toBeNull();
    expect(backend.rows.has(USER)).toBe(false);
    expect(store.has(USER)).toBe(false);
  });

  test('fallback: backend quebrado não quebra remember/get/clear', async () => {
    const backend = new MemoryBackend();
    backend.failSave = true;
    backend.failLoad = true;
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const store = makeStore(backend, async () => {
      throw new Error('rede');
    });
    await store.remember(USER, jwt(exp), 'refresh-1');
    expect(store.has(USER)).toBe(true);
    expect((await store.get(USER))?.refreshToken).toBe('refresh-1');
    await store.clear(USER);
    expect(store.has(USER)).toBe(false);
    // Instância nova sem memória e backend quebrado: null, sem lançar.
    expect(await makeStore(backend, async () => { throw new Error('rede'); }).get(USER)).toBeNull();
  });

  test('sem backend (sem service role) fica só em memória', async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const store = makeStore(null, null);
    await store.remember(USER, jwt(exp), 'refresh-1');
    expect((await store.get(USER))?.refreshToken).toBe('refresh-1');
    await store.clear(USER);
    expect(await store.get(USER)).toBeNull();
  });

  test('clear (logout-all/senha/exclusão) apaga a linha persistida', async () => {
    const backend = new MemoryBackend();
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const store = makeStore(backend, null);
    await store.remember(USER, jwt(exp), 'refresh-1');
    expect(backend.rows.has(USER)).toBe(true);
    await store.clear(USER);
    expect(backend.rows.has(USER)).toBe(false);
    // Nem uma instância nova ressuscita a sessão.
    expect(await makeStore(backend, async () => { throw new Error('não devia chamar'); }).get(USER)).toBeNull();
  });

  test('linha vencida ou indecifrável é descartada', async () => {
    const backend = new MemoryBackend();
    backend.rows.set(
      USER,
      encryptRefreshToken('refresh-1', SECRET, USER, new Date(Date.now() - 1000).toISOString())
    );
    const store = makeStore(backend, async () => { throw new Error('não devia chamar'); });
    expect(await store.get(USER)).toBeNull();
    expect(backend.rows.has(USER)).toBe(false);

    backend.rows.set(
      USER,
      encryptRefreshToken('refresh-1', 'segredo-antigo', USER, new Date(Date.now() + 1000).toISOString())
    );
    expect(await store.get(USER)).toBeNull();
    expect(backend.rows.has(USER)).toBe(false);
  });
});
