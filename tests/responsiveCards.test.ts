/**
 * Recentralização dos cards por breakpoint:
 * celular coluna única; tablet (md, 768–1023, sem sidebar nem barra
 * inferior) grade de 2 colunas em vez de card esticado de ponta a
 * ponta; desktop (lg+) layout de sempre, com listas centradas em
 * largura máxima para não esticar em monitor largo.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8');
const app = read('../src/App.tsx');
const overview = [
  '../src/components/views/OverviewView.tsx',
  '../src/components/views/overview/BalanceHero.tsx',
  '../src/components/views/overview/KpiStrip.tsx',
  '../src/components/views/overview/OverviewSections.tsx',
]
  .map(read)
  .join('\n');
const accounts = read('../src/components/views/AccountsAndCardsView.tsx');
const budgets = read('../src/components/views/BudgetsAndGoalsView.tsx');
const profile = read('../src/components/views/ProfileView.tsx');
const transactions = [
  '../src/components/views/TransactionsView.tsx',
  '../src/components/views/transactions/TransactionsToolbar.tsx',
]
  .map(read)
  .join('\n');

describe('Cards por breakpoint (celular/tablet/desktop)', () => {
  test('container centralizado com respiro por breakpoint', () => {
    expect(app).toContain(
      'w-full min-w-0 max-w-[1400px] mx-auto px-3.5 sm:px-6 md:px-8 lg:px-8'
    );
  });

  test('Principal: tablet em 2 colunas, largura cheia só onde faz sentido', () => {
    expect(overview).toContain('md:grid md:grid-cols-2 md:items-start');
    // Indicadores, saldo, onboarding, ações rápidas e alertas
    // ocupam a linha; planejamento+categorias, evolução+balanço,
    // contas+cartões em pares — leitura por linha na ordem 1→7.
    expect(overview.match(/md:col-span-2/g)?.length).toBe(5);
    // Desktop mantém as duas colunas rebalanceadas.
    expect(overview).toContain(
      'lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]'
    );
  });

  test('Contas, cartões e assinaturas: 2 colunas já no tablet', () => {
    expect(accounts.match(/grid grid-cols-1 md:grid-cols-2/g)?.length).toBe(3);
    expect(accounts).not.toContain('lg:grid-cols-2');
  });

  test('Planejamento: orçamentos e metas em 2 colunas no tablet', () => {
    expect(budgets).toContain('grid grid-cols-1 md:grid-cols-2 gap-x-8');
    expect(budgets).toContain('md:grid-cols-2 xl:grid-cols-3');
  });

  test('Perfil: menu e seção lado a lado já no tablet, centrado no desktop', () => {
    expect(profile).toContain(
      'md:grid-cols-[320px_minmax(0,1fr)] lg:grid-cols-[380px_minmax(0,1fr)]'
    );
    expect(profile).toContain('w-full max-w-6xl mx-auto');
  });

  test('Transações: lista centrada com largura máxima, busca ao lado no tablet', () => {
    expect(transactions).toContain('w-full max-w-5xl mx-auto');
    expect(transactions).toContain('md:flex-row md:items-center');
    expect(transactions).toContain('w-full md:max-w-sm');
  });
});
