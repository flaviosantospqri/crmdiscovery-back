import { env } from "../../config/env.js";
import type { z } from "zod";
import type { prospectingQualificationSchema, whatsappPresentationSchema } from "./crm.schema.js";
import { getPublicCompanyByCnpj, type PublicCompanyRecord } from "./public-company-registry.service.js";

type QualificationInput = z.infer<typeof prospectingQualificationSchema>;
type PresentationInput = z.infer<typeof whatsappPresentationSchema>;
type GeminiInteraction = {
  output_text?: string;
  steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
};
type GeminiCall = {
  interaction: GeminiInteraction;
  model: string;
  fallbackUsed: boolean;
  warning: string;
};

const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.6-flash"];
const GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const REGISTRY_TITLE = "Dados abertos de CNPJ da Receita Federal (via Minha Receita)";

class GeminiRequestError extends Error {
  constructor(message: string, readonly status = 0, readonly model = "") {
    super(message);
    this.name = "GeminiRequestError";
  }
}

function responseText(interaction: GeminiInteraction) {
  return (interaction.steps ?? [])
    .filter((step) => step.type === "model_output")
    .flatMap((step) => step.content ?? [])
    .filter((block) => block.type === "text")
    .map((block) => block.text ?? "")
    .join("\n").trim() || interaction.output_text?.trim() || "";
}

function parseJsonObject(value: string) {
  const candidate = value.match(/\{[\s\S]*\}/)?.[0];
  if (!candidate) return null;
  try {
    const parsed: unknown = JSON.parse(candidate);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms + Math.floor(Math.random() * 350)));
}

async function createGeminiInteraction(prompt: string, useGoogleSearch: boolean): Promise<GeminiCall> {
  if (!env.GEMINI_API_KEY) throw new GeminiRequestError("GEMINI_API_KEY não está configurada no backend.");
  const failures: Array<{ model: string; status: number; message: string }> = [];

  for (const [modelIndex, model] of GEMINI_MODELS.entries()) {
    // Keep web grounding on the higher-capability model. If it is overloaded
    // or grounding is unavailable for the account, the fallback models can
    // still return a useful analysis without the Search tool.
    const modelUsesGoogleSearch = useGoogleSearch && model === "gemini-3.8-flash";
    // A brief, single retry for the primary model; moving on quickly prevents
    // the CRM action from hanging while the upstream service is overloaded.
    const attempts = modelIndex === 0 ? 2 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      let response: Response;
      try {
        response = await fetch(GEMINI_INTERACTIONS_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": env.GEMINI_API_KEY,
            ...(modelUsesGoogleSearch ? { "Api-Revision": "2026-05-20" } : {}),
          },
          body: JSON.stringify({
            model,
            input: prompt,
            store: false,
            ...(modelUsesGoogleSearch ? { tools: [{ type: "google_search" }] } : {}),
            generation_config: { thinking_level: "low", max_output_tokens: 900 },
          }),
          signal: AbortSignal.timeout(18000),
        });
      } catch (error) {
        const message = error instanceof Error && error.name === "TimeoutError"
          ? "tempo limite de 18 segundos excedido"
          : "falha de rede ao consultar Gemini";
        failures.push({ model, status: 0, message });
        break;
      }

      if (response.ok) {
        try {
          const interaction = await response.json() as GeminiInteraction;
          return {
            interaction,
            model,
            fallbackUsed: modelIndex > 0,
            warning: modelIndex > 0 ? `A análise foi concluída com ${model} após indisponibilidade do modelo principal.` : "",
          };
        } catch {
          failures.push({ model, status: response.status, message: "resposta JSON inválida" });
          break;
        }
      }

      const payload = await response.clone().json().catch(() => null) as { error?: { message?: string; status?: string } } | null;
      const providerMessage = payload?.error?.message?.trim() || `HTTP ${response.status}`;
      failures.push({ model, status: response.status, message: providerMessage });
      if (response.status === 401 || response.status === 403) {
        throw new GeminiRequestError(`A chave Gemini foi recusada (HTTP ${response.status}).`, response.status, model);
      }
      if ([408, 429, 500, 502, 503, 504].includes(response.status) && attempt + 1 < attempts) {
        await delay(1200);
        continue;
      }
      break;
    }
  }

  const lastFailure = failures.at(-1);
  const summary = failures
    .map(({ model, status, message }) => `${model}${status ? ` HTTP ${status}` : ""}: ${message}`)
    .join(" · ");
  throw new GeminiRequestError(
    `Gemini não concluiu a análise. ${summary || "Nenhum modelo respondeu."}`,
    lastFailure?.status || 502,
    lastFailure?.model || "",
  );
}

function decisionMakersFromRegistry(record: PublicCompanyRecord | null, input: QualificationInput) {
  const people = record?.decisionMakers.length ? record.decisionMakers : input.publicDecisionMakers;
  return people.map((person, index) => ({
    name: person.name,
    title: person.title || "Sócio",
    type: /s[oó]cio|administrador|presidente/i.test(person.title) ? "societario" : "operacional",
    evidence: `Quadro de Sócios e Administradores (QSA) público da Receita Federal${person.joinedAt ? `; vínculo registrado desde ${person.joinedAt}` : ""}. O telefone exibido é o canal público da empresa, não um número pessoal atribuído a esta pessoa.`,
    confidence: "alta",
    sources: [{ index: 1, title: REGISTRY_TITLE, url: record ? `https://minhareceita.org/${record.cnpj}` : input.sourceUrl || "https://minhareceita.org/" }],
    sourceIndex: index,
  }));
}

function fallbackQualification(input: QualificationInput, record: PublicCompanyRecord | null, error: unknown) {
  const errorMessage = error instanceof Error ? error.message : "falha não identificada no Gemini";
  const status = errorMessage.includes("GEMINI_API_KEY não está configurada")
    ? "chave do Gemini não configurada"
    : error instanceof GeminiRequestError && error.status
      ? `HTTP ${error.status}`
      : "indisponibilidade temporária";
  const model = error instanceof GeminiRequestError ? error.model : "";
  const recordMakers = decisionMakersFromRegistry(record, input).map(({ sourceIndex: _sourceIndex, ...person }) => person);
  const company = {
    cnpj: record?.cnpj || input.cnpj,
    legalName: record?.legalName || input.companyName,
    website: record?.website || input.website,
    phone: record?.phone || input.phone,
    email: record?.email || input.email,
    status: record?.status || "",
    cnae: record?.cnae || "",
    cnaeDescription: record?.cnaeDescription || "",
    address: record?.address || "",
    size: record?.size || "",
    capital: record?.capital || 0,
    sources: record ? [{ index: 1, title: REGISTRY_TITLE, url: `https://minhareceita.org/${record.cnpj}` }] : [],
  };
  return {
    fitScore: null,
    summary: record
      ? `Cadastro ativo encontrado na base pública de CNPJ. O Gemini está indisponível (${status}); os dados oficiais da empresa e o QSA seguem disponíveis para revisão. ${errorMessage}`
      : `O Gemini está indisponível (${status}). Confirme os dados públicos da empresa manualmente antes de adicionar ao CRM. ${errorMessage}`,
    company,
    directoryCandidates: [],
    decisionMakers: recordMakers,
    nextStep: recordMakers.length
      ? "Priorize um sócio-administrador listado no QSA e confirme que o telefone público da empresa ainda está ativo."
      : "Confirme um decisor e um canal de contato atualizado antes da abordagem.",
    sources: company.sources,
    model,
    fallbackUsed: false,
    warning: record
      ? "A etapa de IA não respondeu. O cadastro e os sócios abaixo vêm diretamente dos dados públicos de CNPJ e podem ser usados para prosseguir."
      : "A etapa de IA não respondeu; os dados públicos encontrados não foram descartados.",
    aiAvailable: false,
  };
}

export async function qualifyProspect(input: QualificationInput) {
  const record = await getPublicCompanyByCnpj(input.cnpj);
  const decisionMakers = decisionMakersFromRegistry(record, input);
  const companyName = record?.tradeName || record?.legalName || input.companyName;
  const officialFacts = {
    companyName,
    cnpj: record?.cnpj || input.cnpj,
    status: record?.status || "não confirmado na Receita",
    mainCnae: record?.cnaeDescription || input.segment,
    city: record?.city || input.city,
    state: record?.state || input.state,
    address: record?.address || "não informado",
    publicCompanyPhone: record?.phone || input.phone || "não informado",
    publicCompanyEmail: record?.email || input.email || "não informado",
    businessSize: record?.size || "não informado",
    capital: record?.capital || 0,
    partnersAndAdministrators: (record?.decisionMakers || input.publicDecisionMakers).map((person, index) => ({ index, name: person.name, role: person.title, joinedAt: person.joinedAt })),
    publicWebsite: record?.website || input.website || "não informado",
  };
  const prompt = [
    "Você é um analista comercial B2B. Faça uma avaliação curta de aderência da empresa ao nicho solicitado.",
    "Os dados cadastrais e o QSA abaixo são fatos fornecidos pela base pública da Receita Federal. Não invente pessoas, cargos, contato individual ou informação que não esteja no registro.",
    "Escolha somente índices de sócios/administradores listados em partnersAndAdministrators para sugerir um contato. O telefone e e-mail pertencem à empresa, não às pessoas.",
    "Retorne JSON puro: {\"fitScore\": número 0-100, \"summary\": resumo curto sobre aderência, \"preferredContactIndexes\": [índices do QSA em ordem], \"nextStep\": ação comercial concreta}.",
    `Nicho procurado: ${input.segment}`,
    `Registro público da empresa: ${JSON.stringify(officialFacts)}`,
  ].join("\n");

  let gemini: GeminiCall;
  let parsed: Record<string, unknown> | null;
  try {
    gemini = await createGeminiInteraction(prompt, !record);
    parsed = parseJsonObject(responseText(gemini.interaction));
    if (!parsed) throw new GeminiRequestError("resposta sem JSON estruturado", 502, gemini.model);
  } catch (error) {
    return fallbackQualification(input, record, error);
  }

  const requestedIndexes = Array.isArray(parsed.preferredContactIndexes)
    ? parsed.preferredContactIndexes.filter((index): index is number => typeof index === "number" && Number.isInteger(index) && index >= 0 && index < decisionMakers.length)
    : [];
  const preferredOrder = [...new Set(requestedIndexes)];
  const orderedDecisionMakers = preferredOrder.length
    ? [...preferredOrder.map((index) => decisionMakers[index]), ...decisionMakers.filter((_, index) => !preferredOrder.includes(index))]
    : decisionMakers;
  const { sourceIndex: _sourceIndex, ...cleanDecisionMaker } = orderedDecisionMakers[0] || {};
  const cleanDecisionMakers = orderedDecisionMakers.map(({ sourceIndex: _index, ...person }) => person);
  const company = {
    cnpj: record?.cnpj || input.cnpj,
    legalName: record?.legalName || input.companyName,
    website: record?.website || input.website,
    phone: record?.phone || input.phone,
    email: record?.email || input.email,
    status: record?.status || "",
    cnae: record?.cnae || "",
    cnaeDescription: record?.cnaeDescription || "",
    address: record?.address || "",
    size: record?.size || "",
    capital: record?.capital || 0,
    sources: record ? [{ index: 1, title: REGISTRY_TITLE, url: `https://minhareceita.org/${record.cnpj}` }] : [],
  };
  return {
    fitScore: typeof parsed.fitScore === "number" ? Math.max(0, Math.min(100, Math.round(parsed.fitScore))) : null,
    summary: typeof parsed.summary === "string" && parsed.summary.trim() ? parsed.summary.trim() : `Empresa avaliada com base no segmento ${input.segment}.`,
    company,
    directoryCandidates: [],
    decisionMakers: cleanDecisionMakers,
    nextStep: typeof parsed.nextStep === "string" && parsed.nextStep.trim()
      ? parsed.nextStep.trim()
      : "Confirme o telefone público da empresa antes de iniciar o contato.",
    sources: company.sources,
    model: gemini.model,
    fallbackUsed: gemini.fallbackUsed,
    warning: gemini.warning,
    aiAvailable: true,
  };
}

export async function generateWhatsappPresentation(input: PresentationInput) {
  const prompt = [
    "Escreva uma única mensagem inicial de WhatsApp em português brasileiro para prospecção B2B da Fllatech. Seja direta, específica e curta (ideal 250–400 caracteres; limite absoluto 500).",
    "REGRA INEGOCIÁVEL: comece imediatamente pela dor operacional do segmento, de preferência com uma pergunta concreta que chame atenção. Nunca comece com saudação ou conversa fiada. Não use 'Oi', 'Olá', 'Tudo bem?', 'Como vai?', 'Bom dia', 'Boa tarde', 'Sou [nome]' nem apresentação genérica. A primeira linha deve falar do problema, não cumprimentar o contato.",
    "A Fllatech desenvolve sistemas sob medida e automações de processos, incluindo CRM, integrações e digitalização de fluxos operacionais.",
    "Abra com uma dor frequente e concreta do segmento e conecte-a logo em seguida a uma solução possível da Fllatech. Transforme a dor em pergunta para a empresa confirmar; não afirme que ela enfrenta o problema sem evidência. Evite frases vagas como 'tenho conversado com empresas', 'quer conhecer nossas soluções?' ou 'posso ajudar?'.",
    "Não invente nome, cargo, projetos, fatos ou resultados. Não diga que pesquisou a empresa. Use o nome da pessoa só se couber naturalmente depois da pergunta sobre a dor.",
    "Sem exagero, linguagem robótica, emojis, listas ou parágrafos longos. Uma abordagem curta, comercial e centrada no motivo para responder.",
    "Feche com um convite objetivo para uma conversa breve amanhã ou em outro dia útil desta semana; pergunte qual dia e horário funcionam e peça o e-mail para enviar o convite. Não invente data ou horário específico.",
    "Exemplos de dores apenas para orientar a hipótese: SST pode lidar com preparação/controle de documentos como PCMSO e PGR; resíduos sólidos pode ter emissão de documentos, rastreabilidade e processos manuais. Para outros nichos, infira uma dor operacional plausível sem apresentá-la como fato.",
    "Retorne somente o texto final da mensagem, sem aspas, título ou explicação.",
    `Contexto comercial: ${JSON.stringify({
      company: input.companyName,
      contact: input.fullName,
      role: input.jobTitle,
      segment: input.segment || "não informado",
      city: input.city,
      state: input.state,
      publicEmail: input.email,
      evidence: input.context,
    })}`,
  ].join("\n");

  const result = await createGeminiInteraction(prompt, false);
  const message = responseText(result.interaction)
    .replace(/^```(?:text)?\s*|\s*```$/g, "")
    .replace(/^['"]|['"]$/g, "")
    .replace(/^(?:oi|ol[aá])\b[,!\s.-]*/i, "")
    .replace(/^[^,!?.]{1,40}[,!?.]\s*(?=(?:tudo\s+bem|como\s+vai)\b)/i, "")
    .replace(/^(?:tudo\s+bem|como\s+vai)\??[,!.\s]*/i, "")
    .trim();
  if (!message) throw new GeminiRequestError("Gemini não retornou uma mensagem de apresentação.", 502, result.model);
  return { message, model: result.model, fallbackUsed: result.fallbackUsed, warning: result.warning };
}
