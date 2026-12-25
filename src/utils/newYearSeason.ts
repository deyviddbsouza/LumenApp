/**
 * Enfeites de Ano Novo do Lumen: decoração sazonal só na virada,
 * de 27 de dezembro a 2 de janeiro — começa quando o Natal sai
 * (1–26/dez, utils/christmasSeason) e some sozinha depois.
 * Para desligar de vez (sem esperar a época acabar), basta trocar
 * NEW_YEAR_DECOR_ENABLED para false — fora da janela nada é
 * renderizado e o app fica exatamente como sempre.
 */
export const NEW_YEAR_DECOR_ENABLED = true;
export const NEW_YEAR_DECOR_DEC_START_DAY = 27;
export const NEW_YEAR_DECOR_JAN_END_DAY = 2;

export function isNewYearSeason(
  date: Date = new Date(),
  enabled: boolean = NEW_YEAR_DECOR_ENABLED
): boolean {
  if (!enabled) return false;
  const month = date.getMonth();
  const day = date.getDate();
  return (
    (month === 11 && day >= NEW_YEAR_DECOR_DEC_START_DAY) ||
    (month === 0 && day <= NEW_YEAR_DECOR_JAN_END_DAY)
  );
}

/**
 * Ano que está sendo celebrado: em 27–31/dez é o ano que entra
 * (ano atual + 1); em 1–2/jan é o ano que acabou de começar
 * (ano atual). Ex.: 30/dez/2026 e 1/jan/2027 mostram 2027.
 */
export function newYearCelebrationYear(date: Date = new Date()): number {
  return date.getMonth() === 11 ? date.getFullYear() + 1 : date.getFullYear();
}
