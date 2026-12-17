import type { ProfileCustomField } from '../types/lumen.ts';
import { normalizeAvatarColor } from './avatarColors.ts';
import { customFieldDocumentError } from './customFieldPrivacy.ts';

/**
 * Validação dos campos livres do perfil no servidor.
 *
 * Nome/e-mail/senha/renda têm validadores próprios; aqui ficam os
 * campos que antes eram gravados como vieram (qualquer tipo era
 * ignorado em silêncio e qualquer tamanho era aceito): cor do avatar
 * (lista permitida), telefone, cidade, ocupação, nascimento, bio e
 * campos personalizados. Limites generosos em relação ao que a UI
 * produz — o objetivo é barrar lixo/abuso, não apertar o uso normal.
 *
 * Semântica preservada: campo ausente = não mexer; null ou string
 * vazia = limpar (exceto avatarColor, que sempre precisa ser uma cor
 * da lista). Tipo errado ou valor fora do formato/limite = erro
 * claro, sem gravar nada.
 */

export const PROFILE_FIELD_LIMITS = {
  phone: 20,
  city: 80,
  occupation: 80,
  bio: 1000,
  customFields: 50,
  customFieldLabel: 80,
  customFieldValue: 500,
  customFieldId: 128,
} as const;

export interface ProfilePatchFields {
  avatarColor?: string;
  phone?: string | null;
  city?: string | null;
  occupation?: string | null;
  birthDate?: string | null;
  bio?: string | null;
  customFields?: ProfileCustomField[];
}

export type ProfilePatchValidation =
  | { valid: true; fields: ProfilePatchFields }
  | { valid: false; error: string };

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const CONTROL_CHARS_EXCEPT_NEWLINE_TAB = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const PHONE_CHARS = /^[+()\-.\s\d]+$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function invalid(error: string): ProfilePatchValidation {
  return { valid: false, error };
}

/** Campo de texto anulável: ausente/null/vazio seguem a semântica atual. */
function nullableText(
  value: unknown,
  label: string,
  maxLength: number,
  allowNewlines = false
): { ok: true; value: string | null | undefined } | { ok: false; error: string } {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null) return { ok: true, value: null };
  if (typeof value !== 'string') {
    return { ok: false, error: `${label} inválido.` };
  }
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      error: `${label} precisa ter no máximo ${maxLength} caracteres.`,
    };
  }
  const controls = allowNewlines
    ? CONTROL_CHARS_EXCEPT_NEWLINE_TAB
    : CONTROL_CHARS;
  if (controls.test(trimmed)) {
    return { ok: false, error: `${label} contém caracteres não permitidos.` };
  }
  return { ok: true, value: trimmed };
}

function isRealIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function validateCustomFields(
  value: unknown
): { ok: true; value: ProfileCustomField[] } | { ok: false; error: string } {
  const error = 'Campos personalizados inválidos.';
  if (!Array.isArray(value)) return { ok: false, error };
  if (value.length > PROFILE_FIELD_LIMITS.customFields) {
    return {
      ok: false,
      error: `Você pode ter no máximo ${PROFILE_FIELD_LIMITS.customFields} informações extras no perfil.`,
    };
  }
  const fields: ProfileCustomField[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return { ok: false, error };
    const { id, label, value: fieldValue } = item as Record<string, unknown>;
    if (typeof label !== 'string' || typeof fieldValue !== 'string') {
      return { ok: false, error };
    }
    const trimmedLabel = label.trim();
    const trimmedValue = fieldValue.trim();
    if (!trimmedLabel || !trimmedValue) return { ok: false, error };
    if (trimmedLabel.length > PROFILE_FIELD_LIMITS.customFieldLabel) {
      return {
        ok: false,
        error: `O título da informação extra precisa ter no máximo ${PROFILE_FIELD_LIMITS.customFieldLabel} caracteres.`,
      };
    }
    if (trimmedValue.length > PROFILE_FIELD_LIMITS.customFieldValue) {
      return {
        ok: false,
        error: `O valor da informação extra precisa ter no máximo ${PROFILE_FIELD_LIMITS.customFieldValue} caracteres.`,
      };
    }
    if (CONTROL_CHARS.test(trimmedLabel) || CONTROL_CHARS.test(trimmedValue)) {
      return { ok: false, error };
    }
    // Título indicando CPF/CNPJ: dígito verificador precisa fechar,
    // senão o documento nem entra (mesma regra do front).
    const documentError = customFieldDocumentError(
      trimmedLabel,
      trimmedValue
    );
    if (documentError) return { ok: false, error: documentError };
    // Id é só chave de edição na UI: fora do padrão, a camada de banco
    // gera um novo (parseCustomFields) em vez de barrar o salvamento.
    const safeId =
      typeof id === 'string' &&
      id.length <= PROFILE_FIELD_LIMITS.customFieldId &&
      !CONTROL_CHARS.test(id)
        ? id
        : '';
    fields.push({ id: safeId, label: trimmedLabel, value: trimmedValue });
  }
  return { ok: true, value: fields };
}

/**
 * Valida e normaliza os campos livres de um PATCH de perfil.
 * `todayIso` (YYYY-MM-DD) ancora a regra "nascimento não é futuro";
 * o servidor passa o dia local, testes passam um dia fixo.
 */
export function validateProfilePatchFields(
  body: Record<string, unknown>,
  todayIso: string = new Date().toISOString().slice(0, 10)
): ProfilePatchValidation {
  const fields: ProfilePatchFields = {};

  if (body.avatarColor !== undefined) {
    const color = normalizeAvatarColor(body.avatarColor);
    if (!color) {
      return invalid(
        'Cor do perfil inválida. Escolha uma das cores disponíveis.'
      );
    }
    fields.avatarColor = color;
  }

  const phone = nullableText(body.phone, 'Telefone', PROFILE_FIELD_LIMITS.phone);
  if (!phone.ok) return invalid(phone.error);
  if (phone.value && !PHONE_CHARS.test(phone.value)) {
    return invalid('Informe um telefone válido (ex: (11) 99999-9999).');
  }
  fields.phone = phone.value;

  const city = nullableText(body.city, 'Cidade', PROFILE_FIELD_LIMITS.city);
  if (!city.ok) return invalid(city.error);
  fields.city = city.value;

  const occupation = nullableText(
    body.occupation,
    'Profissão / ocupação',
    PROFILE_FIELD_LIMITS.occupation
  );
  if (!occupation.ok) return invalid(occupation.error);
  fields.occupation = occupation.value;

  const birthDate = nullableText(body.birthDate, 'Data de nascimento', 10);
  if (!birthDate.ok) return invalid(birthDate.error);
  if (
    birthDate.value &&
    (!isRealIsoDate(birthDate.value) || birthDate.value > todayIso)
  ) {
    return invalid('Informe uma data de nascimento válida.');
  }
  fields.birthDate = birthDate.value;

  const bio = nullableText(body.bio, 'Objetivo financeiro ou notas', PROFILE_FIELD_LIMITS.bio, true);
  if (!bio.ok) return invalid(bio.error);
  fields.bio = bio.value;

  if (body.customFields !== undefined) {
    const customFields = validateCustomFields(body.customFields);
    if (!customFields.ok) return invalid(customFields.error);
    fields.customFields = customFields.value;
  }

  return { valid: true, fields };
}
