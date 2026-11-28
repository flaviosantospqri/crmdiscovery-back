export type PublicCompanyDecisionMaker = {
  name: string;
  title: string;
  joinedAt: string;
};

export type PublicCompanyRecord = {
  cnpj: string;
  legalName: string;
  tradeName: string;
  status: string;
  cnae: string;
  cnaeDescription: string;
  city: string;
  state: string;
  ibgeCode: string;
  neighborhood: string;
  address: string;
  postalCode: string;
  phone: string;
  email: string;
  website: string;
  capital: number;
  size: string;
  openedAt: string;
  decisionMakers: PublicCompanyDecisionMaker[];
};

type RawDecisionMaker = {
  identificador_de_socio?: number;
  nome_socio?: string;
  qualificacao_socio?: string;
  data_entrada_sociedade?: string;
};

type RawRegistryRecord = {
  cnpj?: string;
  razao_social?: string;
  nome_fantasia?: string;
  descricao_situacao_cadastral?: string;
  situacao_cadastral?: number;
  cnae_fiscal?: number;
  cnae_fiscal_descricao?: string;
  municipio?: string;
  uf?: string;
  codigo_municipio_ibge?: number;
  bairro?: string;
  descricao_tipo_de_logradouro?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  cep?: string;
  ddd_telefone_1?: string;
  ddd_telefone_2?: string;
  email?: string;
  capital_social?: number;
  porte?: string;
  data_inicio_atividade?: string;
  qsa?: RawDecisionMaker[];
};

type RegistrySearchInput = {
  segment: string;
  city: string;
  state: string;
  ibgeCode: string;
  limit: number;
};

const REGISTRY_API = "https://minhareceita.org";
const REGISTRY_SOURCE = "Dados abertos de CNPJ da Receita Federal (via Minha Receita)";
const CACHE_TTL_MS = 5 * 60 * 1000;
type PublicCompanyProspect = ReturnType<typeof toRegistryProspect>;

const cnaesBySegment: Record<string, string[]> = {
  tecnologia: ["6201501", "6202300", "6203100", "6204000", "6209100", "6311900"],
  educacao: ["8511200", "8512100", "8513900", "8520100", "8531700", "8532500", "8541400", "8542200", "8550301", "8550302", "8599604"],
  residuos: ["3701100", "3702900", "3811400", "3812200", "3821100", "3822000", "3831999", "3900500"],
  construcao: ["4110700", "4120400", "4211101", "4212000", "4213800", "4221901", "4221902", "4222701", "4292801", "4292802", "4299501", "4299599", "4311801", "4312600", "4313400", "4321500", "4322301", "4330401", "4330402", "4330403", "4330404", "4330405", "4330499", "4391600", "4399101", "4399102", "4399103", "4399199"],
  logistica: ["4930201", "4930202", "4930203", "4930204", "5211701", "5211799", "5212500", "5229002", "5250801", "5320202"],
  sst: ["7112000", "7119704", "7490105", "8610101", "8630503"],
};

const searchCache = new Map<string, { expiresAt: number; value: PublicCompanyProspect[] }>();
const lookupCache = new Map<string, { expiresAt: number; value: PublicCompanyRecord | null }>();

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR");
}

function selectedCnaes(segment: string) {
  const normalized = normalize(segment).replace(/[^a-z0-9]/g, "");
  const key = Object.keys(cnaesBySegment).find((item) => normalized.includes(item) || item.includes(normalized));
  return key ? cnaesBySegment[key] : [];
}

function normalizePhone(...values: Array<string | undefined>) {
  for (const value of values) {
    const digits = (value || "").replace(/\D/g, "");
    const local = digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
    if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
    if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  }
  return "";
}

function mapRecord(raw: RawRegistryRecord): PublicCompanyRecord | null {
  const cnpj = (raw.cnpj || "").replace(/\D/g, "");
  const legalName = raw.razao_social?.trim() || "";
  if (cnpj.length !== 14 || !legalName) return null;

  const decisionMakers = (raw.qsa || [])
    .filter((person) => person.identificador_de_socio === undefined || person.identificador_de_socio === 2)
    .flatMap((person) => {
      const name = person.nome_socio?.trim() || "";
      if (!name || name.includes("***")) return [];
      return [{
        name: name.slice(0, 160),
        title: person.qualificacao_socio?.trim() || "Sócio",
        joinedAt: person.data_entrada_sociedade || "",
      }];
    })
    .slice(0, 15);

  const address = [
    raw.descricao_tipo_de_logradouro,
    raw.logradouro,
    raw.numero,
    raw.complemento,
    raw.bairro,
    raw.municipio,
    raw.uf,
  ].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();

  return {
    cnpj,
    legalName: legalName.slice(0, 240),
    tradeName: raw.nome_fantasia?.trim().slice(0, 240) || "",
    status: raw.descricao_situacao_cadastral || (raw.situacao_cadastral === 2 ? "ATIVA" : ""),
    cnae: raw.cnae_fiscal ? String(raw.cnae_fiscal) : "",
    cnaeDescription: raw.cnae_fiscal_descricao?.trim().slice(0, 240) || "",
    city: raw.municipio?.trim() || "",
    state: raw.uf?.trim() || "",
    ibgeCode: raw.codigo_municipio_ibge ? String(raw.codigo_municipio_ibge) : "",
    neighborhood: raw.bairro?.trim() || "",
    address,
    postalCode: raw.cep?.trim() || "",
    phone: normalizePhone(raw.ddd_telefone_1, raw.ddd_telefone_2),
    email: raw.email?.trim().toLowerCase().slice(0, 254) || "",
    website: "",
    capital: Number.isFinite(raw.capital_social) ? Number(raw.capital_social) : 0,
    size: raw.porte?.trim() || "",
    openedAt: raw.data_inicio_atividade || "",
    decisionMakers,
  };
}

export function toRegistryProspect(record: PublicCompanyRecord, segment: string) {
  const fullName = record.decisionMakers.find((person) => /s[oó]cio|administrador|presidente|diretor/i.test(person.title))
    || record.decisionMakers[0];
  const sourceExcerpt = [
    `Razão social: ${record.legalName}`,
    `CNPJ: ${record.cnpj}`,
    `Situação cadastral: ${record.status}`,
    `Atividade principal (${record.cnae}): ${record.cnaeDescription}`,
    `Endereço: ${record.address || "não informado"}`,
    `Telefone público da empresa: ${record.phone || "não informado"}`,
    `E-mail público da empresa: ${record.email || "não informado"}`,
    `Porte: ${record.size || "não informado"}`,
    `Capital social informado: ${record.capital}`,
    `QSA público: ${record.decisionMakers.map((person) => `${person.name} — ${person.title}${person.joinedAt ? ` (desde ${person.joinedAt})` : ""}`).join("; ") || "sem pessoa física listada"}`,
  ].join("\n");
  const contactSignals = Number(Boolean(record.phone)) + Number(Boolean(record.email)) + Number(Boolean(fullName));
  const corporateName = /\b(ltda|limitada|s\.?a\.?|sociedade|cons[oó]rcio|spe)\b/i.test(record.legalName);
  const ageYears = record.openedAt ? Math.max(0, (Date.now() - new Date(record.openedAt).getTime()) / (365.25 * 86400000)) : 0;
  const score = Math.min(99, 45 + contactSignals * 9 + Number(corporateName) * 8 + Math.min(12, Math.floor(ageYears / 2)) + Number(record.capital > 0) * 3);

  return {
    id: `rfb-${record.cnpj}`,
    companyName: record.tradeName || record.legalName,
    legalName: record.legalName,
    fullName: fullName?.name || "",
    jobTitle: fullName?.title || "",
    publicDecisionMakers: record.decisionMakers,
    segment,
    city: record.city,
    state: record.state,
    cnpj: record.cnpj,
    cnae: record.cnae,
    cnaeDescription: record.cnaeDescription,
    status: record.status,
    openedAt: record.openedAt,
    companySize: record.size,
    capital: record.capital,
    address: record.address,
    phone: record.phone,
    email: record.email,
    website: record.website,
    score,
    reason: `${record.cnaeDescription || "Atividade econômica"} · CNPJ ativo · ${REGISTRY_SOURCE}`,
    sourceUrl: `${REGISTRY_API}/${record.cnpj}`,
    sourceTitle: REGISTRY_SOURCE,
    sourceExcerpt,
    sourceType: "receita_federal",
  };
}

async function fetchRegistryJson(url: string, timeoutMs = 25000) {
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "FllatechCRM/1.0 (public company prospecting)" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    const error = new Error(`Minha Receita respondeu HTTP ${response.status}.`);
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  return response.json() as Promise<unknown>;
}

export async function searchPublicCompanies(input: RegistrySearchInput) {
  const cnaes = selectedCnaes(input.segment);
  if (!cnaes.length) return [];
  const cacheKey = `${input.ibgeCode}:${input.state}:${cnaes.join(",")}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value.slice(0, input.limit);

  const queryLimit = Math.max(100, Math.min(1024, input.limit * 8));
  const url = new URL("/", REGISTRY_API);
  url.searchParams.set("municipio", input.ibgeCode);
  url.searchParams.set("uf", input.state);
  url.searchParams.set("cnae_fiscal", cnaes.join(","));
  url.searchParams.set("limit", String(queryLimit));
  const payload = await fetchRegistryJson(url.toString());
  const rows = Array.isArray(payload)
    ? payload as RawRegistryRecord[]
    : payload && typeof payload === "object" && Array.isArray((payload as { data?: unknown }).data)
      ? (payload as { data: RawRegistryRecord[] }).data
      : [];
  const cnaeSet = new Set(cnaes);
  const seenRoots = new Set<string>();
  const results: PublicCompanyProspect[] = rows.flatMap((row) => {
    if (row.descricao_situacao_cadastral !== "ATIVA" && row.situacao_cadastral !== 2) return [];
    const cnae = row.cnae_fiscal ? String(row.cnae_fiscal) : "";
    if (!cnaeSet.has(cnae)) return [];
    if (String(row.codigo_municipio_ibge || "") !== input.ibgeCode) return [];
    const record = mapRecord(row);
    if (!record) return [];
    const root = record.cnpj.slice(0, 8);
    if (seenRoots.has(root)) return [];
    seenRoots.add(root);
    return [toRegistryProspect(record, input.segment)];
  });
  results.sort((left, right) => right.score - left.score || left.companyName.localeCompare(right.companyName, "pt-BR"));
  searchCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, value: results });
  return results.slice(0, input.limit);
}

export async function getPublicCompanyByCnpj(cnpjValue: string) {
  const cnpj = cnpjValue.replace(/\D/g, "");
  if (cnpj.length !== 14) return null;
  const cached = lookupCache.get(cnpj);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  try {
    const payload = await fetchRegistryJson(`${REGISTRY_API}/${cnpj}`, 15000);
    const record = payload && typeof payload === "object" ? mapRecord(payload as RawRegistryRecord) : null;
    lookupCache.set(cnpj, { expiresAt: Date.now() + CACHE_TTL_MS, value: record });
    return record;
  } catch {
    return null;
  }
}
