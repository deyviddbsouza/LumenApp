import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  CreditCard,
  Plus,
} from 'lucide-react';
import { Button } from './ui/Button';
import { ModalPortal } from './ModalPortal';
import { registerHistoryLayer } from '../utils/historyNavigation';

export type NewTransactionMode = 'expense' | 'income' | 'card' | 'transfer';

// Menu leque (speed dial) do botão central + da barra inferior:
// tocar no + escurece a tela, o + gira e vira X, e as 4 opções
// surgem em leque acima dele. Cada opção abre o modal de lançamento
// já no modo certo (mesmos modos que o modal já suporta).
// O botão vive em portal fixo no centro inferior (a coluna central
// da grade da barra é exatamente o centro da tela): assim ele fica
// acima do backdrop quando o leque abre, sem sair do lugar. Na
// barra fica só um espaço reservado do mesmo tamanho.
const OPTIONS: Array<{
  mode: NewTransactionMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  iconClass: string;
  // Deslocamento final no leque, relativo ao centro do botão +.
  x: number;
  y: number;
}> = [
  {
    mode: 'income',
    label: 'Receita',
    icon: ArrowDownToLine,
    iconClass: 'text-income-text',
    x: -126,
    y: -72,
  },
  {
    mode: 'card',
    label: 'Despesa cartão',
    icon: CreditCard,
    iconClass: 'text-expense-text',
    x: -44,
    y: -122,
  },
  {
    mode: 'transfer',
    label: 'Transferência',
    icon: ArrowLeftRight,
    iconClass: 'text-accent-text',
    x: 44,
    y: -122,
  },
  {
    mode: 'expense',
    label: 'Despesa',
    icon: ArrowUpFromLine,
    iconClass: 'text-expense-text',
    x: 126,
    y: -72,
  },
];

export const SpeedDial: React.FC<{
  onSelect: (mode: NewTransactionMode) => void;
}> = ({ onSelect }) => {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) toggleRef.current?.focus();
  };

  // Voltar do navegador/Android fecha o leque em vez de sair do app.
  useEffect(() => {
    if (!open) return;
    const layer = registerHistoryLayer(() => close());
    return () => layer.unregister();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Esc fecha e devolve o foco ao +; Tab fica preso entre as
  // opções e o botão de fechar enquanto o leque está aberto.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = Array.from(
        menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
          []
      );
      const focusables = [...items, toggleRef.current].filter(
        (el): el is HTMLElement => el !== null
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  const choose = (mode: NewTransactionMode) => {
    setOpen(false);
    onSelect(mode);
  };

  return (
    <>
      {/* Espaço reservado na barra, do tamanho do botão. */}
      <div className="-mt-7 h-14 w-14" aria-hidden="true" />
      <ModalPortal>
        {open && (
          <>
            <div
              className="animate-backdrop-in fixed inset-0 z-40 bg-scrim-50 lg:hidden"
              onClick={() => close()}
              aria-hidden="true"
              data-testid="speed-dial-backdrop"
            />
            <div
              ref={menuRef}
              role="menu"
              aria-label="Novo lançamento"
              className="pointer-events-none fixed inset-x-0 z-40 lg:hidden"
              style={{
                bottom: 'calc(env(safe-area-inset-bottom) + 3.375rem)',
              }}
            >
              <div className="relative mx-auto h-0 w-0">
                {OPTIONS.map((option, index) => {
                  const Icon = option.icon;
                  return (
                    <button
                      key={option.mode}
                      type="button"
                      role="menuitem"
                      onClick={() => choose(option.mode)}
                      className="lumen-speed-dial-item pointer-events-auto absolute flex min-h-[44px] w-[76px] flex-col items-center gap-1.5 cursor-pointer"
                      style={
                        {
                          left: option.x - 38,
                          bottom: -option.y - 28,
                          animationDelay: `${index * 30}ms`,
                          '--dial-x': `${-option.x}px`,
                          '--dial-y': `${option.y}px`,
                        } as React.CSSProperties
                      }
                    >
                      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-card shadow-float">
                        <Icon
                          className={`h-6 w-6 ${option.iconClass}`}
                          aria-hidden="true"
                        />
                      </span>
                      <span className="text-center text-xs font-semibold leading-tight text-on-solid break-words [text-shadow:0_1px_8px_rgb(2_6_23/0.55)]">
                        {option.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
        <Button
          ref={toggleRef}
          type="button"
          onClick={() => (open ? close() : setOpen(true))}
          aria-label={
            open ? 'Fechar menu de novo lançamento' : 'Novo lançamento'
          }
          aria-haspopup="menu"
          aria-expanded={open}
          className="fixed left-1/2 z-50 flex h-14 w-14 -translate-x-1/2 shadow-float shadow-accent-strong/30 active:scale-95 transition-transform lg:hidden"
          style={{ bottom: 'calc(env(safe-area-inset-bottom) + 1.875rem)' }}
        >
          <Plus
            className={`h-7 w-7 transition-transform duration-200 ${
              open ? 'rotate-45' : ''
            }`}
            aria-hidden="true"
          />
        </Button>
      </ModalPortal>
    </>
  );
};
