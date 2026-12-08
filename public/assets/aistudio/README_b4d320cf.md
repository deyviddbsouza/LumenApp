# Lumen — Clareza em cada centavo

Aplicativo de controle financeiro pessoal para o mercado brasileiro, com projeção de fluxo de caixa, simulador financeiro "e se", lançamento por linguagem natural/voz, detecção de assinaturas e assistente de IA contextual.

## Stack Técnica
- **App:** Flutter (Dart), Riverpod, `go_router`, localização pt-BR (`flutter_localizations` + ARB)
- **Backend:** Supabase (Postgres, Auth, RLS, Storage, Edge Functions em TypeScript)
- **IA:** Claude (Anthropic) exclusivamente via Edge Functions
- **Open Finance:** Pluggy em modo sandbox via Edge Functions (Fase 4)
- **Notificações:** Firebase Cloud Messaging

## Estrutura do Projeto
- `lib/core/`: tema futurista escuro/claro, tokens de design, rotas, localização pt-BR, utilitários de centavos
- `lib/domain/`: entidades e regras de negócio puras
- `lib/data/`: repositórios, cliente Supabase e camada offline-first
- `lib/features/`: módulos independentes por funcionalidade
- `supabase/`: migrations SQL, seeds brasileiros e testes de isolamento RLS
- `docs/`: [Arquitetura](docs/ARCHITECTURE.md) e [Decisões](docs/DECISIONS.md)

## Comandos Locais
```bash
flutter pub get
flutter gen-l10n
flutter analyze --fatal-infos --fatal-warnings
flutter test
flutter build web --release --dart-define-from-file=.env
```

## Fases de Entrega
- [x] **Fase 0 · Fundação:** estrutura de pastas, tema e tokens, navegação, localização pt-BR, CI, migrations Supabase com RLS e documentação
- [ ] **Fase 1 · Núcleo:** autenticação, onboarding, contas, categorias, lançamentos (CRUD, recorrência, parcelas), cartões e faturas
- [ ] **Fase 2 · Experiência Lumen:** dashboard com Núcleo Lumen (orbe), animações, orçamentos, metas e gamificação sutil
- [ ] **Fase 3 · Inteligência:** linha do tempo de fluxo de caixa, simulador "e se", lançamento por texto/voz, caçador de assinaturas e assistente de IA
- [ ] **Fase 4 · Conexões:** Open Finance (Pluggy sandbox), deduplicação, categorização com regras, relatórios e exportação CSV/PDF
- [ ] **Fase 5 · Lançamento:** polimento, acessibilidade, desempenho (60 fps), textos legais e publicação
