/**
 * Privacidade e validação das "Informações extras" do perfil.
 *
 * Os valores continuam guardados na conta (a seção avisa isso), mas a
 * lista mostra tudo mascarado por padrão: mostrar é uma ação explícita
 * por campo, e copiar não exige revelar na tela. CPF/CNPJ ganham
 * validação de dígito verificador quando o título indica o documento —
 * a mesma regra roda no front (antes de salvar) e no servidor
 * (profileValidation), a partir desta fonte única.
 */

function normalizeLabel(label: string): string {
  return label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function labelMentionsCpf(label: string): boolean {
  return /\bcpf\b/.test(normalizeLabel(label));
}

export function labelMentionsCnpj(label: string): boolean {
  return /\bcnpj\b/.test(normalizeLabel(label));
}

function onlyDigits(value: string): string {
  return value.replace(/\D/g, '');
}

function allSameDigit(digits: string): boolean {
  return /^(\d)\1+$/.test(digits);
}

export function isValidCpf(value: string): boolean {
  const digits = onlyDigits(value);
  if (digits.length !== 11 || allSameDigit(digits)) return false;
  const digitAt = (i: number) => Number(digits[i]);
  const check = (length: number) => {
    let sum = 0;
    for (let i = 0; i < length; i += 1) {
      sum += digitAt(i) * (length + 1 - i);
    }
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === digitAt(9) && check(10) === digitAt(10);
}

export function isValidCnpj(value: string): boolean {
  const digits = onlyDigits(value);
  if (digits.length !== 14 || allSameDigit(digits)) return false;
  const digitAt = (i: number) => Number(digits[i]);
  const check = (length: number) => {
    let sum = 0;
    let weight = length - 7;
    for (let i = 0; i < length; i += 1) {
      sum += digitAt(i) * weight;
      weight = weight === 2 ? 9 : weight - 1;
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === digitAt(12) && check(13) === digitAt(13);
}

/**
 * Erro de documento para um campo extra, ou null quando está tudo bem
 * (inclui título que não menciona CPF/CNPJ: aí o valor é livre).
 * Título só "CPF" exige CPF; só "CNPJ" exige CNPJ; "CPF / CNPJ"
 * aceita qualquer um dos dois, sempre com dígito verificador válido.
 */
export function customFieldDocumentError(
  label: string,
  value: string
): string | null {
  const mentionsCpf = labelMentionsCpf(label);
  const mentionsCnpj = labelMentionsCnpj(label);
  if (!mentionsCpf && !mentionsCnpj) return null;

  const trimmed = value.trim();
  // Só dígitos e a pontuação da máscara: letra aqui é documento errado,
  // não texto livre (ex.: "529.982.247-25 titular" não passa).
  const onlyDocumentChars = /^[\d.\-/ ]+$/.test(trimmed);
  const digits = onlyDigits(trimmed);

  if (mentionsCpf && mentionsCnpj) {
    if (
      onlyDocumentChars &&
      ((digits.length === 11 && isValidCpf(digits)) ||
        (digits.length === 14 && isValidCnpj(digits)))
    ) {
      return null;
    }
    return 'Informe um CPF ou CNPJ válido, com os dígitos verificadores corretos.';
  }
  if (mentionsCpf) {
    if (onlyDocumentChars && isValidCpf(digits)) return null;
    return 'Informe um CPF válido, com os dígitos verificadores corretos.';
  }
  if (onlyDocumentChars && isValidCnpj(digits)) return null;
  return 'Informe um CNPJ válido, com os dígitos verificadores corretos.';
}

const BULLET = '•';

function maskCpf(digits: string): string {
  return `${BULLET.repeat(3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${BULLET.repeat(2)}`;
}

function maskCnpj(digits: string): string {
  return `${BULLET.repeat(2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${BULLET.repeat(4)}-${BULLET.repeat(2)}`;
}

function maskEmail(value: string): string {
  const [local = '', domain = ''] = value.split('@');
  const dot = domain.lastIndexOf('.');
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : '';
  const first = (text: string) => (text ? text.charAt(0) : '');
  return `${first(local)}${BULLET.repeat(3)}@${first(host)}${BULLET.repeat(3)}${tld}`;
}

function maskPhoneLike(value: string): string {
  const totalDigits = onlyDigits(value).length;
  let seen = 0;
  return value.replace(/\d/g, (digit) => {
    seen += 1;
    return seen > totalDigits - 2 ? digit : BULLET;
  });
}

function maskGeneric(label: string, value: string): string {
  const alnum = value.replace(/[^\p{L}\p{N}]/gu, '');
  // Valor longo não vira uma fileira enorme de pontos (nem revela o
  // tamanho exato): teto de pontos + últimos 4 caracteres.
  if (value.length > 48) {
    return `${BULLET.repeat(8)}${alnum.slice(-4)}`;
  }
  // Contato/telefone com nome junto: só os 2 últimos dígitos, como no
  // telefone puro. Chave aleatória e afins podem mostrar os últimos 4.
  const isContact = /contato|telefone|whatsapp|celular/.test(
    normalizeLabel(label)
  );
  const reveal = isContact
    ? alnum.length >= 7
      ? 2
      : 0
    : alnum.length >= 12
      ? 4
      : alnum.length >= 7
        ? 2
        : 0;
  let seen = 0;
  return value.replace(/[\p{L}\p{N}]/gu, (char) => {
    seen += 1;
    return seen > alnum.length - reveal ? char : BULLET;
  });
}

/**
 * Máscara parcial do valor salvo: reconhece o campo sem expor o dado.
 * CPF/CNPJ mantêm os grupos do meio (•••.456.789-••), e-mail e
 * telefone têm máscara própria e o resto cai na genérica (só os
 * últimos caracteres aparecem). Vale para todo campo extra, não só
 * os sugeridos: título livre também pode guardar dado sensível.
 */
export function maskCustomFieldValue(label: string, value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  const digits = onlyDigits(trimmed);
  const documentLike = /^[\d.\-/ ]+$/.test(trimmed);
  if (documentLike && digits.length === 11) return maskCpf(digits);
  if (documentLike && digits.length === 14) return maskCnpj(digits);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return maskEmail(trimmed);
  if (/^\+?[\d\s().-]+$/.test(trimmed) && digits.length >= 8) {
    return maskPhoneLike(trimmed);
  }
  return maskGeneric(label, trimmed);
}
