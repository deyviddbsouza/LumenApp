import { describe, expect, test } from 'bun:test';
import { measurePasswordStrength } from '../src/utils/passwordStrength';
import { validatePassword } from '../src/utils/authValidation';

/**
 * Medidor de força: só orientação visual. A aceitação continua
 * sendo validatePassword — inclusive senha que passa nas 5 regras
 * pode (e deve) aparecer como fraca no medidor.
 */
describe('measurePasswordStrength', () => {
  test('vazia e curta são fracas', () => {
    expect(measurePasswordStrength('').score).toBe(0);
    expect(measurePasswordStrength('abc').label).toBe('Fraca');
    expect(measurePasswordStrength('Ab1!').label).toBe('Fraca');
  });

  test('passa nas 5 regras mas é fraca: padrão comum + sequência', () => {
    // O caso que motivou o medidor: regras fixas aprovam,
    // a força real é baixa.
    expect(validatePassword('Senha@123').valid).toBe(true);
    const strength = measurePasswordStrength('Senha@123');
    expect(strength.label).toBe('Fraca');
    expect(strength.hint).toContain('comuns');
  });

  test('sequência e repetição derrubam a pontuação', () => {
    expect(measurePasswordStrength('Abcdef1!').label).toBe('Fraca');
    expect(measurePasswordStrength('Abcdef1!').hint).toContain('sequências');
    expect(measurePasswordStrength('Aaaa1111!a').label).toBe('Fraca');
    expect(measurePasswordStrength('Aaaa1111!a').hint).toContain('repetir');
    expect(measurePasswordStrength('4321Zx!q').score).toBeLessThan(
      measurePasswordStrength('Zx!q9Wm#').score
    );
  });

  test('leetspeak não disfarça palavra comum', () => {
    expect(measurePasswordStrength('P@ssw0rd!2024').label).toBe('Fraca');
    expect(measurePasswordStrength('S3nh@Forte1').score).toBeLessThan(
      measurePasswordStrength('Xk9#mQ2$vL8p').score
    );
  });

  test('conter nome ou e-mail é fraco mesmo com símbolos e ano', () => {
    const context = { name: 'Maria Silva', email: 'maria@exemplo.com' };
    const withName = measurePasswordStrength('Maria#Silva2026', context);
    expect(withName.label).toBe('Fraca');
    expect(withName.hint).toContain('nome ou e-mail');
    // Sem o contexto, a mesma senha pontua bem mais.
    expect(measurePasswordStrength('Maria#Silva2026').score).toBeGreaterThan(
      withName.score + 20
    );
    expect(
      measurePasswordStrength('deyvid2026!A', {
        name: 'Deyvid Souza',
        email: 'deyvid@exemplo.com',
      }).label
    ).toBe('Fraca');
  });

  test('comprimento e variedade sobem de nível', () => {
    expect(measurePasswordStrength('Maré!42xQw').label).toBe('Média');
    expect(measurePasswordStrength('Xk9#mQ2$vL8p').label).toBe('Forte');
    expect(measurePasswordStrength('zX!9qW#7mK2$pL5&nB8').label).toBe(
      'Excelente'
    );
    // Frase longa ganha de senha curta "complexa".
    expect(
      measurePasswordStrength('cavalo azul corre rapido').score
    ).toBeGreaterThan(measurePasswordStrength('Xk9#mQ2$').score);
  });

  test('pontuação sempre entre 0 e 100 e nível coerente com o rótulo', () => {
    for (const password of [
      '',
      'a',
      'Senha@123',
      'Maré!42xQw',
      'Xk9#mQ2$vL8p',
      'zX!9qW#7mK2$pL5&nB8',
      'a'.repeat(128),
    ]) {
      const strength = measurePasswordStrength(password);
      expect(strength.score).toBeGreaterThanOrEqual(0);
      expect(strength.score).toBeLessThanOrEqual(100);
      expect(strength.label).toBe(
        ['Fraca', 'Média', 'Forte', 'Excelente'][strength.level]
      );
    }
  });
});
