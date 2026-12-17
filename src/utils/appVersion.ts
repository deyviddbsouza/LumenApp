/**
 * Versão do app exibida no rodapé do Perfil. Vem do package.json via
 * `define` do Vite (vite.config.ts lê o arquivo no build) — nada de
 * constante escrita à mão que desatualiza a cada release. Fora do
 * build (testes), cai para 'dev'.
 */
declare const __APP_VERSION__: string | undefined;

export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__
    ? __APP_VERSION__
    : 'dev';
