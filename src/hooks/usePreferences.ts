import { useCallback, useEffect, useRef, useState } from 'react';
import { lumenApi, type AuthUser } from '../data/apiClient';
import {
  DEFAULT_REMINDER_PREFS,
  loadReminderPrefs,
  saveReminderPrefs,
  type ReminderKind,
  type ReminderPrefs,
} from '../utils/reminders';
import {
  applyTheme,
  DEFAULT_THEME_PREFERENCE,
  loadThemePreference,
  parseThemePreference,
  resolveTheme,
  saveThemePreference,
  systemPrefersDark,
  THEME_BOOT_KEY,
  type ThemePreference,
} from '../utils/theme';
import type {
  UserPreferences,
  UserPreferencesPatch,
} from '../utils/preferences';

/**
 * Tema + lembretes sincronizados na conta.
 *
 * A conta é a fonte da verdade (consistência entre celular e
 * computador); o localStorage é só cache anti-flash/offline:
 * - ao logar, as preferências da conta vencem e atualizam o cache;
 * - conta que nunca sincronizou (preferences null): sobe o que está
 *   neste aparelho, uma vez;
 * - mudar tema/lembrete aplica na hora (otimista), grava o cache e
 *   manda patch parcial pra conta (merge no servidor);
 * - sem rede/sem conta, o cache continua valendo e nada quebra —
 *   a próxima entrada reconcilia com a conta.
 */
export function usePreferences(
  user: AuthUser | null,
  onAccountPreferences: (preferences: UserPreferences) => void
) {
  const [themePreference, setThemePreference] = useState<ThemePreference>(
    () => {
      try {
        return parseThemePreference(
          window.localStorage.getItem(THEME_BOOT_KEY)
        );
      } catch {
        return DEFAULT_THEME_PREFERENCE;
      }
    }
  );
  const [reminderPrefs, setReminderPrefs] = useState<ReminderPrefs>(
    DEFAULT_REMINDER_PREFS
  );

  const userIdRef = useRef<string | null>(null);
  userIdRef.current = user?.id ?? null;
  const onAccountPreferencesRef = useRef(onAccountPreferences);
  onAccountPreferencesRef.current = onAccountPreferences;
  // Só a resposta do pedido mais recente reconcilia o estado: duas
  // mudanças rápidas não podem se desfazer fora de ordem.
  const requestSeqRef = useRef(0);
  const syncedUserIdRef = useRef<string | null>(null);
  const reminderPrefsRef = useRef(reminderPrefs);
  reminderPrefsRef.current = reminderPrefs;

  const applyLocal = useCallback(
    (userId: string, preferences: UserPreferences) => {
      setThemePreference(preferences.theme);
      setReminderPrefs(preferences.reminders);
      saveThemePreference(userId, preferences.theme);
      saveReminderPrefs(userId, preferences.reminders);
    },
    []
  );

  const pushPatch = useCallback(
    (userId: string, patch: UserPreferencesPatch) => {
      const seq = ++requestSeqRef.current;
      lumenApi
        .updatePreferences(patch)
        .then(({ preferences }) => {
          if (userIdRef.current !== userId) return;
          onAccountPreferencesRef.current(preferences);
          if (seq === requestSeqRef.current) {
            applyLocal(userId, preferences);
          }
        })
        .catch(() => {
          // Offline ou servidor indisponível: a escolha fica no cache
          // deste aparelho e a conta reconcilia na próxima entrada.
        });
    },
    [applyLocal]
  );

  // Reconciliação ao logar (uma vez por conta nesta sessão).
  useEffect(() => {
    if (!user) {
      // Sair e entrar de novo reconcilia de novo (outro aparelho pode
      // ter mudado a preferência nesse meio-tempo).
      syncedUserIdRef.current = null;
      return;
    }
    if (syncedUserIdRef.current === user.id) return;
    syncedUserIdRef.current = user.id;
    if (user.preferences) {
      // Conta vence: aplica e atualiza o cache deste aparelho.
      applyLocal(user.id, user.preferences);
      return;
    }
    // Primeira vez: o que está neste aparelho sobe pra conta.
    const local: UserPreferences = {
      theme: loadThemePreference(user.id),
      reminders: loadReminderPrefs(user.id),
    };
    applyLocal(user.id, local);
    pushPatch(user.id, {
      theme: local.theme,
      reminders: { ...local.reminders },
    });
    // Só na troca de conta: atualizações do objeto user (perfil etc.)
    // não podem reaplicar preferências velhas sobre uma mudança local.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Aplica o tema no <html>; 'system' acompanha o aparelho ao vivo.
  useEffect(() => {
    applyTheme(resolveTheme(themePreference, systemPrefersDark()));
    if (themePreference !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme(resolveTheme('system', media.matches));
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [themePreference]);

  const handleThemePreferenceChange = useCallback(
    (preference: ThemePreference) => {
      setThemePreference(preference);
      const userId = userIdRef.current;
      if (!userId) return;
      saveThemePreference(userId, preference);
      pushPatch(userId, { theme: preference });
    },
    [pushPatch]
  );

  const handleReminderPrefsChange = useCallback(
    (prefs: ReminderPrefs) => {
      const current = reminderPrefsRef.current;
      setReminderPrefs(prefs);
      const userId = userIdRef.current;
      if (!userId) return;
      saveReminderPrefs(userId, prefs);
      // Patch parcial: só o tipo que mudou, para não apagar a
      // escolha feita em outro aparelho.
      const changed: Partial<ReminderPrefs> = {};
      (Object.keys(prefs) as ReminderKind[]).forEach((kind) => {
        if (prefs[kind] !== current[kind]) changed[kind] = prefs[kind];
      });
      if (Object.keys(changed).length > 0) {
        pushPatch(userId, { reminders: changed });
      }
    },
    [pushPatch]
  );

  return {
    themePreference,
    handleThemePreferenceChange,
    reminderPrefs,
    handleReminderPrefsChange,
  };
}
