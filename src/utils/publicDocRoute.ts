import type { SobreDoc } from '../components/SobreDocContent';

/*
 * Páginas públicas dos documentos legais: /privacidade e /termos
 * abrem sem login (link compartilhável, leitura antes do cadastro).
 * O rewrite da Vercel já entrega o index.html para qualquer caminho
 * fora de /api, então basta reconhecer o pathname aqui — o main.tsx
 * renderiza a página pública em vez do App (sem sessão, sem intro,
 * sem convite de instalação). Barra final tolerada; qualquer outro
 * caminho (inclusive /suporte, que segue só dentro do app) é null.
 */
export type PublicDoc = Extract<SobreDoc, 'privacidade' | 'termos'>;

export function publicDocFromPathname(pathname: string): PublicDoc | null {
  const normalized =
    pathname.length > 1 && pathname.endsWith('/')
      ? pathname.slice(0, -1)
      : pathname;
  if (normalized === '/privacidade') return 'privacidade';
  if (normalized === '/termos') return 'termos';
  return null;
}
