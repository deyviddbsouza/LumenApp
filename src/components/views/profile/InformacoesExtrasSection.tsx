import React from 'react';
import {
  Check,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  formatCustomFieldValueLive,
  getCustomFieldPlaceholder,
} from '../../../utils/formatters';
import type { ProfileForm } from './useProfileForm';

const SUGGESTED_CUSTOM_LABELS = [
  'Chave PIX',
  'CPF / CNPJ',
  'Banco principal',
  'Contato de emergência',
  'Objetivo anual',
];

interface InformacoesExtrasSectionProps {
  form: ProfileForm;
}

export const InformacoesExtrasSection: React.FC<InformacoesExtrasSectionProps> = ({ form }) => {
  const {
    customFields,
    newFieldLabel,
    setNewFieldLabel,
    newFieldValue,
    setNewFieldValue,
    editingFieldId,
    setEditingFieldId,
    savingCustomField,
    editFieldLabel,
    setEditFieldLabel,
    editFieldValue,
    setEditFieldValue,
    handleAddCustomField,
    handleSaveEditedCustomField,
    handleDeleteCustomField,
  } = form;
  return (
    <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg flex flex-col justify-between gap-4 sm:gap-5">
      <div className="space-y-4">
        <div className="pb-3.5 sm:pb-4 border-b border-border-subtle">
          <h3 className="text-[15px] font-bold text-ink-secondary">
            Informações Extras do Perfil
          </h3>
          <p className="text-xs text-ink-muted">
            Adicione, edite ou apague dados livres como Chave PIX, agência ou referências
          </p>
        </div>

        {/* Quick suggestions */}
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED_CUSTOM_LABELS.map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                setNewFieldLabel(label);
                setNewFieldValue((prev) =>
                  formatCustomFieldValueLive(label, prev)
                );
              }}
              className="rounded-md border border-border bg-surface-subtle hover:border-border-ink hover:text-ink-hover px-2.5 py-1 text-xs font-medium text-ink-muted transition-colors cursor-pointer"
            >
              + {label}
            </button>
          ))}
        </div>

        {/* Add new custom info */}
        <form
          onSubmit={handleAddCustomField}
          className="rounded-panel bg-surface-subtle p-3.5 space-y-2.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={newFieldLabel}
              onChange={(e) => setNewFieldLabel(e.target.value)}
              onBlur={() => setNewFieldLabel((prev) => prev.trim())}
              placeholder="Título (ex: Chave PIX)"
              aria-label="Título da nova informação"
              className="rounded-card border border-border bg-card px-4 py-3 text-xs text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 focus:ring-ring-soft"
            />
            <input
              type="text"
              value={newFieldValue}
              onChange={(e) =>
                setNewFieldValue(
                  formatCustomFieldValueLive(newFieldLabel, e.target.value)
                )
              }
              placeholder={getCustomFieldPlaceholder(newFieldLabel)}
              aria-label="Valor da nova informação"
              className="rounded-card border border-border bg-card px-4 py-3 text-xs text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 focus:ring-ring-soft"
            />
          </div>
          <button
            type="submit"
            disabled={savingCustomField || !newFieldLabel.trim() || !newFieldValue.trim()}
            className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-accent hover:bg-accent-hover disabled:bg-surface-strong-disabled disabled:text-ink-disabled py-2 text-xs font-bold text-on-accent transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Adicionar informação ao perfil</span>
          </button>
        </form>

        {/* Saved custom items list */}
        {customFields.length === 0 ? (
          <div className="py-8 text-center rounded-control border border-dashed border-border">
            <p className="text-xs font-medium text-ink-muted">
              Nenhuma informação extra adicionada ainda.
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              Use os campos acima para registrar informações úteis do seu perfil.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {customFields.map((item) => {
              const isEditing = editingFieldId === item.id;
              return (
                <div
                  key={item.id}
                  className="rounded-control border border-border bg-card p-3"
                >
                  {isEditing ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={editFieldLabel}
                          onChange={(e) => setEditFieldLabel(e.target.value)}
                          className="rounded-chip border border-border bg-card px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-ring-soft"
                        />
                        <input
                          type="text"
                          value={editFieldValue}
                          onChange={(e) =>
                            setEditFieldValue(
                              formatCustomFieldValueLive(
                                editFieldLabel,
                                e.target.value
                              )
                            )
                          }
                          placeholder={getCustomFieldPlaceholder(editFieldLabel)}
                          className="rounded-chip border border-border bg-card px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-ring-soft"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingFieldId(null)}
                          className="px-2.5 py-1 text-xs text-ink-muted hover:text-ink-hover cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEditedCustomField(item.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-primary hover:bg-primary-hover px-3 py-1 text-xs font-semibold text-on-solid cursor-pointer"
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>Salvar</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted break-words">
                          {item.label}
                        </p>
                        <p className="text-sm font-medium text-ink [overflow-wrap:anywhere]">
                          {item.value}
                        </p>
                      </div>
                      <div className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFieldId(item.id);
                            setEditFieldLabel(item.label);
                            setEditFieldValue(item.value);
                          }}
                          aria-label={`Editar ${item.label}`}
                          className="min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-md text-ink-faint hover:text-ink-hover hover:bg-surface-muted-hover cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomField(item.id)}
                          aria-label={`Apagar ${item.label}`}
                          className="min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-md text-ink-faint hover:text-expense-text-hover hover:bg-expense-tint-hover cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
