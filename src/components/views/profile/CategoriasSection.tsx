import React from 'react';
import {
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../../../utils/formatters';
import {
  CATEGORY_ICON_KEYS,
  CATEGORY_ICON_LABELS,
} from '../../../utils/categories';
import { CATEGORY_ICON_BY_KEY, categoryColorStyle, categoryIcon } from '../../categoryIcons';
import type { LumenState } from '../../../data/lumenRepository';
import type { ProfileViewProps } from './profileTypes';
import type { CategoryKind } from '../../../types/lumen';
import type { ProfileForm } from './useProfileForm';

interface CategoriasSectionProps {
  form: ProfileForm;
  state: LumenState;
  onDeleteCategory: ProfileViewProps['onDeleteCategory'];
}

export const CategoriasSection: React.FC<CategoriasSectionProps> = ({ form, state, onDeleteCategory }) => {
  const {
    categoryFormOpen,
    setCategoryFormOpen,
    editingCategory,
    setEditingCategory,
    categoryName,
    setCategoryName,
    categoryKind,
    setCategoryKind,
    categoryIconKey,
    setCategoryIconKey,
    categoryError,
    setCategoryError,
    savingCategory,
    openNewCategory,
    openEditCategory,
    handleSaveCategory,
  } = form;
  return (
    <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 sm:pb-4 border-b border-border-subtle">
        <div>
          <h3 className="text-[15px] font-bold text-ink-secondary">Categorias</h3>
          <p className="text-xs text-ink-muted">
            Suas categorias, do seu jeito — aparecem em lançamentos,
            planejamento, filtros e importação
          </p>
        </div>
        {!categoryFormOpen && (
          <button
            type="button"
            onClick={openNewCategory}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-accent hover:bg-accent-hover px-3.5 py-2 text-xs font-bold text-on-accent transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Nova
          </button>
        )}
      </div>

      {categoryFormOpen && (
        <form
          onSubmit={handleSaveCategory}
          noValidate
          className="rounded-card border border-border-subtle bg-surface-subtle p-4 space-y-4"
        >
          <h4 className="text-sm font-bold text-ink">
            {editingCategory ? 'Editar categoria' : 'Nova categoria'}
          </h4>
          <div>
            <label
              htmlFor="cat-name"
              className="block text-xs font-semibold text-ink-strong mb-1.5"
            >
              Nome
            </label>
            <input
              id="cat-name"
              type="text"
              value={categoryName}
              maxLength={40}
              onChange={(e) => setCategoryName(e.target.value)}
              placeholder="Ex: Academia"
              className="w-full rounded-card border border-border bg-card px-4 py-3 text-sm text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 focus:ring-accent-ring-soft focus:border-accent-border"
            />
          </div>
          <div>
            <span className="block text-xs font-semibold text-ink-strong mb-1.5">
              Tipo
            </span>
            <div className="flex gap-2" role="group" aria-label="Tipo da categoria">
              {(
                [
                  { kind: 'expense' as CategoryKind, label: 'Despesa' },
                  { kind: 'income' as CategoryKind, label: 'Receita' },
                ]
              ).map((option) => (
                <button
                  key={option.kind}
                  type="button"
                  disabled={Boolean(editingCategory)}
                  aria-pressed={categoryKind === option.kind}
                  onClick={() => setCategoryKind(option.kind)}
                  className={`min-h-[38px] rounded-full px-4 py-2 text-xs font-bold transition-colors ${
                    categoryKind === option.kind
                      ? 'bg-primary-max text-on-solid'
                      : 'bg-card text-ink-muted border border-border'
                  } ${editingCategory ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {editingCategory && (
              <p className="mt-1.5 text-xs text-ink-muted">
                O tipo não muda na edição, para não bagunçar os lançamentos
                que já usam esta categoria.
              </p>
            )}
          </div>
          <div>
            <span className="block text-xs font-semibold text-ink-strong mb-1.5">
              Ícone
            </span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Ícone da categoria">
              {CATEGORY_ICON_KEYS.map((key) => {
                const Icon = CATEGORY_ICON_BY_KEY[key];
                const selected = categoryIconKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    title={CATEGORY_ICON_LABELS[key]}
                    aria-label={`Ícone ${CATEGORY_ICON_LABELS[key]}`}
                    aria-pressed={selected}
                    onClick={() => setCategoryIconKey(key)}
                    className={`h-11 w-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      selected
                        ? 'bg-accent text-on-accent ring-2 ring-accent-ring'
                        : 'bg-accent-tint text-accent-text-strong hover:bg-accent-tint-strong'
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>
          {categoryError && (
            <p className="text-xs font-medium text-danger-text" role="alert">
              {categoryError}
            </p>
          )}
          <div className="flex flex-wrap gap-2.5">
            <button
              type="submit"
              disabled={savingCategory}
              className="min-h-[42px] rounded-full bg-primary-max hover:bg-primary-soft-hover disabled:opacity-50 px-5 py-2.5 text-sm font-bold text-on-solid cursor-pointer"
            >
              {savingCategory ? 'Salvando...' : 'Salvar'}
            </button>
            <button
              type="button"
              onClick={() => {
                setCategoryFormOpen(false);
                setEditingCategory(null);
                setCategoryError(null);
              }}
              className="min-h-[42px] rounded-full border border-border bg-card px-5 py-2.5 text-sm font-semibold text-ink-muted hover:bg-surface-subtle-hover cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {(
        [
          { kind: 'expense' as CategoryKind, title: 'Despesas', defaults: EXPENSE_CATEGORIES },
          { kind: 'income' as CategoryKind, title: 'Receitas', defaults: INCOME_CATEGORIES },
        ]
      ).map((group) => (
        <div key={group.kind} className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
            {group.title}
          </h4>
          <ul className="divide-y divide-border-subtle">
            {state.categories
              .filter((c) => c.kind === group.kind)
              .map((category) => {
                const Icon = categoryIcon(category.name, state.categories);
                return (
                  <li key={category.id} className="flex items-center gap-3 py-2.5">
                    <span className="lumen-cat-icon h-10 w-10 shrink-0 rounded-full flex items-center justify-center" style={categoryColorStyle(category.name)}>
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-ink break-words">
                        {category.name}
                      </span>
                      <span
                        className={`block text-xs ${
                          group.kind === 'income'
                            ? 'text-income-text'
                            : 'text-expense-text'
                        }`}
                      >
                        {group.kind === 'income' ? 'receita' : 'despesa'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditCategory(category)}
                      aria-label={`Editar categoria ${category.name}`}
                      className="min-h-[40px] shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold text-ink-muted hover:bg-surface-subtle-hover hover:text-ink-hover cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCategory(category)}
                      aria-label={`Excluir categoria ${category.name}`}
                      className="min-h-[40px] min-w-[40px] shrink-0 inline-flex items-center justify-center rounded-full text-ink-faint hover:bg-danger-tint-hover hover:text-danger-text-hover cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            {group.defaults.map((name) => {
              const Icon = categoryIcon(name, state.categories);
              return (
                <li key={name} className="flex items-center gap-3 py-2.5">
                  <span className="lumen-cat-icon h-10 w-10 shrink-0 rounded-full flex items-center justify-center" style={categoryColorStyle(name)}>
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink-secondary break-words">
                      {name}
                    </span>
                    <span className="block text-xs text-ink-muted">padrão do app</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
};
