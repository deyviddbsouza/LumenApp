/**
 * Interface: prévia do lançamento rápido mostra tudo que será salvo —
 * tipo, título, categoria, conta, valor, data, pendência e aviso
 * bloqueando quando algo não pôde ser interpretado.
 */
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QuickEntryBar } from '../../src/components/QuickEntryBar';
import type { Account, CreditCard, ParsedQuickEntry } from '../../src/types/lumen';

const accounts: Account[] = [
  {
    id: 'acc-1',
    name: 'Conta corrente',
    institution: 'Nubank',
    kind: 'checking',
    initialBalanceCents: 0,
  },
  {
    id: 'acc-2',
    name: 'Poupança',
    institution: 'Caixa',
    kind: 'savings',
    initialBalanceCents: 0,
  },
];
const cards: CreditCard[] = [];

function renderBar(onCommit = mock((_entry: ParsedQuickEntry) => {})) {
  render(
    <QuickEntryBar
      accounts={accounts}
      cards={cards}
      onCommit={onCommit}
      onRequireAccount={() => {}}
    />
  );
  return onCommit;
}

describe('Lançamento rápido (interface)', () => {
  test('"ontem" aparece na prévia com a data e sai do título', async () => {
    const user = userEvent.setup({ delay: null });
    const onCommit = renderBar();

    await user.type(
      screen.getByLabelText('Lançamento rápido por texto'),
      'Gastei 1 centavo ontem'
    );

    expect(screen.getByText('Despesa')).toBeTruthy();
    expect(screen.getByText('Gastei')).toBeTruthy();
    expect(screen.getByText(/ontem · \d{2}\/\d{2}\/\d{4}/)).toBeTruthy();
    expect(screen.getByText(/-R\$\s0,01/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Lançar/ }));
    expect(onCommit).toHaveBeenCalledTimes(1);
    const entry = onCommit.mock.calls[0]?.[0];
    expect(entry?.amountCents).toBe(1);
    expect(entry?.title).toBe('Gastei');
    // Ontem de verdade, não hoje.
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const iso = `${yesterday.getFullYear()}-${String(
      yesterday.getMonth() + 1
    ).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    expect(entry?.date).toBe(iso);
    expect(entry?.status).toBe('paid');
  });

  test('sem conta: descrição completa em texto (quebra linha) e botão cria conta', async () => {
    const user = userEvent.setup({ delay: null });
    const onRequireAccount = mock(() => {});
    render(
      <QuickEntryBar
        accounts={[]}
        cards={[]}
        onCommit={() => {}}
        onRequireAccount={onRequireAccount}
      />
    );

    const description = screen.getByText(
      'Crie uma conta para usar os lançamentos rápidos.'
    );
    expect(description.className).toContain('break-words');
    // Sem input: nada de placeholder cortado nem digitar à toa.
    expect(screen.queryByLabelText('Lançamento rápido por texto')).toBeNull();

    await user.click(
      screen.getByRole('button', { name: /Criar primeira conta/ })
    );
    expect(onRequireAccount).toHaveBeenCalledTimes(1);
  });

  test('pendência e transferência aparecem na prévia', async () => {
    const user = userEvent.setup({ delay: null });
    renderBar();
    const input = screen.getByLabelText('Lançamento rápido por texto');

    await user.type(input, 'boleto 100 a pagar');
    expect(screen.getByText('Pendente')).toBeTruthy();

    await user.clear(input);
    await user.type(input, 'transferi 200 pra poupança');
    expect(screen.getAllByText('Transferência').length).toBeGreaterThan(0);
    expect(screen.getByText('Nubank → Caixa')).toBeTruthy();
  });

  test('data inválida mostra aviso e bloqueia o lançamento', async () => {
    const user = userEvent.setup({ delay: null });
    const onCommit = renderBar();

    await user.type(
      screen.getByLabelText('Lançamento rápido por texto'),
      'mercado 50 32/13'
    );

    expect(screen.getByRole('alert').textContent).toContain('Data inválida');
    const button = screen.getByRole('button', { name: /Lançar/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await user.click(button);
    expect(onCommit).not.toHaveBeenCalled();
  });
});
