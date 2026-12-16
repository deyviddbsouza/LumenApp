/**
 * Interface: categoria do lançamento — campo abre folha inferior com
 * busca sem acento, lista do tipo atual (personalizadas inclusas),
 * check no selecionado, Esc fecha só a folha e a escolha volta pro campo.
 */
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TransactionModal } from '../../src/components/TransactionModal';

function renderModal(onClose = mock(() => {})) {
  render(
    <TransactionModal
      open
      accounts={[
        {
          id: 'acc-1',
          name: 'Conta corrente',
          institution: 'Nubank',
          kind: 'checking',
          initialBalanceCents: 0,
        },
      ]}
      cards={[]}
      customCategories={[
        { id: 'cat-pet', name: 'Pet', kind: 'expense', icon: 'paw' },
        { id: 'cat-extra', name: 'Renda extra', kind: 'income', icon: 'wallet' },
      ]}
      onClose={onClose}
      onSave={() => {}}
    />
  );
  return onClose;
}

describe('Categoria em folha inferior (interface)', () => {
  test('campo mostra a atual e abre a folha com a lista do tipo', async () => {
    const user = userEvent.setup({ delay: null });
    renderModal();

    const field = screen.getByRole('button', { name: /Categoria Alimentação/ });
    expect(field.getAttribute('aria-haspopup')).toBe('dialog');
    await user.click(field);

    expect(screen.getByRole('dialog', { name: 'Categoria' })).toBeTruthy();
    // Despesa: padrão + personalizada de despesa; nada de receita.
    expect(screen.getByRole('option', { name: /Pet/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Renda extra/ })).toBeNull();
    const selected = screen.getByRole('option', { name: /Alimentação/ });
    expect(selected.getAttribute('aria-selected')).toBe('true');
    expect(selected.className).toContain('min-h-[48px]');
  });

  test('busca sem acento filtra e escolher fecha voltando pro campo', async () => {
    const user = userEvent.setup({ delay: null });
    renderModal();

    await user.click(screen.getByRole('button', { name: /Categoria Alimentação/ }));
    await user.type(screen.getByLabelText('Buscar categoria'), 'saude');

    expect(screen.queryByRole('option', { name: /Alimentação/ })).toBeNull();
    await user.click(screen.getByRole('option', { name: /Saúde/ }));

    expect(screen.queryByRole('dialog', { name: 'Categoria' })).toBeNull();
    expect(
      screen.getByRole('button', { name: /Categoria Saúde/ })
    ).toBeTruthy();
  });

  test('Esc fecha só a folha, sem fechar o lançamento', async () => {
    const user = userEvent.setup({ delay: null });
    const onClose = renderModal();

    await user.click(screen.getByRole('button', { name: /Categoria Alimentação/ }));
    expect(screen.getByRole('dialog', { name: 'Categoria' })).toBeTruthy();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Categoria' })).toBeNull();
    expect(screen.getByRole('dialog', { name: /Lançamento/ })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
