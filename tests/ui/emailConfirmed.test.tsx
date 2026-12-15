/**
 * Interface: tela pós-confirmação de e-mail — sucesso leva ao app ou
 * ao login conforme a sessão; erro orienta o reenvio.
 */
import { describe, expect, test } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';
import { EmailConfirmedScreen } from '../../src/components/EmailConfirmedScreen';
import { CONFIRMATION_LINK_INVALID_MESSAGE } from '../../src/utils/emailConfirmation';

describe('EmailConfirmedScreen (interface)', () => {
  test('sucesso: título, texto e botão "Entrar no Lumen" chamando onContinue', () => {
    let continued = 0;
    render(
      <EmailConfirmedScreen
        result={{ kind: 'confirmed' }}
        hasSession={false}
        onContinue={() => {
          continued += 1;
        }}
      />
    );

    expect(screen.getByRole('status')).toBeTruthy();
    const title = screen.getByRole('heading', { name: 'E-mail confirmado!' });
    expect(document.activeElement).toBe(title);
    expect(
      screen.getByText(/Sua conta está pronta\. Agora é só entrar/)
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar no Lumen' }));
    expect(continued).toBe(1);
  });

  test('erro sem sessão: alerta, orientação de reenvio e "Ir para o login"', () => {
    let continued = 0;
    render(
      <EmailConfirmedScreen
        result={{ kind: 'error', message: CONFIRMATION_LINK_INVALID_MESSAGE }}
        hasSession={false}
        onContinue={() => {
          continued += 1;
        }}
      />
    );

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Link expirado ou inválido' })
    ).toBeTruthy();
    expect(
      screen.getByText(/enviaremos um novo e-mail de confirmação/)
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Ir para o login' }));
    expect(continued).toBe(1);
  });

  test('erro com sessão: botão volta ao app, não ao login', () => {
    render(
      <EmailConfirmedScreen
        result={{ kind: 'error', message: CONFIRMATION_LINK_INVALID_MESSAGE }}
        hasSession
        onContinue={() => {}}
      />
    );

    expect(screen.getByRole('button', { name: 'Voltar ao Lumen' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ir para o login' })).toBeNull();
  });
});
