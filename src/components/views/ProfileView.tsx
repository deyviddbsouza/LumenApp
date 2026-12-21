import { Button, IconButton } from '../ui/Button';
import {
  DiscardChangesDialog,
  useBeforeUnloadGuard,
} from '../ui/UnsavedChanges';
import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Briefcase,
  Calendar,
  ChevronRight,
  CreditCard,
  Download,
  FileUp,
  KeyRound,
  LogOut,
  MapPin,
  Moon,
  Phone,
  Plus,
  Tag,
  Trash2,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import { formatBRL, formatFullDateBR } from '../../utils/formatters';
import { AVATAR_SWATCHES } from '../../utils/avatarColors';
import type { ProfileViewProps } from './profile/profileTypes';
import { useProfileForm } from './profile/useProfileForm';
import { DadosPessoaisSection } from './profile/DadosPessoaisSection';
import { InformacoesExtrasSection } from './profile/InformacoesExtrasSection';
import { SegurancaSection } from './profile/SegurancaSection';
import { CategoriasSection } from './profile/CategoriasSection';
import { LembretesSection } from './profile/LembretesSection';
import { TemaSection } from './profile/TemaSection';
import { ControleContaSection } from './profile/ControleContaSection';
import { DadosExportSection } from './profile/DadosExportSection';
import { SobreSection, type SobreDoc } from './profile/SobreSection';
import { APP_VERSION } from '../../utils/appVersion';

// Cores selecionáveis vivem em utils/avatarColors (fonte única com o
// servidor, que valida contra a mesma lista permitida).

/**
 * Orquestrador do perfil: topo, menu em grupos e a seção aberta.
 * Estado/handlers vivem em useProfileForm; cada seção é um componente
 * de apresentação em ./profile.
 */
export const ProfileView: React.FC<ProfileViewProps> = (props) => {
  const {
    user,
    state,
    privacyHidden,
    onClearFinancialData,
    onLogout,
    onNavigate,
    onDirtyChange,
    onOpenImport,
    onDeleteCategory,
    reminderPrefs,
    onReminderPrefsChange,
    themePreference,
    onThemePreferenceChange,
  } = props;
  const [sobreDoc, setSobreDoc] = useState<SobreDoc>('privacidade');
  const form = useProfileForm(props);
  const {
    openSection,
    activeMenuItem,
    markNavigateMenuItem,
    openProfileSection,
    sectionContentRef,
    initials,
    completeness,
    profileFeedback,
    setProfileFeedback,
    handleSelectAvatarColor,
    dirtySections,
    hasUnsavedChanges,
    discardUnsavedChanges,
  } = form;

  // Modo privacidade: contagens e percentual viram •• / ••%, como
  // no KpiStrip; identidade e campos editáveis não são mascarados.
  const maskCount = (value: number) => (privacyHidden ? '••' : value);

  // --- Guarda de alterações não salvas ---
  // Sair da seção aberta (outro item do menu, fechar a seção, ir para
  // Contas, sair da conta) com digitação pendente pede confirmação;
  // limpo sai direto. Importar extrato abre modal por cima e volta
  // para cá com o digitado intacto, então não passa pela guarda.
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(
    null
  );
  const requestLeave = (action: () => void) => {
    if (hasUnsavedChanges) {
      setPendingLeave(() => action);
    } else {
      action();
    }
  };
  const guardedOpenSection = (section: Parameters<typeof openProfileSection>[0]) =>
    requestLeave(() => openProfileSection(section));

  // Trocar de aba desmonta o Perfil: o App precisa saber do estado
  // sujo para confirmar antes. Ao desmontar, avisa que limpou.
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  useEffect(() => {
    onDirtyChangeRef.current?.(hasUnsavedChanges);
  }, [hasUnsavedChanges]);
  useEffect(
    () => () => {
      onDirtyChangeRef.current?.(false);
    },
    []
  );
  // Fechar/recarregar a aba do navegador com digitação pendente.
  useBeforeUnloadGuard(hasUnsavedChanges);

  const menuItem = (
    icon: React.ReactNode,
    label: string,
    subtitle: string | null,
    onClick: () => void,
    active = false,
    // Ação/navegação não expande seção: sem aria-expanded.
    expandable = true,
    // Digitação não salva nesta seção: ponto âmbar no item.
    dirty = false
  ) => (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expandable ? active : undefined}
      className={`w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer transition-colors hover:bg-surface-subtle-hover ${
        active ? 'bg-accent-tint-soft' : ''
      }`}
    >
      <span className="h-10 w-10 shrink-0 rounded-full bg-accent-tint text-accent-text-strong flex items-center justify-center">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink break-words">
          {label}
          {dirty && (
            <>
              <span
                aria-hidden="true"
                className="ml-2 inline-block h-2 w-2 rounded-full bg-accent-strong align-middle"
              />
              <span className="sr-only"> (alterações não salvas)</span>
            </>
          )}
        </span>
        {subtitle && (
          <span className="block text-xs text-ink-faint break-words">{subtitle}</span>
        )}
      </span>
      <ChevronRight
        className={`h-4 w-4 shrink-0 text-ink-muted transition-transform ${
          active ? 'rotate-90' : ''
        }`}
        aria-hidden="true"
      />
    </button>
  );

  const menuGroup = (title: string, items: React.ReactNode) => (
    <div>
      <h3 className="px-1 pb-1.5 text-xs font-bold uppercase tracking-wider text-ink-muted">
        {title}
      </h3>
      <div className="lumen-card rounded-panel bg-card shadow-card divide-y divide-border-subtle overflow-hidden">
        {items}
      </div>
    </div>
  );

  return (
    <div className="lumen-stagger space-y-4 sm:space-y-6 w-full max-w-6xl mx-auto">
      {/* Topo claro na identidade Lumen: identidade à esquerda,
          cores numa linha só, stats e completude sem espaço morto. */}
      <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg">
        <div className="flex items-center gap-4">
          <div
            className="h-16 w-16 sm:h-20 sm:w-20 rounded-full flex items-center justify-center text-on-solid font-display font-bold text-xl sm:text-2xl shrink-0 ring-4 ring-accent/70 shadow-sm"
            style={{ backgroundColor: user.avatarColor || '#0F172A' }}
            aria-hidden="true"
          >
            {initials || 'U'}
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-ink break-words">
              {user.name}
            </h2>
            <p className="text-sm text-ink-faint [overflow-wrap:anywhere]">{user.email}</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-tint px-2.5 py-0.5 text-xs font-semibold text-accent-text">
                <UserCheck className="h-3 w-3" aria-hidden="true" />
                Conta privada ativa
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                Desde {formatFullDateBR(user.createdAt.slice(0, 10))}
              </span>
            </div>
          </div>
        </div>

        {(user.occupation || user.city || user.phone) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-3 text-xs text-ink-muted">
            {user.occupation && (
              <span className="inline-flex items-center gap-1 max-w-full break-words">
                <Briefcase className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {user.occupation}
              </span>
            )}
            {user.city && (
              <span className="inline-flex items-center gap-1 max-w-full break-words">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {user.city}
              </span>
            )}
            {user.phone && (
              <span className="inline-flex items-center gap-1 font-numbers">
                <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {user.phone}
              </span>
            )}
          </div>
        )}

        {/* Cor do avatar: grade de 6 colunas, sempre uma linha só */}
        <div className="mt-4 border-t border-border-subtle pt-3">
          <div
            role="radiogroup"
            aria-label="Cor do perfil"
          >
            <span className="text-xs font-medium text-ink-muted">
              Cor do perfil
            </span>
            <div className="grid grid-cols-6">
              {AVATAR_SWATCHES.map((sw) => {
                const selected = user.avatarColor === sw.color;
                return (
                  <button
                    key={sw.color}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => handleSelectAvatarColor(sw.color)}
                    title={sw.label}
                    aria-label={`Cor ${sw.label}`}
                    className="flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
                  >
                    <span
                      aria-hidden="true"
                      className={`h-6 w-6 rounded-full border-2 transition-transform ${
                        selected
                          ? 'border-accent-border scale-110 shadow-sm'
                          : 'border-border'
                      }`}
                      style={{ backgroundColor: sw.color }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Estatísticas + completude */}
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-card bg-surface-subtle py-2.5 px-1">
            <span className="font-numbers text-base font-bold text-ink block">
              {maskCount(state.accounts.length)}
            </span>
            <span className="text-xs text-ink-muted">Contas</span>
          </div>
          <div className="rounded-card bg-surface-subtle py-2.5 px-1">
            <span className="font-numbers text-base font-bold text-ink block">
              {maskCount(state.cards.length)}
            </span>
            <span className="text-xs text-ink-muted">Cartões</span>
          </div>
          <div className="rounded-card bg-surface-subtle py-2.5 px-1">
            <span className="font-numbers text-base font-bold text-ink block">
              {maskCount(state.transactions.length)}
            </span>
            <span className="text-xs text-ink-muted">Registros</span>
          </div>
        </div>

        <div className="mt-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-ink-muted font-medium">
              Completude do perfil
            </span>
            <span className="font-numbers font-bold text-accent-text-strong">
              {privacyHidden ? '••%' : `${completeness}%`}
            </span>
          </div>
          <div
            className="h-2 w-full rounded-full bg-surface-strong overflow-hidden"
            role="progressbar"
            aria-label="Completude do perfil"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={privacyHidden ? undefined : completeness}
            aria-valuetext={
              privacyHidden
                ? 'Completude do perfil oculta pelo modo privacidade'
                : `${completeness}% do perfil completo`
            }
          >
            <div
              className="lumen-progress-bar h-full rounded-full bg-accent-strong"
              style={{ width: privacyHidden ? '0%' : `${completeness}%` }}
            />
          </div>
        </div>
      </section>

      {profileFeedback && (
        <div
          role={profileFeedback.type === 'err' ? 'alert' : 'status'}
          className={`rounded-card border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
            profileFeedback.type === 'ok'
              ? 'bg-success-tint border-success-border text-success-text-strong'
              : 'bg-danger-tint border-danger-border text-danger-text-strong'
          }`}
        >
          <span>{profileFeedback.text}</span>
          <IconButton
            type="button"
            onClick={() => setProfileFeedback(null)}
            className="hover:bg-overlay-hover-5"
            aria-label="Fechar aviso"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </IconButton>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[320px_minmax(0,1fr)] lg:grid-cols-[380px_minmax(0,1fr)] gap-4 sm:gap-6 items-start">
        {/* Menu em grupos */}
        <div className="space-y-4">
          {menuGroup(
            'Conta',
            <>
              {menuItem(
                <User className="h-5 w-5" aria-hidden="true" />,
                'Dados pessoais',
                user.monthlyIncomeCents !== null &&
                  user.monthlyIncomeCents !== undefined
                  ? `Nome, telefone, cidade e renda mensal de ${
                      privacyHidden
                        ? 'R$ ••••••'
                        : formatBRL(user.monthlyIncomeCents)
                    }`
                  : 'Nome, telefone, cidade, objetivo e renda mensal',
                () => guardedOpenSection('dados'),
                activeMenuItem === 'dados',
                true,
                dirtySections.dados
              )}
              {menuItem(
                <Plus className="h-5 w-5" aria-hidden="true" />,
                'Informações extras',
                'Chave PIX, referências e outros dados livres',
                () => guardedOpenSection('extras'),
                activeMenuItem === 'extras',
                true,
                dirtySections.extras
              )}
              {menuItem(
                <KeyRound className="h-5 w-5" aria-hidden="true" />,
                'Segurança',
                'Senha de acesso',
                () => guardedOpenSection('seguranca'),
                activeMenuItem === 'seguranca',
                true,
                dirtySections.seguranca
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
                  'Contas, cartões e assinaturas',
                  () =>
                    requestLeave(() => {
                      markNavigateMenuItem('contas');
                      onNavigate('accounts');
                    }),
                  activeMenuItem === 'contas',
                  false
                )}
              {menuItem(
                <Bell className="h-5 w-5" aria-hidden="true" />,
                'Lembretes',
                'Avisos na tela principal',
                () => guardedOpenSection('lembretes'),
                activeMenuItem === 'lembretes',
                true,
                dirtySections.lembretes
              )}
              {menuItem(
                <Moon className="h-5 w-5" aria-hidden="true" />,
                'Tema',
                themePreference === 'dark'
                  ? 'Escuro'
                  : themePreference === 'system'
                    ? 'Segue o sistema'
                    : 'Claro (padrão)',
                () => guardedOpenSection('tema'),
                activeMenuItem === 'tema',
                true,
                dirtySections.tema
              )}
              {menuItem(
                <Tag className="h-5 w-5" aria-hidden="true" />,
                'Categorias',
                privacyHidden
                  ? '•• personalizadas'
                  : state.categories.length === 0
                    ? 'Crie as suas, além das padrão'
                    : `${state.categories.length} personalizada${state.categories.length === 1 ? '' : 's'}`,
                () => guardedOpenSection('categorias'),
                activeMenuItem === 'categorias',
                true,
                dirtySections.categorias
              )}
            </>
          )}

          {menuGroup(
            'Dados',
            <>
              {(onOpenImport || onNavigate) &&
                menuItem(
                  <FileUp className="h-5 w-5" aria-hidden="true" />,
                  'Importar extrato',
                  'OFX, CSV ou PDF do banco',
                  () =>
                    onOpenImport
                      ? onOpenImport()
                      : onNavigate?.('transactions'),
                  false,
                  false
                )}
              {menuItem(
                <Download className="h-5 w-5" aria-hidden="true" />,
                'Exportar dados',
                'Baixe um JSON com tudo da sua conta',
                () => guardedOpenSection('exportar'),
                activeMenuItem === 'exportar',
                true,
                dirtySections.exportar
              )}
              {menuItem(
                <Trash2 className="h-5 w-5" aria-hidden="true" />,
                'Limpar meus dados',
                'Apaga lançamentos, contas e cartões, com confirmação',
                () => guardedOpenSection('controle'),
                activeMenuItem === 'controle',
                true,
                dirtySections.controle
              )}
            </>
          )}

          <div className="lumen-card rounded-panel bg-card shadow-card overflow-hidden">
            <button
              type="button"
              onClick={() => requestLeave(onLogout)}
              className="w-full flex items-center gap-3 px-4 py-3.5 text-left cursor-pointer transition-colors hover:bg-danger-tint-hover"
            >
              <span className="h-10 w-10 shrink-0 rounded-full bg-danger-tint text-danger-text-bright flex items-center justify-center">
                <LogOut className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-sm font-semibold text-danger-text">
                Sair da conta
              </span>
            </button>
          </div>
        </div>

        {/* Seção aberta */}
        <div ref={sectionContentRef} className="scroll-mt-4 min-w-0">
          {openSection === null && (
            <div className="lumen-card rounded-panel border border-dashed border-border bg-card p-card-lg sm:p-card-2xl text-center">
              <User className="h-6 w-6 text-ink-faint mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm font-semibold text-ink-strong">
                Toque em um item do menu
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                Dados pessoais, segurança e controle da conta abrem aqui.
              </p>
            </div>
          )}
          {openSection === 'dados' && (
            <DadosPessoaisSection form={form} user={user} />
          )}
          {openSection === 'extras' && (
            <InformacoesExtrasSection form={form} />
          )}
          {openSection === 'seguranca' && <SegurancaSection form={form} />}
          {openSection === 'categorias' && (
            <CategoriasSection
              form={form}
              state={state}
              onDeleteCategory={onDeleteCategory}
            />
          )}
          {openSection === 'lembretes' && (
            <LembretesSection
              form={form}
              reminderPrefs={reminderPrefs}
              onReminderPrefsChange={onReminderPrefsChange}
            />
          )}
          {openSection === 'tema' && (
            <TemaSection
              themePreference={themePreference}
              onThemePreferenceChange={onThemePreferenceChange}
            />
          )}
          {openSection === 'exportar' && (
            <DadosExportSection
              form={form}
              state={state}
              privacyHidden={privacyHidden}
            />
          )}
          {openSection === 'sobre' && <SobreSection doc={sobreDoc} />}
          {openSection === 'controle' && (
            <ControleContaSection
              form={form}
              onClearFinancialData={onClearFinancialData}
            />
          )}
        </div>
      </div>

      {/* Rodapé padrão de "Mais": versão (do package.json, via build)
          e Privacidade/Termos/Suporte abrindo aqui mesmo. */}
      <footer className="pt-2 pb-1 text-center space-y-2">
        <nav
          aria-label="Sobre o Lumen"
          className="flex flex-wrap items-center justify-center gap-x-1 gap-y-1"
        >
          {(
            [
              ['privacidade', 'Privacidade'],
              ['termos', 'Termos'],
              ['suporte', 'Suporte'],
            ] as Array<[SobreDoc, string]>
          ).map(([doc, label]) => (
            <Button
              key={doc}
              type="button"
              variant="ghost"
              aria-expanded={openSection === 'sobre' && sobreDoc === doc}
              onClick={() => {
                if (openSection === 'sobre') {
                  setSobreDoc(doc);
                } else {
                  requestLeave(() => {
                    setSobreDoc(doc);
                    openProfileSection('sobre');
                  });
                }
              }}
              className="text-ink-muted hover:text-ink"
            >
              {label}
            </Button>
          ))}
        </nav>
        <p className="text-xs text-ink-faint">
          Lumen · versão{' '}
          <span className="font-numbers">{APP_VERSION}</span>
        </p>
      </footer>

      <DiscardChangesDialog
        open={pendingLeave !== null}
        onContinue={() => setPendingLeave(null)}
        onDiscard={() => {
          const action = pendingLeave;
          setPendingLeave(null);
          discardUnsavedChanges();
          onDirtyChange?.(false);
          action?.();
        }}
      />
    </div>
  );
};
