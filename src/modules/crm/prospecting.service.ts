import { searchPublicCompanies } from "./public-company-registry.service.js";

type SearchInput = { segment: string; city: string; ibgeCode: string; state: string; limit: number };

const segmentQueries: Record<string, string[]> = {
  Tecnologia: ['["office"="it"]', '["office"="software"]'],
  Educação: ['["amenity"="school"]', '["amenity"="college"]', '["amenity"="university"]'],
  Resíduos: ['["amenity"="recycling"]', '["amenity"="waste_transfer_station"]', '["recycling"]'],
  Construção: ['["office"="construction"]', '["craft"="builder"]', '["office"="architect"]', '["shop"="building_materials"]'],
  Logística: ['["office"="logistics"]', '["amenity"="freight_terminal"]', '["industrial"="warehouse"]'],
  SST: ['["office"="occupational_safety"]', '["healthcare"="occupational_therapy"]'],
};
const segmentNamePatterns: Record<string, string> = {
  Tecnologia: "tecnologia|software|informática|sistemas|automação|dados digitais",
  Educação: "escola|colégio|faculdade|universidade|educação|ensino|curso",
  Resíduos: "resíduos|reciclagem|saneamento|ambiental|coleta",
  Construção: "construtor|construção|construtora|engenharia|engenheiro|obras|obra civil|empreiteira|edificações|arquitetura",
  Logística: "logística|transportes|transportadora|armazém|armazenagem|frete",
  SST: "segurança do trabalho|medicina do trabalho|sst|ocupacional",
};

function escapeOverpass(value: string) { return value.replace(/["\\]/g, "\\$&"); }
function normalizeSegment(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR");
}
function isCommercialConstructionLead(name: string, tags: Record<string, string>) {
  const normalizedName = normalizeSegment(name);
  if (/^(rua|avenida|av\.?|estrada|rodovia|travessa|praca|largo)\b/.test(normalizedName)) return false;
  if (/biblioteca|cantina|laboratorio|programa|tutorial|especializacao|diretorio academico|coordenacao|departamento|universidade|faculdade|secretaria|associacao atletica|nucleo de atendimento|engenharia computacional/.test(normalizedName)) return false;
  const taggedBusiness = tags.office === "construction"
    || tags.office === "architect"
    || tags.shop === "building_materials"
    || tags.craft === "builder";
  // Match whole terms: "obras" inside "Petrobras" must not make a fuel station
  // look like a construction company.
  const namedBusiness = /(^|[^a-z0-9])(construtor[a-z]*|construca[a-z]*|empreiteir[a-z]*|edificac[a-z]*|arquitetur[a-z]*|obras? civis?)(?=$|[^a-z0-9])/.test(normalizedName)
    || (/(^|[^a-z0-9])engenhari[a-z]*(?=$|[^a-z0-9])/.test(normalizedName)
      && normalizedName.split(/\s+/).length >= 3);
  return taggedBusiness || namedBusiness;
}

async function queryOverpass(query: string) {
  const endpoints = [
    "https://ovp.dresel.systems/api-sa/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.nchc.org.tw/api/interpreter",
  ];
  const failures: string[] = [];
  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "FllatechCRM/1.0 (manual prospecting)" },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(15000),
      });
      if (response.ok) return response.json() as Promise<{ elements?: Array<{ id: number; tags?: Record<string, string> }> }>;
      failures.push(`${new URL(endpoint).hostname}: HTTP ${response.status}`);
    } catch {
      failures.push(`${new URL(endpoint).hostname}: indisponível ou timeout`);
      // Try the next public Overpass mirror when a shared instance is busy.
    }
  }
  console.warn("All public Overpass mirrors failed", failures);
  throw new Error("As fontes públicas do OpenStreetMap estão temporariamente indisponíveis. Tente novamente em instantes.");
}

function boundsFromCoordinates(value: unknown, bounds = [Infinity, Infinity, -Infinity, -Infinity]): number[] {
  if (!Array.isArray(value)) return bounds;
  if (typeof value[0] === "number" && typeof value[1] === "number") {
    bounds[0] = Math.min(bounds[0], value[1]); bounds[1] = Math.min(bounds[1], value[0]);
    bounds[2] = Math.max(bounds[2], value[1]); bounds[3] = Math.max(bounds[3], value[0]);
    return bounds;
  }
  value.forEach((item) => boundsFromCoordinates(item, bounds));
  return bounds;
}

async function searchOpenStreetMap(input: SearchInput) {
  const geometryResponse = await fetch(`https://servicodados.ibge.gov.br/api/v3/malhas/municipios/${escapeOverpass(input.ibgeCode)}?formato=application/vnd.geo+json`, { signal: AbortSignal.timeout(10000) });
  if (!geometryResponse.ok) throw new Error("Não foi possível localizar o município informado.");
  const geometry = await geometryResponse.json() as { features?: Array<{ geometry?: { coordinates?: unknown } }> };
  const bounds = boundsFromCoordinates(geometry.features?.[0]?.geometry?.coordinates);
  if (!Number.isFinite(bounds[0])) throw new Error("Não foi possível delimitar a área do município.");
  const normalizedInput = normalizeSegment(input.segment);
  const knownSegment = Object.keys(segmentQueries).find((segment) =>
    normalizedInput.includes(normalizeSegment(segment)) || normalizeSegment(segment).includes(normalizedInput),
  );
  const tags = knownSegment ? segmentQueries[knownSegment] : ['["office"]', '["shop"]', '["craft"]', '["industrial"]'];
  const namePattern = knownSegment
    ? segmentNamePatterns[knownSegment]
    : input.segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const box = bounds.join(",");
  const query = `[out:json][timeout:20];( ${tags.map((tag) => `nwr["name"]${tag}(${box});`).join(" ")} nwr["name"~"${escapeOverpass(namePattern)}",i](${box}); );out center tags;`;
  const body = await queryOverpass(query);
  const seen = new Set<string>();
  return (body.elements ?? []).flatMap((item) => {
    const tags = item.tags ?? {}; const companyName = tags.name?.trim();
    if (knownSegment === "Construção" && companyName && !isCommercialConstructionLead(companyName, tags)) return [];
    if (!companyName || seen.has(companyName.toLowerCase())) return [];
    seen.add(companyName.toLowerCase());
    const email = tags.email || tags["contact:email"] || "";
    const phone = tags.phone || tags["contact:phone"] || "";
    const website = tags.website || tags["contact:website"] || "";
    const score = Math.min(95, 45 + (website ? 15 : 0) + (phone ? 15 : 0) + (email ? 20 : 0));
    return [{ id: `osm-${item.id}`, companyName, segment: input.segment, city: input.city, state: input.state, email, phone, website, score, reason: email ? "Contato público disponível e segmento compatível." : "Segmento compatível; complete o contato antes do disparo.", sourceUrl: "https://www.openstreetmap.org/", sourceTitle: "OpenStreetMap (fonte complementar)" }];
  }).sort((a, b) => b.score - a.score).slice(0, input.limit);
}

export async function searchProspects(input: SearchInput) {
  let registryOpportunities: Awaited<ReturnType<typeof searchPublicCompanies>> = [];
  let registryError = "";
  try {
    registryOpportunities = await searchPublicCompanies(input);
  } catch (error) {
    registryError = error instanceof Error ? error.message : "A base pública de CNPJ está indisponível.";
  }

  let mapOpportunities: Awaited<ReturnType<typeof searchOpenStreetMap>> = [];
  let mapError = "";
  if (registryOpportunities.length < input.limit) {
    try {
      mapOpportunities = await searchOpenStreetMap({ ...input, limit: input.limit - registryOpportunities.length });
    } catch (error) {
      mapError = error instanceof Error ? error.message : "O OpenStreetMap está indisponível.";
    }
  }

  const seen = new Set(registryOpportunities.map((item) => String(item.cnpj || item.companyName).toLocaleLowerCase("pt-BR")));
  const opportunities = [
    ...registryOpportunities,
    ...mapOpportunities.filter((item) => {
      const key = String(item.companyName).toLocaleLowerCase("pt-BR");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  ].slice(0, input.limit);
  const note = opportunities.length
    ? [
      registryOpportunities.length ? `${registryOpportunities.length} empresa(s) com CNPJ ativo na base pública da Receita Federal` : "",
      mapOpportunities.length ? `${mapOpportunities.length} estabelecimentos comerciais identificados no OpenStreetMap` : "",
      "Os resultados são empresas identificadas, não páginas de diretório.",
      opportunities.length < input.limit ? `Foram encontradas ${opportunities.length} de ${input.limit} solicitadas.` : "",
    ].filter(Boolean).join(". ")
    : [registryError, mapError].filter(Boolean).join(" ") || "As fontes públicas não localizaram empresas para este nicho e município. Nenhuma página de diretório foi apresentada como lead.";
  return { opportunities, fallbackResults: [], note };
}
export async function enrichProspectWebsite(website: string) {
  const target = new URL(website);
  const hostname = target.hostname.toLowerCase();
  const isPrivateIpv4 = /^(127|10)\./.test(hostname)
    || /^192\.168\./.test(hostname)
    || /^169\.254\./.test(hostname)
    || /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname);
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new Error("Use um site público com endereço http ou https.");
  }
  if (hostname === "localhost" || hostname === "::1" || isPrivateIpv4) {
    throw new Error("Endereços locais ou privados não podem ser consultados.");
  }
  const origin = target.origin;
  const urls = [website, "/contato", "/contact", "/sobre", "/quem-somos"].map((path) => path.startsWith("http") ? path : `${origin}${path}`);
  const pages = await Promise.all(urls.map(async (url) => { try { const response = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { "User-Agent": "FllatechCRM/1.0" } }); return response.ok ? await response.text() : ""; } catch { return ""; } }));
  const content = pages.join("\n");
  const emails = [...new Set(content.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [])].slice(0, 5);
  const phones = [...new Set(content.match(/(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?(?:9?\d{4})[-\s]?\d{4}/g) ?? [])].slice(0, 5);
  return { website: origin, emails, phones, pagesRead: pages.filter(Boolean).length };
}
