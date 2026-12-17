/**
 * enterKeyHint="next" precisa ser verdade: o teclado móvel mostra
 * "Próximo", então Enter nesse campo avança para o próximo campo do
 * formulário em vez de submeter no meio do preenchimento (o
 * comportamento padrão do Enter dentro de <form>).
 *
 * Campos "go"/"done"/"search" não são interceptados: Enter neles
 * mantém a ação natural (enviar o formulário, concluir, buscar).
 * O ouvinte é único, instalado uma vez no main — vale para auth,
 * modais e perfil sem cada campo precisar de onKeyDown próprio.
 */

const FIELD_SELECTOR = [
  'input:not([type="hidden"]):not([type="file"]):not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  // Campo-categoria do lançamento é um botão que abre a folha de
  // escolha: faz parte da ordem real de foco entre data e conta.
  // Botões comuns (mostrar senha, links dos Termos) ficam de fora.
  'button[aria-haspopup]:not([disabled])',
].join(', ');

export function handleEnterKeyNext(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || event.defaultPrevented) return;
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  // Atributo, não só a propriedade: nem todo ambiente reflete
  // enterKeyHint na propriedade do elemento.
  if (target.getAttribute('enterkeyhint') !== 'next') return;

  // Escopo: o formulário; fora dele (seções do perfil sem <form>),
  // o diálogo ou a seção — nunca pular para outra tela do app.
  const scope =
    target.closest('form') ??
    target.closest('[role="dialog"], [role="alertdialog"], section') ??
    document.body;
  const fields = Array.from(
    scope.querySelectorAll<HTMLElement>(FIELD_SELECTOR)
  ).filter((el) => el.tabIndex >= 0);
  const next = fields[fields.indexOf(target) + 1];

  // Mesmo sem próximo campo, Enter aqui não submete: o rótulo dizia
  // "Próximo", não "Enviar".
  event.preventDefault();
  next?.focus();
}

export function installEnterKeyNext(): void {
  document.addEventListener('keydown', handleEnterKeyNext);
}
