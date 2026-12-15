/**
 * Interface: importar extrato — PDF offline na primeira vez mostra a
 * mensagem de conexão (não erro genérico) e o modal antecipa o aviso.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';
import { StatementImportModal } from '../../src/components/StatementImportModal';
import { resetPdfReaderStateForTests } from '../../src/utils/pdfStatement';
import { makeState } from './fixtures';

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    value: online,
    configurable: true,
  });
}

afterEach(() => {
  setOnline(true);
  window.localStorage.removeItem('lumen-pdf-reader-cached');
  resetPdfReaderStateForTests();
});

describe('Importar extrato (interface)', () => {
  test('avisa que PDF precisa de internet na primeira vez', () => {
    const state = makeState();
    render(
      <StatementImportModal
        accounts={state.accounts}
        cards={[]}
        existingTransactions={[]}
        onClose={() => {}}
        onImport={async () => 0}
      />
    );
    expect(
      screen.getByText(/PDF: na primeira vez, precisa de internet/)
    ).toBeTruthy();
    expect(screen.getByText(/OFX e CSV funcionam offline/)).toBeTruthy();
  });

  test('PDF offline sem leitor em cache mostra a mensagem de conexão', async () => {
    setOnline(false);
    window.localStorage.removeItem('lumen-pdf-reader-cached');
    resetPdfReaderStateForTests();
    const state = makeState();
    render(
      <StatementImportModal
        accounts={state.accounts}
        cards={[]}
        existingTransactions={[]}
        onClose={() => {}}
        onImport={async () => 0}
      />
    );

    const input = screen.getByLabelText('Arquivo do extrato');
    const file = new File(['%PDF-1.4 conteudo'], 'extrato.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(input, { target: { files: [file] } });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(
      'Importar PDF precisa de conexão na primeira vez'
    );
    expect(alert.textContent).toContain('OFX e CSV funcionam offline');
    expect(alert.textContent).not.toContain('Não consegui ler');
  });
});
