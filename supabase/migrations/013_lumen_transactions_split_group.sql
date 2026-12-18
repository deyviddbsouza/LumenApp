-- Lumen: grupo de divisão em categorias em lumen_transactions
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
--
-- NÃO APLICADA ainda — preparada localmente em 2026-12-17, aguardando
-- aprovação do Deyvid. ORDEM SEGURA: aplicar esta migração ANTES do
-- deploy do código de split. O código tolera a coluna ausente
-- (leitura/escrita caem para o formato antigo), mas sem a coluna o
-- vínculo entre as partes não persiste e editar/excluir o grupo
-- inteiro não funciona entre sessões.
--
-- split_group_id liga as partes de um lançamento dividido em várias
-- categorias (uma linha por parte, mesma data/conta/cartão, soma =
-- total). NULL = lançamento comum. Nenhum dado existente é alterado.
--
-- Leitura direta (RLS) acompanha as outras colunas de transação:
-- authenticated lê as próprias linhas; escrita direta continua
-- revogada (migração 009). O GRANT de SELECT da tabela já cobre a
-- coluna nova; nada a conceder aqui.

ALTER TABLE public.lumen_transactions
  ADD COLUMN IF NOT EXISTS split_group_id TEXT;

CREATE INDEX IF NOT EXISTS lumen_transactions_split_group_idx
  ON public.lumen_transactions (user_id, split_group_id)
  WHERE split_group_id IS NOT NULL;
