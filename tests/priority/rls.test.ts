import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * RLS/privilegios — teste ESTÁTICO: lê supabase/migrations/*.sql e
 * server/schema.ts (bootstrap endurecido) e trava o estado pretendido.
 *
 * Não prova o estado vivo do banco de produção — quem prova é o
 * opt-in scripts/verify-rls-live.mjs (pg_policies/pg_class ao vivo).
 * Este teste prova que o código que cria/
 * endurece o schema continua declarando exatamente esse estado, e que
 * nenhuma tabela lumen_* nova nasce sem RLS/revisão.
 *
 * Estado pretendido:
 * - 8 tabelas do app: RLS ligado, policy FOR SELECT só do dono
 *   (auth.uid()::text = user_id; lumen_users: = id), nenhuma policy de
 *   escrita, REVOKE ALL de anon/authenticated e GRANT SELECT só para
 *   authenticated (lumen_users sem password_hash/session_version).
 *   Escrita direta via PostgREST fica impossível; só o backend escreve.
 * - Tabelas internas (004/005): RLS ligado, nenhuma policy, REVOKE de
 *   anon/authenticated/service_role/PUBLIC; acesso só via RPC
 *   SECURITY DEFINER com EXECUTE apenas para service_role.
 *
 * A migração 001 ainda cria policies FOR ALL (estado antigo), mas a
 * 009 fecha a divergência: DROP de cada policy FOR ALL, policy FOR
 * SELECT só do dono e REVOKE/GRANT nas 8 tabelas — o mesmo estado
 * final do bootstrap server/schema.ts. Um banco novo criado só pelas
 * migrações nasce endurecido; os testes abaixo travam os dois lados.
 */

const root = fileURLToPath(new URL('../../', import.meta.url));
const migrationsDir = path.join(root, 'supabase', 'migrations');

function readRepoFile(rel: string): string {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

/** Remove comentários para prosa não contar como SQL (nem esconder SQL). */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--.*$/gm, ' ')
    .replace(/\/\/.*$/gm, ' ');
}

function normalize(text: string): string {
  return stripComments(text).replace(/\s+/g, ' ');
}

const migrationFiles = fs
  .readdirSync(migrationsDir)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const migrations = new Map(
  migrationFiles.map((f) => [f, normalize(readRepoFile(`supabase/migrations/${f}`))])
);
const schemaTs = normalize(readRepoFile('server/schema.ts'));
const allSources: Array<[string, string]> = [
  ...migrations.entries(),
  ['server/schema.ts', schemaTs],
];

function req<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`Esperado ${label}`);
  return value;
}

const APP_TABLES = [
  'lumen_users',
  'lumen_accounts',
  'lumen_credit_cards',
  'lumen_transactions',
  'lumen_subscriptions',
  'lumen_budgets',
  'lumen_goals',
  'lumen_categories',
  'lumen_goal_contributions',
];
const INTERNAL_TABLES = [
  'lumen_rate_limits',
  'lumen_supabase_sessions',
  // Backup dos duplicados removidos pela migração 014: RLS sem policy.
  'lumen_budgets_duplicates_backup',
];

interface Policy {
  name: string;
  table: string;
  command: string;
  rest: string;
}

function parsePolicies(sql: string): Policy[] {
  const policies: Policy[] = [];
  const re =
    /CREATE POLICY\s+(\w+)\s+ON\s+(?:public\.)?(\w+)\s+FOR\s+(\w+)([^;]*);/gi;
  for (const m of sql.matchAll(re)) {
    policies.push({
      name: req(m[1], 'nome da policy').toLowerCase(),
      table: req(m[2], 'tabela da policy').toLowerCase(),
      command: req(m[3], 'comando da policy').toUpperCase(),
      rest: req(m[4], 'corpo da policy'),
    });
  }
  return policies;
}

interface Privilege {
  kind: 'GRANT' | 'REVOKE';
  privilege: string;
  columns: string[] | null;
  target: string;
  isFunction: boolean;
  role: string;
}

function parsePrivileges(sql: string): Privilege[] {
  const out: Privilege[] = [];
  const grantRe =
    /GRANT\s+(SELECT|INSERT|UPDATE|DELETE|ALL|EXECUTE)(?:\s+PRIVILEGES)?\s*(?:\(([^)]*)\))?\s+ON\s+(.+?)\s+TO\s+(\w+)/gi;
  for (const m of sql.matchAll(grantRe)) {
    const target = req(m[3], 'alvo do GRANT');
    out.push({
      kind: 'GRANT',
      privilege: req(m[1], 'privilégio').toUpperCase(),
      columns: m[2]
        ? m[2].split(',').map((c) => c.trim().toLowerCase())
        : null,
      target,
      isFunction: /FUNCTION/i.test(target),
      role: req(m[4], 'papel do GRANT').toLowerCase(),
    });
  }
  const revokeRe = /REVOKE\s+ALL(?:\s+PRIVILEGES)?\s+ON\s+(.+?)\s+FROM\s+(\w+)/gi;
  for (const m of sql.matchAll(revokeRe)) {
    const target = req(m[1], 'alvo do REVOKE');
    out.push({
      kind: 'REVOKE',
      privilege: 'ALL',
      columns: null,
      target,
      isFunction: /FUNCTION/i.test(target),
      role: req(m[2], 'papel do REVOKE').toLowerCase(),
    });
  }
  return out;
}

/** Tabelas lumen_* citadas num alvo de GRANT/REVOKE (lista ou única). */
function tablesInTarget(target: string): string[] {
  return [...target.matchAll(/\b(lumen_\w+)\b/gi)].map((m) =>
    req(m[1], 'tabela').toLowerCase()
  );
}

function tablesCoveredBy(
  privileges: Privilege[],
  kind: 'GRANT' | 'REVOKE',
  role: string,
  privilege?: string
): Set<string> {
  const covered = new Set<string>();
  for (const p of privileges) {
    if (p.kind !== kind || p.role !== role || p.isFunction) continue;
    if (privilege && p.privilege !== privilege) continue;
    for (const t of tablesInTarget(p.target)) covered.add(t);
  }
  return covered;
}

/** Condição de dono: auth.uid()::text = user_id (ou = id em lumen_users). */
function ownerColumn(policy: Policy): string | null {
  const m = policy.rest.match(
    /auth\.uid\(\)\)?::text\s*=\s*(user_id|id)\b/i
  );
  return m ? req(m[1], 'coluna do dono').toLowerCase() : null;
}

function createdTables(sql: string): Set<string> {
  const tables = new Set<string>();
  for (const m of sql.matchAll(
    /CREATE TABLE IF NOT EXISTS\s+(?:public\.)?(lumen_\w+)/gi
  )) {
    tables.add(req(m[1], 'tabela criada').toLowerCase());
  }
  return tables;
}

function rlsEnabledTables(sql: string): Set<string> {
  const tables = new Set<string>();
  for (const m of sql.matchAll(
    /ALTER TABLE\s+(?:public\.)?(lumen_\w+)\s+ENABLE ROW LEVEL SECURITY/gi
  )) {
    tables.add(req(m[1], 'tabela com RLS').toLowerCase());
  }
  return tables;
}

describe('[estático] RLS — inventário de tabelas', () => {
  test('tabelas lumen_* criadas são exatamente as 9 do app + 3 internas', () => {
    const created = new Set<string>();
    for (const [, sql] of allSources) {
      for (const t of createdTables(sql)) created.add(t);
    }
    // Tabela nova sem revisão de RLS quebra aqui de propósito.
    expect([...created].sort()).toEqual(
      [...APP_TABLES, ...INTERNAL_TABLES].sort()
    );
  });

  test('toda tabela lumen_* tem ENABLE ROW LEVEL SECURITY em algum lugar', () => {
    const enabled = new Set<string>();
    for (const [, sql] of allSources) {
      for (const t of rlsEnabledTables(sql)) enabled.add(t);
    }
    for (const table of [...APP_TABLES, ...INTERNAL_TABLES]) {
      expect(enabled.has(table), `${table} sem RLS`).toBe(true);
    }
  });

  test('nenhuma fonte desliga RLS nem cria policy aberta (USING true)', () => {
    for (const [file, sql] of allSources) {
      expect(sql, file).not.toMatch(/DISABLE ROW LEVEL SECURITY/i);
      for (const policy of parsePolicies(sql)) {
        expect(policy.rest, `${file}: ${policy.name}`).not.toMatch(
          /USING\s*\(\s*true\s*\)/i
        );
        // Toda policy existente é escopada no dono — inclusive as
        // FOR ALL antigas da 001 (o problema delas é permitir escrita
        // do próprio dono via PostgREST, não vazar para terceiros).
        expect(ownerColumn(policy), `${file}: ${policy.name}`).not.toBeNull();
      }
    }
  });

  test('nenhum GRANT para anon; GRANT de tabela só SELECT p/ authenticated; de função só EXECUTE p/ service_role', () => {
    for (const [file, sql] of allSources) {
      for (const p of parsePrivileges(sql)) {
        if (p.kind !== 'GRANT') continue;
        expect(p.role, `${file}: GRANT ${p.privilege} ON ${p.target}`).not.toBe(
          'anon'
        );
        expect(p.role, `${file}: GRANT ${p.privilege} ON ${p.target}`).not.toBe(
          'public'
        );
        if (p.isFunction) {
          expect(p.privilege, file).toBe('EXECUTE');
          expect(p.role, file).toBe('service_role');
        } else {
          expect(p.privilege, `${file}: ${p.target}`).toBe('SELECT');
          expect(p.role, `${file}: ${p.target}`).toBe('authenticated');
        }
      }
    }
  });
});

describe('[estático] RLS — estado final pretendido (server/schema.ts, bootstrap endurecido)', () => {
  const policies = parsePolicies(schemaTs);
  const privileges = parsePrivileges(schemaTs);

  test('RLS ligado nas 9 tabelas do app', () => {
    const enabled = rlsEnabledTables(schemaTs);
    for (const table of APP_TABLES) {
      expect(enabled.has(table), `${table} sem RLS no schema.ts`).toBe(true);
    }
  });

  test('exatamente 9 policies, todas FOR SELECT só do dono, sem WITH CHECK', () => {
    expect(policies).toHaveLength(APP_TABLES.length);
    expect(policies.map((p) => p.table).sort()).toEqual([...APP_TABLES].sort());
    for (const policy of policies) {
      expect(policy.command, policy.name).toBe('SELECT');
      expect(policy.rest, policy.name).not.toMatch(/WITH CHECK/i);
      expect(ownerColumn(policy), policy.name).toBe(
        policy.table === 'lumen_users' ? 'id' : 'user_id'
      );
    }
  });

  test('nenhuma policy FOR ALL/INSERT/UPDATE/DELETE no schema.ts', () => {
    expect(schemaTs).not.toMatch(
      /CREATE POLICY[^;]*\bFOR\s+(ALL|INSERT|UPDATE|DELETE)\b/i
    );
  });

  test('REVOKE ALL de anon e de authenticated nas 9 tabelas', () => {
    for (const role of ['anon', 'authenticated']) {
      const covered = tablesCoveredBy(privileges, 'REVOKE', role);
      for (const table of APP_TABLES) {
        expect(covered.has(table), `${table} sem REVOKE de ${role}`).toBe(true);
      }
    }
  });

  test('GRANT SELECT só para authenticated nas 8 tabelas de dados', () => {
    const covered = tablesCoveredBy(privileges, 'GRANT', 'authenticated', 'SELECT');
    for (const table of APP_TABLES.filter((t) => t !== 'lumen_users')) {
      expect(covered.has(table), `${table} sem GRANT SELECT`).toBe(true);
    }
    expect(tablesCoveredBy(privileges, 'GRANT', 'anon').size).toBe(0);
  });

  test('GRANT em lumen_users é por coluna e exclui password_hash/session_version', () => {
    const userGrants = privileges.filter(
      (p) =>
        p.kind === 'GRANT' &&
        !p.isFunction &&
        tablesInTarget(p.target).includes('lumen_users')
    );
    expect(userGrants).toHaveLength(1);
    const grant = req(userGrants[0], 'GRANT de lumen_users');
    expect(grant.privilege).toBe('SELECT');
    expect(grant.role).toBe('authenticated');
    // Sem lista de colunas, o SELECT alcançaria o hash da senha.
    const columns = req(grant.columns ?? undefined, 'colunas do GRANT');
    expect(columns).toContain('id');
    expect(columns).toContain('email');
    expect(columns).not.toContain('password_hash');
    expect(columns).not.toContain('session_version');
  });
});

describe('[estático] RLS — categorias (migração 002)', () => {
  const sql = req(migrations.get('002_lumen_categories.sql'), 'migração 002');
  const policies = parsePolicies(sql);
  const privileges = parsePrivileges(sql);

  test('RLS ligado e policy única FOR SELECT só do dono, sem escrita', () => {
    expect(rlsEnabledTables(sql).has('lumen_categories')).toBe(true);
    expect(policies).toHaveLength(1);
    const policy = req(policies[0], 'policy de categorias');
    expect(policy.table).toBe('lumen_categories');
    expect(policy.command).toBe('SELECT');
    expect(ownerColumn(policy)).toBe('user_id');
    expect(sql).not.toMatch(
      /CREATE POLICY[^;]*\bFOR\s+(ALL|INSERT|UPDATE|DELETE)\b/i
    );
  });

  test('REVOKE ALL de anon/authenticated e GRANT SELECT só authenticated', () => {
    for (const role of ['anon', 'authenticated']) {
      expect(
        tablesCoveredBy(privileges, 'REVOKE', role).has('lumen_categories'),
        `sem REVOKE de ${role}`
      ).toBe(true);
    }
    expect(
      tablesCoveredBy(privileges, 'GRANT', 'authenticated', 'SELECT').has(
        'lumen_categories'
      )
    ).toBe(true);
    expect(tablesCoveredBy(privileges, 'GRANT', 'anon').size).toBe(0);
  });
});

describe('[estático] RLS — tabelas internas e RPCs (migrações 004/005)', () => {
  const cases = [
    {
      file: '004_lumen_rate_limits.sql',
      table: 'lumen_rate_limits',
      functions: ['lumen_rate_limit_hit'],
    },
    {
      file: '005_lumen_supabase_sessions.sql',
      table: 'lumen_supabase_sessions',
      functions: [
        'lumen_supabase_session_get',
        'lumen_supabase_session_put',
        'lumen_supabase_session_delete',
      ],
    },
  ];

  for (const { file, table, functions } of cases) {
    describe(`[estático] ${file} (${table})`, () => {
      const sql = req(migrations.get(file), file);
      const privileges = parsePrivileges(sql);

      test('RLS ligado e nenhuma policy (ninguém lê/escreve direto)', () => {
        expect(rlsEnabledTables(sql).has(table)).toBe(true);
        expect(parsePolicies(sql)).toHaveLength(0);
        expect(sql).not.toMatch(/CREATE POLICY/i);
      });

      test('REVOKE ALL da tabela de anon, authenticated, service_role e PUBLIC', () => {
        for (const role of ['anon', 'authenticated', 'service_role', 'public']) {
          expect(
            tablesCoveredBy(privileges, 'REVOKE', role).has(table),
            `${table} sem REVOKE de ${role}`
          ).toBe(true);
        }
      });

      test('nenhum GRANT direto na tabela para papel algum', () => {
        const tableGrants = privileges.filter(
          (p) =>
            p.kind === 'GRANT' &&
            !p.isFunction &&
            tablesInTarget(p.target).includes(table)
        );
        expect(tableGrants).toHaveLength(0);
      });

      test('RPCs são SECURITY DEFINER com search_path fixo', () => {
        for (const fn of functions) {
          const start = sql.search(
            new RegExp(`CREATE OR REPLACE FUNCTION\\s+(?:public\\.)?${fn}\\b`, 'i')
          );
          expect(start, `${fn} não definida`).toBeGreaterThanOrEqual(0);
          const rest = sql.slice(start);
          const nextFn = rest.slice(10).search(/CREATE OR REPLACE FUNCTION/i);
          const body = nextFn === -1 ? rest : rest.slice(0, nextFn + 10);
          expect(body, fn).toMatch(/SECURITY DEFINER/i);
          expect(body, fn).toMatch(/SET search_path\s*=/i);
          expect(body, fn).not.toMatch(/SECURITY INVOKER/i);
        }
      });

      test('EXECUTE só service_role: REVOKE de PUBLIC/anon/authenticated em cada RPC', () => {
        for (const fn of functions) {
          const fnPrivileges = privileges.filter(
            (p) => p.isFunction && p.target.toLowerCase().includes(fn)
          );
          for (const role of ['public', 'anon', 'authenticated']) {
            expect(
              fnPrivileges.some((p) => p.kind === 'REVOKE' && p.role === role),
              `${fn} sem REVOKE de ${role}`
            ).toBe(true);
          }
          const grants = fnPrivileges.filter((p) => p.kind === 'GRANT');
          expect(grants.length, `${fn} sem GRANT EXECUTE`).toBeGreaterThan(0);
          for (const grant of grants) {
            expect(grant.privilege, fn).toBe('EXECUTE');
            expect(grant.role, fn).toBe('service_role');
          }
        }
      });
    });
  }
});

describe('[estático] RLS — migração 001 (estado antigo, fechado pela 009)', () => {
  const sql001 = req(migrations.get('001_lumen_schema.sql'), 'migração 001');
  const policies001 = parsePolicies(sql001);
  const appTables001 = APP_TABLES.filter(
    (t) => t !== 'lumen_categories' && t !== 'lumen_goal_contributions'
  );

  test('001 ainda cria policies FOR ALL nas 7 tabelas originais, sem REVOKE/GRANT', () => {
    // Histórico: a 001 sozinha NÃO basta — quem fecha é a 009 (teste
    // abaixo). Se a 001 for endurecida um dia, atualize junto.
    expect(policies001).toHaveLength(appTables001.length);
    expect(policies001.map((p) => p.table).sort()).toEqual(
      [...appTables001].sort()
    );
    for (const policy of policies001) {
      expect(policy.command, policy.name).toBe('ALL');
      expect(ownerColumn(policy), policy.name).toBe(
        policy.table === 'lumen_users' ? 'id' : 'user_id'
      );
    }
    expect(sql001).not.toMatch(/\bREVOKE\b/i);
    expect(sql001).not.toMatch(/\bGRANT\b/i);
  });

  test('schema.ts faz DROP de cada policy FOR ALL da 001 antes de criar a de SELECT', () => {
    const drops = [
      ...schemaTs.matchAll(
        /DROP POLICY IF EXISTS\s+(\w+)\s+ON\s+(?:public\.)?(\w+)/gi
      ),
    ].map((m) => ({
      name: req(m[1], 'policy removida').toLowerCase(),
      table: req(m[2], 'tabela do DROP').toLowerCase(),
      index: m.index ?? 0,
    }));
    const selectPolicies = parsePolicies(schemaTs);

    for (const old of policies001) {
      const drop = drops.find(
        (d) => d.name === old.name && d.table === old.table
      );
      expect(
        drop,
        `schema.ts não remove a policy FOR ALL ${old.name} (${old.table}) da 001`
      ).toBeDefined();
      const replacement = selectPolicies.find((p) => p.table === old.table);
      expect(replacement, `${old.table} sem policy SELECT`).toBeDefined();
      expect(req(replacement, 'policy SELECT').command).toBe('SELECT');
      // O DROP precisa vir antes do CREATE da substituta no bootstrap.
      const createIndex = schemaTs.search(
        new RegExp(
          `CREATE POLICY\\s+${req(replacement, 'policy SELECT').name}\\b`,
          'i'
        )
      );
      expect(req(drop, 'DROP').index).toBeLessThan(createIndex);
    }
  });
});

describe('[estático] RLS — endurecimento (migração 009 fecha a divergência da 001)', () => {
  // Na época da 009 eram 8 tabelas; lumen_goal_contributions veio na 014.
  const APP_TABLES_009 = APP_TABLES.filter(
    (t) => t !== 'lumen_goal_contributions'
  );
  const sql = req(
    migrations.get('009_lumen_rls_hardening.sql'),
    'migração 009'
  );
  const policies = parsePolicies(sql);
  const privileges = parsePrivileges(sql);

  test('RLS ligado nas 8 tabelas do app', () => {
    const enabled = rlsEnabledTables(sql);
    for (const table of APP_TABLES_009) {
      expect(enabled.has(table), `${table} sem RLS na 009`).toBe(true);
    }
  });

  test('exatamente 8 policies, todas FOR SELECT só do dono, sem WITH CHECK', () => {
    expect(policies).toHaveLength(APP_TABLES_009.length);
    expect(policies.map((p) => p.table).sort()).toEqual([...APP_TABLES_009].sort());
    for (const policy of policies) {
      expect(policy.command, policy.name).toBe('SELECT');
      expect(policy.rest, policy.name).not.toMatch(/WITH CHECK/i);
      expect(ownerColumn(policy), policy.name).toBe(
        policy.table === 'lumen_users' ? 'id' : 'user_id'
      );
    }
    expect(sql).not.toMatch(
      /CREATE POLICY[^;]*\bFOR\s+(ALL|INSERT|UPDATE|DELETE)\b/i
    );
  });

  test('DROP de cada policy FOR ALL da 001 antes da substituta SELECT', () => {
    const sql001 = req(migrations.get('001_lumen_schema.sql'), 'migração 001');
    const drops = [
      ...sql.matchAll(/DROP POLICY IF EXISTS\s+(\w+)\s+ON\s+(?:public\.)?(\w+)/gi),
    ].map((m) => ({
      name: req(m[1], 'policy removida').toLowerCase(),
      table: req(m[2], 'tabela do DROP').toLowerCase(),
      index: m.index ?? 0,
    }));
    for (const old of parsePolicies(sql001)) {
      const drop = drops.find((d) => d.name === old.name && d.table === old.table);
      expect(drop, `009 não remove ${old.name} (${old.table})`).toBeDefined();
      const replacement = policies.find((p) => p.table === old.table);
      expect(replacement, `${old.table} sem policy SELECT na 009`).toBeDefined();
      const createIndex = sql.search(
        new RegExp(`CREATE POLICY\\s+${req(replacement, 'policy SELECT').name}\\b`, 'i')
      );
      expect(req(drop, 'DROP').index).toBeLessThan(createIndex);
    }
  });

  test('REVOKE ALL de anon e de authenticated nas 8 tabelas', () => {
    for (const role of ['anon', 'authenticated']) {
      const covered = tablesCoveredBy(privileges, 'REVOKE', role);
      for (const table of APP_TABLES_009) {
        expect(covered.has(table), `${table} sem REVOKE de ${role} na 009`).toBe(true);
      }
    }
  });

  test('GRANT SELECT só para authenticated; lumen_users por coluna sem segredos', () => {
    const covered = tablesCoveredBy(privileges, 'GRANT', 'authenticated', 'SELECT');
    for (const table of APP_TABLES_009) {
      expect(covered.has(table), `${table} sem GRANT SELECT na 009`).toBe(true);
    }
    expect(tablesCoveredBy(privileges, 'GRANT', 'anon').size).toBe(0);
    const userGrants = privileges.filter(
      (p) =>
        p.kind === 'GRANT' &&
        !p.isFunction &&
        tablesInTarget(p.target).includes('lumen_users')
    );
    expect(userGrants).toHaveLength(1);
    const columns = req(req(userGrants[0], 'GRANT de lumen_users').columns ?? undefined, 'colunas do GRANT');
    expect(columns).toContain('preferences');
    expect(columns).not.toContain('password_hash');
    expect(columns).not.toContain('session_version');
  });
});

describe('[estático] external_id — migração 006 (dedup de importação)', () => {
  const sql006 = req(
    migrations.get('006_lumen_transactions_external_id.sql'),
    'migração 006'
  );

  test('coluna aditiva e idempotente, sem apagar notas', () => {
    expect(sql006).toMatch(
      /ADD COLUMN IF NOT EXISTS external_id TEXT/i
    );
    expect(sql006).not.toMatch(/\bDROP\b/i);
    expect(sql006).not.toMatch(/SET notes/i);
  });

  test('backfill lê FITID das notas e só preenche external_id vazio', () => {
    expect(sql006).toMatch(/substring\(notes FROM 'FITID:/i);
    expect(sql006).toMatch(/external_id IS NULL/i);
  });

  test('índice único parcial por usuário entre visíveis', () => {
    expect(sql006).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS idx_lumen_tx_user_external_id\s+ON public\.lumen_transactions\(user_id, external_id\)\s+WHERE external_id IS NOT NULL AND deleted_at IS NULL/i
    );
  });

  test('bootstrap schema.ts espelha coluna, backfill e índice', () => {
    expect(schemaTs).toMatch(/ADD COLUMN IF NOT EXISTS external_id TEXT/i);
    expect(schemaTs).toMatch(/idx_lumen_tx_user_external_id/i);
    expect(schemaTs).toMatch(/substring\(notes FROM 'FITID:/i);
  });
});
