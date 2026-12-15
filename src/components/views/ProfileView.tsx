import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Briefcase,
  Calendar,
  Check,
  ChevronRight,
  CreditCard,
  Download,
  FileUp,
  KeyRound,
  LogOut,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Save,
  Repeat,
  ShieldAlert,
  Tag,
  Trash2,
  User,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { lumenApi, type AuthUser } from '../../data/apiClient';
import type { LumenState } from '../../data/lumenRepository';
import type {
  CategoryKind,
  CustomCategory,
  ProfileCustomField,
  SectionId,
} from '../../types/lumen';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  formatBRL,
  formatCentsToInput,
  formatCityUFOnBlur,
  formatCurrencyInputLive,
  formatCustomFieldValueLive,
  formatFullDateBR,
  formatPhoneBRInput,
  formatTitleCaseBR,
  getCustomFieldPlaceholder,
  parseBRLInputToCents,
} from '../../utils/formatters';
import {
  getPasswordChecks,
  validateEmail,
  validateFullName,
  validatePassword,
} from '../../utils/authValidation';
import {
  CATEGORY_ICON_KEYS,
  CATEGORY_ICON_LABELS,
  validateCategoryInput,
} from '../../utils/categories';
import { CATEGORY_ICON_BY_KEY, categoryIcon } from '../categoryIcons';
import type { ReminderKind, ReminderPrefs } from '../../utils/reminders';

interface ProfileViewProps {
  user: AuthUser;
  state: LumenState;
  onUserUpdated: (user: AuthUser) => void;
  onClearFinancialData: () => Promise<boolean>;
  onLogout: () => void;
  onNavigate?: (section: SectionId) => void;
  onSaveCategory: (
    input: Omit<CustomCategory, 'id' | 'createdAt'>,
    existingId?: string
  ) => Promise<boolean>;
  onDeleteCategory: (category: CustomCategory) => void;
  reminderPrefs: ReminderPrefs;
  onReminderPrefsChange: (prefs: ReminderPrefs) => void;
}

type ProfileSection =
  | 'dados'
  | 'extras'
  | 'seguranca'
  | 'controle'
  | 'categorias'
  | 'lembretes';

const REMINDER_TOGGLES: Array<{
  kind: ReminderKind;
  label: string;
  subtitle: string;
}> = [
  {
    kind: 'card-due',
    label: 'Fatura vencendo',
    subtitle: 'Aviso 3 dias antes, no dia e se vencer',
  },
  {
    kind: 'overdue-pending',
    label: 'Pendente vencido',
    subtitle: 'Lançamento pendente que passou da data',
  },
  {
    kind: 'budget-limit',
    label: 'Orçamento no limite',
    subtitle: 'Ao atingir 80% e 100% do planejado',
  },
];

const AVATAR_SWATCHES = [
  { color: '#0F172A', label: 'Preto' },
  { color: '#334155', label: 'Grafite' },
  { color: '#D97706', label: 'Âmbar' },
  { color: '#0284C7', label: 'Azul' },
  { color: '#0D9488', label: 'Verde' },
  { color: '#7C3AED', label: 'Violeta' },
];

const SUGGESTED_CUSTOM_LABELS = [
  'Chave PIX',
  'CPF / CNPJ',
  'Banco principal',
  'Contato de emergência',
  'Objetivo anual',
];

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  state,
  onUserUpdated,
  onClearFinancialData,
  onLogout,
  onNavigate,
  onSaveCategory,
  onDeleteCategory,
  reminderPrefs,
  onReminderPrefsChange,
}) => {
  const [openSection, setOpenSection] = useState<ProfileSection | null>(null);
  const sectionContentRef = useRef<HTMLDivElement>(null);
  const openProfileSection = (section: ProfileSection) => {
    const opening = openSection !== section;
    setOpenSection(opening ? section : null);
    // No mobile o conteúdo abre abaixo do menu: rola até ele (só ao abrir).
    if (opening) {
      requestAnimationFrame(() => {
        if (window.innerWidth < 1024) {
          sectionContentRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }
  };
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [phone, setPhone] = useState(formatPhoneBRInput(user.phone ?? ''));
  const [city, setCity] = useState(user.city ?? '');
  const [occupation, setOccupation] = useState(user.occupation ?? '');
  const [birthDate, setBirthDate] = useState(user.birthDate ?? '');
  const [incomeInput, setIncomeInput] = useState(
    user.monthlyIncomeCents !== null && user.monthlyIncomeCents !== undefined
      ? formatCentsToInput(user.monthlyIncomeCents)
      : ''
  );
  const [bio, setBio] = useState(user.bio ?? '');
  const [customFields, setCustomFields] = useState<ProfileCustomField[]>(
    user.customFields ?? []
  );

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Custom field add/edit state
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldValue, setNewFieldValue] = useState('');
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [savingCustomField, setSavingCustomField] = useState(false);
  const [editFieldLabel, setEditFieldLabel] = useState('');
  const [editFieldValue, setEditFieldValue] = useState('');

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [passwordSubmitted, setPasswordSubmitted] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Categorias personalizadas
  const [categoryFormOpen, setCategoryFormOpen] = useState(false);
  const [editingCategory, setEditingCategory] =
    useState<CustomCategory | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const [categoryKind, setCategoryKind] = useState<CategoryKind>('expense');
  const [categoryIconKey, setCategoryIconKey] = useState<string>('tag');
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [savingCategory, setSavingCategory] = useState(false);

  const openNewCategory = () => {
    setEditingCategory(null);
    setCategoryName('');
    setCategoryKind('expense');
    setCategoryIconKey('tag');
    setCategoryError(null);
    setCategoryFormOpen(true);
  };

  const openEditCategory = (category: CustomCategory) => {
    setEditingCategory(category);
    setCategoryName(category.name);
    setCategoryKind(category.kind);
    setCategoryIconKey(category.icon);
    setCategoryError(null);
    setCategoryFormOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const validated = validateCategoryInput(
      { name: categoryName, kind: categoryKind, icon: categoryIconKey },
      state.categories,
      editingCategory?.id
    );
    if (typeof validated === 'string') {
      setCategoryError(validated);
      return;
    }
    setSavingCategory(true);
    setCategoryError(null);
    let ok = false;
    try {
      ok = await onSaveCategory(validated, editingCategory?.id);
    } catch {
      setCategoryError('Não foi possível salvar a categoria. Tente de novo.');
    } finally {
      setSavingCategory(false);
    }
    if (ok) {
      setCategoryFormOpen(false);
      setEditingCategory(null);
    }
  };

  // Danger zone state
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const syncedUserIdRef = useRef(user.id);
  useEffect(() => {
    // Só ressincroniza ao trocar de usuário: updates externos (ex.: cor do
    // avatar) não podem apagar o que foi digitado e ainda não salvo.
    if (syncedUserIdRef.current === user.id) return;
    syncedUserIdRef.current = user.id;
    setName(user.name);
    setEmail(user.email);
    setPhone(formatPhoneBRInput(user.phone ?? ''));
    setCity(user.city ?? '');
    setOccupation(user.occupation ?? '');
    setBirthDate(user.birthDate ?? '');
    setIncomeInput(
      user.monthlyIncomeCents !== null && user.monthlyIncomeCents !== undefined
        ? formatCentsToInput(user.monthlyIncomeCents)
        : ''
    );
    setBio(user.bio ?? '');
    setCustomFields(user.customFields ?? []);
  }, [user]);

  const initials = user.name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  const completeness = useMemo(() => {
    const checks = [
      Boolean(user.name.trim()),
      Boolean(user.phone?.trim()),
      Boolean(user.city?.trim()),
      Boolean(user.occupation?.trim()),
      Boolean(user.birthDate?.trim()),
      user.monthlyIncomeCents !== null && user.monthlyIncomeCents !== undefined,
      Boolean(user.bio?.trim()),
      (user.customFields?.length ?? 0) > 0,
    ];
    const done = checks.filter(Boolean).length;
    return Math.round((done / checks.length) * 100);
  }, [user]);

  const nameValidation = useMemo(() => validateFullName(name), [name]);
  const emailValidation = useMemo(() => validateEmail(email), [email]);
  const newPasswordValidation = useMemo(
    () => validatePassword(newPassword),
    [newPassword]
  );
  const newPasswordChecks = useMemo(
    () => getPasswordChecks(newPassword),
    [newPassword]
  );

  const handleSaveCoreProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameValidation.valid) {
      setProfileFeedback({
        type: 'err',
        text:
          nameValidation.error ??
          'Informe seu nome completo com pelo menos primeiro e segundo nome.',
      });
      return;
    }

    if (!emailValidation.valid) {
      setProfileFeedback({
        type: 'err',
        text: emailValidation.error ?? 'Informe um e-mail válido.',
      });
      return;
    }

    const parsedIncome = incomeInput.trim()
      ? parseBRLInputToCents(incomeInput)
      : null;
    if (incomeInput.trim() && (parsedIncome === null || parsedIncome < 0)) {
      setProfileFeedback({
        type: 'err',
        text: 'Informe um valor de renda mensal válido.',
      });
      return;
    }

    setSavingProfile(true);
    setProfileFeedback(null);
    try {
      const normalizedCity = city.trim() ? formatCityUFOnBlur(city) : null;
      const normalizedOccupation = occupation.trim()
        ? formatTitleCaseBR(occupation)
        : null;
      const normalizedPhone = phone.trim() ? formatPhoneBRInput(phone) : null;

      const res = await lumenApi.updateProfile({
        name: nameValidation.normalized,
        email: emailValidation.normalized,
        phone: normalizedPhone,
        city: normalizedCity,
        occupation: normalizedOccupation,
        birthDate: birthDate.trim() ? birthDate.trim() : null,
        monthlyIncomeCents: parsedIncome,
        bio: bio.trim() ? bio.trim() : null,
      });
      onUserUpdated(res.user);
      setProfileFeedback({
        type: 'ok',
        text: 'Suas informações do perfil foram salvas com sucesso.',
      });
    } catch (err) {
      setProfileFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Erro ao salvar informações do perfil.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleClearSingleField = async (
    field:
      | 'phone'
      | 'city'
      | 'occupation'
      | 'birthDate'
      | 'monthlyIncomeCents'
      | 'bio'
  ) => {
    setSavingProfile(true);
    setProfileFeedback(null);
    try {
      const res = await lumenApi.updateProfile({ [field]: null });
      onUserUpdated(res.user);
      setProfileFeedback({
        type: 'ok',
        text: 'Informação removida do seu perfil.',
      });
    } catch (err) {
      setProfileFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao apagar campo.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleClearAllOptionalFields = async () => {
    setSavingProfile(true);
    setProfileFeedback(null);
    try {
      const res = await lumenApi.updateProfile({
        phone: null,
        city: null,
        occupation: null,
        birthDate: null,
        monthlyIncomeCents: null,
        bio: null,
        customFields: [],
      });
      onUserUpdated(res.user);
      setProfileFeedback({
        type: 'ok',
        text: 'Todas as informações opcionais do perfil foram apagadas.',
      });
    } catch (err) {
      setProfileFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Erro ao apagar informações opcionais.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSelectAvatarColor = async (color: string) => {
    try {
      const res = await lumenApi.updateProfile({ avatarColor: color });
      onUserUpdated(res.user);
    } catch {
      setProfileFeedback({
        type: 'err',
        text: 'Não foi possível trocar a cor do avatar. Tente de novo.',
      });
    }
  };

  const handleAddCustomField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCustomField || !newFieldLabel.trim() || !newFieldValue.trim()) return;
    setSavingCustomField(true);
    const nextList: ProfileCustomField[] = [
      ...customFields,
      {
        id: `pf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: newFieldLabel.trim(),
        value: newFieldValue.trim(),
      },
    ];
    try {
      const res = await lumenApi.updateProfile({ customFields: nextList });
      setCustomFields(nextList);
      onUserUpdated(res.user);
      setNewFieldLabel('');
      setNewFieldValue('');
      setProfileFeedback({
        type: 'ok',
        text: 'Nova informação adicionada ao perfil.',
      });
    } catch (err) {
      setProfileFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao adicionar informação.',
      });
    } finally {
      setSavingCustomField(false);
    }
  };

  const handleSaveEditedCustomField = async (fieldId: string) => {
    if (savingCustomField || !editFieldLabel.trim() || !editFieldValue.trim()) return;
    setSavingCustomField(true);
    const nextList = customFields.map((f) =>
      f.id === fieldId
        ? { ...f, label: editFieldLabel.trim(), value: editFieldValue.trim() }
        : f
    );
    try {
      const res = await lumenApi.updateProfile({ customFields: nextList });
      setCustomFields(nextList);
      onUserUpdated(res.user);
      setEditingFieldId(null);
      setProfileFeedback({
        type: 'ok',
        text: 'Informação atualizada com sucesso.',
      });
    } catch (err) {
      setProfileFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao atualizar informação.',
      });
    } finally {
      setSavingCustomField(false);
    }
  };

  const handleDeleteCustomField = async (fieldId: string) => {
    if (savingCustomField) return;
    setSavingCustomField(true);
    const nextList = customFields.filter((f) => f.id !== fieldId);
    try {
      const res = await lumenApi.updateProfile({ customFields: nextList });
      setCustomFields(nextList);
      onUserUpdated(res.user);
      setProfileFeedback({
        type: 'ok',
        text: 'Informação removida.',
      });
    } catch (err) {
      setProfileFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao remover informação.',
      });
    } finally {
      setSavingCustomField(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordSubmitted(true);
    setPasswordFeedback(null);

    if (!currentPassword) {
      setPasswordFeedback({
        type: 'err',
        text: 'Informe sua senha atual.',
      });
      return;
    }
    if (!newPasswordValidation.valid) {
      setPasswordFeedback({
        type: 'err',
        text: newPasswordValidation.error ?? 'A nova senha não atende aos requisitos.',
      });
      return;
    }

    setSavingPassword(true);
    try {
      await lumenApi.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setPasswordSubmitted(false);
      setPasswordFeedback({
        type: 'ok',
        text: 'Senha alterada com sucesso.',
      });
    } catch (err) {
      setPasswordFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao alterar senha.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deletePhrase.trim().toUpperCase() !== 'EXCLUIR') return;
    setDeletingAccount(true);
    try {
      await lumenApi.deleteAccountProfile();
      onLogout();
    } catch {
      setDeletingAccount(false);
      setProfileFeedback({
        type: 'err',
        text: 'Não foi possível excluir a conta. Tente de novo.',
      });
    }
  };

  const menuItem = (
    icon: React.ReactNode,
    label: string,
    subtitle: string | null,
    onClick: () => void,
    active = false
  ) => (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={active}
      className={`w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer transition-colors hover:bg-[#F8FAFC] ${
        active ? 'bg-amber-50/70' : ''
      }`}
    >
      <span className="h-10 w-10 shrink-0 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-[#0F172A] truncate">
          {label}
        </span>
        {subtitle && (
          <span className="block text-xs text-[#64748B] truncate">{subtitle}</span>
        )}
      </span>
      <ChevronRight
        className={`h-4 w-4 shrink-0 text-[#94A3B8] transition-transform ${
          active ? 'rotate-90' : ''
        }`}
        aria-hidden="true"
      />
    </button>
  );

  const menuGroup = (title: string, items: React.ReactNode) => (
    <div>
      <h3 className="px-1 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
        {title}
      </h3>
      <div className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 divide-y divide-[#F1F5F9] overflow-hidden">
        {items}
      </div>
    </div>
  );

  return (
    <div className="lumen-stagger space-y-4 sm:space-y-6">
      {/* Topo claro na identidade Lumen */}
      <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6">
        <div className="flex flex-col items-center text-center gap-3">
          <div
            className="h-20 w-20 sm:h-24 sm:w-24 rounded-full flex items-center justify-center text-white font-display font-bold text-2xl sm:text-3xl shrink-0 ring-4 ring-amber-400/70 shadow-sm"
            style={{ backgroundColor: user.avatarColor || '#0F172A' }}
          >
            {initials || 'U'}
          </div>
          <div className="min-w-0 w-full max-w-full space-y-1">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0F172A] truncate">
              {user.name}
            </h2>
            <p className="text-sm text-[#64748B] truncate">{user.email}</p>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
              <UserCheck className="h-3 w-3" aria-hidden="true" />
              Conta privada ativa
            </span>
          </div>
          <div className="flex flex-wrap justify-center items-center gap-x-4 gap-y-1 text-xs text-[#475569]">
            {user.occupation && (
              <span className="inline-flex items-center gap-1 max-w-full break-words">
                <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
                {user.occupation}
              </span>
            )}
            {user.city && (
              <span className="inline-flex items-center gap-1 max-w-full break-words">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {user.city}
              </span>
            )}
            {user.phone && (
              <span className="inline-flex items-center gap-1 font-numbers">
                <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                {user.phone}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              Desde {formatFullDateBR(user.createdAt.slice(0, 10))}
            </span>
          </div>

          {/* Cor do avatar */}
          <div className="flex flex-wrap justify-center items-center gap-2 pt-1">
            <span className="text-[11px] text-[#64748B] mr-1">Cor do perfil:</span>
            {AVATAR_SWATCHES.map((sw) => {
              const selected = user.avatarColor === sw.color;
              return (
                <button
                  key={sw.color}
                  type="button"
                  onClick={() => handleSelectAvatarColor(sw.color)}
                  title={sw.label}
                  aria-label={`Selecionar cor ${sw.label}`}
                  aria-pressed={selected}
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full cursor-pointer"
                >
                  <span
                    aria-hidden="true"
                    className={`h-5 w-5 rounded-full border-2 transition-transform ${
                      selected
                        ? 'border-amber-500 scale-115 shadow-sm'
                        : 'border-[#E2E8F0]'
                    }`}
                    style={{ backgroundColor: sw.color }}
                  />
                </button>
              );
            })}
          </div>

          {/* Estatísticas */}
          <div className="grid grid-cols-3 gap-2 pt-2 text-center w-full max-w-sm">
            <div className="rounded-2xl bg-[#F8FAFC] py-2.5 px-1">
              <span className="font-numbers text-base font-bold text-[#0F172A] block">
                {state.accounts.length}
              </span>
              <span className="text-[10px] text-[#64748B]">Contas</span>
            </div>
            <div className="rounded-2xl bg-[#F8FAFC] py-2.5 px-1">
              <span className="font-numbers text-base font-bold text-[#0F172A] block">
                {state.cards.length}
              </span>
              <span className="text-[10px] text-[#64748B]">Cartões</span>
            </div>
            <div className="rounded-2xl bg-[#F8FAFC] py-2.5 px-1">
              <span className="font-numbers text-base font-bold text-[#0F172A] block">
                {state.transactions.length}
              </span>
              <span className="text-[10px] text-[#64748B]">Registros</span>
            </div>
          </div>

          {/* Completude do perfil */}
          <div className="w-full max-w-sm space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#475569] font-medium">
                Completude do perfil
              </span>
              <span className="font-numbers font-bold text-amber-600">
                {completeness}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
              <div
                className="lumen-progress-bar h-full rounded-full bg-amber-500"
                style={{ width: `${completeness}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {profileFeedback && (
        <div
          role={profileFeedback.type === 'err' ? 'alert' : 'status'}
          className={`rounded-2xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
            profileFeedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{profileFeedback.text}</span>
          <button
            type="button"
            onClick={() => setProfileFeedback(null)}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full hover:bg-black/5 cursor-pointer shrink-0"
            aria-label="Fechar aviso"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-4 sm:gap-6 items-start">
        {/* Menu em grupos */}
        <div className="space-y-4">
          {menuGroup(
            'Conta',
            <>
              {menuItem(
                <User className="h-5 w-5" aria-hidden="true" />,
                'Dados pessoais',
                'Nome, telefone, cidade e objetivo',
                () => openProfileSection('dados'),
                openSection === 'dados'
              )}
              {menuItem(
                <Wallet className="h-5 w-5" aria-hidden="true" />,
                'Renda mensal',
                user.monthlyIncomeCents !== null &&
                  user.monthlyIncomeCents !== undefined
                  ? formatBRL(user.monthlyIncomeCents)
                  : 'Não informada',
                () => openProfileSection('dados'),
                openSection === 'dados'
              )}
              {menuItem(
                <Plus className="h-5 w-5" aria-hidden="true" />,
                'Informações extras',
                'Chave PIX, referências e outros dados livres',
                () => openProfileSection('extras'),
                openSection === 'extras'
              )}
              {menuItem(
                <KeyRound className="h-5 w-5" aria-hidden="true" />,
                'Segurança',
                'Senha de acesso',
                () => openProfileSection('seguranca'),
                openSection === 'seguranca'
              )}
            </>
          )}

          {menuGroup(
            'App',
            <>
              {onNavigate &&
                menuItem(
                  <CreditCard className="h-5 w-5" aria-hidden="true" />,
                  'Contas e cartões',
                  null,
                  () => onNavigate('accounts')
                )}
              {onNavigate &&
                menuItem(
                  <Repeat className="h-5 w-5" aria-hidden="true" />,
                  'Assinaturas',
                  'Ficam em Contas e cartões',
                  () => onNavigate('accounts')
                )}
              {menuItem(
                <Bell className="h-5 w-5" aria-hidden="true" />,
                'Lembretes',
                'Avisos na tela principal',
                () => openProfileSection('lembretes'),
                openSection === 'lembretes'
              )}
              {menuItem(
                <Tag className="h-5 w-5" aria-hidden="true" />,
                'Categorias',
                state.categories.length === 0
                  ? 'Crie as suas, além das padrão'
                  : `${state.categories.length} personalizada${state.categories.length === 1 ? '' : 's'}`,
                () => openProfileSection('categorias'),
                openSection === 'categorias'
              )}
              {onNavigate &&
                menuItem(
                  <FileUp className="h-5 w-5" aria-hidden="true" />,
                  'Importar extrato',
                  'OFX ou CSV do banco, em Transações',
                  () => onNavigate('transactions')
                )}
            </>
          )}

          {menuGroup(
            'Dados',
            <>
              {onNavigate &&
                menuItem(
                  <Download className="h-5 w-5" aria-hidden="true" />,
                  'Exportar dados',
                  'CSV em Transações',
                  () => onNavigate('transactions')
                )}
              {menuItem(
                <Trash2 className="h-5 w-5" aria-hidden="true" />,
                'Limpar meus dados',
                'Apaga lançamentos, contas e cartões, com confirmação',
                () => openProfileSection('controle'),
                openSection === 'controle'
              )}
            </>
          )}

          <div className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 overflow-hidden">
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center gap-3 px-4 py-3.5 text-left cursor-pointer transition-colors hover:bg-rose-50"
            >
              <span className="h-10 w-10 shrink-0 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center">
                <LogOut className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-sm font-semibold text-rose-700">
                Sair da conta
              </span>
            </button>
          </div>
        </div>

        {/* Seção aberta */}
        <div ref={sectionContentRef} className="scroll-mt-4 min-w-0">
          {openSection === null && (
            <div className="lumen-card rounded-3xl border border-dashed border-[#E2E8F0] bg-white p-6 sm:p-8 text-center">
              <User className="h-6 w-6 text-[#64748B] mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#1E293B]">
                Toque em um item do menu
              </p>
              <p className="mt-1 text-xs text-[#475569]">
                Dados pessoais, segurança e controle da conta abrem aqui.
              </p>
            </div>
          )}
          {openSection === 'dados' && (
    <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 sm:pb-4 border-b border-[#F1F5F9]">
        <div>
          <h3 className="text-[15px] font-bold text-[#334155]">
            Informações Pessoais e Financeiras
          </h3>
          <p className="text-xs text-[#475569]">
            Adicione, altere ou apague individualmente qualquer informação do seu cadastro
          </p>
        </div>
        <button
          type="button"
          onClick={handleClearAllOptionalFields}
          disabled={savingProfile}
          className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] hover:border-rose-300 hover:bg-rose-50 px-3 py-1.5 text-xs font-medium text-[#475569] hover:text-rose-700 transition-colors cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Apagar opcionais</span>
        </button>
      </div>

      <form onSubmit={handleSaveCoreProfile} noValidate className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="prof-name"
              className="block text-xs font-semibold text-[#1E293B] mb-1.5"
            >
              Nome completo (primeiro e segundo nome)
            </label>
            <input
              id="prof-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setName((prev) => formatTitleCaseBR(prev))}
              placeholder="Ex: Maria Silva"
              className={`w-full rounded-lg border px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus:ring-2 ${
                !nameValidation.valid
                  ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20 focus:border-rose-500'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] focus:ring-[#0F172A]/30 focus:border-[#0F172A]'
              }`}
            />
            {!nameValidation.valid && nameValidation.error && (
              <p className="mt-1 text-[11px] font-medium text-rose-700">
                {nameValidation.error}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="prof-email"
              className="block text-xs font-semibold text-[#1E293B] mb-1.5"
            >
              E-mail da conta
            </label>
            <input
              id="prof-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setEmail((prev) => prev.trim().toLowerCase())}
              placeholder="voce@exemplo.com"
              className={`w-full rounded-lg border px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus:ring-2 ${
                !emailValidation.valid
                  ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20 focus:border-rose-500'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] focus:ring-[#0F172A]/30 focus:border-[#0F172A]'
              }`}
            />
            {!emailValidation.valid && emailValidation.error && (
              <p className="mt-1 text-[11px] font-medium text-rose-700">
                {emailValidation.error}
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-phone"
                className="text-xs font-semibold text-[#1E293B]"
              >
                Telefone / WhatsApp
              </label>
              {user.phone && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('phone')}
                  className="text-[11px] font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <input
              id="prof-phone"
              type="tel"
              inputMode="tel"
              maxLength={15}
              value={phone}
              onChange={(e) => setPhone(formatPhoneBRInput(e.target.value))}
              placeholder="Ex: (11) 99999-9999"
              className="w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm font-numbers text-[#0F172A] placeholder:font-sans placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30 focus:border-[#0F172A]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-city"
                className="text-xs font-semibold text-[#1E293B]"
              >
                Cidade / UF
              </label>
              {user.city && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('city')}
                  className="text-[11px] font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <input
              id="prof-city"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              onBlur={() => setCity((prev) => formatCityUFOnBlur(prev))}
              placeholder="Ex: São Paulo, SP"
              className="w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30 focus:border-[#0F172A]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-occ"
                className="text-xs font-semibold text-[#1E293B]"
              >
                Profissão / Ocupação
              </label>
              {user.occupation && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('occupation')}
                  className="text-[11px] font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <input
              id="prof-occ"
              type="text"
              value={occupation}
              onChange={(e) => setOccupation(e.target.value)}
              onBlur={() => setOccupation((prev) => formatTitleCaseBR(prev))}
              placeholder="Ex: Empresário, Engenheiro"
              className="w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30 focus:border-[#0F172A]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-birth"
                className="text-xs font-semibold text-[#1E293B]"
              >
                Data de nascimento
              </label>
              {user.birthDate && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('birthDate')}
                  className="text-[11px] font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <input
              id="prof-birth"
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              className="w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm font-numbers text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30 focus:border-[#0F172A]"
            />
          </div>

          <div className="sm:col-span-2">
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-income"
                className="text-xs font-semibold text-[#1E293B] inline-flex items-center gap-1.5"
              >
                <Wallet className="h-3.5 w-3.5 text-[#0F172A]" aria-hidden="true" />
                <span>Renda mensal declarada (R$)</span>
              </label>
              {user.monthlyIncomeCents !== null &&
                user.monthlyIncomeCents !== undefined && (
                  <button
                    type="button"
                    onClick={() => handleClearSingleField('monthlyIncomeCents')}
                    className="text-[11px] font-medium text-rose-700 hover:underline cursor-pointer"
                  >
                    Apagar ({formatBRL(user.monthlyIncomeCents)})
                  </button>
                )}
            </div>
            <div className="relative">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-[#475569]"
              >
                R$
              </span>
              <input
                id="prof-income"
                type="text"
                inputMode="decimal"
                value={incomeInput}
                onChange={(e) =>
                  setIncomeInput(formatCurrencyInputLive(e.target.value))
                }
                placeholder="0,00"
                className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-9 pr-3 py-2 text-sm font-numbers text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30 focus:border-[#0F172A]"
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-bio"
                className="text-xs font-semibold text-[#1E293B]"
              >
                Objetivo financeiro ou notas pessoais
              </label>
              {user.bio && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('bio')}
                  className="text-[11px] font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <textarea
              id="prof-bio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Descreva sua meta principal, perfil de investidor ou lembretes..."
              className="w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30 focus:border-[#0F172A]"
            />
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-50 px-5 py-2.5 text-xs font-bold text-slate-950 transition-colors shadow-xs cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{savingProfile ? 'Salvando...' : 'Salvar informações'}</span>
          </button>
        </div>
      </form>
    </section>
          )}
          {openSection === 'extras' && (
    <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 flex flex-col justify-between gap-4 sm:gap-5">
      <div className="space-y-4">
        <div className="pb-3.5 sm:pb-4 border-b border-[#F1F5F9]">
          <h3 className="text-[15px] font-bold text-[#334155]">
            Informações Extras do Perfil
          </h3>
          <p className="text-xs text-[#475569]">
            Adicione, edite ou apague dados livres como Chave PIX, agência ou referências
          </p>
        </div>

        {/* Quick suggestions */}
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED_CUSTOM_LABELS.map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                setNewFieldLabel(label);
                setNewFieldValue((prev) =>
                  formatCustomFieldValueLive(label, prev)
                );
              }}
              className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#0F172A] hover:text-[#0F172A] px-2.5 py-1 text-[11px] font-medium text-[#475569] transition-colors cursor-pointer"
            >
              + {label}
            </button>
          ))}
        </div>

        {/* Add new custom info */}
        <form
          onSubmit={handleAddCustomField}
          className="rounded-3xl bg-[#F8FAFC] p-3.5 space-y-2.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={newFieldLabel}
              onChange={(e) => setNewFieldLabel(e.target.value)}
              onBlur={() => setNewFieldLabel((prev) => prev.trim())}
              placeholder="Título (ex: Chave PIX)"
              aria-label="Título da nova informação"
              className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 text-xs text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30"
            />
            <input
              type="text"
              value={newFieldValue}
              onChange={(e) =>
                setNewFieldValue(
                  formatCustomFieldValueLive(newFieldLabel, e.target.value)
                )
              }
              placeholder={getCustomFieldPlaceholder(newFieldLabel)}
              aria-label="Valor da nova informação"
              className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 text-xs text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30"
            />
          </div>
          <button
            type="submit"
            disabled={savingCustomField || !newFieldLabel.trim() || !newFieldValue.trim()}
            className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 disabled:bg-[#E2E8F0] disabled:text-[#64748B] py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Adicionar informação ao perfil</span>
          </button>
        </form>

        {/* Saved custom items list */}
        {customFields.length === 0 ? (
          <div className="py-8 text-center rounded-xl border border-dashed border-[#E2E8F0]">
            <p className="text-xs font-medium text-[#475569]">
              Nenhuma informação extra adicionada ainda.
            </p>
            <p className="mt-1 text-[11px] text-[#64748B]">
              Use os campos acima para registrar informações úteis do seu perfil.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {customFields.map((item) => {
              const isEditing = editingFieldId === item.id;
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-3"
                >
                  {isEditing ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={editFieldLabel}
                          onChange={(e) => setEditFieldLabel(e.target.value)}
                          className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30"
                        />
                        <input
                          type="text"
                          value={editFieldValue}
                          onChange={(e) =>
                            setEditFieldValue(
                              formatCustomFieldValueLive(
                                editFieldLabel,
                                e.target.value
                              )
                            )
                          }
                          placeholder={getCustomFieldPlaceholder(editFieldLabel)}
                          className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingFieldId(null)}
                          className="px-2.5 py-1 text-[11px] text-[#475569] hover:text-[#0F172A] cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEditedCustomField(item.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#0F172A] hover:bg-[#1E293B] px-3 py-1 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>Salvar</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
                          {item.label}
                        </p>
                        <p className="text-sm font-medium text-[#0F172A] truncate">
                          {item.value}
                        </p>
                      </div>
                      <div className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFieldId(item.id);
                            setEditFieldLabel(item.label);
                            setEditFieldValue(item.value);
                          }}
                          aria-label={`Editar ${item.label}`}
                          className="min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-md text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomField(item.id)}
                          aria-label={`Apagar ${item.label}`}
                          className="min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-md text-[#64748B] hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
          )}
          {openSection === 'seguranca' && (
    <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4">
      <div className="flex items-center gap-2.5 pb-3 border-b border-[#F1F5F9]">
        <div className="h-8 w-8 rounded-lg bg-[#0F172A]/10 text-[#0F172A] flex items-center justify-center shrink-0">
          <KeyRound className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <h3 className="font-display text-sm font-bold text-[#0F172A]">
            Segurança de Acesso
          </h3>
          <p className="text-xs text-[#475569]">
            Altere sua senha de acesso privado
          </p>
        </div>
      </div>

      <form onSubmit={handleChangePassword} noValidate className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="pwd-current"
              className="block text-xs font-semibold text-[#1E293B] mb-1"
            >
              Senha atual
            </label>
            <input
              id="pwd-current"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Sua senha atual"
                  autoComplete="current-password"
              className="w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="pwd-new"
                className="block text-xs font-semibold text-[#1E293B]"
              >
                Nova senha (mín. 8)
              </label>
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                className="text-[11px] font-medium text-[#0F172A] hover:underline cursor-pointer"
              >
                {showNewPassword ? 'Ocultar' : 'Mostrar'}
              </button>
            </div>
            <input
              id="pwd-new"
              type={showNewPassword ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Mín. 8 caracteres fortes"
                  autoComplete="new-password"
              className={`w-full rounded-lg border px-3 py-2 text-xs text-[#0F172A] focus:outline-none focus:ring-2 ${
                (passwordSubmitted || newPassword.length > 0) &&
                !newPasswordValidation.valid
                  ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] focus:ring-[#0F172A]/30'
              }`}
            />
          </div>
        </div>

        {(newPassword.length > 0 || passwordSubmitted) && (
          <ul className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] p-2.5 text-[11px]">
            {[
              { label: '8+ caracteres', ok: newPasswordChecks.minLength },
              { label: '1 maiúscula', ok: newPasswordChecks.hasUppercase },
              { label: '1 minúscula', ok: newPasswordChecks.hasLowercase },
              { label: '1 número', ok: newPasswordChecks.hasNumber },
              { label: '1 especial', ok: newPasswordChecks.hasSpecial },
            ].map((item) => (
              <li
                key={item.label}
                className={`flex items-center gap-1 font-medium ${
                  item.ok ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        )}

        {passwordFeedback && (
          <p
            className={`text-xs rounded-lg px-3 py-2 border ${
              passwordFeedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {passwordFeedback.text}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingPassword}
            className="w-full sm:w-auto min-h-[40px] rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-50 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
          >
            {savingPassword ? 'Atualizando...' : 'Atualizar senha'}
          </button>
        </div>
      </form>
    </section>
          )}
          {openSection === 'categorias' && (
    <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 sm:pb-4 border-b border-[#F1F5F9]">
        <div>
          <h3 className="text-[15px] font-bold text-[#334155]">Categorias</h3>
          <p className="text-xs text-[#475569]">
            Suas categorias, do seu jeito — aparecem em lançamentos,
            planejamento, filtros e importação
          </p>
        </div>
        {!categoryFormOpen && (
          <button
            type="button"
            onClick={openNewCategory}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Nova
          </button>
        )}
      </div>

      {categoryFormOpen && (
        <form
          onSubmit={handleSaveCategory}
          noValidate
          className="rounded-2xl border border-[#F1F5F9] bg-[#F8FAFC] p-4 space-y-4"
        >
          <h4 className="text-sm font-bold text-[#0F172A]">
            {editingCategory ? 'Editar categoria' : 'Nova categoria'}
          </h4>
          <div>
            <label
              htmlFor="cat-name"
              className="block text-xs font-semibold text-[#1E293B] mb-1.5"
            >
              Nome
            </label>
            <input
              id="cat-name"
              type="text"
              value={categoryName}
              maxLength={40}
              onChange={(e) => setCategoryName(e.target.value)}
              placeholder="Ex: Academia"
              className="w-full rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-amber-400/40 focus:border-amber-400"
            />
          </div>
          <div>
            <span className="block text-xs font-semibold text-[#1E293B] mb-1.5">
              Tipo
            </span>
            <div className="flex gap-2" role="group" aria-label="Tipo da categoria">
              {(
                [
                  { kind: 'expense' as CategoryKind, label: 'Despesa' },
                  { kind: 'income' as CategoryKind, label: 'Receita' },
                ]
              ).map((option) => (
                <button
                  key={option.kind}
                  type="button"
                  disabled={Boolean(editingCategory)}
                  aria-pressed={categoryKind === option.kind}
                  onClick={() => setCategoryKind(option.kind)}
                  className={`min-h-[38px] rounded-full px-4 py-2 text-xs font-bold transition-colors ${
                    categoryKind === option.kind
                      ? 'bg-slate-950 text-white'
                      : 'bg-white text-[#475569] border border-[#E2E8F0]'
                  } ${editingCategory ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {editingCategory && (
              <p className="mt-1.5 text-[11px] text-[#64748B]">
                O tipo não muda na edição, para não bagunçar os lançamentos
                que já usam esta categoria.
              </p>
            )}
          </div>
          <div>
            <span className="block text-xs font-semibold text-[#1E293B] mb-1.5">
              Ícone
            </span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Ícone da categoria">
              {CATEGORY_ICON_KEYS.map((key) => {
                const Icon = CATEGORY_ICON_BY_KEY[key];
                const selected = categoryIconKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    title={CATEGORY_ICON_LABELS[key]}
                    aria-label={`Ícone ${CATEGORY_ICON_LABELS[key]}`}
                    aria-pressed={selected}
                    onClick={() => setCategoryIconKey(key)}
                    className={`h-11 w-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      selected
                        ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-500/50'
                        : 'bg-amber-50 text-amber-600 hover:bg-amber-100'
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>
          {categoryError && (
            <p className="text-xs font-medium text-rose-700" role="alert">
              {categoryError}
            </p>
          )}
          <div className="flex flex-wrap gap-2.5">
            <button
              type="submit"
              disabled={savingCategory}
              className="min-h-[42px] rounded-full bg-slate-950 hover:bg-slate-800 disabled:opacity-50 px-5 py-2.5 text-sm font-bold text-white cursor-pointer"
            >
              {savingCategory ? 'Salvando...' : 'Salvar'}
            </button>
            <button
              type="button"
              onClick={() => {
                setCategoryFormOpen(false);
                setEditingCategory(null);
                setCategoryError(null);
              }}
              className="min-h-[42px] rounded-full border border-[#E2E8F0] bg-white px-5 py-2.5 text-sm font-semibold text-[#475569] hover:bg-[#F8FAFC] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {(
        [
          { kind: 'expense' as CategoryKind, title: 'Despesas', defaults: EXPENSE_CATEGORIES },
          { kind: 'income' as CategoryKind, title: 'Receitas', defaults: INCOME_CATEGORIES },
        ]
      ).map((group) => (
        <div key={group.kind} className="space-y-2">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
            {group.title}
          </h4>
          <ul className="divide-y divide-[#F1F5F9]">
            {state.categories
              .filter((c) => c.kind === group.kind)
              .map((category) => {
                const Icon = categoryIcon(category.name, state.categories);
                return (
                  <li key={category.id} className="flex items-center gap-3 py-2.5">
                    <span className="h-10 w-10 shrink-0 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-[#0F172A] truncate">
                        {category.name}
                      </span>
                      <span
                        className={`block text-xs ${
                          group.kind === 'income'
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {group.kind === 'income' ? 'receita' : 'despesa'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditCategory(category)}
                      aria-label={`Editar categoria ${category.name}`}
                      className="min-h-[36px] inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCategory(category)}
                      aria-label={`Excluir categoria ${category.name}`}
                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-[#64748B] hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            {group.defaults.map((name) => {
              const Icon = categoryIcon(name, state.categories);
              return (
                <li key={name} className="flex items-center gap-3 py-2.5">
                  <span className="h-10 w-10 shrink-0 rounded-full bg-[#F1F5F9] text-[#64748B] flex items-center justify-center">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-[#334155] truncate">
                      {name}
                    </span>
                    <span className="block text-xs text-[#94A3B8]">padrão do app</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
          )}
          {openSection === 'lembretes' && (
    <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4">
      <div>
        <h3 className="text-[15px] font-bold text-[#334155]">Lembretes</h3>
        <p className="text-xs text-[#475569] mt-0.5">
          Avisos que aparecem na tela principal. A escolha fica salva neste
          aparelho, para a sua conta.
        </p>
      </div>
      <div className="divide-y divide-[#F1F5F9]">
        {REMINDER_TOGGLES.map((item) => {
          const enabled = reminderPrefs[item.kind];
          return (
            <div key={item.kind} className="flex items-center gap-3 py-3">
              <span className="h-10 w-10 shrink-0 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                <Bell className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-[#0F172A]">
                  {item.label}
                </span>
                <span className="block text-xs text-[#64748B]">
                  {item.subtitle}
                </span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label={`${item.label}: ${enabled ? 'ligado' : 'desligado'}`}
                onClick={() =>
                  onReminderPrefsChange({
                    ...reminderPrefs,
                    [item.kind]: !enabled,
                  })
                }
                className="min-h-[40px] inline-flex items-center cursor-pointer shrink-0"
              >
                <span
                  aria-hidden="true"
                  className={`relative h-7 w-12 rounded-full transition-colors ${
                    enabled ? 'bg-amber-400' : 'bg-[#E2E8F0]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow-sm transition-all ${
                      enabled ? 'left-[22px]' : 'left-0.5'
                    }`}
                  />
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </section>
          )}
          {openSection === 'controle' && (
    <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4">
      <div className="flex items-center gap-2.5 pb-3 border-b border-[#F1F5F9]">
        <div className="h-8 w-8 rounded-lg bg-[#0F172A]/10 text-[#0F172A] flex items-center justify-center shrink-0">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <h3 className="font-display text-sm font-bold text-[#0F172A]">
            Controle da Conta
          </h3>
          <p className="text-xs text-[#475569]">
            Gerencie sua sessão e os dados da sua conta
          </p>
        </div>
      </div>

      <div className="pt-3 border-t border-[#F1F5F9] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={async () => {
              // Confirmation happens in the App-level modal.
              const cleared = await onClearFinancialData();
              if (cleared) {
                setProfileFeedback({
                  type: 'ok',
                  text: 'Seus dados financeiros foram zerados.',
                });
              }
            }}
            className="text-xs font-medium text-[#475569] hover:text-rose-700 cursor-pointer"
          >
            Apagar apenas lançamentos, contas e cartões
          </button>

          {!confirmDeleteAccount && (
            <button
              type="button"
              onClick={() => setConfirmDeleteAccount(true)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Excluir minha conta</span>
            </button>
          )}
        </div>

        {confirmDeleteAccount && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 space-y-2.5">
            <p className="text-xs text-rose-800 font-medium">
              Esta ação apaga permanentemente seu perfil, informações e todos os dados financeiros. Digite <strong>EXCLUIR</strong> para confirmar:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={deletePhrase}
                onChange={(e) => setDeletePhrase(e.target.value)}
                placeholder="EXCLUIR"
                className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-mono text-rose-900 focus:outline-none"
              />
              <button
                type="button"
                disabled={
                  deletingAccount ||
                  deletePhrase.trim().toUpperCase() !== 'EXCLUIR'
                }
                onClick={handleDeleteAccount}
                className="rounded-lg bg-rose-700 hover:bg-rose-600 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                {deletingAccount ? 'Excluindo...' : 'Confirmar exclusão'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteAccount(false);
                  setDeletePhrase('');
                }}
                className="text-xs text-rose-700 px-2 py-1 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
          )}
        </div>
      </div>
    </div>
  );
};
