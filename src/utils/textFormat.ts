// Máscaras e normalização de texto brasileiro (telefone, CPF/CNPJ, CEP, nomes).

export function formatPhoneBRInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (!digits) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function formatCpfCnpjInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 14);
  if (!digits) return '';
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  }
  if (digits.length <= 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

export function formatCepInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

const PT_LOWERCASE_WORDS = new Set(['da', 'de', 'do', 'dos', 'das', 'e', 'em', 'na', 'no']);

export function formatTitleCaseBR(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && PT_LOWERCASE_WORDS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

export function formatCityUFOnBlur(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  // Support "São Paulo, sp", "São Paulo / sp", "São Paulo - sp", or "São Paulo sp"
  const sepMatch = cleaned.match(/^(.+?)\s*[,/\-]\s*([a-zA-Z]{2})$/);
  const [, sepCity, sepUf] = sepMatch ?? [];
  if (sepCity && sepUf) {
    return `${formatTitleCaseBR(sepCity)}, ${sepUf.toUpperCase()}`;
  }

  const spaceUfMatch = cleaned.match(/^(.+?)\s+([a-zA-Z]{2})$/);
  const [, spaceCity, spaceUf] = spaceUfMatch ?? [];
  if (spaceCity && spaceUf && spaceCity.length >= 2) {
    return `${formatTitleCaseBR(spaceCity)}, ${spaceUf.toUpperCase()}`;
  }

  return formatTitleCaseBR(cleaned);
}

export function formatCustomFieldValueLive(label: string, raw: string): string {
  const lowerLabel = label.toLowerCase();
  if (
    lowerLabel.includes('telefone') ||
    lowerLabel.includes('whatsapp') ||
    lowerLabel.includes('celular') ||
    lowerLabel.includes('contato')
  ) {
    // Allow letters if user writes a person's name + number, otherwise format pure phone digits
    if (!/[a-zA-Z]/.test(raw)) {
      return formatPhoneBRInput(raw);
    }
    return raw;
  }
  if (lowerLabel.includes('cpf') || lowerLabel.includes('cnpj')) {
    return formatCpfCnpjInput(raw);
  }
  if (lowerLabel.includes('cep')) {
    return formatCepInput(raw);
  }
  return raw;
}

export function getCustomFieldPlaceholder(label: string): string {
  const lower = label.toLowerCase();
  if (lower.includes('cpf') || lower.includes('cnpj')) {
    return '000.000.000-00';
  }
  if (
    lower.includes('telefone') ||
    lower.includes('whatsapp') ||
    lower.includes('celular') ||
    lower.includes('contato')
  ) {
    return '(11) 99999-9999';
  }
  if (lower.includes('cep')) {
    return '00000-000';
  }
  if (lower.includes('pix')) {
    return 'CPF, e-mail ou celular';
  }
  if (lower.includes('banco')) {
    return 'Ex: Itaú, Nubank';
  }
  if (lower.includes('objetivo')) {
    return 'Ex: Reserva de R$ 50 mil';
  }
  return 'Conteúdo / Valor';
}
