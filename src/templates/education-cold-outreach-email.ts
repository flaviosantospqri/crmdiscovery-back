import type { OutreachEmailTemplate } from "./outreach-email-shared.js";

const EDUCATION_PAGE_URL =
  "https://myproduct-crmdiscovery.web.app/automacao-de-processos-para-faculdades?utm_source=email&utm_medium=outbound&utm_campaign=instituicoes_ensino_cold";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildGreeting(recipientName?: string, recipientOrganization?: string) {
  const normalizedRecipientName = recipientName?.trim();

  if (normalizedRecipientName) {
    return `Olá, ${normalizedRecipientName}`;
  }

  const normalizedRecipientOrganization = recipientOrganization?.trim();

  if (normalizedRecipientOrganization) {
    return `Olá, equipe da ${normalizedRecipientOrganization}`;
  }

  return "Olá";
}

export function buildEducationColdOutreachEmail(params: {
  recipientName?: string;
  recipientOrganization?: string;
}): OutreachEmailTemplate {
  const greeting = buildGreeting(params.recipientName, params.recipientOrganization);
  const subject = "A secretaria acadêmica ainda depende de muitas planilhas?";
  const previewText =
    "Matrícula, documentos e pendências internas podem estar custando mais tempo manual do que parecem.";

  const bodyParagraphs = [
    "Estou entrando em contato porque, em instituições de ensino, é muito comum a secretaria acadêmica ainda depender de planilhas, repasses manuais e controles paralelos para matrícula, rematrícula, documentos e acompanhamento de pendências.",
    "Quando isso acontece, o custo aparece em retrabalho, demora de resposta e pouca visibilidade do que está parado entre as áreas.",
    "Estruturei uma página objetiva sobre esse tipo de cenário e como costumo analisar uma primeira oportunidade de melhoria.",
    "Se fizer sentido, posso te mostrar em poucos minutos como eu enxergaria um primeiro recorte para uma operação com esse perfil.",
  ];

  return {
    subject,
    text: [
      `${greeting}.`,
      "",
      ...bodyParagraphs,
      "",
      `Você pode conferir aqui: ${EDUCATION_PAGE_URL}`,
      "",
      "Abraço,",
      "Flavio Santos",
      "Fllatech",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:28px 18px;background:#ffffff;">
        <div style="max-width:640px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;color:#161821;">
          <div style="padding:32px;border:1px solid #e7e9ef;background:#ffffff;">
            <p style="margin:0 0 18px;font-size:15px;line-height:1.7;color:#222633;">${escapeHtml(greeting)}.</p>
            <p style="margin:0 0 16px;font-size:16px;line-height:1.8;color:#222633;">
              ${escapeHtml(bodyParagraphs[0])}
            </p>
            <p style="margin:0 0 16px;font-size:16px;line-height:1.8;color:#222633;">
              ${escapeHtml(bodyParagraphs[1])}
            </p>
            <p style="margin:0 0 16px;font-size:16px;line-height:1.8;color:#222633;">
              ${escapeHtml(bodyParagraphs[2])}
            </p>
            <p style="margin:0 0 22px;font-size:16px;line-height:1.8;color:#222633;">
              Você pode
              <a href="${EDUCATION_PAGE_URL}" style="color:#0f5bd8;text-decoration:underline;">conferir aqui</a>.
            </p>
            <p style="margin:0 0 22px;font-size:16px;line-height:1.8;color:#222633;">
              ${escapeHtml(bodyParagraphs[3])}
            </p>
            <div style="padding-top:18px;border-top:1px solid #e7e9ef;">
              <p style="margin:0;font-size:15px;line-height:1.7;color:#222633;">Abraço,</p>
              <p style="margin:8px 0 0;font-size:15px;line-height:1.7;color:#161821;font-weight:700;">Flavio Santos</p>
              <p style="margin:2px 0 0;font-size:14px;line-height:1.7;color:#5a6272;">Fllatech</p>
            </div>
          </div>
          <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">
            ${escapeHtml(previewText)}
          </div>
        </div>
      </div>
    `,
  };
}
