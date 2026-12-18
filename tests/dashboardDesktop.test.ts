/**
 * Dashboard desktop em duas colunas (lg:) sem mudar o mobile:
 * wrappers em display:contents + order-* dão a ordem de leitura
 * 1→7 no celular (saldo, ações rápidas, alertas, planejamento,
 * categorias, evolução+balanço, contas e cartões); no lg viram
 * coluna principal e lateral.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const readOverview = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8');
// A Principal foi dividida em OverviewView + overview/* (hero e
// seções); os testes estáticos leem o conjunto, na ordem de uso.
const overviewView = readOverview('../src/components/views/OverviewView.tsx');
const overview = [
  overviewView,
  readOverview('../src/components/views/overview/BalanceHero.tsx'),
  readOverview('../src/components/views/overview/KpiStrip.tsx'),
  readOverview('../src/components/views/overview/OverviewSections.tsx'),
].join('\n');

describe('Dashboard desktop (duas colunas)', () => {
  test('container: coluna única no mobile, grid de duas colunas no lg', () => {
    expect(overview).toContain('flex flex-col gap-4 sm:gap-6');
    expect(overview).toContain(
      'md:grid md:grid-cols-2 md:items-start lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]'
    );
    // Wrappers somem no mobile (contents) e viram colunas no lg.
    expect(
      overview.match(/contents lg:flex lg:flex-col lg:gap-6/g)?.length
    ).toBe(2);
  });

  test('ordem mobile 1→7 pelos order-* (1 a 11, sem repetir; faixa logo após o saldo)', () => {
    const orders = [...overview.matchAll(/[\" ]order-(11|10|[1-9])[\" ]/g)].map((m) =>
      Number(m[1])
    );
    expect([...orders].sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    // Sequência do celular: saldo, indicadores logo abaixo,
    // onboarding (só sem registros), ações rápidas, alertas,
    // planejamento,
    // categorias, evolução, balanço (detalhe da evolução), contas,
    // cartões.
    // Cada marcador existe e o order-* dele está no conjunto.
    const byMarker: Array<[string, number]> = [
      ['Saldo atual em contas', 1],
      ['Indicadores do mês', 2],
      ['Comece cadastrando', 3],
      ['<RemindersCard', 5],
      ['<QuickEntryBar', 4],
      ['Planejamento mensal', 6],
      ['Despesas por categoria', 7],
      ['Balanço mensal', 9],
      ['MonthlyEvolutionChart', 8],
      ['>Contas</h2>', 10],
      ['Cartões de crédito', 11],
    ];
    for (const [marker, order] of byMarker) {
      expect(overview).toContain(marker);
      expect(overview).toContain(`order-${order}`);
    }
    // Uso na tela: hero, onboarding/quick entry e planejamento na
    // coluna principal; avisos, categorias, balanço, contas e
    // cartões na lateral (ordem visual vem dos order-* acima).
    const usage = [
      '<BalanceHero',
      '<KpiStrip',
      '<QuickEntryBar',
      '<PlanningSummary',
      '<MonthlyEvolutionChart',
      '<RemindersCard',
      '<CategoryDonutChart',
      '<MonthlyBalance',
      '<AccountsSummary',
      '<CardsSummary',
    ].map((m) => overviewView.indexOf(m));
    expect(usage.every((at) => at > -1)).toBe(true);
    expect([...usage].sort((a, b) => a - b)).toEqual(usage);
  });

  test('coluna principal e lateral rebalanceadas (sem vazio sob a principal)', () => {
    // Alturas típicas estimadas (2 contas, 1 cartão, 7 categorias com
    // legenda rolável, 4 orçamentos exibidos, 3 avisos): a distribuição
    // antiga terminava ~460px mais longa na lateral. Mover só a
    // evolução inverteria o vazio; evolução na principal + contas na
    // lateral (junto dos cartões) deixa as colunas a ~130px.
    const [main, side] = overviewView.split('contents lg:flex').slice(1);
    // A faixa fica na coluna principal, logo após o hero.
    expect(main).toContain('KpiStrip');
    expect(side).not.toContain('KpiStrip');
    expect(main!.indexOf('<BalanceHero')).toBeLessThan(
      main!.indexOf('<KpiStrip')
    );
    for (const marker of [
      'BalanceHero',
      'KpiStrip',
      'QuickEntryBar',
      'PlanningSummary',
      'MonthlyEvolutionChart',
    ]) {
      expect(main).toContain(marker);
    }
    expect(main).not.toContain('AccountsSummary');
    for (const marker of [
      'RemindersCard',
      'CategoryDonutChart',
      'MonthlyBalance',
      'AccountsSummary',
      'CardsSummary',
    ]) {
      expect(side).toContain(marker);
    }
    expect(side).not.toContain('MonthlyEvolutionChart');
  });
});

const donut = readFileSync(
  new URL('../src/components/CategoryDonutChart.tsx', import.meta.url),
  'utf8'
);
const quickEntry = readFileSync(
  new URL('../src/components/QuickEntryBar.tsx', import.meta.url),
  'utf8'
);
const evolution = readFileSync(
  new URL('../src/components/MonthlyEvolutionChart.tsx', import.meta.url),
  'utf8'
);

describe('Coluna lateral estreita (320–400px) sem sobreposição', () => {
  test('rosca: lado a lado só no celular grande; meia coluna (md+) legenda embaixo', () => {
    // Regressão da foto: xl:flex-row punha rosca (176px) + legenda lado a
    // lado numa coluna de no máximo 400px e nome/%/valor se sobrepunham.
    expect(donut).toContain('flex flex-col sm:flex-row md:flex-col');
    expect(donut).not.toContain('xl:flex-row');
  });

  test('legenda da rosca: grade minmax(0,1fr) auto, % e valor sem encolher', () => {
    expect(donut).toContain('grid grid-cols-[minmax(0,1fr)_auto]');
    expect(donut).toContain('whitespace-nowrap font-numbers');
    expect(donut).toContain('min-w-0 text-ink-strong font-medium break-words');
  });

  test('tooltip da categoria: botão desce de linha na coluna estreita', () => {
    expect(donut).toContain('basis-full sm:basis-auto md:basis-full');
    expect(donut).toContain('flex w-full min-w-0 flex-wrap');
  });

  test('botões da lateral não estouram a coluna de 320px (min-w-72 = 288px)', () => {
    // Planejamento, balanço vazio, Adicionar conta e Adicionar cartão:
    // meia coluna no tablet e lateral no desktop não estouram.
    expect(overview.match(/sm:min-w-72 md:w-full md:min-w-0 mx-auto flex/g)?.length).toBe(4);
  });

  test('evolução na principal: gráfico com teto de largura no lg', () => {
    // Sem teto, em monitor largo o SVG esticaria com a coluna e
    // alongaria a principal, recriando o desequilíbrio.
    expect(evolution).toContain('block w-full h-auto lg:max-w-[560px] lg:mx-auto');
  });

  test('balanço e evolução: valor nunca quebra nem sobrepõe o rótulo', () => {
    // Linhas Receitas/Despesas do balanço (a linha de resultado saiu:
    // ela já vive no hero).
    expect(overview).toContain('flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5');
    expect(evolution.match(/whitespace-nowrap shrink-0/g)?.length).toBe(3);
  });

  test('coluna principal no lg (~360px): saldo menor e lançamento empilhado', () => {
    // Saldo em destaque onde cabe (celular grande/tablet 6xl), menor
    // na coluna principal estreita do lg para não estourar o card.
    expect(overview).toContain('sm:text-6xl lg:text-4xl xl:text-5xl');
    expect(overview).not.toContain('lg:flex-row lg:items-center');
    expect(quickEntry).toContain('lg:flex-col lg:items-stretch xl:flex-row');
  });
});
