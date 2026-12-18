-- Lumen: soft delete de contas/cartões + reconciliação + ajuste de saldo
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
--
-- NÃO APLICADA ainda — preparada localmente em 2026-12-17, aguardando
-- aprovação do Deyvid. ORDEM SEGURA: aplicar esta migração ANTES do
-- deploy do código deste lote. O código tolera as colunas ausentes
-- (leitura/escrita caem para o formato antigo), mas sem elas excluir
-- conta/cartão não tem Desfazer persistente e o "conferido" não
-- persiste entre sessões.
--
-- deleted_at em contas/cartões: excluir marca a conta/cartão e os
-- lançamentos vinculados (soft delete, mesmo instante); Desfazer
-- restaura tudo com os mesmos ids; purge definitivo após 30 dias,
-- junto dos lançamentos. Assinaturas vinculadas NÃO são desvinculadas:
-- o vínculo volta com o Desfazer e a geração fica pausada enquanto a
-- conta/cartão estiver excluída (sem órfãos).
--
-- reconciled_at: lançamento conferido com o extrato (NULL = não
-- conferido). is_balance_adjustment: lançamento "Ajuste de saldo"
-- datado, que corrige o saldo sem reescrever initial_balance_cents.
--
-- Leitura direta (RLS) acompanha as outras colunas: authenticated lê
-- as próprias linhas; escrita direta continua revogada (migração
-- 009). O GRANT de SELECT da tabela já cobre as colunas novas.

ALTER TABLE public.lumen_accounts
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE public.lumen_credit_cards
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE public.lumen_transactions
  ADD COLUMN IF NOT EXISTS reconciled_at TIMESTAMPTZ;

ALTER TABLE public.lumen_transactions
  ADD COLUMN IF NOT EXISTS is_balance_adjustment BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS lumen_accounts_deleted_idx
  ON public.lumen_accounts (user_id, deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS lumen_credit_cards_deleted_idx
  ON public.lumen_credit_cards (user_id, deleted_at)
  WHERE deleted_at IS NOT NULL;
