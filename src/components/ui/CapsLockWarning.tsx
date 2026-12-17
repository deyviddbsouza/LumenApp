import React, { useCallback, useState } from 'react';
import { ArrowBigUp } from 'lucide-react';

/*
 * Aviso de Caps Lock para campos de senha (teclado físico).
 *
 * A detecção usa getModifierState('CapsLock') no keydown/keyup do
 * próprio campo: no celular (teclado virtual) o evento simplesmente
 * nunca traz o modificador, então o aviso nunca aparece — sem
 * detecção de plataforma. O aviso é só um aviso: não bloqueia o
 * envio, some ao desligar o Caps Lock e ao sair do campo (blur).
 *
 * Uso:
 *   const caps = useCapsLockWarning('auth-password');
 *   <input
 *     onKeyDown={caps.onKeyDown}
 *     onKeyUp={caps.onKeyUp}
 *     onBlur={caps.onBlur}
 *     aria-describedby={joinDescribedBy(
 *       erro ? 'auth-password-error' : null,
 *       caps.describedById,
 *     )}
 *   />
 *   <CapsLockWarning id={caps.warningId} active={caps.capsLockOn} />
 *
 * Quando o campo já tem onKeyDown/onBlur próprios, compor chamando
 * os dois handlers (o do Caps Lock só lê o modificador).
 */

/** Junta ids de aria-describedby ignorando os ausentes. */
export const joinDescribedBy = (
  ...ids: Array<string | null | undefined | false>
): string | undefined => ids.filter(Boolean).join(' ') || undefined;

export interface CapsLockWarningState {
  capsLockOn: boolean;
  /** Id do aviso: "<campo>-caps-lock". */
  warningId: string;
  /** warningId só quando o aviso está visível (para aria-describedby). */
  describedById: string | undefined;
  onKeyDown: (event: React.KeyboardEvent) => void;
  onKeyUp: (event: React.KeyboardEvent) => void;
  onBlur: () => void;
}

export function useCapsLockWarning(inputId: string): CapsLockWarningState {
  const [capsLockOn, setCapsLockOn] = useState(false);
  const warningId = `${inputId}-caps-lock`;

  const update = useCallback((event: React.KeyboardEvent) => {
    if (typeof event.getModifierState === 'function') {
      setCapsLockOn(event.getModifierState('CapsLock'));
    }
  }, []);

  const clear = useCallback(() => setCapsLockOn(false), []);

  return {
    capsLockOn,
    warningId,
    describedById: capsLockOn ? warningId : undefined,
    onKeyDown: update,
    onKeyUp: update,
    onBlur: clear,
  };
}

/**
 * Aviso discreto sob o campo, na identidade do app (âmbar de texto
 * com contraste ≥4,5:1 nos dois temas). role="status" anuncia sem
 * interromper; quem navega pelo campo ouve pelo aria-describedby.
 */
export const CapsLockWarning: React.FC<{
  id: string;
  active: boolean;
}> = ({ id, active }) =>
  active ? (
    <p
      id={id}
      role="status"
      className="mt-2 flex items-start gap-1.5 text-xs font-medium text-accent-text-strong"
    >
      <ArrowBigUp className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Caps Lock ativado</span>
    </p>
  ) : null;
