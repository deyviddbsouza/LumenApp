/**
 * Leitor de PDF sob demanda: primeira importação precisa de internet.
 * Offline sem cache e falha de rede no download viram a mensagem
 * amigável (PdfOfflineError), nunca erro cru; com o leitor já em
 * cache, offline não bloqueia.
 */
import { beforeEach, describe, expect, mock, test } from 'bun:test';
import {
  PDF_OFFLINE_MESSAGE,
  PdfOfflineError,
  loadPdfReader,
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
