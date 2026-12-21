/**
 * Interface: leque do botão + (speed dial) — abrir/fechar, modos,
 * Esc e backdrop.
 */
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SpeedDial } from '../../src/components/SpeedDial';

describe('speed dial do botão +', () => {
  test('abre o leque com as 4 opções e anuncia expandido', async () => {
    const user = userEvent.setup();
    render(<SpeedDial onSelect={() => undefined} />);
    const toggle = screen.getByRole('button', { name: 'Novo lançamento' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu')).toBeNull();

    await user.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    for (const label of [
      'Receita',
      'Despesa cartão',
      'Transferência',
      'Despesa',
    ]) {
      expect(screen.getByRole('menuitem', { name: label })).toBeTruthy();
    }
  });

  test('cada opção chama onSelect com o modo certo e fecha', async () => {
    const user = userEvent.setup();
    const onSelect = mock(() => undefined);
    render(<SpeedDial onSelect={onSelect} />);
    const toggle = screen.getByRole('button', { name: 'Novo lançamento' });

    const cases: Array<[string, string]> = [
      ['Receita', 'income'],
      ['Despesa cartão', 'card'],
      ['Transferência', 'transfer'],
      ['Despesa', 'expense'],
    ];
    for (const [label, mode] of cases) {
      await user.click(toggle);
      await user.click(screen.getByRole('menuitem', { name: label }));
      expect(onSelect).toHaveBeenLastCalledWith(mode);
      expect(screen.queryByRole('menu')).toBeNull();
    }
    expect(onSelect).toHaveBeenCalledTimes(4);
  });

  test('tocar no X fecha sem selecionar', async () => {
    const user = userEvent.setup();
    const onSelect = mock(() => undefined);
    render(<SpeedDial onSelect={onSelect} />);
    await user.click(screen.getByRole('button', { name: 'Novo lançamento' }));
    await user.click(
      screen.getByRole('button', { name: 'Fechar menu de novo lançamento' })
    );
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  test('Esc fecha e devolve o foco ao +', async () => {
    const user = userEvent.setup();
    render(<SpeedDial onSelect={() => undefined} />);
    const toggle = screen.getByRole('button', { name: 'Novo lançamento' });
    await user.click(toggle);
    expect(screen.getByRole('menu')).toBeTruthy();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });

  test('tocar no backdrop fecha sem selecionar', async () => {
    const user = userEvent.setup();
    const onSelect = mock(() => undefined);
    render(<SpeedDial onSelect={onSelect} />);
    await user.click(screen.getByRole('button', { name: 'Novo lançamento' }));
    await user.click(screen.getByTestId('speed-dial-backdrop'));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
