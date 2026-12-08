# Arquitetura — Lumen

## Visão Geral
O **Lumen** segue organização **feature-first** combinada com separação limpa em três camadas principais (`domain`, `data`, `features`), apoiada por `core` para infraestrutura compartilhada e `supabase/` para banco Postgres, RLS e Edge Functions.

```text
lib/
  core/
    errors/        # Tipos de falha padronizados sem vazamento de dados sensíveis
    l10n/          # Localização centralizada em pt-BR (ARB + AppLocalizations)
    router/        # Configuração declarativa do go_router e shell de 4 abas + FAB
    theme/         # Tokens de cor, tipografia (Sora + Inter tabular), tema escuro/claro
    utils/         # Formatação monetária em centavos, helpers de movimento reduzido
  data/            # Repositórios, DTOs, cliente Supabase e cache local (Drift/SQLite)
  domain/          # Entidades imutáveis e regras puras (sem dependência de Flutter)
  features/        # Telas, controladores Riverpod e widgets por funcionalidade
    auth/
    onboarding/
    dashboard/     # Núcleo Lumen (orbe)
    transactions/
    accounts/
    cards/
    budgets/
    goals/
    forecast/      # Linha do tempo de fluxo de caixa
    simulator/     # Gêmeo financeiro "e se"
    subscriptions/
    assistant/
    reports/
    settings/
supabase/
  migrations/      # Schema Postgres com RLS e índices
  functions/       # Edge Functions TypeScript (IA e Open Finance)
  tests/           # Testes de isolamento RLS
```

## Regras de Dependência
1. **UI (`features/`) -> `domain/` e providers Riverpod**: a camada de apresentação nunca acessa o Supabase diretamente; toda operação passa por repositórios.
2. **Domínio puro (`domain/`)**: entidades e algoritmos (fluxo de caixa, score do orbe, detecção de assinaturas, validação monetária em centavos) não importam `package:flutter` nem SDKs externos, permitindo testes unitários rápidos.
3. **Valores monetários**: representados exclusivamente como `int` (centavos, moeda padrão `BRL`).
4. **Privacidade e Logs**: nenhum logger registra tokens, saldos, CPF ou conteúdo financeiro sensível.

## Navegação (Fase 0)
- `go_router` com `StatefulShellRoute.indexedStack` para os 4 destinos da barra inferior:
  1. **Início** (`/inicio`) — Dashboard com Núcleo Lumen
  2. **Lançamentos** (`/lancamentos`) — Lista com busca e filtros
  3. **Projeção** (`/projecao`) — Linha do tempo de fluxo de caixa
  4. **Assistente** (`/assistente`) — Chat contextual de IA
- Botão central elevado na barra inferior para **Lançamento rápido** (`/lancamento-rapido`).
- Rotas secundárias declaradas para todas as telas da Seção 9 (Onboarding, Login, Contas e cartões, Orçamentos, Metas, Simulador, Assinaturas, Relatórios e Configurações).

## Banco de Dados e Segurança (Supabase)
- Todas as tabelas usam `id uuid`, `created_at`, `updated_at` e `user_id` com **Row Level Security (RLS)** habilitada.
- Índices em `transactions(user_id, data)` e `transactions(user_id, categoria_id)`.
- Edge Functions exigem JWT válido do usuário, aplicam rate limit e mantêm chaves da Anthropic e credenciais de Open Finance isoladas no servidor.
