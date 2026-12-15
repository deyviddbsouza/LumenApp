import { describe, expect, test } from 'bun:test';
import {
  PAGE_HIDDEN_CLASS,
  syncPageHiddenClass,
} from '../src/hooks/usePageVisibility';

function fakeDocument(hidden: boolean) {
  const classes = new Set<string>();
  return {
    hidden,
    classes,
    documentElement: {
      classList: {
        toggle(name: string, force?: boolean) {
          if (force) classes.add(name);
          else classes.delete(name);
          return classes.has(name);
        },
        remove(name: string) {
          classes.delete(name);
        },
      },
    },
  };
}

describe('syncPageHiddenClass', () => {
  test('aba oculta aplica a classe que pausa as animações', () => {
    const doc = fakeDocument(true);
    syncPageHiddenClass(doc as never);
    expect(doc.classes.has(PAGE_HIDDEN_CLASS)).toBe(true);
  });

  test('aba visível remove a classe (animações retomam)', () => {
    const doc = fakeDocument(false);
    doc.classes.add(PAGE_HIDDEN_CLASS);
    syncPageHiddenClass(doc as never);
    expect(doc.classes.has(PAGE_HIDDEN_CLASS)).toBe(false);
  });

  test('sincronizar de novo não duplica nem alterna errado', () => {
    const doc = fakeDocument(true);
    syncPageHiddenClass(doc as never);
    syncPageHiddenClass(doc as never);
    expect([...doc.classes]).toEqual([PAGE_HIDDEN_CLASS]);
  });
});
