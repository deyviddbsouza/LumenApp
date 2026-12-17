import React, { useMemo } from 'react';
import {
  measurePasswordStrength,
  type PasswordStrengthContext,
} from '../../utils/passwordStrength';

/*
 * Medidor de força da senha nova (cadastro, redefinição e troca de
 * senha). Só orientação: quem aceita/rejeita continua sendo
 * validatePassword, no front e no servidor.
 *
 * Acessibilidade: o nível nunca é só cor — há rótulo textual
 * ("Fraca/Média/Forte/Excelente"), segmentos preenchidos e
 * role="meter" com o valor. O bloco entra no aria-describedby do
 * campo (id "<campo>-strength"), então o leitor de tela lê força
 * e dica ao focar o campo; de propósito NÃO há aria-live, para
 * não anunciar a cada tecla enquanto a pessoa digita.
 *
 * Uso:
 *   <input aria-describedby={joinDescribedBy(
 *     erro ? 'auth-password-error' : null,
 *     password ? 'auth-password-strength' : null,
 *     'auth-password-rules',
 *   )} />
 *   <PasswordStrengthMeter
 *     id="auth-password-strength"
 *     password={password}
 *     context={{ name, email }}
 *   />
 */

const LEVEL_STYLES = [
  { bar: 'bg-danger', text: 'text-danger-text-bright' },
  { bar: 'bg-accent-strong', text: 'text-accent-text-strong' },
  { bar: 'bg-success-bright', text: 'text-success-text-bright' },
  { bar: 'bg-success-strong', text: 'text-success-text-strong' },
] as const;

export const PasswordStrengthMeter: React.FC<{
  id: string;
  password: string;
  context?: PasswordStrengthContext;
  className?: string;
}> = ({ id, password, context, className = '' }) => {
  const strength = useMemo(
    () => measurePasswordStrength(password, context),
    [password, context?.name, context?.email]
  );

  // Campo vazio: nada de medidor nem de "Fraca" antes de digitar —
  // as regras abaixo já dizem o mínimo esperado.
  if (!password) return null;

  const style = LEVEL_STYLES[strength.level];
  return (
    <div id={id} className={`mt-2.5 ${className}`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs font-medium text-ink-muted-soft">
          Força da senha
        </span>
        <span className={`text-xs font-semibold ${style.text}`}>
          {strength.label}
        </span>
      </div>
      <div
        role="meter"
        aria-label="Força da senha"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={strength.score}
        aria-valuetext={strength.label}
        className="mt-1.5 flex gap-1"
      >
        {[0, 1, 2, 3].map((segment) => (
          <span
            key={segment}
            aria-hidden="true"
            className={`h-1.5 flex-1 rounded-full transition-colors ${
              segment <= strength.level ? style.bar : 'bg-surface-strong'
            }`}
          />
        ))}
      </div>
      {strength.hint && (
        <p className="mt-1.5 text-xs text-ink-muted-soft">{strength.hint}</p>
      )}
    </div>
  );
};
