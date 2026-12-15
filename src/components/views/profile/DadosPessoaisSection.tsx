import React from 'react';
import {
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
    handleSaveCoreProfile,
    handleClearSingleField,
    handleClearAllOptionalFields,
  } = form;
  return (
    <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 sm:pb-4 border-b border-[#F1F5F9]">
        <div>
          <h3 className="text-[15px] font-bold text-[#334155]">
            Informações Pessoais e Financeiras
          </h3>
          <p className="text-xs text-[#475569]">
            Adicione, altere ou apague individualmente qualquer informação do seu cadastro
          </p>
        </div>
        <button
          type="button"
          onClick={handleClearAllOptionalFields}
          disabled={savingProfile}
          className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] hover:border-rose-300 hover:bg-rose-50 px-3 py-1.5 text-xs font-medium text-[#475569] hover:text-rose-700 transition-colors cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Apagar opcionais</span>
        </button>
      </div>

      <form onSubmit={handleSaveCoreProfile} noValidate className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="prof-name"
              className="block text-xs font-semibold text-[#1E293B] mb-1.5"
            >
              Nome completo (primeiro e segundo nome)
            </label>
            <input
              id="prof-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setName((prev) => formatTitleCaseBR(prev))}
              placeholder="Ex: Maria Silva"
              className={`w-full rounded-lg border px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus:ring-2 ${
                !nameValidation.valid
                  ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20 focus:border-rose-500'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] focus:ring-[#0F172A]/30 focus:border-[#0F172A]'
              }`}
            />
            {!nameValidation.valid && nameValidation.error && (
              <p className="mt-1 text-xs font-medium text-rose-700">
                {nameValidation.error}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="prof-email"
              className="block text-xs font-semibold text-[#1E293B] mb-1.5"
            >
              E-mail da conta
            </label>
            <input
              id="prof-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setEmail((prev) => prev.trim().toLowerCase())}
              placeholder="voce@exemplo.com"
              className={`w-full rounded-lg border px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus:ring-2 ${
                !emailValidation.valid
                  ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20 focus:border-rose-500'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] focus:ring-[#0F172A]/30 focus:border-[#0F172A]'
              }`}
            />
            {!emailValidation.valid && emailValidation.error && (
              <p className="mt-1 text-xs font-medium text-rose-700">
                {emailValidation.error}
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-phone"
                className="text-xs font-semibold text-[#1E293B]"
              >
                Telefone / WhatsApp
              </label>
              {user.phone && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('phone')}
                  className="text-xs font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <input
              id="prof-phone"
              type="tel"
              inputMode="tel"
              maxLength={15}
              value={phone}
              onChange={(e) => setPhone(formatPhoneBRInput(e.target.value))}
              placeholder="Ex: (11) 99999-9999"
              className="w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm font-numbers text-[#0F172A] placeholder:font-sans placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30 focus:border-[#0F172A]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-city"
                className="text-xs font-semibold text-[#1E293B]"
              >
                Cidade / UF
              </label>
              {user.city && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('city')}
                  className="text-xs font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <input
              id="prof-city"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              onBlur={() => setCity((prev) => formatCityUFOnBlur(prev))}
              placeholder="Ex: São Paulo, SP"
              className="w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30 focus:border-[#0F172A]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-occ"
                className="text-xs font-semibold text-[#1E293B]"
              >
                Profissão / Ocupação
              </label>
              {user.occupation && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('occupation')}
                  className="text-xs font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <input
              id="prof-occ"
              type="text"
              value={occupation}
              onChange={(e) => setOccupation(e.target.value)}
              onBlur={() => setOccupation((prev) => formatTitleCaseBR(prev))}
              placeholder="Ex: Empresário, Engenheiro"
              className="w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30 focus:border-[#0F172A]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-birth"
                className="text-xs font-semibold text-[#1E293B]"
              >
                Data de nascimento
              </label>
              {user.birthDate && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('birthDate')}
                  className="text-xs font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <input
              id="prof-birth"
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              className="w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm font-numbers text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30 focus:border-[#0F172A]"
            />
          </div>

          <div className="sm:col-span-2">
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-income"
                className="text-xs font-semibold text-[#1E293B] inline-flex items-center gap-1.5"
              >
                <Wallet className="h-3.5 w-3.5 text-[#0F172A]" aria-hidden="true" />
                <span>Renda mensal declarada (R$)</span>
              </label>
              {user.monthlyIncomeCents !== null &&
                user.monthlyIncomeCents !== undefined && (
                  <button
                    type="button"
                    onClick={() => handleClearSingleField('monthlyIncomeCents')}
                    className="text-xs font-medium text-rose-700 hover:underline cursor-pointer"
                  >
                    Apagar ({formatBRL(user.monthlyIncomeCents)})
                  </button>
                )}
            </div>
            <div className="relative">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-[#475569]"
              >
                R$
              </span>
              <input
                id="prof-income"
                type="text"
                inputMode="decimal"
                value={incomeInput}
                onChange={(e) =>
                  setIncomeInput(formatCurrencyInputLive(e.target.value))
                }
                placeholder="0,00"
                className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-9 pr-3 py-2 text-sm font-numbers text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30 focus:border-[#0F172A]"
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prof-bio"
                className="text-xs font-semibold text-[#1E293B]"
              >
                Objetivo financeiro ou notas pessoais
              </label>
              {user.bio && (
                <button
                  type="button"
                  onClick={() => handleClearSingleField('bio')}
                  className="text-xs font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  Apagar
                </button>
              )}
            </div>
            <textarea
              id="prof-bio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Descreva sua meta principal, perfil de investidor ou lembretes..."
              className="w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30 focus:border-[#0F172A]"
            />
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-50 px-5 py-2.5 text-xs font-bold text-slate-950 transition-colors shadow-xs cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{savingProfile ? 'Salvando...' : 'Salvar informações'}</span>
          </button>
        </div>
      </form>
    </section>
  );
};
