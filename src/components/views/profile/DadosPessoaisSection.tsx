import { Button } from '../../ui/Button';
import { UnsavedIndicator } from '../../ui/UnsavedChanges';
import {
  CapsLockWarning,
  joinDescribedBy,
  useCapsLockWarning,
} from '../../ui/CapsLockWarning';
import React from 'react';
import {
  KeyRound,
  Save,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  formatBRL,
  formatCityUFOnBlur,
  formatCurrencyInputLive,
  formatPhoneBRInput,
  formatTitleCaseBR,
} from '../../../utils/formatters';
import type { AuthUser } from '../../../data/apiClient';
import type { ProfileForm } from './useProfileForm';

interface DadosPessoaisSectionProps {
  form: ProfileForm;
  user: AuthUser;
}

export const DadosPessoaisSection: React.FC<DadosPessoaisSectionProps> = ({ form, user }) => {
  const {
    name,
    setName,
    email,
    setEmail,
    phone,
    setPhone,
    city,
    setCity,
    occupation,
    setOccupation,
    birthDate,
    setBirthDate,
    incomeInput,
    setIncomeInput,
    bio,
    setBio,
    savingProfile,
    nameValidation,
    emailValidation,
    emailChanged,
    emailChangePassword,
    setEmailChangePassword,
    emailPasswordError,
    setEmailPasswordError,
    emailPasswordRef,
    handleSaveCoreProfile,
    dirtySections,
    handleClearSingleField,
    handleClearAllOptionalFields,
  } = form;
  const capsEmailPassword = useCapsLockWarning('prof-email-password');
  return (
    <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 sm:pb-4 border-b border-border-subtle">
        <div>
          <h3 className="text-[15px] font-bold text-ink-secondary">
            Informações Pessoais e Financeiras
          </h3>
          <p className="text-xs text-ink-muted">
            Adicione, altere ou apague individualmente qualquer informação do seu cadastro
          </p>
        </div>
        <Button variant="dangerOutline"
          type="button"
          onClick={handleClearAllOptionalFields}
          disabled={savingProfile}
          className="text-ink-muted"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Apagar opcionais</span>
        </Button>
      </div>

      <form onSubmit={handleSaveCoreProfile} noValidate className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="prof-name"
              className="block text-xs font-semibold text-ink-strong mb-1.5"
            >
              Nome completo (primeiro e segundo nome)
            </label>
            <input
              id="prof-name"
              enterKeyHint="next"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setName((prev) => formatTitleCaseBR(prev))}
              placeholder="Ex: Maria Silva"
              aria-invalid={!nameValidation.valid ? true : undefined}
              aria-describedby={
                !nameValidation.valid && nameValidation.error
                  ? 'prof-name-error'
                  : undefined
              }
              className={`w-full rounded-chip border px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 ${
                !nameValidation.valid
                  ? 'border-danger-border-bright bg-danger-tint-soft focus:ring-danger-bright/20 focus:border-danger-bright'
                  : 'border-border bg-surface-subtle focus:ring-ring-soft focus:border-border-focus'
              }`}
            />
            {!nameValidation.valid && nameValidation.error && (
              <p
                id="prof-name-error"
                role="alert"
                className="mt-1 text-xs font-medium text-danger-text"
              >
                {nameValidation.error}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="prof-email"
              className="block text-xs font-semibold text-ink-strong mb-1.5"
            >
              E-mail da conta
            </label>
            <input
              id="prof-email"
              enterKeyHint="next"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setEmail((prev) => prev.trim().toLowerCase())}
              placeholder="voce@exemplo.com"
              aria-invalid={!emailValidation.valid ? true : undefined}
              aria-describedby={
                !emailValidation.valid && emailValidation.error
                  ? 'prof-email-error'
                  : undefined
              }
              className={`w-full rounded-chip border px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 ${
                !emailValidation.valid
                  ? 'border-danger-border-bright bg-danger-tint-soft focus:ring-danger-bright/20 focus:border-danger-bright'
                  : 'border-border bg-surface-subtle focus:ring-ring-soft focus:border-border-focus'
              }`}
            />
            {!emailValidation.valid && emailValidation.error && (
              <p
                id="prof-email-error"
                role="alert"
                className="mt-1 text-xs font-medium text-danger-text"
              >
                {emailValidation.error}
              </p>
            )}
          </div>

          {emailChanged && (
            <div className="sm:col-span-2 rounded-card border border-accent-border-soft bg-accent-tint-soft p-3.5 space-y-2">
              <label
                htmlFor="prof-email-password"
                className="flex items-center gap-1.5 text-xs font-semibold text-ink-strong"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Senha atual
              </label>
              <p
                id="prof-email-password-hint"
                className="text-xs text-ink-muted [overflow-wrap:anywhere]"
              >
                Para confirmar a troca de e-mail de {user.email} para{' '}
                {emailValidation.normalized}, informe sua senha atual.
              </p>
              <input
                ref={emailPasswordRef}
                id="prof-email-password"
                enterKeyHint="next"
                type="password"
                autoComplete="current-password"
                value={emailChangePassword}
                onChange={(e) => {
                  setEmailChangePassword(e.target.value);
                  if (emailPasswordError) setEmailPasswordError(null);
                }}
                onKeyDown={capsEmailPassword.onKeyDown}
                onKeyUp={capsEmailPassword.onKeyUp}
                onBlur={capsEmailPassword.onBlur}
                placeholder="Sua senha atual"
                aria-invalid={emailPasswordError ? true : undefined}
                aria-describedby={joinDescribedBy(
                  'prof-email-password-hint',
                  emailPasswordError ? 'prof-email-password-error' : null,
                  capsEmailPassword.describedById
                )}
                className={`min-h-[44px] w-full rounded-chip border bg-card px-3 py-2 text-sm text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 ${
                  emailPasswordError
                    ? 'border-danger-border-bright focus:ring-danger-bright/20 focus:border-danger-bright'
                    : 'border-border focus:ring-ring-soft focus:border-border-focus'
                }`}
              />
              <CapsLockWarning
                id={capsEmailPassword.warningId}
                active={capsEmailPassword.capsLockOn}
              />
              {emailPasswordError && (
                <p
                  id="prof-email-password-error"
                  role="alert"
                  className="text-xs font-medium text-danger-text"
                >
                  {emailPasswordError}
                </p>
              )}
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-phone"
                className="text-xs font-semibold text-ink-strong"
              >
                Telefone / WhatsApp
              </label>
              {user.phone && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('phone')}
                  className="text-xs font-medium text-danger-text hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <input
              id="prof-phone"
              enterKeyHint="next"
              type="tel"
              inputMode="tel"
              maxLength={15}
              value={phone}
              onChange={(e) => setPhone(formatPhoneBRInput(e.target.value))}
              placeholder="Ex: (11) 99999-9999"
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm font-numbers text-ink placeholder:font-sans placeholder:text-ink-placeholder focus:outline-none focus:ring-2 focus:ring-ring-soft focus:border-border-focus"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-city"
                className="text-xs font-semibold text-ink-strong"
              >
                Cidade / UF
              </label>
              {user.city && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('city')}
                  className="text-xs font-medium text-danger-text hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <input
              id="prof-city"
              enterKeyHint="next"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              onBlur={() => setCity((prev) => formatCityUFOnBlur(prev))}
              placeholder="Ex: São Paulo, SP"
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 focus:ring-ring-soft focus:border-border-focus"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-occ"
                className="text-xs font-semibold text-ink-strong"
              >
                Profissão / Ocupação
              </label>
              {user.occupation && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('occupation')}
                  className="text-xs font-medium text-danger-text hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <input
              id="prof-occ"
              enterKeyHint="next"
              type="text"
              value={occupation}
              onChange={(e) => setOccupation(e.target.value)}
              onBlur={() => setOccupation((prev) => formatTitleCaseBR(prev))}
              placeholder="Ex: Empresário, Engenheiro"
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 focus:ring-ring-soft focus:border-border-focus"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-birth"
                className="text-xs font-semibold text-ink-strong"
              >
                Data de nascimento
              </label>
              {user.birthDate && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('birthDate')}
                  className="text-xs font-medium text-danger-text hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <input
              id="prof-birth"
              enterKeyHint="next"
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm font-numbers text-ink focus:outline-none focus:ring-2 focus:ring-ring-soft focus:border-border-focus"
            />
          </div>

          <div className="sm:col-span-2">
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-income"
                className="text-xs font-semibold text-ink-strong inline-flex items-center gap-1.5"
              >
                <Wallet className="h-3.5 w-3.5 text-ink" aria-hidden="true" />
                <span>Renda mensal declarada (R$)</span>
              </label>
              {user.monthlyIncomeCents !== null &&
                user.monthlyIncomeCents !== undefined && (
                  <button
                    type="button"
                    onClick={() => handleClearSingleField('monthlyIncomeCents')}
                    className="text-xs font-medium text-danger-text hover:underline cursor-pointer"
                  >
                    Apagar ({formatBRL(user.monthlyIncomeCents)})
                  </button>
                )}
            </div>
            <div className="relative">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-ink-muted"
              >
                R$
              </span>
              <input
                id="prof-income"
                enterKeyHint="next"
                type="text"
                inputMode="decimal"
                value={incomeInput}
                onChange={(e) =>
                  setIncomeInput(formatCurrencyInputLive(e.target.value))
                }
                placeholder="0,00"
                className="w-full rounded-chip border border-border bg-surface-subtle pl-9 pr-3 py-2 text-sm font-numbers text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 focus:ring-ring-soft focus:border-border-focus"
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-bio"
                className="text-xs font-semibold text-ink-strong"
              >
                Objetivo financeiro ou notas pessoais
              </label>
              {user.bio && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('bio')}
                  className="text-xs font-medium text-danger-text hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <textarea
              id="prof-bio"
              enterKeyHint="enter"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Descreva sua meta principal, perfil de investidor ou lembretes..."
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 focus:ring-ring-soft focus:border-border-focus"
            />
          </div>
        </div>

        <div className="pt-2 flex flex-wrap items-center justify-end gap-3">
          <UnsavedIndicator show={dirtySections.dados} className="mr-auto" />
          <Button
            type="submit"
            disabled={savingProfile}
            className="w-full sm:w-auto shadow-xs"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{savingProfile ? 'Salvando...' : 'Salvar informações'}</span>
          </Button>
        </div>
      </form>
    </section>
  );
};
