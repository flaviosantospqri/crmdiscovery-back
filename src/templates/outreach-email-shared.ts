export type OutreachEmailTemplate = {
  subject: string;
  text: string;
  html: string;
};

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

export function buildOutreachEmailTemplate(params: {
  recipientName?: string;
  recipientOrganization?: string;
  subject: string;
  previewText: string;
  eyebrow: string;
  titleLines: string[];
  accentText: string;
  intro: string;
  painIntro: string;
  painPoints: string[];
  ctaLabel: string;
  ctaUrl: string;
  closing: string;
}): OutreachEmailTemplate {
  const greeting = buildGreeting(params.recipientName, params.recipientOrganization);

  const text = [
    `${greeting}.`,
    "",
    params.intro,
    "",
    params.painIntro,
    "",
    "Estruturei uma página objetiva sobre esse cenário e como costumamos recortar esse tipo de oportunidade:",
    params.ctaUrl,
    "",
    params.closing,
    "",
    "Abraço,",
    "Flavio Santos",
    "Fllatech",
  ].join("\n");

  const html = `
    <div style="margin:0;padding:32px 18px;background:#08090f;">
      <div style="max-width:720px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;color:#f5f7fb;">
        <div style="margin-bottom:18px;padding:12px 16px;border:1px solid rgba(206,252,68,0.22);background:rgba(206,252,68,0.05);display:inline-block;">
          <span style="display:inline-block;width:8px;height:8px;border-radius:999px;background:#cefc44;margin-right:10px;"></span>
          <span style="font-size:12px;letter-spacing:0.18em;text-transform:uppercase;color:#cefc44;">${escapeHtml(params.eyebrow)}</span>
        </div>

        <div style="border:1px solid #202431;background:#0f1119;box-shadow:0 18px 44px rgba(0,0,0,0.28);">
          <div style="padding:44px 40px 28px;background:
            linear-gradient(180deg, rgba(206,252,68,0.08) 0%, rgba(206,252,68,0) 46%),
            linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px);
            background-size:auto, 48px 48px, 48px 48px;">
            <p style="margin:0 0 18px;font-size:14px;line-height:1.7;color:#d7dce6;">${escapeHtml(greeting)}.</p>
            <h1 style="margin:0 0 18px;font-size:42px;line-height:0.98;letter-spacing:-0.04em;font-weight:800;color:#f5f7fb;">
              ${params.titleLines.map((line) => `${escapeHtml(line)}<br />`).join("")}
              <span style="color:#cefc44;">${escapeHtml(params.accentText)}</span>
            </h1>
            <p style="margin:0;max-width:560px;font-size:17px;line-height:1.8;color:#b8bfcc;">
              ${escapeHtml(params.intro)}
            </p>
          </div>

          <div style="padding:32px 40px;">
            <p style="margin:0 0 18px;font-size:16px;line-height:1.8;color:#d7dce6;">
              ${escapeHtml(params.painIntro)}
            </p>

            <div style="margin:24px 0;padding:24px;border:1px solid #202431;background:#0a0d14;">
              <p style="margin:0 0 12px;font-size:12px;letter-spacing:0.18em;text-transform:uppercase;color:#cefc44;">
                Pontos que costumam gerar desgaste
              </p>
              <ul style="margin:0;padding-left:18px;color:#e8ebf2;">
                ${params.painPoints
                  .map(
                    (painPoint, index) => `
                      <li style="margin-bottom:${index === params.painPoints.length - 1 ? "0" : "10px"};line-height:1.7;">
                        ${escapeHtml(painPoint)}
                      </li>
                    `,
                  )
                  .join("")}
              </ul>
            </div>

            <p style="margin:0 0 28px;font-size:16px;line-height:1.8;color:#d7dce6;">
              Estruturei uma página bem objetiva sobre esse cenário e como costumamos recortar
              uma primeira oportunidade de melhoria:
            </p>

            <a
              href="${params.ctaUrl}"
              style="display:inline-block;background:#cefc44;color:#09090f;text-decoration:none;font-weight:700;padding:15px 24px;border-radius:2px;"
            >
              ${escapeHtml(params.ctaLabel)}
            </a>

            <p style="margin:28px 0 0;font-size:15px;line-height:1.8;color:#b8bfcc;">
              ${escapeHtml(params.closing)}
            </p>
          </div>

          <div style="padding:24px 40px;border-top:1px solid #202431;background:#0b0d13;">
            <p style="margin:0 0 6px;font-size:15px;color:#f5f7fb;font-weight:700;">Flavio Santos</p>
            <p style="margin:0 0 6px;font-size:14px;color:#b8bfcc;">Fllatech</p>
            <p style="margin:0;font-size:13px;color:#8f97a6;">
              Se não fizer sentido para sua operação, é só me responder por aqui.
            </p>
          </div>
        </div>

        <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">
          ${escapeHtml(params.previewText)}
        </div>
      </div>
    </div>
  `;

  return {
    subject: params.subject,
    text,
    html,
  };
}
