/** Parse/diagnóstico da connection string do Postgres (puro, sem I/O). */
export interface ParsedPgConfig {
  user: string;
  password: string;
  host: string;
  port: number;
  database: string;
}

export interface ParsedPgDiagnostic {
  config: ParsedPgConfig | null;
  reason: string | null;
}

export function parsePostgresConnectionString(rawUrl: string): ParsedPgDiagnostic {
  let cleaned = rawUrl.trim();
  if (/^(?:SUPABASE_DB_URL|DATABASE_URL|POSTGRES_URL)\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(/^(?:SUPABASE_DB_URL|DATABASE_URL|POSTGRES_URL)\s*=/i, '').trim();
  }
  if (/^psql\s+/i.test(cleaned)) {
    cleaned = cleaned.replace(/^psql\s+/i, '').trim();
  }
  cleaned = cleaned.replace(/^["']|["']$/g, '').trim();

  if (!cleaned) {
    return { config: null, reason: 'SUPABASE_DB_URL está vazia.' };
  }

  if (/^https?:\/\//i.test(cleaned)) {
    return {
      config: null,
      reason:
        'A variável SUPABASE_DB_URL está com uma URL https://. Use a Connection String PostgreSQL (postgresql://...) de Supabase → Connect → Session Pooler.',
    };
  }

  const match = cleaned.match(/^postgres(?:ql)?:\/\/(.+)$/i);
  const rest = match?.[1];
  if (!rest) {
    return {
      config: null,
      reason:
        'A variável SUPABASE_DB_URL precisa começar com postgresql:// ou postgres://.',
    };
  }

  const lastAtIdx = rest.lastIndexOf('@');
  if (lastAtIdx === -1) {
    return {
      config: null,
      reason:
        'URI PostgreSQL incompleta (falta usuário, senha ou @host no formato postgresql://usuario:senha@host:5432/postgres).',
    };
  }

  const userInfo = rest.slice(0, lastAtIdx);
  const hostAndDb = rest.slice(lastAtIdx + 1);

  const firstColon = userInfo.indexOf(':');
  const rawUser = firstColon === -1 ? userInfo : userInfo.slice(0, firstColon);
  const rawPass = firstColon === -1 ? '' : userInfo.slice(firstColon + 1);

  const slashIdx = hostAndDb.indexOf('/');
  const hostPort = slashIdx === -1 ? hostAndDb : hostAndDb.slice(0, slashIdx);
  const dbAndQuery = slashIdx === -1 ? 'postgres' : hostAndDb.slice(slashIdx + 1);
  const database = (dbAndQuery.split('?')[0] || 'postgres').trim();

  const portColonIdx = hostPort.lastIndexOf(':');
  const host = (portColonIdx === -1 ? hostPort : hostPort.slice(0, portColonIdx)).trim();
  const port = portColonIdx === -1 ? 5432 : Number(hostPort.slice(portColonIdx + 1)) || 5432;

  if (!host || (!host.includes('.') && host !== 'localhost')) {
    return {
      config: null,
      reason:
        'Host inválido ou placeholder na SUPABASE_DB_URL (copie a URI completa de Connect → Session Pooler no Supabase).',
    };
  }

  const safeDecode = (val: string) => {
    try {
      return decodeURIComponent(val);
    } catch {
      return val;
    }
  };

  const password = safeDecode(rawPass);
  if (
    password.includes('[YOUR-PASSWORD]') ||
    password.includes('[SUA-SENHA]') ||
    password.includes('<password>')
  ) {
    return {
      config: null,
      reason:
        'A senha na SUPABASE_DB_URL ainda contém o texto de exemplo ([YOUR-PASSWORD]). Substitua pela senha real do banco no Supabase.',
    };
  }

  return {
    config: {
      user: safeDecode(rawUser),
      password,
      host,
      port,
      database,
    },
    reason: null,
  };
}
