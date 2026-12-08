/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import {
  buildCashflowProjection,
  getCardOpenInvoiceCents,
  lumenRepository,
  type LumenState,
} from './data/lumenRepository';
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
import {
  getCurrentMonthKey,
  getTodayISO,
  shiftMonthKey,
} from './utils/formatters';
import { Sidebar } from './components/Sidebar';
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

export default function App() {
  const [state, setState] = useState<LumenState>(() => lumenRepository.load());
  const [activeSection, setActiveSection] = useState<SectionId>('overview');
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    getCurrentMonthKey()
  );
  const [horizonDays, setHorizonDays] = useState<30 | 60 | 90>(60);
  const [isDark, setIsDark] = useState<boolean>(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modal States for Full CRUD
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txModalMode, setTxModalMode] = useState<'expense' | 'income' | 'card' | 'transfer'>('expense');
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
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

  useEffect(() => {
    lumenRepository.save(state);
  }, [state]);

  const projection = useMemo(
    () => buildCashflowProjection(state, horizonDays),
    [state, horizonDays]
  );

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

  const handleSaveTransaction = (
    txInput: Omit<Transaction, 'id'>,
    existingId?: string
  ) => {
    setState((prev) => {
      if (existingId) {
        return {
          ...prev,
          transactions: prev.transactions.map((t) =>
            t.id === existingId ? { ...txInput, id: existingId } : t
          ),
        };
      }
      const newTx: Transaction = { ...txInput, id: `tx_${Date.now()}` };
      return {
        ...prev,
        transactions: [newTx, ...prev.transactions],
      };
    });
  };

  const handleQuickCommit = (entry: ParsedQuickEntry) => {
    if (state.accounts.length === 0) return;
    handleSaveTransaction({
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

  const handleTogglePaid = (txId: string) => {
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((tx) =>
        tx.id === txId
          ? { ...tx, status: tx.status === 'paid' ? 'pending' : 'paid' }
          : tx
      ),
    }));
  };

  const handleDeleteTransaction = (txId: string) => {
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((tx) => tx.id !== txId),
    }));
  };

  /* ---------------- ACCOUNTS CRUD ---------------- */
  const handleSaveAccount = (
    accInput: Omit<Account, 'id'>,
    existingId?: string
  ) => {
    setState((prev) => {
      if (existingId) {
        return {
          ...prev,
          accounts: prev.accounts.map((a) =>
            a.id === existingId ? { ...accInput, id: existingId } : a
          ),
        };
      }
      const newAcc: Account = { ...accInput, id: `acc_${Date.now()}` };
      return { ...prev, accounts: [...prev.accounts, newAcc] };
    });
  };

  const handleDeleteAccount = (accId: string) => {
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
  const handleSaveCard = (
    cardInput: Omit<CreditCard, 'id'>,
    existingId?: string
  ) => {
    setState((prev) => {
      if (existingId) {
        return {
          ...prev,
          cards: prev.cards.map((c) =>
            c.id === existingId ? { ...cardInput, id: existingId } : c
          ),
        };
      }
      const newCard: CreditCard = { ...cardInput, id: `card_${Date.now()}` };
      return { ...prev, cards: [...prev.cards, newCard] };
    });
  };

  const handleDeleteCard = (cardId: string) => {
    setState((prev) => ({
      ...prev,
      cards: prev.cards.filter((c) => c.id !== cardId),
      transactions: prev.transactions.filter((t) => t.cardId !== cardId),
      subscriptions: prev.subscriptions.map((s) =>
        s.cardId === cardId ? { ...s, cardId: undefined } : s
      ),
    }));
  };

  const handlePayCardInvoice = (cardId: string, accountId: string) => {
    setState((prev) => {
      const targetCard = prev.cards.find((c) => c.id === cardId);
      if (!targetCard) return prev;
      const openAmount = getCardOpenInvoiceCents(targetCard, prev.transactions);
      if (openAmount <= 0) return prev;

      const updatedTransactions = prev.transactions.map((tx) =>
        tx.cardId === cardId && tx.type === 'expense' && tx.status === 'pending'
          ? { ...tx, status: 'paid' as const }
          : tx
      );

      const paymentTx: Transaction = {
        id: `tx_${Date.now()}`,
        title: `Pagamento Fatura ${targetCard.issuer} ${targetCard.name}`,
        amountCents: openAmount,
        type: 'expense',
        category: 'Cartão de Crédito',
        accountId,
        date: getTodayISO(),
        status: 'paid',
      };

      return {
        ...prev,
        transactions: [paymentTx, ...updatedTransactions],
      };
    });
  };

  /* ---------------- SUBSCRIPTIONS CRUD ---------------- */
  const handleSaveSubscription = (
    subInput: Omit<Subscription, 'id'>,
    existingId?: string
  ) => {
    setState((prev) => {
      if (existingId) {
        return {
          ...prev,
          subscriptions: prev.subscriptions.map((s) =>
            s.id === existingId ? { ...subInput, id: existingId } : s
          ),
        };
      }
      const newSub: Subscription = { ...subInput, id: `sub_${Date.now()}` };
      return { ...prev, subscriptions: [...prev.subscriptions, newSub] };
    });
  };

  const handleToggleSubscription = (subId: string) => {
    setState((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.map((sub) =>
        sub.id === subId
          ? { ...sub, status: sub.status === 'active' ? 'canceled' : 'active' }
          : sub
      ),
    }));
  };

  const handleDeleteSubscription = (subId: string) => {
    setState((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.filter((s) => s.id !== subId),
    }));
  };

  /* ---------------- BUDGETS CRUD ---------------- */
  const handleSaveBudget = (
    budInput: Omit<Budget, 'id'>,
    existingId?: string
  ) => {
    setState((prev) => {
      if (existingId) {
        return {
          ...prev,
          budgets: prev.budgets.map((b) =>
            b.id === existingId ? { ...budInput, id: existingId } : b
          ),
        };
      }
      const newBud: Budget = { ...budInput, id: `bud_${Date.now()}` };
      return { ...prev, budgets: [...prev.budgets, newBud] };
    });
  };

  const handleDeleteBudget = (budId: string) => {
    setState((prev) => ({
      ...prev,
      budgets: prev.budgets.filter((b) => b.id !== budId),
    }));
  };

  /* ---------------- GOALS CRUD ---------------- */
  const handleSaveGoal = (
    goalInput: Omit<Goal, 'id'>,
    existingId?: string
  ) => {
    setState((prev) => {
      if (existingId) {
        return {
          ...prev,
          goals: prev.goals.map((g) =>
            g.id === existingId ? { ...goalInput, id: existingId } : g
          ),
        };
      }
      const newGoal: Goal = { ...goalInput, id: `goal_${Date.now()}` };
      return { ...prev, goals: [...prev.goals, newGoal] };
    });
  };

  const handleDeleteGoal = (goalId: string) => {
    setState((prev) => ({
      ...prev,
      goals: prev.goals.filter((g) => g.id !== goalId),
    }));
  };

  const handleContributeGoal = (goalId: string, amountCents: number) => {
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

  const handleClearAllData = () => {
    const empty = lumenRepository.clear();
    setState(empty);
  };

  return (
    <div className="min-h-screen flex bg-[#F4F6FA] dark:bg-[#07090E] text-slate-900 dark:text-slate-100">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        onClearAllData={handleClearAllData}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeSection={activeSection}
          selectedMonth={selectedMonth}
          onShiftMonth={(delta) =>
            setSelectedMonth((m) => shiftMonthKey(m, delta))
          }
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenNewTransaction={() => openCreateTransaction('expense')}
        />

        <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-8 py-6">
          {activeSection === 'overview' && (
            <OverviewView
              state={state}
              selectedMonth={selectedMonth}
              projection={projection}
              horizonDays={horizonDays}
              onHorizonChange={setHorizonDays}
              onQuickCommit={handleQuickCommit}
              onNavigate={setActiveSection}
              onOpenNewTransaction={openCreateTransaction}
              onEditTransaction={openEditTransaction}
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
              onAddTransaction={() => openCreateTransaction('expense')}
              onEditTransaction={openEditTransaction}
              onTogglePaid={handleTogglePaid}
              onDeleteTransaction={handleDeleteTransaction}
            />
          )}

          {activeSection === 'accounts' && (
            <AccountsAndCardsView
              state={state}
              onAddAccount={() => {
                setEditingAccount(null);
                setAccountModalOpen(true);
              }}
              onEditAccount={(acc) => {
                setEditingAccount(acc);
                setAccountModalOpen(true);
              }}
              onDeleteAccount={handleDeleteAccount}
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
    </div>
  );
}
