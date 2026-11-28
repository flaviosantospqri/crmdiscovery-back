import type { OutreachEmailTemplate } from "./outreach-email-shared.js";

const DISCOVERY_URL = "https://discovery.fllatech.com.br";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildBusinessColdOutreachEmail(params: {
  recipientOrganization?: string;
  customHook?: string;
}) {
  const organization = params.recipientOrganization?.trim() || "sua empresa";
  const hook = params.customHook?.trim() ||
    "Em operações como a de vocês, tarefas manuais e controles dispersos costumam esconder boas oportunidades de melhoria.";
  const subject = `Uma ideia para a ${organization}`;
  const greeting = `Olá, equipe da ${organization}, tudo bem?`;
  const bodyParagraphs = [
    `Sou Flávio, CEO da Fllatech. ${hook}`,
    "Estamos oferecendo uma conversa gratuita de 30 minutos para algumas empresas, com o objetivo de identificar gargalos de processo, tarefas manuais e oportunidades de melhoria com tecnologia ou automação.",
    "Não é uma apresentação comercial. A ideia é entender rapidamente a operação de vocês e devolver alguns pontos práticos que podem fazer sentido melhorar.",
    "Se houver alguma oportunidade relevante, depois explico como trabalhamos isso através do nosso processo de Discovery.",
    "Faz sentido conversarmos por 30 minutos nesta semana?",
  ];

  return {
    subject,
    text: [
      greeting,
      "",
      ...bodyParagraphs,
      "",
      `Conheça nosso processo de Discovery: ${DISCOVERY_URL}`,
      "",
      "Abraço,",
      "Flávio Santos",
      "CEO - Fllatech",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:28px 18px;background:#ffffff;">
        <div style="max-width:640px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;color:#161821;">
          <div style="padding:32px;border:1px solid #e7e9ef;background:#ffffff;">
            <p style="margin:0 0 18px;font-size:15px;line-height:1.7;color:#222633;">${escapeHtml(greeting)}</p>
            ${bodyParagraphs
              .slice(0, 4)
              .map(
                (paragraph) => `
                  <p style="margin:0 0 16px;font-size:16px;line-height:1.8;color:#222633;">
                    ${escapeHtml(paragraph)}
                  </p>
                `,
              )
              .join("")}
            <p style="margin:0 0 22px;font-size:16px;line-height:1.8;color:#222633;">
              <a href="${DISCOVERY_URL}" style="color:#0f5bd8;text-decoration:underline;">Conheça nosso processo de Discovery</a>.
            </p>
            <p style="margin:0 0 22px;font-size:16px;line-height:1.8;color:#222633;">${escapeHtml(bodyParagraphs[4])}</p>
            <div style="padding-top:18px;border-top:1px solid #e7e9ef;">
              <p style="margin:0;font-size:15px;line-height:1.7;color:#222633;">Abraço,</p>
              <p style="margin:8px 0 0;font-size:15px;line-height:1.7;color:#161821;font-weight:700;">Flávio Santos</p>
              <p style="margin:2px 0 0;font-size:14px;line-height:1.7;color:#5a6272;">CEO - Fllatech</p>
            </div>
          </div>
        </div>
      </div>
    `,
  } satisfies OutreachEmailTemplate;
}
