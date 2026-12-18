/**
 * Interface: faixa de indicadores da Principal — valores, cliques,
 * estados vazios e privacidade.
 */
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  KpiStrip,
  type KpiStripProps,
} from '../../src/components/views/overview/KpiStrip';
import type { EffectiveBudget } from '../../src/utils/planningInsights';
import type { CardInvoiceSummary } from '../../src/utils/cardInvoiceCycle';

const budget = (spentCents: number, limitCents: number): EffectiveBudget => ({
  budget: { id: 'bud-1', category: 'Alimentação', limitCents },
  isExactMonth: true,
  baseLimitCents: limitCents,
  rolloverCents: 0,
  effectiveLimitCents: limitCents,
  spentCents,
});

const baseProps = (overrides: Partial<KpiStripProps> = {}): KpiStripProps => ({
  effectiveBudgets: [budget(62_000, 100_000)],
  cardInvoices: new Map([
    ['card-1', { openCents: 49_160 } as CardInvoiceSummary],
  ]),
  goals: [
    {
      id: 'g1',
      title: 'Viagem',
      targetCents: 100_000,
      currentCents: 40_000,
      monthlyTargetCents: 10_000,
      targetDate: '2027-12-31',
    },
    {
      id: 'g2',
      title: 'Reserva',
      targetCents: 100_000,
      currentCents: 10_000,
      monthlyTargetCents: 10_000,
      targetDate: '2026-01-31',
    },
  ],
  goalContributions: [],
  accountBalances: new Map([['acc-1', 457_500]]),
  accountsCount: 1,
  reminders: [],
  todayISO: '2026-12-18',
  privacyHidden: false,
  mask: (formatted) => formatted,
  onNavigate: () => {},
  ...overrides,
});

describe('Faixa de indicadores (interface)', () => {
  test('mostra os 4 indicadores e navega nos clicáveis', async () => {
    const user = userEvent.setup({ delay: null });
    const onNavigate = mock((_section: string) => {});
    render(<KpiStrip {...baseProps({ onNavigate })} />);

    expect(screen.getByText('62%')).toBeTruthy();
    expect(screen.getByText(/R\$ 491,60/)).toBeTruthy();
    // Metas: (40 mil + 10 mil) / 200 mil = 25%, 1 vencida.
    expect(screen.getByText('25%')).toBeTruthy();
    expect(screen.getByText(/1 atrasada/)).toBeTruthy();
    expect(screen.getByText('Em dia')).toBeTruthy();

    await user.click(
      screen.getByRole('button', { name: /Orçamento do mês: 62% usado/ })
    );
    expect(onNavigate).toHaveBeenCalledWith('budgets');
    await user.click(
      screen.getByRole('button', { name: /Fatura em aberto/ })
    );
    expect(onNavigate).toHaveBeenCalledWith('accounts');
    await user.click(screen.getByRole('button', { name: /Metas: 25%/ }));
    expect(onNavigate).toHaveBeenCalledWith('budgets');
    expect(onNavigate).toHaveBeenCalledTimes(3);
  });

  test('saldo projetado negativo mostra valor e data, sem ser botão', () => {
    render(
      <KpiStrip
        {...baseProps({
          reminders: [
            {
              id: 'negative-projected-balance',
              kind: 'negative-projected-balance',
              severity: 'danger',
              target: 'overview',
              amountCents: -32_050,
              projectedDate: '2027-01-05',
            },
          ],
        })}
      />
    );
    expect(screen.getByText(/-R\$ 320,50/)).toBeTruthy();
    expect(screen.getByText(/Fica negativo em 05 de jan/)).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /Saldo projetado/ })
    ).toBeNull();
  });

  test('estados vazios honestos, ainda clicáveis para a tela certa', async () => {
    const user = userEvent.setup({ delay: null });
    const onNavigate = mock((_section: string) => {});
    render(
      <KpiStrip
        {...baseProps({
          effectiveBudgets: [],
          cardInvoices: new Map(),
          goals: [],
          accountsCount: 0,
          onNavigate,
        })}
      />
    );
    expect(screen.getByText('Sem orçamento')).toBeTruthy();
    expect(screen.getByText('Sem cartão')).toBeTruthy();
    expect(screen.getByText('Sem metas')).toBeTruthy();
    expect(screen.getByText('Sem contas')).toBeTruthy();
    expect(screen.queryByText('Em dia')).toBeNull();

    await user.click(screen.getByRole('button', { name: /Sem metas|Metas:/ }));
    expect(onNavigate).toHaveBeenCalledWith('budgets');
  });

  test('privacidade mascara valores, percentuais e contagens', () => {
    const { container } = render(
      <KpiStrip
        {...baseProps({
          privacyHidden: true,
          mask: () => 'R$ ••••••',
          reminders: [
            {
              id: 'negative-projected-balance',
              kind: 'negative-projected-balance',
              severity: 'danger',
              target: 'overview',
              amountCents: -32_050,
              projectedDate: '2027-01-05',
            },
          ],
        })}
      />
    );
    const text = (container.textContent ?? '').replace(/\u00a0/g, ' ');
    expect(text).toContain('R$ ••••••');
    expect(text).not.toContain('62%');
    expect(text).not.toContain('25%');
    expect(text).not.toContain('491,60');
    expect(text).not.toContain('320,50');
    // O estado continua legível sem o número: contagens e a data
    // da projeção também somem.
    expect(text).toContain('Fica negativo');
    expect(text).toContain('•• atrasadas');
    expect(text).toContain('•• metas');
    expect(text).toContain('•• cartões');
    expect(text).not.toContain('1 atrasada');
    expect(text).not.toContain('2 metas');
    expect(text).not.toContain('1 cartão');
    expect(text).not.toContain('05 de jan');
  });
});
