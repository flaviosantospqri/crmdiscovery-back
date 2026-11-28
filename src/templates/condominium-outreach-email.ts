import { buildOutreachEmailTemplate } from "./outreach-email-shared.js";

const CONDOMINIUM_PAGE_URL =
  "https://myproduct-crmdiscovery.web.app/automacao-de-processos-para-condominios?utm_source=email&utm_medium=outbound&utm_campaign=condominios_zona_da_mata";

export function buildCondominiumOutreachEmail(params: {
  recipientName?: string;
  recipientOrganization?: string;
}) {
  return buildOutreachEmailTemplate({
    recipientName: params.recipientName,
    recipientOrganization: params.recipientOrganization,
    subject: "Ainda está usando muitas planilhas na gestão condominial?",
    previewText:
      "Chamados, manutenção e comunicação com moradores podem estar consumindo mais controle manual do que deveriam.",
    eyebrow: "Gestão condominial",
    titleLines: [
      "Reduzir processos",
      "manuais e custosos",
      "na gestão condominial pede",
    ],
    accentText: "mais controle.",
    intro:
      "Em condomínios e administradoras, é muito comum encontrar gargalos em atendimento, chamados, manutenção e comunicação com moradores quando a operação ainda depende de planilhas, grupos e confirmações manuais.",
    painIntro:
      "Quando esse fluxo fica espalhado entre pessoas e canais diferentes, o custo aparece em ruído operacional, perda de histórico e demora para acompanhar o que foi aberto, encaminhado ou concluído.",
    painPoints: [
      "Chamados, ocorrências e pedidos sem histórico confiável do início ao fim",
      "Manutenção e fornecedores com atualização fragmentada entre equipes",
      "Comunicação operacional dispersa entre síndico, portaria, moradores e administradora",
    ],
    ctaLabel: "Ver página sobre automação para condomínios",
    ctaUrl: CONDOMINIUM_PAGE_URL,
    closing:
      "Se fizer sentido, posso te mostrar em poucos minutos como eu enxergaria um primeiro recorte de melhoria para uma operação condominial com esse perfil.",
  });
}
