import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

// Pré-carrega só o subset latin das duas fontes (Sora + Plus Jakarta):
// é o que o pt-BR usa no primeiro paint. Os demais subsets seguem sob
// demanda via unicode-range, sem preload. Os nomes têm hash, então os
// <link> são injetados a partir do bundle final.
const preloadLatinFonts = {
  name: 'preload-latin-fonts',
  apply: 'build' as const,
  transformIndexHtml: {
    order: 'post' as const,
    handler(
      _html: string,
      ctx: {bundle?: Record<string, unknown>}
    ): Array<{
      tag: string;
      attrs: Record<string, string>;
      injectTo: 'head';
    }> {
      const files = Object.keys(ctx.bundle ?? {}).filter((file) =>
        /(?:sora|plus-jakarta-sans)-latin-wght-normal-[^/]+\.woff2$/.test(file)
      );
      return files.sort().map((file) => ({
        tag: 'link',
        attrs: {
          rel: 'preload',
          as: 'font',
          type: 'font/woff2',
          crossorigin: 'anonymous',
          href: `/${file}`,
        },
        injectTo: 'head' as const,
      }));
    },
  },
};

export default defineConfig(() => {
  // Versão do rodapé do Perfil: lida do package.json no build e
  // injetada como constante (src/utils/appVersion.ts).
  const pkg = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')
  ) as { version?: string };
  return {
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version ?? 'dev'),
    },
    plugins: [
      preloadLatinFonts,
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png'],
        manifest: {
          id: '/',
          name: 'Lumen — Controle Financeiro',
          short_name: 'Lumen',
          description:
            'Sistema de controle financeiro pessoal: contas, cartões, planejamento mensal, evolução de receitas e despesas e metas.',
          theme_color: '#F7F7F4',
          background_color: '#F7F7F4',
          display: 'standalone',
          orientation: 'portrait',
          lang: 'pt-BR',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          // Fora do precache: imagens não referenciadas do AI Studio
          // (~400 kB) e subconjuntos de fonte que o pt-BR não usa
          // (latin-ext/cirílico/vietnamita/itálico baixam sob demanda
          // via unicode-range se algum caractere precisar).
          globIgnores: [
            '**/assets/aistudio/**',
            '**/*-latin-ext-*',
            '**/*-cyrillic-*',
            '**/*-vietnamese-*',
            '**/*-italic-*',
            // pdfjs (importação de PDF) é sob demanda: fora do precache
            // para não pesar a instalação; baixa na primeira importação.
            '**/pdf-*.js',
            '**/pdf.worker*.js',
            '**/pdfStatement-*.js',
          ],
          navigateFallbackDenylist: [/^\/api\//],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const rootDir = import.meta.dirname;
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      sourcemap: false,
      rolldownOptions: {
        output: {
          // React muda raramente: chunk próprio mantém o cache (e a
          // revisão do precache) entre deploys do app.
          codeSplitting: {
            groups: [
              {
                name: 'react-vendor',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              },
            ],
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      fs: {
        deny: [
          '.env',
          '.env.*',
          'server/**',
          'server.ts',
          'supabase/**',
          'api/**',
          'package.json',
          'package-lock.json',
          'bun.lock',
          'tsconfig.json',
          'vercel.json',
          'metadata.json',
          '*.pem',
          '*.key',
        ],
      },
    },
  };
});
