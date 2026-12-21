import type { AuthUser } from '../../../data/apiClient';
import type { LumenState } from '../../../data/lumenRepository';
import type { CustomCategory, SectionId } from '../../../types/lumen';
import type { ReminderPrefs } from '../../../utils/reminders';
import type { ThemePreference } from '../../../utils/theme';

export interface ProfileViewProps {
  user: AuthUser;
  state: LumenState;
  /**
   * Modo privacidade: mascara contagens, percentual de completude e
   * a renda no subtítulo do menu, como nas outras telas. Dados de
   * identidade editáveis nos formulários seguem visíveis.
   */
  privacyHidden: boolean;
  onUserUpdated: (user: AuthUser) => void;
  onClearFinancialData: () => Promise<boolean>;
  onLogout: () => void;
  onNavigate?: (section: SectionId) => void;
  /**
   * Avisa o App se há digitação não salva no Perfil, para trocar de
   * aba (que desmonta o Perfil) pedir confirmação antes de perder.
   */
  onDirtyChange?: (dirty: boolean) => void;
  /** Abre o modal de importação de extrato sem sair do Perfil. */
  onOpenImport?: () => void;
  onSaveCategory: (
    input: Omit<CustomCategory, 'id' | 'createdAt'>,
    existingId?: string
  ) => Promise<boolean>;
  onDeleteCategory: (category: CustomCategory) => void;
  reminderPrefs: ReminderPrefs;
  onReminderPrefsChange: (prefs: ReminderPrefs) => void;
  themePreference: ThemePreference;
  onThemePreferenceChange: (preference: ThemePreference) => void;
}

export type ProfileSection =
  | 'dados'
  | 'extras'
  | 'seguranca'
  | 'controle'
  | 'categorias'
  | 'lembretes'
  | 'tema'
  | 'exportar'
  | 'sobre';
