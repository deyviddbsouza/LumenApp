import type { NextFunction, Request, Response } from 'express';

/*
 * Endurecimento cross-site (auditoria item 5):
 *
 * - Cabeçalhos de segurança em toda resposta (API e HTML standalone).
 *   Em produção o HTML/assets são servidos pela Vercel, então os mesmos
 *   cabeçalhos estão replicados em vercel.json — um teste garante que a
 *   CSP dos dois lugares não diverge.
 * - CORS fechado por padrão: a API é same-origin (o cliente usa
 *   credentials: 'same-origin'), então nenhum Access-Control-Allow-*
 *   é emitido; preflight de qualquer origem responde sem ACAO e o
 *   navegador bloqueia a chamada cross-origin.
 * - Mutações em /api exigem o header customizado X-Lumen-Client: 1
 *   (formulário cross-site não consegue enviá-lo; fetch cross-origin
 *   com header customizado cai no preflight sem ACAO) e, quando
 *   Origin/Referer estão presentes, precisam ser same-origin.
 *   Sec-Fetch-Site: cross-site também bloqueia. Sem nenhum desses
 *   headers (cliente não-navegador), vale a guarda CSRF + cookie.
 */

const CSP_DIRECTIVES = [
  "default-src 'self'",
  // Sem 'unsafe-inline': o boot de tema virou /theme-boot.js (public/).
  "script-src 'self'",
  // React usa style={{...}} (atributos inline) em barras/avatar.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // API same-origin; Supabase só é chamado pelo servidor.
  "connect-src 'self'",
  // Service worker do PWA + worker do pdfjs (arquivo same-origin;
  // blob: cobre o fallback de worker em memória do pdfjs).
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
];

/** CSP final. `upgrade-insecure-requests` só em HTTPS/produção. */
export function contentSecurityPolicy(secureContext: boolean): string {
  const directives = secureContext
    ? [...CSP_DIRECTIVES, 'upgrade-insecure-requests']
    : CSP_DIRECTIVES;
  return directives.join('; ');
}

export const HSTS_VALUE = 'max-age=31536000; includeSubDomains';

export const PERMISSIONS_POLICY =
  'camera=(), microphone=(), geolocation=(), payment=(), usb=(), ' +
  'bluetooth=(), serial=(), hid=(), midi=(), magnetometer=(), ' +
  'gyroscope=(), accelerometer=()';

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  const first = Array.isArray(proto) ? proto[0] : proto;
  return (
    typeof first === 'string' && first.split(',')[0]?.trim() === 'https'
  );
}

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

/** Aplica os cabeçalhos de segurança (sem CORS: fechado por padrão). */
export function securityHeaders(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const secureContext = isProduction() || isHttpsRequest(req);
  res.setHeader('Content-Security-Policy', contentSecurityPolicy(secureContext));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Redundante com frame-ancestors, para navegadores antigos.
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (secureContext) {
    res.setHeader('Strict-Transport-Security', HSTS_VALUE);
  }
  next();
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function requestHost(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-host'];
  const raw =
    (Array.isArray(forwarded) ? forwarded[0] : forwarded) ??
    req.headers.host;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return (raw.split(',')[0] ?? '').trim().toLowerCase();
}

/** true se a URL (Origin/Referer) é http(s) e do mesmo host da requisição. */
export function isSameOriginUrl(value: string, host: string | null): boolean {
  if (!host) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    return url.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

/**
 * Guarda cross-site das mutações da API. Montar em /api antes das rotas.
 * OPTIONS (preflight) responde 204 sem nenhum Access-Control-Allow-*:
 * o navegador então bloqueia a requisição cross-origin de verdade.
 */
export function crossSiteGuard(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
    res.status(204).end();
    return;
  }
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const block = () => {
    res.status(403).json({ error: 'Requisição não autorizada.' });
  };

  // Fetch Metadata: navegador moderno declara cross-site explicitamente.
  if (req.headers['sec-fetch-site'] === 'cross-site') {
    block();
    return;
  }

  const host = requestHost(req);
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.trim()) {
    // Origin: null (sandbox/redirect) ou de outro host = cross-site.
    if (!isSameOriginUrl(origin.trim(), host)) {
      block();
      return;
    }
  } else {
    const referer = req.headers.referer;
    if (
      typeof referer === 'string' &&
      referer.trim() &&
      !isSameOriginUrl(referer.trim(), host)
    ) {
      block();
      return;
    }
  }

  // Header customizado: formulário cross-site não envia; fetch
  // cross-origin com ele exige preflight, que não recebe ACAO.
  // O cliente real sempre envia (src/data/apiClient.ts).
  if (req.headers['x-lumen-client'] !== '1') {
    block();
    return;
  }

  next();
}
