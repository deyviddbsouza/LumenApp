/**
 * Leitor de PDF sob demanda: primeira importação precisa de internet.
 * Offline sem cache e falha de rede no download viram a mensagem
 * amigável (PdfOfflineError), nunca erro cru; com o leitor já em
 * cache, offline não bloqueia.
 */
import { beforeEach, describe, expect, mock, test } from 'bun:test';
import {
  PDF_INVALID_MESSAGE,
  PDF_OFFLINE_MESSAGE,
  PdfInvalidError,
  PdfOfflineError,
  loadPdfReader,
  looksLikeNetworkFailure,
  parsePdfStatement,
  resetPdfReaderStateForTests,
  type PdfReader,
} from '../src/utils/pdfStatement';

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    data,
  };
}

const fakeReader = { pdfjs: {}, workerUrl: 'worker.js' } as unknown as PdfReader;

beforeEach(() => {
  resetPdfReaderStateForTests();
});

describe('loadPdfReader (PDF offline)', () => {
  test('offline e nunca baixou: mensagem clara, sem tentar baixar', async () => {
    const loader = mock(async () => fakeReader);
    await expect(
      loadPdfReader(loader, { online: false, storage: fakeStorage() })
    ).rejects.toBeInstanceOf(PdfOfflineError);
    await expect(
      loadPdfReader(loader, { online: false, storage: fakeStorage() })
    ).rejects.toThrow(PDF_OFFLINE_MESSAGE);
    expect(PDF_OFFLINE_MESSAGE).toContain('precisa de conexão');
    expect(PDF_OFFLINE_MESSAGE).toContain('OFX e CSV funcionam offline');
    expect(loader).not.toHaveBeenCalled();
  });

  test('falha de rede baixando o leitor vira a mesma mensagem', async () => {
    const loader = mock(async () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    });
    await expect(
      loadPdfReader(loader, { online: true, storage: fakeStorage() })
    ).rejects.toBeInstanceOf(PdfOfflineError);
  });

  test('offline com leitor já em cache não bloqueia', async () => {
    const loader = mock(async () => fakeReader);
    const storage = fakeStorage({ 'lumen-pdf-reader-cached': '1' });
    await expect(
      loadPdfReader(loader, { online: false, storage })
    ).resolves.toBe(fakeReader);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  test('online baixa, marca cache e depois offline reaproveita a sessão', async () => {
    const loader = mock(async () => fakeReader);
    const storage = fakeStorage();
    await loadPdfReader(loader, { online: true, storage });
    expect(storage.data.get('lumen-pdf-reader-cached')).toBe('1');
    // Mesmo sem a marca, a sessão já tem o leitor carregado.
    storage.data.clear();
    await expect(
      loadPdfReader(loader, { online: false, storage })
    ).resolves.toBe(fakeReader);
  });

  test('erro que não é de rede online não é mascarado', async () => {
    const loader = mock(async () => {
      throw new Error('boom interno');
    });
    await expect(
      loadPdfReader(loader, { online: true, storage: fakeStorage() })
    ).rejects.toThrow('boom interno');
  });
});

describe('looksLikeNetworkFailure (detecção restrita)', () => {
  test('TypeError de fetch é rede (Chrome/Firefox/Safari)', () => {
    expect(looksLikeNetworkFailure(new TypeError('Failed to fetch'))).toBe(
      true
    );
    expect(
      looksLikeNetworkFailure(
        new TypeError('NetworkError when attempting to fetch resource.')
      )
    ).toBe(true);
    expect(looksLikeNetworkFailure(new TypeError('Load failed'))).toBe(true);
  });

  test('falha de import dinâmico/chunk é rede', () => {
    expect(
      looksLikeNetworkFailure(
        new TypeError(
          'Failed to fetch dynamically imported module: https://exemplo/pdf.js'
        )
      )
    ).toBe(true);
    expect(
      looksLikeNetworkFailure(
        new TypeError('error loading dynamically imported module')
      )
    ).toBe(true);
    expect(
      looksLikeNetworkFailure(
        new TypeError('Importing a module script failed.')
      )
    ).toBe(true);
    const chunk = new Error('Loading chunk pdf failed.');
    chunk.name = 'ChunkLoadError';
    expect(looksLikeNetworkFailure(chunk)).toBe(true);
  });

  test('worker só é rede com causa de fetch/import', () => {
    expect(
      looksLikeNetworkFailure(
        new Error(
          'Setting up fake worker failed: "Failed to fetch dynamically imported module".'
        )
      )
    ).toBe(true);
    // "worker" genérico (ex.: erro interno do pdfjs) não é rede.
    expect(
      looksLikeNetworkFailure(new Error('Worker was destroyed'))
    ).toBe(false);
    expect(
      looksLikeNetworkFailure(
        new Error('Setting up fake worker failed: "Invalid PDF structure."')
      )
    ).toBe(false);
  });

  test('substrings soltas não são rede', () => {
    expect(looksLikeNetworkFailure(new Error('network chunk worker'))).toBe(
      false
    );
    expect(
      looksLikeNetworkFailure(new Error('Invalid PDF structure.'))
    ).toBe(false);
    // "Failed to fetch" fora de TypeError não basta.
    expect(looksLikeNetworkFailure(new Error('Failed to fetch'))).toBe(false);
  });

  test('erro com "worker" baixando o leitor não vira mensagem offline', async () => {
    const loader = mock(async () => {
      throw new Error('Worker script exploded');
    });
    await expect(
      loadPdfReader(loader, { online: true, storage: fakeStorage() })
    ).rejects.toThrow('Worker script exploded');
  });
});

describe('parsePdfStatement com PDF corrompido de verdade', () => {
  test('bytes inválidos: arquivo inválido, nunca falta de internet', async () => {
    // pdfjs real instalado; worker apontando para o arquivo local.
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const workerUrl = new URL(
      '../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs',
      import.meta.url
    ).href;
    const loader = async () =>
      ({ pdfjs, workerUrl }) as unknown as PdfReader;

    for (const bytes of [
      new TextEncoder().encode('isto nao e um pdf, so texto qualquer'),
      new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Type /Catalog'),
    ]) {
      const err = await parsePdfStatement(bytes.buffer as ArrayBuffer, {
        loader,
        online: true,
        storage: fakeStorage(),
      }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(PdfInvalidError);
      expect(err).not.toBeInstanceOf(PdfOfflineError);
      expect((err as Error).message).toBe(PDF_INVALID_MESSAGE);
      expect((err as Error).message).not.toContain('conexão');
    }
  });
});
