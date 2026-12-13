import { describe, expect, test } from 'bun:test';
import {
  FORGOT_PASSWORD_GENERIC_MESSAGE,
  isPlausibleAccessToken,
  parseRecoveryFragment,
  resolvePasswordResetRedirectUrl,
} from '../src/utils/passwordRecovery';

const FAKE_JWT =
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.assinatura_fake-123';

describe('parseRecoveryFragment', () => {
  test('extrai o access_token de um retorno de recuperação válido', () => {
    const result = parseRecoveryFragment(
      `#access_token=${FAKE_JWT}&refresh_token=abc&type=recovery&expires_in=3600`
    );
    expect(result).toEqual({ kind: 'recovery', accessToken: FAKE_JWT });
  });

  test('ignora fragmento vazio, âncora comum e outros tipos de token', () => {
    expect(parseRecoveryFragment('')).toBeNull();
    expect(parseRecoveryFragment('#')).toBeNull();
    expect(parseRecoveryFragment(null)).toBeNull();
    expect(parseRecoveryFragment(undefined)).toBeNull();
    expect(parseRecoveryFragment('#secao-contas')).toBeNull();
    expect(
      parseRecoveryFragment(`#access_token=${FAKE_JWT}&type=signup`)
    ).toBeNull();
    expect(
      parseRecoveryFragment(`#access_token=${FAKE_JWT}&type=magiclink`)
    ).toBeNull();
  });

  test('link expirado vira erro amigável, sem vazar detalhe do Supabase', () => {
    const result = parseRecoveryFragment(
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
    );
    expect(result?.kind).toBe('error');
    if (result?.kind === 'error') {
      expect(result.message).toContain('inválido ou expirou');
      expect(result.message).not.toContain('otp_expired');
    }
  });

  test('recovery sem token válido vira erro, não tela quebrada', () => {
    expect(parseRecoveryFragment('#type=recovery')?.kind).toBe('error');
    expect(
      parseRecoveryFragment('#access_token=curto&type=recovery')?.kind
    ).toBe('error');
  });
});

describe('isPlausibleAccessToken', () => {
  test('aceita JWT de 3 partes e rejeita o resto', () => {
    expect(isPlausibleAccessToken(FAKE_JWT)).toBe(true);
    expect(isPlausibleAccessToken('')).toBe(false);
    expect(isPlausibleAccessToken('sem-pontos-mas-bem-longo-aqui')).toBe(false);
    expect(isPlausibleAccessToken('a.b')).toBe(false);
    expect(isPlausibleAccessToken('a.b.c.d')).toBe(false);
    expect(isPlausibleAccessToken(null)).toBe(false);
    expect(isPlausibleAccessToken(42)).toBe(false);
  });
});

describe('resolvePasswordResetRedirectUrl', () => {
  test('origens conhecidas do app são respeitadas', () => {
    expect(
      resolvePasswordResetRedirectUrl('https://lumen-app-pied.vercel.app')
    ).toBe('https://lumen-app-pied.vercel.app/');
    expect(resolvePasswordResetRedirectUrl('http://localhost:5173')).toBe(
      'http://localhost:5173/'
    );
  });

  test('origem arbitrária ou ausente cai para produção (sem open redirect)', () => {
    const production = 'https://lumen-app-pied.vercel.app/';
    expect(resolvePasswordResetRedirectUrl('https://site-malicioso.com')).toBe(
      production
    );
    expect(
      resolvePasswordResetRedirectUrl('https://lumen-app-pied.vercel.app.evil.com')
    ).toBe(production);
    expect(resolvePasswordResetRedirectUrl(undefined)).toBe(production);
    expect(resolvePasswordResetRedirectUrl(null)).toBe(production);
    expect(resolvePasswordResetRedirectUrl('não é url')).toBe(production);
  });
});

describe('mensagem genérica', () => {
  test('não confirma nem nega a existência da conta', () => {
    expect(FORGOT_PASSWORD_GENERIC_MESSAGE).toContain('Se o e-mail estiver cadastrado');
  });
});
