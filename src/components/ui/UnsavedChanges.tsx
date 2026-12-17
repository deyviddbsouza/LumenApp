import React, { useCallback, useEffect, useState } from 'react';
import { ConfirmDialog } from '../ConfirmDialog';

/**
 * Guarda de alterações não salvas, compartilhada pelo Perfil e pelos
 * modais de formulário:
 * - indicador discreto perto do botão salvar quando há digitação
 *   pendente;
 * - confirmação "Descartar alterações não salvas?" (ConfirmDialog em
 *   tom de aviso) ao sair/fechar com formulário sujo — limpo sai
 *   direto, sem atrapalhar o fluxo rápido;
 * - beforeunload do navegador enquanto houver formulário sujo aberto
 *   (fechar/recarregar a aba no desktop pede confirmação do próprio
 *   navegador).
 */

/** Avisa o navegador (beforeunload) enquanto `active` for true. */
export function useBeforeUnloadGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Navegadores antigos exigem returnValue para mostrar o aviso;
      // o texto exibido é sempre o padrão do navegador.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [active]);
}

/**
 * Indicador discreto de digitação pendente: ponto âmbar + texto (não
 * depende só de cor). Renderiza nada quando limpo, para o layout do
 * rodapé não mudar sem necessidade.
 */
export const UnsavedIndicator: React.FC<{
  show: boolean;
  className?: string;
}> = ({ show, className = '' }) => {
  if (!show) return null;
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-1.5 text-xs font-semibold text-accent-text-strong ${className}`}
    >
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 rounded-full bg-accent-strong"
      />
      Alterações não salvas
    </span>
  );
};

interface DiscardChangesDialogProps {
  open: boolean;
  /** Volta para o formulário com tudo digitado (Cancelar, X, Escape). */
  onContinue: () => void;
  /** Descarta o digitado e segue a saída/fechamento pedido. */
  onDiscard: () => void;
}

/**
 * Confirmação de descarte reusando o ConfirmDialog (foco preso,
 * Escape/X = continuar editando, foco inicial no botão seguro).
 */
export const DiscardChangesDialog: React.FC<DiscardChangesDialogProps> = ({
  open,
  onContinue,
  onDiscard,
}) => (
  <ConfirmDialog
    request={
      open
        ? {
            title: 'Descartar alterações não salvas?',
            description:
              'Você digitou alterações que ainda não foram salvas. Se sair agora, elas serão perdidas.',
            confirmLabel: 'Descartar',
            cancelLabel: 'Continuar editando',
            tone: 'warning',
            onConfirm: onDiscard,
          }
        : null
    }
    onCancel={onContinue}
    onClose={onContinue}
  />
);

interface DiscardGuard {
  /** true enquanto a confirmação de descarte está aberta. */
  confirmOpen: boolean;
  /** Fecha direto se limpo; se sujo, pede confirmação antes. */
  requestClose: () => void;
  /** "Continuar editando": fecha só a confirmação, digitado intacto. */
  continueEditing: () => void;
  /** "Descartar": fecha a confirmação e o formulário. */
  discardAndClose: () => void;
}

/**
 * Guarda de fechamento para modal de formulário: X, Cancelar e
 * Escape passam por requestClose; salvar continua chamando o onClose
 * direto (sem confirmação). Também liga o beforeunload enquanto o
 * modal aberto estiver sujo.
 */
export function useDiscardGuard({
  active,
  dirty,
  onClose,
}: {
  active: boolean;
  dirty: boolean;
  onClose: () => void;
}): DiscardGuard {
  const [confirmOpen, setConfirmOpen] = useState(false);

  useBeforeUnloadGuard(active && dirty);

  // Modal fechado (salvou, descartou, trocou de item): a confirmação
  // não pode reaparecer na próxima abertura.
  useEffect(() => {
    if (!active) setConfirmOpen(false);
  }, [active]);

  const requestClose = useCallback(() => {
    if (dirty) {
      setConfirmOpen(true);
    } else {
      onClose();
    }
  }, [dirty, onClose]);

  const continueEditing = useCallback(() => setConfirmOpen(false), []);

  const discardAndClose = useCallback(() => {
    setConfirmOpen(false);
    onClose();
  }, [onClose]);

  return { confirmOpen, requestClose, continueEditing, discardAndClose };
}
