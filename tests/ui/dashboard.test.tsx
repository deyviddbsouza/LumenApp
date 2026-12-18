/**
 * Interface: Dashboard — Receitas/Despesas navegam para Transações
 * já filtradas (callback que o App liga à aba + filtro).
 */
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OverviewView } from '../../src/components/views/OverviewView';
import { makeState, SELECTED_MONTH } from './fixtures';

describe('Dashboard (interface)', () => {
  test('Receitas e Despesas pedem Transações filtrada pelo tipo', async () => {
    const user = userEvent.setup({ delay: null });
    const onViewTransactionsByType = mock(() => {});

    render(
      <OverviewView
        user={{
          id: 'user-1',
          name: 'Deyvid',
          email: 'deyvid@example.com',
          avatarColor: '#F59E0B',
          customFields: [],
          createdAt: '2026-12-01T00:00:00.000Z',
        }}
        state={makeState()}
        selectedMonth={SELECTED_MONTH}
        privacyHidden={false}
        onTogglePrivacy={() => {}}
        onShiftMonth={() => {}}
        onQuickCommit={() => {}}
        onNavigate={() => {}}
        reminders={[]}
        onReminderAction={() => {}}
        onFilterByCategory={() => {}}
        onViewTransactionsByType={onViewTransactionsByType}
        onOpenNewTransaction={() => {}}
        onOpenNewAccount={() => {}}
        onOpenNewCard={() => {}}
      />
    );

    await user.click(
      screen.getByRole('button', {
        name: 'Ver receitas do mês em Transações',
      })
    );
    expect(onViewTransactionsByType).toHaveBeenCalledWith('income');

    await user.click(
      screen.getByRole('button', {
        name: 'Ver despesas do mês em Transações',
      })
    );
    expect(onViewTransactionsByType).toHaveBeenCalledWith('expense');
    expect(onViewTransactionsByType).toHaveBeenCalledTimes(2);
  });
});

describe('Dashboard — saldo (estoque) separado do resultado (fluxo)', () => {
  const renderOverview = (privacyHidden: boolean, onShiftMonth = mock(() => {})) =>
    render(
      <OverviewView
        user={{
          id: 'user-1',
          name: 'Deyvid',
          email: 'deyvid@example.com',
          avatarColor: '#F59E0B',
          customFields: [],
          createdAt: '2026-12-01T00:00:00.000Z',
        }}
        state={makeState()}
        selectedMonth={SELECTED_MONTH}
        privacyHidden={privacyHidden}
        onTogglePrivacy={() => {}}
        onShiftMonth={onShiftMonth}
        onQuickCommit={() => {}}
        onNavigate={() => {}}
        reminders={[]}
        onReminderAction={() => {}}
        onFilterByCategory={() => {}}
        onViewTransactionsByType={() => {}}
        onOpenNewTransaction={() => {}}
        onOpenNewAccount={() => {}}
        onOpenNewCard={() => {}}
      />
    );

  test('hero: saldo com contexto, depois movimentação com resultado e variação', async () => {
    const user = userEvent.setup({ delay: null });
    const onShiftMonth = mock(() => {});
    const { container } = renderOverview(false, onShiftMonth);
    const hero = container.querySelector('section')!;
    const text = (hero.textContent ?? '').replace(/\u00a0/g, ' ');

    // Saldo de hoje: só pagos em conta (5.000 − 25 − 400 de novembro).
    expect(text).toContain('Saldo atual em contas');
    expect(text).toContain('R$ 4.575,00');
    expect(text).toContain('Soma de 1 conta');
    // Pendente não saiu do saldo — contexto explícito.
    expect(text).toContain('R$ 1.500,00');
    expect(text).toContain('em despesas pendentes a pagar');

    // Fluxo do mês selecionado, depois do saldo.
    expect(text.indexOf('Saldo atual em contas')).toBeLessThan(
      text.indexOf('Movimentação do mês')
    );
    expect(text.indexOf('Movimentação do mês')).toBeLessThan(
      text.indexOf('Resultado do mês')
    );
    // Resultado de dezembro: 5.000 − (25 + 1.500 pendente).
    expect(text).toContain('+R$ 3.475,00');
    // Novembro foi −400: variação em reais, sem % sobre base negativa.
    expect(text).toContain('+R$ 3.875,00 vs novembro');
    expect(text).not.toContain('% vs novembro');

    // Seletor de mês continua funcionando, agora no bloco do fluxo.
    await user.click(screen.getByRole('button', { name: 'Próximo mês' }));
    expect(onShiftMonth).toHaveBeenCalledWith(1);
  });

  test('privacidade mascara saldo, pendências, resultado e variação', () => {
    const { container } = renderOverview(true);
    const hero = container.querySelector('section')!;
    const text = (hero.textContent ?? '').replace(/\u00a0/g, ' ');
    expect(text).toContain('R$ ••••••');
    expect(text).not.toContain('4.575');
    expect(text).not.toContain('1.500');
    expect(text).not.toContain('3.475');
    expect(text).not.toContain('vs novembro');
  });
});

const byOrderEl = (container: HTMLElement, n: number) =>
  container.querySelector(`.order-${n}`)!;

describe('Dashboard — ordem de leitura 1→7', () => {
  test('saldo, ações rápidas, alertas, planejamento, categorias, evolução+balanço, contas e cartões', () => {
    const { container } = render(
      <OverviewView
        user={{
          id: 'user-1',
          name: 'Deyvid',
          email: 'deyvid@example.com',
          avatarColor: '#F59E0B',
          customFields: [],
          createdAt: '2026-12-01T00:00:00.000Z',
        }}
        state={makeState()}
        selectedMonth={SELECTED_MONTH}
        privacyHidden={false}
        onTogglePrivacy={() => {}}
        onShiftMonth={() => {}}
        onQuickCommit={() => {}}
        onNavigate={() => {}}
        reminders={[
          {
            id: 'r1',
            kind: 'overdue-pending',
            severity: 'danger',
            target: 'transactions',
            amountCents: 150000,
            count: 1,
            singleTitle: 'Aluguel',
            oldestDate: '2026-12-08',
          },
        ]}
        onReminderAction={() => {}}
        onFilterByCategory={() => {}}
        onViewTransactionsByType={() => {}}
        onOpenNewTransaction={() => {}}
        onOpenNewAccount={() => {}}
        onOpenNewCard={() => {}}
      />
    );

    // Faixa de indicadores logo abaixo do saldo (hero primeiro);
    // raiz é div e o primeiro <section> continua sendo o hero.
    const kpi = container.querySelector('[aria-label="Indicadores do mês"]');
    expect(kpi?.tagName).toBe('DIV');
    expect(kpi?.className).toContain('order-2');
    expect(
      byOrderEl(container, 1).compareDocumentPosition(kpi!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(container.querySelector('section')?.textContent).toContain(
      'Saldo atual em contas'
    );

    // Banner de primeiros passos ausente com registros.
    const byOrder = (n: number) => container.querySelector(`.order-${n}`);
    expect(byOrder(3)).toBeNull();
    const expected: Array<[number, string]> = [
      [1, 'Saldo atual em contas'],
      [2, 'Orçamento do mês'],
      [5, 'Avisos'],
      [6, 'Planejamento mensal'],
      [7, 'Despesas por Categoria'],
      [8, 'Evolução mensal'],
      [9, 'Balanço mensal'],
      [10, 'Contas'],
      [11, 'Cartões de crédito'],
    ];
    for (const [order, marker] of expected) {
      expect(byOrder(order)?.textContent).toContain(marker);
    }
    // Ações rápidas (lançamento rápido) logo depois do saldo.
    expect(
      byOrder(4)?.querySelector('[aria-label="Lançamento rápido por texto"]')
    ).not.toBeNull();

    // Resultado do mês só no hero: o Balanço não repete a linha.
    const occurrences =
      container.textContent?.split('Resultado do mês').length ?? 0;
    expect(occurrences - 1).toBe(1);
    expect(byOrder(9)?.textContent).not.toContain('Resultado do mês');
    // O que o Balanço mantém: barras e comparação com o mês anterior.
    expect(byOrder(9)?.textContent).toContain('Receitas');
    expect(byOrder(9)?.textContent).toContain('Despesas');
  });
});

describe('Dashboard — insights, rótulo, risco e atalho de fatura', () => {
  const userProp = {
    id: 'user-1',
    name: 'Deyvid',
    email: 'deyvid@example.com',
    avatarColor: '#F59E0B',
    customFields: [],
    createdAt: '2026-12-01T00:00:00.000Z',
  };

  test('resultado rotula cartão/pendentes e mostra bloco Para agir', () => {
    const state = makeState();
    state.cards = [
      {
        id: 'card-1',
        name: 'Roxinho',
        issuer: 'Nubank',
        lastFour: '4821',
        limitCents: 900_000,
        closingDay: 28,
        dueDay: 5,
        network: 'Mastercard',
      },
    ];
    state.transactions = [
      ...state.transactions,
      {
        id: 'tx-cartao',
        title: 'Notebook',
        amountCents: 30_000,
        type: 'expense',
        category: 'Eletrônicos',
        accountId: '',
        cardId: 'card-1',
        date: '2026-12-10',
        status: 'pending',
      },
    ];
    const { container } = render(
      <OverviewView
        user={userProp}
        state={state}
        selectedMonth={SELECTED_MONTH}
        privacyHidden={false}
        onTogglePrivacy={() => {}}
        onShiftMonth={() => {}}
        onQuickCommit={() => {}}
        onNavigate={() => {}}
        reminders={[]}
        onReminderAction={() => {}}
        onFilterByCategory={() => {}}
        onViewTransactionsByType={() => {}}
        onOpenNewTransaction={() => {}}
        onOpenNewAccount={() => {}}
        onOpenNewCard={() => {}}
      />
    );
    const text = (container.textContent ?? '').replace(/\u00a0/g, ' ');
    expect(text).toContain('inclui R$ 300,00 no cartão');
    // Pendentes do mês: aluguel 1.500 + cartão 300.
    expect(text).toContain('R$ 1.800,00 ainda pendentes');
    expect(text).toContain('Para agir');
  });

  test('planejamento mostra os 4 orçamentos mais críticos, não os primeiros criados', () => {
    const state = makeState();
    const cats = ['Moradia', 'Transporte', 'Lazer', 'Saúde', 'Alimentação'];
    state.budgets = cats.map((category, i) => ({
      id: `bud-${i}`,
      category,
      limitCents: 100_000,
    }));
    state.transactions = [
      // Alimentação (último criado) estourou; Saúde em 90%.
      {
        id: 'tx-ali',
        title: 'Mercado',
        amountCents: 120_000,
        type: 'expense',
        category: 'Alimentação',
        accountId: 'acc-1',
        date: '2026-12-10',
        status: 'paid',
      },
      {
        id: 'tx-saude',
        title: 'Farmácia',
        amountCents: 90_000,
        type: 'expense',
        category: 'Saúde',
        accountId: 'acc-1',
        date: '2026-12-10',
        status: 'paid',
      },
    ];
    const { container } = render(
      <OverviewView
        user={userProp}
        state={state}
        selectedMonth={SELECTED_MONTH}
        privacyHidden={false}
        onTogglePrivacy={() => {}}
        onShiftMonth={() => {}}
        onQuickCommit={() => {}}
        onNavigate={() => {}}
        reminders={[]}
        onReminderAction={() => {}}
        onFilterByCategory={() => {}}
        onViewTransactionsByType={() => {}}
        onOpenNewTransaction={() => {}}
        onOpenNewAccount={() => {}}
        onOpenNewCard={() => {}}
      />
    );
    const text = container.textContent ?? '';
    const planning = text.slice(text.indexOf('Planejamento mensal'));
    expect(planning.indexOf('Alimentação')).toBeGreaterThanOrEqual(0);
    expect(planning.indexOf('Alimentação')).toBeLessThan(
      planning.indexOf('Saúde')
    );
    // Só 4: um dos zerados fica fora do card (segue na tela completa).
    const shown = cats.filter((c) =>
      planning.slice(0, planning.indexOf('Definir novo planejamento')).includes(c)
    );
    expect(shown).toHaveLength(4);
    expect(shown).toContain('Alimentação');
    expect(shown).toContain('Saúde');
  });

  test('aviso de fatura tem atalho Pagar fatura do cartão certo', async () => {
    const user = userEvent.setup({ delay: null });
    const onPayCardInvoiceRequest = mock((_cardId: string) => {});
    render(
      <OverviewView
        user={userProp}
        state={makeState()}
        selectedMonth={SELECTED_MONTH}
        privacyHidden={false}
        onTogglePrivacy={() => {}}
        onShiftMonth={() => {}}
        onQuickCommit={() => {}}
        onNavigate={() => {}}
        reminders={[
          {
            id: 'card-due:card-9',
            kind: 'card-due',
            severity: 'danger',
            target: 'accounts',
            amountCents: 80_000,
            cardId: 'card-9',
            cardLabel: 'Nubank Roxinho',
            daysUntilDue: 0,
            dueDate: '2026-12-17',
          },
        ]}
        onReminderAction={() => {}}
        onPayCardInvoiceRequest={onPayCardInvoiceRequest}
        onFilterByCategory={() => {}}
        onViewTransactionsByType={() => {}}
        onOpenNewTransaction={() => {}}
        onOpenNewAccount={() => {}}
        onOpenNewCard={() => {}}
      />
    );
    await user.click(
      screen.getByRole('button', { name: 'Pagar fatura · Nubank Roxinho' })
    );
    expect(onPayCardInvoiceRequest).toHaveBeenCalledWith('card-9');
  });
});

describe('Contas — atalho abre o pagamento do cartão certo', () => {
  test('payCardRequest abre seletor de conta pagadora daquele cartão', async () => {
    const { AccountsAndCardsView } = await import(
      '../../src/components/views/AccountsAndCardsView'
    );
    const state = makeState();
    state.cards = [
      {
        id: 'card-9',
        name: 'Roxinho',
        issuer: 'Nubank',
        lastFour: '4821',
        limitCents: 900_000,
        closingDay: 28,
        dueDay: 5,
        network: 'Mastercard',
      },
    ];
    state.transactions = [
      {
        id: 'tx-fatura',
        title: 'Compra',
        amountCents: 80_000,
        type: 'expense',
        category: 'Compras',
        accountId: '',
        cardId: 'card-9',
        date: '2026-12-10',
        status: 'pending',
      },
    ];
    render(
      <AccountsAndCardsView
        state={state}
        privacyHidden={false}
        payCardRequest={{ cardId: 'card-9', nonce: 1 }}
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
    expect(
      await screen.findByLabelText('Selecionar conta pagadora')
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeTruthy();
  });
});
