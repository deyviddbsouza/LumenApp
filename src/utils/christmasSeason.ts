/**
 * Enfeites de Natal do Lumen: decoração sazonal discreta, só na
 * época. Para desligar de vez (sem esperar a época acabar), basta
 * trocar CHRISTMAS_DECOR_ENABLED para false — fora de 1–26 de
 * dezembro nada é renderizado e o app fica exatamente como sempre.
 */
export const CHRISTMAS_DECOR_ENABLED = true;
export const CHRISTMAS_DECOR_START_DAY = 1;
export const CHRISTMAS_DECOR_END_DAY = 26;

export function isChristmasSeason(
  date: Date = new Date(),
  enabled: boolean = CHRISTMAS_DECOR_ENABLED
): boolean {
  return (
    enabled &&
    date.getMonth() === 11 &&
    date.getDate() >= CHRISTMAS_DECOR_START_DAY &&
    date.getDate() <= CHRISTMAS_DECOR_END_DAY
  );
}
