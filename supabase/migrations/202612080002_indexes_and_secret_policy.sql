-- Lumen: Indices de chaves estrangeiras e politica explicita de negacao em connection_secrets

create index if not exists idx_accounts_user_id on public.accounts (user_id);
create index if not exists idx_budgets_categoria_id on public.budgets (categoria_id);
create index if not exists idx_categories_user_id on public.categories (user_id);
create index if not exists idx_categories_pai_id on public.categories (categoria_pai_id);
create index if not exists idx_connections_user_id on public.connections (user_id);
create index if not exists idx_credit_cards_user_id on public.credit_cards (user_id);
create index if not exists idx_credit_cards_conta_pagamento_id on public.credit_cards (conta_pagamento_id);
create index if not exists idx_goals_user_id on public.goals (user_id);
create index if not exists idx_goal_contributions_user_id on public.goal_contributions (user_id);
create index if not exists idx_goal_contributions_goal_id on public.goal_contributions (goal_id);
create index if not exists idx_recurrences_user_id on public.recurrences (user_id);
create index if not exists idx_recurrences_categoria_id on public.recurrences (categoria_id);
create index if not exists idx_recurrences_conta_id on public.recurrences (conta_id);
create index if not exists idx_recurrences_cartao_id on public.recurrences (cartao_id);
create index if not exists idx_simulations_user_id on public.simulations (user_id);
create index if not exists idx_subscriptions_detected_user_id on public.subscriptions_detected (user_id);
create index if not exists idx_transactions_conta_id on public.transactions (conta_id);
create index if not exists idx_transactions_cartao_id on public.transactions (cartao_id);
create index if not exists idx_transactions_conta_destino_id on public.transactions (conta_destino_id);
create index if not exists idx_transactions_recorrencia_id on public.transactions (recorrencia_id);

-- Politica explicita de bloqueio total para clientes em connection_secrets (somente service_role acessa)
drop policy if exists "connection_secrets_deny_clients" on public.connection_secrets;
create policy "connection_secrets_deny_clients" on public.connection_secrets
  for all
  to anon, authenticated
  using (false)
  with check (false);
