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
 */
export async function parsePdfStatement(
  bytes: ArrayBuffer
): Promise<ParsedStatement> {
  // Build "legacy": a padrão exige APIs de navegador muito novas
  // (ex.: Uint8Array.toHex) que o Safari do iPhone pode não ter.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const workerUrl = (
    await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  ).default;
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
  } finally {
    await loadingTask.destroy();
  }
}
