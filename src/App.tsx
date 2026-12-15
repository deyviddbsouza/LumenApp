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
import {
  createEmptyState,
  getAccountBalanceCents,
  type LumenState,
} from './data/lumenRepository';
import {
  SESSION_EXPIRED_EVENT,
  lumenApi,
  setAuthToken,
  type AuthUser,
} from './data/apiClient';
import {
  ConfirmDialog,
  type ConfirmRequest,
} from './components/ConfirmDialog';
import type {
  Account,
  Budget,
  CreditCard,
  CustomCategory,
  Goal,
  ParsedQuickEntry,
  SectionId,
  Subscription,
  Transaction,
} from './types/lumen';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  countCategoryUsage,
  moveCategoryRecordsToFallback,
  renameCategoryInRecords,
} from './utils/categories';
import {
  formatMonthLabel,
  getCurrentMonthKey,
  getTodayISO,
  shiftMonthKey,
} from './utils/formatters';
import { AuthScreen } from './components/AuthScreen';
import {
  parseRecoveryFragment,
  type RecoveryFragment,
} from './utils/passwordRecovery';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ErrorBoundary } from './components/ErrorBoundary';
import { markSessionResolved } from './utils/sessionReady';
import { MobileBottomNav, Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { OverviewView } from './components/views/OverviewView';
import {
  buildReminders,
  DEFAULT_REMINDER_PREFS,
  loadReminderPrefs,
  saveReminderPrefs,
  type Reminder,
  type ReminderPrefs,
} from './utils/reminders';

// Code splitting: secondary screens and modals load on demand, keeping the
// first paint (login + dashboard) light.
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

export default function App() {
  // Retorno do link "esqueci minha senha": tokens vêm no fragmento.
  // Captura uma vez e limpa a URL para o token não ficar no histórico.
  const [recovery, setRecovery] = useState<RecoveryFragment | null>(() => {
    if (typeof window === 'undefined') return null;
    const parsed = parseRecoveryFragment(window.location.hash);
    if (parsed) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`
      );
    }
    return parsed;
  });
  const [user, setUser] = useState<AuthUser | null>(null);
  const [restoringSession, setRestoringSession] = useState(true);
  const [state, setState] = useState<LumenState>(() => createEmptyState());
  const [loadingData, setLoadingData] = useState(false);
  const [toast, setToast] = useState<{
    id: number;
    message: string;
    kind: 'success' | 'error';
  } | null>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const showToast = useCallback(
    (message: string, kind: 'success' | 'error' = 'success') => {
      window.clearTimeout(toastTimerRef.current);
      setToast({ id: Date.now(), message, kind });
      toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
    },
    []
  );
  const [confirmRequest, setConfirmRequest] =
    useState<ConfirmRequest | null>(null);
  const askConfirm = useCallback((request: ConfirmRequest) => {
    setConfirmRequest(request);
  }, []);
  const clearResolveRef = useRef<((cleared: boolean) => void) | null>(null);
  const isTempId = (id: string) => id.startsWith('temp-');
  const makeTempId = () =>
    `temp-${
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`
    }`;
  /** Blocks actions on optimistic items not yet confirmed by the server. */
  const guardTempItem = useCallback(
    (id: string): boolean => {
      if (!id.startsWith('temp-')) return false;
      showToast('Aguarde a confirmação do salvamento para continuar.', 'error');
      return true;
    },
    [showToast]
  );
  const [activeSection, setActiveSection] = useState<SectionId>('overview');
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    getCurrentMonthKey()
  );
  const [privacyHidden, setPrivacyHidden] = useState(false);
  const [txCategoryFilter, setTxCategoryFilter] = useState<string>('all');
  // Pedido para abrir Transações já filtrada (ex.: aviso de vencidos).
  const [txFilterRequest, setTxFilterRequest] = useState<{
    mode: 'pending';
    nonce: number;
  } | null>(null);
  // Lembretes: liga/desliga por tipo, salvo por usuário neste aparelho.
  const [reminderPrefs, setReminderPrefs] = useState<ReminderPrefs>(
    DEFAULT_REMINDER_PREFS
  );
  useEffect(() => {
    if (user) setReminderPrefs(loadReminderPrefs(user.id));
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const handleReminderPrefsChange = useCallback(
    (prefs: ReminderPrefs) => {
      setReminderPrefs(prefs);
      if (user) saveReminderPrefs(user.id, prefs);
    },
    [user]
  );
  const reminders = useMemo(
    () =>
      user
        ? buildReminders({
            cards: state.cards,
            transactions: state.transactions,
            budgets: state.budgets,
            prefs: reminderPrefs,
            today: getTodayISO(),
          })
        : [],
    [user, state.cards, state.transactions, state.budgets, reminderPrefs]
  );
  const handleReminderAction = useCallback((reminder: Reminder) => {
    if (reminder.kind === 'overdue-pending') {
      setTxCategoryFilter('all');
      setTxFilterRequest({ mode: 'pending', nonce: Date.now() });
    }
    setActiveSection(reminder.target);
  }, []);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modal States for Full CRUD
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txModalMode, setTxModalMode] = useState<
    'expense' | 'income' | 'card' | 'transfer'
  >('expense');
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);

  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCard | null>(null);

  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);

  const [subModalOpen, setSubModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<Subscription | null>(null);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  // Avisa a tela de intro que a sessão inicial resolveu (login ou
  // principal), para ela encerrar o fade-out sem atrasar o uso.
  useEffect(() => {
    if (!restoringSession) markSessionResolved();
  }, [restoringSession]);

  // Bumped on every local (optimistic) change so a slow background refresh
  // never overwrites fresher on-screen data with a stale snapshot.
  const mutationVersionRef = useRef(0);
  const payingInvoiceRef = useRef(false);
  // Ações por item em andamento: toque duplo não alterna/aporta duas vezes.
  const inFlightRef = useRef<Set<string>>(new Set());
  const beginInFlight = (key: string) => {
    if (inFlightRef.current.has(key)) return false;
    inFlightRef.current.add(key);
    return true;
  };
  const endInFlight = (key: string) => inFlightRef.current.delete(key);
  const applyLocal = useCallback(
    (updater: (prev: LumenState) => LumenState) => {
      mutationVersionRef.current += 1;
      setState(updater);
    },
    []
  );

  const refreshData = useCallback(async (silent = false) => {
    if (!silent) {
      setLoadingData(true);
    }
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const versionAtStart = mutationVersionRef.current;
        const data = await lumenApi.loadData();
        if (mutationVersionRef.current === versionAtStart) {
          setState(data);
          return;
        }
        // Something changed locally while loading: fetch again instead of
        // applying the stale snapshot.
      }
    } catch {
      if (!silent) {
        throw new Error('Falha ao carregar dados financeiros.');
      }
    } finally {
      if (!silent) {
        setLoadingData(false);
      }
    }
  }, []);

  const userRef = useRef<AuthUser | null>(null);
  userRef.current = user;
  useEffect(() => {
    const handleSessionExpired = () => {
      if (!userRef.current) return; // already logged out; avoid loops
      mutationVersionRef.current += 1;
      setAuthToken(null);
      setUser(null);
      setState(createEmptyState());
      setActiveSection('overview');
      setTxCategoryFilter('all');
      setTxModalOpen(false);
      setAccountModalOpen(false);
      setCardModalOpen(false);
      setBudgetModalOpen(false);
      setGoalModalOpen(false);
      setSubModalOpen(false);
      setConfirmRequest(null);
      setMobileMenuOpen(false);
      showToast('Sua sessão expirou. Entre novamente.', 'error');
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () =>
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
  }, [showToast]);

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

  // Restore the session from the httpOnly cookie so refreshing the app
  // does not log the user out.
  useEffect(() => {
    if (recovery) {
      setRestoringSession(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      const restored = await lumenApi.me();
      if (cancelled) return;
      if (restored) {
        setUser(restored);
        await refreshData(false).catch(() => undefined);
      }
      if (!cancelled) setRestoringSession(false);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAuthenticated = async (authedUser: AuthUser) => {
    setUser(authedUser);
    setActiveSection('overview');
    setTxCategoryFilter('all');
    try {
      await refreshData(false);
    } catch {
      showToast(
        'Você entrou, mas não foi possível carregar seus dados. Verifique a conexão.',
        'error'
      );
    }
  };

  const handleLogout = () => {
    void lumenApi.logout().catch(() => undefined);
    // Invalidate any in-flight refresh so it cannot repopulate state.
    mutationVersionRef.current += 1;
    setAuthToken(null);
    setUser(null);
    setState(createEmptyState());
    setActiveSection('overview');
    setTxCategoryFilter('all');
    setTxModalOpen(false);
    setAccountModalOpen(false);
    setCardModalOpen(false);
    setBudgetModalOpen(false);
    setGoalModalOpen(false);
    setSubModalOpen(false);
    setConfirmRequest(null);
    setMobileMenuOpen(false);
  };

  const existingBudgetCategories = useMemo(
    () => state.budgets.map((b) => b.category),
    [state.budgets]
  );

  const toastElement = toast && (
    <div
      key={toast.id}
      role="status"
      aria-live="polite"
      className="animate-toast-in fixed left-1/2 bottom-[calc(env(safe-area-inset-bottom)+6rem)] sm:bottom-8 z-[60] -translate-x-1/2 w-max max-w-[calc(100vw-2rem)]"
    >
      <div className="flex items-center gap-2.5 rounded-full bg-[#0F172A] pl-3 pr-5 py-2.5 shadow-xl shadow-slate-900/25">
        <span
          className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
            toast.kind === 'success'
              ? 'bg-amber-400 text-slate-950'
              : 'bg-rose-500 text-white'
          }`}
          aria-hidden="true"
        >
          {toast.kind === 'success' ? '✓' : '!'}
        </span>
        <span className="text-sm font-semibold text-white">
          {toast.message}
        </span>
      </div>
    </div>
  );

  if (!user || recovery) {
    if (!recovery && restoringSession) {
      return (
        <div className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-[#F7F7F4]">
          <svg
            viewBox="0 0 28 28"
            className="h-12 w-12 text-amber-500 animate-pulse"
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
          <p className="text-sm text-slate-600">Carregando sua conta...</p>
        </div>
      );
    }
    return (
      <>
        <AuthScreen
          onAuthenticated={handleAuthenticated}
          recoveryAccessToken={
            recovery?.kind === 'recovery' ? recovery.accessToken : null
          }
          recoveryError={recovery?.kind === 'error' ? recovery.message : null}
          onPasswordReset={() => {
            setRecovery(null);
            mutationVersionRef.current += 1;
            setAuthToken(null);
            setUser(null);
            setState(createEmptyState());
            showToast('Senha redefinida. Entre com a nova senha.');
          }}
        />
        {toastElement}
        <OfflineIndicator />
      </>
    );
  }

  /* ---------------- TRANSACTIONS CRUD ---------------- */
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

  const handleSaveTransaction = async (
    txInput: Omit<Transaction, 'id'>,
    existingId?: string
  ) => {
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.transactions.find((t) => t.id === existingId)
      : undefined;
    const optimistic = { ...txInput, id: tempId } as Transaction;
    applyLocal((prev) => ({
      ...prev,
      transactions: existingId
        ? prev.transactions.map((t) => (t.id === existingId ? optimistic : t))
        : [optimistic, ...prev.transactions],
    }));
    try {
      const saved = await lumenApi.saveTransaction(txInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        transactions: prev.transactions.map((t) =>
          t.id === tempId ? saved : t
        ),
      }));
      showToast('Lançamento salvo');
    } catch {
      // Roll back: restore the previous object on edit, remove only
      // brand-new optimistic items.
      applyLocal((prev) => ({
        ...prev,
        transactions: previous
          ? prev.transactions.map((t) => (t.id === tempId ? previous : t))
          : prev.transactions.filter((t) => t.id !== tempId),
      }));
      void refreshData(true);
      showToast('Não foi possível salvar. Tente de novo.', 'error');
    }
  };

  const handleQuickCommit = async (entry: ParsedQuickEntry) => {
    if (state.accounts.length === 0) return;
    await handleSaveTransaction({
      title: entry.title,
      amountCents: entry.amountCents,
      type: entry.type,
      category: entry.category,
      accountId: entry.accountId || state.accounts[0].id,
      cardId: entry.cardId,
      date: getTodayISO(),
      status: entry.cardId ? 'pending' : 'paid',
      isRecurring: entry.isRecurring,
      installmentCurrent: entry.installmentTotal ? 1 : undefined,
      installmentTotal: entry.installmentTotal,
    });
  };

  const handleImportTransactions = async (
    inputs: Array<Omit<Transaction, 'id'>>
  ): Promise<number> => {
    // Send in batches of 200 (endpoint limit is 500) so large statements
    // import progressively instead of failing as a whole.
    const BATCH_SIZE = 200;
    let imported = 0;
    try {
      for (let i = 0; i < inputs.length; i += BATCH_SIZE) {
        const batch = inputs.slice(i, i + BATCH_SIZE);
        const created = await lumenApi.importTransactions(batch);
        imported += created.length;
        applyLocal((prev) => ({
          ...prev,
          transactions: [...created, ...prev.transactions],
        }));
      }
    } catch (err) {
      if (imported > 0) {
        showToast(
          `${imported} lançamentos importados; o restante falhou. Tente importar o arquivo de novo — os repetidos serão detectados.`,
          'error'
        );
        return imported;
      }
      throw err;
    }
    showToast(
      imported === 1
        ? '1 lançamento importado'
        : `${imported} lançamentos importados`
    );
    return imported;
  };

  const handleTogglePaid = async (txId: string) => {
    if (guardTempItem(txId) || !beginInFlight(`tx:${txId}`)) return;
    applyLocal((prev) => ({
      ...prev,
      transactions: prev.transactions.map((tx) =>
        tx.id === txId
          ? { ...tx, status: tx.status === 'paid' ? 'pending' : 'paid' }
          : tx
      ),
    }));
    try {
      await lumenApi.toggleTransaction(txId);
    } catch {
      void refreshData(true);
    } finally {
      endInFlight(`tx:${txId}`);
    }
  };

  const handleDeleteTransaction = async (txId: string) => {
    applyLocal((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((tx) => tx.id !== txId),
    }));
    try {
      await lumenApi.deleteTransaction(txId);
      showToast('Lançamento excluído');
    } catch {
      void refreshData(true);
    }
  };

  /* ---------------- ACCOUNTS CRUD ---------------- */
  const handleSaveAccount = async (
    accInput: Omit<Account, 'id'>,
    existingId?: string
  ) => {
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.accounts.find((a) => a.id === existingId)
      : undefined;
    const optimistic = { ...accInput, id: tempId } as Account;
    applyLocal((prev) => ({
      ...prev,
      accounts: existingId
        ? prev.accounts.map((a) => (a.id === existingId ? optimistic : a))
        : [...prev.accounts, optimistic],
    }));
    try {
      const saved = await lumenApi.saveAccount(accInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) => (a.id === tempId ? saved : a)),
      }));
      showToast('Conta salva');
    } catch {
      // Roll back: restore the previous object on edit, remove only
      // brand-new optimistic items.
      applyLocal((prev) => ({
        ...prev,
        accounts: previous
          ? prev.accounts.map((a) => (a.id === tempId ? previous : a))
          : prev.accounts.filter((a) => a.id !== tempId),
      }));
      void refreshData(true);
      showToast('Não foi possível salvar. Tente de novo.', 'error');
    }
  };

  const handleAdjustAccountBalance = async (
    acc: Account,
    targetBalanceCents: number
  ) => {
    if (guardTempItem(acc.id)) return;
    const currentBalanceCents = getAccountBalanceCents(acc, state.transactions);
    const deltaCents = targetBalanceCents - currentBalanceCents;
    if (deltaCents === 0) return;
    const { id, ...rest } = acc;
    await handleSaveAccount(
      { ...rest, initialBalanceCents: acc.initialBalanceCents + deltaCents },
      id
    );
  };

  const handleDeleteAccount = async (accId: string) => {
    applyLocal((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== accId),
      transactions: prev.transactions.filter(
        (t) => t.accountId !== accId && t.targetAccountId !== accId
      ),
      subscriptions: prev.subscriptions.map((s) =>
        s.accountId === accId ? { ...s, accountId: undefined } : s
      ),
    }));
    try {
      await lumenApi.deleteAccount(accId);
      showToast('Conta excluída');
    } catch {
      void refreshData(true);
    }
  };

  /* ---------------- CARDS CRUD ---------------- */
  const handleSaveCard = async (
    cardInput: Omit<CreditCard, 'id'>,
    existingId?: string
  ) => {
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.cards.find((c) => c.id === existingId)
      : undefined;
    const optimistic = { ...cardInput, id: tempId } as CreditCard;
    applyLocal((prev) => ({
      ...prev,
      cards: existingId
        ? prev.cards.map((c) => (c.id === existingId ? optimistic : c))
        : [...prev.cards, optimistic],
    }));
    try {
      const saved = await lumenApi.saveCard(cardInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        cards: prev.cards.map((c) => (c.id === tempId ? saved : c)),
      }));
      showToast('Cartão salvo');
    } catch {
      // Roll back: restore the previous object on edit, remove only
      // brand-new optimistic items.
      applyLocal((prev) => ({
        ...prev,
        cards: previous
          ? prev.cards.map((c) => (c.id === tempId ? previous : c))
          : prev.cards.filter((c) => c.id !== tempId),
      }));
      void refreshData(true);
      showToast('Não foi possível salvar. Tente de novo.', 'error');
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    applyLocal((prev) => ({
      ...prev,
      cards: prev.cards.filter((c) => c.id !== cardId),
      transactions: prev.transactions.filter((t) => t.cardId !== cardId),
      subscriptions: prev.subscriptions.map((s) =>
        s.cardId === cardId ? { ...s, cardId: undefined } : s
      ),
    }));
    try {
      await lumenApi.deleteCard(cardId);
      showToast('Cartão excluído');
    } catch {
      void refreshData(true);
    }
  };

  const handlePayCardInvoice = async (cardId: string, accountId: string) => {
    if (payingInvoiceRef.current) return;
    if (guardTempItem(cardId) || guardTempItem(accountId)) return;
    payingInvoiceRef.current = true;
    try {
      await lumenApi.payCardInvoice(cardId, accountId);
      await refreshData(true);
      showToast('Fatura paga');
    } catch {
      showToast('Não foi possível pagar a fatura. Tente de novo.', 'error');
      void refreshData(true);
    } finally {
      payingInvoiceRef.current = false;
    }
  };

  /* ---------------- SUBSCRIPTIONS CRUD ---------------- */
  const handleSaveSubscription = async (
    subInput: Omit<Subscription, 'id'>,
    existingId?: string
  ) => {
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.subscriptions.find((s) => s.id === existingId)
      : undefined;
    const optimistic = { ...subInput, id: tempId } as Subscription;
    applyLocal((prev) => ({
      ...prev,
      subscriptions: existingId
        ? prev.subscriptions.map((s) => (s.id === existingId ? optimistic : s))
        : [...prev.subscriptions, optimistic],
    }));
    try {
      const saved = await lumenApi.saveSubscription(subInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        subscriptions: prev.subscriptions.map((s) => (s.id === tempId ? saved : s)),
      }));
      showToast('Assinatura salva');
    } catch {
      // Roll back: restore the previous object on edit, remove only
      // brand-new optimistic items.
      applyLocal((prev) => ({
        ...prev,
        subscriptions: previous
          ? prev.subscriptions.map((s) => (s.id === tempId ? previous : s))
          : prev.subscriptions.filter((s) => s.id !== tempId),
      }));
      void refreshData(true);
      showToast('Não foi possível salvar. Tente de novo.', 'error');
    }
  };

  const handleToggleSubscription = async (subId: string) => {
    if (guardTempItem(subId) || !beginInFlight(`sub:${subId}`)) return;
    applyLocal((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.map((sub) =>
        sub.id === subId
          ? { ...sub, status: sub.status === 'active' ? 'canceled' : 'active' }
          : sub
      ),
    }));
    try {
      await lumenApi.toggleSubscription(subId);
    } catch {
      void refreshData(true);
    } finally {
      endInFlight(`sub:${subId}`);
    }
  };

  const handleDeleteSubscription = async (subId: string) => {
    applyLocal((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.filter((s) => s.id !== subId),
    }));
    try {
      await lumenApi.deleteSubscription(subId);
      showToast('Assinatura excluída');
    } catch {
      void refreshData(true);
    }
  };

  /* ---------------- BUDGETS CRUD ---------------- */
  const handleSaveBudget = async (
    budInput: Omit<Budget, 'id'>,
    existingId?: string
  ) => {
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.budgets.find((b) => b.id === existingId)
      : undefined;
    const optimistic = { ...budInput, id: tempId } as Budget;
    applyLocal((prev) => ({
      ...prev,
      budgets: existingId
        ? prev.budgets.map((b) => (b.id === existingId ? optimistic : b))
        : [...prev.budgets, optimistic],
    }));
    try {
      const saved = await lumenApi.saveBudget(budInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        budgets: prev.budgets.map((b) => (b.id === tempId ? saved : b)),
      }));
      showToast('Planejamento salvo');
    } catch {
      // Roll back: restore the previous object on edit, remove only
      // brand-new optimistic items.
      applyLocal((prev) => ({
        ...prev,
        budgets: previous
          ? prev.budgets.map((b) => (b.id === tempId ? previous : b))
          : prev.budgets.filter((b) => b.id !== tempId),
      }));
      void refreshData(true);
      showToast('Não foi possível salvar. Tente de novo.', 'error');
    }
  };

  const handleDeleteBudget = async (budId: string) => {
    applyLocal((prev) => ({
      ...prev,
      budgets: prev.budgets.filter((b) => b.id !== budId),
    }));
    try {
      await lumenApi.deleteBudget(budId);
      showToast('Planejamento excluído');
    } catch {
      void refreshData(true);
    }
  };

  /* ---------------- GOALS CRUD ---------------- */
  const handleSaveGoal = async (
    goalInput: Omit<Goal, 'id'>,
    existingId?: string
  ) => {
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.goals.find((g) => g.id === existingId)
      : undefined;
    const optimistic = { ...goalInput, id: tempId } as Goal;
    applyLocal((prev) => ({
      ...prev,
      goals: existingId
        ? prev.goals.map((g) => (g.id === existingId ? optimistic : g))
        : [...prev.goals, optimistic],
    }));
    try {
      const saved = await lumenApi.saveGoal(goalInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => (g.id === tempId ? saved : g)),
      }));
      showToast('Meta salva');
    } catch {
      // Roll back: restore the previous object on edit, remove only
      // brand-new optimistic items.
      applyLocal((prev) => ({
        ...prev,
        goals: previous
          ? prev.goals.map((g) => (g.id === tempId ? previous : g))
          : prev.goals.filter((g) => g.id !== tempId),
      }));
      void refreshData(true);
      showToast('Não foi possível salvar. Tente de novo.', 'error');
    }
  };

  const handleDeleteGoal = async (goalId: string) => {
    applyLocal((prev) => ({
      ...prev,
      goals: prev.goals.filter((g) => g.id !== goalId),
    }));
    try {
      await lumenApi.deleteGoal(goalId);
      showToast('Meta excluída');
    } catch {
      void refreshData(true);
    }
  };

  const handleContributeGoal = async (goalId: string, amountCents: number) => {
    if (guardTempItem(goalId) || !beginInFlight(`goal:${goalId}`)) return;
    applyLocal((prev) => ({
      ...prev,
      goals: prev.goals.map((g) =>
        g.id === goalId
          ? {
              ...g,
              currentCents: Math.min(g.targetCents, g.currentCents + amountCents),
            }
          : g
      ),
    }));
    try {
      await lumenApi.contributeGoal(goalId, amountCents);
    } catch {
      void refreshData(true);
    } finally {
      endInFlight(`goal:${goalId}`);
    }
  };

  /* ---------------- CUSTOM CATEGORIES CRUD ---------------- */
  const handleSaveCategory = async (
    catInput: Omit<CustomCategory, 'id' | 'createdAt'>,
    existingId?: string
  ): Promise<boolean> => {
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.categories.find((c) => c.id === existingId)
      : undefined;
    const optimistic = { ...catInput, id: tempId } as CustomCategory;
    const renamed =
      previous !== undefined && previous.name !== catInput.name;
    applyLocal((prev) => {
      const base = renamed
        ? renameCategoryInRecords(prev, previous.name, catInput.name)
        : prev;
      return {
        ...base,
        categories: existingId
          ? prev.categories.map((c) => (c.id === existingId ? optimistic : c))
          : [...prev.categories, optimistic],
      };
    });
    if (renamed && txCategoryFilter === previous.name) {
      setTxCategoryFilter(catInput.name);
    }
    try {
      const saved = await lumenApi.saveCategory(catInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        categories: prev.categories.map((c) =>
          c.id === tempId ? saved : c
        ),
      }));
      showToast(existingId ? 'Categoria atualizada' : 'Categoria criada');
      return true;
    } catch (err) {
      void refreshData(true);
      showToast(
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível salvar a categoria. Tente de novo.',
        'error'
      );
      return false;
    }
  };

  const handleDeleteCategory = async (category: CustomCategory) => {
    applyLocal((prev) => {
      const moved = moveCategoryRecordsToFallback(prev, category.name);
      return {
        ...moved,
        categories: prev.categories.filter((c) => c.id !== category.id),
      };
    });
    if (txCategoryFilter === category.name) {
      setTxCategoryFilter('all');
    }
    try {
      await lumenApi.deleteCategory(category.id);
      showToast('Categoria excluída');
    } catch (err) {
      void refreshData(true);
      showToast(
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível excluir a categoria. Tente de novo.',
        'error'
      );
    }
  };

  const confirmDeleteCategory = (category: CustomCategory) => {
    if (guardTempItem(category.id)) return;
    const usage = countCategoryUsage(category.name, state);
    const parts: string[] = [];
    if (usage.transactions > 0) {
      parts.push(
        `${usage.transactions} lançamento(s) vão para “${category.kind === 'income' ? 'Receitas' : 'Outros'}”`
      );
    }
    if (usage.subscriptions > 0) {
      parts.push(`${usage.subscriptions} assinatura(s) vão para “Outros”`);
    }
    if (usage.budgets > 0) {
      parts.push('o planejamento dela será removido');
    }
    askConfirm({
      title: 'Excluir categoria?',
      description:
        parts.length > 0
          ? `A categoria “${category.name}” será apagada: ${parts.join('; ')}.`
          : `A categoria “${category.name}” será apagada permanentemente.`,
      confirmLabel: 'Excluir categoria',
      onConfirm: () => handleDeleteCategory(category),
    });
  };

  /* -------- Destructive actions: always ask first -------- */
  const confirmDeleteTransaction = (txId: string) => {
    if (guardTempItem(txId)) return;
    const tx = state.transactions.find((t) => t.id === txId);
    askConfirm({
      title: 'Excluir lançamento?',
      description: tx
        ? `O lançamento "${tx.title}" será apagado permanentemente e o saldo será recalculado.`
        : 'Este lançamento será apagado permanentemente.',
      confirmLabel: 'Excluir',
      onConfirm: () => handleDeleteTransaction(txId),
    });
  };

  const confirmDeleteAccount = (accId: string) => {
    if (guardTempItem(accId)) return;
    const acc = state.accounts.find((a) => a.id === accId);
    const txCount = state.transactions.filter(
      (t) => t.accountId === accId || t.targetAccountId === accId
    ).length;
    askConfirm({
      title: 'Excluir conta?',
      description: acc
        ? `A conta "${acc.institution} · ${acc.name}" e seus ${txCount} lançamento(s) serão apagados permanentemente. Assinaturas vinculadas ficarão sem conta.`
        : 'Esta conta e seus lançamentos serão apagados permanentemente.',
      confirmLabel: 'Excluir conta',
      onConfirm: () => handleDeleteAccount(accId),
    });
  };

  const confirmDeleteCard = (cardId: string) => {
    if (guardTempItem(cardId)) return;
    const card = state.cards.find((c) => c.id === cardId);
    const txCount = state.transactions.filter((t) => t.cardId === cardId).length;
    askConfirm({
      title: 'Excluir cartão?',
      description: card
        ? `O cartão "${card.issuer} ${card.name}" e seus ${txCount} lançamento(s), incluindo a fatura em aberto, serão apagados permanentemente.`
        : 'Este cartão e seus lançamentos serão apagados permanentemente.',
      confirmLabel: 'Excluir cartão',
      onConfirm: () => handleDeleteCard(cardId),
    });
  };

  const confirmDeleteSubscription = (subId: string) => {
    if (guardTempItem(subId)) return;
    const sub = state.subscriptions.find((x) => x.id === subId);
    askConfirm({
      title: 'Excluir assinatura?',
      description: sub
        ? `A assinatura "${sub.name}" será apagada permanentemente e deixará de entrar nas projeções.`
        : 'Esta assinatura será apagada permanentemente.',
      confirmLabel: 'Excluir',
      onConfirm: () => handleDeleteSubscription(subId),
    });
  };

  const confirmDeleteBudget = (budId: string) => {
    if (guardTempItem(budId)) return;
    const bud = state.budgets.find((b) => b.id === budId);
    askConfirm({
      title: 'Excluir planejamento?',
      description: bud
        ? `O planejamento de "${bud.category}" será apagado permanentemente. Os lançamentos da categoria não são afetados.`
        : 'Este planejamento será apagado permanentemente.',
      confirmLabel: 'Excluir',
      onConfirm: () => handleDeleteBudget(budId),
    });
  };

  const confirmDeleteGoal = (goalId: string) => {
    if (guardTempItem(goalId)) return;
    const goal = state.goals.find((g) => g.id === goalId);
    askConfirm({
      title: 'Excluir meta?',
      description: goal
        ? `A meta "${goal.title}" e seu progresso serão apagados permanentemente.`
        : 'Esta meta será apagada permanentemente.',
      confirmLabel: 'Excluir meta',
      onConfirm: () => handleDeleteGoal(goalId),
    });
  };

  const handleClearAllData = (): Promise<boolean> =>
    new Promise((resolve) => {
      clearResolveRef.current = resolve;
      askConfirm({
        title: 'Limpar meus dados?',
        description:
          'Isso apaga permanentemente todas as suas contas, cartões, lançamentos, planejamentos, metas e assinaturas. Sua conta de acesso continua existindo, mas os dados financeiros não poderão ser recuperados.',
        confirmLabel: 'Sim, apagar tudo',
        onConfirm: async () => {
          try {
            await lumenApi.clearData();
            applyLocal(() => createEmptyState());
            showToast('Dados financeiros apagados');
            clearResolveRef.current?.(true);
          } catch {
            showToast(
              'Não foi possível limpar os dados. Tente de novo.',
              'error'
            );
            clearResolveRef.current?.(false);
          } finally {
            clearResolveRef.current = null;
          }
        },
      });
    });

  return (
    <div className="min-h-dvh flex bg-[#F7F7F4] text-[#0F172A]">
      <Sidebar
        user={user}
        activeSection={activeSection}
        onSelectSection={(sec) => {
          setActiveSection(sec);
          if (sec !== 'transactions') {
            setTxCategoryFilter('all');
          }
        }}
        onLogout={handleLogout}
        onClearAllData={handleClearAllData}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {activeSection !== 'overview' && (
        <TopBar
          user={user}
          activeSection={activeSection}
          selectedMonth={selectedMonth}
          privacyHidden={privacyHidden}
          onTogglePrivacy={() => setPrivacyHidden((v) => !v)}
          onShiftMonth={(delta) =>
            setSelectedMonth((m) => shiftMonthKey(m, delta))
          }
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenNewTransaction={() => openCreateTransaction('expense')}
          onOpenProfile={() => setActiveSection('profile')}
        />
        )}

        <main className="flex-1 w-full max-w-[1400px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-4 sm:py-6 pb-24 md:pb-8">
          {(activeSection === 'transactions' ||
            activeSection === 'budgets') && (
            <div className="sm:hidden mb-3.5 flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-2 py-1.5 shadow-2xs">
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}
                aria-label="Mês anterior"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="text-xs font-semibold text-[#0F172A] capitalize">
                {formatMonthLabel(selectedMonth)}
              </span>
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}
                aria-label="Próximo mês"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {loadingData ? (
            <div className="space-y-4" role="status" aria-label="Carregando seus dados">
              <div className="h-44 rounded-3xl bg-white shadow-sm animate-pulse" />
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-24 sm:h-28 rounded-3xl bg-white shadow-sm animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : (
            // Um boundary por aba (key = seção): erro numa tela não
            // derruba a navegação, e trocar de aba reseta o fallback.
            <ErrorBoundary
              key={activeSection}
              label={`tela ${activeSection}`}
              onSecondaryAction={() => setActiveSection('overview')}
            >
            <Suspense fallback={<div className="h-44 rounded-3xl bg-white shadow-sm animate-pulse" />}>
            <div key={activeSection} className="animate-view-in">
              {activeSection === 'overview' && (
                <OverviewView
                  user={user}
                  state={state}
                  selectedMonth={selectedMonth}
                  privacyHidden={privacyHidden}
                  onTogglePrivacy={() => setPrivacyHidden((v) => !v)}
                  onShiftMonth={(delta) =>
                    setSelectedMonth((m) => shiftMonthKey(m, delta))
                  }
                  onQuickCommit={handleQuickCommit}
                  onNavigate={setActiveSection}
                  reminders={reminders}
                  onReminderAction={handleReminderAction}
                  onFilterByCategory={(cat) => {
                    setTxCategoryFilter(cat);
                    setActiveSection('transactions');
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
                  onDeleteTransaction={confirmDeleteTransaction}
                  onImportTransactions={handleImportTransactions}
                />
              )}

              {activeSection === 'accounts' && (
                <AccountsAndCardsView
                  state={state}
                  privacyHidden={privacyHidden}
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
                />
              )}

              {activeSection === 'profile' && (
                <ProfileView
                  user={user}
                  state={state}
                  onUserUpdated={setUser}
                  onClearFinancialData={handleClearAllData}
                  onLogout={handleLogout}
                  onNavigate={setActiveSection}
                  onSaveCategory={handleSaveCategory}
                  onDeleteCategory={confirmDeleteCategory}
                  reminderPrefs={reminderPrefs}
                  onReminderPrefsChange={handleReminderPrefsChange}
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
        onSecondaryAction={() => {
          setTxModalOpen(false);
          setAccountModalOpen(false);
          setCardModalOpen(false);
          setBudgetModalOpen(false);
          setGoalModalOpen(false);
          setSubModalOpen(false);
        }}
      >
      <Suspense fallback={null}>
      <TransactionModal
        open={txModalOpen}
        accounts={state.accounts}
        cards={state.cards}
        customCategories={state.categories}
        editingTransaction={editingTx}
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
        editingBudget={editingBudget}
        existingCategories={existingBudgetCategories}
        customCategories={state.categories}
        onClose={() => {
          setBudgetModalOpen(false);
          setEditingBudget(null);
        }}
        onSave={handleSaveBudget}
      />

      <GoalModal
        open={goalModalOpen}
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

      <MobileBottomNav
        activeSection={activeSection}
        onNewTransaction={() => openCreateTransaction('expense')}
        onSelectSection={(sec) => {
          setActiveSection(sec);
          if (sec !== 'transactions') {
            setTxCategoryFilter('all');
          }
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

      <OfflineIndicator />
    </div>
  );
}
