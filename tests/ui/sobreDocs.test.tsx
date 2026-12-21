import { describe, expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import { SobreDocContent, SOBRE_DOCS } from '../../src/components/SobreDocContent.tsx';
import { TERMS_VERSION } from '../../src/utils/termsVersion.ts';

/*
 * Textos de Termos/Privacidade especificados (2026-12-21): tópicos
 * estruturados e afirmações honestas — sem promessa de backup,
 * contato ou cifra das informações extras que não existam.
 */
describe('Termos e Privacidade especificados', () => {
  test('versão vigente é a data da revisão', () => {
    expect(TERMS_VERSION).toBe('2026-12-21');
  });

  test('privacidade cobre inventário, provedores, direitos e retenção', () => {
    const text = SOBRE_DOCS.privacidade.sections
      .flatMap((s) => [s.heading, ...s.paragraphs])
      .join(' ');
    for (const trecho of [
      'últimos 4 dígitos',
      'lido e interpretado no seu próprio aparelho',
      'Vercel',
      'Supabase',
      'Resend',
      'sem criptografia adicional',
      'não mantém backup automático',
      'apagados definitivamente após 30 dias',
      'Exportar dados',
      'LGPD',
      'Não vendemos seus dados',
    ]) {
      expect(text).toContain(trecho);
    }
  });

  test('termos cobrem conta, uso aceitável e responsabilidade', () => {
    const text = SOBRE_DOCS.termos.sections
      .flatMap((s) => [s.heading, ...s.paragraphs])
      .join(' ');
    for (const trecho of [
      'não é instituição financeira',
      'Seus dados são seus',
      'Uso aceitável',
      'como está',
      'Código de Defesa do Consumidor',
      'leis brasileiras',
    ]) {
      expect(text).toContain(trecho);
    }
  });

  test('renderiza tópicos com títulos, sem truncar', () => {
    render(<SobreDocContent doc="privacidade" />);
    expect(screen.getByText('Política de Privacidade')).toBeTruthy();
    expect(screen.getByText('12. Seus direitos')).toBeTruthy();
    render(<SobreDocContent doc="termos" />);
    expect(screen.getByText('Termos de Uso')).toBeTruthy();
  });
});
