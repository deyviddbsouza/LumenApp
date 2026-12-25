import type { SectionId } from '../types/lumen';

/**
 * Navegação pelo histórico do navegador (botão voltar do Android,
 * voltar/avançar do navegador, recarregar a página):
 *
 * - A aba ativa vive no hash da URL (#principal, #transacoes,
 *   #contas, #planejamento, #mais) — só o nome da aba, nenhum dado.
 *   Abrir/recarregar com hash válido entra direto na aba; trocar de
 *   aba empurra uma entrada e voltar/avançar troca de aba sem sair
 *   do app.
 * - Cada modal/folha aberto (lançamento, leque do +, importação,
 *   categoria, confirmações...) empurra uma entrada de "camada" por
 *   cima da aba, na mesma URL. Voltar fecha só a camada do topo —
 *   nunca duas coisas de uma vez, nunca a aba com modal aberto.
 * - Fechar pelo X/Esc/toque fora/salvar marca a entrada da camada
 *   como morta: o próximo voltar a pula automaticamente, sem
 *   "voltar fantasma" (pressionar e nada acontecer).
 * - Se o fechamento pelo voltar é recusado (guarda de alterações
 *   não salvas abre a confirmação de descarte, importação em
 *   andamento), a entrada da camada é restaurada por baixo da
 *   confirmação: voltar de novo fecha a confirmação (continuar
 *   editando) e o seguinte pede o fechamento outra vez.
 *
 * O estado de cada entrada carrega um número de sequência para
 * saber a direção do popstate (voltar x avançar) ao pular entradas
 * mortas. Avançar para dentro de um modal já fechado também pula a
 * entrada — modal não reabre pelo avançar.
 */

export const SECTION_HASH: Record<SectionId, string> = {
  overview: 'principal',
  transactions: 'transacoes',
  accounts: 'contas',
  budgets: 'planejamento',
  profile: 'mais',
};

const HASH_SECTION: Record<string, SectionId> = {
  principal: 'overview',
  dashboard: 'overview',
  transacoes: 'transactions',
  contas: 'accounts',
  planejamento: 'budgets',
  mais: 'profile',
  perfil: 'profile',
};

export function hashForSection(section: SectionId): string {
  return `#${SECTION_HASH[section]}`;
}

/** Aba de um hash (#transacoes); null se não for aba conhecida. */
export function sectionFromHash(hash: string): SectionId | null {
  const name = hash.replace(/^#/, '').toLowerCase();
  return HASH_SECTION[name] ?? null;
}

export function sectionFromLocationHash(): SectionId | null {
  if (typeof window === 'undefined') return null;
  return sectionFromHash(window.location.hash);
}

type EntryKind = 'section' | 'layer' | 'dead';

interface NavEntryState {
  seq: number;
  kind: EntryKind;
  section?: SectionId;
  layerId?: number;
}

interface Layer {
  id: number;
  close: () => void;
  hasEntry: boolean;
  entrySeq: number | null;
}

let layers: Layer[] = [];
let nextLayerId = 1;
let seqCounter = 0;
let currentSeq = 0;
let installed = false;
const deadLayerIds = new Set<number>();
let sectionHandler: ((section: SectionId) => boolean) | null = null;
let currentSection: SectionId | null = null;

function readEntryState(state: unknown): NavEntryState | null {
  if (!state || typeof state !== 'object') return null;
  const nav = (state as { lumenNav?: unknown }).lumenNav;
  if (!nav || typeof nav !== 'object') return null;
  const entry = nav as Partial<NavEntryState>;
  if (typeof entry.seq !== 'number') return null;
  if (entry.kind !== 'section' && entry.kind !== 'layer' && entry.kind !== 'dead') {
    return null;
  }
  return entry as NavEntryState;
}

function currentUrl(hash?: string): string {
  const { pathname, search } = window.location;
  return `${pathname}${search}${hash ?? window.location.hash}`;
}

function pushEntry(kind: EntryKind, section?: SectionId, layerId?: number): number {
  seqCounter += 1;
  const entry: NavEntryState = { seq: seqCounter, kind, section, layerId };
  window.history.pushState(
    { lumenNav: entry },
    '',
    currentUrl(section ? hashForSection(section) : undefined)
  );
  currentSeq = seqCounter;
  return seqCounter;
}

function replaceCurrentEntry(kind: EntryKind, section?: SectionId): void {
  const entry: NavEntryState = { seq: currentSeq, kind, section };
  window.history.replaceState(
    { lumenNav: entry },
    '',
    currentUrl(section ? hashForSection(section) : undefined)
  );
}

/**
 * Garante uma entrada de histórico para cada camada aberta, de baixo
 * para cima. Empurrar uma entrada trunca o histórico à frente, então
 * camadas acima da primeira sem entrada também perdem a delas e são
 * reempurradas na ordem certa (ex.: confirmação de descarte abrindo
 * por cima de um modal cujo voltar foi recusado).
 */
function ensureLayerEntries(): void {
  const firstMissing = layers.findIndex((layer) => !layer.hasEntry);
  if (firstMissing < 0) return;
  for (let i = firstMissing; i < layers.length; i += 1) {
    const layer = layers[i];
    if (!layer) continue;
    layer.hasEntry = false;
    deadLayerIds.delete(layer.id);
    layer.entrySeq = pushEntry('layer', undefined, layer.id);
    layer.hasEntry = true;
  }
}

/**
 * Fecha a camada do topo a pedido do voltar. A entrada dela já foi
 * consumida pelo popstate; se o fechamento for recusado (modal
 * continua aberto), restaura a entrada para o próximo voltar tentar
 * de novo — a menos que uma camada nova (confirmação de descarte)
 * já tenha restaurado tudo na ordem certa ao se registrar.
 */
function requestCloseTopLayer(): void {
  const top = layers[layers.length - 1];
  if (!top) return;
  top.hasEntry = false;
  top.entrySeq = null;
  deadLayerIds.add(top.id);
  top.close();
  // Espera o React commitar o fechamento (limpeza do registro) ou a
  // abertura da confirmação antes de decidir que foi recusado: um
  // timer curto pode disparar antes do commit e reempurrar a
  // entrada de um modal que já fechou, virando voltar fantasma. A
  // confirmação de descarte restaura as entradas na hora ao se
  // registrar; esta janela só cobre a recusa sem sinal nenhum
  // (importação em andamento), e voltar de novo dentro dela apenas
  // pede o fechamento outra vez.
  window.setTimeout(() => {
    if (!layers.includes(top)) return;
    if (layers[layers.length - 1] !== top) return;
    if (top.hasEntry) return;
    deadLayerIds.delete(top.id);
    ensureLayerEntries();
  }, 300);
}

function handlePopState(event: PopStateEvent): void {
  const entry = readEntryState(event.state);
  const landedSeq = entry?.seq ?? null;
  const direction =
    landedSeq !== null && landedSeq > currentSeq ? 'forward' : 'back';
  if (landedSeq !== null) currentSeq = landedSeq;

  // Entrada morta (modal fechado manualmente) ou de camada que já
  // fechou: pula na mesma direção, sem o usuário perceber.
  if (
    entry?.kind === 'dead' ||
    (entry?.kind === 'layer' &&
      (entry.layerId === undefined ||
        deadLayerIds.has(entry.layerId) ||
        !layers.some((layer) => layer.id === entry.layerId)))
  ) {
    if (direction === 'back') window.history.back();
    else window.history.forward();
    return;
  }

  if (entry?.kind === 'layer') {
    // Voltou para a entrada de uma camada ainda aberta: fecha só a
    // do topo, uma coisa por voltar. Se a do topo é a própria
    // entrada onde caiu, a camada acima já tinha fechado
    // manualmente — este voltar fecha ela, sem fantasma.
    requestCloseTopLayer();
    return;
  }

  // Entrada de aba (ou entrada antiga sem nosso estado): com modal
  // aberto, voltar fecha o modal e fica na aba; sem modal, troca.
  if (layers.length > 0) {
    requestCloseTopLayer();
    return;
  }
  const section =
    entry?.section ?? sectionFromLocationHash() ?? 'overview';
  // Cair na entrada da aba já ativa é o resíduo de um modal fechado
  // manualmente (a entrada morta dele estava por cima desta):
  // pula na mesma direção para um voltar só já trocar de aba.
  if (section === currentSection) {
    if (direction === 'back') window.history.back();
    else window.history.forward();
    return;
  }
  if (sectionHandler?.(section) !== false) {
    currentSection = section;
  }
}

function handleHashChange(): void {
  // Entradas nossas já foram tratadas no popstate/push (pushState nem
  // dispara hashchange). Sem nosso estado, foi edição manual do hash
  // ou link com âncora: trata como navegação para a aba do hash.
  if (readEntryState(window.history.state)) return;
  if (layers.length > 0) return;
  const section = sectionFromLocationHash() ?? 'overview';
  if (sectionHandler?.(section) !== false) {
    currentSection = section;
  }
}

function install(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('popstate', handlePopState);
  window.addEventListener('hashchange', handleHashChange);
  const entry = readEntryState(window.history.state);
  if (entry) {
    // Recarregar a página preserva o estado da entrada: adota a
    // sequência. Entrada de camada/morta no topo vira entrada da aba
    // do hash — o modal não está aberto, voltar vai para trás dela.
    seqCounter = Math.max(seqCounter, entry.seq);
    currentSeq = entry.seq;
    if (entry.kind !== 'section') {
      replaceCurrentEntry('section', sectionFromLocationHash() ?? 'overview');
    }
  } else {
    currentSeq = 0;
    const initial: NavEntryState = {
      seq: 0,
      kind: 'section',
      section: sectionFromLocationHash() ?? 'overview',
    };
    window.history.replaceState({ lumenNav: initial }, '', currentUrl());
  }
}

/** Quem recebe a troca de aba vinda do voltar/avançar (App). */
export function setHistorySectionHandler(
  handler: ((section: SectionId) => boolean) | null
): void {
  install();
  sectionHandler = handler;
}

/** Troca de aba pela interface: empurra uma entrada nova. */
export function pushSectionEntry(section: SectionId): void {
  install();
  currentSection = section;
  pushEntry('section', section);
}

/**
 * Normaliza a entrada atual para a aba (hash inválido/ausente,
 * logout, URL divergente após voltar recusado) sem empurrar
 * histórico novo.
 */
export function replaceSectionEntry(section: SectionId): void {
  install();
  currentSection = section;
  replaceCurrentEntry('section', section);
}

export function hasOpenHistoryLayers(): boolean {
  return layers.length > 0;
}

/**
 * Registra um modal/folha aberto: empurra a entrada da camada e
 * devolve o cancelamento do registro (fechamento manual marca a
 * entrada como morta para o voltar pular).
 */
export function registerHistoryLayer(close: () => void): {
  updateClose: (next: () => void) => void;
  unregister: () => void;
} {
  install();
  const layer: Layer = {
    id: nextLayerId,
    close,
    hasEntry: false,
    entrySeq: null,
  };
  nextLayerId += 1;
  layers.push(layer);
  ensureLayerEntries();
  return {
    updateClose(next: () => void) {
      layer.close = next;
    },
    unregister() {
      const idx = layers.indexOf(layer);
      if (idx >= 0) layers.splice(idx, 1);
      deadLayerIds.add(layer.id);
      // Fechamento manual com a entrada da camada no topo: vira
      // entrada morta na hora. Se não é o topo (fechou por baixo de
      // outra camada), o id morto faz o voltar pulá-la depois.
      if (layer.hasEntry && layer.entrySeq === currentSeq) {
        replaceCurrentEntry('dead');
      }
      layer.hasEntry = false;
      layer.entrySeq = null;
    },
  };
}

/** Só para testes: limpa camadas e estado do gerenciador. */
export function resetHistoryNavigationForTests(): void {
  layers = [];
  deadLayerIds.clear();
  sectionHandler = null;
  currentSection = null;
  seqCounter = 0;
  currentSeq = 0;
  nextLayerId = 1;
}
