-- Lumen: ocorrências geradas de assinaturas e recorrentes
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
--
-- NÃO APLICADA ainda — preparada localmente em 2026-12-17, aguardando
-- aprovação do Deyvid. ORDEM SEGURA: aplicar esta migração ANTES do
-- deploy do código de geração. O código tolera as colunas ausentes
-- (leitura/escrita caem para o formato antigo e o id determinístico
-- do lançamento gerado segura a idempotência entre sessões), mas sem
-- as colunas o vínculo fonte+ocorrência não persiste e a guarda por
-- período/exclusão fica só no id determinístico.
--
-- recurrence_source_id + recurrence_occurrence_date ligam cada
-- lançamento gerado à assinatura (ou ao lançamento recorrente raiz)
-- e à data da ocorrência. O índice ÚNICO (inclusive sobre
-- soft-deleted) é a chave de idempotência: gerar em dois aparelhos
-- ao mesmo tempo não duplica, e excluir o lançamento gerado não o
-- regenera na próxima abertura.
--
-- billing_day é o dia âncora da cobrança (31 gera 28/29 em fevereiro
-- e volta a 31 em março). Backfill a partir da next_billing_date
-- atual; nenhuma data existente é alterada.
--
-- Leitura direta (RLS) acompanha as outras colunas: authenticated lê
-- as próprias linhas; escrita direta continua revogada (migração
-- 009). O GRANT de SELECT da tabela já cobre as colunas novas.

ALTER TABLE public.lumen_transactions
  ADD COLUMN IF NOT EXISTS recurrence_source_id TEXT;

ALTER TABLE public.lumen_transactions
  ADD COLUMN IF NOT EXISTS recurrence_occurrence_date TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_lumen_tx_recurrence_occurrence
  ON public.lumen_transactions (user_id, recurrence_source_id, recurrence_occurrence_date)
  WHERE recurrence_source_id IS NOT NULL
    AND recurrence_occurrence_date IS NOT NULL;

ALTER TABLE public.lumen_subscriptions
  ADD COLUMN IF NOT EXISTS billing_day INTEGER;

UPDATE public.lumen_subscriptions
SET billing_day = substring(next_billing_date FROM 9 FOR 2)::INTEGER
WHERE billing_day IS NULL
  AND next_billing_date ~ '^\d{4}-\d{2}-\d{2}$';
