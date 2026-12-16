/**
 * Concorrência REAL contra Postgres descartável (opt-in, fora da suíte
 * padrão/CI — o nome não casa com *.test.*, então `bun test` não roda).
 *
 * Complementa tests/priority/concurrency.test.ts, que exercita a
 * camada em memória/local: aqui as chamadas disputam o mesmo pool,
 * locks e o índice único parcial de external_id de verdade.
 * (Corridas do PostgREST/REST continuam fora: produção usa REST, e
 * este teste prova o caminho Postgres; o REST tem pré-filtro +
 * tratamento de 23505 linha a linha, coberto só em memória.)
 *
 * Como rodar — banco DESCARTÁVEL, nunca produção:
 *
 *   docker run -d --name lumen-test-pg -e POSTGRES_PASSWORD=test \
 *     -e POSTGRES_DB=lumen_test -p 54329:5432 postgres:16
 *   LUMEN_TEST_DB_URL=postgresql://postgres:test@localhost:54329/lumen_test \
 *     bun run test:pg-concurrency
 *
 * Guardas: sem LUMEN_TEST_DB_URL, pula com aviso (exit 0). URL de
 * produção é recusada: host *.supabase.co / *.pooler.supabase.com
 * (inclui o projeto conhecido) ou banco sem "test" no nome — salvo
 * LUMEN_TEST_DB_ALLOW_NON_TEST_NAME=1 para banco descartável com
 * outro nome (o bloqueio de host Supabase não tem override).
 *
 * O script cria stubs mínimos que o Postgres puro não tem (papéis
 * anon/authenticated/service_role e auth.uid()) e deixa o bootstrap
 * real (server/schema.ts) criar as tabelas. Ao fim, apaga o usuário
 * de teste criado.
 */

const PROD_PROJECT_REF = 'izsjcpklhhmvjqcqxjzo';

function assertDisposable(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('LUMEN_TEST_DB_URL inválida.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host.includes(PROD_PROJECT_REF) ||
    host.endsWith('.supabase.co') ||
    host.endsWith('.pooler.supabase.com')
  ) {
    throw new Error(
      `RECUSADO: host ${host} parece Supabase/produção. ` +
        'Este teste escreve e só roda contra Postgres descartável.'
    );
  }
  const dbName = parsed.pathname.replace(/^\//, '');
  if (
    !/test/i.test(dbName) &&
    process.env.LUMEN_TEST_DB_ALLOW_NON_TEST_NAME !== '1'
  ) {
    throw new Error(
      `RECUSADO: banco "${dbName}" não tem "test" no nome. ` +
        'Use um banco descartável (ex.: lumen_test) ou, se ele for ' +
        'descartável mesmo, LUMEN_TEST_DB_ALLOW_NON_TEST_NAME=1.'
    );
  }
  return parsed;
}

function assert(condition: boolean, label: string): void {
  if (!condition) throw new Error(`FALHA: ${label}`);
  console.log(`  ok   ${label}`);
}

async function main(): Promise<void> {
  const url = process.env.LUMEN_TEST_DB_URL;
  if (!url) {
    console.log(
      'concurrency-pg: PULADO — defina LUMEN_TEST_DB_URL apontando ' +
        'para um Postgres descartável (ver cabeçalho do arquivo).'
    );
    return;
  }
  assertDisposable(url);
  console.log('concurrency-pg: rodando contra Postgres descartável…');

  // Stubs do Supabase que o Postgres puro não tem (só no descartável).
  const { Pool } = await import('pg');
  const admin = new Pool({ connectionString: url, max: 1 });
  try {
    await admin.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          CREATE ROLE anon NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          CREATE ROLE service_role NOLOGIN BYPASSRLS;
        END IF;
      END $$;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
        LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
    `);
  } finally {
    await admin.end();
  }

  // Força o caminho Postgres: sem URL/chaves do Supabase, só a DB URL.
  process.env.SUPABASE_DB_URL = url;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_PUBLISHABLE_KEY;
  delete process.env.SUPABASE_ANON_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_SECRET_KEY;

  const { lumenDb } = await import('../../server/db.ts');
  const { getAccountBalanceCents } = await import(
    '../../src/data/lumenRepository.ts'
  );
  await lumenDb.init();
  const internals = lumenDb as unknown as {
    pgReady: boolean;
    pool: { end: () => Promise<void> } | null;
  };
  assert(internals.pgReady && internals.pool !== null, 'pool Postgres ativo');

  const suffix = crypto.randomUUID().slice(0, 8);
  const today = new Date().toISOString().slice(0, 10);
  let userId: string | null = null;
  try {
    const profile = await lumenDb.createUser({
      name: 'Teste Concorrencia',
      email: `concorrencia.${suffix}@teste.local`,
      passwordHash: 'hash-de-teste',
    });
    userId = profile.id;
    const account = await lumenDb.upsertAccount(
      userId,
      {
        id: `acc-${suffix}`,
        name: 'Conta Teste',
        institution: 'Banco Teste',
        kind: 'checking',
        initialBalanceCents: 100_000,
      },
      false
    );

    // 1) 60 lançamentos simultâneos no mesmo pool: contagem/saldo exatos.
    const N = 60;
    let expected = 100_000;
    const inserts = [];
    for (let i = 0; i < N; i++) {
      const income = i % 2 === 0;
      const amountCents = 1_000 + i * 17;
      expected += income ? amountCents : -amountCents;
      inserts.push(
        lumenDb.upsertTransaction(
          userId,
          {
            id: `tx-${suffix}-${i}`,
            title: `Lançamento ${i}`,
            amountCents,
            type: income ? 'income' : 'expense',
            category: 'Teste',
            accountId: account.id,
            date: today,
            status: 'paid',
          },
          false
        )
      );
    }
    await Promise.all(inserts);
    let data = await lumenDb.getUserData(userId);
    assert(data.transactions.length === N, `${N} lançamentos simultâneos gravados`);
    assert(
      getAccountBalanceCents(account, data.transactions) === expected,
      'saldo exato após lançamentos simultâneos'
    );

    // 2) Importação concorrente com o mesmo external_id: entra uma vez.
    const batch = () =>
      [0, 1, 2].map((i) => ({
        id: `imp-${suffix}-${crypto.randomUUID()}`,
        title: `Importado ${i}`,
        amountCents: 2_000 + i,
        type: 'expense' as const,
        category: 'Teste',
        accountId: account.id,
        date: today,
        status: 'paid' as const,
        externalId: `FIT-PG-${suffix}-${i}`,
      }));
    const [first, second] = await Promise.all([
      lumenDb.insertTransactionsBulk(userId, batch()),
      lumenDb.insertTransactionsBulk(userId, batch()),
    ]);
    assert(
      first.created.length + second.created.length === 3 &&
        first.skipped + second.skipped === 3,
      'importação concorrente: 3 criados, 3 ignorados (índice único real)'
    );

    // 3) Pagar fatura 3× simultâneo: 1 sucesso, 1 débito.
    const card = await lumenDb.upsertCard(
      userId,
      {
        id: `card-${suffix}`,
        name: 'Cartão Teste',
        issuer: 'Banco Teste',
        lastFour: '1234',
        limitCents: 500_000,
        closingDay: 28,
        dueDay: 5,
        network: 'Visa',
      },
      false
    );
    for (const amountCents of [40_000, 25_500]) {
      await lumenDb.upsertTransaction(
        userId,
        {
          id: `buy-${suffix}-${amountCents}`,
          title: 'Compra no cartão',
          amountCents,
          type: 'expense',
          category: 'Teste',
          accountId: '',
          cardId: card.id,
          date: today,
          status: 'pending',
        },
        false
      );
    }
    const results = await Promise.allSettled([
      lumenDb.payCardInvoice(userId, card.id, account.id, today),
      lumenDb.payCardInvoice(userId, card.id, account.id, today),
      lumenDb.payCardInvoice(userId, card.id, account.id, today),
    ]);
    assert(
      results.filter((r) => r.status === 'fulfilled').length === 1,
      'fatura concorrente: exatamente 1 pagamento vence'
    );
    data = await lumenDb.getUserData(userId);
    const payments = data.transactions.filter((t) =>
      t.title.startsWith('Pagamento Fatura')
    );
    assert(
      payments.length === 1 && payments[0]?.amountCents === 65_500,
      'fatura concorrente: 1 débito de R$ 655,00'
    );
    console.log('concurrency-pg: contenção real OK.');
  } finally {
    if (userId) {
      await lumenDb.deleteUserAccount(userId).catch(() => {});
    }
    await internals.pool?.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error(
    `concurrency-pg: ${err instanceof Error ? err.message : String(err)}`
  );
  process.exit(1);
});
