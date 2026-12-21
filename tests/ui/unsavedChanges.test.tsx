/**
 * Interface: guarda de alterações não salvas — Perfil (sair da
 * seção com digitação pendente pede confirmação; limpo sai direto;
 * descartar volta ao gravado; continuar mantém o digitado;
 * beforeunload ligado enquanto sujo) e modais de formulário
 * (fechar sujo confirma, limpo fecha direto, Escape idem).
 */
import { useState } from 'react';
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProfileView } from '../../src/components/views/ProfileView';
import { TransactionModal } from '../../src/components/TransactionModal';
import { AccountModal } from '../../src/components/modals/AccountModal';
import { AccountsAndCardsView } from '../../src/components/views/AccountsAndCardsView';
import type { AuthUser } from '../../src/data/apiClient';
import { DEFAULT_REMINDER_PREFS } from '../../src/utils/reminders';
import { makeState } from './fixtures';

const baseUser: AuthUser = {
  id: 'usr-unsaved',
  name: 'Maria Silva',
  email: 'maria@exemplo.com',
  avatarColor: '#0F172A',
  customFields: [],
  createdAt: '2026-12-01T00:00:00.000Z',
};

function renderProfile(onDirtyChange = mock((_dirty: boolean) => {})) {
  render(
    <ProfileView
      privacyHidden={false}
      user={baseUser}
      state={makeState()}
      onUserUpdated={() => {}}
      onClearFinancialData={async () => false}
      onLogout={() => {}}
      onNavigate={() => {}}
      onDirtyChange={onDirtyChange}
      onSaveCategory={async () => true}
      onDeleteCategory={() => {}}
      reminderPrefs={DEFAULT_REMINDER_PREFS}
      onReminderPrefsChange={() => {}}
      themePreference="light"
      onThemePreferenceChange={() => {}}
    />
  );
  return onDirtyChange;
}

function menuButton(label: string): HTMLElement {
  const button = screen
    .getAllByRole('button')
    .find((el) => el.textContent?.includes(label));
  if (!button) throw new Error(`item de menu não encontrado: ${label}`);
  return button;
}

describe('Perfil: alterações não salvas', () => {
  test('limpo troca de seção direto, sem confirmação', async () => {
    const user = userEvent.setup({ delay: null });
    renderProfile();

    await user.click(menuButton('Dados pessoais'));
    expect(screen.getByLabelText(/Nome completo/)).toBeTruthy();
    expect(screen.queryByText('Alterações não salvas')).toBeNull();

    await user.click(menuButton('Segurança'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('Segurança de Acesso')).toBeTruthy();
  });

  test('sujo pede confirmação; continuar mantém, descartar volta ao gravado', async () => {
    const user = userEvent.setup({ delay: null });
    const onDirtyChange = renderProfile();

    await user.click(menuButton('Dados pessoais'));
    const nameInput = screen.getByLabelText(/Nome completo/);
    await user.clear(nameInput);
    await user.type(nameInput, 'Maria Souza');

    // Indicador perto do salvar + aviso ao App (troca de aba).
    expect(screen.getByText('Alterações não salvas')).toBeTruthy();
    expect(onDirtyChange).toHaveBeenCalledWith(true);

    // Tentar sair da seção: confirmação, sem trocar ainda.
    await user.click(menuButton('Segurança'));
    expect(
      screen.getByText('Descartar alterações não salvas?')
    ).toBeTruthy();
    expect(screen.getByLabelText(/Nome completo/)).toBeTruthy();

    // Continuar editando: diálogo some, digitado intacto.
    await user.click(
      screen.getByRole('button', { name: 'Continuar editando' })
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(
      (screen.getByLabelText(/Nome completo/) as HTMLInputElement).value
    ).toBe('Maria Souza');

    // Sair de novo e descartar: troca de seção e o formulário volta
    // ao que está gravado.
    await user.click(menuButton('Segurança'));
    await user.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(screen.getByText('Segurança de Acesso')).toBeTruthy();
    expect(onDirtyChange).toHaveBeenCalledWith(false);

    await user.click(menuButton('Dados pessoais'));
    expect(
      (screen.getByLabelText(/Nome completo/) as HTMLInputElement).value
    ).toBe('Maria Silva');
    expect(screen.queryByText('Alterações não salvas')).toBeNull();
  });

  test('beforeunload só segura a aba enquanto há digitação pendente', async () => {
    const user = userEvent.setup({ delay: null });
    renderProfile();

    const cleanEvent = new window.Event('beforeunload', {
      cancelable: true,
    });
    window.dispatchEvent(cleanEvent);
    expect(cleanEvent.defaultPrevented).toBe(false);

    await user.click(menuButton('Dados pessoais'));
    const nameInput = screen.getByLabelText(/Nome completo/);
    await user.type(nameInput, ' Souza');

    const dirtyEvent = new window.Event('beforeunload', {
      cancelable: true,
    });
    window.dispatchEvent(dirtyEvent);
    expect(dirtyEvent.defaultPrevented).toBe(true);
  });
});

function TxHarness() {
  const [open, setOpen] = useState(true);
  const state = makeState();
  return (
    <TransactionModal
      open={open}
      accounts={state.accounts}
      cards={state.cards}
      customCategories={state.categories}
      editingTransaction={null}
      defaultMode="expense"
      onClose={() => setOpen(false)}
      onSave={() => {}}
    />
  );
}

function AccountHarness() {
  const [open, setOpen] = useState(true);
  return (
    <AccountModal
      open={open}
      editingAccount={null}
      onClose={() => setOpen(false)}
      onSave={() => {}}
    />
  );
}

describe('Modais de formulário: fechar com alteração digitada', () => {
  test('lançamento limpo fecha direto no Cancelar', async () => {
    const user = userEvent.setup({ delay: null });
    render(<TxHarness />);

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  test('lançamento sujo confirma no Cancelar e no Escape; continuar mantém', async () => {
    const user = userEvent.setup({ delay: null });
    render(<TxHarness />);

    await user.type(screen.getByLabelText('Descrição'), 'Mercado');
    expect(screen.getByText('Alterações não salvas')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(
      screen.getByText('Descartar alterações não salvas?')
    ).toBeTruthy();

    await user.click(
      screen.getByRole('button', { name: 'Continuar editando' })
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(
      (screen.getByLabelText('Descrição') as HTMLInputElement).value
    ).toBe('Mercado');

    await user.keyboard('{Escape}');
    expect(
      screen.getByText('Descartar alterações não salvas?')
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('conta suja confirma no X; descartar fecha', async () => {
    const user = userEvent.setup({ delay: null });
    render(<AccountHarness />);

    await user.type(screen.getByLabelText('Banco ou Instituição'), 'Nubank');
    await user.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(
      screen.getByText('Descartar alterações não salvas?')
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Ajustar saldo: guarda de alterações não salvas', () => {
  function renderAccounts() {
    render(
      <AccountsAndCardsView
        state={makeState()}
        privacyHidden={false}
        onAddAccount={() => {}}
        onEditAccount={() => {}}
        onDeleteAccount={() => {}}
        onAdjustAccountBalance={async () => {}}
        onAddCard={() => {}}
        onEditCard={() => {}}
        onDeleteCard={() => {}}
        onPayCardInvoice={async () => {}}
        onAddSubscription={() => {}}
        onEditSubscription={() => {}}
        onToggleSubscription={() => {}}
        onDeleteSubscription={() => {}}
      />
    );
  }

  test('abrir sem digitar não está sujo e Cancelar fecha direto', async () => {
    const user = userEvent.setup({ delay: null });
    renderAccounts();

    await user.click(screen.getByRole('button', { name: /Ajustar saldo/ }));
    expect(screen.getByRole('dialog', { name: /Ajustar saldo/ })).toBeTruthy();
    // O campo nasce preenchido com o saldo atual: isso não é digitação.
    expect(screen.queryByText('Alterações não salvas')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('dialog', { name: /Ajustar saldo/ })).toBeNull();
  });

  test('digitar outro valor está sujo e Cancelar pede confirmação', async () => {
    const user = userEvent.setup({ delay: null });
    renderAccounts();

    await user.click(screen.getByRole('button', { name: /Ajustar saldo/ }));
    const input = screen.getByLabelText(/Saldo real/);
    await user.clear(input);
    await user.type(input, '9.999,99');
    expect(screen.getByText('Alterações não salvas')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: 'Continuar editando' })
    );
    expect(screen.getByRole('dialog', { name: /Ajustar saldo/ })).toBeTruthy();
  });
});
