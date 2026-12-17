/**
 * Conexão: fonte única dos sinais de "sem conexão".
 *
 * Dois sinais diferentes, mesma experiência para quem usa:
 * - o aparelho está offline (navigator.onLine + eventos
 *   online/offline do navegador);
 * - o aparelho diz que está online, mas a chamada de rede falhou
 *   (Wi-Fi sem internet, portal cativo, servidor inalcançável) —
 *   o cliente de API avisa pelos eventos abaixo e qualquer resposta
 *   do servidor limpa o estado.
 *
 * Nada aqui promete fila ou sincronização posterior: sem conexão,
 * a alteração simplesmente não salva, e a mensagem diz isso.
 */

export const NETWORK_UNREACHABLE_EVENT = 'lumen:network-unreachable';
export const NETWORK_REACHABLE_EVENT = 'lumen:network-reachable';

/** Erro de envio quando a rede é a causa: específico, sem promessa. */
export const OFFLINE_SAVE_MESSAGE =
  'Sem conexão — não foi salvo. Tente de novo quando a internet voltar.';

export function notifyNetworkUnreachable(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NETWORK_UNREACHABLE_EVENT));
  }
}

export function notifyNetworkReachable(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NETWORK_REACHABLE_EVENT));
  }
}

/**
 * true quando o erro veio de uma falha de rede (o cliente de API
 * marca esses erros com `network: true`), e não de uma resposta
 * do servidor (validação, senha errada, 500 etc.).
 */
export function isNetworkError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err as Error & { network?: unknown }).network === true
  );
}

/**
 * Mensagem de erro de envio: se a causa é conexão (erro de rede ou
 * aparelho offline), a mensagem específica de offline; senão, a
 * mensagem genérica da ação. Sem o erro em mãos (ex.: a camada de
 * dados já mostrou o toast e devolveu só false), o estado do
 * aparelho ainda permite acertar a mensagem.
 */
export function saveErrorMessage(err: unknown, fallback: string): string {
  if (isNetworkError(err)) return OFFLINE_SAVE_MESSAGE;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return OFFLINE_SAVE_MESSAGE;
  }
  return fallback;
}
