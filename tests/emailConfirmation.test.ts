import { describe, expect, test } from 'bun:test';
import {
  parseEmailConfirmationReturn,
  resolveEmailConfirmationRedirectUrl,
} from '../src/utils/emailConfirmation';
import { parseRecoveryFragment } from '../src/utils/passwordRecovery';

const FAKE_JWT =
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.assinatura_fake-123';

describe('parseEmailConfirmationReturn', () => {
  test('type=signup com token plausível confirma', () => {
    expect(
      parseEmailConfirmationReturn(
        `#access_token=${FAKE_JWT}&refresh_token=abc&type=signup`,
        '?confirmed=1'
      )
    ).toEqual({ kind: 'confirmed' });
    // Sem o marcador também confirma: o token é a prova.
    expect(
      parseEmailConfirmationReturn(
        `#access_token=${FAKE_JWT}&type=signup`,
        ''
      )
    ).toEqual({ kind: 'confirmed' });
  });

  test('confirmed=1 forjado, sem token, não mostra tela', () => {
    expect(parseEmailConfirmationReturn('', '?confirmed=1')).toBeNull();
    expect(parseEmailConfirmationReturn('#', '?confirmed=1')).toBeNull();
    expect(
      parseEmailConfirmationReturn('#access_token=lixo', '?confirmed=1')
    ).toBeNull();
  });

  test('type=signup sem token válido vira erro amigável', () => {
    const result = parseEmailConfirmationReturn(
      '#type=signup',
      '?confirmed=1'
    );
    expect(result?.kind).toBe('error');
    expect(
      parseEmailConfirmationReturn(
        '#access_token=curto&type=signup',
        '?confirmed=1'
      )?.kind
    ).toBe('error');
  });

  test('link expirado com confirmed=1 vira erro, sem vazar detalhe', () => {
    const result = parseEmailConfirmationReturn(
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
      '?confirmed=1'
    );
    expect(result?.kind).toBe('error');
    if (result?.kind === 'error') {
      expect(result.message).toContain('inválido ou expirou');
      expect(result.message).not.toContain('otp_expired');
    }
  });

  test('erro com type=signup (sem marcador) também é da confirmação', () => {
    expect(
      parseEmailConfirmationReturn(
        '#error=access_denied&error_code=otp_expired&type=signup',
        ''
      )?.kind
    ).toBe('error');
  });

  test('recovery é intocado: type=recovery retorna null aqui', () => {
    const hash = `#access_token=${FAKE_JWT}&type=recovery`;
    expect(parseEmailConfirmationReturn(hash, '')).toBeNull();
    expect(parseEmailConfirmationReturn(hash, '?confirmed=1')).toBeNull();
    // E continua sendo reconhecido pelo parser de recovery.
    expect(parseRecoveryFragment(hash)).toEqual({
      kind: 'recovery',
      accessToken: FAKE_JWT,
    });
  });

  test('erro genérico sem sinal de confirmação não sequestra a tela', () => {
    expect(
      parseEmailConfirmationReturn(
        '#error=access_denied&error_code=otp_expired',
        ''
      )
    ).toBeNull();
    expect(parseEmailConfirmationReturn('', '')).toBeNull();
    expect(parseEmailConfirmationReturn(null, null)).toBeNull();
    expect(parseEmailConfirmationReturn('#secao-contas', '')).toBeNull();
  });
});

describe('resolveEmailConfirmationRedirectUrl', () => {
  test('origens conhecidas voltam com ?confirmed=1', () => {
    expect(
      resolveEmailConfirmationRedirectUrl('https://lumen-app-pied.vercel.app')
    ).toBe('https://lumen-app-pied.vercel.app/?confirmed=1');
    expect(resolveEmailConfirmationRedirectUrl('http://localhost:5173')).toBe(
      'http://localhost:5173/?confirmed=1'
    );
  });

  test('origem arbitrária ou ausente cai para produção', () => {
    const production = 'https://lumen-app-pied.vercel.app/?confirmed=1';
    expect(
      resolveEmailConfirmationRedirectUrl('https://site-malicioso.com')
    ).toBe(production);
    expect(
      resolveEmailConfirmationRedirectUrl(
        'https://lumen-app-pied.vercel.app.evil.com'
      )
    ).toBe(production);
    expect(resolveEmailConfirmationRedirectUrl(undefined)).toBe(production);
    expect(resolveEmailConfirmationRedirectUrl(null)).toBe(production);
    expect(resolveEmailConfirmationRedirectUrl('não é url')).toBe(production);
  });
});
