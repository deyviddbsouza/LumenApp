import { describe, expect, test } from 'bun:test';
import {
  ErrorBoundary,
  type ErrorBoundaryProps,
  type ErrorBoundaryState,
} from '../src/components/ErrorBoundary';

/**
 * Testa a lógica do boundary sem montar DOM: instancia a classe,
 * substitui o setState por uma aplicação direta no estado e exercita
 * getDerivedStateFromError / reset por resetKeys.
 */
function makeBoundary(props: Partial<ErrorBoundaryProps> = {}) {
  const boundary = new ErrorBoundary({ children: null, ...props });
  boundary.setState = ((
    partial:
      | Partial<ErrorBoundaryState>
      | ((state: ErrorBoundaryState) => Partial<ErrorBoundaryState>)
  ) => {
    const next =
      typeof partial === 'function' ? partial(boundary.state) : partial;
    boundary.state = { ...boundary.state, ...next };
  }) as typeof boundary.setState;
  return boundary;
}

describe('ErrorBoundary', () => {
  test('começa sem erro e renderiza os filhos', () => {
    const boundary = makeBoundary({ children: 'conteúdo' });
    expect(boundary.state.hasError).toBe(false);
    expect(boundary.render()).toBe('conteúdo');
  });

  test('getDerivedStateFromError marca o estado de erro', () => {
    expect(ErrorBoundary.getDerivedStateFromError()).toEqual({
      hasError: true,
    });
  });

  test('com erro, renderiza o fallback em vez dos filhos', () => {
    const boundary = makeBoundary({ children: 'conteúdo' });
    boundary.state = ErrorBoundary.getDerivedStateFromError();
    expect(boundary.render()).not.toBe('conteúdo');
    expect(boundary.render()).not.toBeNull();
  });

  test('fallback customizado (null) esconde o trecho que falhou', () => {
    const boundary = makeBoundary({ children: 'conteúdo', fallback: null });
    boundary.state = { hasError: true };
    expect(boundary.render()).toBeNull();
  });

  test('trocar resetKeys limpa o fallback automaticamente', () => {
    const boundary = makeBoundary({ resetKeys: ['overview'] });
    boundary.state = { hasError: true };
    Object.assign(boundary.props, { resetKeys: ['transactions'] });
    boundary.componentDidUpdate({ children: null, resetKeys: ['overview'] });
    expect(boundary.state.hasError).toBe(false);
  });

  test('resetKeys iguais não limpam o fallback', () => {
    const boundary = makeBoundary({ resetKeys: ['overview', 12] });
    boundary.state = { hasError: true };
    boundary.componentDidUpdate({
      children: null,
      resetKeys: ['overview', 12],
    });
    expect(boundary.state.hasError).toBe(true);
  });

  test('sem erro, trocar resetKeys não faz nada', () => {
    const boundary = makeBoundary({ resetKeys: ['a'] });
    Object.assign(boundary.props, { resetKeys: ['b'] });
    boundary.componentDidUpdate({ children: null, resetKeys: ['a'] });
    expect(boundary.state.hasError).toBe(false);
  });
});
