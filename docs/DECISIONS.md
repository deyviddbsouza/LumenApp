# Decisões Arquiteturais e de Produto — Lumen

Este documento registra decisões tomadas para resolver ambiguidades da especificação (Seção 1 e Seção 16), sempre priorizando simplicidade, segurança (LGPD) e aderência ao escopo do documento principal.

## 1. Agregador de Open Finance (Seção 16)
- **Decisão:** Adotar **Pluggy** como agregador padrão de Open Finance em modo sandbox (Fase 4).
- **Motivo:** Ampla cobertura de instituições financeiras brasileiras, documentação objetiva e fluxo simples de sandbox via Edge Functions. A abstração em `connections.provedor` mantém suporte futuro a Belvo sem quebra de schema.

## 2. Representação Monetária
- **Decisão:** Todos os valores monetários em banco, domínio e UI são armazenados como inteiros (`int` em Dart, `bigint` em Postgres) representando **centavos** em `BRL`.
- **Motivo:** Elimina erros de ponto flutuante (`double`) e segue a Seção 1 da especificação.

## 3. Segurança de Tokens e Chaves (LGPD)
- **Decisão:** Tokens de Open Finance nunca são armazenados na tabela `connections` acessível via RLS ao cliente; ficam isolados em tabela privada `connection_secrets` (sem políticas para `authenticated`/`anon`, acessível apenas via `service_role` nas Edge Functions). Chaves da API Anthropic (Claude) existem apenas como secrets nas Edge Functions.
- **Motivo:** Garante que mesmo consultas autenticadas do próprio usuário no cliente não exponham credenciais de terceiros.

## 4. Modelagem de `profiles` e `categories` com RLS
- **Decisão:**
  - `profiles.id` referencia diretamente `auth.users(id)` (`auth.uid() = id` na política RLS).
  - `categories` possui `user_id` anulável: categorias padrão brasileiras têm `user_id IS NULL` e `eh_padrao = true` (somente leitura para todos os usuários autenticados), enquanto categorias criadas pelo usuário possuem `user_id = auth.uid()` e `eh_padrao = false`.
- **Motivo:** Permite compartilhar o catálogo inicial brasileiro sem duplicar linhas na criação de conta, mantendo isolamento completo das categorias personalizadas.

## 5. Persistência Offline-First
- **Decisão:** Na camada `data/`, o armazenamento local usará **Drift (SQLite)** (a ser conectado nos repositórios da Fase 1+) com fila de sincronização para o Supabase. Na Fase 0, definimos os contratos, entidades puras em `domain/` e estrutura das pastas.
- **Motivo:** Garante abertura rápida (< 2s) e registro de gasto em < 5s mesmo sem rede.

## 6. Gamificação no MVP (Seção 16)
- **Decisão:** Manter gamificação **discreta e adulta** conforme Seção 6.5: contagem de sequência de meses dentro do orçamento (`sequencia`) e marcos de progresso de metas (`nivel`), sem avatares, moedas virtuais ou estética infantil.
- **Motivo:** Alinhado à proposta visual futurista e ao escopo enxuto do MVP.

## 7. Modelo de Negócio no MVP (Seção 16)
- **Decisão:** Construir todas as funcionalidades das Fases 0–4 sem paywall ou cobrança no MVP; planos pagos (`Lumen Pro`) permanecem fora do escopo conforme Seção 7.
- **Motivo:** Validação de produto e experiência antes da integração de billing.

## 8. Alvo de Compilação Local na Fase 0
- **Decisão:** Habilitar **Flutter Web** além dos alvos móveis padrão para verificação local de compilação (`flutter build web`), `flutter analyze` e `flutter test` nesta estação Windows, mantendo iOS/Android configurados no repositório e no CI.
- **Motivo:** Validação rápida e determinística sem depender de Android Studio/Xcode locais na Fase 0.

## 9. Projeto Supabase Conectado
- **Decisão:** Criado projeto dedicado **Lumen** no Supabase na região `sa-east-1` (São Paulo), usando `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` via variáveis de ambiente (`--dart-define` / `.env` fora do Git).
- **Motivo:** Isolamento de ambiente, menor latência para o mercado brasileiro e aderência às recomendações de segurança para chaves públicas em clientes.
