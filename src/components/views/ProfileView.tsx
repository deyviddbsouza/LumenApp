import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Calendar,
  Check,
  Copy,
  Database,
  KeyRound,
  LogOut,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  lumenApi,
  type AuthUser,
  type SchemaStatusResponse,
} from '../../data/apiClient';
import type { LumenState } from '../../data/lumenRepository';
import type { ProfileCustomField } from '../../types/lumen';
import {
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

interface ProfileViewProps {
  user: AuthUser;
  state: LumenState;
  onUserUpdated: (user: AuthUser) => void;
  onClearFinancialData: () => Promise<void>;
  onLogout: () => void;
}

const AVATAR_SWATCHES = [
  { color: '#5C2E14', label: 'Marrom Banco' },
  { color: '#3E1E0C', label: 'Expresso' },
  { color: '#783B17', label: 'Caramelo Forte' },
  { color: '#8C4A1F', label: 'Mogno' },
  { color: '#9A5B25', label: 'Bronze' },
  { color: '#334155', label: 'Grafite' },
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
}) => {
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

  // Schema sync & Danger zone state
  const [syncStatus, setSyncStatus] = useState<SchemaStatusResponse | null>(null);
  const [syncingSchema, setSyncingSchema] = useState(false);
  const [schemaFeedback, setSchemaFeedback] = useState('');
  const [copyingSql, setCopyingSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [confirmClearData, setConfirmClearData] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [linkPassword, setLinkPassword] = useState('');
  const [linkingAuth, setLinkingAuth] = useState(false);

  const dbProvider = syncStatus?.provider ?? null;

  useEffect(() => {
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

  useEffect(() => {
    let mounted = true;
    lumenApi
      .getSyncStatus()
      .then((res) => {
        if (mounted) setSyncStatus(res);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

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
      if (res.databaseProvider) {
        setSyncStatus((prev) =>
          prev ? { ...prev, provider: res.databaseProvider! } : prev
        );
      }
      onUserUpdated(res.user);
      setProfileFeedback({
        type: 'ok',
        text:
          res.databaseProvider === 'supabase_postgres' ||
          res.databaseProvider === 'supabase_rest'
            ? 'Todos os campos do perfil foram salvos e sincronizados no Supabase.'
            : res.databaseProvider === 'supabase_auth_only'
            ? 'Perfil salvo e sincronizado com o Supabase Auth.'
            : 'Informações do perfil salvas com sucesso.',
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
      // ignore quietly
    }
  };

  const handleAddCustomField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFieldLabel.trim() || !newFieldValue.trim()) return;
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
    }
  };

  const handleSaveEditedCustomField = async (fieldId: string) => {
    if (!editFieldLabel.trim() || !editFieldValue.trim()) return;
    const nextList = customFields.map((f) =>
      f.id === fieldId
        ? { ...f, label: editFieldLabel.trim(), value: editFieldValue.trim() }
        : f
    );
    try {
      const res = await lumenApi.updateProfile({ customFields: nextList });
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
    }
  };

  const handleDeleteCustomField = async (fieldId: string) => {
    const nextList = customFields.filter((f) => f.id !== fieldId);
    try {
      const res = await lumenApi.updateProfile({ customFields: nextList });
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

  const handleSyncSchema = async () => {
    setSyncingSchema(true);
    setSchemaFeedback('');
    try {
      const res = await lumenApi.syncSchema();
      setSyncStatus({
        provider: res.provider,
        supabaseConnected:
          res.provider === 'supabase_postgres' || res.provider === 'supabase_rest',
        supabaseAuthConfigured: res.supabaseAuthConfigured,
        supabaseAuthSynced: res.supabaseAuthSynced,
        tablesReady: res.tablesReady,
        projectHost: res.projectHost,
        tablesCount: res.tablesCount,
      });
      if (res.provider === 'supabase_postgres') {
        setSchemaFeedback(
          `Supabase PostgreSQL sincronizado: ${res.tablesCount} tabelas verificadas e ${res.syncedRecords} registro(s) atualizados.`
        );
      } else if (res.provider === 'supabase_rest') {
        setSchemaFeedback(
          `Supabase REST sincronizado: ${res.syncedRecords} registro(s) atualizados nas tabelas e no Auth.`
        );
      } else if (res.provider === 'supabase_auth_only') {
        if (res.tablesReady) {
          setSchemaFeedback(
            `Supabase Auth e ${res.tablesCount} tabelas sincronizados (${res.syncedRecords} registro(s) atualizados).`
          );
        } else if (res.supabaseAuthSynced) {
          setSchemaFeedback(
            `Conta vinculada ao Supabase Auth (${res.projectHost ?? 'nuvem'}). Para gravar também nas 7 tabelas SQL do banco, copie o SQL abaixo e execute uma única vez no SQL Editor do Supabase (ou adicione SUPABASE_DB_URL nos Secrets).`
          );
        } else {
          setSchemaFeedback(
            `Supabase conectado (${res.projectHost ?? 'nuvem'}). Entre novamente com sua senha para vincular esta conta local ao Supabase Auth automaticamente.`
          );
        }
      } else {
        setSchemaFeedback(
          'Estrutura local pronta. Configure SUPABASE_DB_URL ou SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY nos Secrets para sincronizar na nuvem.'
        );
      }
    } catch (err) {
      setSchemaFeedback(
        err instanceof Error ? err.message : 'Falha ao sincronizar tabelas.'
      );
    } finally {
      setSyncingSchema(false);
    }
  };

  const handleCopySchemaSql = async () => {
    setCopyingSql(true);
    setSchemaFeedback('');
    try {
      const { sql } = await lumenApi.getSchemaSql();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(sql);
      } else {
        const el = document.createElement('textarea');
        el.value = sql;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedSql(true);
      setSchemaFeedback(
        'SQL das 7 tabelas copiado! Cole no SQL Editor do seu painel Supabase e execute uma única vez, depois clique em "Sincronizar tudo no Supabase".'
      );
      window.setTimeout(() => setCopiedSql(false), 3500);
    } catch (err) {
      setSchemaFeedback(
        err instanceof Error ? err.message : 'Não foi possível copiar o SQL.'
      );
    } finally {
      setCopyingSql(false);
    }
  };

  const handleLinkSupabaseAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkPassword) return;
    setLinkingAuth(true);
    setSchemaFeedback('');
    try {
      const res = await lumenApi.linkSupabaseAuth(linkPassword);
      setLinkPassword('');
      onUserUpdated(res.user);
      const updatedStatus = await lumenApi.getSyncStatus().catch(() => null);
      if (updatedStatus) setSyncStatus(updatedStatus);
      setSchemaFeedback(
        'Conta vinculada com sucesso! Agora ela aparece tanto em Authentication → Users quanto na tabela lumen_users do Supabase.'
      );
    } catch (err) {
      setSchemaFeedback(
        err instanceof Error ? err.message : 'Não foi possível vincular ao Supabase Auth.'
      );
    } finally {
      setLinkingAuth(false);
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
    }
  };

  return (
    <div className="space-y-6">
      {/* Dominant Banking Brown Identity Hero */}
      <section className="rounded-2xl bg-gradient-to-br from-[#3E1E0C] via-[#5C2E14] to-[#783B17] text-white p-6 sm:p-7 shadow-lg shadow-[#3E1E0C]/15">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div
              className="h-20 w-20 rounded-2xl flex items-center justify-center text-white font-display font-bold text-2xl shrink-0 ring-4 ring-[#F2C88A]/35 shadow-md"
              style={{ backgroundColor: user.avatarColor || '#5C2E14' }}
            >
              {initials || 'U'}
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-2xl font-bold truncate">
                  {user.name}
                </h2>
                <span className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2.5 py-0.5 text-[11px] font-medium text-[#FDE8C8]">
                  <UserCheck className="h-3 w-3" aria-hidden="true" />
                  Conta privada ativa
                </span>
              </div>
              <p className="text-sm text-[#F2E6DA]/85 truncate">{user.email}</p>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#E9C9A1]">
                {user.occupation && (
                  <span className="inline-flex items-center gap-1">
                    <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
                    {user.occupation}
                  </span>
                )}
                {user.city && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    {user.city}
                  </span>
                )}
                {user.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    {user.phone}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  Desde {formatFullDateBR(user.createdAt.slice(0, 10))}
                </span>
              </div>

              {/* Avatar Color Interactive Picker */}
              <div className="pt-2 flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-[#E9C9A1]/85 mr-1">
                  Cor do perfil:
                </span>
                {AVATAR_SWATCHES.map((sw) => {
                  const selected = user.avatarColor === sw.color;
                  return (
                    <button
                      key={sw.color}
                      type="button"
                      onClick={() => handleSelectAvatarColor(sw.color)}
                      title={sw.label}
                      aria-label={`Selecionar cor ${sw.label}`}
                      className={`h-5 w-5 rounded-full border-2 transition-transform cursor-pointer ${
                        selected
                          ? 'border-white scale-115 shadow-sm'
                          : 'border-white/30 hover:scale-110'
                      }`}
                      style={{ backgroundColor: sw.color }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Completeness & Quick Stats */}
          <div className="lg:w-72 rounded-xl bg-black/20 border border-white/15 p-4 space-y-3 shrink-0">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#F2E6DA]/90 font-medium">
                Completude do perfil
              </span>
              <span className="font-mono font-bold text-[#F2C88A]">
                {completeness}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#F2C88A] transition-all duration-300"
                style={{ width: `${completeness}%` }}
              />
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              <div className="rounded-lg bg-white/10 py-2 px-1">
                <span className="font-mono text-sm font-bold block">
                  {state.accounts.length}
                </span>
                <span className="text-[10px] text-[#E9C9A1]">Contas</span>
              </div>
              <div className="rounded-lg bg-white/10 py-2 px-1">
                <span className="font-mono text-sm font-bold block">
                  {state.cards.length}
                </span>
                <span className="text-[10px] text-[#E9C9A1]">Cartões</span>
              </div>
              <div className="rounded-lg bg-white/10 py-2 px-1">
                <span className="font-mono text-sm font-bold block">
                  {state.transactions.length}
                </span>
                <span className="text-[10px] text-[#E9C9A1]">Registros</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {profileFeedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
            profileFeedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{profileFeedback.text}</span>
          <button
            type="button"
            onClick={() => setProfileFeedback(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
            aria-label="Fechar aviso"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main Grid: Personal Details Form + Custom Profile Information */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Core Information Form (Add / Modify / Clear any field) */}
        <section className="xl:col-span-7 rounded-2xl border border-[#E6DDD3] bg-white p-6 shadow-2xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFE7DE]">
            <div>
              <h3 className="font-display text-base font-bold text-[#2B170C]">
                Informações Pessoais e Financeiras
              </h3>
              <p className="text-xs text-[#7A5E4B]">
                Adicione, altere ou apague individualmente qualquer informação do seu cadastro
              </p>
            </div>
            <button
              type="button"
              onClick={handleClearAllOptionalFields}
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2D6C8] hover:border-rose-300 hover:bg-rose-50 px-3 py-1.5 text-xs font-medium text-[#6B5444] hover:text-rose-700 transition-colors cursor-pointer"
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
                  className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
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
                  className={`w-full rounded-lg border px-3 py-2 text-sm text-[#231710] focus:outline-none focus:ring-2 ${
                    !nameValidation.valid
                      ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20 focus:border-rose-500'
                      : 'border-[#DDD1C4] bg-[#FAF7F3] focus:ring-[#5C2E14]/30 focus:border-[#5C2E14]'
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
                  className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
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
                  className={`w-full rounded-lg border px-3 py-2 text-sm text-[#231710] focus:outline-none focus:ring-2 ${
                    !emailValidation.valid
                      ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20 focus:border-rose-500'
                      : 'border-[#DDD1C4] bg-[#FAF7F3] focus:ring-[#5C2E14]/30 focus:border-[#5C2E14]'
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
                    className="text-xs font-semibold text-[#3E2B1E]"
                  >
                    Telefone / WhatsApp
                  </label>
                  {user.phone && (
                    <button
                      type="button"
                      onClick={() => handleClearSingleField('phone')}
                      className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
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
                  className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm font-mono tabular-nums text-[#231710] placeholder:font-sans placeholder:text-[#9A8473] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/30 focus:border-[#5C2E14]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="prof-city"
                    className="text-xs font-semibold text-[#3E2B1E]"
                  >
                    Cidade / UF
                  </label>
                  {user.city && (
                    <button
                      type="button"
                      onClick={() => handleClearSingleField('city')}
                      className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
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
                  className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] placeholder:text-[#9A8473] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/30 focus:border-[#5C2E14]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="prof-occ"
                    className="text-xs font-semibold text-[#3E2B1E]"
                  >
                    Profissão / Ocupação
                  </label>
                  {user.occupation && (
                    <button
                      type="button"
                      onClick={() => handleClearSingleField('occupation')}
                      className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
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
                  className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] placeholder:text-[#9A8473] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/30 focus:border-[#5C2E14]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="prof-birth"
                    className="text-xs font-semibold text-[#3E2B1E]"
                  >
                    Data de nascimento
                  </label>
                  {user.birthDate && (
                    <button
                      type="button"
                      onClick={() => handleClearSingleField('birthDate')}
                      className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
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
                  className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm font-mono text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/30 focus:border-[#5C2E14]"
                />
              </div>

              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="prof-income"
                    className="text-xs font-semibold text-[#3E2B1E] inline-flex items-center gap-1.5"
                  >
                    <Wallet className="h-3.5 w-3.5 text-[#5C2E14]" aria-hidden="true" />
                    <span>Renda mensal declarada (R$)</span>
                  </label>
                  {user.monthlyIncomeCents !== null &&
                    user.monthlyIncomeCents !== undefined && (
                      <button
                        type="button"
                        onClick={() => handleClearSingleField('monthlyIncomeCents')}
                        className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
                      >
                        Apagar ({formatBRL(user.monthlyIncomeCents)})
                      </button>
                    )}
                </div>
                <div className="relative">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-[#7A5E4B]"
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
                    className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] pl-9 pr-3 py-2 text-sm font-mono tabular-nums text-[#231710] placeholder:text-[#9A8473] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/30 focus:border-[#5C2E14]"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="prof-bio"
                    className="text-xs font-semibold text-[#3E2B1E]"
                  >
                    Objetivo financeiro ou notas pessoais
                  </label>
                  {user.bio && (
                    <button
                      type="button"
                      onClick={() => handleClearSingleField('bio')}
                      className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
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
                  className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] placeholder:text-[#9A8473] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/30 focus:border-[#5C2E14]"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-2 rounded-lg bg-[#5C2E14] hover:bg-[#46220D] disabled:opacity-50 px-5 py-2.5 text-xs font-semibold text-white transition-colors shadow-xs cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{savingProfile ? 'Salvando...' : 'Salvar informações'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Custom Profile Information CRUD */}
        <section className="xl:col-span-5 rounded-2xl border border-[#E6DDD3] bg-white p-6 shadow-2xs flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="pb-4 border-b border-[#EFE7DE]">
              <h3 className="font-display text-base font-bold text-[#2B170C]">
                Informações Extras do Perfil
              </h3>
              <p className="text-xs text-[#7A5E4B]">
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
                  className="rounded-md border border-[#E2D6C8] bg-[#FAF7F3] hover:border-[#5C2E14] hover:text-[#5C2E14] px-2.5 py-1 text-[11px] font-medium text-[#5C4636] transition-colors cursor-pointer"
                >
                  + {label}
                </button>
              ))}
            </div>

            {/* Add new custom info */}
            <form
              onSubmit={handleAddCustomField}
              className="rounded-xl border border-[#E6DDD3] bg-[#FAF7F3] p-3.5 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={newFieldLabel}
                  onChange={(e) => setNewFieldLabel(e.target.value)}
                  onBlur={() => setNewFieldLabel((prev) => prev.trim())}
                  placeholder="Título (ex: Chave PIX)"
                  aria-label="Título da nova informação"
                  className="rounded-lg border border-[#DDD1C4] bg-white px-3 py-2 text-xs text-[#231710] placeholder:text-[#9A8473] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/30"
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
                  className="rounded-lg border border-[#DDD1C4] bg-white px-3 py-2 text-xs text-[#231710] placeholder:text-[#9A8473] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/30"
                />
              </div>
              <button
                type="submit"
                disabled={!newFieldLabel.trim() || !newFieldValue.trim()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#5C2E14] hover:bg-[#46220D] disabled:bg-[#E2D6C8] disabled:text-[#9A8473] py-2 text-xs font-semibold text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Adicionar informação ao perfil</span>
              </button>
            </form>

            {/* Saved custom items list */}
            {customFields.length === 0 ? (
              <div className="py-8 text-center rounded-xl border border-dashed border-[#DDD1C4]">
                <p className="text-xs font-medium text-[#5C4636]">
                  Nenhuma informação extra adicionada ainda.
                </p>
                <p className="mt-1 text-[11px] text-[#8C715E]">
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
                      className="rounded-xl border border-[#E6DDD3] bg-[#FDFBF8] p-3"
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={editFieldLabel}
                              onChange={(e) => setEditFieldLabel(e.target.value)}
                              className="rounded-lg border border-[#DDD1C4] bg-white px-2.5 py-1.5 text-xs text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/30"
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
                              className="rounded-lg border border-[#DDD1C4] bg-white px-2.5 py-1.5 text-xs text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/30"
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingFieldId(null)}
                              className="px-2.5 py-1 text-[11px] text-[#6B5444] hover:text-[#231710] cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEditedCustomField(item.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-[#5C2E14] hover:bg-[#46220D] px-3 py-1 text-[11px] font-semibold text-white cursor-pointer"
                            >
                              <Check className="h-3 w-3" aria-hidden="true" />
                              <span>Salvar</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7A5E4B]">
                              {item.label}
                            </p>
                            <p className="text-sm font-medium text-[#231710] truncate">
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
                              className="p-1.5 rounded-md text-[#8C6D56] hover:text-[#5C2E14] hover:bg-[#EFE7DE] cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomField(item.id)}
                              aria-label={`Apagar ${item.label}`}
                              className="p-1.5 rounded-md text-[#8C6D56] hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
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
      </div>

      {/* Security, Supabase Sync & Account Deletion Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Password Change */}
        <section className="rounded-2xl border border-[#E6DDD3] bg-white p-6 shadow-2xs space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-[#EFE7DE]">
            <div className="h-8 w-8 rounded-lg bg-[#5C2E14]/10 text-[#5C2E14] flex items-center justify-center">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="font-display text-sm font-bold text-[#2B170C]">
                Segurança de Acesso
              </h3>
              <p className="text-xs text-[#7A5E4B]">
                Altere sua senha de acesso privado
              </p>
            </div>
          </div>

          <form onSubmit={handleChangePassword} noValidate className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="pwd-current"
                  className="block text-xs font-semibold text-[#3E2B1E] mb-1"
                >
                  Senha atual
                </label>
                <input
                  id="pwd-current"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Sua senha atual"
                  className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-xs text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/30"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="pwd-new"
                    className="block text-xs font-semibold text-[#3E2B1E]"
                  >
                    Nova senha (mín. 8)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    className="text-[11px] font-medium text-[#5C2E14] hover:underline cursor-pointer"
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
                  className={`w-full rounded-lg border px-3 py-2 text-xs text-[#231710] focus:outline-none focus:ring-2 ${
                    (passwordSubmitted || newPassword.length > 0) &&
                    !newPasswordValidation.valid
                      ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20'
                      : 'border-[#DDD1C4] bg-[#FAF7F3] focus:ring-[#5C2E14]/30'
                  }`}
                />
              </div>
            </div>

            {(newPassword.length > 0 || passwordSubmitted) && (
              <ul className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 rounded-xl border border-[#EAE0D5] bg-[#FAF7F3] p-2.5 text-[11px]">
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
                className="rounded-lg bg-[#5C2E14] hover:bg-[#46220D] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {savingPassword ? 'Atualizando...' : 'Atualizar senha'}
              </button>
            </div>
          </form>
        </section>

        {/* Database Sync & Account Removal */}
        <section className="rounded-2xl border border-[#E6DDD3] bg-white p-6 shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-2.5 pb-3 border-b border-[#EFE7DE]">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-[#5C2E14]/10 text-[#5C2E14] flex items-center justify-center">
                <Database className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#2B170C]">
                  Sincronização e Controle de Conta
                </h3>
                <p className="text-xs text-[#7A5E4B]">
                  Todos os campos do perfil e registros financeiros em sincronia com o Supabase
                </p>
              </div>
            </div>
            {dbProvider && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold border shrink-0 ${
                  dbProvider === 'supabase_postgres' ||
                  dbProvider === 'supabase_rest'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : dbProvider === 'supabase_auth_only'
                    ? 'bg-[#FDF4E7] border-[#E6C597] text-[#5C2E14]'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {dbProvider === 'supabase_postgres'
                  ? 'Supabase PostgreSQL ativo'
                  : dbProvider === 'supabase_rest'
                  ? 'Supabase REST ativo'
                  : dbProvider === 'supabase_auth_only'
                  ? 'Supabase Auth ativo'
                  : 'Armazenamento local'}
              </span>
            )}
          </div>

          {syncStatus && (syncStatus.provider === 'supabase_postgres' || syncStatus.provider === 'supabase_auth_only') && (
            <div className="rounded-xl border border-[#E6DDD3] bg-[#FAF7F3] p-3.5 space-y-2.5 text-xs text-[#4A3528]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#2B170C]">
                  Projeto: {syncStatus.projectHost ?? 'Supabase conectado'}
                </span>
                <span
                  className={`font-medium ${
                    syncStatus.supabaseAuthSynced
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                  }`}
                >
                  {syncStatus.supabaseAuthSynced
                    ? 'Authentication → Users vinculado (UUID)'
                    : 'Ainda não vinculado em Authentication → Users'}
                </span>
              </div>

              {syncStatus.provider === 'supabase_postgres' && syncStatus.supabaseAuthSynced ? (
                <p className="text-[11px] text-[#6B5444]">
                  Sua conta e os 7 módulos financeiros estão sincronizados em <strong>Authentication → Users</strong> e nas tabelas do <strong>Table Editor</strong>.
                </p>
              ) : syncStatus.provider === 'supabase_postgres' && !syncStatus.supabaseAuthSynced ? (
                <div className="space-y-2">
                  <p className="text-[11px] text-[#6B5444]">
                    Seu cadastro já está salvo na tabela <strong>lumen_users</strong> do banco PostgreSQL. Para que ele também apareça em <strong>Authentication → Users</strong> no painel do Supabase, confirme sua senha abaixo:
                  </p>
                  {syncStatus.lastAuthError && (
                    <p className="text-[11px] text-rose-700 font-medium">
                      Último retorno do Supabase Auth: {syncStatus.lastAuthError}
                    </p>
                  )}
                  <form onSubmit={handleLinkSupabaseAuth} className="flex flex-wrap items-center gap-2">
                    <input
                      type="password"
                      value={linkPassword}
                      onChange={(e) => setLinkPassword(e.target.value)}
                      placeholder="Digite sua senha atual"
                      className="flex-1 min-w-44 rounded-lg border border-[#DDD1C4] bg-white px-3 py-1.5 text-xs text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/30"
                    />
                    <button
                      type="submit"
                      disabled={linkingAuth || !linkPassword}
                      className="rounded-lg bg-[#5C2E14] hover:bg-[#46220D] disabled:opacity-40 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      {linkingAuth ? 'Vinculando...' : 'Vincular ao Auth'}
                    </button>
                  </form>
                </div>
              ) : (
                <p className="text-[11px] text-[#6B5444]">
                  {syncStatus.tablesReady
                    ? 'As 7 tabelas SQL estão prontas no Supabase. Use "Sincronizar tudo no Supabase" para enviar registros locais pendentes.'
                    : syncStatus.postgresError?.toLowerCase().includes('password authentication failed')
                    ? 'A senha informada em SUPABASE_DB_URL foi recusada pelo PostgreSQL do Supabase. Confira se não ficaram colchetes [], se a senha está correta (Project Settings → Database → Reset database password) ou copie o SQL abaixo para criar as 7 tabelas direto no SQL Editor.'
                    : (syncStatus.postgresError?.includes('ECONNREFUSED') ||
                        syncStatus.postgresError?.includes('ENETUNREACH')) &&
                      syncStatus.postgresError?.includes(':')
                    ? 'O endereço Direct Connection do Supabase usa IPv6, bloqueado neste ambiente em nuvem. No Supabase, abra Connect → altere Method para "Session pooler" (compatível com IPv4) e salve essa URI em SUPABASE_DB_URL — ou use "Copiar SQL das 7 tabelas" abaixo.'
                    : syncStatus.postgresError
                    ? `Conexão PostgreSQL indisponível (${syncStatus.postgresError}). Dica: no Supabase, use a URI do Session Pooler (IPv4) em SUPABASE_DB_URL ou copie e execute o SQL abaixo no SQL Editor do Supabase.`
                    : !syncStatus.hasDbUrlConfigured
                    ? 'Sua conta aparece em Authentication → Users no Supabase. O servidor ainda não recebeu SUPABASE_DB_URL nas variáveis de ambiente — confira em Configurações → Secrets ou copie e execute o SQL abaixo uma única vez no SQL Editor do Supabase.'
                    : 'Sua conta aparece em Authentication → Users no Supabase. Copie e execute o SQL abaixo uma única vez no SQL Editor do Supabase para liberar as 7 tabelas.'}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSyncSchema}
              disabled={syncingSchema}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD1C4] hover:bg-[#FAF7F3] px-3.5 py-2 text-xs font-semibold text-[#3E2B1E] cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#5C2E14] ${
                  syncingSchema ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              <span>
                {syncingSchema
                  ? 'Sincronizando...'
                  : 'Sincronizar tudo no Supabase'}
              </span>
            </button>

            {syncStatus && !syncStatus.tablesReady && syncStatus.supabaseAuthConfigured && (
              <button
                type="button"
                onClick={handleCopySchemaSql}
                disabled={copyingSql}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#5C2E14]/30 bg-[#5C2E14]/5 hover:bg-[#5C2E14]/10 px-3.5 py-2 text-xs font-semibold text-[#5C2E14] cursor-pointer"
              >
                {copiedSql ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {copiedSql
                    ? 'SQL copiado!'
                    : copyingSql
                    ? 'Carregando SQL...'
                    : 'Copiar SQL das 7 tabelas'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD1C4] hover:bg-[#FAF7F3] px-3.5 py-2 text-xs font-semibold text-[#3E2B1E] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Encerrar sessão</span>
            </button>
          </div>

          {schemaFeedback && (
            <p className="text-xs text-[#5C4636] bg-[#FAF7F3] border border-[#E6DDD3] rounded-lg px-3 py-2">
              {schemaFeedback}
            </p>
          )}

          <div className="pt-3 border-t border-[#EFE7DE] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {!confirmClearData ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearData(true)}
                  className="text-xs font-medium text-[#7A5E4B] hover:text-rose-700 cursor-pointer"
                >
                  Apagar apenas lançamentos, contas e cartões
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-rose-700 font-medium">
                    Confirmar limpeza financeira?
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await onClearFinancialData();
                      setConfirmClearData(false);
                      setProfileFeedback({
                        type: 'ok',
                        text: 'Seus dados financeiros foram zerados.',
                      });
                    }}
                    className="rounded-md bg-rose-600 hover:bg-rose-500 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    Sim, zerar finanças
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearData(false)}
                    className="text-[11px] text-[#6B5444] cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              )}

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
      </div>
    </div>
  );
};
