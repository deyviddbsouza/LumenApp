import React, { useEffect, useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { ModalPortal } from './ModalPortal';
import { useModalA11y } from './useModalA11y';
import { categoryColorStyle, categoryIcon } from './categoryIcons';
import { normalizeSearchText } from '../utils/transactionsList';
import type { CustomCategory } from '../types/lumen';

interface CategoryPickerSheetProps {
  open: boolean;
  /** Categorias do tipo atual (receita/despesa), personalizadas inclusas. */
  categories: string[];
  customCategories?: CustomCategory[];
  selected: string;
  onSelect: (category: string) => void;
  onClose: () => void;
}

/**
 * Folha inferior para escolher a categoria do lançamento: busca sem
 * acento + lista com ícone, nome inteiro e check no selecionado.
 * Alvos ≥44px; Esc/foco/armadilha de Tab vêm do useModalA11y (a folha
 * empilha sobre o modal de lançamento e o Esc fecha só ela).
 */
export const CategoryPickerSheet: React.FC<CategoryPickerSheetProps> = ({
  open,
  categories,
  customCategories,
  selected,
  onSelect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const dialogRef = useModalA11y<HTMLDivElement>(open, onClose);

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const visible = useMemo(() => {
    const needle = normalizeSearchText(query);
    if (!needle) return categories;
    return categories.filter((cat) =>
      normalizeSearchText(cat).includes(needle)
    );
  }, [categories, query]);

  if (!open) return null;

  return (
    <ModalPortal>
      <div
        className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="category-sheet-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          ref={dialogRef}
          className="w-full min-w-0 max-w-lg animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet max-h-[92dvh] overflow-y-auto overflow-x-hidden"
        >
          <div className="lumen-modal-handle sm:hidden h-1.5 w-12 rounded-full bg-surface-strong" aria-hidden="true" />
          <div className="lumen-modal-header flex items-center justify-between">
            <h2
              id="category-sheet-title"
              className="font-display text-base sm:text-lg font-bold text-ink"
            >
              Categoria
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-ink-faint hover:text-ink-hover hover:bg-surface-subtle-hover cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="lumen-modal-scroll space-y-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint"
                aria-hidden="true"
              />
              <input
                type="search"
                data-autofocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar categoria"
                aria-label="Buscar categoria"
                className="w-full rounded-card border border-border bg-surface-subtle py-3 pl-10 pr-4 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </div>

            {visible.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-muted">
                Nenhuma categoria encontrada para “{query.trim()}”.
              </p>
            ) : (
              <ul
                role="listbox"
                aria-label="Categorias"
                className="space-y-1"
                onKeyDown={(event) => {
                  // Listbox (APG): um único Tab stop, setas/Home/End
                  // movem entre as opções.
                  const options = Array.from(
                    event.currentTarget.querySelectorAll<HTMLElement>(
                      '[role="option"]'
                    )
                  );
                  const index = options.indexOf(
                    document.activeElement as HTMLElement
                  );
                  if (index < 0) return;
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    options[(index + 1) % options.length]?.focus();
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    options[
                      (index - 1 + options.length) % options.length
                    ]?.focus();
                  } else if (event.key === 'Home') {
                    event.preventDefault();
                    options[0]?.focus();
                  } else if (event.key === 'End') {
                    event.preventDefault();
                    options[options.length - 1]?.focus();
                  }
                }}
              >
                {visible.map((cat, index) => {
                  const CatIcon = categoryIcon(cat, customCategories);
                  const isSelected = cat === selected;
                  return (
                    <li key={cat}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        tabIndex={
                          isSelected ||
                          (index === 0 && !visible.includes(selected))
                            ? 0
                            : -1
                        }
                        onClick={() => {
                          onSelect(cat);
                          onClose();
                        }}
                        className={`flex min-h-[48px] w-full items-center gap-3 rounded-card px-3.5 py-2.5 text-left text-sm font-semibold transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-surface-muted text-ink'
                            : 'text-ink-secondary hover:bg-surface-subtle-hover hover:text-ink-hover'
                        }`}
                      >
                        <span
                          className="lumen-cat-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                          style={categoryColorStyle(cat)}
                        >
                          <CatIcon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1 whitespace-normal break-words">
                          {cat}
                        </span>
                        {isSelected && (
                          <Check
                            className="h-5 w-5 shrink-0 text-accent-text"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
