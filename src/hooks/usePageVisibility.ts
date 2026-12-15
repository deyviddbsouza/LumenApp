import { useEffect } from 'react';

/**
 * Classe aplicada no <html> enquanto a aba/app está oculto. O CSS
 * (index.css) usa ela para pausar as animações infinitas — fundo animado
 * do login, skeleton e spinner — e economizar bateria em celular fraco.
 * Ao voltar para a aba a classe sai e as animações retomam de onde
 * pararam (animation-play-state não reinicia a animação).
 */
export const PAGE_HIDDEN_CLASS = 'lumen-page-hidden';

type VisibilityDocument = Pick<Document, 'hidden' | 'documentElement'>;

export function syncPageHiddenClass(
  doc: VisibilityDocument = document
): void {
  doc.documentElement.classList.toggle(PAGE_HIDDEN_CLASS, doc.hidden);
}

/**
 * Mantém PAGE_HIDDEN_CLASS sincronizada com document.hidden.
 * Sem estado de propósito: alternar a classe direto no DOM evita
 * re-renderizar o App inteiro a cada troca de aba.
 */
export function usePageVisibility(): void {
  useEffect(() => {
    const sync = () => syncPageHiddenClass();
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      document.documentElement.classList.remove(PAGE_HIDDEN_CLASS);
    };
  }, []);
}
