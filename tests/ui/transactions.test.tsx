/**
 * Interface: tela de Transações — menu "⋯", filtros, busca e paginação.
 * Renderiza a view real com callbacks mockados (sem rede).
 */
import { useState } from 'react';
import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TransactionsView } from '../../src/components/views/TransactionsView';
import type { LumenState } from '../../src/data/lumenRepository';
import { makeState, makeTx, SELECTED_MONTH } from './fixtures';

function renderTransactions(
  state: LumenState = makeState(),
  initialCategory = 'all'
) {
  const handlers = {
    onCategoryFilterChange: mock(() => {}),
    onAddTransaction: mock(() => {}),
    onEditTransaction: mock(() => {}),
    onTogglePaid: mock(() => {}),
    onDeleteTransaction: mock(() => {}),
    onBulkAction: mock(async () => {}),
    onImportTransactions: mock(async () => 0),
    onAdjustAccountBalance: mock(async () => {}),
  };

  function Harness() {
    const [categoryFilter, setCategoryFilter] = useState(initialCategory);
    return (
      <TransactionsView
        state={state}
        selectedMonth={SELECTED_MONTH}
        categoryFilter={categoryFilter}
        privacyHidden={false}
        {...handlers}
        onCategoryFilterChange={(cat: string) => {
          handlers.onCategoryFilterChange(cat);
          setCategoryFilter(cat);
        }}
      />
    );
  }

  return { ...render(<Harness />), handlers };
}

// O número do contador fica num <span> próprio (fonte de números), então
// casa pelo texto completo do <p>, normalizando espaços.
function getCounter(expected: string) {
  return screen.getByText(
    (_content, element) =>
      element?.tagName === 'P' &&
      element.textContent?.replace(/\s+/g, ' ').trim() === expected
  );
}

describe('Transações (interface)', () => {
  beforeEach(() => {
    // Filtros persistem no aparelho: cada teste começa do padrão.
    window.localStorage.removeItem('lumen-transaction-filters');
  });

  test('menu ⋯ abre e editar/alternar situação/excluir chamam os handlers', async () => {
    const user = userEvent.setup({ delay: null });
    const { handlers } = renderTransactions();

    await user.click(
      screen.getByRole('button', { name: 'Mais ações para Café da manhã' })
    );
    const menu = screen.getByRole('menu', { name: 'Ações para Café da manhã' });
    await user.click(within(menu).getByRole('menuitem', { name: 'Editar' }));
    expect(handlers.onEditTransaction).toHaveBeenCalledTimes(1);
    expect(handlers.onEditTransaction.mock.calls[0][0].id).toBe('tx-cafe');
    // Menu fecha depois da ação.
    expect(screen.queryByRole('menu')).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Mais ações para Aluguel' })
    );
    await user.click(
      screen.getByRole('menuitem', { name: 'Marcar como paga' })
    );
    expect(handlers.onTogglePaid).toHaveBeenCalledWith('tx-aluguel');

    await user.click(
      screen.getByRole('button', { name: 'Mais ações para Café da manhã' })
    );
    await user.click(screen.getByRole('menuitem', { name: 'Excluir' }));
    expect(handlers.onDeleteTransaction).toHaveBeenCalledWith('tx-cafe');
  });

  test('menu ⋯ fecha com Escape sem agir', async () => {
    const user = userEvent.setup({ delay: null });
    const { handlers } = renderTransactions();

    await user.click(
      screen.getByRole('button', { name: 'Mais ações para Salário' })
    );
    expect(screen.getByRole('menu')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(handlers.onDeleteTransaction).not.toHaveBeenCalled();
  });

  test('chip de situação alterna paga/pendente', async () => {
    const user = userEvent.setup({ delay: null });
    const { handlers } = renderTransactions();

    await user.click(
      screen.getByRole('button', {
        name: 'Aluguel: pendente. Marcar como paga',
      })
    );
    expect(handlers.onTogglePaid).toHaveBeenCalledWith('tx-aluguel');
  });

  test('pílulas de filtro filtram a lista', async () => {
    const user = userEvent.setup({ delay: null });
    renderTransactions();

    expect(screen.getByText('Café da manhã')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Receitas' }));
    expect(screen.getByRole('button', { name: 'Editar Salário' })).toBeTruthy();
    expect(screen.queryByText('Café da manhã')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Pendentes' }));
    expect(screen.getByText('Aluguel')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Editar Salário' })).toBeNull();
  });

  test('segmentado Este mês | Todos inclui meses anteriores', async () => {
    const user = userEvent.setup({ delay: null });
    renderTransactions();

    expect(screen.queryByText('Mercado de novembro')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Todos' }));
    expect(screen.getByText('Mercado de novembro')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Este mês' }));
    expect(screen.queryByText('Mercado de novembro')).toBeNull();
  });

  test('chip de categoria ativa aparece e remover limpa o filtro', async () => {
    const user = userEvent.setup({ delay: null });
    const { handlers } = renderTransactions(makeState(), 'Alimentação');

    // Abre já filtrada (como vindo do gráfico do dashboard).
    expect(screen.getByText('Café da manhã')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Editar Salário' })).toBeNull();

    await user.click(
      screen.getByRole('button', {
        name: 'Remover filtro de categoria Alimentação',
      })
    );
    expect(handlers.onCategoryFilterChange).toHaveBeenCalledWith('all');
    expect(screen.getByRole('button', { name: 'Editar Salário' })).toBeTruthy();
    expect(
      screen.queryByRole('button', {
        name: 'Remover filtro de categoria Alimentação',
      })
    ).toBeNull();
  });

  test('busca sem acento encontra "Café" digitando "cafe"', async () => {
    const user = userEvent.setup({ delay: null });
    renderTransactions();

    await user.type(
      screen.getByRole('textbox', { name: 'Buscar transação por nome, categoria ou valor' }),
      'cafe'
    );
    expect(screen.getByText('Café da manhã')).toBeTruthy();
    expect(screen.queryByText('Aluguel')).toBeNull();
  });

  test('poucos itens: contador só com o total, sem "mostrando" redundante', async () => {
    const user = userEvent.setup({ delay: null });
    const transactions = Array.from({ length: 12 }, (_, i) =>
      makeTx({
        id: `tx-${i}`,
        title: `Lançamento ${i}`,
        date: '2026-12-10',
      })
    );
    renderTransactions(makeState({ transactions }));

    expect(getCounter('12 transações')).toBeTruthy();
    expect(screen.queryByText(/mostrando/i)).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Carregar mais' })
    ).toBeNull();

    // Filtrado, mantém o "neste recorte" — ainda sem repetir o total.
    await user.click(screen.getByRole('button', { name: 'Despesas' }));
    expect(getCounter('12 transações neste recorte')).toBeTruthy();
    expect(screen.queryByText(/mostrando/i)).toBeNull();
  });

  test('Carregar mais pagina de 50 em 50 com "Mostrando X de Y"', async () => {
    const user = userEvent.setup({ delay: null });
    const transactions = Array.from({ length: 60 }, (_, i) =>
      makeTx({
        id: `tx-${i}`,
        title: `Lançamento ${i}`,
        date: '2026-12-10',
      })
    );
    renderTransactions(makeState({ transactions }));

    // Contador no topo da lista (sem precisar rolar até o rodapé) e
    // também no rodapé, junto do Carregar mais.
    const topCounter = getCounter('60 transações · mostrando 50');
    expect(
      topCounter.compareDocumentPosition(
        screen.getByRole('button', { name: 'Carregar mais' })
      ) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.getByText(/Mostrando/)).toBeTruthy();
    expect(screen.queryByText('Lançamento 59')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(screen.getByText('Lançamento 59')).toBeTruthy();
    // Tudo visível: some o "mostrando" do topo e o contador do rodapé.
    expect(getCounter('60 transações')).toBeTruthy();
    expect(screen.queryByText(/mostrando/i)).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Carregar mais' })
    ).toBeNull();
  });

  test('filtrar volta a paginação para 50', async () => {
    const user = userEvent.setup({ delay: null });
    const transactions = Array.from({ length: 60 }, (_, i) =>
      makeTx({
        id: `tx-${i}`,
        title: `Lançamento ${i}`,
        date: '2026-12-10',
      })
    );
    renderTransactions(makeState({ transactions }));

    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(screen.getByText('Lançamento 59')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Despesas' }));
    expect(screen.queryByText('Lançamento 59')).toBeNull();
    expect(screen.getByRole('button', { name: 'Carregar mais' })).toBeTruthy();
    // Filtrado, o contador do topo deixa claro que é do recorte.
    expect(
      screen.getByText(/transações neste recorte · mostrando/).textContent
    ).toContain('50');
  });

  test('período últimos 30 dias e filtros persistem no aparelho', async () => {
    const user = userEvent.setup({ delay: null });
    const { unmount } = renderTransactions();
    await user.click(
      screen.getByRole('button', { name: 'Últimos 30 dias' })
    );
    expect(
      window.localStorage.getItem('lumen-transaction-filters')
    ).toContain('last30');
    unmount();
    renderTransactions();
    expect(
      screen
        .getByRole('button', { name: 'Últimos 30 dias' })
        .getAttribute('aria-pressed')
    ).toBe('true');
  });

  test('topo compacto: ações em grade, chips sem rolagem cortada', () => {
    renderTransactions();
    // Secundárias em grade 2×2 no celular; Nova transação em destaque.
    const importar = screen.getByRole('button', { name: 'Importar extrato' });
    expect(importar.parentElement?.className).toContain('grid-cols-2');
    expect(
      screen.getByRole('button', { name: 'Nova transação' }).className
    ).toContain('col-span-2');
    for (const nome of ['Exportar CSV', 'Exportar PDF', 'Selecionar']) {
      expect(screen.getByRole('button', { name: nome })).toBeTruthy();
    }
    // Chips de tipo quebram em linhas: nenhum ancestral com rolagem
    // horizontal cortando o próximo chip.
    const cartao = screen.getByRole('button', { name: 'Cartão' });
    expect(cartao.closest('.overflow-x-auto')).toBeNull();
    expect(screen.getByRole('button', { name: 'Mais filtros' })).toBeTruthy();
    // Período em grade alinhada de 4, sem rolagem.
    const periodo = screen.getByRole('group', {
      name: 'Período das transações',
    });
    expect(periodo.className).toContain('grid-cols-4');
    expect(periodo.className).not.toContain('overflow-x-auto');
  });

  test('seleção em lote confirma com contagem e chama a ação', async () => {
    const user = userEvent.setup({ delay: null });
    const { handlers } = renderTransactions();
    await user.click(screen.getByRole('button', { name: 'Selecionar' }));
    await user.click(
      screen.getByRole('checkbox', { name: 'Selecionar Café da manhã' })
    );
    await user.click(
      screen.getByRole('checkbox', { name: 'Selecionar Aluguel' })
    );
    await user.click(screen.getByRole('button', { name: 'Excluir' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/2 lançamento\(s\)/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar' }));
    expect(handlers.onBulkAction).toHaveBeenCalledTimes(1);
    expect(handlers.onBulkAction.mock.calls[0][1]).toBe('delete');
    expect(
      [...handlers.onBulkAction.mock.calls[0][0]].sort()
    ).toEqual(['tx-aluguel', 'tx-cafe']);
  });

  test('parcela antiga sem grupo mostra selo de parcelas ausentes', () => {
    const state = makeState({
      transactions: [
        makeTx({
          id: 'tx-notebook',
          title: 'Notebook',
          cardId: 'card-1',
          accountId: 'acc-1',
          installmentCurrent: 3,
          installmentTotal: 12,
          status: 'pending',
        }),
      ],
      cards: [
        {
          id: 'card-1',
          name: 'Gold',
          issuer: 'Nubank',
          lastFour: '1234',
          limitCents: 500000,
          closingDay: 28,
          dueDay: 5,
          network: 'Mastercard',
        },
      ],
    });
    renderTransactions(state);
    expect(screen.getByText(/Parcelas ausentes/)).toBeTruthy();
  });

  test('transferências ficam fora dos totais, dito no resumo', () => {
    const state = makeState({
      transactions: [
        makeTx({
          id: 'tx-transf',
          title: 'Para poupança',
          type: 'transfer',
          category: 'Transferência',
          amountCents: 20000,
          targetAccountId: 'acc-2',
        }),
      ],
    });
    renderTransactions(state);
    expect(
      screen.getByText(/ficam fora dos totais de receitas e despesas/)
    ).toBeTruthy();
  });
});
