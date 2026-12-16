import React from 'react';

// Primitivos de botão do Lumen: uma só fonte pras classes que antes se
// repetiam em ~19 arquivos (primário âmbar, secundário outline, perigo,
// ghost/ícone, chips de filtro). Identidade intacta — mesmos tokens,
// raios e tipografia; a normalização é só alvo de toque ≥44px em todo
// controle e raio consistente por variante (primário/secundário pill;
// telas de entrada usam shape="control", como já era).
// Layout específico (w-full, mt-4, flex-1, gap…) continua via className.

export type ButtonVariant =
  | 'primary'
  | 'solid'
  | 'secondary'
  | 'danger'
  | 'ghost'
  | 'dark'
  | 'tint'
  | 'muted'
  | 'dangerOutline';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-accent hover:bg-accent-hover text-on-accent font-bold disabled:opacity-50',
  solid:
    'bg-primary hover:bg-primary-hover text-on-solid font-semibold disabled:opacity-50',
  secondary:
    'border border-border hover:bg-surface-subtle-hover font-semibold disabled:opacity-50',
  danger:
    'bg-danger-strong hover:bg-danger text-on-solid font-semibold disabled:opacity-40',
  ghost: 'text-accent-text font-bold hover:text-accent-text-deep-hover',
  dark: 'bg-primary-max hover:bg-primary-soft-hover text-on-solid font-bold',
  tint: 'border border-accent-border-softer bg-accent-tint hover:bg-accent-tint-strong font-semibold',
  muted: 'bg-surface-strong/70 hover:bg-surface-strong-hover font-semibold disabled:opacity-40',
  dangerOutline:
    'border border-border hover:border-danger-border-strong-hover hover:bg-danger-tint-hover font-medium hover:text-danger-text-hover',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  // sm já nasce com alvo de 44px (antes variava 36–42px).
  sm: 'min-h-[44px] px-3.5 py-2 text-xs',
  md: 'min-h-[48px] px-5 py-3 text-sm',
  lg: 'min-h-14 px-6 py-4 text-base',
};

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** pill (padrão) ou control (raio dos campos, telas de entrada). */
  shape?: 'pill' | 'control';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = 'primary',
      size = 'sm',
      shape = 'pill',
      type = 'button',
      className = '',
      ...props
    },
    ref
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={`inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring disabled:cursor-not-allowed ${
          shape === 'pill' ? 'rounded-full' : 'rounded-control'
        } ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
        {...props}
      />
    );
  }
);

export interface IconButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** circle (padrão) ou rounded (raio chip, ações de lista). */
  shape?: 'circle' | 'rounded';
  /** lg = 48px; padrão 44px. */
  size?: 'md' | 'lg';
}

export const IconButton = React.forwardRef<
  HTMLButtonElement,
  IconButtonProps
>(function IconButton(
  { shape = 'circle', size = 'md', type = 'button', className = '', ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring ${
        size === 'lg' ? 'min-h-[48px] min-w-[48px]' : 'min-h-[44px] min-w-[44px]'
      } ${shape === 'circle' ? 'rounded-full' : 'rounded-chip'} ${className}`}
      {...props}
    />
  );
});

export interface ChipProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  /** tint = filtro ativo removível (âmbar suave); padrão = filtro liga/desliga. */
  tone?: 'filter' | 'tint' | 'segment' | 'outline';
}

/** Chip de filtro/segmentado: alvo de 44px, pill, aria-pressed do chamador. */
export const Chip = React.forwardRef<HTMLButtonElement, ChipProps>(
  function Chip(
    { selected = false, tone = 'filter', type = 'button', className = '', ...props },
    ref
  ) {
    const toneClasses =
      tone === 'outline'
        ? selected
          ? 'border border-accent-border-softer bg-accent-tint text-accent-text-deep'
          : 'border border-border text-ink-muted hover:bg-surface-subtle-hover hover:text-ink-hover'
        : tone === 'tint'
        ? 'border border-accent-border-softer bg-accent-tint text-accent-text-deep hover:bg-accent-tint-strong'
        : tone === 'segment'
          ? selected
            ? 'bg-card text-ink shadow-xs ring-1 ring-inset ring-ink-faint'
            : 'text-ink-muted hover:text-ink-hover'
          : selected
            ? 'bg-primary text-on-solid shadow-xs'
            : 'bg-surface-muted text-ink-muted hover:text-ink-hover hover:bg-surface-strong-hover';
    return (
      <button
        ref={ref}
        type={type}
        className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring ${toneClasses} ${className}`}
        {...props}
      />
    );
  }
);
