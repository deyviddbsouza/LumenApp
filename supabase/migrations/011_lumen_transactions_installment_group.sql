-- Lumen: grupo de parcelas em lumen_transactions
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
--
-- NÃO APLICADA ainda — preparada localmente em 2026-12-17, aguardando
-- aprovação do Deyvid. ORDEM SEGURA: aplicar esta migração ANTES do
-- deploy do código de parcelas futuras. O código tolera a coluna
-- ausente (leitura/escrita caem para o formato antigo), mas sem a
-- coluna o grupo não persiste e editar/excluir por escopo não
-- funciona entre sessões.
--
-- installment_group_id liga as linhas de uma mesma compra parcelada
-- (uma linha por parcela, criadas ao salvar da parcela atual em
-- diante). NULL = lançamento avulso ou registro antigo com
-- installment_total sem grupo — esses NÃO são migrados: seguem como
-- linha única, sem parcelas futuras inventadas retroativamente.
--
-- Leitura direta (RLS) acompanha as outras colunas de transação:
-- authenticated lê as próprias linhas; escrita direta continua
-- revogada (migração 009). O GRANT de SELECT da tabela já cobre a
-- coluna nova; nada a conceder aqui.

ALTER TABLE public.lumen_transactions
  ADD COLUMN IF NOT EXISTS installment_group_id TEXT;

CREATE INDEX IF NOT EXISTS lumen_transactions_installment_group_idx
  ON public.lumen_transactions (user_id, installment_group_id)
  WHERE installment_group_id IS NOT NULL;
