/**
 * Flag "já entrou aqui" do aparelho: quem já passou pela entrada
 * volta direto ao formulário de login, sem rever o carrossel de
 * boas-vindas (que é para quem nunca viu o app).
 *
 * Só a flag é guardada — nenhum e-mail ou dado pessoal. Ela é
 * gravada quando a pessoa sai do carrossel para entrar/criar conta
 * (já viu a apresentação e escolheu o caminho, mesmo que abandone
 * o formulário) e também quando entra de verdade (login, cadastro
 * concluído, sessão restaurada), para quem já usava o app antes
 * desta flag existir não rever o carrossel ao sair da conta.
 * Logout NÃO apaga a flag: ela existe justamente para quem volta.
 */
export const HAS_ENTERED_KEY = 'lumen-has-entered';

type FlagStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): FlagStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Acesso ao localStorage pode lançar (modo privado, política do
    // navegador): sem flag, a entrada se comporta como primeira vez.
    return null;
  }
}

/**
 * Leitura síncrona, para a tela de entrada já nascer no passo certo
 * (sem piscar o carrossel antes do login). Qualquer valor diferente
 * de '1' — ausente, corrompido ou de uma versão futura — conta como
 * "nunca entrou".
 */
export function hasEnteredBefore(
  storage: FlagStorage | null = defaultStorage()
): boolean {
  try {
    return storage?.getItem(HAS_ENTERED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Grava a flag; falhar (sem armazenamento) nunca quebra o fluxo. */
export function markHasEntered(
  storage: FlagStorage | null = defaultStorage()
): void {
  try {
    storage?.setItem(HAS_ENTERED_KEY, '1');
  } catch {
    // Sem persistência neste aparelho: na próxima abertura o
    // carrossel aparece de novo, como antes desta flag.
  }
}
