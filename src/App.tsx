import { Button, IconButton } from './components/ui/Button';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DiscardChangesDialog } from './components/ui/UnsavedChanges';
import type { SectionId, Transaction } from './types/lumen';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  formatMonthLabel,
  getCurrentMonthKey,
  getTodayISO,
  shiftMonthKey,
} from './utils/formatters';
import { OfflineIndicator } from './components/OfflineIndicator';
import { InstallInvite } from './components/InstallInvite';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { SyncErrorBanner } from './components/SyncErrorBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MobileBottomNav, Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { OverviewView } from './components/views/OverviewView';
import { ViewSkeleton } from './components/ViewSkeleton';
import { buildReminders, type Reminder } from './utils/reminders';
import { computeAccountBalancesCents } from './utils/dashboardInsights';
import { installmentGroupSize } from './utils/installments';
import { splitGroupMembers } from './utils/transactionSplits';
import { useAuth } from './hooks/useAuth';
import { useData } from './hooks/useData';
import { useModals } from './hooks/useModals';
import { usePageVisibility } from './hooks/usePageVisibility';
import { usePreferences } from './hooks/usePreferences';
import {
  hasOpenHistoryLayers,
  hashForSection,
  pushSectionEntry,
  replaceSectionEntry,
  sectionFromLocationHash,
  setHistorySectionHandler,
} from './utils/historyNavigation';

// Code splitting: secondary screens and modals load on demand, keeping the
// first paint (dashboard) light. AuthScreen também é lazy: quem já tem
// sessão salva nem baixa a tela de login.
const AuthScreen = lazy(() =>
  import('./components/AuthScreen').then((m) => ({
    default: m.AuthScreen,
  }))
);
// Tela rara (retorno do link de confirmação): fora do bundle inicial.
const EmailConfirmedScreen = lazy(() =>
  import('./components/EmailConfirmedScreen').then((m) => ({
    default: m.EmailConfirmedScreen,
  }))
);
const TransactionModal = lazy(() =>
  import('./components/TransactionModal').then((m) => ({
    default: m.TransactionModal,
  }))
);
const AccountModal = lazy(() =>
  import('./components/modals/AccountModal').then((m) => ({
    default: m.AccountModal,
  }))
);
const CardModal = lazy(() =>
  import('./components/modals/CardModal').then((m) => ({
    default: m.CardModal,
  }))
);
const BudgetModal = lazy(() =>
  import('./components/modals/PlanningModals').then((m) => ({
    default: m.BudgetModal,
  }))
);
const GoalModal = lazy(() =>
  import('./components/modals/PlanningModals').then((m) => ({
    default: m.GoalModal,
  }))
);
const SubscriptionModal = lazy(() =>
  import('./components/modals/PlanningModals').then((m) => ({
    default: m.SubscriptionModal,
  }))
);
const TransactionsView = lazy(() =>
  import('./components/views/TransactionsView').then((m) => ({
    default: m.TransactionsView,
  }))
);
const AccountsAndCardsView = lazy(() =>
  import('./components/views/AccountsAndCardsView').then((m) => ({
    default: m.AccountsAndCardsView,
  }))
);
const BudgetsAndGoalsView = lazy(() =>
  import('./components/views/BudgetsAndGoalsView').then((m) => ({
    default: m.BudgetsAndGoalsView,
  }))
);
const ProfileView = lazy(() =>
  import('./components/views/ProfileView').then((m) => ({
    default: m.ProfileView,
  }))
);
// Importação aberta a partir do Perfil (o item do menu não pode ser
// só um atalho para Transações): mesmo modal lazy da tela de
// Transações, montado aqui para abrir de onde estiver.
const StatementImportModal = lazy(() =>
  import('./components/StatementImportModal').then((m) => ({
    default: m.StatementImportModal,
  }))
);

/** Fallback off-white (restaurando sessão / carregando a tela de login). */
const authLoadingFallback = (
  <div
    aria-busy="true"
    role="status"
    className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-surface"
  >
    <svg
      viewBox="0 0 28 28"
      className="h-12 w-12 text-accent-text-bright motion-safe:animate-pulse"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="14"
        cy="14"
        r="10"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray="47 16"
        transform="rotate(-25 14 14)"
      />
      <circle cx="14" cy="14" r="4.5" fill="#0F172A" />
    </svg>
    <p className="text-sm text-ink-muted-soft">Carregando sua conta...</p>
  </div>
);

/**
 * Orquestrador: navegação, lembretes, toast e a composição das telas.
 * Sessão em useAuth, dados/CRUD em useData, modais em useModals.
 */
export default function App() {
  // Pausa as animações infinitas (login, skeleton, spinner) com a
  // aba/app oculto; retoma ao voltar. Ver usePageVisibility + index.css.
  usePageVisibility();
  // Sem conexão, quem avisa é o indicador fixo; o banner de erro de
  // sincronização só volta quando há conexão (aí o Tentar de novo
  // faz sentido) — os dois juntos seriam o mesmo aviso duplicado.
  const { isOffline } = useOnlineStatus();
  const [toast, setToast] = useState<{
    id: number;
    message: string;
    kind: 'success' | 'error';
    action?: { label: string; onClick: () => void };
  } | null>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const showToast = useCallback(
    (
      message: string,
      kind: 'success' | 'error' = 'success',
      action?: { label: string; onClick: () => void }
    ) => {
      window.clearTimeout(toastTimerRef.current);
      setToast({ id: Date.now(), message, kind, action });
      // Com ação (ex.: Desfazer) o toast fica mais tempo na tela.
      toastTimerRef.current = window.setTimeout(
        () => setToast(null),
        action ? 6000 : 3200
      );
    },
    []
  );
  const modals = useModals();
  const {
    confirmRequest,
    setConfirmRequest,
    askConfirm,
    txModalOpen,
    setTxModalOpen,
    txModalMode,
    setTxModalMode,
    editingTx,
    setEditingTx,
    accountModalOpen,
    setAccountModalOpen,
    editingAccount,
    setEditingAccount,
    cardModalOpen,
    setCardModalOpen,
    editingCard,
    setEditingCard,
    budgetModalOpen,
    setBudgetModalOpen,
    editingBudget,
    setEditingBudget,
    goalModalOpen,
    setGoalModalOpen,
    editingGoal,
    setEditingGoal,
    subModalOpen,
    setSubModalOpen,
    editingSub,
    setEditingSub,
    closeAllModals,
  } = modals;
  // Aba inicial vem do hash (#transacoes etc.): recarregar ou abrir
  // pelo link entra direto na aba, sem piscar a Principal. Hash de
  // link de e-mail não é aba conhecida e cai na Principal (o
  // useAuth limpa o token da URL no mesmo render).
  const [activeSection, setActiveSection] = useState<SectionId>(
    () => sectionFromLocationHash() ?? 'overview'
  );
  const activeSectionRef = useRef(activeSection);
  activeSectionRef.current = activeSection;
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    getCurrentMonthKey()
  );
  const [txCategoryFilter, setTxCategoryFilter] = useState<string>('all');
  // Pedido para abrir Transações já filtrada (ex.: aviso de vencidos).
  const [txFilterRequest, setTxFilterRequest] = useState<{
    mode: 'pending' | 'income' | 'expense';
    nonce: number;
  } | null>(null);
  // Pedido para abrir Contas já no pagamento da fatura daquele
  // cartão (atalho do aviso de fatura na Principal).
  const [payCardRequest, setPayCardRequest] = useState<{
    cardId: string;
    nonce: number;
  } | null>(null);
  const [profileImportOpen, setProfileImportOpen] = useState(false);
  // Digitação não salva no Perfil: trocar de aba desmonta o Perfil e
  // perderia o digitado, então a navegação pede confirmação antes.
  const profileDirtyRef = useRef(false);
  const [pendingProfileLeave, setPendingProfileLeave] = useState<
    { kind: 'section'; section: SectionId } | { kind: 'logout' } | null
  >(null);

  const data = useData({
    showToast,
    askConfirm,
    txCategoryFilter,
    setTxCategoryFilter,
  });
  const {
    state,
    loadingData,
    syncError,
    hasLoadedData,
    refreshData,
    resetData,
    guardTempItem,
    clearResolveRef,
    handleSaveTransaction,
    handleQuickCommit,
    handleImportTransactions,
    handleTogglePaid,
    handleToggleReconciled,
    deleteTransactionWithUndo,
    handleBulkTransactionAction,
    handleSaveAccount,
    handleAdjustAccountBalance,
    confirmDeleteAccount,
    handleSaveCard,
    confirmDeleteCard,
    handlePayCardInvoice,
    handleSaveSubscription,
    handleToggleSubscription,
    confirmDeleteSubscription,
    handleSaveBudget,
    confirmDeleteBudget,
    handleSaveGoal,
    confirmDeleteGoal,
    handleContributeGoal,
    handleCopyBudgetsFromPreviousMonth,
    handleSaveCategory,
    confirmDeleteCategory,
    handleClearAllData,
  } = data;

  const {
    recovery,
    emailConfirmation,
    dismissEmailConfirmation,
    user,
    setUser,
    restoringSession,
    handleAuthenticated,
    handleLogout,
    handlePasswordReset,
    loginPrefillEmail,
    sessionNotice,
  } = useAuth({
    refreshData,
    showToast,
    resetData,
    resetUi: () => {
      setActiveSection('overview');
      replaceSectionEntry('overview');
      setTxCategoryFilter('all');
      closeAllModals();
      setConfirmRequest(null);
    },
    onAuthenticatedUi: () => {
      // Login a partir de link com aba no hash (#transacoes) cai
      // direto nela; sem hash de aba, Principal como sempre.
      setActiveSection(sectionFromLocationHash() ?? 'overview');
      setTxCategoryFilter('all');
    },
  });

  // Aplica a aba sem tocar no histórico (voltar/avançar já moveu a
  // entrada; quem empurra é a troca pela interface, abaixo).
  const applySection = useCallback((sec: SectionId) => {
    setActiveSection(sec);
    if (sec !== 'transactions') {
      setTxCategoryFilter('all');
    }
  }, []);
  const selectSection = useCallback(
    (sec: SectionId) => {
      if (sec === activeSectionRef.current) return;
      pushSectionEntry(sec);
      applySection(sec);
    },
    [applySection]
  );
  const requestSelectSection = useCallback(
    (sec: SectionId) => {
      if (
        activeSection === 'profile' &&
        sec !== 'profile' &&
        profileDirtyRef.current
      ) {
        setPendingProfileLeave({ kind: 'section', section: sec });
        return;
      }
      selectSection(sec);
    },
    [activeSection, selectSection]
  );
  const requestLogout = useCallback(() => {
    if (activeSection === 'profile' && profileDirtyRef.current) {
      setPendingProfileLeave({ kind: 'logout' });
      return;
    }
    handleLogout();
  }, [activeSection, handleLogout]);

  // Voltar/avançar do navegador (e o voltar do Android/PWA): troca
  // de aba sem sair do app. Sair do Perfil com digitação não salva
  // pede a mesma confirmação da troca pela interface; recusar
  // mantém a aba e a URL volta a apontar para ela (efeito abaixo).
  useEffect(() => {
    setHistorySectionHandler((sec) => {
      // Sem sessão (login/recuperação) o voltar não troca a aba por
      // trás da tela de entrada; ao entrar, o hash manda.
      if (!user || recovery || emailConfirmation) return false;
      if (sec === activeSectionRef.current) return true;
      if (
        activeSectionRef.current === 'profile' &&
        sec !== 'profile' &&
        profileDirtyRef.current
      ) {
        setPendingProfileLeave({ kind: 'section', section: sec });
        return false;
      }
      applySection(sec);
      return true;
    });
    return () => setHistorySectionHandler(null);
  }, [applySection, user, recovery, emailConfirmation]);

  // URL sempre com o hash da aba ativa depois de entrar: normaliza
  // hash inválido/ausente/alias sem empurrar histórico. Com modal
  // aberto não mexe (a entrada atual é a do modal); no login e nas
  // páginas de retorno de e-mail, a URL fica como está.
  useEffect(() => {
    if (!user || recovery || emailConfirmation) return;
    if (hasOpenHistoryLayers()) return;
    if (window.location.hash !== hashForSection(activeSection)) {
      replaceSectionEntry(activeSection);
    }
  }, [user, recovery, emailConfirmation, activeSection, pendingProfileLeave]);

  // Tema, lembretes e modo privacidade sincronizados na conta
  // (localStorage é só cache anti-flash/offline) — o olho começa
  // do cache de boot para os saldos não piscarem na abertura.
  // Ver hooks/usePreferences.
  const {
    themePreference,
    handleThemePreferenceChange,
    reminderPrefs,
    handleReminderPrefsChange,
    privacyHidden,
    handleTogglePrivacy,
  } = usePreferences(user, (preferences) => {
    setUser((current) =>
      current ? { ...current, preferences } : current
    );
  });

  const reminders = useMemo(
    () =>
      user
        ? buildReminders({
            cards: state.cards,
            transactions: state.transactions,
            budgets: state.budgets,
            goals: state.goals,
            accounts: state.accounts,
            subscriptions: state.subscriptions,
            prefs: reminderPrefs,
            today: getTodayISO(),
          })
        : [],
    [user, state.cards, state.transactions, state.budgets, state.goals, state.accounts, state.subscriptions, reminderPrefs]
  );
  const handleReminderAction = useCallback((reminder: Reminder) => {
    if (reminder.kind === 'overdue-pending') {
      setTxCategoryFilter('all');
      setTxFilterRequest({ mode: 'pending', nonce: Date.now() });
    }
    selectSection(reminder.target);
  }, [selectSection]);

  // Sync em segundo plano: a cada 10s com a aba visível e ao voltar
  // o foco/conexão (com respiro mínimo de 3s entre sincronizações).
  useEffect(() => {
    if (!user) return;
    let lastSyncAt = Date.now();

    const syncNow = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastSyncAt < 3_000) return;
      lastSyncAt = now;
      void refreshData(true);
    };

    document.addEventListener('visibilitychange', syncNow);
    window.addEventListener('focus', syncNow);
    window.addEventListener('online', syncNow);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncNow();
      }
    }, 10_000);

    return () => {
      document.removeEventListener('visibilitychange', syncNow);
      window.removeEventListener('focus', syncNow);
      window.removeEventListener('online', syncNow);
      window.clearInterval(intervalId);
    };
  }, [user, refreshData]);

  const toastElement = toast && (
    <div
      key={toast.id}
      role="status"
      aria-live="polite"
      className="animate-toast-in fixed left-1/2 bottom-[calc(env(safe-area-inset-bottom)+6rem)] lg:bottom-8 z-[60] -translate-x-1/2 w-max max-w-[calc(100vw-2rem)]"
    >
      <div className={`flex items-center gap-2.5 rounded-full bg-primary pl-3 py-2.5 shadow-raised shadow-elevation/25 ${toast.action ? 'pr-2' : 'pr-5'}`}>
        <span
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
            toast.kind === 'success'
              ? 'bg-accent text-on-accent'
              : 'bg-danger-bright text-on-solid'
          }`}
          aria-hidden="true"
        >
          {toast.kind === 'success' ? '✓' : '!'}
        </span>
        <span className="min-w-0 break-words text-sm font-semibold text-on-solid">
          {toast.message}
        </span>
        {toast.action && (
          <Button
            type="button"
            onClick={() => {
              const action = toast.action;
              setToast(null);
              action?.onClick();
            }}
            className="shrink-0"
          >
            {toast.action.label}
          </Button>
        )}
      </div>
    </div>
  );


  // Retorno do link de confirmação de e-mail: tela própria por cima
  // de tudo. Ao continuar, com sessão local válida cai no app; sem
  // sessão (ou ainda restaurando), no login/carregamento abaixo.
  if (emailConfirmation) {
    return (
      <>
        <Suspense fallback={authLoadingFallback}>
          <EmailConfirmedScreen
            result={emailConfirmation}
            hasSession={Boolean(user)}
            onContinue={dismissEmailConfirmation}
          />
        </Suspense>
        {toastElement}
        <OfflineIndicator />
      </>
    );
  }

  if (!user || recovery) {
    if (!recovery && restoringSession) {
      return authLoadingFallback;
    }
    return (
      <>
        <Suspense fallback={authLoadingFallback}>
          <AuthScreen
            onAuthenticated={handleAuthenticated}
            recoveryAccessToken={
              recovery?.kind === 'recovery' ? recovery.accessToken : null
            }
            recoveryError={recovery?.kind === 'error' ? recovery.message : null}
            onPasswordReset={handlePasswordReset}
            initialEmail={loginPrefillEmail}
            sessionNotice={sessionNotice}
          />
        </Suspense>
        {toastElement}
        <OfflineIndicator variant="auth" />
      </>
    );
  }

  const openCreateTransaction = (
    mode: 'expense' | 'income' | 'card' | 'transfer' = 'expense'
  ) => {
    setEditingTx(null);
    setTxModalMode(mode);
    setTxModalOpen(true);
  };

  const openEditTransaction = (tx: Transaction) => {
    if (guardTempItem(tx.id)) return;
    setEditingTx(tx);
    setTxModalOpen(true);
  };


  return (
    <div className="min-h-dvh flex bg-surface text-ink">
      <Sidebar
        user={user}
        activeSection={activeSection}
        onSelectSection={requestSelectSection}
        onLogout={requestLogout}
        onClearAllData={handleClearAllData}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {activeSection !== 'overview' && (
        <TopBar
          user={user}
          activeSection={activeSection}
          selectedMonth={selectedMonth}
          privacyHidden={privacyHidden}
          onTogglePrivacy={handleTogglePrivacy}
          onShiftMonth={(delta) =>
            setSelectedMonth((m) => shiftMonthKey(m, delta))
          }
          onOpenNewTransaction={() => openCreateTransaction('expense')}
          onOpenProfile={() => requestSelectSection('profile')}
        />
        )}

        {/* Na Principal não há TopBar (quem incluía a safe-area do
            topo): sem somar env(safe-area-inset-top) aqui, a saudação
            do card de saldo nasce sob a barra de status do iPhone
            (viewport-fit=cover) e o iOS a mostra embaçada. Nas outras
            abas a TopBar sticky já cobre a safe-area — não duplicar. */}
        <main
          className={`flex-1 w-full min-w-0 max-w-[1400px] mx-auto px-3.5 sm:px-6 md:px-8 lg:px-8 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-8 ${
            activeSection === 'overview'
              ? 'pt-[calc(env(safe-area-inset-top)+1rem)] sm:pt-[calc(env(safe-area-inset-top)+1.5rem)] lg:pb-6'
              : 'pt-4 sm:py-6'
          }`}
        >
          {syncError && !loadingData && !isOffline && (
            <SyncErrorBanner
              hasLoadedData={hasLoadedData}
              onRetry={() => void refreshData(false).catch(() => undefined)}
            />
          )}
          {(activeSection === 'transactions' ||
            activeSection === 'budgets') && (
            <div className="sm:hidden mb-3.5 flex items-center justify-between gap-2 rounded-control border border-border bg-card px-2 py-1.5 shadow-2xs">
              <IconButton shape="rounded"
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}
                aria-label="Mês anterior"
                className="text-ink hover:bg-surface-subtle-hover"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </IconButton>
              <span className="text-xs font-semibold text-ink capitalize">
                {formatMonthLabel(selectedMonth)}
              </span>
              <IconButton shape="rounded"
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}
                aria-label="Próximo mês"
                className="text-ink hover:bg-surface-subtle-hover"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </IconButton>
            </div>
          )}

          {loadingData ? (
            // Esqueleto fiel à aba ativa (na principal, o do dashboard).
            <ViewSkeleton section={activeSection} />
          ) : (
            // Um boundary por aba (key = seção): erro numa tela não
            // derruba a navegação, e trocar de aba reseta o fallback.
            <ErrorBoundary
              key={activeSection}
              label={`tela ${activeSection}`}
              onSecondaryAction={() => selectSection('overview')}
            >
            {/* Chunk lazy da aba baixando: esqueleto no layout dela,
                nunca tela em branco nem bloco genérico. */}
            <Suspense fallback={<ViewSkeleton section={activeSection} />}>
            <div key={activeSection} className="animate-view-in">
              {activeSection === 'overview' && (
                <OverviewView
                  user={user}
                  state={state}
                  selectedMonth={selectedMonth}
                  privacyHidden={privacyHidden}
                  onTogglePrivacy={handleTogglePrivacy}
                  onShiftMonth={(delta) =>
                    setSelectedMonth((m) => shiftMonthKey(m, delta))
                  }
                  onQuickCommit={handleQuickCommit}
                  onNavigate={requestSelectSection}
                  reminders={reminders}
                  onReminderAction={handleReminderAction}
                  onPayCardInvoiceRequest={(cardId) => {
                    setPayCardRequest({ cardId, nonce: Date.now() });
                    selectSection('accounts');
                  }}
                  onFilterByCategory={(cat) => {
                    setTxCategoryFilter(cat);
                    selectSection('transactions');
                  }}
                  onViewTransactionsByType={(type) => {
                    setTxCategoryFilter('all');
                    setTxFilterRequest({ mode: type, nonce: Date.now() });
                    selectSection('transactions');
                  }}
                  onOpenNewTransaction={openCreateTransaction}
                  onOpenNewAccount={() => {
                    setEditingAccount(null);
                    setAccountModalOpen(true);
                  }}
                  onOpenNewCard={() => {
                    setEditingCard(null);
                    setCardModalOpen(true);
                  }}
                />
              )}

              {activeSection === 'transactions' && (
                <TransactionsView
                  state={state}
                  selectedMonth={selectedMonth}
                  categoryFilter={txCategoryFilter}
                  filterRequest={txFilterRequest}
                  privacyHidden={privacyHidden}
                  onCategoryFilterChange={setTxCategoryFilter}
                  onAddTransaction={() => openCreateTransaction('expense')}
                  onEditTransaction={openEditTransaction}
                  onTogglePaid={handleTogglePaid}
                  onToggleReconciled={handleToggleReconciled}
                  onDeleteTransaction={deleteTransactionWithUndo}
                  onBulkAction={handleBulkTransactionAction}
                  onImportTransactions={handleImportTransactions}
                  onAdjustAccountBalance={handleAdjustAccountBalance}
                />
              )}

              {activeSection === 'accounts' && (
                <AccountsAndCardsView
                  state={state}
                  privacyHidden={privacyHidden}
                  payCardRequest={payCardRequest}
                  onAddAccount={() => {
                    setEditingAccount(null);
                    setAccountModalOpen(true);
                  }}
                  onEditAccount={(acc) => {
                    if (guardTempItem(acc.id)) return;
                    setEditingAccount(acc);
                    setAccountModalOpen(true);
                  }}
                  onDeleteAccount={confirmDeleteAccount}
                  onAdjustAccountBalance={handleAdjustAccountBalance}
                  onAddCard={() => {
                    setEditingCard(null);
                    setCardModalOpen(true);
                  }}
                  onEditCard={(card) => {
                    if (guardTempItem(card.id)) return;
                    setEditingCard(card);
                    setCardModalOpen(true);
                  }}
                  onDeleteCard={confirmDeleteCard}
                  onPayCardInvoice={handlePayCardInvoice}
                  onAddSubscription={() => {
                    setEditingSub(null);
                    setSubModalOpen(true);
                  }}
                  onEditSubscription={(sub) => {
                    if (guardTempItem(sub.id)) return;
                    setEditingSub(sub);
                    setSubModalOpen(true);
                  }}
                  onToggleSubscription={handleToggleSubscription}
                  onDeleteSubscription={confirmDeleteSubscription}
                />
              )}

              {activeSection === 'budgets' && (
                <BudgetsAndGoalsView
                  state={state}
                  selectedMonth={selectedMonth}
                  privacyHidden={privacyHidden}
                  onAddBudget={() => {
                    setEditingBudget(null);
                    setBudgetModalOpen(true);
                  }}
                  onEditBudget={(bud) => {
                    if (guardTempItem(bud.id)) return;
                    setEditingBudget(bud);
                    setBudgetModalOpen(true);
                  }}
                  onDeleteBudget={confirmDeleteBudget}
                  onAddGoal={() => {
                    setEditingGoal(null);
                    setGoalModalOpen(true);
                  }}
                  onEditGoal={(goal) => {
                    if (guardTempItem(goal.id)) return;
                    setEditingGoal(goal);
                    setGoalModalOpen(true);
                  }}
                  onDeleteGoal={confirmDeleteGoal}
                  onContributeGoal={handleContributeGoal}
                  onCopyBudgetsFromPreviousMonth={handleCopyBudgetsFromPreviousMonth}
                />
              )}

              {activeSection === 'profile' && (
                <ProfileView
                  user={user}
                  state={state}
                  privacyHidden={privacyHidden}
                  onUserUpdated={setUser}
                  onClearFinancialData={handleClearAllData}
                  onLogout={handleLogout}
                  onNavigate={requestSelectSection}
                  onDirtyChange={(dirty) => {
                    profileDirtyRef.current = dirty;
                  }}
                  onOpenImport={() => setProfileImportOpen(true)}
                  onSaveCategory={handleSaveCategory}
                  onDeleteCategory={confirmDeleteCategory}
                  reminderPrefs={reminderPrefs}
                  onReminderPrefsChange={handleReminderPrefsChange}
                  themePreference={themePreference}
                  onThemePreferenceChange={handleThemePreferenceChange}
                />
              )}
            </div>
            </Suspense>
            </ErrorBoundary>
          )}
        </main>
      </div>

      {/* All CRUD Modals: erro num formulário não derruba o app;
          "Fechar" fecha todos e "Tentar novamente" remonta o modal. */}
      <ErrorBoundary
        variant="modal"
        label="modais"
        secondaryLabel="Fechar"
        onSecondaryAction={closeAllModals}
      >
      <Suspense fallback={null}>
      <TransactionModal
        open={txModalOpen}
        accounts={state.accounts}
        cards={state.cards}
        customCategories={state.categories}
        editingTransaction={editingTx}
        installmentGroupSize={
          editingTx
            ? installmentGroupSize(state.transactions, editingTx)
            : 1
        }
        splitParts={
          editingTx?.splitGroupId
            ? splitGroupMembers(state.transactions, editingTx).map(
                (part) => ({
                  category: part.category,
                  amountCents: part.amountCents,
                })
              )
            : undefined
        }
        defaultMode={txModalMode}
        onClose={() => {
          setTxModalOpen(false);
          setEditingTx(null);
        }}
        onSave={handleSaveTransaction}
      />

      <AccountModal
        open={accountModalOpen}
        editingAccount={editingAccount}
        onClose={() => {
          setAccountModalOpen(false);
          setEditingAccount(null);
        }}
        onSave={handleSaveAccount}
      />

      <CardModal
        open={cardModalOpen}
        editingCard={editingCard}
        onClose={() => {
          setCardModalOpen(false);
          setEditingCard(null);
        }}
        onSave={handleSaveCard}
      />

      <BudgetModal
        open={budgetModalOpen}
        month={selectedMonth}
        editingBudget={editingBudget}
        existingCategories={state.budgets.filter((b) => b.month === selectedMonth).map((b) => b.category)}
        customCategories={state.categories}
        onClose={() => {
          setBudgetModalOpen(false);
          setEditingBudget(null);
        }}
        onSave={handleSaveBudget}
      />

      <GoalModal
        open={goalModalOpen}
        accounts={state.accounts}
        accountBalances={computeAccountBalancesCents(state.accounts, state.transactions)}
        editingGoal={editingGoal}
        onClose={() => {
          setGoalModalOpen(false);
          setEditingGoal(null);
        }}
        onSave={handleSaveGoal}
      />

      <SubscriptionModal
        open={subModalOpen}
        accounts={state.accounts}
        cards={state.cards}
        customCategories={state.categories}
        editingSub={editingSub}
        onClose={() => {
          setSubModalOpen(false);
          setEditingSub(null);
        }}
        onSave={handleSaveSubscription}
      />
      </Suspense>
      </ErrorBoundary>

      {profileImportOpen && (
        <ErrorBoundary
          variant="modal"
          label="importação de extrato"
          title="Algo deu errado na importação"
          secondaryLabel="Fechar"
          onSecondaryAction={() => setProfileImportOpen(false)}
        >
          <Suspense fallback={null}>
            <StatementImportModal
              accounts={state.accounts}
              cards={state.cards}
              customCategories={state.categories}
              existingTransactions={state.transactions}
              onClose={() => setProfileImportOpen(false)}
              onImport={handleImportTransactions}
              onAdjustAccountBalance={handleAdjustAccountBalance}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      <MobileBottomNav
        activeSection={activeSection}
        onNewTransaction={openCreateTransaction}
        onSelectSection={requestSelectSection}
      />

      <DiscardChangesDialog
        open={pendingProfileLeave !== null}
        onContinue={() => setPendingProfileLeave(null)}
        onDiscard={() => {
          const pending = pendingProfileLeave;
          setPendingProfileLeave(null);
          profileDirtyRef.current = false;
          if (pending?.kind === 'section') selectSection(pending.section);
          if (pending?.kind === 'logout') handleLogout();
        }}
      />

      <ConfirmDialog
        request={confirmRequest}
        onClose={() => setConfirmRequest(null)}
        onCancel={() => {
          setConfirmRequest(null);
          clearResolveRef.current?.(false);
          clearResolveRef.current = null;
        }}
      />

      {toastElement}

      {/* Convite forte de instalação (celular/tablet, primeira
          visita): só aqui dentro — depois de entrar, na Principal,
          sem modal aberto. Nunca no carrossel/login, recuperação
          ou confirmação de e-mail, que retornam antes deste ponto. */}
      <InstallInvite
        enabled={
          activeSection === 'overview' &&
          !loadingData &&
          !profileImportOpen &&
          !confirmRequest &&
          !pendingProfileLeave &&
          !txModalOpen &&
          !accountModalOpen &&
          !cardModalOpen &&
          !budgetModalOpen &&
          !goalModalOpen &&
          !subModalOpen
        }
      />

      <OfflineIndicator />
    </div>
  );
}
