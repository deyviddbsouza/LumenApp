import { describe, expect, test } from 'bun:test';
import {
  ALLOWED_AVATAR_COLORS,
  AVATAR_ASSIGNMENT_COLORS,
  AVATAR_SWATCHES,
  DEFAULT_AVATAR_COLOR,
  normalizeAvatarColor,
  sanitizeAvatarColor,
} from '../src/utils/avatarColors.ts';
import {
  PROFILE_FIELD_LIMITS,
  validateProfilePatchFields,
} from '../src/utils/profileValidation.ts';

const TODAY = '2026-12-16';

describe('cor do avatar: lista permitida', () => {
  test('toda cor oferecida na UI é aceita pelo servidor', () => {
    for (const sw of AVATAR_SWATCHES) {
      expect(normalizeAvatarColor(sw.color)).toBe(sw.color);
      expect(ALLOWED_AVATAR_COLORS).toContain(sw.color);
    }
  });

  test('cores atribuídas no cadastro continuam válidas', () => {
    for (const color of AVATAR_ASSIGNMENT_COLORS) {
      expect(normalizeAvatarColor(color)).toBe(color);
    }
  });

  test('normaliza caixa e espaços para a forma canônica', () => {
    expect(normalizeAvatarColor('  #d97706 ')).toBe('#D97706');
    expect(normalizeAvatarColor('#0f172a')).toBe(DEFAULT_AVATAR_COLOR);
  });

  test('rejeita qualquer string fora da lista', () => {
    for (const junk of [
      'red',
      '#F59E0B', // hex válido, mas não é cor oferecida/atribuída
      '#12345',
      '#1234567',
      'rgb(1,2,3)',
      'url(javascript:alert(1))',
      '',
      '   ',
      null,
      undefined,
      123,
      {},
      ['#0F172A'],
    ]) {
      expect(normalizeAvatarColor(junk)).toBeNull();
    }
  });

  test('leitura de legado fora da lista cai na cor padrão', () => {
    expect(sanitizeAvatarColor('lixo')).toBe(DEFAULT_AVATAR_COLOR);
    expect(sanitizeAvatarColor(undefined)).toBe(DEFAULT_AVATAR_COLOR);
    expect(sanitizeAvatarColor('#0284c7')).toBe('#0284C7');
  });
});

describe('validateProfilePatchFields', () => {
  test('avatarColor inválida é erro claro; válida normaliza', () => {
    const bad = validateProfilePatchFields({ avatarColor: 'red' }, TODAY);
    expect(bad.valid).toBe(false);
    if (!bad.valid) expect(bad.error).toContain('Cor do perfil inválida');

    const badType = validateProfilePatchFields({ avatarColor: 42 }, TODAY);
    expect(badType.valid).toBe(false);

    const good = validateProfilePatchFields({ avatarColor: '#d97706' }, TODAY);
    expect(good.valid).toBe(true);
    if (good.valid) expect(good.fields.avatarColor).toBe('#D97706');
  });

  test('ausente não mexe; null/vazio limpa campo anulável', () => {
    const result = validateProfilePatchFields(
      { phone: null, city: '  ', bio: '' },
      TODAY
    );
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.fields.phone).toBeNull();
      expect(result.fields.city).toBeNull();
      expect(result.fields.bio).toBeNull();
      expect(result.fields.occupation).toBeUndefined();
      expect(result.fields.avatarColor).toBeUndefined();
    }
  });

  test('tipo errado em campo livre é erro, não silêncio', () => {
    for (const body of [
      { phone: 11999999999 },
      { city: ['São Paulo'] },
      { occupation: { title: 'Dev' } },
      { birthDate: 19900101 },
      { bio: true },
      { customFields: 'Chave PIX' },
    ]) {
      expect(validateProfilePatchFields(body, TODAY).valid).toBe(false);
    }
  });

  test('telefone: formato da UI passa, letra e excesso não', () => {
    expect(
      validateProfilePatchFields({ phone: '(11) 99999-9999' }, TODAY).valid
    ).toBe(true);
    expect(
      validateProfilePatchFields({ phone: 'ligue pra mim' }, TODAY).valid
    ).toBe(false);
    expect(
      validateProfilePatchFields(
        { phone: '1'.repeat(PROFILE_FIELD_LIMITS.phone + 1) },
        TODAY
      ).valid
    ).toBe(false);
  });

  test('cidade/ocupação/bio respeitam teto; bio aceita quebra de linha', () => {
    expect(
      validateProfilePatchFields(
        { city: 'a'.repeat(PROFILE_FIELD_LIMITS.city + 1) },
        TODAY
      ).valid
    ).toBe(false);
    expect(
      validateProfilePatchFields(
        { occupation: 'a'.repeat(PROFILE_FIELD_LIMITS.occupation + 1) },
        TODAY
      ).valid
    ).toBe(false);
    expect(
      validateProfilePatchFields(
        { bio: 'a'.repeat(PROFILE_FIELD_LIMITS.bio + 1) },
        TODAY
      ).valid
    ).toBe(false);
    expect(
      validateProfilePatchFields({ bio: 'meta um\nmeta dois' }, TODAY).valid
    ).toBe(true);
    expect(
      validateProfilePatchFields({ city: 'São Paulo\u0000, SP' }, TODAY).valid
    ).toBe(false);
  });

  test('nascimento precisa ser data real, passada e plausível', () => {
    expect(
      validateProfilePatchFields({ birthDate: '1990-05-20' }, TODAY).valid
    ).toBe(true);
    for (const birthDate of [
      '20/05/1990',
      '1990-02-30',
      '1990-13-01',
      '1899-12-31',
      '2026-12-17', // amanhã em relação ao TODAY fixo
      'lixo',
    ]) {
      expect(validateProfilePatchFields({ birthDate }, TODAY).valid).toBe(
        false
      );
    }
  });

  test('campos personalizados: tetos de quantidade, título e valor', () => {
    const one = [{ id: 'pf_1', label: 'Chave PIX', value: 'a@b.com' }];
    const good = validateProfilePatchFields({ customFields: one }, TODAY);
    expect(good.valid).toBe(true);
    if (good.valid) expect(good.fields.customFields).toEqual(one);

    const tooMany = Array.from(
      { length: PROFILE_FIELD_LIMITS.customFields + 1 },
      (_, i) => ({ id: `pf_${i}`, label: 'L', value: 'V' })
    );
    expect(
      validateProfilePatchFields({ customFields: tooMany }, TODAY).valid
    ).toBe(false);
    expect(
      validateProfilePatchFields(
        {
          customFields: [
            {
              id: 'pf_1',
              label: 'a'.repeat(PROFILE_FIELD_LIMITS.customFieldLabel + 1),
              value: 'V',
            },
          ],
        },
        TODAY
      ).valid
    ).toBe(false);
    expect(
      validateProfilePatchFields(
        {
          customFields: [
            {
              id: 'pf_1',
              label: 'L',
              value: 'a'.repeat(PROFILE_FIELD_LIMITS.customFieldValue + 1),
            },
          ],
        },
        TODAY
      ).valid
    ).toBe(false);
    expect(
      validateProfilePatchFields(
        { customFields: [{ id: 'pf_1', label: '  ', value: 'V' }] },
        TODAY
      ).valid
    ).toBe(false);
    expect(
      validateProfilePatchFields({ customFields: ['lixo'] }, TODAY).valid
    ).toBe(false);
  });

  test('payload típico da UI passa inteiro e normalizado', () => {
    const result = validateProfilePatchFields(
      {
        avatarColor: '#0284C7',
        phone: '(11) 99999-9999',
        city: 'São Paulo, SP',
        occupation: 'Engenheiro',
        birthDate: '1990-05-20',
        bio: 'Reserva de emergência',
        customFields: [
          { id: 'pf_123_abc', label: 'Chave PIX', value: 'a@b.com' },
        ],
      },
      TODAY
    );
    expect(result.valid).toBe(true);
  });
});
