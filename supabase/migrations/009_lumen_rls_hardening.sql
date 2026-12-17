-- Lumen: endurecimento de RLS/privilégios das tabelas do app
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
--
-- Fecha a divergência conhecida da migração 001: ela criava policies
-- FOR ALL nas 7 tabelas originais, então um banco novo criado só pelas
-- migrações permitia escrita direta do dono via PostgREST, pulando as
-- validações do backend. O estado endurecido existia só no bootstrap
-- server/schema.ts (e em produção, conferido ao vivo).
--
-- Esta migração declara o mesmo estado final do bootstrap:
-- - RLS ligado nas 8 tabelas do app;
-- - uma única policy por tabela, FOR SELECT só do dono
--   (auth.uid()::text = user_id; lumen_users: = id);
-- - REVOKE ALL de anon e de authenticated, e GRANT SELECT só para
--   authenticated (lumen_users por coluna, sem password_hash nem
--   session_version).
-- Escrita direta via PostgREST fica impossível; toda escrita passa
-- pelo backend (service role ou conexão Postgres), que valida
-- integridade e dono.
--
-- Em produção é essencialmente um no-op (o estado já é esse); o valor
-- é um banco novo nascer endurecido só com as migrações, sem depender
-- do bootstrap. Aplicar antes ou depois do deploy tanto faz: nenhum
-- código novo depende dela.

ALTER TABLE public.lumen_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lumen_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lumen_credit_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lumen_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lumen_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lumen_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lumen_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lumen_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lumen_users_self ON public.lumen_users;
DROP POLICY IF EXISTS lumen_users_select_self ON public.lumen_users;
CREATE POLICY lumen_users_select_self ON public.lumen_users
  FOR SELECT USING ((select auth.uid())::text = id);

DROP POLICY IF EXISTS lumen_accounts_owner ON public.lumen_accounts;
DROP POLICY IF EXISTS lumen_accounts_select_owner ON public.lumen_accounts;
CREATE POLICY lumen_accounts_select_owner ON public.lumen_accounts
  FOR SELECT USING ((select auth.uid())::text = user_id);

DROP POLICY IF EXISTS lumen_cards_owner ON public.lumen_credit_cards;
DROP POLICY IF EXISTS lumen_cards_select_owner ON public.lumen_credit_cards;
CREATE POLICY lumen_cards_select_owner ON public.lumen_credit_cards
  FOR SELECT USING ((select auth.uid())::text = user_id);

DROP POLICY IF EXISTS lumen_tx_owner ON public.lumen_transactions;
DROP POLICY IF EXISTS lumen_tx_select_owner ON public.lumen_transactions;
CREATE POLICY lumen_tx_select_owner ON public.lumen_transactions
  FOR SELECT USING ((select auth.uid())::text = user_id);

DROP POLICY IF EXISTS lumen_subs_owner ON public.lumen_subscriptions;
DROP POLICY IF EXISTS lumen_subs_select_owner ON public.lumen_subscriptions;
CREATE POLICY lumen_subs_select_owner ON public.lumen_subscriptions
  FOR SELECT USING ((select auth.uid())::text = user_id);

DROP POLICY IF EXISTS lumen_budgets_owner ON public.lumen_budgets;
DROP POLICY IF EXISTS lumen_budgets_select_owner ON public.lumen_budgets;
CREATE POLICY lumen_budgets_select_owner ON public.lumen_budgets
  FOR SELECT USING ((select auth.uid())::text = user_id);

DROP POLICY IF EXISTS lumen_goals_owner ON public.lumen_goals;
DROP POLICY IF EXISTS lumen_goals_select_owner ON public.lumen_goals;
CREATE POLICY lumen_goals_select_owner ON public.lumen_goals
  FOR SELECT USING ((select auth.uid())::text = user_id);

DROP POLICY IF EXISTS lumen_categories_owner ON public.lumen_categories;
DROP POLICY IF EXISTS lumen_categories_select_owner ON public.lumen_categories;
CREATE POLICY lumen_categories_select_owner ON public.lumen_categories
  FOR SELECT USING ((select auth.uid())::text = user_id);

-- Privilégios: anon não acessa nada; authenticated só lê (RLS filtra).
-- DO block porque os papéis anon/authenticated só existem no Supabase.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.lumen_users, public.lumen_accounts,
      public.lumen_credit_cards, public.lumen_transactions,
      public.lumen_subscriptions, public.lumen_budgets, public.lumen_goals,
      public.lumen_categories
      FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.lumen_users, public.lumen_accounts,
      public.lumen_credit_cards, public.lumen_transactions,
      public.lumen_subscriptions, public.lumen_budgets, public.lumen_goals,
      public.lumen_categories
      FROM authenticated;
    GRANT SELECT (id, name, email, avatar_color, phone, city, occupation,
      birth_date, monthly_income_cents, bio, custom_fields, preferences,
      created_at, updated_at) ON public.lumen_users TO authenticated;
    GRANT SELECT ON public.lumen_accounts, public.lumen_credit_cards,
      public.lumen_transactions, public.lumen_subscriptions,
      public.lumen_budgets, public.lumen_goals, public.lumen_categories
      TO authenticated;
  END IF;
END $$;
