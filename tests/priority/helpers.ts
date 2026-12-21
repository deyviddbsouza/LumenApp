import fs from 'fs';
import os from 'os';
import path from 'path';
import { DbBase } from '../../server/db/base.ts';
import { withConnection } from '../../server/db/connection.ts';
import { withSync } from '../../server/db/sync.ts';
import { withLocalStore } from '../../server/db/localStore.ts';
import { withUsers } from '../../server/db/users.ts';
import { withData } from '../../server/db/data.ts';
import { withAccounts } from '../../server/db/accounts.ts';
import { withCards } from '../../server/db/cards.ts';
import { withTransactions } from '../../server/db/transactions.ts';
import { withSubscriptions } from '../../server/db/subscriptions.ts';
import { withBudgets } from '../../server/db/budgets.ts';
import { withGoals } from '../../server/db/goals.ts';
import { withCategories } from '../../server/db/categories.ts';
import type { LocalDatabaseFile } from '../../server/db/shared.ts';
import { getAccountBalanceCents } from '../../src/data/lumenRepository';
import type {
  Account,
  Budget,
  CreditCard,
  Goal,
  Subscription,
  Transaction,
} from '../../src/types/lumen';

/**
 * Camada de banco REAL (mesma composição de mixins de server/db.ts),
 * mas em modo local isolado: sem Postgres, sem REST, sem arquivo do
 * repo. O estado vive em memória ou num arquivo temporário próprio
 * (para o teste de persistência/reinicialização).
 *
 * Únicos stubs: o sync com o Supabase via RLS e a limpeza da sessão
 * Supabase — sem sessão/credencial eles já seriam no-op, mas o stub
 * garante que nenhum teste toque rede ou banco de produção.
 */
class TestDatabase extends withCategories(
  withGoals(
    withBudgets(
      withSubscriptions(
        withTransactions(
          withCards(
            withAccounts(
              withData(withUsers(withLocalStore(withSync(withConnection(DbBase)))))
            )
          )
        )
      )
    )
  )
) {
  private readonly filePath: string | null;

  constructor(filePath: string | null = null) {
    super();
    this.filePath = filePath;
    // Pré-carrega o cache: loadLocal() nunca lê o arquivo do repo.
    this.localCache = this.readTempFile() ?? { users: {}, dataByUser: {} };
  }

  private readTempFile(): LocalDatabaseFile | null {
    if (!this.filePath) return null;
    try {
      const parsed = JSON.parse(
        fs.readFileSync(this.filePath, 'utf8')
      ) as Partial<LocalDatabaseFile>;
      return { users: parsed.users ?? {}, dataByUser: parsed.dataByUser ?? {} };
    } catch {
      return null;
    }
  }

  override saveLocal(): void {
    if (!this.filePath || !this.localCache) return;
    fs.writeFileSync(this.filePath, JSON.stringify(this.localCache), 'utf8');
  }

  override async syncUserWithRlsIfAvailable(): Promise<number> {
    return 0;
  }

  override async getUserRlsClient(): Promise<null> {
    return null;
  }

  override async clearUserSupabaseSession(): Promise<void> {
    // Sem sessão Supabase nos testes.
  }
}

export type TestDb = InstanceType<typeof TestDatabase>;

/** Nova instância isolada (memória). Cada teste começa do zero. */
export function createTestDb(): TestDb {
  return new TestDatabase();
}

/**
 * Instância sobre arquivo temporário: criar outra com o mesmo caminho
 * simula reiniciar o processo (cache novo, dados relidos do disco).
 */
export function createFileTestDb(): { db: TestDb; filePath: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumen-priority-'));
  const filePath = path.join(dir, 'db.json');
  return {
    db: new TestDatabase(filePath),
    filePath,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

export function reopenFileTestDb(filePath: string): TestDb {
  return new TestDatabase(filePath);
}

/** noUncheckedIndexedAccess: falha com mensagem clara em vez de undefined. */
export function must<T>(value: T | undefined, label = 'elemento esperado'): T {
  if (value === undefined) {
    throw new Error(`Esperado ${label}, mas veio undefined`);
  }
  return value;
}

let seq = 0;
const nextId = (prefix: string) => `${prefix}-test-${++seq}`;

export const makeAccount = (overrides: Partial<Account> = {}): Account => ({
  id: nextId('acc'),
  name: 'Conta corrente',
  institution: 'Banco Teste',
  kind: 'checking',
  initialBalanceCents: 100_000,
  ...overrides,
});

export const makeCard = (overrides: Partial<CreditCard> = {}): CreditCard => ({
  id: nextId('card'),
  name: 'Cartão Teste',
  issuer: 'Banco Teste',
  lastFour: '1234',
  limitCents: 500_000,
  closingDay: 28,
  dueDay: 5,
  network: 'Visa',
  ...overrides,
});

export const makeTx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: nextId('tx'),
  title: 'Lançamento teste',
  amountCents: 10_000,
  type: 'expense',
  category: 'Mercado',
  accountId: '',
  date: '2026-12-10',
  status: 'paid',
  ...overrides,
});

export const makeBudget = (overrides: Partial<Budget> = {}): Budget => ({
  id: nextId('budget'),
  category: 'Mercado',
  limitCents: 80_000,
  ...overrides,
});

export const makeGoal = (overrides: Partial<Goal> = {}): Goal => ({
  id: nextId('goal'),
  title: 'Reserva',
  targetCents: 1_000_000,
  currentCents: 100_000,
  monthlyTargetCents: 50_000,
  targetDate: '2027-12-31',
  ...overrides,
});

/**
 * Data futura relativa ao dia da execução: getUserData gera ocorrência
 * de assinatura vencida, então uma data fixa vira bomba-relógio — foi o
 * que quebrou isolamento/persistência/backup em 2026-12-21, um dia
 * depois do vencimento fixo anterior (2026-12-20).
 */
const futureDateISO = (daysAhead: number): string => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysAhead);
  return date.toISOString().slice(0, 10);
};

export const makeSubscription = (
  overrides: Partial<Subscription> = {}
): Subscription => ({
  id: nextId('sub'),
  name: 'Streaming Teste',
  category: 'Assinaturas',
  amountCents: 3_990,
  billingCycle: 'monthly',
  nextBillingDate: futureDateISO(30),
  status: 'active',
  ...overrides,
});

/** Cria usuário local (sem Supabase) e devolve o id. */
export async function seedUser(
  db: TestDb,
  name = 'Usuária Teste'
): Promise<string> {
  const profile = await db.createUser({
    name,
    email: `${name.toLowerCase().replace(/\s+/g, '.')}.${++seq}@teste.local`,
    passwordHash: 'hash-de-teste',
  });
  return profile.id;
}

/** Saldo total somando todas as contas do usuário (saldos reais do app). */
export async function totalBalanceCents(
  db: TestDb,
  userId: string
): Promise<number> {
  const data = await db.getUserData(userId);
  return data.accounts.reduce(
    (sum, account) => sum + getAccountBalanceCents(account, data.transactions),
    0
  );
}

export async function accountBalanceCents(
  db: TestDb,
  userId: string,
  accountId: string
): Promise<number> {
  const data = await db.getUserData(userId);
  const account = must(
    data.accounts.find((a) => a.id === accountId),
    `conta ${accountId}`
  );
  return getAccountBalanceCents(account, data.transactions);
}

/** Status HTTP de um erro da camada de banco (404, 400...), ou null. */
export function httpStatus(err: unknown): number | null {
  if (err && typeof err === 'object' && 'statusCode' in err) {
    const code = (err as { statusCode?: unknown }).statusCode;
    return typeof code === 'number' ? code : null;
  }
  return null;
}

/** Executa e devolve o erro lançado (falha o teste se não lançar). */
export async function captureError(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (err) {
    return err;
  }
  throw new Error('Esperava erro, mas a operação foi concluída');
}
