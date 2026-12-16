#!/usr/bin/env node
/**
 * Verificação de RLS AO VIVO (opt-in, somente leitura).
 *
 * Complementa tests/priority/rls.test.ts, que é ESTÁTICO (lê os .sql e
 * server/schema.ts). Este script consulta o catálogo do Postgres
 * (pg_policies, pg_class, grants, privilégios das RPCs) e compara com
 * o estado esperado — é ele que prova o que está efetivamente
 * instalado no Supabase.
 *
 * Como rodar (uma das duas formas; sem credencial, pula com aviso e
 * sai 0 — nunca quebra a suíte normal, da qual ele não faz parte):
 *
 *   SUPABASE_ACCESS_TOKEN=... SUPABASE_PROJECT_REF=... \
 *     node scripts/verify-rls-live.mjs        # via Management API
 *
 *   LUMEN_LIVE_DB_URL=postgresql://... \
 *     node scripts/verify-rls-live.mjs        # conexão direta, READ ONLY
 *
 * A service role sozinha NÃO basta: ela fala PostgREST, que não expõe
 * pg_catalog. É preciso token da Management API ou conexão Postgres.
 * Nenhuma escrita é feita: só SELECTs de catálogo (na conexão direta,
 * dentro de transação READ ONLY).
 */

const APP_TABLES = [
  'lumen_users',
  'lumen_accounts',
  'lumen_credit_cards',
  'lumen_transactions',
  'lumen_subscriptions',
  'lumen_budgets',
  'lumen_goals',
  'lumen_categories',
];
const INTERNAL_TABLES = ['lumen_rate_limits', 'lumen_supabase_sessions'];
const ALL_TABLES = [...APP_TABLES, ...INTERNAL_TABLES];
const RPCS = [
  'lumen_rate_limit_hit',
  'lumen_supabase_session_get',
  'lumen_supabase_session_put',
  'lumen_supabase_session_delete',
];

const inList = (items) => items.map((i) => `'${i}'`).join(', ');

const QUERIES = {
  tables: `
    SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND c.relname LIKE 'lumen\\_%'`,
  policies: `
    SELECT tablename, policyname, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename IN (${inList(ALL_TABLES)})`,
  tableGrants: `
    SELECT table_name, grantee, privilege_type
    FROM information_schema.role_table_grants
    WHERE table_schema = 'public'
      AND table_name IN (${inList(ALL_TABLES)})
      AND grantee IN ('anon', 'authenticated', 'service_role', 'PUBLIC')`,
  userColumnGrants: `
    SELECT column_name, grantee, privilege_type
    FROM information_schema.column_privileges
    WHERE table_schema = 'public' AND table_name = 'lumen_users'
      AND grantee IN ('anon', 'authenticated', 'PUBLIC')`,
  rpcPrivileges: `
    SELECT p.proname AS function_name,
           has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
           has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_execute,
           EXISTS (
             SELECT 1 FROM aclexplode(p.proacl) a
             WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
           ) AS public_execute,
           p.prosecdef AS security_definer
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN (${inList(RPCS)})`,
};

async function makeQuery() {
  const dbUrl = process.env.LUMEN_LIVE_DB_URL || process.env.SUPABASE_DB_URL;
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const ref = process.env.SUPABASE_PROJECT_REF;

  if (dbUrl) {
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString: dbUrl, max: 1 });
    const client = await pool.connect();
    await client.query('BEGIN READ ONLY');
    return {
      via: 'conexão Postgres direta (transação READ ONLY)',
      query: async (sql) => (await client.query(sql)).rows,
      close: async () => {
        await client.query('ROLLBACK').catch(() => {});
        client.release();
        await pool.end();
      },
    };
  }

  if (token && ref) {
    return {
      via: 'Management API do Supabase (somente SELECTs de catálogo)',
      query: async (sql) => {
        const res = await fetch(
          `https://api.supabase.com/v1/projects/${ref}/database/query`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ query: sql }),
          }
        );
        if (!res.ok) {
          throw new Error(`Management API respondeu ${res.status}`);
        }
        return res.json();
      },
      close: async () => {},
    };
  }

  return null;
}

const failures = [];
const check = (ok, label) => {
  console.log(`${ok ? '  ok  ' : 'FALHA '} ${label}`);
  if (!ok) failures.push(label);
};

async function main() {
  const conn = await makeQuery();
  if (!conn) {
    console.log(
      'verify-rls-live: PULADO — nenhuma credencial fornecida.\n' +
        'Defina SUPABASE_ACCESS_TOKEN + SUPABASE_PROJECT_REF ou ' +
        'LUMEN_LIVE_DB_URL para consultar o RLS efetivamente instalado.'
    );
    return;
  }
  console.log(`verify-rls-live: consultando via ${conn.via}…`);
  try {
    const tables = await conn.query(QUERIES.tables);
    const policies = await conn.query(QUERIES.policies);
    const tableGrants = await conn.query(QUERIES.tableGrants);
    const userColumnGrants = await conn.query(QUERIES.userColumnGrants);
    const rpcs = await conn.query(QUERIES.rpcPrivileges);

    const found = tables.map((t) => t.table_name).sort();
    check(
      JSON.stringify(found) === JSON.stringify([...ALL_TABLES].sort()),
      `tabelas lumen_* são exatamente as 10 esperadas (achadas: ${found.join(', ') || 'nenhuma'})`
    );
    for (const table of ALL_TABLES) {
      const row = tables.find((t) => t.table_name === table);
      check(row?.rls_enabled === true, `RLS ligado em ${table}`);
    }

    for (const table of APP_TABLES) {
      const own = policies.filter((p) => p.tablename === table);
      const ownerColumn = table === 'lumen_users' ? 'id' : 'user_id';
      check(
        own.length === 1 &&
          own[0].cmd === 'SELECT' &&
          !own[0].with_check &&
          String(own[0].qual).includes('auth.uid()') &&
          String(own[0].qual).includes(ownerColumn),
        `${table}: exatamente 1 policy SELECT só do dono (${ownerColumn})`
      );
    }
    for (const table of INTERNAL_TABLES) {
      check(
        policies.every((p) => p.tablename !== table),
        `${table}: nenhuma policy (sem acesso direto)`
      );
    }

    check(
      tableGrants.every((g) => g.grantee !== 'anon' && g.grantee !== 'PUBLIC'),
      'nenhum grant de tabela para anon/PUBLIC'
    );
    check(
      tableGrants
        .filter((g) => g.grantee === 'authenticated')
        .every(
          (g) => g.privilege_type === 'SELECT' && APP_TABLES.includes(g.table_name)
        ),
      'authenticated: só SELECT, só nas 8 tabelas do app (sem escrita, sem internas)'
    );
    check(
      tableGrants
        .filter((g) => g.grantee === 'service_role')
        .every((g) => !INTERNAL_TABLES.includes(g.table_name)),
      'service_role: nenhum grant direto nas tabelas internas (só via RPC)'
    );
    check(
      userColumnGrants.every(
        (g) =>
          g.grantee === 'authenticated' &&
          g.privilege_type === 'SELECT' &&
          !['password_hash', 'session_version'].includes(g.column_name)
      ),
      'lumen_users: authenticated lê só colunas seguras (sem password_hash/session_version)'
    );

    for (const rpc of RPCS) {
      const row = rpcs.find((r) => r.function_name === rpc);
      check(
        row?.security_definer === true &&
          row?.service_role_execute === true &&
          row?.anon_execute === false &&
          row?.authenticated_execute === false &&
          row?.public_execute === false,
        `RPC ${rpc}: SECURITY DEFINER, EXECUTE só service_role`
      );
    }
  } finally {
    await conn.close();
  }

  if (failures.length > 0) {
    console.error(`\nverify-rls-live: ${failures.length} divergência(s) do estado esperado.`);
    process.exit(1);
  }
  console.log('\nverify-rls-live: RLS ao vivo confere com o estado esperado.');
}

main().catch((err) => {
  console.error(`verify-rls-live: erro — ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
