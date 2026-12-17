import React from 'react';
import { FileText, LifeBuoy, ShieldCheck } from 'lucide-react';

export type SobreDoc = 'privacidade' | 'termos' | 'suporte';

/*
 * Fonte única dos textos de Privacidade/Termos/Suporte: a seção
 * Sobre do Perfil e os links do cadastro leem daqui — mudar o
 * texto num lugar muda nos dois, sem cópia divergindo. Mudança
 * relevante nos textos: subir TERMS_VERSION
 * (src/utils/termsVersion.ts), que é o que o aceite grava.
 */
export const SOBRE_DOCS: Record<
  SobreDoc,
  { title: string; icon: React.ReactNode; paragraphs: string[] }
> = {
  privacidade: {
    title: 'Privacidade',
    icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
    paragraphs: [
      'O Lumen guarda os dados que você cadastra para o app funcionar: seu perfil, contas, cartões (só os últimos 4 dígitos), lançamentos, orçamentos, metas, assinaturas e categorias. Nada além disso é coletado.',
      'Seus dados não são vendidos nem usados para publicidade. Eles ficam na sua conta, protegidos pela sua senha, e só você acessa.',
      'Você pode baixar uma cópia completa dos seus dados em Mais → Dados → Exportar dados, e apagar tudo quando quiser em Limpar meus dados ou excluindo a conta — a exclusão é definitiva.',
      'As informações extras que você salvar (como chave PIX) ficam guardadas na sua conta e aparecem mascaradas na tela. Evite guardar senhas nelas.',
    ],
  },
  termos: {
    title: 'Termos de uso',
    icon: <FileText className="h-4 w-4" aria-hidden="true" />,
    paragraphs: [
      'O Lumen é uma ferramenta pessoal de organização financeira: ele registra o que você lança e mostra resumos a partir desses registros. Ele não movimenta dinheiro, não se conecta ao seu banco e não substitui o extrato oficial.',
      'Confira os valores antes de tomar decisões: lançamentos importados ou digitados podem conter erros, e os resumos refletem o que está registrado no app.',
      'O app é oferecido como está, sem garantia de disponibilidade contínua. Mantenha uma cópia dos seus dados exportando o arquivo em Mais → Dados → Exportar dados.',
      'Você é responsável por guardar sua senha e por quem tem acesso aos seus aparelhos conectados.',
    ],
  },
  suporte: {
    title: 'Suporte',
    icon: <LifeBuoy className="h-4 w-4" aria-hidden="true" />,
    paragraphs: [
      'Encontrou um problema ou tem uma sugestão? Fale com o desenvolvedor do Lumen pelo mesmo canal em que você recebeu o acesso ao app, contando o que aconteceu e, se puder, com uma captura da tela.',
      'Para dúvidas sobre seus dados, você mesmo resolve na hora: exportar uma cópia completa, limpar os dados ou excluir a conta ficam na seção Dados do Perfil, e sair de todos os aparelhos fica em Segurança.',
    ],
  },
};

/**
 * Conteúdo de um documento do Sobre (cabeçalho + parágrafos), sem a
 * moldura: o Perfil envolve num card e o cadastro numa folha.
 */
export const SobreDocContent: React.FC<{ doc: SobreDoc }> = ({ doc }) => {
  const content = SOBRE_DOCS[doc];
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2.5 pb-3 border-b border-border-subtle">
        <div className="h-8 w-8 rounded-chip bg-ink-overlay-10 text-ink flex items-center justify-center shrink-0">
          {content.icon}
        </div>
        <h3 className="font-display text-sm font-bold text-ink">
          {content.title}
        </h3>
      </div>
      <div className="space-y-3">
        {content.paragraphs.map((paragraph) => (
          <p
            key={paragraph.slice(0, 32)}
            className="text-sm leading-relaxed text-ink-muted"
          >
            {paragraph}
          </p>
        ))}
      </div>
    </div>
  );
};
