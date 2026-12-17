/**
 * Interface: aviso de Caps Lock nos campos de senha — aparece com
 * getModifierState('CapsLock') no keydown/keyup, some ao desligar e
 * ao sair do campo (blur), entra no aria-describedby junto com
 * erro/regras/dica e não bloqueia o envio.
 */
import { describe, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthScreen } from '../../src/components/AuthScreen';
import { ConfirmDialog } from '../../src/components/ConfirmDialog';

/** Tecla com o estado do Caps Lock que o navegador reportaria. */
function keyWithCapsLock(
  input: HTMLElement,
  type: 'keydown' | 'keyup',
  capsLockOn: boolean
) {
  const event = new KeyboardEvent(type, { key: 'a', bubbles: true });
  Object.defineProperty(event, 'getModifierState', {
    value: (modifier: string) => modifier === 'CapsLock' && capsLockOn,
  });
  fireEvent(input, event);
}

function describedBy(input: HTMLElement): string[] {
  return input.getAttribute('aria-describedby')?.split(' ') ?? [];
}

describe('Aviso de Caps Lock (interface)', () => {
  test('login: liga, junta com o erro no describedby, desliga e blur limpa', async () => {
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: 'Já sou cadastrado' }));
    await user.click(
      screen.getByRole('button', { name: 'Continuar com E-mail' })
    );

    const password = screen.getByLabelText('Senha');
    expect(screen.queryByText('Caps Lock ativado')).toBeNull();

    // Liga: aviso visível, anunciado e ligado ao campo.
    keyWithCapsLock(password, 'keydown', true);
    const warning = screen.getByText('Caps Lock ativado');
    expect(warning.closest('p')?.id).toBe('auth-password-caps-lock');
    expect(warning.closest('p')?.getAttribute('role')).toBe('status');
    expect(describedBy(password)).toEqual(['auth-password-caps-lock']);

    // Não bloqueia o envio: enviar vazio mostra o erro e o
    // describedby junta erro + aviso.
    const submit = screen
      .getAllByRole('button', { name: 'Entrar' })
      .find((b) => (b as HTMLButtonElement).type === 'submit');
    fireEvent.click(submit as HTMLButtonElement);
    expect(document.getElementById('auth-password-error')).toBeTruthy();
    expect(describedBy(password)).toEqual([
      'auth-password-error',
      'auth-password-caps-lock',
    ]);
    expect(screen.getByText('Caps Lock ativado')).toBeTruthy();

    // Desliga: aviso some, erro continua descrito.
    keyWithCapsLock(password, 'keyup', false);
    expect(screen.queryByText('Caps Lock ativado')).toBeNull();
    expect(describedBy(password)).toEqual(['auth-password-error']);

    // Liga de novo e sai do campo: blur limpa o aviso.
    keyWithCapsLock(password, 'keydown', true);
    expect(screen.getByText('Caps Lock ativado')).toBeTruthy();
    fireEvent.blur(password);
    expect(screen.queryByText('Caps Lock ativado')).toBeNull();
    expect(describedBy(password)).toEqual(['auth-password-error']);
  });

  test('cadastro: aviso junta com as regras; confirmação também avisa', async () => {
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    const password = screen.getByLabelText('Senha');
    keyWithCapsLock(password, 'keydown', true);
    expect(screen.getByText('Caps Lock ativado')).toBeTruthy();
    expect(describedBy(password)).toEqual([
      'auth-password-caps-lock',
      'auth-password-rules',
    ]);

    // Cada campo tem o seu estado: sair da senha limpa o aviso dela.
    fireEvent.change(password, { target: { value: 'SenhaForte1!' } });
    fireEvent.blur(password);
    expect(screen.queryByText('Caps Lock ativado')).toBeNull();
    // Com senha digitada, o medidor de força também descreve o campo.
    expect(describedBy(password)).toEqual([
      'auth-password-strength',
      'auth-password-rules',
    ]);
  });

  test('redefinir: senha e confirmação avisam de forma independente', () => {
    render(
      <AuthScreen
        onAuthenticated={mock(() => {})}
        recoveryAccessToken="token-de-teste"
      />
    );

    const password = screen.getByLabelText('Nova senha');
    const confirm = screen.getByLabelText('Confirmar nova senha');

    keyWithCapsLock(confirm, 'keydown', true);
    expect(screen.getByText('Caps Lock ativado')).toBeTruthy();
    expect(describedBy(confirm)).toEqual(['auth-confirm-password-caps-lock']);
    expect(describedBy(password)).toEqual(['auth-password-rules']);

    fireEvent.blur(confirm);
    expect(screen.queryByText('Caps Lock ativado')).toBeNull();
    expect(confirm.getAttribute('aria-describedby')).toBeNull();
  });

  test('confirmação de senha (modal): aviso junta com dica e erro', () => {
    render(
      <ConfirmDialog
        request={{
          title: 'Limpar meus dados?',
          description: 'Isso apaga tudo.',
          confirmLabel: 'Limpar',
          requiresPassword: true,
          onConfirm: mock(() => {}),
        }}
        onCancel={mock(() => {})}
        onClose={mock(() => {})}
      />
    );

    const password = screen.getByLabelText('Senha atual');
    keyWithCapsLock(password, 'keydown', true);
    expect(screen.getByText('Caps Lock ativado')).toBeTruthy();
    expect(describedBy(password)).toEqual([
      'confirm-dialog-password-hint',
      'confirm-dialog-password-caps-lock',
    ]);

    // Confirmar sem senha: erro aparece e o describedby junta os três.
    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(document.getElementById('confirm-dialog-password-error')).toBeTruthy();
    expect(describedBy(password)).toEqual([
      'confirm-dialog-password-hint',
      'confirm-dialog-password-error',
      'confirm-dialog-password-caps-lock',
    ]);

    keyWithCapsLock(password, 'keyup', false);
    expect(screen.queryByText('Caps Lock ativado')).toBeNull();
  });
});
