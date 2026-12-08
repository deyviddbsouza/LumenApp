import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseRuntimeConfig {
  url: string;
  publishableKey: string;
  serviceRoleKey: string;
  dbUrl: string;
  source: 'env' | 'workspace_env_file' | 'none';
}

function readFallbackEnvFile(): Record<string, string> {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), 'public/assets/aistudio/.env_c0d7217c'),
  ];

  const merged: Record<string, string> = {};
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = dotenv.parse(fs.readFileSync(filePath, 'utf8'));
        for (const [k, v] of Object.entries(parsed)) {
          if (v && v.trim() && !merged[k]) {
            merged[k] = v.trim();
          }
        }
      }
    } catch {
      // ignore unreadable fallback file
    }
  }
  return merged;
}

export function getSupabaseRuntimeConfig(): SupabaseRuntimeConfig {
  const fallback = readFallbackEnvFile();

  const envUrl = process.env.SUPABASE_URL?.trim() || '';
  const envPub =
    (
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      ''
    ).trim();
  const envService =
    (
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      ''
    ).trim();
  const envDbUrl = (
    process.env.SUPABASE_DB_URL ||
    process.env.SUPABASE_DATABASE_URL ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRESQL_URL ||
    ''
  ).trim();

  const url = envUrl || fallback.SUPABASE_URL || '';
  const publishableKey =
    envPub ||
    fallback.SUPABASE_PUBLISHABLE_KEY ||
    fallback.SUPABASE_ANON_KEY ||
    '';
  const serviceRoleKey =
    envService ||
    fallback.SUPABASE_SERVICE_ROLE_KEY ||
    fallback.SUPABASE_SECRET_KEY ||
    '';
  const dbUrl =
    envDbUrl ||
    fallback.SUPABASE_DB_URL ||
    fallback.SUPABASE_DATABASE_URL ||
    fallback.DATABASE_URL ||
    '';

  const source =
    envUrl || envPub || envService || envDbUrl
      ? 'env'
      : url || publishableKey
      ? 'workspace_env_file'
      : 'none';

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
