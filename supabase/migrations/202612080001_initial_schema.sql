-- Lumen: Schema inicial (Fase 0)
-- Todas as tabelas possuem id uuid, created_at, updated_at, user_id (quando aplicavel) e RLS ativada.
-- Valores monetarios armazenados exclusivamente como BIGINT em centavos (moeda padrao: BRL).

create extension if not exists "pgcrypto";

-- Funcao padrao para atualizar updated_at automaticamente
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- 1. profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null default '',
  renda_mensal_estimada_centavos bigint not null default 0 check (renda_mensal_estimada_centavos >= 0),
  dia_pagamento smallint check (dia_pagamento between 1 and 31),
  moeda char(3) not null default 'BRL',
  preferencias jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 2. accounts
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nome text not null,
  tipo text not null check (tipo in ('corrente', 'poupanca', 'carteira', 'investimento')),
  saldo_inicial_centavos bigint not null default 0,
  instituicao text not null default '',
  origem text not null default 'manual' check (origem in ('manual', 'open_finance')),
  cor text not null default '#4DD6FF',
  icone text not null default 'account_balance',
  arquivada boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 3. credit_cards
create table if not exists public.credit_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nome text not null,
  limite_centavos bigint not null check (limite_centavos >= 0),
  dia_fechamento smallint not null check (dia_fechamento between 1 and 31),
  dia_vencimento smallint not null check (dia_vencimento between 1 and 31),
  conta_pagamento_id uuid references public.accounts(id) on delete set null,
  cor text not null default '#FFB84D',
  arquivado boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 4. categories (user_id NULL = categoria padrao do sistema)
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  nome text not null,
  icone text not null default 'category',
  cor text not null default '#9AA4C0',
  tipo text not null check (tipo in ('receita', 'despesa')),
  categoria_pai_id uuid references public.categories(id) on delete set null,
  eh_padrao boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint categories_padrao_user_check check (
    (eh_padrao = true and user_id is null) or
    (eh_padrao = false and user_id is not null)
  )
);

-- 5. recurrences
create table if not exists public.recurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  regra_repeticao text not null check (regra_repeticao in ('mensal', 'semanal', 'anual')),
  proxima_data date not null,
  valor_centavos bigint not null check (valor_centavos > 0),
  tipo text not null check (tipo in ('receita', 'despesa')),
  categoria_id uuid references public.categories(id) on delete set null,
  conta_id uuid references public.accounts(id) on delete set null,
  cartao_id uuid references public.credit_cards(id) on delete set null,
  descricao text not null default '',
  ativa boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 6. transactions
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conta_id uuid references public.accounts(id) on delete set null,
  cartao_id uuid references public.credit_cards(id) on delete set null,
  conta_destino_id uuid references public.accounts(id) on delete set null,
  valor_centavos bigint not null check (valor_centavos > 0),
  tipo text not null check (tipo in ('receita', 'despesa', 'transferencia')),
  categoria_id uuid references public.categories(id) on delete set null,
  data date not null,
  descricao text not null default '',
  estabelecimento text not null default '',
  status text not null default 'pago' check (status in ('pago', 'pendente')),
  recorrencia_id uuid references public.recurrences(id) on delete set null,
  parcela_atual smallint check (parcela_atual is null or parcela_atual >= 1),
  total_parcelas smallint check (total_parcelas is null or total_parcelas >= 1),
  origem text not null default 'manual' check (origem in ('manual', 'voz', 'texto_ia', 'open_finance', 'importacao')),
  id_externo text,
  tags text[] not null default '{}',
  notas text not null default '',
  comprovante_path text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint transactions_source_check check (conta_id is not null or cartao_id is not null),
  constraint transactions_installments_check check (
    (parcela_atual is null and total_parcelas is null) or
    (parcela_atual is not null and total_parcelas is not null and parcela_atual <= total_parcelas)
  )
);

-- Indices obrigatorios da secao 5
create index if not exists idx_transactions_user_data
  on public.transactions (user_id, data desc);

create index if not exists idx_transactions_user_categoria
  on public.transactions (user_id, categoria_id);

-- 7. budgets
create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  categoria_id uuid not null references public.categories(id) on delete cascade,
  mes char(7) not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  limite_centavos bigint not null check (limite_centavos >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint budgets_unique_user_cat_mes unique (user_id, categoria_id, mes)
);

-- 8. goals
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nome text not null,
  valor_alvo_centavos bigint not null check (valor_alvo_centavos > 0),
  valor_atual_centavos bigint not null default 0 check (valor_atual_centavos >= 0),
  prazo date,
  icone text not null default 'flag',
  nivel integer not null default 1 check (nivel >= 1),
  sequencia integer not null default 0 check (sequencia >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 9. goal_contributions
create table if not exists public.goal_contributions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_id uuid not null references public.goals(id) on delete cascade,
  valor_centavos bigint not null check (valor_centavos > 0),
  data date not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 10. subscriptions_detected
create table if not exists public.subscriptions_detected (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  estabelecimento text not null,
  estabelecimento_normalizado text not null,
  valor_medio_centavos bigint not null check (valor_medio_centavos > 0),
  periodicidade text not null check (periodicidade in ('semanal', 'mensal', 'anual')),
  ultima_cobranca date not null,
  status text not null default 'ativa' check (status in ('ativa', 'ignorada', 'cancelada')),
  confianca numeric(4,3) not null check (confianca >= 0 and confianca <= 1),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 11. simulations
create table if not exists public.simulations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nome text not null,
  parametros jsonb not null default '{}'::jsonb,
  resultado jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 12. ai_messages
create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversa_id uuid not null,
  papel text not null check (papel in ('user', 'assistant', 'system')),
  conteudo text not null,
  criado_em timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_ai_messages_user_conversa
  on public.ai_messages (user_id, conversa_id, criado_em);

-- 13. connections (sem segredos/tokens expostos ao cliente)
create table if not exists public.connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provedor text not null check (provedor in ('pluggy', 'belvo')),
  item_id_externo text not null,
  status text not null default 'conectado' check (status in ('conectado', 'atualizando', 'erro', 'desconectado')),
  ultimo_sync timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- Tabela isolada apenas para Edge Functions (service_role) guardarem tokens criptografados
create table if not exists public.connection_secrets (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null unique references public.connections(id) on delete cascade,
  token_criptografado text not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- Triggers de updated_at
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'profiles', 'accounts', 'credit_cards', 'categories', 'recurrences',
    'transactions', 'budgets', 'goals', 'goal_contributions',
    'subscriptions_detected', 'simulations', 'ai_messages',
    'connections', 'connection_secrets'
  ]
  loop
    execute format('drop trigger if exists trg_%I_updated_at on public.%I;', tbl, tbl);
    execute format(
      'create trigger trg_%I_updated_at before update on public.%I for each row execute function public.set_updated_at();',
      tbl, tbl
    );
  end loop;
end $$;

-- Habilitar RLS em todas as tabelas
alter table public.profiles enable row level security;
alter table public.accounts enable row level security;
alter table public.credit_cards enable row level security;
alter table public.categories enable row level security;
alter table public.recurrences enable row level security;
alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.goals enable row level security;
alter table public.goal_contributions enable row level security;
alter table public.subscriptions_detected enable row level security;
alter table public.simulations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.connections enable row level security;
alter table public.connection_secrets enable row level security;

-- Politicas RLS: profiles
create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated
  using ((select auth.uid()) = id);

-- Politicas RLS: categories (padrao visivel a todos autenticados; usuario gerencia apenas as suas)
create policy "categories_select_default_or_own" on public.categories
  for select to authenticated
  using (eh_padrao = true or (select auth.uid()) = user_id);
create policy "categories_insert_own" on public.categories
  for insert to authenticated
  with check ((select auth.uid()) = user_id and eh_padrao = false);
create policy "categories_update_own" on public.categories
  for update to authenticated
  using ((select auth.uid()) = user_id and eh_padrao = false)
  with check ((select auth.uid()) = user_id and eh_padrao = false);
create policy "categories_delete_own" on public.categories
  for delete to authenticated
  using ((select auth.uid()) = user_id and eh_padrao = false);

-- Politicas RLS padrao para tabelas com user_id
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'accounts', 'credit_cards', 'recurrences', 'transactions',
    'budgets', 'goals', 'goal_contributions', 'subscriptions_detected',
    'simulations', 'ai_messages', 'connections'
  ]
  loop
    execute format(
      'create policy "%I_select_own" on public.%I for select to authenticated using ((select auth.uid()) = user_id);',
      tbl, tbl
    );
    execute format(
      'create policy "%I_insert_own" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id);',
      tbl, tbl
    );
    execute format(
      'create policy "%I_update_own" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);',
      tbl, tbl
    );
    execute format(
      'create policy "%I_delete_own" on public.%I for delete to authenticated using ((select auth.uid()) = user_id);',
      tbl, tbl
    );
  end loop;
end $$;

-- connection_secrets: sem politicas para clientes (somente service_role acessa)
revoke all on public.connection_secrets from anon, authenticated;
