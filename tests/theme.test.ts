import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_THEME_PREFERENCE,
  parseThemePreference,
  resolveTheme,
  themePreferenceKey,
} from '../src/utils/theme';

describe('tema opcional', () => {
  test('padrão é claro (identidade atual)', () => {
    expect(DEFAULT_THEME_PREFERENCE).toBe('light');
    expect(parseThemePreference(null)).toBe('light');
    expect(parseThemePreference('lixo')).toBe('light');
    expect(parseThemePreference('')).toBe('light');
  });

  test('aceita os três valores válidos', () => {
    expect(parseThemePreference('light')).toBe('light');
    expect(parseThemePreference('dark')).toBe('dark');
    expect(parseThemePreference('system')).toBe('system');
  });

  test('sistema segue o prefers-color-scheme', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  test('claro/escuro ignoram o sistema', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  test('chave de persistência é por usuário', () => {
    expect(themePreferenceKey('user-1')).toBe('lumen-theme:user-1');
  });
});
