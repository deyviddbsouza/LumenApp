-- Lumen: session_version em lumen_users (revogação de sessões)
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
-- A coluna já existe em produção (aplicada na auditoria do banco) e o
-- bootstrap Postgres (server/schema.ts) também a cria, mas ela não
-- estava em nenhuma migração: um banco novo criado só pelas migrações
-- (caminho REST) nasceria sem a coluna, e a validação de versão de
-- sessão — conferida em toda requisição autenticada — falharia.
-- Aplicar ANTES de publicar código que lê a coluna via REST.

ALTER TABLE public.lumen_users
  ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
