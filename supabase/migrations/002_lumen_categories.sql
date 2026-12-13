-- Lumen: categorias personalizadas (lumen_categories)
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
-- Mesmo padrão das demais tabelas lumen_*: RLS ligado, policy somente
-- SELECT do próprio usuário, escrita apenas pelo backend (service role /
-- conexão Postgres), anon sem acesso e authenticated só leitura.
-- Aplicar ANTES de publicar o código que lê esta tabela.

CREATE TABLE IF NOT EXISTS public.lumen_categories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'tag',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.lumen_categories ADD COLUMN IF NOT EXISTS icon TEXT NOT NULL DEFAULT 'tag';
ALTER TABLE public.lumen_categories ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.lumen_categories ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$ BEGIN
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
END $$;

CREATE INDEX IF NOT EXISTS idx_lumen_categories_user
  ON public.lumen_categories(user_id);

-- Nome único por usuário (sem diferenciar maiúsculas). Registros guardam
-- a categoria pelo nome, então o mesmo nome em receita e despesa seria
-- ambíguo; a unicidade cobre os dois tipos.
CREATE UNIQUE INDEX IF NOT EXISTS idx_lumen_categories_user_name
  ON public.lumen_categories(user_id, lower(btrim(name)));

ALTER TABLE public.lumen_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lumen_categories_owner ON public.lumen_categories;
DROP POLICY IF EXISTS lumen_categories_select_owner ON public.lumen_categories;
CREATE POLICY lumen_categories_select_owner
  ON public.lumen_categories
  FOR SELECT
  USING ((select auth.uid())::text = user_id);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.lumen_categories FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.lumen_categories FROM authenticated;
    GRANT SELECT ON public.lumen_categories TO authenticated;
  END IF;
END $$;
