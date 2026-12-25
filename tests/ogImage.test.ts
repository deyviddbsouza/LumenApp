import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Regressão: og:image apontava para /icon-512.png, arquivo que não
// existe em public/ nem é gerado pelo script de ícones, e twitter:card
// estava duplicado. A imagem de compartilhamento (1200x630) é gerada
// por scripts/generate-og-image.mjs no build, como os ícones PWA.
const root = fileURLToPath(new URL('../', import.meta.url));
const html = readFileSync(path.join(root, 'index.html'), 'utf8');

function metaContents(attribute: string, value: string): string[] {
  const pattern = new RegExp(
    `<meta\\s+${attribute}="${value}"\\s+content="([^"]*)"`,
    'g'
  );
  return [...html.matchAll(pattern)].map((match) => match[1] as string);
}

describe('imagem de compartilhamento (og/twitter)', () => {
  test('og:image e twitter:image apontam para /og-image.png, sem duplicatas', () => {
    const ogImages = metaContents('property', 'og:image');
    expect(ogImages).toHaveLength(1);
    expect(ogImages[0]).toEndWith('/og-image.png');
    expect(metaContents('property', 'og:image:width')).toEqual(['1200']);
    expect(metaContents('property', 'og:image:height')).toEqual(['630']);
    expect(metaContents('property', 'og:image:type')).toEqual(['image/png']);

    expect(metaContents('name', 'twitter:card')).toEqual([
      'summary_large_image',
    ]);
    const twitterImages = metaContents('name', 'twitter:image');
    expect(twitterImages).toHaveLength(1);
    expect(twitterImages[0]).toBe(ogImages[0] as string);

    expect(html).not.toContain('icon-512.png');
  });

  test('gerador produz public/og-image.png com 1200x630', () => {
    execFileSync('node', ['scripts/generate-og-image.mjs'], { cwd: root });
    const file = path.join(root, 'public', 'og-image.png');
    expect(existsSync(file)).toBe(true);

    const png = readFileSync(file);
    // Assinatura PNG + IHDR com largura/altura nos bytes 16..24.
    expect([...png.subarray(0, 8)]).toEqual([
      137, 80, 78, 71, 13, 10, 26, 10,
    ]);
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });
});
