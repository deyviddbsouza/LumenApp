-- Lumen: soft delete de transações (deleted_at em lumen_transactions)
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
-- Excluir um lançamento passa a marcar deleted_at em vez de apagar a
-- linha, para o Desfazer restaurar o MESMO id (vínculos como parcelas
-- seguem válidos). Lançamentos com deleted_at são invisíveis no app
-- (listas, saldos, fatura, planejamento, exportação e duplicados da
-- importação) e são apagados de vez pelo purge oportunista do servidor
-- após 30 dias. "Limpar meus dados" e excluir conta/cartão continuam
-- apagando de verdade, inclusive linhas soft-deleted.
-- Aplicar ANTES de publicar o código que lê/grava esta coluna
-- (produção opera via REST; o bootstrap Postgres cria a coluna sozinho,
-- mas o caminho REST depende desta migração).

ALTER TABLE public.lumen_transactions
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- Índice parcial só das linhas excluídas: purge por usuário/prazo sem
-- pesar nas consultas normais (que filtram deleted_at IS NULL).
CREATE INDEX IF NOT EXISTS idx_lumen_tx_deleted_at
  ON public.lumen_transactions(user_id, deleted_at)
  WHERE deleted_at IS NOT NULL;
