/**
 * Interface: navegação por histórico — aba sincronizada com o hash
 * (#transacoes etc.), voltar/avançar troca de aba, voltar fecha o
 * modal/folha do topo (uma coisa por vez), fechar manualmente não
 * deixa "voltar fantasma" e a guarda de alterações não salvas vale
 * também no fechamento pelo voltar.
 *
 * O harness reproduz a fiação do App (aba inicial do hash, troca
 * empurra entrada, popstate aplica, hash normaliza) com um modal de
 * formulário de verdade (useModalA11y + useDiscardGuard).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SpeedDial } from '../../src/components/SpeedDial';
import { useModalA11y } from '../../src/components/useModalA11y';
import {
  DiscardChangesDialog,
  useDiscardGuard,
} from '../../src/components/ui/UnsavedChanges';
import type { SectionId } from '../../src/types/lumen';
import {
  hasOpenHistoryLayers,
  hashForSection,
  pushSectionEntry,
  replaceSectionEntry,
  resetHistoryNavigationForTests,
  sectionFromLocationHash,
  setHistorySectionHandler,
} from '../../src/utils/historyNavigation';

function Harness() {
  const [section, setSection] = useState<SectionId>(
    () => sectionFromLocationHash() ?? 'overview'
  );
  const sectionRef = useRef(section);
  sectionRef.current = section;
  const [modalOpen, setModalOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dirty, setDirty] = useState(false);

  const applySection = useCallback((sec: SectionId) => setSection(sec), []);
  const selectSection = useCallback(
    (sec: SectionId) => {
      if (sec === sectionRef.current) return;
      pushSectionEntry(sec);
      applySection(sec);
    },
    [applySection]
  );

  useEffect(() => {
    setHistorySectionHandler((sec) => {
      applySection(sec);
      return true;
    });
    return () => setHistorySectionHandler(null);
  }, [applySection]);

  useEffect(() => {
    if (hasOpenHistoryLayers()) return;
    if (window.location.hash !== hashForSection(section)) {
      replaceSectionEntry(section);
    }
  }, [section]);

  const guard = useDiscardGuard({
    active: modalOpen,
    dirty,
    onClose: () => setModalOpen(false),
  });
  const modalRef = useModalA11y<HTMLDivElement>(modalOpen, guard.requestClose);
  const sheetRef = useModalA11y<HTMLDivElement>(sheetOpen, () =>
    setSheetOpen(false)
  );

  return (
    <div>
      <p data-testid="secao">{section}</p>
      <button type="button" onClick={() => selectSection('transactions')}>
        Ir transacoes
      </button>
      <button type="button" onClick={() => selectSection('accounts')}>
        Ir contas
      </button>
      <button type="button" onClick={() => selectSection('budgets')}>
        Ir planejamento
      </button>
      <button type="button" onClick={() => setModalOpen(true)}>
        Abrir modal
      </button>
      {modalOpen && (
        <div ref={modalRef} role="dialog" aria-label="Modal de teste">
          <button type="button" onClick={() => setDirty(true)}>
            Digitar
          </button>
          <button type="button" onClick={() => setSheetOpen(true)}>
            Abrir folha
          </button>
          <button type="button" onClick={guard.requestClose}>
            Fechar modal
          </button>
          <DiscardChangesDialog
            open={guard.confirmOpen}
            onContinue={guard.continueEditing}
            onDiscard={guard.discardAndClose}
          />
        </div>
      )}
      {sheetOpen && (
        <div ref={sheetRef} role="dialog" aria-label="Folha de teste">
          <button type="button" onClick={() => setSheetOpen(false)}>
            Fechar folha
          </button>
        </div>
      )}
    </div>
  );
}

async function navigate(direction: 'back' | 'forward') {
  await act(async () => {
    window.history[direction]();
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

beforeEach(() => {
  resetHistoryNavigationForTests();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  resetHistoryNavigationForTests();
  window.history.replaceState(null, '', '/');
});

describe('navegação por histórico (interface)', () => {
  test('hash válido abre direto na aba; inválido cai na Principal e normaliza', () => {
    window.history.replaceState(null, '', '/#transacoes');
    const { unmount } = render(<Harness />);
    expect(screen.getByTestId('secao').textContent).toBe('transactions');
    expect(window.location.hash).toBe('#transacoes');
    unmount();

    resetHistoryNavigationForTests();
    window.history.replaceState(null, '', '/#nao-existe');
    render(<Harness />);
    expect(screen.getByTestId('secao').textContent).toBe('overview');
    expect(window.location.hash).toBe('#principal');
  });

  test('trocar de aba empurra histórico; voltar e avançar trocam de aba', async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness />);
    expect(window.location.hash).toBe('#principal');

    await user.click(screen.getByRole('button', { name: 'Ir contas' }));
    expect(screen.getByTestId('secao').textContent).toBe('accounts');
    expect(window.location.hash).toBe('#contas');

    await user.click(
      screen.getByRole('button', { name: 'Ir planejamento' })
    );
    expect(window.location.hash).toBe('#planejamento');

    await navigate('back');
    expect(screen.getByTestId('secao').textContent).toBe('accounts');
    expect(window.location.hash).toBe('#contas');

    await navigate('back');
    expect(screen.getByTestId('secao').textContent).toBe('overview');

    await navigate('forward');
    expect(screen.getByTestId('secao').textContent).toBe('accounts');
    expect(window.location.hash).toBe('#contas');
  });

  test('voltar fecha o modal sem trocar de aba; próximo voltar troca', async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Ir transacoes' }));
    await user.click(screen.getByRole('button', { name: 'Abrir modal' }));
    expect(screen.getByRole('dialog', { name: 'Modal de teste' })).toBeTruthy();

    await navigate('back');
    expect(screen.queryByRole('dialog', { name: 'Modal de teste' })).toBeNull();
    expect(screen.getByTestId('secao').textContent).toBe('transactions');
    expect(window.location.hash).toBe('#transacoes');

    await navigate('back');
    expect(screen.getByTestId('secao').textContent).toBe('overview');
  });

  test('fechar modal manualmente não deixa voltar fantasma', async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Ir transacoes' }));
    await user.click(screen.getByRole('button', { name: 'Abrir modal' }));
    await user.click(screen.getByRole('button', { name: 'Fechar modal' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // Um voltar só já troca de aba (pula a entrada morta do modal).
    await navigate('back');
    expect(screen.getByTestId('secao').textContent).toBe('overview');
    expect(window.location.hash).toBe('#principal');
  });

  test('folha sobre modal: voltar fecha uma coisa por vez', async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Abrir modal' }));
    await user.click(screen.getByRole('button', { name: 'Abrir folha' }));
    expect(screen.getByRole('dialog', { name: 'Folha de teste' })).toBeTruthy();

    await navigate('back');
    expect(screen.queryByRole('dialog', { name: 'Folha de teste' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Modal de teste' })).toBeTruthy();

    await navigate('back');
    expect(screen.queryByRole('dialog', { name: 'Modal de teste' })).toBeNull();
    expect(screen.getByTestId('secao').textContent).toBe('overview');
  });

  test('folha fechada manualmente: um voltar fecha o modal, sem fantasma', async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Abrir modal' }));
    await user.click(screen.getByRole('button', { name: 'Abrir folha' }));
    await user.click(screen.getByRole('button', { name: 'Fechar folha' }));
    expect(screen.queryByRole('dialog', { name: 'Folha de teste' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Modal de teste' })).toBeTruthy();

    await navigate('back');
    expect(screen.queryByRole('dialog', { name: 'Modal de teste' })).toBeNull();
    expect(screen.getByTestId('secao').textContent).toBe('overview');
  });

  test('voltar com digitação não salva pede descarte; continuar mantém, descartar fecha', async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Ir transacoes' }));
    await user.click(screen.getByRole('button', { name: 'Abrir modal' }));
    await user.click(screen.getByRole('button', { name: 'Digitar' }));

    await navigate('back');
    expect(
      screen.getByText('Descartar alterações não salvas?')
    ).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Modal de teste' })).toBeTruthy();
    expect(screen.getByTestId('secao').textContent).toBe('transactions');

    // Voltar de novo fecha só a confirmação (continuar editando).
    await navigate('back');
    expect(screen.queryByText('Descartar alterações não salvas?')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Modal de teste' })).toBeTruthy();

    // E o próximo voltar pede o descarte outra vez.
    await navigate('back');
    expect(
      screen.getByText('Descartar alterações não salvas?')
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(screen.queryByRole('dialog', { name: 'Modal de teste' })).toBeNull();
    expect(screen.getByTestId('secao').textContent).toBe('transactions');

    await navigate('back');
    expect(screen.getByTestId('secao').textContent).toBe('overview');
  });

  test('avançar não reabre modal fechado pelo voltar', async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Abrir modal' }));
    await navigate('back');
    expect(screen.queryByRole('dialog')).toBeNull();

    await navigate('forward');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('secao').textContent).toBe('overview');
  });

  test('voltar fecha o leque do botão +', async () => {
    const user = userEvent.setup({ delay: null });
    render(<SpeedDial onSelect={() => undefined} />);
    await user.click(screen.getByRole('button', { name: 'Novo lançamento' }));
    expect(screen.getByRole('menu')).toBeTruthy();

    await navigate('back');
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

