import { buildOutreachEmailTemplate } from "./outreach-email-shared.js";

const RESIDUES_PAGE_URL =
  "https://myproduct-crmdiscovery.web.app/automacao-de-processos-para-empresas-de-residuos?utm_source=email&utm_medium=outbound&utm_campaign=residuos_zona_da_mata";

export function buildWasteOutreachEmail(params: {
  recipientName?: string;
  recipientOrganization?: string;
}) {
  return buildOutreachEmailTemplate({
    recipientName: params.recipientName,
    recipientOrganization: params.recipientOrganization,
    subject: "Ainda está usando muitas planilhas na operação de resíduos?",
    previewText:
      "MTR, coleta e rastreabilidade podem estar consumindo mais tempo manual do que deveriam.",
    eyebrow: "Operação de resíduos",
    titleLines: [
      "Reduzir processos",
      "manuais e custosos",
      "em resíduos exige",
    ],
    accentText: "clareza operacional.",
    intro:
      "Em empresas de resíduos, é muito comum encontrar gargalos em emissão de MTR, conferência documental, acompanhamento de coleta e atualização de status.",
    painIntro:
      "Quando esse fluxo ainda depende de planilhas, mensagens e controles paralelos, o custo aparece em retrabalho, demora de resposta e baixa visibilidade do que está parado.",
    painPoints: [
      "Emissão de MTR e conferência documental em múltiplas etapas manuais",
      "Atualização de coleta e status operacional sem histórico confiável",
      "Rastreabilidade e retorno ao cliente espalhados entre ferramentas diferentes",
    ],
    ctaLabel: "Ver página sobre automação para resíduos",
    ctaUrl: RESIDUES_PAGE_URL,
    closing:
      "Se fizer sentido, posso te mostrar em poucos minutos como eu enxergaria um primeiro recorte de melhoria para uma operação com esse perfil.",
  });
}
