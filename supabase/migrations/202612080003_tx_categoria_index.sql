-- Lumen: Indice de cobertura para transactions(categoria_id)
create index if not exists idx_transactions_categoria_id on public.transactions (categoria_id);
