/**
 * Decisão do atributo Secure do cookie de sessão.
 * Em produção é sempre Secure — não depende de proxy detectar o
 * protocolo; fora de produção, só em requisição HTTPS (dev local
 * em http precisa conseguir gravar o cookie).
 */
export function shouldUseSecureCookie(input: {
  isProduction: boolean;
  reqSecure?: boolean;
  forwardedProto?: string | string[] | undefined;
}): boolean {
  if (input.isProduction) return true;
  if (input.reqSecure) return true;
  const proto = Array.isArray(input.forwardedProto)
    ? input.forwardedProto[0]
    : input.forwardedProto;
  return (
    typeof proto === 'string' && proto.split(',')[0]?.trim() === 'https'
  );
}
