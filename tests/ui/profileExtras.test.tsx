/**
 * Interface: Informações extras nascem mascaradas (aviso de que ficam
 * guardadas na conta), mostrar/ocultar é por campo, copiar não revela
 * e CPF inválido é barrado no front sem chamar o servidor.
 */
import { afterEach, describe, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProfileView } from '../../src/components/views/ProfileView';
import type { AuthUser } from '../../src/data/apiClient';
import { DEFAULT_REMINDER_PREFS } from '../../src/utils/reminders';
import { makeState } from './fixtures';

const baseUser: AuthUser = {
  id: 'usr-1',
  name: 'Maria Silva',
  email: 'maria@exemplo.com',
  avatarColor: '#0F172A',
  customFields: [
    { id: 'pf_cpf', label: 'CPF / CNPJ', value: '529.982.247-25' },
    { id: 'pf_pix', label: 'Chave PIX', value: 'maria@exemplo.com' },
  ],
  createdAt: '2026-12-01T00:00:00.000Z',
};

const originalFetch = globalThis.fetch;
const originalClipboard = Object.getOwnPropertyDescriptor(
  navigator,
  'clipboard'
);

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalClipboard) {
    Object.defineProperty(navigator, 'clipboard', originalClipboard);
  } else {
    Reflect.deleteProperty(navigator, 'clipboard');
  }
});

function renderProfile(user: AuthUser = baseUser) {
  render(
    <ProfileView
      privacyHidden={false}
      user={user}
      state={makeState()}
      onUserUpdated={() => {}}
      onClearFinancialData={async () => false}
      onLogout={() => {}}
      onSaveCategory={async () => true}
      onDeleteCategory={() => {}}
      reminderPrefs={DEFAULT_REMINDER_PREFS}
      onReminderPrefsChange={() => {}}
      themePreference="light"
      onThemePreferenceChange={() => {}}
    />
  );
}

async function openExtras(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /Informações extras/ }));
}

describe('Perfil: informações extras mascaradas (interface)', () => {
  test('aviso de conta, máscara por padrão e mostrar/ocultar por campo', async () => {
    renderProfile();
    const user = userEvent.setup({ delay: null });
    await openExtras(user);

    expect(screen.getByText(/guardados na sua conta/)).toBeTruthy();
    expect(screen.getByText('•••.982.247-••')).toBeTruthy();
    expect(screen.getByText('m•••@e•••.com')).toBeTruthy();
    expect(screen.queryByText('529.982.247-25')).toBeNull();

    const showCpf = screen.getByRole('button', { name: 'Mostrar CPF / CNPJ' });
    expect(showCpf.className).toContain('min-h-[44px]');
    expect(showCpf.getAttribute('aria-pressed')).toBe('false');
    await user.click(showCpf);

    expect(screen.getByText('529.982.247-25')).toBeTruthy();
    // Só o campo tocado revela; o PIX continua mascarado.
    expect(screen.getByText('m•••@e•••.com')).toBeTruthy();

    await user.click(
      screen.getByRole('button', { name: 'Ocultar CPF / CNPJ' })
    );
    expect(screen.getByText('•••.982.247-••')).toBeTruthy();
    expect(screen.queryByText('529.982.247-25')).toBeNull();
  });

  test('copiar usa o valor real sem revelar e dá feedback', async () => {
    renderProfile();
    const user = userEvent.setup({ delay: null });
    const writeText = mock(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    await openExtras(user);

    const copyPix = screen.getByRole('button', { name: 'Copiar Chave PIX' });
    expect(copyPix.className).toContain('min-h-[44px]');
    await user.click(copyPix);

    await waitFor(
      () => expect(screen.getByText('Copiado: Chave PIX.')).toBeTruthy(),
      { timeout: 5000 }
    );
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]?.[0]).toBe('maria@exemplo.com');
    expect(screen.getByText('m•••@e•••.com')).toBeTruthy();
  });

  test('CPF inválido ao adicionar: erro na seção, sem chamar o servidor', async () => {
    const fetchMock = mock(async () => {
      throw new Error('não deveria chamar o servidor');
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    renderProfile({ ...baseUser, customFields: [] });
    const user = userEvent.setup({ delay: null });
    await openExtras(user);

    fireEvent.change(screen.getByLabelText('Título da nova informação'), {
      target: { value: 'CPF / CNPJ' },
    });
    fireEvent.change(screen.getByLabelText('Valor da nova informação'), {
      target: { value: '52998224724' },
    });
    await user.click(
      screen.getByRole('button', { name: /Adicionar informação ao perfil/ })
    );

    expect(
      await screen.findByText(/Informe um CPF ou CNPJ válido/, undefined, {
        timeout: 5000,
      })
    ).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
