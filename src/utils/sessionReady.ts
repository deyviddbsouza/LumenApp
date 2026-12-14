/**
 * Sinal de "sessão inicial resolvida" para a tela de intro.
 *
 * A intro é renderizada fora do App (em main.tsx) para não remontar — e
 * reiniciar a animação — quando o App troca entre as telas de loading,
 * login e principal. O App avisa por aqui quando a restauração da sessão
 * termina; quem assinar depois do aviso recebe o estado atual na hora.
 */
let resolved = false;
const listeners = new Set<() => void>();

export function markSessionResolved(): void {
  if (resolved) return;
  resolved = true;
  listeners.forEach((listener) => listener());
  listeners.clear();
}

export function isSessionResolved(): boolean {
  return resolved;
}

/** Assina o aviso; retorna a função para cancelar a assinatura. */
export function onSessionResolved(listener: () => void): () => void {
  if (resolved) {
    listener();
    return () => undefined;
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
