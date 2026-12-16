/**
 * Esqueleto de carregamento por tela: aparece enquanto o chunk lazy da
 * aba baixa (fallback do Suspense) e enquanto os dados carregam.
 * Imita o layout real de cada tela (resumo + linhas nas alturas reais)
 * para não haver salto grosseiro quando o conteúdo entra.
 *
 * Identidade Lumen: cards brancos arredondados sobre o off-white; no
 * tema escuro, bg-card e bg-surface-strong são remapeados pelo index.css.
 * O pulso é motion-safe: com prefers-reduced-motion fica estático
 * (além da regra global do index.css). Aba oculta já pausa via
 * html.lumen-page-hidden .animate-pulse.
 */
import type { SectionId } from '../types/lumen';

const SECTION_LABELS: Record<SectionId, string> = {
  overview: 'a tela principal',
  transactions: 'Transações',
  accounts: 'Contas e Cartões',
  budgets: 'Planejamento',
  profile: 'Mais',
};

/** Barra cinza pulsante (decorativa; o pai marca aria-hidden). */
function Bar({
  className,
  rounded = 'rounded-full',
}: {
  className: string;
  rounded?: string;
}) {
  return (
    <div
      className={`${rounded} bg-surface-strong motion-safe:animate-pulse ${className}`}
    />
  );
}

function Card({
  className = '',
  padded = true,
  children,
}: {
  className?: string;
  padded?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={`rounded-panel bg-card shadow-card ${padded ? 'p-card sm:p-card-lg' : ''} ${className}`}
    >
      {children}
    </section>
  );
}

/** Cabeçalho de seção: título + subtítulo. */
function HeaderBars() {
  return (
    <div className="space-y-2">
      <Bar className="h-5 w-40 max-w-full" />
      <Bar className="h-3.5 w-56 max-w-full" />
    </div>
  );
}

/**
 * Linha de lista na altura real (~110 px): ícone redondo, título e
 * meta à esquerda, valor à direita; barra de progresso opcional
 * (Planejamento/contas com limite).
 */
function ListRow({ withProgress = false }: { withProgress?: boolean }) {
  return (
    <div className="flex min-h-[110px] flex-col justify-center gap-2.5 py-3">
      <div className="flex items-center gap-3">
        <Bar className="h-11 w-11 shrink-0" />
        <div className="min-w-0 flex-1 space-y-2">
          <Bar className="h-4 w-3/5 max-w-full" />
          <Bar className="h-3 w-2/5 max-w-full" />
        </div>
        <Bar className="h-4 w-20 shrink-0" />
      </div>
      {withProgress && <Bar className="h-2 w-full" />}
    </div>
  );
}

function ListCard({
  rows,
  withProgress = false,
  header = true,
}: {
  rows: number;
  withProgress?: boolean;
  header?: boolean;
}) {
  return (
    <Card className="space-y-2">
      {header && <HeaderBars />}
      <div className="divide-y divide-border-subtle">
        {Array.from({ length: rows }, (_, i) => (
          <ListRow key={i} withProgress={withProgress} />
        ))}
      </div>
    </Card>
  );
}

function OverviewSkeleton() {
  return (
    <>
      {/* Card de saldo */}
      <Card className="flex h-44 flex-col justify-between">
        <Bar className="h-3.5 w-28" />
        <Bar className="h-9 w-52 max-w-full" />
        <div className="flex gap-3">
          <Bar className="h-8 w-32 max-w-full" />
          <Bar className="h-8 w-32 max-w-full" />
        </div>
      </Card>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="flex h-24 sm:h-28 flex-col justify-between">
            <Bar className="h-3.5 w-20 max-w-full" />
            <Bar className="h-6 w-28 max-w-full" />
          </Card>
        ))}
      </div>
    </>
  );
}

function TransactionsSkeleton() {
  return (
    <>
      {/* Toolbar: busca, ações, filtros e resumo compacto */}
      <Card padded={false} className="space-y-3.5 p-3.5 sm:p-5">
        <Bar rounded="rounded-card" className="h-12 w-full" />
        <div className="flex flex-wrap gap-2">
          {['w-20', 'w-24', 'w-28', 'w-24'].map((w, i) => (
            <Bar key={i} className={`h-9 ${w}`} />
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 border-t border-border-subtle pt-3.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-2">
              <Bar className="h-3 w-16" />
              <Bar className="h-5 w-24 max-w-full" />
            </div>
          ))}
        </div>
      </Card>
      <ListCard rows={4} header={false} />
    </>
  );
}

function BudgetsSkeleton() {
  return (
    <>
      {/* Resumo do orçamento do mês */}
      <Card className="space-y-4">
        <HeaderBars />
        <Bar className="h-9 w-44 max-w-full" />
        <Bar className="h-2.5 w-full" />
        <Bar className="h-3.5 w-64 max-w-full" />
      </Card>
      <ListCard rows={3} withProgress />
    </>
  );
}

function AccountsSkeleton() {
  return (
    <>
      {/* Resumo: saldo total + faturas em aberto */}
      <Card className="space-y-4">
        <HeaderBars />
        <div className="space-y-2">
          <Bar className="h-3.5 w-24" />
          <Bar className="h-9 w-48 max-w-full" />
          <Bar className="h-3.5 w-40 max-w-full" />
        </div>
      </Card>
      <ListCard rows={2} />
      <ListCard rows={1} withProgress />
    </>
  );
}

function ProfileSkeleton() {
  return (
    <>
      {/* Topo: avatar, nome, e-mail */}
      <Card>
        <div className="flex flex-col items-center gap-3">
          <Bar className="h-20 w-20 sm:h-24 sm:w-24" />
          <Bar className="h-6 w-48 max-w-full" />
          <Bar className="h-4 w-56 max-w-full" />
          <Bar className="h-6 w-36" />
        </div>
      </Card>
      {/* Menu agrupado */}
      <Card padded={false} className="overflow-hidden">
        <div className="divide-y divide-border-subtle px-4 sm:px-6">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex min-h-[56px] items-center gap-3 py-3">
              <Bar className="h-9 w-9 shrink-0" />
              <Bar className="h-4 w-40 max-w-full flex-1" />
              <Bar className="h-4 w-4 shrink-0" />
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

const SKELETONS: Record<SectionId, () => React.ReactNode> = {
  overview: OverviewSkeleton,
  transactions: TransactionsSkeleton,
  accounts: AccountsSkeleton,
  budgets: BudgetsSkeleton,
  profile: ProfileSkeleton,
};

export function ViewSkeleton({ section }: { section: SectionId }) {
  const Skeleton = SKELETONS[section];
  return (
    <div aria-busy="true" className="space-y-4 sm:space-y-6">
      <p role="status" className="sr-only">
        Carregando {SECTION_LABELS[section]}…
      </p>
      <div aria-hidden="true" className="space-y-4 sm:space-y-6">
        <Skeleton />
      </div>
    </div>
  );
}
