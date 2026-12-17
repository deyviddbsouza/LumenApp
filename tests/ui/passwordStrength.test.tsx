/**
 * Interface: medidor de força de senha no cadastro, na redefinição
 * e na troca de senha do Perfil — rótulo textual (não só cor),
 * role="meter" com valor, ligado ao campo por aria-describedby
 * junto com erro/regras, sem aria-live anunciando a cada tecla.
 * As 5 regras continuam sendo o requisito de aceite.
 */
import { describe, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthScreen } from '../../src/components/AuthScreen';
import { SegurancaSection } from '../../src/components/views/profile/SegurancaSection';
import type { ProfileForm } from '../../src/components/views/profile/useProfileForm';
import { getPasswordChecks, validatePassword } from '../../src/utils/authValidation';

function describedBy(input: HTMLElement): string[] {
  return input.getAttribute('aria-describedby')?.split(' ') ?? [];
}

describe('Medidor de força de senha (interface)', () => {
  test('cadastro: some vazio, mostra Fraca/Forte com rótulo e meter', async () => {
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    const password = screen.getByLabelText('Senha');
    // Vazio: sem medidor, describedby só com as regras (como antes).
    expect(screen.queryByText('Força da senha')).toBeNull();
    expect(describedBy(password)).toEqual(['auth-password-rules']);

    // Passa nas 5 regras, mas o medidor diz a verdade: fraca.
    fireEvent.change(password, { target: { value: 'Senha@123' } });
    expect(screen.getByText('Fraca')).toBeTruthy();
    const meter = screen.getByRole('meter', { name: 'Força da senha' });
    expect(Number(meter.getAttribute('aria-valuenow'))).toBeLessThan(40);
    expect(meter.getAttribute('aria-valuetext')).toBe('Fraca');
    expect(describedBy(password)).toEqual([
      'auth-password-strength',
      'auth-password-rules',
    ]);
    // Sem live region: nada anunciando a cada tecla.
    expect(
      document
        .getElementById('auth-password-strength')
        ?.querySelector('[aria-live], [role="status"], [role="alert"]')
    ).toBeNull();

    fireEvent.change(password, { target: { value: 'Xk9#mQ2$vL8p' } });
    expect(screen.getByText('Forte')).toBeTruthy();
    expect(
      Number(
        screen
          .getByRole('meter', { name: 'Força da senha' })
          .getAttribute('aria-valuenow')
      )
    ).toBeGreaterThanOrEqual(65);
  });

  test('cadastro: senha com o próprio nome/e-mail é fraca com dica', async () => {
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    fireEvent.change(screen.getByLabelText('Nome completo'), {
      target: { value: 'Maria Silva' },
    });
    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: 'maria@exemplo.com' },
    });
    fireEvent.change(screen.getByLabelText('Senha'), {
      target: { value: 'Maria#Silva2026' },
    });

    expect(screen.getByText('Fraca')).toBeTruthy();
    expect(
      screen.getByText('Evite usar seu nome ou e-mail na senha.')
    ).toBeTruthy();
  });

  test('redefinir: medidor presente e ligado ao campo', () => {
    render(
      <AuthScreen
        onAuthenticated={mock(() => {})}
        recoveryAccessToken="token-de-teste"
      />
    );
    const password = screen.getByLabelText('Nova senha');
    fireEvent.change(password, { target: { value: 'zX!9qW#7mK2$pL5&nB8' } });

    expect(screen.getByText('Excelente')).toBeTruthy();
    expect(describedBy(password)).toEqual([
      'auth-password-strength',
      'auth-password-rules',
    ]);
  });

  test('troca de senha no Perfil: medidor com nome/e-mail do usuário', () => {
    const form = {
      name: 'Maria Silva',
      email: 'maria@exemplo.com',
      currentPassword: '',
      setCurrentPassword: mock(() => {}),
      newPassword: 'Maria#Silva2026',
      setNewPassword: mock(() => {}),
      showNewPassword: false,
      setShowNewPassword: mock(() => {}),
      passwordSubmitted: false,
      savingPassword: false,
      passwordFeedback: null,
      newPasswordValidation: validatePassword('Maria#Silva2026'),
      newPasswordChecks: getPasswordChecks('Maria#Silva2026'),
      handleChangePassword: mock((e: React.FormEvent) => e.preventDefault()),
      confirmLogoutAll: false,
      setConfirmLogoutAll: mock(() => {}),
      logoutAllPassword: '',
      setLogoutAllPassword: mock(() => {}),
      logoutAllError: null,
      setLogoutAllError: mock(() => {}),
      logoutAllPasswordRef: { current: null },
      loggingOutAll: false,
      handleLogoutAll: mock(async () => {}),
    } as unknown as ProfileForm;

    render(<SegurancaSection form={form} />);

    const password = screen.getByLabelText(/Nova senha/);
    expect(screen.getByText('Fraca')).toBeTruthy();
    expect(describedBy(password)).toEqual([
      'pwd-new-strength',
      'pwd-new-rules',
    ]);
  });
});
