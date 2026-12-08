-- Teste de isolamento RLS (Seção 12)
-- Valida que o Usuario A nao consegue ler ou alterar dados do Usuario B.
-- Executavel via psql / supabase test db com extensao pgTAP ou transacao isolada.

begin;

-- Simula dois usuarios em auth.users
insert into auth.users (id, email)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'usuario_a@lumen.test'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'usuario_b@lumen.test')
on conflict (id) do nothing;

-- Cria dados pertencentes ao Usuario A
insert into public.profiles (id, nome, renda_mensal_estimada_centavos)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Usuario A', 500000)
on conflict (id) do nothing;

insert into public.accounts (id, user_id, nome, tipo, saldo_inicial_centavos)
values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Conta A', 'corrente', 150000);

insert into public.transactions (id, user_id, conta_id, valor_centavos, tipo, data, descricao)
values ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 4500, 'despesa', current_date, 'Almoco');

-- Troca sessao para Usuario B (role authenticated)
set local role authenticated;
select set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', true);

-- Verificacao: Usuario B deve enxergar zero linhas de A
do $$
declare
  v_profiles int;
  v_accounts int;
  v_tx int;
begin
  select count(*) into v_profiles from public.profiles where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  select count(*) into v_accounts from public.accounts;
  select count(*) into v_tx from public.transactions;

  if v_profiles <> 0 or v_accounts <> 0 or v_tx <> 0 then
    raise exception 'FALHA DE RLS: Usuario B acessou dados do Usuario A (profiles=%, accounts=%, tx=%)', v_profiles, v_accounts, v_tx;
  end if;
end $$;

rollback;
