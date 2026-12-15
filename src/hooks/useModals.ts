import { useCallback, useState } from 'react';
import type { ConfirmRequest } from '../components/ConfirmDialog';
import type {
  Account,
  Budget,
  CreditCard,
  Goal,
  Subscription,
  Transaction,
} from '../types/lumen';

/** Estado de abertura/edição de todos os modais de CRUD e da confirmação. */
export function useModals() {
  const [confirmRequest, setConfirmRequest] =
    useState<ConfirmRequest | null>(null);
  const askConfirm = useCallback((request: ConfirmRequest) => {
    setConfirmRequest(request);
  }, []);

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

  const closeAllModals = useCallback(() => {
    setTxModalOpen(false);
    setAccountModalOpen(false);
    setCardModalOpen(false);
    setBudgetModalOpen(false);
    setGoalModalOpen(false);
    setSubModalOpen(false);
  }, []);

  return {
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
  };
}
