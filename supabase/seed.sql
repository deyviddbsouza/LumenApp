-- Seed: categorias padrao brasileiras (user_id NULL, eh_padrao = true)
-- IDs deterministicos para facilitar referencias em testes e sincronizacao offline

insert into public.categories (id, user_id, nome, icone, cor, tipo, eh_padrao)
values
  -- Despesas
  ('10000000-0000-4000-8000-000000000001', null, 'Moradia', 'home', '#4DD6FF', 'despesa', true),
  ('10000000-0000-4000-8000-000000000002', null, 'Mercado', 'shopping_cart', '#3DDC97', 'despesa', true),
  ('10000000-0000-4000-8000-000000000003', null, 'Transporte', 'directions_car', '#FFB84D', 'despesa', true),
  ('10000000-0000-4000-8000-000000000004', null, 'Delivery', 'delivery_dining', '#FF5C6C', 'despesa', true),
  ('10000000-0000-4000-8000-000000000005', null, 'Lazer', 'movie', '#A78BFA', 'despesa', true),
  ('10000000-0000-4000-8000-000000000006', null, 'Saúde', 'favorite', '#F472B6', 'despesa', true),
  ('10000000-0000-4000-8000-000000000007', null, 'Educação', 'school', '#60A5FA', 'despesa', true),
  ('10000000-0000-4000-8000-000000000008', null, 'Assinaturas', 'autorenew', '#FFB020', 'despesa', true),
  ('10000000-0000-4000-8000-000000000009', null, 'Pix enviado', 'qr_code_2', '#38BDF8', 'despesa', true),
  ('10000000-0000-4000-8000-000000000010', null, 'Restaurante', 'restaurant', '#FB923C', 'despesa', true),
  ('10000000-0000-4000-8000-000000000011', null, 'Compras', 'shopping_bag', '#E879F9', 'despesa', true),
  ('10000000-0000-4000-8000-000000000012', null, 'Impostos e taxas', 'receipt_long', '#94A3B8', 'despesa', true),
  -- Receitas
  ('20000000-0000-4000-8000-000000000001', null, 'Salário', 'payments', '#3DDC97', 'receita', true),
  ('20000000-0000-4000-8000-000000000002', null, 'Freelance', 'work_outline', '#FFD27A', 'receita', true),
  ('20000000-0000-4000-8000-000000000003', null, 'Pix recebido', 'qr_code_scanner', '#4DD6FF', 'receita', true),
  ('20000000-0000-4000-8000-000000000004', null, 'Reembolso', 'replay', '#A7F3D0', 'receita', true),
  ('20000000-0000-4000-8000-000000000005', null, 'Outras receitas', 'add_circle_outline', '#9AA4C0', 'receita', true)
on conflict (id) do nothing;
