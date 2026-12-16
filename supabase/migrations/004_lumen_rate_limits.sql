-- Lumen: rate limit compartilhado entre instâncias (lumen_rate_limits)
-- Idempotente: pode rodar mais de uma vez sem efeito colateral.
-- Substitui o contador em memória (Map por instância serverless) por uma
-- contagem única no Postgres via RPC atômica. A chave chega HASHEADA do
-- servidor (HMAC-SHA256 com o segredo de sessão): nenhum e-mail ou IP em
-- texto puro é gravado. Sem Redis/conta nova: usa o Supabase existente.
-- Aplicar ANTES de publicar o código que chama a RPC — embora o código
-- tenha fallback em memória se a tabela/RPC não existir ou falhar, para
-- nunca derrubar o login por causa do rate limit.

CREATE TABLE IF NOT EXISTS public.lumen_rate_limits (
  key_hash TEXT PRIMARY KEY,
  window_started_at TIMESTAMPTZ NOT NULL,
  hit_count INTEGER NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_rate_limit_key_hash') THEN
    ALTER TABLE public.lumen_rate_limits
      ADD CONSTRAINT chk_lumen_rate_limit_key_hash
      CHECK (key_hash ~ '^[0-9a-f]{64}$') NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lumen_rate_limit_hit_count') THEN
    ALTER TABLE public.lumen_rate_limits
      ADD CONSTRAINT chk_lumen_rate_limit_hit_count
      CHECK (hit_count > 0) NOT VALID;
  END IF;
END $$;

-- Limpeza oportunista das janelas vencidas sem varrer a tabela.
CREATE INDEX IF NOT EXISTS idx_lumen_rate_limits_expires
  ON public.lumen_rate_limits(expires_at);

-- Ninguém lê/escreve a tabela direto: nem anon, nem authenticated, nem
-- service_role. O único caminho é a RPC abaixo (security definer).
ALTER TABLE public.lumen_rate_limits ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.lumen_rate_limits FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.lumen_rate_limits FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON public.lumen_rate_limits FROM service_role;
  END IF;
END $$;
REVOKE ALL ON public.lumen_rate_limits FROM PUBLIC;

-- Incremento-e-checagem atômico: uma única instrução INSERT ... ON
-- CONFLICT, então instâncias concorrentes nunca perdem contagem.
-- Janela fixa a partir da primeira tentativa (mesma semântica do Map):
-- janela vencida reinicia em 1; bloqueia quando hit_count > p_max_hits.
CREATE OR REPLACE FUNCTION public.lumen_rate_limit_hit(
  p_key_hash TEXT,
  p_window_seconds INTEGER,
  p_max_hits INTEGER
)
RETURNS TABLE (blocked BOOLEAN, hit_count INTEGER, expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := clock_timestamp();
  v_count INTEGER;
  v_expires TIMESTAMPTZ;
BEGIN
  IF p_key_hash IS NULL OR p_key_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid rate limit key';
  END IF;
  IF p_window_seconds IS NULL OR p_window_seconds < 1 OR p_window_seconds > 86400 THEN
    RAISE EXCEPTION 'invalid rate limit window';
  END IF;
  IF p_max_hits IS NULL OR p_max_hits < 1 OR p_max_hits > 10000 THEN
    RAISE EXCEPTION 'invalid rate limit max';
  END IF;

  INSERT INTO public.lumen_rate_limits AS rl
    (key_hash, window_started_at, hit_count, expires_at)
  VALUES
    (p_key_hash, v_now, 1, v_now + make_interval(secs => p_window_seconds))
  ON CONFLICT (key_hash) DO UPDATE SET
    window_started_at = CASE
      WHEN rl.expires_at <= v_now THEN v_now
      ELSE rl.window_started_at
    END,
    hit_count = CASE
      WHEN rl.expires_at <= v_now THEN 1
      ELSE rl.hit_count + 1
    END,
    expires_at = CASE
      WHEN rl.expires_at <= v_now
        THEN v_now + make_interval(secs => p_window_seconds)
      ELSE rl.expires_at
    END
  RETURNING rl.hit_count, rl.expires_at INTO v_count, v_expires;

  -- Limpeza oportunista (~1% das chamadas): apaga janelas vencidas há
  -- mais de um dia, em lote pequeno, sem pesar no caminho do login.
  IF random() < 0.01 THEN
    DELETE FROM public.lumen_rate_limits
    WHERE key_hash IN (
      SELECT key_hash FROM public.lumen_rate_limits
      WHERE expires_at < v_now - INTERVAL '1 day'
      LIMIT 100
    );
  END IF;

  RETURN QUERY SELECT v_count > p_max_hits, v_count, v_expires;
END;
$$;

-- Execute só para o backend (service_role via PostgREST).
REVOKE ALL ON FUNCTION public.lumen_rate_limit_hit(TEXT, INTEGER, INTEGER) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.lumen_rate_limit_hit(TEXT, INTEGER, INTEGER) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.lumen_rate_limit_hit(TEXT, INTEGER, INTEGER) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.lumen_rate_limit_hit(TEXT, INTEGER, INTEGER) TO service_role;
  END IF;
END $$;
