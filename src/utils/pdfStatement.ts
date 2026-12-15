import {
  parsePdfStatementText,
  type ParsedStatement,
} from './statementImport';

/**
 * Extrai o texto de um PDF de extrato no cliente com pdfjs-dist, carregado
 * sob demanda (import dinâmico): quem nunca importa PDF não baixa o
 * pdfjs (~460 kB) nem o worker (~1,3 MB), e os dois ficam fora do
 * precache do PWA (ver globIgnores no vite.config.ts) — a primeira
 * importação de PDF precisa de internet; OFX/CSV seguem offline.
 * A interface avisa isso (ver StatementImportModal) e qualquer falha
 * de rede ao baixar o leitor vira PdfOfflineError, nunca erro cru.
 */
export const PDF_OFFLINE_MESSAGE =
  'Importar PDF precisa de conexão na primeira vez, para baixar o leitor. OFX e CSV funcionam offline. Conecte-se e tente de novo, ou exporte o extrato em OFX/CSV no app do banco.';

export class PdfOfflineError extends Error {
  constructor() {
    super(PDF_OFFLINE_MESSAGE);
    this.name = 'PdfOfflineError';
  }
}

type PdfJsModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs');

export interface PdfReader {
  pdfjs: PdfJsModule;
  workerUrl: string;
}

type PdfReaderLoader = () => Promise<PdfReader>;

interface FlagStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

// Marca de que o leitor já foi baixado alguma vez neste aparelho: os
// arquivos têm cache longo/imutável, então offline ele tende a abrir
// do cache do navegador — não bloquear à toa nesse caso.
const READER_CACHED_KEY = 'lumen-pdf-reader-cached';
let readerLoadedInSession = false;

function defaultStorage(): FlagStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readerProbablyCached(storage: FlagStorage | null): boolean {
  if (readerLoadedInSession) return true;
  try {
    return storage?.getItem(READER_CACHED_KEY) === '1';
  } catch {
    return false;
  }
}

async function defaultLoader(): Promise<PdfReader> {
  // Build "legacy": a padrão exige APIs de navegador muito novas
  // (ex.: Uint8Array.toHex) que o Safari do iPhone pode não ter.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const workerUrl = (
    await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  ).default;
  return { pdfjs, workerUrl };
}

function looksLikeNetworkFailure(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /fetch|network|chunk|dynamically imported|load failed|worker/i.test(
    message
  );
}

/**
 * Baixa (ou reaproveita do cache) o leitor de PDF.
 * Offline sem nunca ter baixado: PdfOfflineError antes de tentar.
 * Falha de rede no download: mesma mensagem amigável.
 */
export async function loadPdfReader(
  loader: PdfReaderLoader = defaultLoader,
  options: { online?: boolean; storage?: FlagStorage | null } = {}
): Promise<PdfReader> {
  const online =
    options.online ??
    (typeof navigator === 'undefined' ? true : navigator.onLine);
  const storage =
    options.storage === undefined ? defaultStorage() : options.storage;

  if (!online && !readerProbablyCached(storage)) {
    throw new PdfOfflineError();
  }
  try {
    const reader = await loader();
    readerLoadedInSession = true;
    try {
      storage?.setItem(READER_CACHED_KEY, '1');
    } catch {
      // Sem localStorage o leitor só fica em cache nesta sessão.
    }
    return reader;
  } catch (err) {
    if (!online || looksLikeNetworkFailure(err)) {
      // Cache pode ter sido limpo: próxima vez volta a exigir conexão.
      try {
        storage?.removeItem(READER_CACHED_KEY);
      } catch {
        // ignore
      }
      throw new PdfOfflineError();
    }
    throw err;
  }
}

/** Só para testes: volta o estado "nunca baixou o leitor". */
export function resetPdfReaderStateForTests(): void {
  readerLoadedInSession = false;
}

export async function parsePdfStatement(
  bytes: ArrayBuffer
): Promise<ParsedStatement> {
  const { pdfjs, workerUrl } = await loadPdfReader();
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(bytes) });
  try {
    const pdf = await loadingTask.promise;
    const pageTexts: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      // Agrupa os fragmentos por linha (mesma coordenada Y), ordenados
      // por X, para reconstruir as linhas da tabela do extrato.
      const rows = new Map<number, Array<{ x: number; str: string }>>();
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const y = Math.round(item.transform[5]);
        const row = rows.get(y) ?? [];
        row.push({ x: item.transform[4], str: item.str });
        rows.set(y, row);
      }
      const lines = [...rows.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([, parts]) =>
          parts
            .sort((a, b) => a.x - b.x)
            .map((part) => part.str)
            .join(' ')
        );
      pageTexts.push(lines.join('\n'));
    }
    return parsePdfStatementText(pageTexts.join('\n'));
  } catch (err) {
    // O worker é baixado aqui: se a rede caiu no caminho, a mensagem
    // é a de conexão, não o erro cru do pdfjs. PDF corrompido online
    // segue como erro de leitura (tratado no modal).
    if (looksLikeNetworkFailure(err)) throw new PdfOfflineError();
    throw err;
  } finally {
    await loadingTask.destroy();
  }
}
