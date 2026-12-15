import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Renderiza modais/folhas direto no <body>, fora da árvore da aba.
 *
 * Sem isso, um modal aberto de dentro de uma tela (importar extrato,
 * ajustar saldo) fica preso ao ancestral animado da aba
 * (.animate-view-in): um ancestral com transform vira a referência de
 * posicionamento do `fixed inset-0` do backdrop (ele passa a cobrir só
 * a área da aba, não a tela) e cria um stacking context que deixa a
 * folha ATRÁS da barra de navegação inferior, mesmo com z-50.
 * No body, o backdrop cobre a tela inteira e fica acima da navegação.
 */
export function ModalPortal({ children }: { children: ReactNode }) {
  return createPortal(children, document.body);
}
