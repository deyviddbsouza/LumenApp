-- Lumen: planejamento — orçamento por vigência, teto geral, rollover,
-- meta vinculada a conta e histórico de aportes.
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
--
-- NÃO APLICADA ainda — preparada localmente em 2026-12-17, aguardando
-- aprovação do Deyvid. ORDEM SEGURA: aplicar esta migração ANTES do
-- deploy do código de planejamento. O código tolera as colunas
-- ausentes (leitura/escrita caem para o formato antigo), mas sem a
-- migração vigência/rollover/vínculo/histórico não persistem e o
-- UNIQUE anti-duplicado não existe.
--
-- ORÇAMENTOS: month (YYYY-MM) é a vigência — vale daquele mês em
-- diante até uma linha mais nova da mesma categoria. Backfill
-- honesto: orçamentos existentes ganham o mês em que foram criados
-- (created_at); meses anteriores à criação ficam sem orçamento, em
-- vez de fingir que o limite sempre existiu. kind 'total' é o teto
-- geral (category = '__total__'); rollover soma a sobra do mês
-- anterior quando ligado.
--
-- DUPLICADOS EXISTENTES (mesma categoria + mesmo mês de vigência):
-- nada é apagado em silêncio. As linhas excedentes são copiadas
-- para lumen_budgets_duplicates_backup (com RLS e sem acesso direto,
-- igual às outras tabelas internas) e só então removidas, mantendo a
-- mais recentemente atualizada. O backup permite recuperar qualquer
-- limite removido; o relatório da aplicação deve citar quantas
-- linhas foram movidas (SELECT count(*) na tabela de backup).
--
-- METAS: linked_account_id + linked_baseline_cents (saldo da conta
-- no vínculo; progresso = aportes só-registro + variação do saldo).
-- lumen_goal_contributions guarda cada aporte com data/conta/
-- lançamento para ritmo real e Desfazer exato. Aportes antigos não
-- têm histórico inventado: a projeção usa a meta mensal até haver
-- aportes registrados suficientes.

ALTER TABLE public.lumen_budgets
  ADD COLUMN IF NOT EXISTS month TEXT;
ALTER TABLE public.lumen_budgets
  ADD COLUMN IF NOT EXISTS rollover BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.lumen_budgets
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'category';

UPDATE public.lumen_budgets
SET month = to_char(created_at, 'YYYY-MM')
WHERE month IS NULL;

-- Backup dos duplicados antes de qualquer remoção (ver cabeçalho).
CREATE TABLE IF NOT EXISTS public.lumen_budgets_duplicates_backup (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  category TEXT NOT NULL,
  limit_cents BIGINT NOT NULL,
  month TEXT,
  rollover BOOLEAN NOT NULL DEFAULT FALSE,
  kind TEXT NOT NULL DEFAULT 'category',
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.lumen_budgets_duplicates_backup ENABLE ROW LEVEL SECURITY;
-- Sem policy e sem grant: só o backend (service role) enxerga, como
-- as tabelas internas de sessão/rate-limit.

WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY user_id, category, month
           ORDER BY updated_at DESC, created_at DESC, id DESC
         ) AS rn
  FROM public.lumen_budgets
)
INSERT INTO public.lumen_budgets_duplicates_backup
  (id, user_id, category, limit_cents, month, rollover, kind, created_at, updated_at)
SELECT b.id, b.user_id, b.category, b.limit_cents, b.month, b.rollover,
       b.kind, b.created_at, b.updated_at
FROM public.lumen_budgets b
JOIN ranked r ON r.id = b.id AND r.rn > 1
ON CONFLICT (id) DO NOTHING;

WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY user_id, category, month
           ORDER BY updated_at DESC, created_at DESC, id DESC
         ) AS rn
  FROM public.lumen_budgets
)
DELETE FROM public.lumen_budgets b
USING ranked r
WHERE r.id = b.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_lumen_budgets_user_category_month
  ON public.lumen_budgets (user_id, category, month);

ALTER TABLE public.lumen_goals
  ADD COLUMN IF NOT EXISTS linked_account_id TEXT;
ALTER TABLE public.lumen_goals
  ADD COLUMN IF NOT EXISTS linked_baseline_cents BIGINT;

CREATE TABLE IF NOT EXISTS public.lumen_goal_contributions (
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
);
CREATE INDEX IF NOT EXISTS idx_lumen_goal_contributions_user_goal
  ON public.lumen_goal_contributions (user_id, goal_id, date);
ALTER TABLE public.lumen_goal_contributions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lumen_goal_contributions_select_owner
  ON public.lumen_goal_contributions;
CREATE POLICY lumen_goal_contributions_select_owner
  ON public.lumen_goal_contributions FOR SELECT
  USING ((select auth.uid())::text = user_id);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.lumen_goal_contributions,
      public.lumen_budgets_duplicates_backup FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.lumen_goal_contributions,
      public.lumen_budgets_duplicates_backup FROM authenticated;
    GRANT SELECT ON public.lumen_goal_contributions TO authenticated;
  END IF;
END $$;
