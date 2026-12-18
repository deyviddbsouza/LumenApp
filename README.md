# Lumen

Gerenciamento de despesas em um só lugar: contas, cartões com ciclo
de fatura fechamento → vencimento, transações (parcelas futuras,
divisão em categorias, ações em lote), planejamento mensal com
orçamento por vigência, metas com aportes que movimentam dinheiro,
assinaturas/recorrentes que geram os lançamentos pendentes e
importação de extrato (OFX/CSV/PDF) com conferência de saldo antes
de importar e marcação de conferido com o extrato.

Produção: https://lumen-app-pied.vercel.app

## Stack

- **Frontend:** React 19 + TypeScript + Vite, Tailwind CSS v4, PWA
  (vite-plugin-pwa), fontes locais via Fontsource (Sora em títulos e
  números, Plus Jakarta Sans no texto).
- **Backend:** Express 4 em TypeScript, rodando como função serverless
  na Vercel (`api/index.ts`).
- **Banco/Auth:** Supabase (Postgres + Auth), acessado pelo backend via
  REST (service role) ou conexão Postgres direta.
- **Ferramentas:** Bun (dependências e testes), TypeScript em modo
  estrito (`strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`…).

## Arquitetura

- `src/` — app React: telas em `components/views` (a Principal é
  `OverviewView` + seções em `views/overview/`), modais, hooks
  (`useAuth`, `useData` com handlers de transações em
  `useTransactionHandlers` e padrões otimistas em `optimistic.ts`,
  `useModals`) e utilitários puros em `utils/` (parsers de extrato e
  de lançamento rápido, ciclo de fatura, parcelas, lembretes;
  `formatters.ts` é fachada de `moneyFormat`/`dateFormat`/
  `textFormat`/`categoryCatalog`/`quickEntryParser`).
- `server.ts` — bootstrap fino do Express (middleware, registro de
  rotas, arquivos estáticos em dev).
- `server/routes/` — rotas por domínio: `auth`, `accounts`, `cards`,
  `transactions`, `subscriptions`, `planning`, `goals`, `categories`,
  `data`.
- `server/db/` — repositórios por entidade sobre uma base comum;
  `server/db.ts` é a fachada que compõe tudo. Os dois caminhos de
  acesso (REST e Postgres) compartilham a mesma lógica.
- `api/index.ts` — entrada serverless na Vercel; todas as rotas
  `/api/*` caem nela (rewrites em `vercel.json`).
- Identidade visual: tema claro off-white/branco/slate com acento
  âmbar (tema escuro opcional em Mais → App → Tema); logo de arco
  âmbar com círculo slate. Não alterar cores/logo ao emprestar layout
  de outros apps.
- Tokens de design: a identidade vive no `@theme` do Tailwind 4 em
  `src/index.css` — cores semânticas por papel (`surface`, `card`,
  `ink`, `primary`, `accent`, `income`, `expense`, `attention`,
  `border`, `scrim`…), raios (`card`/`panel`/`control`/`chip`/
  `sheet`/`hero`), sombras (`card`/`float`/`raised`/`sheet`),
  espaçamento de card e fontes (Sora/Plus Jakarta Sans).
  Componente usa o token (`bg-card`, `text-ink`, `rounded-panel`),
  nunca hex arbitrário nem cor nomeada solta (teste guarda isso);
  ajuste visual é trocar o valor do token num só lugar. O tema
  escuro é só a redefinição dos tokens sob `html.dark` no mesmo
  arquivo. Exceções fora dos tokens: paletas de dados gravadas
  (cor de categoria/avatar) e os atributos SVG da logo.

## Instalação e execução local

Pré-requisitos: [Bun](https://bun.sh) ≥ 1.2 (gerenciador oficial do
projeto — `packageManager`/`engines` no `package.json`, lockfile
`bun.lock`) e Node `^20.19.0 || >=22.12.0` (exigência do Vite 8).

```bash
bun install
cp .env.example .env   # preencher com os valores do seu Supabase
bun run dev            # servidor + frontend em http://localhost:3000
```

Sem Bun, o `npm install` também resolve as dependências (sem
`--legacy-peer-deps`) e os scripts rodam com `npm run dev`,
`npm run build` etc. Nesse caso não commite o `package-lock.json`
gerado: o lockfile canônico é o `bun.lock`. A suíte de testes usa o
runner do Bun (`bun test`), então ela continua exigindo o Bun.

Outros scripts (`package.json`):

| Comando           | O que faz                                        |
| ----------------- | ------------------------------------------------ |
| `bun run dev`     | Dev com `tsx server.ts` (porta `PORT`, padrão 3000) |
| `bun start`       | Sobe o servidor com Node                         |
| `bun run build`   | Gera ícones do PWA e o build de produção em `dist/` |
| `bun run preview` | Preview do build com Vite                        |
| `bun run lint`    | Typecheck (`tsc --noEmit`)                       |
| `bun test`        | Suíte de testes                                  |

## Variáveis de ambiente

Todas são **do servidor** (`.env` local ou Environment Variables na
Vercel). Um nome canônico por credencial, sem apelidos: variáveis
criadas pela integração da Vercel (`NEXT_PUBLIC_*`, `POSTGRES_*`,
`VITE_*` etc.) são ignoradas pelo código e podem ser apagadas. Nunca
prefixe segredo com `VITE_` — isso vazaria para o bundle do cliente —
e nunca commite um `.env` real (o `.gitignore` cobre `.env*`, exceto
o exemplo).

| Variável                     | Obrigatória | Uso |
| ---------------------------- | ----------- | --- |
| `SUPABASE_URL`               | Sempre      | URL do projeto Supabase |
| `SUPABASE_PUBLISHABLE_KEY`   | Sempre      | Chave pública, usada só no servidor para o Auth |
| `SESSION_SECRET`             | Produção    | Segredo de sessão: 32+ caracteres aleatórios, independente das outras chaves |
| `SUPABASE_SERVICE_ROLE_KEY`  | Modo REST   | Service role (acesso total via backend; segredo mais crítico) |
| `SUPABASE_DB_URL`            | Só local    | URL de conexão do banco (contém a senha); alternativa local ao REST |

Produção roda **só via REST**: não configure `SUPABASE_DB_URL` na
Vercel — seriam duas credenciais de acesso total ao mesmo tempo.
`SESSION_SECRET` é obrigatório em produção e nunca é derivado de
outra credencial: sem ele (ou com menos de 32 caracteres), o servidor
falha fechado em vez de derivar um segredo da service role ou da URL
do banco. Em dev local, sem `SESSION_SECRET`, vale um segredo
aleatório por processo.

## Banco de dados

Tabelas principais (prefixo `lumen_`): `lumen_users`,
`lumen_accounts`, `lumen_credit_cards`, `lumen_transactions`,
`lumen_budgets`, `lumen_goals`, `lumen_subscriptions`,
`lumen_categories`, `lumen_goal_contributions` (histórico de
aportes), além de `lumen_rate_limits` e `lumen_supabase_sessions`
(infraestrutura, sem acesso direto).

Migrações em `supabase/migrations/`, idempotentes, aplicadas **em
ordem** e antes do deploy do código que depende delas:

1. `001_lumen_schema.sql` — schema inicial (também aplicado pelo
   bootstrap do servidor no modo Postgres).
2. `002_lumen_categories.sql` — categorias personalizadas.
3. `003_lumen_transactions_soft_delete.sql` — `deleted_at` em
   transações (Desfazer restaura o mesmo ID; purge após 30 dias).
4. `004_lumen_rate_limits.sql` — rate limit compartilhado entre
   instâncias (RPC atômica, chave hasheada).
5. `005_lumen_supabase_sessions.sql` — refresh token do Supabase
   cifrado (AES-256-GCM) para sobreviver entre instâncias.
6. `006_lumen_transactions_external_id.sql` — FITID em coluna própria
   com índice único parcial por usuário (reimportação não duplica).
7. `007_lumen_users_session_version.sql` — `session_version` em
   `lumen_users` (revogação de sessões conferida em toda requisição).
8. `008_lumen_users_preferences.sql` — `preferences` (jsonb) em
   `lumen_users`: tema e lembretes guardados na conta, com o
   localStorage só como cache anti-flash/offline.
9. `009_lumen_rls_hardening.sql` — declara nas migrações o estado
   endurecido de RLS/privilégios já vigente (SELECT do dono, escrita
   direta revogada); banco novo nasce endurecido.
10. `010_lumen_users_terms_acceptance.sql` — `terms_accepted_at` +
    `terms_version` em `lumen_users` (prova do aceite no cadastro).
11. `011_lumen_transactions_installment_group.sql` —
    `installment_group_id`: compra parcelada cria uma linha por
    parcela (da atual em diante), ligadas pelo grupo.
12. `012_lumen_recurring_occurrences.sql` — vínculo
    fonte+ocorrência das assinaturas/recorrentes gerados (índice
    único de idempotência) e `billing_day` âncora da cobrança.
13. `013_lumen_transactions_split_group.sql` — `split_group_id`:
    lançamento dividido em categorias (uma linha por parte).
14. `014_lumen_planning_budgets_goals.sql` — orçamento por
    vigência (`month`, rollover, teto geral, UNIQUE
    usuário+categoria+mês com backup de duplicados), meta
    vinculada a conta e tabela `lumen_goal_contributions`.
15. `015_lumen_soft_delete_accounts_cards_reconciled.sql` —
    `deleted_at` em contas/cartões (excluir com Desfazer),
    `reconciled_at` (conferido com o extrato) e
    `is_balance_adjustment` (ajuste de saldo como lançamento).

RLS ligado em tudo: `authenticated` só lê os próprios registros
(SELECT), `anon` não acessa nada e **toda escrita passa pelo
backend** (service role ou conexão Postgres), que filtra por
`user_id` e aplica as validações.

## Testes e lint

```bash
bun run lint   # tsc --noEmit (strict + noUncheckedIndexedAccess)
bun test       # lógica + interface
```

A suíte (`tests/`, com Testing Library + happy-dom em `tests/ui/`)
cobre parsers de extrato e conferência de saldo, cálculos
financeiros, ciclo de fatura (`cardInvoiceCycle.test.ts`), parcelas
futuras (`installments.test.ts`), fonte única do valor da fatura
entre telas/aviso/cobrança (`invoiceSingleSource.test.ts`),
assinaturas/recorrentes gerados, planejamento por vigência,
contraste WCAG, truncamento em telas estreitas, modais, soft
delete/Desfazer, rate limit, sessões, segurança cross-site e fluxos
de interface. A sincronização de 10s usa ETag (304 sem corpo quando
nada mudou; geração vencida de assinatura/recorrente força carga
completa). Dois escopos merecem leitura cuidadosa:
`tests/priority/rls.test.ts` é **estático** (lê os `.sql` e o
bootstrap, não consulta o banco) e
`tests/priority/concurrency.test.ts` roda **em memória/local** (não
reproduz contenção de Postgres nem corridas do PostgREST).

Verificações opt-in, fora da suíte padrão/CI, fecham essas ressalvas:

```bash
# RLS efetivamente instalado (somente leitura; sem credencial, pula)
SUPABASE_ACCESS_TOKEN=... SUPABASE_PROJECT_REF=... bun run verify:rls-live
#   ou: LUMEN_LIVE_DB_URL=postgresql://... bun run verify:rls-live

# Concorrência real contra Postgres DESCARTÁVEL (nunca produção:
# host Supabase é recusado e o banco precisa ter "test" no nome)
docker run -d --name lumen-test-pg -e POSTGRES_PASSWORD=test \
  -e POSTGRES_DB=lumen_test -p 54329:5432 postgres:16
LUMEN_TEST_DB_URL=postgresql://postgres:test@localhost:54329/lumen_test \
  bun run test:pg-concurrency
```

## Publicação

- Push na branch `main` = deploy de produção na Vercel
  (função da API na região `gru1`, São Paulo; timeout de 30s).
- CI no GitHub Actions (`.github/workflows/ci.yml`) roda em push/PR:
  `bun install --frozen-lockfile`, lint, testes e build.
- Migração de banco entra **antes** do código que depende dela.
- `preview/` e os PNGs gerados em `public/` não vão para o Git
  (ícones são regenerados no build por `scripts/generate-icons.mjs`).

## Segurança (resumo)

- Sessão **cookie-only**: cookie `httpOnly`, `Secure`
  forçado em produção, `SameSite=Lax`; "Manter conectado" no login
  (marcado por padrão) dá 30 dias com renovação deslizante
  (renova após 24h de uso ativo), desmarcado dá 12 horas
  (renova após 6h) — o tipo vai assinado no token, então o
  cliente não estica o prazo, e a renovação respeita o tipo.
  Tokens antigos de 7 dias renovam no teto antigo até o próximo
  login. Nenhum token é devolvido no
  JSON, guardado em memória JavaScript ou aceito via
  `Authorization: Bearer` — um XSS não encontra credencial
  reutilizável para exfiltrar. Revogação por `session_version` no
  "sair de todos os aparelhos"/troca de senha; logout comum sai só
  do aparelho atual, sem derrubar as outras sessões.
- Guarda cross-site em toda mutação `/api`: header do cliente +
  validação de Origin/Referer/Sec-Fetch-Site; CORS fechado (nenhum
  `Access-Control-Allow-*` emitido).
- CSP restritiva e demais cabeçalhos (HSTS, `X-Frame-Options: DENY`,
  Permissions-Policy…) na API e no HTML servido pela Vercel.
- Rate limit de autenticação compartilhado entre instâncias, em três
  baldes por 15 min: IP+e-mail 10, e-mail 20 (ataque distribuído a
  uma conta) e IP 60 (password spraying em muitos e-mails, generoso
  para NAT compartilhado). Chaves em HMAC, sem e-mail/IP em texto
  puro, e a resposta 429 é a mesma mensagem genérica qualquer que
  seja o balde. Se a RPC compartilhada falhar, o fallback local é
  estrito e proporcional (3/6/18 por instância), para a queda não
  afrouxar a proteção. O IP vem dos headers que a Vercel sobrescreve
  na borda (`x-vercel-forwarded-for`, depois `x-real-ip`; de
  `x-forwarded-for` só o último valor da cadeia) — fora da Vercel
  esses headers são ignorados e vale o socket, para um cliente direto
  não forjar o próprio IP e zerar o limite.
- Erros internos não vazam detalhe de schema ao cliente; logs
  sanitizados (sem chave, token ou URL com senha).
- Importação de extrato nunca ajusta saldo silenciosamente: se o
  saldo do arquivo não confere, o usuário escolhe o que fazer.

## Estrutura de pastas

```text
api/            entrada serverless (Vercel)
public/         ícones, manifest e assets estáticos
scripts/        geração de ícones do PWA
server/         backend: routes/, db/, segurança, sessões
server.ts       bootstrap do Express
src/            frontend React (components, hooks, utils, data)
supabase/       migrações SQL versionadas
tests/          testes de lógica e de interface (tests/ui)
```
