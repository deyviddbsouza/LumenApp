import { describe, expect, test } from 'bun:test';
import {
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
