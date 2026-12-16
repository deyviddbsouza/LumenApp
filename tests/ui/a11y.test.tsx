/**
 * Interface: acessibilidade de modal/menu/listbox feitos à mão —
 * foco preso (Tab/Shift+Tab, inclusive com foco fora), fundo inerte,
 * Esc fecha e devolve o foco ao gatilho, setas no menu "⋯" e na
 * folha de categoria.
 */
import { useState } from 'react';
import { describe, expect, test } from 'bun:test';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog } from '../../src/components/ConfirmDialog';
import { TransactionModal } from '../../src/components/TransactionModal';
import { TransactionsView } from '../../src/components/views/TransactionsView';
import { makeState, SELECTED_MONTH } from './fixtures';

function ModalHarness() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <ConfirmDialog
        request={
          open
            ? {
                title: 'Excluir conta?',
                description: 'Os lançamentos vinculados serão removidos.',
                confirmLabel: 'Excluir',
                onConfirm: () => {},
              }
            : null
        }
        onCancel={() => setOpen(false)}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

describe('Modal — foco preso, fundo inerte e retorno (interface)', () => {
  test('Tab gira dentro do diálogo e o fundo fica inerte', async () => {
    const user = userEvent.setup({ delay: null });
    const { container } = render(<ModalHarness />);

    const trigger = screen.getByRole('button', { name: 'Abrir' });
    await user.click(trigger);
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    // Fundo (container do app) fora de Tab e da árvore acessível.
    expect(container.hasAttribute('inert')).toBe(true);
    expect(container.getAttribute('aria-hidden')).toBe('true');

    const fechar = within(dialog).getByRole('button', { name: 'Fechar' });
    const cancelar = within(dialog).getByRole('button', { name: 'Cancelar' });
    const excluir = within(dialog).getByRole('button', { name: 'Excluir' });
    expect(document.activeElement).toBe(cancelar);

    await user.tab();
    expect(document.activeElement).toBe(excluir);
    await user.tab(); // último -> volta ao primeiro, sem vazar
    expect(document.activeElement).toBe(fechar);
    await user.tab({ shift: true }); // primeiro -> último
    expect(document.activeElement).toBe(excluir);

    // Foco escapando pro <body> (clique no backdrop): Tab reentra.
    (document.activeElement as HTMLElement).blur();
    await user.tab();
    expect(document.activeElement).toBe(fechar);
  });

  test('Escape fecha, remove o inerte e devolve o foco ao gatilho', async () => {
    const user = userEvent.setup({ delay: null });
    const { container } = render(<ModalHarness />);

    const trigger = screen.getByRole('button', { name: 'Abrir' });
    await user.click(trigger);
    expect(screen.getByRole('alertdialog')).toBeTruthy();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(container.hasAttribute('inert')).toBe(false);
    expect(container.hasAttribute('aria-hidden')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });
});

describe('Menu ⋯ — setas, Escape e retorno de foco (interface)', () => {
  function renderTransactions() {
    render(
      <TransactionsView
        state={makeState()}
        selectedMonth={SELECTED_MONTH}
        categoryFilter="all"
        privacyHidden={false}
        onCategoryFilterChange={() => {}}
        onAddTransaction={() => {}}
        onEditTransaction={() => {}}
        onTogglePaid={() => {}}
        onDeleteTransaction={() => {}}
        onImportTransactions={async () => 0}
        onAdjustAccountBalance={async () => {}}
      />
    );
  }

  test('abrir foca o primeiro item; setas/Home/End navegam; Esc volta', async () => {
    const user = userEvent.setup({ delay: null });
    renderTransactions();

    const trigger = screen.getByRole('button', {
      name: 'Mais ações para Café da manhã',
    });
    await user.click(trigger);
    const menu = screen.getByRole('menu', {
      name: 'Ações para Café da manhã',
    });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe(menu.id);

    const editar = within(menu).getByRole('menuitem', { name: 'Editar' });
    const excluir = within(menu).getByRole('menuitem', { name: 'Excluir' });
    expect(document.activeElement).toBe(editar);

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(
      within(menu).getByRole('menuitem', { name: /Marcar como/ })
    );
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(excluir);
    await user.keyboard('{ArrowDown}'); // gira pro primeiro
    expect(document.activeElement).toBe(editar);
    await user.keyboard('{ArrowUp}'); // gira pro último
    expect(document.activeElement).toBe(excluir);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(editar);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  test('ArrowDown no botão ⋯ abre o menu', async () => {
    const user = userEvent.setup({ delay: null });
    renderTransactions();

    const trigger = screen.getByRole('button', {
      name: 'Mais ações para Café da manhã',
    });
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    expect(
      screen.getByRole('menu', { name: 'Ações para Café da manhã' })
    ).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole('menuitem', { name: 'Editar' })
    );
  });
});

describe('Folha de categoria — listbox com setas (interface)', () => {
  test('setas/Home/End movem entre opções; um único Tab stop', async () => {
    const user = userEvent.setup({ delay: null });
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
        customCategories={[]}
        onClose={() => {}}
        onSave={() => {}}
      />
    );

    await user.click(
      screen.getByRole('button', { name: /Categoria Alimentação/ })
    );
    // Escopo na folha: atrás dela há <option> nativos do select de conta.
    const sheet = screen.getByRole('dialog', { name: 'Categoria' });
    const options = within(sheet).getAllByRole('option');
    const tabStops = options.filter((o) => o.tabIndex === 0);
    expect(tabStops).toHaveLength(1);
    expect(tabStops[0]?.getAttribute('aria-selected')).toBe('true');

    options[0]?.focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(options[1]);
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(options[options.length - 1]);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(options[0]);
    await user.keyboard('{ArrowUp}'); // gira pro último
    expect(document.activeElement).toBe(options[options.length - 1]);
  });
});
