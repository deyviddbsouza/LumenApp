/**
 * Cores do avatar: fonte única da UI e do servidor.
 *
 * A UI só oferece as cores de AVATAR_SWATCHES (sem cor livre), então o
 * servidor valida contra lista permitida — qualquer outra string é
 * lixo e não pode ser gravada nem chegar ao style backgroundColor.
 *
 * A lista permitida também inclui as cores que o servidor já atribui
 * automaticamente no cadastro (AVATAR_ASSIGNMENT_COLORS, paleta
 * histórica um pouco diferente da UI): quem recebeu uma delas ao criar
 * a conta continua com uma cor válida, sem troca forçada.
 */

export const DEFAULT_AVATAR_COLOR = '#0F172A';

/** Cores selecionáveis no perfil (ordem e rótulos da UI). */
export const AVATAR_SWATCHES = [
  { color: '#0F172A', label: 'Preto' },
  { color: '#334155', label: 'Grafite' },
  { color: '#D97706', label: 'Âmbar' },
  { color: '#0284C7', label: 'Azul' },
  { color: '#0D9488', label: 'Verde' },
  { color: '#7C3AED', label: 'Violeta' },
] as const;

/** Paleta sorteada pelo servidor ao criar a conta (histórica). */
export const AVATAR_ASSIGNMENT_COLORS = [
  '#0F172A',
  '#334155',
  '#B45309',
  '#0F766E',
  '#1D4ED8',
  '#7C3AED',
] as const;

/** União das duas paletas: tudo que pode estar gravado legitimamente. */
export const ALLOWED_AVATAR_COLORS: readonly string[] = [
  ...new Set<string>([
    ...AVATAR_SWATCHES.map((sw) => sw.color),
    ...AVATAR_ASSIGNMENT_COLORS,
  ]),
];

/**
 * Normaliza uma cor candidata para a forma canônica da lista
 * (maiúsculas, sem espaços). Retorna null para qualquer coisa fora da
 * lista — inclusive hex válido mas não oferecido, nome de cor, string
 * vazia ou não-string.
 */
export function normalizeAvatarColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const candidate = value.trim().toUpperCase();
  return ALLOWED_AVATAR_COLORS.includes(candidate) ? candidate : null;
}

export function isAllowedAvatarColor(value: unknown): boolean {
  return normalizeAvatarColor(value) !== null;
}

/**
 * Para leitura de dados já gravados (legado/metadados): cor fora da
 * lista vira a padrão em vez de fluir para o style da UI.
 */
export function sanitizeAvatarColor(value: unknown): string {
  return normalizeAvatarColor(value) ?? DEFAULT_AVATAR_COLOR;
}
