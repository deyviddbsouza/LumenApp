import React from 'react';
import { SobreDocContent, type SobreDoc } from '../../SobreDocContent';

export type { SobreDoc };

/**
 * Telas simples de Privacidade/Termos/Suporte dentro do app (não há
 * páginas públicas): texto curto e honesto em pt-BR, sem inventar
 * endereço de contato. O texto vive em SobreDocContent, a mesma
 * fonte dos links de Termos/Privacidade do cadastro.
 */
export const SobreSection: React.FC<{ doc: SobreDoc }> = ({ doc }) => (
  <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg">
    <SobreDocContent doc={doc} />
  </section>
);
