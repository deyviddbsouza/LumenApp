import { describe, expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import { PublicDocPage } from '../../src/components/PublicDocPage.tsx';
import { publicDocFromPathname } from '../../src/utils/publicDocRoute.ts';

/*
 * Páginas públicas /privacidade e /termos: leitura sem login do
 * mesmo texto do Perfil/cadastro, com caminho de volta ao app e
 * link entre os dois documentos.
 */
describe('rota pública de documento', () => {
  test('reconhece privacidade e termos, com ou sem barra final', () => {
    expect(publicDocFromPathname('/privacidade')).toBe('privacidade');
    expect(publicDocFromPathname('/privacidade/')).toBe('privacidade');
    expect(publicDocFromPathname('/termos')).toBe('termos');
    expect(publicDocFromPathname('/termos/')).toBe('termos');
  });

  test('qualquer outro caminho segue para o app', () => {
    expect(publicDocFromPathname('/')).toBeNull();
    expect(publicDocFromPathname('/suporte')).toBeNull();
    expect(publicDocFromPathname('/privacidade/extra')).toBeNull();
    expect(publicDocFromPathname('/TERMOS')).toBeNull();
  });
});

describe('página pública de privacidade', () => {
  test('renderiza sem auth: título, tópico, versão e links', () => {
    render(<PublicDocPage doc="privacidade" />);
    expect(
      screen.getByRole('heading', { name: 'Política de Privacidade' })
    ).toBeTruthy();
    expect(screen.getByText('1. Quem trata seus dados')).toBeTruthy();
    expect(
      screen.getByText(/Versão vigente de 21 de dezembro de 2026 \(2026-12-21\)/)
    ).toBeTruthy();

    const termos = screen.getByRole('link', { name: /Termos de Uso/ });
    expect(termos.getAttribute('href')).toBe('/termos');

    const entrar = screen.getAllByRole('link', { name: /Entrar no Lumen/ });
    expect(entrar.length).toBeGreaterThan(0);
    for (const link of entrar) {
      expect(link.getAttribute('href')).toBe('/');
    }
  });

  test('termos linka de volta para a privacidade', () => {
    render(<PublicDocPage doc="termos" />);
    expect(
      screen.getByRole('heading', { name: 'Termos de Uso' })
    ).toBeTruthy();
    expect(screen.getByText('1. O serviço')).toBeTruthy();
    const privacidade = screen.getByRole('link', {
      name: /Política de Privacidade/,
    });
    expect(privacidade.getAttribute('href')).toBe('/privacidade');
  });
});
