import { useEffect, useMemo, useRef, useState } from 'react';
import { lumenApi } from '../../../data/apiClient';
import type {
  CategoryKind,
  CustomCategory,
  ProfileCustomField,
} from '../../../types/lumen';
import {
  formatCentsToInput,
  formatCityUFOnBlur,
  formatPhoneBRInput,
  formatTitleCaseBR,
  parseBRLInputToCents,
} from '../../../utils/formatters';
import {
  getPasswordChecks,
  validateEmail,
  validateFullName,
  validatePassword,
} from '../../../utils/authValidation';
import { validateCategoryInput } from '../../../utils/categories';
import { saveErrorMessage } from '../../../utils/connection';
import { customFieldDocumentError } from '../../../utils/customFieldPrivacy';
import type { ProfileSection, ProfileViewProps } from './profileTypes';

/**
 * Todo o estado e os handlers do perfil. Fica montado no ProfileView
 * (orquestrador) para a digitação não se perder ao trocar de seção;
 * as seções em ./profile são apenas apresentação.
 */
export function useProfileForm(props: ProfileViewProps) {
  const {
    user,
    state,
    onUserUpdated,
    onLogout,
    onSaveCategory,
  } = props;
  const [openSection, setOpenSection] = useState<ProfileSection | null>(null);
  // Item do menu clicado por último (cada destino tem uma entrada
  // só no menu, sem atalhos duplicados).
  const [activeMenuItem, setActiveMenuItem] = useState<string | null>(null);
  const sectionContentRef = useRef<HTMLDivElement>(null);
  const openProfileSection = (section: ProfileSection) => {
    // Clicar de novo no mesmo item fecha a seção.
    const closing = openSection === section;
    setOpenSection(closing ? null : section);
    setActiveMenuItem(closing ? null : section);
    if (closing) return;
    requestAnimationFrame(() => {
      const reducedMotion = window.matchMedia(
        '(prefers-reduced-motion: reduce)'
      ).matches;
      // No mobile o conteúdo abre abaixo do menu: rola até ele.
      if (window.innerWidth < 1024) {
        sectionContentRef.current?.scrollIntoView?.({
          behavior: reducedMotion ? 'auto' : 'smooth',
          block: 'start',
        });
      }
    });
  };
  // Item que navega para outra aba (Contas e cartões): fica ativo e
  // nenhuma seção do perfil fica aberta.
  const markNavigateMenuItem = (menuItem: string) => {
    setOpenSection(null);
    setActiveMenuItem(menuItem);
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

  // Reautenticação da troca de e-mail: o servidor exige a senha atual
  // só quando o e-mail muda (nome/avatar/etc. salvam sem senha).
  const [emailChangePassword, setEmailChangePassword] = useState('');
  const [emailPasswordError, setEmailPasswordError] = useState<string | null>(
    null
  );
  const emailPasswordRef = useRef<HTMLInputElement>(null);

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
  // Erro da seção de informações extras (ex.: CPF/CNPJ inválido):
  // aparece junto da seção, não no topo do perfil.
  const [customFieldError, setCustomFieldError] = useState<string | null>(
    null
  );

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
    } catch (err) {
      setCategoryError(
        saveErrorMessage(err, 'Não foi possível salvar a categoria. Tente de novo.')
      );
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
  // Excluir a conta exige reautenticação: frase EXCLUIR + senha atual
  // (o servidor recusa sem senha e com senha errada, sem deslogar).
  const [deletePassword, setDeletePassword] = useState('');
  const [deletePasswordError, setDeletePasswordError] = useState<
    string | null
  >(null);
  const deletePasswordRef = useRef<HTMLInputElement>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Exportar dados (JSON completo estilo LGPD, dentro do Perfil)
  const [exportingData, setExportingData] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Sair de todos os aparelhos: confirmação com senha atual (o
  // servidor revoga todas as sessões, inclusive a deste aparelho).
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [logoutAllPassword, setLogoutAllPassword] = useState('');
  const [logoutAllError, setLogoutAllError] = useState<string | null>(null);
  const logoutAllPasswordRef = useRef<HTMLInputElement>(null);
  const [loggingOutAll, setLoggingOutAll] = useState(false);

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
    .map((p) => p.charAt(0).toUpperCase())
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
  const emailChanged =
    emailValidation.valid &&
    emailValidation.normalized !== user.email.toLowerCase();

  // Voltou pro e-mail atual: some o campo e limpa a senha digitada.
  useEffect(() => {
    if (!emailChanged) {
      setEmailChangePassword('');
      setEmailPasswordError(null);
    }
  }, [emailChanged]);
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

    if (emailChanged && !emailChangePassword) {
      setEmailPasswordError(
        'Informe sua senha atual para confirmar a troca de e-mail.'
      );
      emailPasswordRef.current?.focus();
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
        // Senha só viaja quando o e-mail muda; sem troca, nem o campo existe.
        ...(emailChanged ? { currentPassword: emailChangePassword } : {}),
        phone: normalizedPhone,
        city: normalizedCity,
        occupation: normalizedOccupation,
        birthDate: birthDate.trim() ? birthDate.trim() : null,
        monthlyIncomeCents: parsedIncome,
        bio: bio.trim() ? bio.trim() : null,
      });
      onUserUpdated(res.user);
      // Campos voltam ao valor gravado (normalizado pelo servidor):
      // o indicador de "não salvo" apaga e o digitado não fica
      // divergindo do que está na conta.
      setName(res.user.name);
      setEmail(res.user.email);
      setPhone(formatPhoneBRInput(res.user.phone ?? ''));
      setCity(res.user.city ?? '');
      setOccupation(res.user.occupation ?? '');
      setBirthDate(res.user.birthDate ?? '');
      setIncomeInput(
        res.user.monthlyIncomeCents !== null &&
          res.user.monthlyIncomeCents !== undefined
          ? formatCentsToInput(res.user.monthlyIncomeCents)
          : ''
      );
      setBio(res.user.bio ?? '');
      setEmailChangePassword('');
      setEmailPasswordError(null);
      setProfileFeedback({
        type: 'ok',
        text: 'Suas informações do perfil foram salvas com sucesso.',
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Erro ao salvar informações do perfil.';
      if (emailChanged && /senha atual/i.test(message)) {
        // Erro junto do campo, sem apagar nada do que foi digitado.
        setEmailPasswordError(
          'Senha atual incorreta. Confira e tente de novo — suas informações continuam aqui.'
        );
        emailPasswordRef.current?.focus();
        emailPasswordRef.current?.select();
      } else {
        setProfileFeedback({ type: 'err', text: message });
      }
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
      // O campo apagado também limpa no formulário (senão o valor
      // antigo continuaria digitado e "não salvo").
      if (field === 'phone') setPhone('');
      if (field === 'city') setCity('');
      if (field === 'occupation') setOccupation('');
      if (field === 'birthDate') setBirthDate('');
      if (field === 'monthlyIncomeCents') setIncomeInput('');
      if (field === 'bio') setBio('');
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
      setPhone('');
      setCity('');
      setOccupation('');
      setBirthDate('');
      setIncomeInput('');
      setBio('');
      setCustomFields([]);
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
    } catch (err) {
      setProfileFeedback({
        type: 'err',
        text: saveErrorMessage(
          err,
          'Não foi possível trocar a cor do avatar. Tente de novo.'
        ),
      });
    }
  };

  const handleAddCustomField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCustomField || !newFieldLabel.trim() || !newFieldValue.trim()) return;
    const documentError = customFieldDocumentError(
      newFieldLabel.trim(),
      newFieldValue.trim()
    );
    if (documentError) {
      setCustomFieldError(documentError);
      return;
    }
    setCustomFieldError(null);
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
      setCustomFieldError(
        err instanceof Error ? err.message : 'Erro ao adicionar informação.'
      );
    } finally {
      setSavingCustomField(false);
    }
  };

  const handleSaveEditedCustomField = async (fieldId: string) => {
    if (savingCustomField || !editFieldLabel.trim() || !editFieldValue.trim()) return;
    const documentError = customFieldDocumentError(
      editFieldLabel.trim(),
      editFieldValue.trim()
    );
    if (documentError) {
      setCustomFieldError(documentError);
      return;
    }
    setCustomFieldError(null);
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
      setCustomFieldError(
        err instanceof Error ? err.message : 'Erro ao atualizar informação.'
      );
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
      setCustomFieldError(
        err instanceof Error ? err.message : 'Erro ao remover informação.'
      );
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
    if (!deletePassword) {
      setDeletePasswordError(
        'Informe sua senha atual para excluir a conta.'
      );
      deletePasswordRef.current?.focus();
      return;
    }
    setDeletingAccount(true);
    setDeletePasswordError(null);
    try {
      await lumenApi.deleteAccountProfile(deletePassword);
      setDeletePassword('');
      onLogout();
    } catch (err) {
      setDeletingAccount(false);
      const message =
        err instanceof Error ? err.message : 'Não foi possível excluir a conta. Tente de novo.';
      if (/senha atual/i.test(message)) {
        // Erro junto do campo, painel continua aberto e nada digitado
        // se perde (frase e senha seguem aqui para corrigir).
        setDeletePasswordError(
          'Senha atual incorreta. Confira e tente de novo — sua conta não foi excluída.'
        );
        deletePasswordRef.current?.focus();
        deletePasswordRef.current?.select();
      } else {
        setProfileFeedback({ type: 'err', text: message });
      }
    }
  };

  const handleExportData = async () => {
    if (exportingData) return;
    setExportingData(true);
    setExportFeedback(null);
    try {
      const { blob, filename } = await lumenApi.exportData();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Revoga depois do clique para o navegador concluir o download.
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportFeedback({
        type: 'ok',
        text: `Arquivo ${filename} gerado. Guarde-o em local seguro: ele contém todos os seus dados.`,
      });
    } catch (err) {
      setExportFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Não foi possível exportar seus dados. Tente de novo.',
      });
    } finally {
      setExportingData(false);
    }
  };

  const handleLogoutAll = async () => {
    if (loggingOutAll) return;
    if (!logoutAllPassword) {
      setLogoutAllError(
        'Informe sua senha atual para sair de todos os aparelhos.'
      );
      logoutAllPasswordRef.current?.focus();
      return;
    }
    setLoggingOutAll(true);
    setLogoutAllError(null);
    try {
      await lumenApi.logoutAll(logoutAllPassword);
      setLogoutAllPassword('');
      // Todas as sessões foram revogadas, inclusive esta: volta pro
      // login (onLogout também limpa o estado local).
      onLogout();
    } catch (err) {
      setLoggingOutAll(false);
      const message =
        err instanceof Error
          ? err.message
          : 'Não foi possível sair de todos os aparelhos. Tente de novo.';
      if (/senha atual/i.test(message)) {
        setLogoutAllError(
          'Senha atual incorreta. Confira e tente de novo — você continua conectado.'
        );
        logoutAllPasswordRef.current?.focus();
        logoutAllPasswordRef.current?.select();
      } else {
        setLogoutAllError(message);
      }
    }
  };

  // --- Alterações não salvas por seção ---
  // Comparação com o que está gravado na conta (user): digitar e
  // voltar ao valor original limpa o estado sujo sozinho. Tema e
  // lembretes salvam na hora (sem botão), então não entram aqui.
  const editingCustomField = editingFieldId
    ? customFields.find((f) => f.id === editingFieldId)
    : undefined;
  const dirtySections: Record<ProfileSection, boolean> = {
    dados:
      name.trim() !== user.name ||
      email.trim().toLowerCase() !== user.email.toLowerCase() ||
      phone !== formatPhoneBRInput(user.phone ?? '') ||
      city.trim() !== (user.city ?? '') ||
      occupation.trim() !== (user.occupation ?? '') ||
      birthDate !== (user.birthDate ?? '') ||
      incomeInput !==
        (user.monthlyIncomeCents !== null &&
        user.monthlyIncomeCents !== undefined
          ? formatCentsToInput(user.monthlyIncomeCents)
          : '') ||
      bio.trim() !== (user.bio ?? '') ||
      emailChangePassword !== '',
    extras:
      newFieldLabel.trim() !== '' ||
      newFieldValue.trim() !== '' ||
      (editingCustomField !== undefined &&
        (editFieldLabel !== editingCustomField.label ||
          editFieldValue !== editingCustomField.value)),
    seguranca:
      currentPassword !== '' ||
      newPassword !== '' ||
      logoutAllPassword !== '',
    categorias:
      categoryFormOpen &&
      (editingCategory
        ? categoryName !== editingCategory.name ||
          categoryKind !== editingCategory.kind ||
          categoryIconKey !== editingCategory.icon
        : categoryName.trim() !== '' ||
          categoryKind !== 'expense' ||
          categoryIconKey !== 'tag'),
    controle: deletePhrase !== '' || deletePassword !== '',
    lembretes: false,
    tema: false,
    exportar: false,
    sobre: false,
  };
  const hasUnsavedChanges = Object.values(dirtySections).some(Boolean);

  /**
   * Descarta a digitação pendente de todas as seções, voltando cada
   * formulário ao que está gravado. Só é chamado depois da
   * confirmação "Descartar alterações não salvas?".
   */
  const discardUnsavedChanges = () => {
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
    setEmailChangePassword('');
    setEmailPasswordError(null);

    setNewFieldLabel('');
    setNewFieldValue('');
    setEditingFieldId(null);
    setEditFieldLabel('');
    setEditFieldValue('');
    setCustomFieldError(null);

    setCurrentPassword('');
    setNewPassword('');
    setPasswordSubmitted(false);
    setPasswordFeedback(null);
    setConfirmLogoutAll(false);
    setLogoutAllPassword('');
    setLogoutAllError(null);

    setCategoryFormOpen(false);
    setEditingCategory(null);
    setCategoryName('');
    setCategoryKind('expense');
    setCategoryIconKey('tag');
    setCategoryError(null);

    setConfirmDeleteAccount(false);
    setDeletePhrase('');
    setDeletePassword('');
    setDeletePasswordError(null);
  };

  return {
    openSection,
    activeMenuItem,
    dirtySections,
    hasUnsavedChanges,
    discardUnsavedChanges,
    markNavigateMenuItem,
    sectionContentRef,
    name,
    setName,
    email,
    setEmail,
    phone,
    setPhone,
    city,
    setCity,
    occupation,
    setOccupation,
    birthDate,
    setBirthDate,
    incomeInput,
    setIncomeInput,
    bio,
    setBio,
    customFields,
    setCustomFields,
    savingProfile,
    setSavingProfile,
    profileFeedback,
    setProfileFeedback,
    newFieldLabel,
    setNewFieldLabel,
    newFieldValue,
    setNewFieldValue,
    editingFieldId,
    setEditingFieldId,
    savingCustomField,
    setSavingCustomField,
    editFieldLabel,
    setEditFieldLabel,
    editFieldValue,
    setEditFieldValue,
    customFieldError,
    setCustomFieldError,
    currentPassword,
    setCurrentPassword,
    newPassword,
    setNewPassword,
    showNewPassword,
    setShowNewPassword,
    passwordSubmitted,
    setPasswordSubmitted,
    savingPassword,
    setSavingPassword,
    passwordFeedback,
    setPasswordFeedback,
    categoryFormOpen,
    setCategoryFormOpen,
    editingCategory,
    setEditingCategory,
    categoryName,
    setCategoryName,
    categoryKind,
    setCategoryKind,
    categoryIconKey,
    setCategoryIconKey,
    categoryError,
    setCategoryError,
    savingCategory,
    setSavingCategory,
    confirmDeleteAccount,
    setConfirmDeleteAccount,
    deletePhrase,
    setDeletePhrase,
    deletePassword,
    setDeletePassword,
    deletePasswordError,
    setDeletePasswordError,
    deletePasswordRef,
    deletingAccount,
    setDeletingAccount,
    openProfileSection,
    openNewCategory,
    openEditCategory,
    handleSaveCategory,
    syncedUserIdRef,
    initials,
    completeness,
    nameValidation,
    emailValidation,
    emailChanged,
    emailChangePassword,
    setEmailChangePassword,
    emailPasswordError,
    setEmailPasswordError,
    emailPasswordRef,
    newPasswordValidation,
    newPasswordChecks,
    handleSaveCoreProfile,
    handleClearSingleField,
    handleClearAllOptionalFields,
    handleSelectAvatarColor,
    handleAddCustomField,
    handleSaveEditedCustomField,
    handleDeleteCustomField,
    handleChangePassword,
    handleDeleteAccount,
    exportingData,
    exportFeedback,
    handleExportData,
    confirmLogoutAll,
    setConfirmLogoutAll,
    logoutAllPassword,
    setLogoutAllPassword,
    logoutAllError,
    setLogoutAllError,
    logoutAllPasswordRef,
    loggingOutAll,
    handleLogoutAll,
  };
}

export type ProfileForm = ReturnType<typeof useProfileForm>;
