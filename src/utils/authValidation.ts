/*
 * Validação de nome/e-mail/senha compartilhada entre front e
 * servidor (mesmo módulo importado dos dois lados): a regra que a
 * tela mostra é exatamente a que a rota impõe.
 *
 * Limites máximos (auditoria 1f): sem teto, um cadastro com nome,
 * e-mail ou senha gigantes era aceito e gravado — e senha enorme
 * ainda custa CPU no scrypt a cada tentativa. Os tetos são
 * generosos para o uso real (e-mail no limite do RFC 5321, senha
 * bem acima de qualquer gerenciador) e valem para cadastro, troca
 * e redefinição de senha. Login NÃO usa validatePassword: quem já
 * tem senha mais longa que o teto continua entrando normalmente.
 */
export const AUTH_FIELD_LIMITS = {
  name: 120,
  email: 254,
  password: 128,
} as const;

/**
 * Teto de ENTRADA para senha já existente (login e reautenticação):
 * bem acima do teto de senha nova para não trancar conta legada com
 * senha longa, mas finito — sem teto, um campo de megabytes faria o
 * servidor gastar CPU/memória no scrypt a cada tentativa. Acima
 * disto a resposta é a mesma de senha incorreta, sem derivar hash.
 */
export const PASSWORD_INPUT_MAX_LENGTH = 1024;

export interface PasswordChecks {
  minLength: boolean;
  hasLowercase: boolean;
  hasUppercase: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
}

export function validateFullName(rawName: string): {
  valid: boolean;
  normalized: string;
  error: string | null;
} {
  const normalized = rawName.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    return {
      valid: false,
      normalized,
      error: 'Informe seu nome completo (primeiro e segundo nome).',
    };
  }
  if (normalized.length > AUTH_FIELD_LIMITS.name) {
    return {
      valid: false,
      normalized,
      error: `Informe seu nome completo com no máximo ${AUTH_FIELD_LIMITS.name} caracteres.`,
    };
  }

  const parts = normalized.split(' ').filter(Boolean);
  const firstValid = parts[0] ? /\p{L}{2,}/u.test(parts[0]) : false;
  const lastPart = parts[parts.length - 1];
  const lastValid =
    parts.length >= 2 && lastPart ? /\p{L}{2,}/u.test(lastPart) : false;

  if (parts.length < 2 || !firstValid || !lastValid) {
    return {
      valid: false,
      normalized,
      error: 'Informe seu nome completo com pelo menos primeiro e segundo nome.',
    };
  }

  return { valid: true, normalized, error: null };
}

export function validateEmail(rawEmail: string): {
  valid: boolean;
  normalized: string;
  error: string | null;
} {
  const normalized = rawEmail.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (
    !normalized ||
    normalized.length > AUTH_FIELD_LIMITS.email ||
    normalized.includes('..') ||
    !emailRegex.test(normalized)
  ) {
    return {
      valid: false,
      normalized,
      error: 'Informe um e-mail válido (ex: nome@dominio.com).',
    };
  }
  return { valid: true, normalized, error: null };
}

export function getPasswordChecks(password: string): PasswordChecks {
  return {
    minLength: password.length >= 8,
    hasLowercase: /[a-z\u00e0-\u00f6\u00f8-\u00ff]/.test(password),
    hasUppercase: /[A-Z\u00c0-\u00d6\u00d8-\u00de]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9\u00c0-\u00ff\s]/.test(password),
  };
}

export function validatePassword(password: string): {
  valid: boolean;
  checks: PasswordChecks;
  error: string | null;
} {
  const checks = getPasswordChecks(password);
  if (password.length > AUTH_FIELD_LIMITS.password) {
    return {
      valid: false,
      checks,
      error: `A senha precisa ter no máximo ${AUTH_FIELD_LIMITS.password} caracteres.`,
    };
  }

  const missing: string[] = [];
  if (!checks.minLength) missing.push('no mínimo 8 caracteres');
  if (!checks.hasUppercase) missing.push('uma letra maiúscula');
  if (!checks.hasLowercase) missing.push('uma letra minúscula');
  if (!checks.hasNumber) missing.push('um número');
  if (!checks.hasSpecial) missing.push('um caractere especial');

  if (missing.length > 0) {
    return {
      valid: false,
      checks,
      error: `A senha precisa conter ${missing.join(', ')}.`,
    };
  }

  return { valid: true, checks, error: null };
}
