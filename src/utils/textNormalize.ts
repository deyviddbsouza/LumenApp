// Normalização de texto para busca/parser (uso interno dos utils).

export const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Remove acentos mantendo 1 caractere por caractere (índices preservados). */
export const stripAccentsKeepLength = (value: string) =>
  value
    .split('')
    .map((ch) => ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '') || ch)
    .join('');
