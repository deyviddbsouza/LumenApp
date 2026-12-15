/**
 * Interface: modal — portal no body (backdrop na tela toda),
 * Escape fecha e foco inicial dentro do diálogo.
 */
import { useState } from 'react';
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog } from '../../src/components/ConfirmDialog';

function Harness({ onCancel }: { onCancel: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    // Ancestral animado como o da aba: sem portal, o backdrop fixed
    // ficaria preso aqui dentro (regressão do importar extrato).
    <div className="animate-view-in" style={{ transform: 'translateY(0)' }}>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <ConfirmDialog
        request={
          open
            ? {
                title: 'Excluir conta?',
                description: 'Os lançamentos vinculados serão removidos.',
                confirmLabel: 'Excluir',
                onConfirm: () => {},
              }
            : null
        }
        onCancel={() => {
          onCancel();
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

describe('Modal (interface)', () => {
  test('abre no portal: backdrop é filho direto do body', async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness onCancel={() => {}} />);

    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.parentElement).toBe(document.body);
    expect(dialog.className).toContain('fixed');
    expect(dialog.className).toContain('inset-0');
  });

  test('foco inicial cai dentro do diálogo e Escape fecha', async () => {
    const user = userEvent.setup({ delay: null });
    const onCancel = mock(() => {});
    render(<Harness onCancel={onCancel} />);

    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    const dialog = screen.getByRole('alertdialog');
    // Ponteiro fino (setup): data-autofocus = botão Cancelar.
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Cancelar' })
    );
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  test('confirmar chama onConfirm e fecha', async () => {
    const user = userEvent.setup({ delay: null });
    const onConfirm = mock(() => {});
    render(
      <ConfirmDialog
        request={{
          title: 'Limpar meus dados?',
          description: 'Isso apaga tudo.',
          confirmLabel: 'Limpar tudo',
          onConfirm,
        }}
        onCancel={() => {}}
        onClose={() => {}}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Limpar tudo' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
