import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseRuntimeConfig {
  url: string;
  publishableKey: string;
  serviceRoleKey: string;
  dbUrl: string;
  source: 'env' | 'none';
}

export function getSupabaseRuntimeConfig(): SupabaseRuntimeConfig {
  // Um nome canônico por credencial, sem apelidos: variáveis criadas
  // pela integração da Vercel (NEXT_PUBLIC_*, POSTGRES_*, VITE_* etc.)
  // são ignoradas de propósito para não manter credenciais duplicadas.
  const url = process.env.SUPABASE_URL?.trim() || '';
  const publishableKey = (process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const dbUrl = (process.env.SUPABASE_DB_URL || '').trim();

  const source = url || publishableKey || serviceRoleKey || dbUrl ? 'env' : 'none';

  return {
    url,
    publishableKey,
    serviceRoleKey,
    dbUrl,
    source,
  };
}

export function createSupabaseAnonClient(): SupabaseClient | null {
  const cfg = getSupabaseRuntimeConfig();
  if (!cfg.url || !cfg.publishableKey) return null;
  return createClient(cfg.url, cfg.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function createSupabaseAdminClient(): SupabaseClient | null {
  const cfg = getSupabaseRuntimeConfig();
  if (!cfg.url || !cfg.serviceRoleKey) return null;
  return createClient(cfg.url, cfg.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function createSupabaseUserClient(accessToken: string): SupabaseClient | null {
  const cfg = getSupabaseRuntimeConfig();
  if (!cfg.url || !cfg.publishableKey || !accessToken) return null;
  return createClient(cfg.url, cfg.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}
