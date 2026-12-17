/**
 * Interface: dois itens menores —
 * 1) enterKeyHint nos campos: teclado móvel mostra
 *    "Próximo"/"Ir"/"Concluir"/"Buscar" conforme a posição no
 *    formulário, e Enter em campo "next" avança o foco em vez de
 *    submeter no meio do preenchimento.
 * 2) Indicador de "Sem conexão": aparece offline ou quando a rede
 *    falha com o aparelho "online", some ao voltar, e o erro de
 *    envio offline é específico (sem promessa de fila/sincronização).
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { AuthScreen } from '../../src/components/AuthScreen';
import { OfflineIndicator } from '../../src/components/OfflineIndicator';
import {
  NETWORK_REACHABLE_EVENT,
  NETWORK_UNREACHABLE_EVENT,
  OFFLINE_SAVE_MESSAGE,
  isNetworkError,
  saveErrorMessage,
} from '../../src/utils/connection';
import { installEnterKeyNext } from '../../src/utils/enterKeyNext';
import { markHasEntered } from '../../src/utils/returningUser';

describe('enterKeyHint (interface)', () => {
  test('login: e-mail é next, senha é go; cadastro: nome/e-mail/senha next', () => {
    markHasEntered();
    render(<AuthScreen onAuthenticated={() => {}} />);
    expect(screen.getByLabelText('E-mail').getAttribute('enterkeyhint')).toBe(
      'next'
    );
    expect(screen.getByLabelText('Senha').getAttribute('enterkeyhint')).toBe(
      'go'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(
      screen.getByLabelText('Nome completo').getAttribute('enterkeyhint')
    ).toBe('next');
    expect(screen.getByLabelText('E-mail').getAttribute('enterkeyhint')).toBe(
      'next'
    );
    expect(screen.getByLabelText('Senha').getAttribute('enterkeyhint')).toBe(
      'next'
    );
  });

  test('esqueci a senha: e-mail único é go', () => {
    markHasEntered();
    render(<AuthScreen onAuthenticated={() => {}} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Esqueci minha senha' })
    );
    expect(screen.getByLabelText('E-mail').getAttribute('enterkeyhint')).toBe(
      'go'
    );
  });

  test('Enter em campo next avança o foco e não submete; done não é interceptado', () => {
    installEnterKeyNext();
    let submits = 0;
    render(
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submits += 1;
        }}
      >
        <label>
          Primeiro
          <input enterKeyHint="next" />
        </label>
        <label>
          Segundo
          <input enterKeyHint="next" />
        </label>
        <label>
          Último
          <input enterKeyHint="done" />
        </label>
        <button type="submit">Salvar</button>
      </form>
    );
    const first = screen.getByLabelText('Primeiro');
    const second = screen.getByLabelText('Segundo');
    const last = screen.getByLabelText('Último');

    first.focus();
    fireEvent.keyDown(first, { key: 'Enter' });
    expect(document.activeElement).toBe(second);
    expect(submits).toBe(0);

    fireEvent.keyDown(second, { key: 'Enter' });
    expect(document.activeElement).toBe(last);
    expect(submits).toBe(0);

    // done: o ouvinte não chama preventDefault (ação natural fica).
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    last.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  test('[estático] todo campo de texto tem enterKeyHint', () => {
    const tsxFiles = (dir: string): string[] =>
      readdirSync(new URL(`../../${dir}`, import.meta.url), {
        withFileTypes: true,
      }).flatMap((entry) =>
        entry.isDirectory()
          ? tsxFiles(`${dir}/${entry.name}`)
          : entry.name.endsWith('.tsx')
            ? [`${dir}/${entry.name}`]
            : []
      );

    const missing: string[] = [];
    for (const file of tsxFiles('src')) {
      const source = readFileSync(
        new URL(`../../${file}`, import.meta.url),
        'utf8'
      ).replace(/\/\*[\s\S]*?\*\//g, '');
      for (const match of source.matchAll(/<(input|textarea)\b/g)) {
        const chunk = source.slice(match.index, match.index + 1200);
        const head = chunk.split('className=')[0] ?? chunk;
        if (/type="(checkbox|file|hidden|radio)"/.test(head)) continue;
        if (!head.includes('enterKeyHint')) {
          const line = source.slice(0, match.index).split('\n').length;
          missing.push(`${file}:${line}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('Sem conexão (interface)', () => {
  test('offline mostra o indicador com aviso de salvamento; voltar some', () => {
    render(<OfflineIndicator />);
    expect(screen.queryByText(/Sem conexão/)).toBeNull();

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Sem conexão');
    expect(status.textContent).toContain('alterações podem não salvar');

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByText(/Sem conexão/)).toBeNull();
  });

  test('rede falhando com aparelho online acende; resposta do servidor apaga', () => {
    render(<OfflineIndicator />);
    act(() => {
      window.dispatchEvent(new CustomEvent(NETWORK_UNREACHABLE_EVENT));
    });
    expect(screen.getByRole('status').textContent).toContain(
      'Sem conexão com o servidor'
    );

    act(() => {
      window.dispatchEvent(new CustomEvent(NETWORK_REACHABLE_EVENT));
    });
    expect(screen.queryByText(/Sem conexão/)).toBeNull();
  });

  test('erro marcado como rede vira mensagem específica; erro do servidor, não', () => {
    // O cliente de API marca falha de rede com network: true (guarda
    // estática abaixo). Importar o cliente aqui não é confiável: o
    // teste de Desfazer registra mock.module dele para a suíte toda.
    const networkError = Object.assign(new Error('Sem conexão'), {
      network: true,
    });
    expect(isNetworkError(networkError)).toBe(true);
    expect(saveErrorMessage(networkError, 'Não foi possível salvar.')).toBe(
      OFFLINE_SAVE_MESSAGE
    );
    const serverError = new Error('O servidor teve um problema agora.');
    expect(isNetworkError(serverError)).toBe(false);
    expect(saveErrorMessage(serverError, 'Não foi possível salvar.')).toBe(
      'Não foi possível salvar.'
    );
  });

  test('[estático] cliente de API avisa rede inalcançável e alcançável', () => {
    const api = readFileSync(
      new URL('../../src/data/apiClient.ts', import.meta.url),
      'utf8'
    );
    expect(api).toContain('notifyNetworkUnreachable()');
    expect(api).toContain('notifyNetworkReachable()');
    // Sem conexão, só o indicador avisa: o banner de erro de
    // sincronização não duplica o mesmo aviso.
    const app = readFileSync(
      new URL('../../src/App.tsx', import.meta.url),
      'utf8'
    );
    expect(app).toContain('syncError && !loadingData && !isOffline');
    // Falha de rede marcada; timeout/resposta do servidor, não.
    expect(api).toContain('network = false');
  });

  test('mensagem offline é específica e não promete sincronização', () => {
    expect(OFFLINE_SAVE_MESSAGE).toContain('Sem conexão');
    expect(OFFLINE_SAVE_MESSAGE).toContain('não foi salvo');
    expect(OFFLINE_SAVE_MESSAGE.toLowerCase()).not.toContain('sincroniz');
    expect(OFFLINE_SAVE_MESSAGE.toLowerCase()).not.toContain('fila');
  });
});
