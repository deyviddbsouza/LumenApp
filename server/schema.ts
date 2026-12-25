import type { Pool } from 'pg';

/**
 * Idempotent schema bootstrap for Supabase PostgreSQL.
 * Automatically creates any missing tables, columns, indexes, constraints,
 * and RLS policies on server startup so no manual SQL execution is required.
 */
export const LUMEN_SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS public.lumen_users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT,
    avatar_color TEXT NOT NULL DEFAULT '#0F172A',
    phone TEXT,
    city TEXT,
    occupation TEXT,
    birth_date TEXT,
    monthly_income_cents BIGINT,
    bio TEXT,
    custom_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
    preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
    terms_accepted_at TIMESTAMPTZ,
    terms_version TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS password_hash TEXT;`,
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS avatar_color TEXT NOT NULL DEFAULT '#0F172A';`,
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS phone TEXT;`,
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS city TEXT;`,
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS occupation TEXT;`,
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS birth_date TEXT;`,
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS monthly_income_cents BIGINT;`,
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS bio TEXT;`,
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '[]'::jsonb;`,
  // Preferências na conta (tema, lembretes, privacidade); '{}' = ainda não sincronizou.
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb;`,
  // Prova do aceite de Termos/Privacidade (migração 010).
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ;`,
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS terms_version TEXT;`,
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,
  // Versão de sessão: incrementar invalida tokens emitidos antes.
  `ALTER TABLE public.lumen_users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;`,
  `DO $$ BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_users_valid_email'
    ) THEN
      ALTER TABLE public.lumen_users
        ADD CONSTRAINT chk_lumen_users_valid_email
        CHECK (email ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]{2,}$' AND position('..' in email) = 0)
        NOT VALID;
    END IF;
  END $$;`,
  `DO $$ BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_users_full_name'
    ) THEN
      ALTER TABLE public.lumen_users
        ADD CONSTRAINT chk_lumen_users_full_name
        CHECK (
          array_length(regexp_split_to_array(btrim(name), '[[:space:]]+'), 1) >= 2
          AND length((regexp_split_to_array(btrim(name), '[[:space:]]+'))[1]) >= 2
          AND length((regexp_split_to_array(btrim(name), '[[:space:]]+'))[array_length(regexp_split_to_array(btrim(name), '[[:space:]]+'), 1)]) >= 2
        )
        NOT VALID;
    END IF;
  END $$;`,

  `CREATE TABLE IF NOT EXISTS public.lumen_accounts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    institution TEXT NOT NULL,
    kind TEXT NOT NULL,
    initial_balance_cents BIGINT NOT NULL DEFAULT 0,
    yield_label TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE public.lumen_accounts ADD COLUMN IF NOT EXISTS yield_label TEXT;`,
  `ALTER TABLE public.lumen_accounts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,
  // Soft delete de conta/cartão (migração 015): Desfazer restaura com
  // os mesmos ids; purge após 30 dias.
  `ALTER TABLE public.lumen_accounts ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;`,

  `CREATE TABLE IF NOT EXISTS public.lumen_credit_cards (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    issuer TEXT NOT NULL,
    last_four TEXT NOT NULL,
    limit_cents BIGINT NOT NULL,
    closing_day INTEGER NOT NULL,
    due_day INTEGER NOT NULL,
    network TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE public.lumen_credit_cards ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,
  `ALTER TABLE public.lumen_credit_cards ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;`,

  `CREATE TABLE IF NOT EXISTS public.lumen_transactions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    amount_cents BIGINT NOT NULL,
    type TEXT NOT NULL,
    category TEXT NOT NULL,
    account_id TEXT NOT NULL DEFAULT '',
    target_account_id TEXT,
    card_id TEXT,
    date TEXT NOT NULL,
    status TEXT NOT NULL,
    is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
    installment_current INTEGER,
    installment_total INTEGER,
    notes TEXT,
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS target_account_id TEXT;`,
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS card_id TEXT;`,
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT FALSE;`,
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS installment_current INTEGER;`,
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS installment_total INTEGER;`,
  // Grupo de parcelas (migração 011): liga as linhas de uma compra
  // parcelada. NULL = avulso ou registro antigo sem grupo.
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS installment_group_id TEXT;`,
  // Ocorrências geradas (migração 012): fonte + data da ocorrência,
  // chave única de idempotência inclusive sobre soft-deleted.
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS recurrence_source_id TEXT;`,
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS recurrence_occurrence_date TEXT;`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_lumen_tx_recurrence_occurrence
     ON public.lumen_transactions (user_id, recurrence_source_id, recurrence_occurrence_date)
     WHERE recurrence_source_id IS NOT NULL AND recurrence_occurrence_date IS NOT NULL;`,
  // Divisão em categorias (migração 013): liga as partes de um
  // lançamento dividido. NULL = lançamento comum.
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS split_group_id TEXT;`,
  `CREATE INDEX IF NOT EXISTS lumen_transactions_split_group_idx
     ON public.lumen_transactions (user_id, split_group_id)
     WHERE split_group_id IS NOT NULL;`,
  // Reconciliação + ajuste de saldo (migração 015).
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS reconciled_at TIMESTAMPTZ;`,
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS is_balance_adjustment BOOLEAN NOT NULL DEFAULT FALSE;`,
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS notes TEXT;`,
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,
  // Soft delete: excluir marca deleted_at; o Desfazer limpa e restaura o
  // mesmo id. Purge oportunista apaga de vez após a retenção (30 dias).
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;`,
  // external_id (FITID do extrato): dedup de importação imposto pelo
  // servidor. Backfill das notas antigas + índice único parcial entre
  // visíveis — mesmo desenho da migração 006 (REST depende dela).
  `ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS external_id TEXT;`,
  `WITH candidatos AS (
     SELECT id, user_id, deleted_at,
       substring(notes FROM 'FITID:([^[:space:]·]+)') AS fitid,
       ROW_NUMBER() OVER (
         PARTITION BY user_id,
           substring(notes FROM 'FITID:([^[:space:]·]+)'),
           (deleted_at IS NOT NULL)
         ORDER BY created_at, id
       ) AS rn
     FROM public.lumen_transactions
     WHERE external_id IS NULL
       AND notes ~ 'FITID:[^[:space:]·]+'
       AND char_length(substring(notes FROM 'FITID:([^[:space:]·]+)')) <= 255
   )
   UPDATE public.lumen_transactions t
   SET external_id = c.fitid
   FROM candidatos c
   WHERE t.id = c.id
     AND (c.deleted_at IS NOT NULL OR c.rn = 1)
     AND (c.deleted_at IS NOT NULL OR NOT EXISTS (
       SELECT 1 FROM public.lumen_transactions existing
       WHERE existing.user_id = c.user_id
         AND existing.external_id = c.fitid
         AND existing.deleted_at IS NULL
         AND existing.id <> t.id
     ));`,

  `CREATE TABLE IF NOT EXISTS public.lumen_subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    amount_cents BIGINT NOT NULL,
    billing_cycle TEXT NOT NULL,
    next_billing_date TEXT NOT NULL,
    card_id TEXT,
    account_id TEXT,
    status TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE public.lumen_subscriptions ADD COLUMN IF NOT EXISTS card_id TEXT;`,
  `ALTER TABLE public.lumen_subscriptions ADD COLUMN IF NOT EXISTS account_id TEXT;`,
  `ALTER TABLE public.lumen_subscriptions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,
  // Dia âncora da cobrança (migração 012): 31 gera 28/29 em fevereiro
  // e volta a 31 em março.
  `ALTER TABLE public.lumen_subscriptions ADD COLUMN IF NOT EXISTS billing_day INTEGER;`,
  `UPDATE public.lumen_subscriptions
     SET billing_day = substring(next_billing_date FROM 9 FOR 2)::INTEGER
     WHERE billing_day IS NULL AND next_billing_date ~ '^\d{4}-\d{2}-\d{2}$';`,

  `CREATE TABLE IF NOT EXISTS public.lumen_budgets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    category TEXT NOT NULL,
    limit_cents BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE public.lumen_budgets ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,
  // Vigência mensal + rollover + teto geral (migração 014).
  `ALTER TABLE public.lumen_budgets ADD COLUMN IF NOT EXISTS month TEXT;`,
  `ALTER TABLE public.lumen_budgets ADD COLUMN IF NOT EXISTS rollover BOOLEAN NOT NULL DEFAULT FALSE;`,
  `ALTER TABLE public.lumen_budgets ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'category';`,
  `UPDATE public.lumen_budgets SET month = to_char(created_at, 'YYYY-MM') WHERE month IS NULL;`,

  `CREATE TABLE IF NOT EXISTS public.lumen_goals (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    target_cents BIGINT NOT NULL,
    current_cents BIGINT NOT NULL DEFAULT 0,
    monthly_target_cents BIGINT NOT NULL DEFAULT 0,
    target_date TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE public.lumen_goals ADD COLUMN IF NOT EXISTS monthly_target_cents BIGINT NOT NULL DEFAULT 0;`,
  `ALTER TABLE public.lumen_goals ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,
  // Meta vinculada a conta (migração 014).
  `ALTER TABLE public.lumen_goals ADD COLUMN IF NOT EXISTS linked_account_id TEXT;`,
  `ALTER TABLE public.lumen_goals ADD COLUMN IF NOT EXISTS linked_baseline_cents BIGINT;`,
  `CREATE TABLE IF NOT EXISTS public.lumen_goal_contributions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    goal_id TEXT NOT NULL,
    amount_cents BIGINT NOT NULL,
    date TEXT NOT NULL,
    account_id TEXT,
    transaction_id TEXT,
    record_only BOOLEAN NOT NULL DEFAULT TRUE,
    reversed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,

  // Categorias personalizadas do usuário (registros referenciam pelo nome).
  `CREATE TABLE IF NOT EXISTS public.lumen_categories (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'tag',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE public.lumen_categories ADD COLUMN IF NOT EXISTS icon TEXT NOT NULL DEFAULT 'tag';`,
  `ALTER TABLE public.lumen_categories ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,
  `ALTER TABLE public.lumen_categories ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,


  // Integridade financeira no banco (defesa em profundidade; a validação
  // principal fica nas rotas). NOT VALID para não falhar com dados legados.
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_tx_amount_positive') THEN
      ALTER TABLE public.lumen_transactions
        ADD CONSTRAINT chk_lumen_tx_amount_positive CHECK (amount_cents > 0) NOT VALID;
    END IF;
  END $$;`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_tx_type') THEN
      ALTER TABLE public.lumen_transactions
        ADD CONSTRAINT chk_lumen_tx_type CHECK (type IN ('income','expense','transfer')) NOT VALID;
    END IF;
  END $$;`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_tx_date') THEN
      ALTER TABLE public.lumen_transactions
        ADD CONSTRAINT chk_lumen_tx_date CHECK (date ~ '^\\d{4}-\\d{2}-\\d{2}$') NOT VALID;
    END IF;
  END $$;`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_card_limit_positive') THEN
      ALTER TABLE public.lumen_credit_cards
        ADD CONSTRAINT chk_lumen_card_limit_positive CHECK (limit_cents > 0) NOT VALID;
    END IF;
  END $$;`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_budget_limit_positive') THEN
      ALTER TABLE public.lumen_budgets
        ADD CONSTRAINT chk_lumen_budget_limit_positive CHECK (limit_cents > 0) NOT VALID;
    END IF;
  END $$;`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_goal_amounts') THEN
      ALTER TABLE public.lumen_goals
        ADD CONSTRAINT chk_lumen_goal_amounts
        CHECK (target_cents > 0 AND current_cents >= 0 AND monthly_target_cents >= 0) NOT VALID;
    END IF;
  END $$;`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_sub_amount_positive') THEN
      ALTER TABLE public.lumen_subscriptions
        ADD CONSTRAINT chk_lumen_sub_amount_positive CHECK (amount_cents > 0) NOT VALID;
    END IF;
  END $$;`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_category_kind') THEN
      ALTER TABLE public.lumen_categories
        ADD CONSTRAINT chk_lumen_category_kind CHECK (kind IN ('income','expense')) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_category_name') THEN
      ALTER TABLE public.lumen_categories
        ADD CONSTRAINT chk_lumen_category_name
        CHECK (char_length(btrim(name)) BETWEEN 2 AND 40) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_category_icon') THEN
      ALTER TABLE public.lumen_categories
        ADD CONSTRAINT chk_lumen_category_icon
        CHECK (char_length(icon) BETWEEN 1 AND 40) NOT VALID;
    END IF;
  END $$;`,

  `CREATE INDEX IF NOT EXISTS idx_lumen_accounts_user ON public.lumen_accounts(user_id);`,
  `CREATE INDEX IF NOT EXISTS idx_lumen_cards_user ON public.lumen_credit_cards(user_id);`,
  `CREATE INDEX IF NOT EXISTS idx_lumen_tx_user_date ON public.lumen_transactions(user_id, date);`,
  // Índice parcial só das linhas excluídas: purge por usuário/prazo sem
  // pesar nas consultas normais (que filtram deleted_at IS NULL).
  `CREATE INDEX IF NOT EXISTS idx_lumen_tx_deleted_at ON public.lumen_transactions(user_id, deleted_at) WHERE deleted_at IS NOT NULL;`,
  // Único por usuário entre visíveis: reimportação concorrente não
  // duplica; soft-deleted libera reimportar; NULL (manual) nunca conflita.
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_lumen_tx_user_external_id ON public.lumen_transactions(user_id, external_id) WHERE external_id IS NOT NULL AND deleted_at IS NULL;`,
  `CREATE INDEX IF NOT EXISTS idx_lumen_subs_user ON public.lumen_subscriptions(user_id);`,
  `CREATE INDEX IF NOT EXISTS idx_lumen_budgets_user ON public.lumen_budgets(user_id);`,
  // Duplicado de categoria no mesmo mês é impossível no banco.
  // (A migração 014 move duplicados legados para backup antes;
  // aqui, banco novo já nasce sem duplicados.)
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_lumen_budgets_user_category_month ON public.lumen_budgets(user_id, category, month);`,
  `CREATE INDEX IF NOT EXISTS idx_lumen_goal_contributions_user_goal ON public.lumen_goal_contributions(user_id, goal_id, date);`,
  `CREATE INDEX IF NOT EXISTS idx_lumen_goals_user ON public.lumen_goals(user_id);`,
  `CREATE INDEX IF NOT EXISTS idx_lumen_categories_user ON public.lumen_categories(user_id);`,
  // Nome único por usuário (case-insensitive, cobre receita e despesa:
  // registros guardam a categoria pelo nome).
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_lumen_categories_user_name ON public.lumen_categories(user_id, lower(btrim(name)));`,

  `ALTER TABLE public.lumen_users ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE public.lumen_accounts ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE public.lumen_credit_cards ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE public.lumen_transactions ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE public.lumen_subscriptions ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE public.lumen_budgets ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE public.lumen_goals ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE public.lumen_goal_contributions ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE public.lumen_categories ENABLE ROW LEVEL SECURITY;`,

  // RLS somente leitura do próprio usuário. Escrita direta via PostgREST
  // (anon/authenticated) é revogada: toda escrita passa pelo backend
  // (service role ou conexão Postgres), que valida integridade e dono.
  // Isso também impede ler password_hash/session_version pela API REST:
  // o GRANT de SELECT em lumen_users exclui essas colunas.
  `DROP POLICY IF EXISTS lumen_users_self ON public.lumen_users;`,
  `DROP POLICY IF EXISTS lumen_users_select_self ON public.lumen_users;`,
  `CREATE POLICY lumen_users_select_self ON public.lumen_users FOR SELECT USING ((select auth.uid())::text = id);`,
  `DROP POLICY IF EXISTS lumen_accounts_owner ON public.lumen_accounts;`,
  `DROP POLICY IF EXISTS lumen_accounts_select_owner ON public.lumen_accounts;`,
  `CREATE POLICY lumen_accounts_select_owner ON public.lumen_accounts FOR SELECT USING ((select auth.uid())::text = user_id);`,
  `DROP POLICY IF EXISTS lumen_cards_owner ON public.lumen_credit_cards;`,
  `DROP POLICY IF EXISTS lumen_cards_select_owner ON public.lumen_credit_cards;`,
  `CREATE POLICY lumen_cards_select_owner ON public.lumen_credit_cards FOR SELECT USING ((select auth.uid())::text = user_id);`,
  `DROP POLICY IF EXISTS lumen_tx_owner ON public.lumen_transactions;`,
  `DROP POLICY IF EXISTS lumen_tx_select_owner ON public.lumen_transactions;`,
  `CREATE POLICY lumen_tx_select_owner ON public.lumen_transactions FOR SELECT USING ((select auth.uid())::text = user_id);`,
  `DROP POLICY IF EXISTS lumen_subs_owner ON public.lumen_subscriptions;`,
  `DROP POLICY IF EXISTS lumen_subs_select_owner ON public.lumen_subscriptions;`,
  `CREATE POLICY lumen_subs_select_owner ON public.lumen_subscriptions FOR SELECT USING ((select auth.uid())::text = user_id);`,
  `DROP POLICY IF EXISTS lumen_budgets_owner ON public.lumen_budgets;`,
  `DROP POLICY IF EXISTS lumen_budgets_select_owner ON public.lumen_budgets;`,
  `CREATE POLICY lumen_budgets_select_owner ON public.lumen_budgets FOR SELECT USING ((select auth.uid())::text = user_id);`,
  `DROP POLICY IF EXISTS lumen_goals_owner ON public.lumen_goals;`,
  `DROP POLICY IF EXISTS lumen_goals_select_owner ON public.lumen_goals;`,
  `CREATE POLICY lumen_goals_select_owner ON public.lumen_goals FOR SELECT USING ((select auth.uid())::text = user_id);`,
  `DROP POLICY IF EXISTS lumen_goal_contributions_select_owner ON public.lumen_goal_contributions;`,
  `CREATE POLICY lumen_goal_contributions_select_owner ON public.lumen_goal_contributions FOR SELECT USING ((select auth.uid())::text = user_id);`,
  `DROP POLICY IF EXISTS lumen_categories_owner ON public.lumen_categories;`,
  `DROP POLICY IF EXISTS lumen_categories_select_owner ON public.lumen_categories;`,
  `CREATE POLICY lumen_categories_select_owner ON public.lumen_categories FOR SELECT USING ((select auth.uid())::text = user_id);`,
  // Privilégios: anon não acessa nada; authenticated só lê (RLS filtra).
  // DO block porque os papéis anon/authenticated só existem no Supabase.
  `DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON public.lumen_users, public.lumen_accounts,
        public.lumen_credit_cards, public.lumen_transactions,
        public.lumen_subscriptions, public.lumen_budgets, public.lumen_goals,
        public.lumen_goal_contributions, public.lumen_categories
        FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      REVOKE ALL ON public.lumen_users, public.lumen_accounts,
        public.lumen_credit_cards, public.lumen_transactions,
        public.lumen_subscriptions, public.lumen_budgets, public.lumen_goals,
        public.lumen_goal_contributions, public.lumen_categories
        FROM authenticated;
      GRANT SELECT (id, name, email, avatar_color, phone, city, occupation,
        birth_date, monthly_income_cents, bio, custom_fields, preferences,
        terms_accepted_at, terms_version, created_at,
        updated_at) ON public.lumen_users TO authenticated;
      GRANT SELECT ON public.lumen_accounts, public.lumen_credit_cards,
        public.lumen_transactions, public.lumen_subscriptions,
        public.lumen_budgets, public.lumen_goals, public.lumen_goal_contributions,
        public.lumen_categories
        TO authenticated;
    END IF;
  END $$;`,
];

export const LUMEN_SCHEMA_SQL = LUMEN_SCHEMA_STATEMENTS.join('\n\n');

export async function ensureSupabaseSchema(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const sql of LUMEN_SCHEMA_STATEMENTS) {
      await client.query(sql);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
