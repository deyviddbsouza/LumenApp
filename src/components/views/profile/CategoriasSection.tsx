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
import { CATEGORY_ICON_BY_KEY, categoryIcon } from '../../categoryIcons';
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
    <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 sm:pb-4 border-b border-[#F1F5F9]">
        <div>
          <h3 className="text-[15px] font-bold text-[#334155]">Categorias</h3>
          <p className="text-xs text-[#475569]">
            Suas categorias, do seu jeito — aparecem em lançamentos,
            planejamento, filtros e importação
          </p>
        </div>
        {!categoryFormOpen && (
          <button
            type="button"
            onClick={openNewCategory}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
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
          className="rounded-2xl border border-[#F1F5F9] bg-[#F8FAFC] p-4 space-y-4"
        >
          <h4 className="text-sm font-bold text-[#0F172A]">
            {editingCategory ? 'Editar categoria' : 'Nova categoria'}
          </h4>
          <div>
            <label
              htmlFor="cat-name"
              className="block text-xs font-semibold text-[#1E293B] mb-1.5"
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
              className="w-full rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-amber-700/30 focus:border-amber-700"
            />
          </div>
          <div>
            <span className="block text-xs font-semibold text-[#1E293B] mb-1.5">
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
                      ? 'bg-slate-950 text-white'
                      : 'bg-white text-[#475569] border border-[#E2E8F0]'
                  } ${editingCategory ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {editingCategory && (
              <p className="mt-1.5 text-xs text-[#475569]">
                O tipo não muda na edição, para não bagunçar os lançamentos
                que já usam esta categoria.
              </p>
            )}
          </div>
          <div>
            <span className="block text-xs font-semibold text-[#1E293B] mb-1.5">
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
                        ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-700'
                        : 'bg-amber-50 text-amber-600 hover:bg-amber-100'
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>
          {categoryError && (
            <p className="text-xs font-medium text-rose-700" role="alert">
              {categoryError}
            </p>
          )}
          <div className="flex flex-wrap gap-2.5">
            <button
              type="submit"
              disabled={savingCategory}
              className="min-h-[42px] rounded-full bg-slate-950 hover:bg-slate-800 disabled:opacity-50 px-5 py-2.5 text-sm font-bold text-white cursor-pointer"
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
              className="min-h-[42px] rounded-full border border-[#E2E8F0] bg-white px-5 py-2.5 text-sm font-semibold text-[#475569] hover:bg-[#F8FAFC] cursor-pointer"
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
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#475569]">
            {group.title}
          </h4>
          <ul className="divide-y divide-[#F1F5F9]">
            {state.categories
              .filter((c) => c.kind === group.kind)
              .map((category) => {
                const Icon = categoryIcon(category.name, state.categories);
                return (
                  <li key={category.id} className="flex items-center gap-3 py-2.5">
                    <span className="h-10 w-10 shrink-0 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-[#0F172A] break-words">
                        {category.name}
                      </span>
                      <span
                        className={`block text-xs ${
                          group.kind === 'income'
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {group.kind === 'income' ? 'receita' : 'despesa'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditCategory(category)}
                      aria-label={`Editar categoria ${category.name}`}
                      className="min-h-[40px] shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCategory(category)}
                      aria-label={`Excluir categoria ${category.name}`}
                      className="min-h-[40px] min-w-[40px] shrink-0 inline-flex items-center justify-center rounded-full text-[#64748B] hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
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
                  <span className="h-10 w-10 shrink-0 rounded-full bg-[#F1F5F9] text-[#64748B] flex items-center justify-center">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-[#334155] break-words">
                      {name}
                    </span>
                    <span className="block text-xs text-[#475569]">padrão do app</span>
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
