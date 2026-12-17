-- Lumen: registro do aceite de Termos/Privacidade em lumen_users
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
--
-- Aplicada em produção em 2026-12-17 com aprovação do Deyvid.
-- O servidor grava terms_accepted_at/terms_version na criação da
-- conta pelo /register com aceite explícito (TERMS_VERSION em
-- src/utils/termsVersion.ts); login/adoção via Supabase não grava.
--
-- terms_accepted_at NULL = conta criada antes do aceite existir
-- (ou aceite ainda não registrado). terms_version guarda qual
-- versão do texto foi aceita, para um texto novo poder pedir
-- aceite de novo. Leitura direta (RLS) acompanha as outras
-- colunas públicas do perfil: authenticated lê a própria linha,
-- sem password_hash/session_version; escrita direta continua
-- revogada.

ALTER TABLE public.lumen_users
  ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ;

ALTER TABLE public.lumen_users
  ADD COLUMN IF NOT EXISTS terms_version TEXT;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT (terms_accepted_at, terms_version)
      ON public.lumen_users TO authenticated;
  END IF;
END $$;
