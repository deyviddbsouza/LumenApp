import {
  MAX_STATEMENT_FILE_BYTES,
  STATEMENT_FILE_TOO_LARGE_MESSAGE,
  StatementImportTooLargeError,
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

export const PDF_INVALID_MESSAGE =
  'Esse PDF parece corrompido ou inválido e não pôde ser lido. Exporte o extrato de novo no app do banco, ou use OFX/CSV.';

export class PdfInvalidError extends Error {
  constructor() {
    super(PDF_INVALID_MESSAGE);
    this.name = 'PdfInvalidError';
  }
}

/*
 * Teto de páginas: extrato mensal tem 1–10 páginas e um anual
 * detalhado, dezenas. 100 páginas é folga larga; acima disso é
 * quase certamente outro documento (ou abuso) e extrair texto de
 * milhares de páginas travaria o aparelho.
 */
export const MAX_PDF_PAGES = 100;

export const PDF_TOO_MANY_PAGES_MESSAGE = `Esse PDF tem páginas demais para importar de uma vez (limite de ${MAX_PDF_PAGES} páginas). Exporte um período menor do extrato, ou em OFX/CSV, e tente de novo.`;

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

/**
 * Só padrões específicos de falha de rede ao baixar o leitor/worker.
 * Nada de substring solta ("worker", "chunk", "network"): um PDF
 * corrompido pode gerar erro contendo essas palavras e não é falta
 * de internet — mandar reconectar não resolveria.
 */
export function looksLikeNetworkFailure(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : String(err);

  // Import dinâmico do leitor não baixou (Chrome/Firefox/Safari) ou
  // chunk nomeado do bundler.
  if (
    /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|loading chunk [\w-]+ failed/i.test(
      message
    ) ||
    name === 'ChunkLoadError'
  ) {
    return true;
  }

  // TypeError de fetch: Chrome "Failed to fetch", Firefox
  // "NetworkError when attempting to fetch resource", Safari
  // "Load failed".
  if (
    err instanceof TypeError &&
    /^(failed to fetch|networkerror|load failed)\b/i.test(message.trim())
  ) {
    return true;
  }

  // Worker do pdfjs: ele embrulha a causa em
  // 'Setting up fake worker failed: "<causa>".' — só é rede se a
  // causa for uma das falhas de fetch/import acima.
  if (
    /setting up fake worker failed/i.test(message) &&
    /(failed to fetch|networkerror|load failed|dynamically imported module|module script failed)/i.test(
      message
    )
  ) {
    return true;
  }

  return false;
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
  bytes: ArrayBuffer,
  options: {
    loader?: PdfReaderLoader;
    online?: boolean;
    storage?: FlagStorage | null;
  } = {}
): Promise<ParsedStatement> {
  // Teto de arquivo antes de baixar/abrir o leitor: nem gasta rede.
  if (bytes.byteLength > MAX_STATEMENT_FILE_BYTES) {
    throw new StatementImportTooLargeError(
      STATEMENT_FILE_TOO_LARGE_MESSAGE
    );
  }
  const { pdfjs, workerUrl } = await loadPdfReader(options.loader, options);
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(bytes) });
  try {
    const pdf = await loadingTask.promise;
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new StatementImportTooLargeError(PDF_TOO_MANY_PAGES_MESSAGE);
    }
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
    // é a de conexão, não o erro cru do pdfjs. PDF corrompido
    // (InvalidPDFException, ex.: "Invalid PDF structure.") ganha
    // mensagem de arquivo inválido — nunca a de conexão.
    if (looksLikeNetworkFailure(err)) throw new PdfOfflineError();
    if (err instanceof Error && err.name === 'InvalidPDFException') {
      throw new PdfInvalidError();
    }
    throw err;
  } finally {
    await loadingTask.destroy();
  }
}
