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
  if (!normalized || normalized.includes('..') || !emailRegex.test(normalized)) {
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
