-- Lumen: sessões Supabase persistentes entre instâncias serverless
-- (lumen_supabase_sessions). Idempotente: pode rodar mais de uma vez.
--
-- Guarda SOMENTE o refresh token do GoTrue CIFRADO no servidor
-- (AES-256-GCM, chave via HKDF do segredo de sessão, AAD = user_id):
-- ciphertext/iv/tag em base64url, nenhum token em texto puro.
-- Sem isso a sessão vivia só num Map do processo e uma instância nova
-- (ou o access token vencido) a perdia em silêncio.
--
-- Ninguém acessa a tabela direto: nem anon, nem authenticated, nem
-- service_role. O único caminho são as RPCs security definer abaixo,
-- executáveis só pela service_role — mesmo padrão da migração 004.
-- Aplicar ANTES de publicar o código que chama as RPCs — embora o
-- código tenha fallback em memória se a tabela/RPC não existir.
-- Rotacionar o SESSION_SECRET torna as linhas indecifráveis; o servidor
-- as descarta e o próximo login repersiste.

CREATE TABLE IF NOT EXISTS public.lumen_supabase_sessions (
  user_id TEXT PRIMARY KEY REFERENCES public.lumen_users(id) ON DELETE CASCADE,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  tag TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lumen_supabase_sessions_expires
  ON public.lumen_supabase_sessions(expires_at);

ALTER TABLE public.lumen_supabase_sessions ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.lumen_supabase_sessions FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.lumen_supabase_sessions FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON public.lumen_supabase_sessions FROM service_role;
  END IF;
END $$;
REVOKE ALL ON public.lumen_supabase_sessions FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.lumen_supabase_session_get(p_user_id TEXT)
RETURNS TABLE (ciphertext TEXT, iv TEXT, tag TEXT, expires_at TIMESTAMPTZ)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.ciphertext, s.iv, s.tag, s.expires_at
  FROM public.lumen_supabase_sessions s
  WHERE s.user_id = p_user_id AND s.expires_at > NOW();
$$;

CREATE OR REPLACE FUNCTION public.lumen_supabase_session_put(
  p_user_id TEXT,
  p_ciphertext TEXT,
  p_iv TEXT,
  p_tag TEXT,
  p_expires_at TIMESTAMPTZ
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_ciphertext IS NULL OR length(p_ciphertext) < 1 OR length(p_ciphertext) > 4096
     OR p_iv IS NULL OR length(p_iv) < 1 OR length(p_iv) > 128
     OR p_tag IS NULL OR length(p_tag) < 1 OR length(p_tag) > 128
     OR p_expires_at IS NULL OR p_expires_at <= NOW()
     OR p_expires_at > NOW() + INTERVAL '90 days' THEN
    RAISE EXCEPTION 'invalid supabase session payload';
  END IF;

  INSERT INTO public.lumen_supabase_sessions AS s
    (user_id, ciphertext, iv, tag, expires_at, updated_at)
  VALUES (p_user_id, p_ciphertext, p_iv, p_tag, p_expires_at, NOW())
  ON CONFLICT (user_id) DO UPDATE SET
    ciphertext = EXCLUDED.ciphertext,
    iv = EXCLUDED.iv,
    tag = EXCLUDED.tag,
    expires_at = EXCLUDED.expires_at,
    updated_at = NOW();

  -- Limpeza oportunista (~1% das chamadas) de linhas vencidas.
  IF random() < 0.01 THEN
    DELETE FROM public.lumen_supabase_sessions
    WHERE user_id IN (
      SELECT user_id FROM public.lumen_supabase_sessions
      WHERE expires_at <= NOW()
      LIMIT 100
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.lumen_supabase_session_delete(p_user_id TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM public.lumen_supabase_sessions WHERE user_id = p_user_id;
$$;

-- Execute só para o backend (service_role via PostgREST).
REVOKE ALL ON FUNCTION public.lumen_supabase_session_get(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lumen_supabase_session_put(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lumen_supabase_session_delete(TEXT) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.lumen_supabase_session_get(TEXT) FROM anon;
    REVOKE ALL ON FUNCTION public.lumen_supabase_session_put(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM anon;
    REVOKE ALL ON FUNCTION public.lumen_supabase_session_delete(TEXT) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.lumen_supabase_session_get(TEXT) FROM authenticated;
    REVOKE ALL ON FUNCTION public.lumen_supabase_session_put(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM authenticated;
    REVOKE ALL ON FUNCTION public.lumen_supabase_session_delete(TEXT) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.lumen_supabase_session_get(TEXT) TO service_role;
    GRANT EXECUTE ON FUNCTION public.lumen_supabase_session_put(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO service_role;
    GRANT EXECUTE ON FUNCTION public.lumen_supabase_session_delete(TEXT) TO service_role;
  END IF;
END $$;
