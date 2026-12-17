/**
 * Interface: ilustração da entrada não pode parecer dado real —
 * fundo do login (AuthBackdrop) e mockup do carrossel de
 * boas-vindas mostram valores mascarados (R$ ••••) com selo
 * "Exemplo", sem valor monetário nem percentual plausível, e
 * fora da leitura de tela (aria-hidden).
 */
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import { AuthBackdrop } from '../../src/components/auth/AuthBackdrop';
import { WelcomeScreen } from '../../src/components/WelcomeScreen';

const PLAUSIBLE_MONEY = /R\$\s*\d/;
const PLAUSIBLE_PERCENT = /\d+\s*%/;

function expectNoPlausibleNumbers(container: HTMLElement) {
  expect(container.textContent ?? '').not.toMatch(PLAUSIBLE_MONEY);
  expect(container.textContent ?? '').not.toMatch(PLAUSIBLE_PERCENT);
  expect(container.textContent ?? '').toContain('R$ ••••');
  expect(container.textContent ?? '').toContain('Exemplo');
}

describe('Dados de exemplo na entrada (interface)', () => {
  test('fundo do login: saldo mascarado, selo Exemplo, decorativo', () => {
    const { container } = render(<AuthBackdrop showFinanceScene />);
    expectNoPlausibleNumbers(container);
    expect(container.textContent ?? '').not.toContain('2.130,78');
    expect(container.textContent ?? '').not.toContain('5.400');
    // Cenário inteiro fora da leitura de tela.
    const scene = screen.getByText('Saldo').closest('[aria-hidden="true"]');
    expect(scene).toBeTruthy();
  });

  test('sem cenário financeiro, fundo não mostra card algum', () => {
    const { container } = render(<AuthBackdrop showFinanceScene={false} />);
    expect(container.textContent ?? '').not.toContain('Saldo');
    expect(container.textContent ?? '').not.toContain('Exemplo');
  });

  test('mockup do carrossel: valores mascarados e selo Exemplo', () => {
    const { container } = render(
      <WelcomeScreen onRegister={mock(() => {})} onLogin={mock(() => {})} />
    );
    expectNoPlausibleNumbers(container);
    expect(container.textContent ?? '').not.toContain('2.130,78');
    expect(container.textContent ?? '').not.toContain('3.269,22');
    const mockup = screen
      .getByText('Saldo em contas')
      .closest('[aria-hidden="true"]');
    expect(mockup).toBeTruthy();
    // O conteúdo de verdade do slide continua acessível.
    expect(
      screen.getByRole('button', { name: 'Já sou cadastrado' })
    ).toBeTruthy();
  });
});
