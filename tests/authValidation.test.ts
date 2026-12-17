import { describe, expect, test } from 'bun:test';
import {
  AUTH_FIELD_LIMITS,
  getPasswordChecks,
  validateEmail,
  validateFullName,
  validatePassword,
} from '../src/utils/authValidation';

describe('validateFullName', () => {
  test('aceita nome e sobrenome e normaliza espaços', () => {
    const result = validateFullName('  Deyvid   Souza  ');
    expect(result.valid).toBe(true);
    expect(result.normalized).toBe('Deyvid Souza');
    expect(result.error).toBeNull();
  });

  test('rejeita nome único ou vazio', () => {
    expect(validateFullName('Deyvid').valid).toBe(false);
    expect(validateFullName('').valid).toBe(false);
    expect(validateFullName('D S').valid).toBe(false);
  });
});

describe('validateEmail', () => {
  test('aceita e normaliza e-mail válido', () => {
    const result = validateEmail('  Deyvid@Exemplo.COM ');
    expect(result.valid).toBe(true);
    expect(result.normalized).toBe('deyvid@exemplo.com');
  });

  test('rejeita e-mails malformados', () => {
    expect(validateEmail('deyvid').valid).toBe(false);
    expect(validateEmail('deyvid@exemplo').valid).toBe(false);
    expect(validateEmail('deyvid..souza@exemplo.com').valid).toBe(false);
    expect(validateEmail('').valid).toBe(false);
  });
});

describe('validatePassword', () => {
  test('aceita senha forte', () => {
    const result = validatePassword('Lumen#2026');
    expect(result.valid).toBe(true);
    expect(result.error).toBeNull();
  });

  test('aponta cada requisito que falta', () => {
    const checks = getPasswordChecks('abc');
    expect(checks.minLength).toBe(false);
    expect(checks.hasLowercase).toBe(true);
    expect(checks.hasUppercase).toBe(false);
    expect(checks.hasNumber).toBe(false);
    expect(checks.hasSpecial).toBe(false);

    const result = validatePassword('abcdefgh');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('maiúscula');
    expect(result.error).toContain('número');
    expect(result.error).toContain('especial');
  });
});

describe('limites máximos (auditoria 1f)', () => {
  test('nome acima do teto é rejeitado; no teto, aceito', () => {
    const atLimit = `${'A'.repeat(AUTH_FIELD_LIMITS.name - 6)} Silva`;
    expect(atLimit.length).toBe(AUTH_FIELD_LIMITS.name);
    expect(validateFullName(atLimit).valid).toBe(true);
    const over = validateFullName(`A${atLimit}`);
    expect(over.valid).toBe(false);
    expect(over.error).toContain(String(AUTH_FIELD_LIMITS.name));
  });

  test('e-mail acima de 254 é rejeitado com a mensagem genérica', () => {
    const atLimit = `${'a'.repeat(242)}@exemplo.com`;
    expect(atLimit.length).toBe(AUTH_FIELD_LIMITS.email);
    expect(validateEmail(atLimit).valid).toBe(true);
    const over = validateEmail(`a${atLimit}`);
    expect(over.valid).toBe(false);
    expect(over.error).toBe('Informe um e-mail válido (ex: nome@dominio.com).');
  });

  test('senha acima do teto é rejeitada mesmo forte; no teto, aceita', () => {
    const atLimit = `Aa1!${'x'.repeat(AUTH_FIELD_LIMITS.password - 4)}`;
    expect(atLimit.length).toBe(AUTH_FIELD_LIMITS.password);
    expect(validatePassword(atLimit).valid).toBe(true);
    const over = validatePassword(`${atLimit}x`);
    expect(over.valid).toBe(false);
    expect(over.error).toContain(String(AUTH_FIELD_LIMITS.password));
  });
});
