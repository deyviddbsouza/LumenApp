# Edge Functions — Lumen

Todas as Edge Functions serão implementadas em TypeScript (Deno / Supabase Edge Functions) nas Fases 3 e 4, seguindo os contratos da Seção 10:

- `parse-transaction` (`POST`): interpreta texto/voz em linguagem natural usando Claude (Anthropic) e retorna JSON validado por schema (`valor_centavos`, `tipo`, `categoria_id`, `data`, `descricao`, `conta_id`, `confianca`).
- `assistant-chat` (`POST`, streaming): chat contextual alimentado apenas por agregados financeiros do usuário autenticado.
- `detect-subscriptions` (`POST` / agendada): analisa recorrências e atualiza `subscriptions_detected`.
- `forecast` (`POST`): calcula projeção diária de fluxo de caixa com cenários otimista e pessimista.
- `bank-sync` e `bank-webhook`: integração Pluggy (Open Finance sandbox) mantendo tokens criptografados apenas no servidor.

## Segurança Obrigatória
- Exigir JWT válido do usuário (`Authorization: Bearer <jwt>`), exceto webhook validado por assinatura HMAC do provedor.
- Rate limiting por `user_id`.
- Nunca retornar nem logar chaves da Anthropic, tokens do Pluggy, saldos ou CPF.
