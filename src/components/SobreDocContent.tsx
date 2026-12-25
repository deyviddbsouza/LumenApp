import React from 'react';
import { FileText, LifeBuoy, ShieldCheck } from 'lucide-react';
import { SECTION_LABELS } from '../utils/sectionLabels';

export type SobreDoc = 'privacidade' | 'termos' | 'suporte';

export interface SobreDocSection {
  heading: string;
  paragraphs: string[];
}

/*
 * Fonte única dos textos de Privacidade/Termos/Suporte: a seção
 * Sobre em Mais, os links do cadastro e as páginas públicas
 * /privacidade e /termos leem daqui — mudar o
 * texto num lugar muda nos dois, sem cópia divergindo. Mudança
 * relevante nos textos: subir TERMS_VERSION
 * (src/utils/termsVersion.ts), que é o que o aceite grava.
 * Cada afirmação foi conferida contra o comportamento real do
 * app (2026-12-21): sem promessa de backup, contato ou cifra
 * que não existam.
 */
export const SOBRE_DOCS: Record<
  SobreDoc,
  { title: string; icon: React.ReactNode; sections: SobreDocSection[] }
> = {
  privacidade: {
    title: 'Política de Privacidade',
    icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
    sections: [
      { heading: "1. Quem trata seus dados", paragraphs: ["O Lumen é uma ferramenta pessoal de organização financeira mantida pelo seu desenvolvedor, que é o controlador dos dados pessoais tratados no app para fins da Lei Geral de Proteção de Dados (LGPD). Esta política explica, de forma direta, quais dados são tratados, para quê, onde ficam e como você exerce seus direitos. A versão vigente é a de 21 de dezembro de 2026."] },
      { heading: "2. Dados de cadastro e perfil", paragraphs: ["Para criar a conta, tratamos seu nome, seu e-mail e a sua senha — a senha nunca é guardada em texto puro, apenas como hash criptográfico (scrypt). Também registramos a data e a versão dos Termos e desta Política que você aceitou no cadastro. No perfil, você pode informar opcionalmente telefone, cidade, ocupação, data de nascimento, renda mensal, uma bio e a cor do avatar. Nada disso é obrigatório para usar o app."] },
      { heading: "3. Dados financeiros que você registra", paragraphs: ["O Lumen guarda o que você cadastra para funcionar: contas (nome, instituição, tipo e saldo inicial), cartões (nome, emissor, bandeira, limite, dias de fechamento e vencimento e apenas os últimos 4 dígitos — nunca o número completo), lançamentos (título, valor, data, categoria, conta ou cartão, situação e observações), orçamentos, metas e seus aportes, assinaturas, categorias personalizadas e suas preferências de tema e lembretes."] },
      { heading: "4. Informações extras", paragraphs: ["Se você salvar informações extras — como CPF, CNPJ, chave PIX ou telefone — elas ficam guardadas na sua conta e aparecem mascaradas na tela, com opção de mostrar e copiar. Atenção: a máscara é só de exibição; esses dados ficam armazenados sem criptografia adicional no banco de dados. Por isso, nunca guarde senhas ou segredos neles, e salve apenas o que você realmente precisa ter à mão."] },
      { heading: "5. Importação de extrato", paragraphs: ["Ao importar um extrato OFX, CSV ou PDF, o arquivo é lido e interpretado no seu próprio aparelho. O arquivo em si não é enviado nem armazenado nos nossos servidores: só os lançamentos que você revisar e confirmar na prévia são salvos na sua conta."] },
      { heading: "6. Dados técnicos e de segurança", paragraphs: ["Para proteger as contas, tratamos dados técnicos mínimos: contadores de tentativas de acesso (com IP e e-mail transformados por HMAC, sem guardar os valores originais), registros de auditoria de ações sensíveis — como login, troca de senha e exclusão de conta — também com identificadores em HMAC, e logs técnicos de erro com dados sensíveis removidos. Esses registros servem para prevenir abuso e investigar incidentes."] },
      { heading: "7. Para que usamos seus dados", paragraphs: ["Usamos seus dados apenas para: operar sua conta e as funções do app (saldos, faturas, orçamentos, metas, lembretes e resumos); enviar e-mails transacionais, como confirmação de cadastro e recuperação de senha; manter a segurança e prevenir fraudes e abusos; e cumprir obrigações legais. As bases legais são a execução do contrato com você, o legítimo interesse na segurança do serviço e, para os dados opcionais que você decide informar, o seu consentimento."] },
      { heading: "8. O que não fazemos", paragraphs: ["Não vendemos seus dados, não os usamos para publicidade e não usamos ferramentas de rastreamento ou analytics de terceiros. O Lumen não se conecta ao seu banco, não usa Open Finance, não movimenta dinheiro e nunca pede a senha do seu banco nem o número completo do seu cartão."] },
      { heading: "9. Com quem compartilhamos", paragraphs: ["Seus dados são processados pelos provedores que sustentam o app, apenas para operar o serviço: a Vercel (hospedagem da aplicação, região de São Paulo), a Supabase (banco de dados e autenticação, região de São Paulo) e a Resend (envio dos e-mails transacionais, que recebe seu endereço de e-mail e o conteúdo da mensagem). Não compartilhamos seus dados com anunciantes nem com outros terceiros, salvo obrigação legal ou ordem de autoridade competente."] },
      { heading: "10. Como protegemos", paragraphs: ["A senha é guardada como hash scrypt; a sessão usa cookie httpOnly (inacessível ao JavaScript), Secure e SameSite; o banco tem regras de acesso por usuário (RLS) e escrita direta revogada, de modo que só o servidor do app escreve nos dados; a sessão persistente de autenticação é guardada cifrada. Ainda assim, nenhum sistema é invencível: use uma senha forte e exclusiva e proteja seus aparelhos. Hoje o serviço não mantém backup automático do banco de dados — por isso recomendamos exportar uma cópia dos seus dados periodicamente em Mais → Dados → Exportar dados."] },
      { heading: "11. Por quanto tempo guardamos", paragraphs: ["Seus dados ficam enquanto sua conta existir. Lançamentos, contas e cartões excluídos vão primeiro para uma lixeira lógica (soft delete) que permite desfazer, e são apagados definitivamente após 30 dias, nas rotinas de limpeza executadas quando a conta é acessada. Ao usar Limpar meus dados ou excluir a conta, a remoção é imediata e definitiva, incluindo as tabelas auxiliares. Contadores de tentativas de acesso expiram em minutos."] },
      { heading: "12. Seus direitos", paragraphs: ["Pela LGPD, você pode confirmar a existência de tratamento, acessar seus dados, corrigir dados incompletos ou desatualizados, pedir anonimização, bloqueio ou eliminação, solicitar a portabilidade e revogar consentimentos. No próprio app você resolve a maior parte na hora: corrigir o perfil, baixar uma cópia completa em Mais → Dados → Exportar dados (arquivo JSON), apagar os dados financeiros em Limpar meus dados e excluir a conta definitivamente no Controle da Conta. Para o que não estiver no app, fale pelo canal de Suporte."] },
      { heading: "13. Cookies e armazenamento no aparelho", paragraphs: ["Usamos um único cookie essencial, o de sessão, que dura até 30 dias com 'Manter conectado' ou 12 horas sem essa opção. No armazenamento local do aparelho ficam apenas preferências e marcadores de uso — tema, lembretes, filtros de transações, se você já viu a apresentação e o convite de instalação — sem dados financeiros e sem token de sessão. Não usamos cookies de publicidade ou rastreamento."] },
      { heading: "14. Menores de idade", paragraphs: ["O Lumen é destinado a pessoas maiores de 18 anos ou com capacidade civil plena. Não coletamos intencionalmente dados de menores; se identificarmos uma conta de menor sem consentimento do responsável, ela poderá ser removida."] },
      { heading: "15. Incidentes e mudanças nesta política", paragraphs: ["Em caso de incidente de segurança relevante envolvendo seus dados, comunicaremos os titulares afetados e a ANPD conforme a legislação, pelos canais disponíveis. Esta política pode mudar; a versão vigente fica sempre disponível nesta tela, com a data de atualização, e mudanças relevantes serão comunicadas no app."] },
    ],
  },
  termos: {
    title: 'Termos de Uso',
    icon: <FileText className="h-4 w-4" aria-hidden="true" />,
    sections: [
      { heading: "1. O serviço", paragraphs: ["O Lumen é uma ferramenta pessoal e atualmente gratuita de organização financeira: ele registra o que você lança e mostra resumos, faturas, orçamentos, metas e lembretes a partir desses registros. O Lumen não é instituição financeira, não movimenta dinheiro, não se conecta ao seu banco e não presta consultoria financeira. Os valores exibidos refletem o que está registrado no app e não substituem o extrato oficial do seu banco ou cartão."] },
      { heading: "2. Sua conta", paragraphs: ["Para usar o app, você cria uma conta com nome, e-mail e senha, aceitando estes Termos e a Política de Privacidade. Você deve ter 18 anos ou capacidade civil plena, informar dados verdadeiros e manter seu e-mail acessível — é por ele que a recuperação de senha funciona. A senha é pessoal e intransferível: você é responsável por guardá-la e por tudo o que acontecer na sua conta, inclusive em aparelhos que permanecerem conectados. Se suspeitar de acesso indevido, troque a senha e use 'Sair de todos os aparelhos' em Segurança."] },
      { heading: "3. Seus dados são seus", paragraphs: [`Os dados que você registra no Lumen pertencem a você. Você nos concede apenas a permissão necessária para armazená-los e processá-los para operar o app, conforme a Política de Privacidade. Você pode exportar uma cópia completa a qualquer momento em Mais → Dados → Exportar dados, limpar seus dados ou excluir a conta definitivamente em ${SECTION_LABELS.profile}.`] },
      { heading: "4. Responsabilidade pelos registros", paragraphs: ["Você é responsável pela exatidão do que digita ou importa. Lançamentos importados de extrato podem conter erros de leitura, duplicidades ou categorias erradas — por isso toda importação passa por uma prévia de revisão, e a conferência final é sua. Confira os valores antes de tomar decisões financeiras com base neles."] },
      { heading: "5. Uso aceitável", paragraphs: ["Você concorda em não usar o Lumen para fins ilícitos, não tentar acessar contas ou dados de outras pessoas, não atacar, sobrecarregar ou tentar burlar os mecanismos de segurança e limites do serviço, e não usar automação abusiva. Contas envolvidas em abuso ou risco à segurança podem ser suspensas ou encerradas."] },
      { heading: "6. Disponibilidade e cópia de segurança", paragraphs: ["O app é oferecido 'como está', sem garantia de disponibilidade contínua ou de funcionamento sem erros: pode haver manutenção, instabilidade de provedores e mudanças de funcionalidades. Hoje o serviço não mantém backup automático do banco de dados. Mantenha sua própria cópia exportando seus dados periodicamente — em caso de perda, a cópia exportada é a sua garantia."] },
      { heading: "7. Limitação de responsabilidade", paragraphs: ["Na máxima extensão permitida pela lei, o desenvolvedor não se responsabiliza por decisões financeiras tomadas com base nos registros do app, por erros em dados inseridos ou importados por você, nem por indisponibilidade temporária do serviço. Nada nestes Termos limita direitos que a legislação brasileira, incluindo o Código de Defesa do Consumidor, garante a você."] },
      { heading: "8. Encerramento", paragraphs: [`Você pode encerrar o uso quando quiser, excluindo sua conta em ${SECTION_LABELS.profile} — a exclusão é imediata e definitiva, sem possibilidade de recuperação. Podemos encerrar ou suspender contas que violem estes Termos ou representem risco à segurança, e descontinuar o serviço mediante aviso no app com antecedência razoável, para você exportar seus dados.`] },
      { heading: "9. Propriedade intelectual", paragraphs: ["O aplicativo, sua marca, seu visual e seu código pertencem ao desenvolvedor. Estes Termos não transferem nenhum direito sobre eles — apenas o direito de usar o app conforme aqui descrito. Seus dados, como dito acima, continuam seus."] },
      { heading: "10. Mudanças nestes Termos", paragraphs: ["Estes Termos podem ser atualizados; a versão vigente fica disponível nesta tela, com a data de atualização, e a versão que você aceitou no cadastro fica registrada na sua conta. Mudanças relevantes serão comunicadas no app, e continuar usando o serviço após a comunicação significa aceitar a nova versão."] },
      { heading: "11. Lei aplicável", paragraphs: ["Estes Termos são regidos pelas leis brasileiras, incluindo a LGPD e o Código de Defesa do Consumidor. Eventuais disputas serão resolvidas no foro competente conforme a legislação aplicável."] },
    ],
  },
  suporte: {
    title: 'Suporte',
    icon: <LifeBuoy className="h-4 w-4" aria-hidden="true" />,
    sections: [
      { heading: "Como falar com a gente", paragraphs: ["Encontrou um problema ou tem uma sugestão? Fale com o desenvolvedor do Lumen pelo mesmo canal em que você recebeu o acesso ao app, contando o que aconteceu e, se puder, com uma captura da tela. Ainda não há um e-mail público de suporte."] },
      { heading: "Resolva na hora", paragraphs: [`Para dúvidas sobre seus dados, você mesmo resolve sem esperar: exportar uma cópia completa, limpar os dados ou excluir a conta ficam na seção Dados e no Controle da Conta em ${SECTION_LABELS.profile}, e sair de todos os aparelhos fica em Segurança.`] },
    ],
  },
};

/**
 * Conteúdo de um documento do Sobre (cabeçalho + tópicos), sem a
 * moldura: o Perfil envolve num card e o cadastro numa folha.
 * Textos longos rolam dentro da moldura; nada é truncado.
 */
export const SobreDocContent: React.FC<{
  doc: SobreDoc;
  /** Página pública já mostra o título como h1: sem repetir aqui. */
  hideHeader?: boolean;
}> = ({ doc, hideHeader = false }) => {
  const content = SOBRE_DOCS[doc];
  return (
    <div className="space-y-4">
      {!hideHeader && (
      <div className="flex items-center gap-2.5 pb-3 border-b border-border-subtle">
        <div className="h-8 w-8 rounded-chip bg-ink-overlay-10 text-ink flex items-center justify-center shrink-0">
          {content.icon}
        </div>
        <h3 className="font-display text-sm font-bold text-ink">
          {content.title}
        </h3>
      </div>
      )}
      <div className="space-y-4">
        {content.sections.map((section) => (
          <div key={section.heading} className="space-y-1.5">
            <h4 className="font-display text-sm font-semibold text-ink">
              {section.heading}
            </h4>
            {section.paragraphs.map((paragraph) => (
              <p
                key={paragraph.slice(0, 32)}
                className="text-sm leading-relaxed text-ink-muted break-words"
              >
                {paragraph}
              </p>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};
