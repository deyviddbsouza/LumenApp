import { Button, Chip, IconButton } from '../../ui/Button';
import { UnsavedIndicator } from '../../ui/UnsavedChanges';
import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  formatCustomFieldValueLive,
  getCustomFieldPlaceholder,
} from '../../../utils/formatters';
import { maskCustomFieldValue } from '../../../utils/customFieldPrivacy';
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

/** Copia sem revelar o valor na tela; fallback p/ navegador sem Clipboard API. */
async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    if (!document.execCommand('copy')) {
      throw new Error('copy failed');
    }
  } finally {
    textarea.remove();
  }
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
    customFieldError,
    setCustomFieldError,
    handleAddCustomField,
    handleSaveEditedCustomField,
    handleDeleteCustomField,
  } = form;

  // Valores nascem mascarados; mostrar é por campo e volta a mascarar
  // ao salvar a edição ou apagar o item.
  const [visibleFieldIds, setVisibleFieldIds] = useState<Set<string>>(
    () => new Set()
  );
  const [copiedFieldId, setCopiedFieldId] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    []
  );

  const toggleVisible = (fieldId: string) => {
    setVisibleFieldIds((prev) => {
      const next = new Set(prev);
      if (next.has(fieldId)) {
        next.delete(fieldId);
      } else {
        next.add(fieldId);
      }
      return next;
    });
  };

  const hideField = (fieldId: string) => {
    setVisibleFieldIds((prev) => {
      if (!prev.has(fieldId)) return prev;
      const next = new Set(prev);
      next.delete(fieldId);
      return next;
    });
  };

  const handleCopy = async (item: { id: string; label: string; value: string }) => {
    try {
      await copyTextToClipboard(item.value);
      setCopiedFieldId(item.id);
      setCopyFeedback({ type: 'ok', text: `Copiado: ${item.label}.` });
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedFieldId(null);
        setCopyFeedback(null);
      }, 2500);
    } catch {
      setCopiedFieldId(null);
      setCopyFeedback({
        type: 'err',
        text: `Não foi possível copiar ${item.label}. Mostre o valor e copie manualmente.`,
      });
    }
  };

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

        {/* Aviso de privacidade: dado fica na conta, mascarado na tela */}
        <div className="flex items-start gap-2.5 rounded-card border border-accent-border-soft bg-accent-tint-soft p-3.5">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-accent-text-strong"
            aria-hidden="true"
          />
          <p className="text-xs leading-relaxed text-ink-secondary">
            Estes dados ficam <strong>guardados na sua conta</strong> e
            aparecem mascarados. Mostre ou copie só quando precisar — e
            evite guardar senhas aqui.
          </p>
        </div>

        {/* Quick suggestions */}
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED_CUSTOM_LABELS.map((label) => (
            <Chip
              key={label}
              tone="outline"
              type="button"
              onClick={() => {
                setCustomFieldError(null);
                setNewFieldLabel(label);
                setNewFieldValue((prev) =>
                  formatCustomFieldValueLive(label, prev)
                );
              }}
            >
              + {label}
            </Chip>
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
              enterKeyHint="next"
              value={newFieldLabel}
              onChange={(e) => {
                setCustomFieldError(null);
                setNewFieldLabel(e.target.value);
              }}
              onBlur={() => setNewFieldLabel((prev) => prev.trim())}
              placeholder="Título (ex: Chave PIX)"
              aria-label="Título da nova informação"
              className="min-h-[44px] rounded-card border border-border bg-card px-4 py-3 text-xs text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 focus:ring-ring-soft"
            />
            <input
              type="text"
              enterKeyHint="done"
              value={newFieldValue}
              onChange={(e) => {
                setCustomFieldError(null);
                setNewFieldValue(
                  formatCustomFieldValueLive(newFieldLabel, e.target.value)
                );
              }}
              placeholder={getCustomFieldPlaceholder(newFieldLabel)}
              aria-label="Valor da nova informação"
              className="min-h-[44px] rounded-card border border-border bg-card px-4 py-3 text-xs text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 focus:ring-ring-soft"
            />
          </div>
          <UnsavedIndicator
            show={newFieldLabel.trim() !== '' || newFieldValue.trim() !== ''}
          />
          <Button
            type="submit"
            disabled={savingCustomField || !newFieldLabel.trim() || !newFieldValue.trim()}
            className="w-full disabled:bg-surface-strong-disabled disabled:text-ink-disabled"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Adicionar informação ao perfil</span>
          </Button>
        </form>

        {customFieldError && (
          <p
            role="alert"
            className="rounded-card border border-danger-border bg-danger-tint px-3.5 py-3 text-xs font-medium text-danger-text-strong"
          >
            {customFieldError}
          </p>
        )}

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
          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            {customFields.map((item) => {
              const isEditing = editingFieldId === item.id;
              const isVisible = visibleFieldIds.has(item.id);
              const isCopied = copiedFieldId === item.id;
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
                          enterKeyHint="next"
                          value={editFieldLabel}
                          onChange={(e) => {
                            setCustomFieldError(null);
                            setEditFieldLabel(e.target.value);
                          }}
                          aria-label={`Título de ${item.label}`}
                          className="min-h-[44px] rounded-chip border border-border bg-card px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-ring-soft"
                        />
                        <input
                          type="text"
                          enterKeyHint="done"
                          value={editFieldValue}
                          onChange={(e) => {
                            setCustomFieldError(null);
                            setEditFieldValue(
                              formatCustomFieldValueLive(
                                editFieldLabel,
                                e.target.value
                              )
                            );
                          }}
                          placeholder={getCustomFieldPlaceholder(editFieldLabel)}
                          aria-label={`Valor de ${item.label}`}
                          className="min-h-[44px] rounded-chip border border-border bg-card px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-ring-soft"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <UnsavedIndicator
                          show={
                            editFieldLabel !== item.label ||
                            editFieldValue !== item.value
                          }
                          className="mr-auto"
                        />
                        <Button
                          variant="secondary"
                          type="button"
                          onClick={() => setEditingFieldId(null)}
                        >
                          Cancelar
                        </Button>
                        <Button variant="solid"
                          type="button"
                          onClick={() => {
                            hideField(item.id);
                            void handleSaveEditedCustomField(item.id);
                          }}
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>Salvar</span>
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted break-words">
                          {item.label}
                        </p>
                        <p
                          aria-label={
                            isVisible
                              ? undefined
                              : `${item.label}: valor oculto`
                          }
                          className="text-sm font-medium text-ink [overflow-wrap:anywhere]"
                        >
                          {isVisible
                            ? item.value
                            : maskCustomFieldValue(item.label, item.value)}
                        </p>
                      </div>
                      <div className="inline-flex items-center gap-1 self-end shrink-0 sm:self-auto">
                        <IconButton shape="rounded"
                          type="button"
                          onClick={() => toggleVisible(item.id)}
                          aria-pressed={isVisible}
                          aria-label={
                            isVisible
                              ? `Ocultar ${item.label}`
                              : `Mostrar ${item.label}`
                          }
                          className="text-ink-faint hover:text-ink-hover hover:bg-surface-muted-hover"
                        >
                          {isVisible ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </IconButton>
                        <IconButton shape="rounded"
                          type="button"
                          onClick={() => void handleCopy(item)}
                          aria-label={`Copiar ${item.label}`}
                          className={
                            isCopied
                              ? 'text-success-text-strong hover:bg-surface-muted-hover'
                              : 'text-ink-faint hover:text-ink-hover hover:bg-surface-muted-hover'
                          }
                        >
                          {isCopied ? (
                            <Check className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Copy className="h-4 w-4" aria-hidden="true" />
                          )}
                        </IconButton>
                        <IconButton shape="rounded"
                          type="button"
                          onClick={() => {
                            setCustomFieldError(null);
                            setEditingFieldId(item.id);
                            setEditFieldLabel(item.label);
                            setEditFieldValue(item.value);
                          }}
                          aria-label={`Editar ${item.label}`}
                          className="text-ink-faint hover:text-ink-hover hover:bg-surface-muted-hover"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </IconButton>
                        <IconButton shape="rounded"
                          type="button"
                          onClick={() => {
                            hideField(item.id);
                            void handleDeleteCustomField(item.id);
                          }}
                          aria-label={`Apagar ${item.label}`}
                          className="text-ink-faint hover:text-danger-text-hover hover:bg-danger-tint-hover"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </IconButton>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {copyFeedback && (
          <p
            role={copyFeedback.type === 'err' ? 'alert' : 'status'}
            className={`rounded-card border px-3.5 py-3 text-xs font-medium ${
              copyFeedback.type === 'ok'
                ? 'border-success-border bg-success-tint text-success-text-strong'
                : 'border-danger-border bg-danger-tint text-danger-text-strong'
            }`}
          >
            {copyFeedback.text}
          </p>
        )}
      </div>
    </section>
  );
};
