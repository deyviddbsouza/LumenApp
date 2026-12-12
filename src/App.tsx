/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildCashflowProjection,
  createEmptyState,
  getAccountBalanceCents,
  type LumenState,
} from './data/lumenRepository';
import { lumenApi, setAuthToken, type AuthUser } from './data/apiClient';
import type {
  Account,
  Budget,
  CreditCard,
  Goal,
  ParsedQuickEntry,
  SectionId,
  Subscription,
  Transaction,
} from './types/lumen';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  formatMonthLabel,
  getCurrentMonthKey,
  getTodayISO,
  shiftMonthKey,
} from './utils/formatters';
import { AuthScreen } from './components/AuthScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { MobileBottomNav, Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { TransactionModal } from './components/TransactionModal';
import { AccountModal } from './components/modals/AccountModal';
import { CardModal } from './components/modals/CardModal';
import {
  BudgetModal,
  GoalModal,
  SubscriptionModal,
} from './components/modals/PlanningModals';
import { OverviewView } from './components/views/OverviewView';
import { TransactionsView } from './components/views/TransactionsView';
import { AccountsAndCardsView } from './components/views/AccountsAndCardsView';
import { BudgetsAndGoalsView } from './components/views/BudgetsAndGoalsView';
import { ProfileView } from './components/views/ProfileView';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [restoringSession, setRestoringSession] = useState(true);
  const [state, setState] = useState<LumenState>(() => createEmptyState());
  const [loadingData, setLoadingData] = useState(false);
  const [activeSection, setActiveSection] = useState<SectionId>('overview');
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    getCurrentMonthKey()
  );
  const [horizonDays, setHorizonDays] = useState<30 | 60 | 90>(60);
  const [privacyHidden, setPrivacyHidden] = useState(false);
  const [txCategoryFilter, setTxCategoryFilter] = useState<string>('all');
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

  const refreshData = useCallback(async (silent = false) => {
    if (!silent) {
      setLoadingData(true);
    }
    try {
      const data = await lumenApi.loadData();
      setState(data);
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

  useEffect(() => {
    if (!user) return;
    let lastSyncAt = Date.now();

    const syncNow = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastSyncAt < 8_000) return;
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
    }, 30_000);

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
    await refreshData(false);
  };

  const handleLogout = () => {
    void lumenApi.logout().catch(() => undefined);
    setAuthToken(null);
    setUser(null);
    setState(createEmptyState());
    setActiveSection('overview');
    setTxCategoryFilter('all');
  };

  const projection = useMemo(
    () => buildCashflowProjection(state, horizonDays),
    [state, horizonDays]
  );

  if (!user) {
    if (restoringSession) {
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
              r="11"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeDasharray="44 12"
            />
            <circle cx="14" cy="14" r="5" fill="#0F172A" />
          </svg>
          <p className="text-sm text-slate-500">Carregando sua conta...</p>
        </div>
      );
    }
    return (
      <>
        <AuthScreen onAuthenticated={handleAuthenticated} />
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
    setEditingTx(tx);
    setTxModalOpen(true);
  };

  const handleSaveTransaction = async (
    txInput: Omit<Transaction, 'id'>,
    existingId?: string
  ) => {
    const saved = await lumenApi.saveTransaction(txInput, existingId);
    setState((prev) => ({
      ...prev,
      transactions: existingId
        ? prev.transactions.map((t) => (t.id === existingId ? saved : t))
        : [saved, ...prev.transactions],
    }));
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
    const created = await lumenApi.importTransactions(inputs);
    setState((prev) => ({
      ...prev,
      transactions: [...created, ...prev.transactions],
    }));
    return created.length;
  };

  const handleTogglePaid = async (txId: string) => {
    await lumenApi.toggleTransaction(txId);
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((tx) =>
        tx.id === txId
          ? { ...tx, status: tx.status === 'paid' ? 'pending' : 'paid' }
          : tx
      ),
    }));
  };

  const handleDeleteTransaction = async (txId: string) => {
    await lumenApi.deleteTransaction(txId);
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((tx) => tx.id !== txId),
    }));
  };

  /* ---------------- ACCOUNTS CRUD ---------------- */
  const handleSaveAccount = async (
    accInput: Omit<Account, 'id'>,
    existingId?: string
  ) => {
    const saved = await lumenApi.saveAccount(accInput, existingId);
    setState((prev) => ({
      ...prev,
      accounts: existingId
        ? prev.accounts.map((a) => (a.id === existingId ? saved : a))
        : [...prev.accounts, saved],
    }));
  };

  const handleAdjustAccountBalance = async (
    acc: Account,
    targetBalanceCents: number
  ) => {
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
    await lumenApi.deleteAccount(accId);
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== accId),
      transactions: prev.transactions.filter(
        (t) => t.accountId !== accId && t.targetAccountId !== accId
      ),
      subscriptions: prev.subscriptions.map((s) =>
        s.accountId === accId ? { ...s, accountId: undefined } : s
      ),
    }));
  };

  /* ---------------- CARDS CRUD ---------------- */
  const handleSaveCard = async (
    cardInput: Omit<CreditCard, 'id'>,
    existingId?: string
  ) => {
    const saved = await lumenApi.saveCard(cardInput, existingId);
    setState((prev) => ({
      ...prev,
      cards: existingId
        ? prev.cards.map((c) => (c.id === existingId ? saved : c))
        : [...prev.cards, saved],
    }));
  };

  const handleDeleteCard = async (cardId: string) => {
    await lumenApi.deleteCard(cardId);
    setState((prev) => ({
      ...prev,
      cards: prev.cards.filter((c) => c.id !== cardId),
      transactions: prev.transactions.filter((t) => t.cardId !== cardId),
      subscriptions: prev.subscriptions.map((s) =>
        s.cardId === cardId ? { ...s, cardId: undefined } : s
      ),
    }));
  };

  const handlePayCardInvoice = async (cardId: string, accountId: string) => {
    await lumenApi.payCardInvoice(cardId, accountId);
    await refreshData();
  };

  /* ---------------- SUBSCRIPTIONS CRUD ---------------- */
  const handleSaveSubscription = async (
    subInput: Omit<Subscription, 'id'>,
    existingId?: string
  ) => {
    const saved = await lumenApi.saveSubscription(subInput, existingId);
    setState((prev) => ({
      ...prev,
      subscriptions: existingId
        ? prev.subscriptions.map((s) => (s.id === existingId ? saved : s))
        : [...prev.subscriptions, saved],
    }));
  };

  const handleToggleSubscription = async (subId: string) => {
    await lumenApi.toggleSubscription(subId);
    setState((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.map((sub) =>
        sub.id === subId
          ? { ...sub, status: sub.status === 'active' ? 'canceled' : 'active' }
          : sub
      ),
    }));
  };

  const handleDeleteSubscription = async (subId: string) => {
    await lumenApi.deleteSubscription(subId);
    setState((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.filter((s) => s.id !== subId),
    }));
  };

  /* ---------------- BUDGETS CRUD ---------------- */
  const handleSaveBudget = async (
    budInput: Omit<Budget, 'id'>,
    existingId?: string
  ) => {
    const saved = await lumenApi.saveBudget(budInput, existingId);
    setState((prev) => ({
      ...prev,
      budgets: existingId
        ? prev.budgets.map((b) => (b.id === existingId ? saved : b))
        : [...prev.budgets, saved],
    }));
  };

  const handleDeleteBudget = async (budId: string) => {
    await lumenApi.deleteBudget(budId);
    setState((prev) => ({
      ...prev,
      budgets: prev.budgets.filter((b) => b.id !== budId),
    }));
  };

  /* ---------------- GOALS CRUD ---------------- */
  const handleSaveGoal = async (
    goalInput: Omit<Goal, 'id'>,
    existingId?: string
  ) => {
    const saved = await lumenApi.saveGoal(goalInput, existingId);
    setState((prev) => ({
      ...prev,
      goals: existingId
        ? prev.goals.map((g) => (g.id === existingId ? saved : g))
        : [...prev.goals, saved],
    }));
  };

  const handleDeleteGoal = async (goalId: string) => {
    await lumenApi.deleteGoal(goalId);
    setState((prev) => ({
      ...prev,
      goals: prev.goals.filter((g) => g.id !== goalId),
    }));
  };

  const handleContributeGoal = async (goalId: string, amountCents: number) => {
    await lumenApi.contributeGoal(goalId, amountCents);
    setState((prev) => ({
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
  };

  const handleClearAllData = async () => {
    await lumenApi.clearData();
    setState(createEmptyState());
  };

  return (
    <div className="min-h-screen flex bg-[#F7F7F4] text-[#0F172A]">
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

        <main className="flex-1 w-full max-w-[1400px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-4 sm:py-6 pb-24 md:pb-8">
          {(activeSection === 'overview' ||
            activeSection === 'transactions' ||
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
            <div className="space-y-4">
              <div className="h-32 rounded-2xl bg-[#0F172A]/20 animate-pulse" />
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-24 sm:h-28 rounded-xl bg-white border border-[#E2E8F0] animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : (
            <>
              {activeSection === 'overview' && (
                <OverviewView
                  user={user}
                  state={state}
                  selectedMonth={selectedMonth}
                  projection={projection}
                  horizonDays={horizonDays}
                  privacyHidden={privacyHidden}
                  onTogglePrivacy={() => setPrivacyHidden((v) => !v)}
                  onHorizonChange={setHorizonDays}
                  onQuickCommit={handleQuickCommit}
                  onNavigate={setActiveSection}
                  onFilterByCategory={(cat) => {
                    setTxCategoryFilter(cat);
                    setActiveSection('transactions');
                  }}
                  onOpenNewTransaction={openCreateTransaction}
                  onEditTransaction={openEditTransaction}
                  onTogglePaid={handleTogglePaid}
                  onDeleteTransaction={handleDeleteTransaction}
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
                  privacyHidden={privacyHidden}
                  onCategoryFilterChange={setTxCategoryFilter}
                  onAddTransaction={() => openCreateTransaction('expense')}
                  onEditTransaction={openEditTransaction}
                  onTogglePaid={handleTogglePaid}
                  onDeleteTransaction={handleDeleteTransaction}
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
                    setEditingAccount(acc);
                    setAccountModalOpen(true);
                  }}
                  onDeleteAccount={handleDeleteAccount}
                  onAdjustAccountBalance={handleAdjustAccountBalance}
                  onAddCard={() => {
                    setEditingCard(null);
                    setCardModalOpen(true);
                  }}
                  onEditCard={(card) => {
                    setEditingCard(card);
                    setCardModalOpen(true);
                  }}
                  onDeleteCard={handleDeleteCard}
                  onPayCardInvoice={handlePayCardInvoice}
                  onAddSubscription={() => {
                    setEditingSub(null);
                    setSubModalOpen(true);
                  }}
                  onEditSubscription={(sub) => {
                    setEditingSub(sub);
                    setSubModalOpen(true);
                  }}
                  onToggleSubscription={handleToggleSubscription}
                  onDeleteSubscription={handleDeleteSubscription}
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
                    setEditingBudget(bud);
                    setBudgetModalOpen(true);
                  }}
                  onDeleteBudget={handleDeleteBudget}
                  onAddGoal={() => {
                    setEditingGoal(null);
                    setGoalModalOpen(true);
                  }}
                  onEditGoal={(goal) => {
                    setEditingGoal(goal);
                    setGoalModalOpen(true);
                  }}
                  onDeleteGoal={handleDeleteGoal}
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
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* All CRUD Modals */}
      <TransactionModal
        open={txModalOpen}
        accounts={state.accounts}
        cards={state.cards}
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
        existingCategories={state.budgets.map((b) => b.category)}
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
        editingSub={editingSub}
        onClose={() => {
          setSubModalOpen(false);
          setEditingSub(null);
        }}
        onSave={handleSaveSubscription}
      />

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

      <OfflineIndicator />
    </div>
  );
}
