import { Button } from '../../ui/Button';
import React from 'react';
import { Download, FileJson, ShieldCheck } from 'lucide-react';
import type { ProfileForm } from './useProfileForm';
import type { LumenState } from '../../../data/lumenRepository';

interface DadosExportSectionProps {
  form: ProfileForm;
  state: LumenState;
  /** Modo privacidade: contagens dos chips viram ••. */
  privacyHidden: boolean;
}

/**
 * Exportação completa dentro do Perfil (antes o item do menu só
 * levava para Transações, parecendo um atalho quebrado). Baixa um
 * JSON com tudo da conta, estilo LGPD; o CSV de Transações continua
 * existindo lá para planilha.
 */
export const DadosExportSection: React.FC<DadosExportSectionProps> = ({
  form,
  state,
  privacyHidden,
}) => {
  const { exportingData, exportFeedback, handleExportData } = form;
  const counts = [
    { label: 'contas', value: state.accounts.length },
    { label: 'cartões', value: state.cards.length },
    { label: 'lançamentos', value: state.transactions.length },
    { label: 'orçamentos', value: state.budgets.length },
    { label: 'metas', value: state.goals.length },
    { label: 'assinaturas', value: state.subscriptions.length },
    { label: 'categorias personalizadas', value: state.categories.length },
  ];

  return (
    <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg space-y-4">
      <div className="flex items-center gap-2.5 pb-3 border-b border-border-subtle">
        <div className="h-8 w-8 rounded-chip bg-ink-overlay-10 text-ink flex items-center justify-center shrink-0">
          <FileJson className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <h3 className="font-display text-sm font-bold text-ink">
            Exportar meus dados
          </h3>
          <p className="text-xs text-ink-muted">
            Um arquivo JSON com tudo que a sua conta guarda
          </p>
        </div>
      </div>

      <p className="text-sm leading-relaxed text-ink-muted">
        O arquivo inclui seu perfil, contas, cartões (só os últimos 4
        dígitos, como aparecem no app), lançamentos — inclusive os
        pendentes —, orçamentos, metas, assinaturas e categorias
        personalizadas. Sua senha nunca entra no arquivo.
      </p>

      <ul className="flex flex-wrap gap-1.5" aria-label="Resumo do que será exportado">
        {counts.map((item) => (
          <li
            key={item.label}
            className="rounded-full bg-surface-subtle px-2.5 py-1 text-xs font-medium text-ink-muted"
          >
            <span className="font-numbers font-bold text-ink">
              {privacyHidden ? '••' : item.value}
            </span>{' '}
            {item.label}
          </li>
        ))}
      </ul>

      <div className="flex items-start gap-2 rounded-control border border-accent-border-softer bg-accent-tint-soft px-3.5 py-3">
        <ShieldCheck
          className="mt-0.5 h-4 w-4 shrink-0 text-accent-text-strong"
          aria-hidden="true"
        />
        <p className="text-xs leading-relaxed text-ink-muted">
          Guarde o arquivo em local seguro: quem tiver acesso a ele vê
          todas as suas informações financeiras. Para planilha, o{' '}
          <strong className="text-ink">Exportar CSV</strong> continua na
          tela de Transações.
        </p>
      </div>

      {exportFeedback && (
        <p
          role={exportFeedback.type === 'err' ? 'alert' : 'status'}
          className={`text-xs rounded-chip px-3 py-2 border ${
            exportFeedback.type === 'ok'
              ? 'bg-success-tint border-success-border text-success-text'
              : 'bg-danger-tint border-danger-border text-danger-text'
          }`}
        >
          {exportFeedback.text}
        </p>
      )}

      <Button
        type="button"
        size="md"
        disabled={exportingData}
        onClick={handleExportData}
        className="w-full sm:w-auto"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        {exportingData ? 'Gerando arquivo...' : 'Baixar meus dados (JSON)'}
      </Button>
    </section>
  );
};
