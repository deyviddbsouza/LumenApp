import { isIP } from 'node:net';

/*
 * IP do cliente para rate limit.
 *
 * Em produção o app roda como função na Vercel. A plataforma sobrescreve
 * x-forwarded-for com o endereço da conexão que chegou à borda (não
 * encaminha um valor externo fornecido pelo cliente, justamente para
 * evitar IP spoofing); x-real-ip e x-vercel-forwarded-for carregam o
 * mesmo endereço definido pela plataforma. Por isso a precedência é:
 *
 *   1. x-vercel-forwarded-for (header próprio da Vercel);
 *   2. x-real-ip;
 *   3. x-forwarded-for, usando somente o ÚLTIMO valor da cadeia — o
 *      adicionado pelo proxy mais próximo. Valores anteriores podem
 *      ter sido fornecidos pelo cliente/forjados e nunca são usados.
 *
 * Fora do runtime da Vercel nenhum desses headers é confiável (um
 * cliente direto pode forjar todos), então eles são ignorados e vale
 * apenas o endereço do socket. Sem um IP válido, retorna 'unknown':
 * todos esses casos compartilham o mesmo balde do rate limit (o par
 * unknown+e-mail continua limitado), em vez de cada valor forjado
 * ganhar um contador novo.
 */

export const UNKNOWN_CLIENT_IP = 'unknown';

type HeaderValue = string | string[] | undefined;

export interface ClientIpRequest {
  headers: Record<string, HeaderValue>;
  socket?: {
    remoteAddress?: string;
  };
}

export interface ResolveClientIpOptions {
  /**
   * Só deve ser true quando o processo está de fato atrás da borda da
   * Vercel (runtime da plataforma), que sobrescreve os headers de IP.
   */
  trustVercelHeaders?: boolean;
}

/** Valida e canonicaliza IPv4/IPv6; null para qualquer outro formato. */
function normalizeIp(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;

  let value = raw.trim().toLowerCase();
  if (!value || value.includes('%')) return null;

  // Forma literal IPv6 entre colchetes, ex.: [2001:db8::1].
  if (value.startsWith('[') || value.endsWith(']')) {
    if (!value.startsWith('[') || !value.endsWith(']')) return null;
    value = value.slice(1, -1);
    if (isIP(value) !== 6) return null;
  }

  const version = isIP(value);
  if (version === 4) {
    // isIP já rejeita octetos fora da faixa e zeros à esquerda ambíguos.
    return value
      .split('.')
      .map((octet) => String(Number(octet)))
      .join('.');
  }
  if (version !== 6) return null;

  // IPv4 mapeado em IPv6 (::ffff:192.0.2.1) é o mesmo cliente que o
  // IPv4 puro que pode vir no header/socket: um balde só.
  const mappedDotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(value);
  if (mappedDotted?.[1]) return normalizeIp(mappedDotted[1]);

  let canonical: string;
  try {
    canonical = new URL(`http://[${value}]`).hostname.slice(1, -1);
  } catch {
    return null;
  }

  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
  if (mappedHex?.[1] && mappedHex[2]) {
    const high = Number.parseInt(mappedHex[1], 16);
    const low = Number.parseInt(mappedHex[2], 16);
    return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.');
  }

  return canonical;
}

/**
 * Header de valor único (x-vercel-forwarded-for/x-real-ip).
 * undefined = header ausente (pode tentar o próximo);
 * null = header presente mas inválido/conflitante (fail-closed).
 */
function singleHeaderIp(value: HeaderValue): string | null | undefined {
  if (value === undefined) return undefined;

  const values = (Array.isArray(value) ? value : [value]).flatMap((part) =>
    part.split(',')
  );
  const normalized = values.map((part) => normalizeIp(part));
  if (normalized.length === 0 || normalized.some((ip) => ip === null)) {
    return null;
  }

  const unique = new Set(normalized);
  return unique.size === 1 ? (normalized[0] ?? null) : null;
}

/**
 * x-forwarded-for: só o último valor interessa. undefined = ausente;
 * null = presente com último valor inválido (não volta para valores
 * anteriores, que são justamente os forjáveis).
 */
function forwardedForIp(value: HeaderValue): string | null | undefined {
  if (value === undefined) return undefined;
  const joined = Array.isArray(value) ? value.join(',') : value;
  const parts = joined.split(',');
  return normalizeIp(parts[parts.length - 1]);
}

export function resolveClientIp(
  req: ClientIpRequest,
  options: ResolveClientIpOptions = {}
): string {
  if (options.trustVercelHeaders) {
    const vercelIp = singleHeaderIp(req.headers['x-vercel-forwarded-for']);
    if (vercelIp !== undefined) return vercelIp ?? UNKNOWN_CLIENT_IP;

    const realIp = singleHeaderIp(req.headers['x-real-ip']);
    if (realIp !== undefined) return realIp ?? UNKNOWN_CLIENT_IP;

    const forwardedIp = forwardedForIp(req.headers['x-forwarded-for']);
    if (forwardedIp !== undefined) return forwardedIp ?? UNKNOWN_CLIENT_IP;
  }

  return normalizeIp(req.socket?.remoteAddress) ?? UNKNOWN_CLIENT_IP;
}
