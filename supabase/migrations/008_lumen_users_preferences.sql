-- Lumen: preferences em lumen_users (tema + lembretes na conta)
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
-- Tema e liga/desliga de lembretes viviam só no localStorage de cada
-- aparelho; quem entrava no celular e no computador configurava duas
-- vezes. Agora a conta guarda as preferências
--   { "theme": "light|dark|system",
--     "reminders": { "card-due": bool, "overdue-pending": bool,
--                    "budget-limit": bool } }
-- e o localStorage vira só cache anti-flash/offline.
-- '{}' = conta que ainda não sincronizou (o app sobe o que está no
-- aparelho na primeira vez). A validação de chaves/valores é do
-- servidor (src/utils/preferences.ts); escrita direta continua
-- revogada, então não há CHECK aqui.
-- Aplicar ANTES de publicar o código que lê/grava esta coluna
-- (produção opera via REST; o bootstrap Postgres cria a coluna
-- sozinho, mas o caminho REST depende desta migração).

ALTER TABLE public.lumen_users
  ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Leitura direta (RLS) acompanha as outras colunas públicas do perfil:
-- authenticated lê a própria linha, sem password_hash/session_version.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT (preferences) ON public.lumen_users TO authenticated;
  END IF;
END $$;
