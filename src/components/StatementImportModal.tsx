import { Button, IconButton } from './ui/Button';
import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, X } from 'lucide-react';
import type { Account, CreditCard, CustomCategory, Transaction } from '../types/lumen';
import {
  EXTERNAL_ID_NOTE_PREFIX,
  MAX_STATEMENT_FILE_BYTES,
  STATEMENT_FILE_TOO_LARGE_MESSAGE,
  decodeStatementBytes,
  learnCategoryFromHistory,
  markDuplicates,
  parseStatement,
  reconcileStatementBalance,
  type StatementBalance,
  type StatementEntry,
} from '../utils/statementImport';
import { getAccountBalanceCents } from '../data/lumenRepository';
import { useModalA11y } from './useModalA11y';
import { ModalPortal } from './ModalPortal';
import {
  formatBRL,
  formatCentsToInput,
  formatFullDateBR,
  parseBRLInputToCents,
} from '../utils/formatters';
import { categoryNamesForKind } from '../utils/categories';

interface StatementImportModalProps {
  accounts: Account[];
  cards: CreditCard[];
  customCategories?: CustomCategory[];
  existingTransactions: Transaction[];
  onClose: () => void;
  onImport: (inputs: Array<Omit<Transaction, 'id'>>) => Promise<number>;
  onAdjustAccountBalance?: (
    acc: Account,
    targetBalanceCents: number,
    knownCurrentBalanceCents?: number
  ) => Promise<void>;
}

interface PreviewRow {
  entry: StatementEntry;
  category: string;
  duplicate: boolean;
  selected: boolean;
  /** Categoria veio do histórico do usuário (editável na prévia). */
  learnedFromHistory?: number;
}

export const StatementImportModal: React.FC<StatementImportModalProps> = ({
  accounts,
  cards,
  customCategories,
  existingTransactions,
  onClose,
  onImport,
  onAdjustAccountBalance,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importingRef = useRef(false);
  const fileSeqRef = useRef(0);
  const dialogRef = useModalA11y<HTMLDivElement>(true, () => {
    if (!importingRef.current) onClose();
  });
  const [destination, setDestination] = useState<string>(
    accounts[0] ? `account:${accounts[0].id}` : ''
  );
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importedCount, setImportedCount] = useState<number | null>(null);
  const [adjustedToCents, setAdjustedToCents] = useState<number | null>(null);
  // Saldo final lido do arquivo (OFX/CSV/PDF) e campo editável de
  // conferência: pré-preenchido quando o arquivo traz, manual quando não.
  const [fileBalance, setFileBalance] = useState<StatementBalance | null>(null);
  const [bankBalanceInput, setBankBalanceInput] = useState('');

  const isCardDestination = destination.startsWith('card:');

  const buildRows = (
    entries: StatementEntry[],
    dest: string
  ): PreviewRow[] => {
    const duplicates = markDuplicates(entries, existingTransactions, {
      accountId: dest.startsWith('account:') ? dest.slice(8) : undefined,
      cardId: dest.startsWith('card:') ? dest.slice(5) : undefined,
    });
    return entries.map((entry, i) => {
      // Aprende com o histórico do próprio usuário: mesma loja já
      // categorizada antes vence a sugestão por palavra-chave.
      const learned = learnCategoryFromHistory(
        entry.title,
        entry.type,
        existingTransactions
      );
      return {
      entry,
      category: learned?.category ?? entry.category,
      learnedFromHistory: learned?.basedOn,
      duplicate: duplicates[i] ?? false,
      // Duplicates and card credits/payments start unchecked.
      selected:
        !duplicates[i] &&
        !(dest.startsWith('card:') && entry.type === 'income'),
      };
    });
  };

  const handleFile = async (file: File) => {
    const seq = ++fileSeqRef.current;
    setError(null);
    setImportedCount(null);
    setAdjustedToCents(null);
    // Teto de tamanho antes de ler o arquivo inteiro para a memória.
    if (file.size > MAX_STATEMENT_FILE_BYTES) {
      setRows([]);
      setFileName(file.name);
      setError(STATEMENT_FILE_TOO_LARGE_MESSAGE);
      return;
    }
    try {
      const bytes = await file.arrayBuffer();
      if (seq !== fileSeqRef.current) return;
      const header = new TextDecoder('latin1').decode(bytes.slice(0, 8));
      const isPdf =
        file.type === 'application/pdf' ||
        file.name.toLowerCase().endsWith('.pdf') ||
        header.startsWith('%PDF');
      let parsed;
      if (isPdf) {
        // pdfjs só é baixado quando um PDF é escolhido.
        const { parsePdfStatement } = await import('../utils/pdfStatement');
        if (seq !== fileSeqRef.current) return;
        parsed = await parsePdfStatement(bytes);
      } else {
        parsed = parseStatement(decodeStatementBytes(bytes));
      }
      if (seq !== fileSeqRef.current) return;
      setFileBalance(parsed.statementBalance ?? null);
      setBankBalanceInput(
        parsed.statementBalance
          ? formatCentsToInput(parsed.statementBalance.amountCents)
          : ''
      );
      if (parsed.entries.length === 0) {
        setError(
          isPdf
            ? 'Não encontrei lançamentos nesse PDF. Se ele for uma imagem/foto do extrato, exporte em OFX ou CSV no app do banco; se tiver texto, confira se é o extrato da conta.'
            : 'Não encontrei lançamentos nesse arquivo. Confira se é um extrato OFX, CSV ou PDF do seu banco.'
        );
        setRows([]);
        setFileName(file.name);
        return;
      }
      const sorted = [...parsed.entries].sort((a, b) =>
        b.date.localeCompare(a.date)
      );
      setFileName(file.name);
      setSkipped(parsed.skipped);
      setRows(buildRows(sorted, destination));
    } catch (err) {
      if (seq !== fileSeqRef.current) return;
      setRows([]);
      setFileName(file.name);
      // PDF offline na primeira vez (leitor ainda não baixado) ou rede
      // caiu baixando o leitor: mensagem própria, nunca erro genérico.
      setError(
        err instanceof Error &&
          (err.name === 'PdfOfflineError' ||
            err.name === 'PdfInvalidError' ||
            // Tetos de importação (arquivo/páginas/linhas): a
            // mensagem já explica o limite e o que fazer.
            err.name === 'StatementImportTooLargeError')
          ? err.message
          : 'Não consegui ler esse arquivo. Tente exportar o extrato novamente.'
      );
    }
  };

  const handleDestinationChange = (dest: string) => {
    setDestination(dest);
    if (rows.length > 0) {
      // Recompute only the duplicate flags for the new destination,
      // preserving categories and selections the user already adjusted.
      const duplicates = markDuplicates(
        rows.map((r) => r.entry),
        existingTransactions,
        {
          accountId: dest.startsWith('account:') ? dest.slice(8) : undefined,
          cardId: dest.startsWith('card:') ? dest.slice(5) : undefined,
        }
      );
      setRows((prev) =>
        prev.map((row, i) => ({
          ...row,
          duplicate: duplicates[i] ?? false,
          // Newly-detected duplicates get unchecked; everything else keeps
          // the user's manual selection.
          selected: duplicates[i] ? false : row.selected,
        }))
      );
    }
  };

  const selectedRows = useMemo(() => rows.filter((r) => r.selected), [rows]);
  const duplicateCount = rows.filter((r) => r.duplicate).length;
  const selectedTotals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const row of selectedRows) {
      if (row.entry.type === 'income') income += row.entry.amountCents;
      else expense += row.entry.amountCents;
    }
    return { income, expense };
  }, [selectedRows]);

  const destinationAccount = !isCardDestination
    ? accounts.find((acc) => acc.id === destination.slice(8))
    : undefined;
  const bankBalanceCents =
    bankBalanceInput.trim() === ''
      ? null
      : parseBRLInputToCents(bankBalanceInput);
  const bankBalanceInvalid =
    bankBalanceInput.trim() !== '' && bankBalanceCents === null;
  // Conferência só para conta: no cartão o extrato é fatura, não saldo.
  const reconciliation =
    destinationAccount && rows.length > 0
      ? reconcileStatementBalance({
          currentBalanceCents: getAccountBalanceCents(
            destinationAccount,
            existingTransactions
          ),
          rows,
          statementBalanceCents: bankBalanceInvalid ? null : bankBalanceCents,
        })
      : null;
  const balanceMismatch = reconciliation?.matches === false;

  const handleImport = async (mode: 'direct' | 'adjust' | 'without-adjust' = 'direct') => {
    if (selectedRows.length === 0 || !destination) return;
    importingRef.current = true;
    setImporting(true);
    setError(null);
    try {
      // Cartão não ganha a primeira conta emprestada.
      const accountId = isCardDestination ? '' : destination.slice(8);
      const inputs: Array<Omit<Transaction, 'id'>> = selectedRows.map(
        (row) => ({
          title: row.entry.title,
          amountCents: row.entry.amountCents,
          type: row.entry.type,
          category: row.category,
          accountId,
          cardId: isCardDestination ? destination.slice(5) : undefined,
          date: row.entry.date,
          status: isCardDestination ? 'pending' : 'paid',
          externalId: row.entry.externalId,
          // Veio do extrato: nasce conferido com ele.
          reconciledAt: new Date().toISOString(),
          notes: row.entry.externalId
            ? `Importado do extrato bancário · ${EXTERNAL_ID_NOTE_PREFIX}${row.entry.externalId}`
            : 'Importado do extrato bancário',
        })
      );
      const count = await onImport(inputs);
      setImportedCount(count);
      setRows([]);
      setFileName(null);
      setFileBalance(null);
      setBankBalanceInput('');
      if (mode === 'adjust' && reconciliation && destinationAccount) {
        if (count < selectedRows.length) {
          // Importação parcial: não ajustar (o resultante real é outro)
          // e não duplicar — reimportar detecta os já lançados.
          setError(
            `Só ${count} de ${selectedRows.length} lançamentos entraram, então o saldo NÃO foi ajustado. Importe o arquivo de novo para completar (os repetidos serão detectados) ou use Ajustar saldo em Contas.`
          );
        } else if (onAdjustAccountBalance && bankBalanceCents !== null) {
          try {
            await onAdjustAccountBalance(
              destinationAccount,
              bankBalanceCents,
              reconciliation.resultingCents
            );
            setAdjustedToCents(bankBalanceCents);
          } catch {
            setError(
              'Os lançamentos foram importados, mas o ajuste de saldo falhou. Não importe de novo (os repetidos seriam detectados); use Ajustar saldo em Contas para deixar o saldo igual ao do banco.'
            );
          }
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Falha ao importar. Nenhum lançamento foi salvo, tente de novo.'
      );
    } finally {
      importingRef.current = false;
      setImporting(false);
    }
  };

  return (
    <ModalPortal>
    <div
      className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-import-title"
    >
      <div ref={dialogRef} className="w-full min-w-0 max-w-2xl animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet max-h-[92dvh] overflow-y-auto overflow-x-hidden">
        <div className="lumen-modal-handle sm:hidden h-1.5 w-12 rounded-full bg-surface-strong" aria-hidden="true" />
        <div className="lumen-modal-header flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 28 28" className="h-8 w-8 shrink-0 text-accent-text-bright" fill="none" aria-hidden="true">
              <circle cx="14" cy="14" r="10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="47 16" transform="rotate(-25 14 14)" />
              <circle cx="14" cy="14" r="4.5" fill="#0F172A" />
            </svg>
          <h2
            id="modal-import-title"
            className="font-display text-base sm:text-lg font-bold text-ink"
          >
            Importar extrato do banco
          </h2>
          </div>
          <IconButton
            type="button"
            onClick={onClose}
            disabled={importing}
            aria-label="Fechar"
            className="text-ink-faint hover:text-ink-hover hover:bg-surface-subtle-hover"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>

        <div className="lumen-modal-form min-w-0">
          <div className="lumen-modal-scroll space-y-4">
          <p className="text-sm text-ink-faint">
            Exporte o extrato no app do seu banco em <strong>OFX</strong>,{' '}
            <strong>CSV</strong> ou <strong>PDF</strong> e selecione o
            arquivo. Você revisa tudo antes de importar, lançamentos
            repetidos são detectados e o saldo é conferido com o do banco.
          </p>

          <div>
            <label
              htmlFor="import-destination"
              className="block text-[13px] font-semibold text-ink-secondary mb-2"
            >
              Importar para
            </label>
            <select
              id="import-destination"
              value={destination}
              disabled={importing}
              onChange={(e) => handleDestinationChange(e.target.value)}
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            >
              {destination === '' && (
                <option value="" disabled>
                  Selecione uma conta ou cartão
                </option>
              )}
              {accounts.map((acc) => (
                <option key={acc.id} value={`account:${acc.id}`}>
                  {acc.institution} · {acc.name}
                </option>
              ))}
              {cards.map((card) => (
                <option key={card.id} value={`card:${card.id}`}>
                  Cartão {card.issuer} {card.name} •••• {card.lastFour}
                </option>
              ))}
            </select>
            {accounts.length === 0 && (
              <p className="mt-1.5 text-xs text-danger-text-bright">
                Cadastre uma conta antes de importar o extrato.
              </p>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".ofx,.csv,.txt,.pdf,application/pdf"
            className="hidden"
            aria-label="Arquivo do extrato"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-chip border border-dashed border-border-strong hover:border-accent hover:bg-accent-tint-hover px-4 py-2.5 text-sm font-semibold text-ink-strong transition-colors cursor-pointer"
          >
            <FileUp className="h-4 w-4 text-accent-text-bright" aria-hidden="true" />
            <span className="min-w-0 [overflow-wrap:anywhere] text-left">{fileName ? `Arquivo: ${fileName}` : 'Selecionar arquivo OFX, CSV ou PDF'}</span>
          </button>
          <p className="text-xs text-ink-faint">
            PDF: na primeira vez, precisa de internet para baixar o leitor.
            OFX e CSV funcionam offline.
          </p>

          {error && (
            <p role="alert" className="rounded-chip bg-danger-tint border border-danger-border px-3 py-2 text-sm text-danger-text">
              {error}
            </p>
          )}

          {importedCount !== null && (
            <p className="rounded-chip bg-success-tint border border-success-border px-3 py-2 text-sm text-success-text">
              {importedCount}{' '}
              {importedCount === 1
                ? 'lançamento importado'
                : 'lançamentos importados'}{' '}
              com sucesso. 🎉
              {adjustedToCents !== null &&
                ` Saldo ajustado para ${formatBRL(adjustedToCents)}, igual ao do banco.`}
            </p>
          )}

          {rows.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-faint">
                <span>
                  {rows.length} lançamentos encontrados
                  {duplicateCount > 0 &&
                    ` · ${duplicateCount} já existem (desmarcados)`}
                  {skipped > 0 &&
                    ` · ${skipped} linhas ignoradas (data ou valor inválido)`}
                </span>
                <span>
                  Selecionados: {selectedRows.length} · Entradas{' '}
                  <strong className="font-numbers text-income-text-bright">
                    {formatBRL(selectedTotals.income, true)}
                  </strong>{' '}
                  · Saídas{' '}
                  <strong className="font-numbers text-expense-text-bright">
                    {formatBRL(-selectedTotals.expense)}
                  </strong>
                </span>
              </div>

              <ul className="divide-y divide-border-subtle rounded-control border border-border max-h-[40dvh] overflow-y-auto">
                {rows.map((row, i) => (
                  <li
                    key={`${row.entry.date}-${row.entry.title}-${i}`}
                    className={`flex flex-wrap items-center gap-x-2.5 gap-y-2 px-3 py-2.5 ${
                      row.duplicate ? 'opacity-50' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={row.selected}
                      disabled={importing}
                      aria-label={`Importar ${row.entry.title}`}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r, idx) =>
                            idx === i
                              ? { ...r, selected: e.target.checked }
                              : r
                          )
                        )
                      }
                      className="h-5 w-5 shrink-0 accent-accent-border cursor-pointer"
                    />
                    <div className="min-w-0 flex-1 basis-[calc(100%-2rem)] sm:basis-auto">
                      <p className="text-sm font-medium text-ink break-words">
                        {row.entry.title}
                        {row.duplicate && (
                          <span className="ml-2 rounded-md bg-surface-muted px-1.5 py-0.5 text-xs font-semibold text-ink-muted">
                            já existe
                          </span>
                        )}
                        {row.learnedFromHistory && !row.duplicate && (
                          <span className="ml-2 rounded-md bg-accent-tint px-1.5 py-0.5 text-xs font-semibold text-accent-text-deep">
                            do seu histórico
                          </span>
                        )}
                      </p>
                      <p className="font-numbers text-xs text-ink-muted">
                        {formatFullDateBR(row.entry.date)}
                      </p>
                    </div>
                    <select
                      value={row.category}
                      disabled={importing}
                      aria-label={`Categoria de ${row.entry.title}`}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r, idx) =>
                            idx === i
                              ? { ...r, category: e.target.value, learnedFromHistory: undefined }
                              : r
                          )
                        )
                      }
                      className="block min-w-0 flex-1 sm:flex-none sm:w-auto sm:max-w-[160px] rounded-chip border border-border bg-surface-subtle px-2 py-2 min-h-[44px] text-xs text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                    >
                      {(categoryNamesForKind(
                        customCategories,
                        row.entry.type
                      ).includes(row.category)
                        ? categoryNamesForKind(customCategories, row.entry.type)
                        : [
                            ...categoryNamesForKind(
                              customCategories,
                              row.entry.type
                            ),
                            row.category,
                          ]
                      ).map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <span
                      className={`shrink-0 font-numbers text-sm font-semibold ${
                        row.entry.type === 'income'
                          ? 'text-income-text-bright'
                          : 'text-expense-text-bright'
                      }`}
                    >
                      {row.entry.type === 'income' ? '+' : '-'}
                      {formatBRL(row.entry.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>

              {isCardDestination ? (
                <p className="rounded-chip bg-surface-subtle border border-border px-3 py-2 text-xs text-ink-muted">
                  Total a importar no cartão:{' '}
                  <strong className="font-numbers text-ink-strong">
                    {formatBRL(selectedTotals.expense - selectedTotals.income)}
                  </strong>{' '}
                  (saídas menos entradas selecionadas). A conferência de
                  saldo vale só para conta — no cartão, o extrato é a fatura.
                </p>
              ) : reconciliation ? (
                <section
                  aria-label="Conferência de saldo"
                  className="rounded-control border border-border bg-surface-subtle px-3 py-3 space-y-2"
                >
                  <h3 className="text-[13px] font-bold text-ink">
                    Conferência de saldo
                  </h3>
                  <dl className="space-y-1 text-sm text-ink-secondary">
                    <div className="flex flex-wrap justify-between gap-x-3">
                      <dt>Saldo atual no Lumen</dt>
                      <dd className="font-numbers font-semibold">
                        {formatBRL(reconciliation.currentCents)}
                      </dd>
                    </div>
                    <div className="flex flex-wrap justify-between gap-x-3">
                      <dt>Selecionados (líquido)</dt>
                      <dd className="font-numbers font-semibold">
                        {formatBRL(reconciliation.netSelectedCents, true)}
                      </dd>
                    </div>
                    <div className="flex flex-wrap justify-between gap-x-3">
                      <dt>Saldo após importar</dt>
                      <dd className="font-numbers font-semibold">
                        {formatBRL(reconciliation.resultingCents)}
                      </dd>
                    </div>
                  </dl>
                  <div>
                    <label
                      htmlFor="import-bank-balance"
                      className="block text-[13px] font-semibold text-ink-secondary mb-1.5"
                    >
                      Saldo atual no banco{' '}
                      <span className="font-normal text-ink-faint">
                        (opcional)
                      </span>
                    </label>
                    <input
                      id="import-bank-balance"
                      enterKeyHint="done"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      disabled={importing}
                      value={bankBalanceInput}
                      onChange={(e) => setBankBalanceInput(e.target.value)}
                      placeholder="Ex.: 2.130,78"
                      aria-describedby="import-bank-balance-hint"
                      aria-invalid={bankBalanceInvalid}
                      className="w-full rounded-card border border-border bg-card px-4 py-3 text-sm font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                    />
                    <p
                      id="import-bank-balance-hint"
                      className="mt-1.5 text-xs text-ink-muted"
                    >
                      {fileBalance
                        ? `Lido do extrato${fileBalance.date ? ` de ${formatFullDateBR(fileBalance.date)}` : ''}. Confira e ajuste se o saldo de hoje for outro.`
                        : 'O extrato não trouxe o saldo final. Informe o saldo atual do banco para conferir antes de importar.'}
                    </p>
                    {bankBalanceInvalid && (
                      <p role="alert" className="mt-1.5 text-xs font-medium text-danger-text">
                        Informe um valor válido, ex.: 2.130,78 — ou apague o
                        campo para importar sem conferir.
                      </p>
                    )}
                  </div>
                  {reconciliation.matches === true && (
                    <p className="flex items-start gap-2 rounded-chip bg-success-tint border border-success-border px-3 py-2 text-sm font-semibold text-success-text">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      Saldo confere com o extrato — pode importar direto.
                    </p>
                  )}
                  {reconciliation.matches === false &&
                    reconciliation.differenceCents !== null && (
                      <p
                        role="alert"
                        className="flex items-start gap-2 rounded-chip bg-accent-tint border border-accent-border-softer px-3 py-2 text-sm text-accent-text-deep"
                      >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          <strong>
                            Diferença de{' '}
                            {formatBRL(
                              Math.abs(reconciliation.differenceCents)
                            )}
                          </strong>{' '}
                          — após importar, o Lumen ficaria{' '}
                          {reconciliation.differenceCents > 0
                            ? 'acima'
                            : 'abaixo'}{' '}
                          do banco. Pode ser saldo inicial, lançamento
                          faltando ou duplicado. Escolha abaixo como seguir;
                          nada é ajustado sem você pedir.
                        </span>
                      </p>
                    )}
                  {reconciliation.matches === null && !bankBalanceInvalid && (
                    <p className="text-xs text-ink-muted">
                      Extrato sem saldo final — conferência não feita.
                    </p>
                  )}
                </section>
              ) : null}
            </>
          )}

          </div>

          <div className="lumen-modal-footer pt-1">
            {balanceMismatch && bankBalanceCents !== null ? (
              <div className="flex flex-col gap-2">
                <Button size="md"
                  type="button"
                  onClick={() => void handleImport('adjust')}
                  disabled={importing || selectedRows.length === 0 || accounts.length === 0}
                  className="w-full"
                >
                  {importing
                    ? 'Importando...'
                    : `Importar e ajustar saldo para ${formatBRL(bankBalanceCents)}`}
                </Button>
                <div className="flex gap-2">
                  <Button variant="secondary" size="md"
                    type="button"
                    onClick={onClose}
                    disabled={importing}
                    className="flex-1 text-ink-strong"
                  >
                    Cancelar
                  </Button>
                  <Button variant="secondary" size="md"
                    type="button"
                    onClick={() => void handleImport('without-adjust')}
                    disabled={importing || selectedRows.length === 0 || accounts.length === 0}
                    className="flex-1 text-ink-strong"
                  >
                    Importar sem ajustar
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button variant="secondary" size="md"
                  type="button"
                  onClick={onClose}
                  disabled={importing}
                  className="flex-1 text-ink-strong"
                >
                  {importedCount !== null ? 'Fechar' : 'Cancelar'}
                </Button>
                <Button size="md"
                  type="button"
                  onClick={() => void handleImport('direct')}
                  disabled={
                    importing ||
                    selectedRows.length === 0 ||
                    accounts.length === 0 ||
                    bankBalanceInvalid
                  }
                  className="flex-1"
                >
                  {importing
                    ? 'Importando...'
                    : `Importar ${selectedRows.length} ${
                        selectedRows.length === 1 ? 'lançamento' : 'lançamentos'
                      }`}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
