/**
 * Log de erro sanitizado: só nome + mensagem, sem stack, sem objeto
 * inteiro e sem segredos. Erros de pg/fetch/PostgREST podem carregar
 * URI com senha, host/usuário, token ou chave — nada disso vai ao log.
 */

const MAX_LOG_MESSAGE = 300;

export function sanitizeLogMessage(raw: string): string {
  return raw
    // URI de banco (postgres://user:pass@host/db) e qualquer URL com credencial
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[uri-redacted]')
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/'":@]+:[^\s/'"@]+@/gi, '$1[redacted]@')
    // Authorization / Bearer <token>
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    // JWT (header.payload.signature em base64url)
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[jwt-redacted]')
    // Chaves de provedor conhecidas (ex.: xsmtpsib-..., sk-...)
    .replace(/\bxsmtpsib-[A-Za-z0-9-]+/g, '[key-redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}/g, '[key-redacted]')
    // Chaves novas do Supabase: sb_secret_... é credencial plena;
    // sb_publishable_... não é segredo, mas identifica o projeto e
    // não ajuda diagnóstico nenhum — as duas fora do log. sbp_... é
    // o token pessoal da Management API.
    .replace(/\bsb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, '[key-redacted]')
    .replace(/\bsbp_[A-Za-z0-9]{16,}/g, '[key-redacted]')
    // E-mail do usuário (ex.: detalhe do Postgres
    // 'Key (email)=(alguem@exemplo.com) already exists.'): o
    // diagnóstico útil é a constraint/coluna, não quem é a pessoa.
    .replace(
      /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g,
      '[email-redacted]'
    )
    // CPF/CNPJ formatados. Número solto de 11 dígitos NÃO é apagado:
    // pode ser id/valor/timestamp útil ao diagnóstico; sem máscara,
    // só sai quando vem rotulado (par cpf=... logo abaixo).
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[cpf-redacted]')
    .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, '[cnpj-redacted]')
    // CPF/CNPJ sem máscara, mas rotulado ("cpf 12345678901").
    .replace(/\b(cpf|cnpj)(\s*[:=]?\s+|\s*[:=]\s*)\d{11,14}\b/gi, '$1 [redacted]')
    // pares chave=valor / "chave": "valor" de campos sensíveis
    .replace(
      /\b(password|passwd|pwd|secret|token|api[_-]?key|service[_-]?role[_-]?key|authorization|cpf|cnpj|e-?mail)\b(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;]+)/gi,
      '$1$2[redacted]'
    )
    .slice(0, MAX_LOG_MESSAGE);
}

/** Compatível com o uso anterior em db.ts (mensagem de erro do Postgres). */
export const sanitizePgErrorMessage = sanitizeLogMessage;

export function formatErrorForLog(err: unknown): string {
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    const codePart =
      typeof code === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(code)
        ? ` [${code}]`
        : '';
    return `${err.name}${codePart}: ${sanitizeLogMessage(err.message)}`;
  }
  if (err && typeof err === 'object') {
    const e = err as { message?: unknown; code?: unknown; name?: unknown };
    if (typeof e.message === 'string') {
      const name = typeof e.name === 'string' ? e.name : 'Error';
      const codePart =
        typeof e.code === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(e.code)
          ? ` [${e.code}]`
          : '';
      return `${name}${codePart}: ${sanitizeLogMessage(e.message)}`;
    }
    return 'Error: erro sem mensagem';
  }
  return `Error: ${sanitizeLogMessage(String(err))}`;
}

export function logError(context: string, err: unknown): void {
  console.error(`${context} ${formatErrorForLog(err)}`);
}

export function logNotice(context: string, err: unknown): void {
  console.log(`${context} ${formatErrorForLog(err)}`);
}
