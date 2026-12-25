/**
 * Navegação por histórico: mapa aba <-> hash da URL. Só o nome da
 * aba vai para a URL — nenhum dado financeiro.
 */
import { describe, expect, test } from 'bun:test';
import {
  hashForSection,
  sectionFromHash,
} from '../src/utils/historyNavigation';

describe('hash da aba', () => {
  test('cada aba tem hash em pt-BR sem acento e volta para ela', () => {
    expect(hashForSection('overview')).toBe('#principal');
    expect(hashForSection('transactions')).toBe('#transacoes');
    expect(hashForSection('accounts')).toBe('#contas');
    expect(hashForSection('budgets')).toBe('#planejamento');
    expect(hashForSection('profile')).toBe('#mais');
    for (const section of [
      'overview',
      'transactions',
      'accounts',
      'budgets',
      'profile',
    ] as const) {
      expect(sectionFromHash(hashForSection(section))).toBe(section);
    }
  });

  test('alias conhecidos resolvem; hash estranho não é aba', () => {
    expect(sectionFromHash('#perfil')).toBe('profile');
    expect(sectionFromHash('#dashboard')).toBe('overview');
    expect(sectionFromHash('#TRANSACOES')).toBe('transactions');
    expect(sectionFromHash('#foo')).toBeNull();
    expect(sectionFromHash('')).toBeNull();
    // Fragmento de link de e-mail nunca vira aba.
    expect(sectionFromHash('#access_token=abc&type=recovery')).toBeNull();
  });
});
