import React from 'react';

/** Logo do Lumen (arco âmbar + círculo slate). Arquivo próprio para
 * quem só precisa da marca não puxar a tela de boas-vindas inteira
 * para o bundle inicial. */
export const LumenLogo: React.FC<{ className?: string }> = ({
  className = 'h-11 w-11',
}) => (
  <svg
    viewBox="0 0 28 28"
    className={`${className} text-accent-text-bright`}
    fill="none"
    aria-hidden="true"
  >
    <circle
      cx="14"
      cy="14"
      r="10"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeDasharray="47 16"
      transform="rotate(-25 14 14)"
    />
    <circle cx="14" cy="14" r="4.5" fill="#0F172A" />
  </svg>
);
