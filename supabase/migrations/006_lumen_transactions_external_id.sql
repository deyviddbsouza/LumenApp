-- Lumen: external_id em lumen_transactions (dedup de importação no servidor)
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
-- O FITID do extrato vivia só nas notas ("FITID:...") e o dedup era só do
-- cliente: duas importações simultâneas do mesmo extrato duplicavam tudo.
-- Agora o FITID ganha coluna própria com índice único parcial por usuário
-- entre lançamentos VISÍVEIS — soft-deleted não bloqueia reimportação
-- (restaurar um excluído cujo FITID já foi reimportado responde 409 no
-- servidor, em vez de duplicar o dinheiro).
-- Aplicar ANTES de publicar o código que lê/grava esta coluna
-- (produção opera via REST; o bootstrap Postgres cria a coluna sozinho,
-- mas o caminho REST depende desta migração).

ALTER TABLE public.lumen_transactions
  ADD COLUMN IF NOT EXISTS external_id TEXT;

-- Backfill a partir do FITID gravado nas notas (formato reconhecível:
-- "FITID:<sem-espaço>"), sem apagar as notas. Se o mesmo FITID já existe
-- em dobro visível (duplicação antiga), só a linha mais antiga recebe o
-- external_id — as demais visíveis ficam NULL (notas preservadas) para o
-- índice único poder ser criado sem apagar nem alterar nenhum lançamento.
-- Linhas soft-deleted recebem o FITID sempre (o índice as exclui), para o
-- servidor detectar o conflito se forem restauradas após reimportação.
WITH candidatos AS (
  SELECT
    id,
    user_id,
    deleted_at,
    substring(notes FROM 'FITID:([^[:space:]·]+)') AS fitid,
    ROW_NUMBER() OVER (
      PARTITION BY user_id,
        substring(notes FROM 'FITID:([^[:space:]·]+)'),
        (deleted_at IS NOT NULL)
      ORDER BY created_at, id
    ) AS rn
  FROM public.lumen_transactions
  WHERE external_id IS NULL
    AND notes ~ 'FITID:[^[:space:]·]+'
    AND char_length(substring(notes FROM 'FITID:([^[:space:]·]+)')) <= 255
)
UPDATE public.lumen_transactions t
SET external_id = c.fitid
FROM candidatos c
WHERE t.id = c.id
  AND (c.deleted_at IS NOT NULL OR c.rn = 1)
  AND (
    c.deleted_at IS NOT NULL
    OR NOT EXISTS (
      SELECT 1
      FROM public.lumen_transactions existing
      WHERE existing.user_id = c.user_id
        AND existing.external_id = c.fitid
        AND existing.deleted_at IS NULL
        AND existing.id <> t.id
    )
  );

-- Unicidade só entre visíveis com external_id: lançamento manual/CSV sem
-- FITID (NULL) nunca conflita, e soft-deleted libera a reimportação.
CREATE UNIQUE INDEX IF NOT EXISTS idx_lumen_tx_user_external_id
  ON public.lumen_transactions(user_id, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;
