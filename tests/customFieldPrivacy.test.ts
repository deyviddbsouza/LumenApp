import { describe, expect, test } from 'bun:test';
import {
  customFieldDocumentError,
  isValidCnpj,
  isValidCpf,
  maskCustomFieldValue,
} from '../src/utils/customFieldPrivacy.ts';
import { validateProfilePatchFields } from '../src/utils/profileValidation.ts';

const TODAY = '2026-12-16';
const VALID_CPF = '529.982.247-25';
const VALID_CNPJ = '11.222.333/0001-81';

describe('CPF/CNPJ: dígito verificador', () => {
  test('documentos válidos passam, formatados ou só dígitos', () => {
    expect(isValidCpf(VALID_CPF)).toBe(true);
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCnpj(VALID_CNPJ)).toBe(true);
    expect(isValidCnpj('11222333000181')).toBe(true);
  });

  test('dígito verificador errado, repetido ou tamanho errado falha', () => {
    expect(isValidCpf('529.982.247-24')).toBe(false);
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCpf('529.982.247')).toBe(false);
    expect(isValidCnpj('11.222.333/0001-80')).toBe(false);
    expect(isValidCnpj('00.000.000/0000-00')).toBe(false);
    expect(isValidCnpj('11.222.333/0001')).toBe(false);
  });

  test('título decide a regra: CPF, CNPJ, os dois ou livre', () => {
    expect(customFieldDocumentError('CPF / CNPJ', VALID_CPF)).toBeNull();
    expect(customFieldDocumentError('CPF / CNPJ', VALID_CNPJ)).toBeNull();
    expect(customFieldDocumentError('CPF do titular', VALID_CPF)).toBeNull();
    expect(customFieldDocumentError('CNPJ da empresa', VALID_CNPJ)).toBeNull();
    // Documento certo no título errado não passa.
    expect(customFieldDocumentError('CPF', VALID_CNPJ)).toContain('CPF válido');
    expect(customFieldDocumentError('CNPJ', VALID_CPF)).toContain(
      'CNPJ válido'
    );
    expect(customFieldDocumentError('CPF / CNPJ', '123.456.789-00')).toContain(
      'CPF ou CNPJ válido'
    );
    expect(
      customFieldDocumentError('CPF / CNPJ', `${VALID_CPF} titular`)
    ).toContain('CPF ou CNPJ válido');
    // Título livre não ganha regra de documento.
    expect(customFieldDocumentError('Chave PIX', '123.456.789-00')).toBeNull();
    expect(customFieldDocumentError('Banco principal', 'Nubank')).toBeNull();
  });

  test('servidor rejeita CPF/CNPJ inválido e aceita válido', () => {
    const invalid = validateProfilePatchFields(
      {
        customFields: [
          { id: 'pf_1', label: 'CPF / CNPJ', value: '529.982.247-24' },
        ],
      },
      TODAY
    );
    expect(invalid.valid).toBe(false);
    if (!invalid.valid) expect(invalid.error).toContain('CPF ou CNPJ válido');

    for (const value of [VALID_CPF, VALID_CNPJ]) {
      expect(
        validateProfilePatchFields(
          { customFields: [{ id: 'pf_1', label: 'CPF / CNPJ', value }] },
          TODAY
        ).valid
      ).toBe(true);
    }
  });
});

describe('máscara das informações extras', () => {
  test('CPF/CNPJ mantêm só os grupos do meio', () => {
    expect(maskCustomFieldValue('CPF / CNPJ', VALID_CPF)).toBe(
      '•••.982.247-••'
    );
    expect(maskCustomFieldValue('CPF / CNPJ', VALID_CNPJ)).toBe(
      '••.222.333/••••-••'
    );
    // Chave PIX que é CPF mascara igual, mesmo sem título de documento.
    expect(maskCustomFieldValue('Chave PIX', VALID_CPF)).toBe(
      '•••.982.247-••'
    );
  });

  test('e-mail e telefone têm máscara parcial própria', () => {
    expect(maskCustomFieldValue('Chave PIX', 'maria@exemplo.com')).toBe(
      'm•••@e•••.com'
    );
    expect(maskCustomFieldValue('Chave PIX', '(11) 99999-9999')).toBe(
      '(••) •••••-••99'
    );
    expect(
      maskCustomFieldValue('Contato de emergência', 'Maria (11) 99999-9999')
    ).toBe('••••• (••) •••••-••99');
  });

  test('genérico revela só o fim e não vaza o valor inteiro', () => {
    const pixKey = '123e4567-e89b-12d3-a456-426614174000';
    const masked = maskCustomFieldValue('Chave PIX', pixKey);
    expect(masked).toBe('••••••••-••••-••••-••••-••••••••4000');
    expect(masked).not.toContain('123e4567');
    expect(maskCustomFieldValue('Banco principal', 'Nubank')).toBe('••••••');
    const long = maskCustomFieldValue('Notas', 'x'.repeat(120));
    expect(long.length).toBeLessThan(20);
  });
});
