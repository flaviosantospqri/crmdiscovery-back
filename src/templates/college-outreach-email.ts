import { buildOutreachEmailTemplate } from "./outreach-email-shared.js";

const COLLEGE_PAGE_URL =
  "https://myproduct-crmdiscovery.web.app/automacao-de-processos-para-faculdades?utm_source=email&utm_medium=outbound&utm_campaign=faculdades_zona_da_mata";

export function buildCollegeOutreachEmail(params: {
  recipientName?: string;
  recipientOrganization?: string;
}) {
  return buildOutreachEmailTemplate({
    recipientName: params.recipientName,
    recipientOrganization: params.recipientOrganization,
    subject: "Ainda está usando muitas planilhas na operação acadêmica?",
    previewText:
      "Matrícula, secretaria, provas e simulados podem estar consumindo mais esforço manual do que deveriam.",
    eyebrow: "Instituições de ensino",
    titleLines: [
      "Reduzir processos",
      "manuais e custosos",
      "na rotina acadêmica pede",
    ],
    accentText: "clareza de fluxo.",
    intro:
      "Em instituições de ensino, é muito comum encontrar gargalos em matrícula, rematrícula, secretaria, provas, simulados e emissão de documentos quando a operação cresce mais rápido que os processos.",
    painIntro:
      "Quando esse fluxo ainda depende de planilhas, repasses manuais e controles paralelos, o custo aparece em retrabalho, atraso operacional e dificuldade para acompanhar o que está pendente entre as áreas.",
    painPoints: [
      "Correção manual de simulados e consolidação de resultados entre equipes",
      "Fluxo de provas, lançamentos e pendências acadêmicas sem visibilidade clara",
      "Atendimento de secretaria e emissão de documentos com acompanhamento disperso",
    ],
    ctaLabel: "Ver página sobre automação para instituições de ensino",
    ctaUrl: COLLEGE_PAGE_URL,
    closing:
      "Se fizer sentido, posso te mostrar em poucos minutos como eu enxergaria um primeiro recorte de melhoria para uma instituição de ensino com esse perfil.",
  });
}
