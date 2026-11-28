type SearchInput = { segment: string; city: string; ibgeCode: string; state: string; limit: number };

const segmentQueries: Record<string, string[]> = {
  Tecnologia: ['["office"="it"]', '["office"="software"]'],
  Educação: ['["amenity"="school"]', '["amenity"="college"]', '["amenity"="university"]'],
  Resíduos: ['["amenity"="recycling"]', '["amenity"="waste_transfer_station"]', '["recycling"]'],
  Construção: ['["office"="construction"]', '["craft"="builder"]'],
  Logística: ['["office"="logistics"]', '["amenity"="freight_terminal"]', '["industrial"="warehouse"]'],
  SST: ['["office"="occupational_safety"]', '["healthcare"="occupational_therapy"]'],
};

function escapeOverpass(value: string) { return value.replace(/["\\]/g, "\\$&"); }

async function queryOverpass(query: string) {
  const endpoints = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
  ];
  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "FllatechCRM/1.0 (manual prospecting)" },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(12000),
      });
      if (response.ok) return response.json() as Promise<{ elements?: Array<{ id: number; tags?: Record<string, string> }> }>;
    } catch {
      // Try the next public Overpass mirror when a shared instance is busy.
    }
  }
  throw new Error("A fonte pública está ocupada. Aguarde alguns segundos e tente novamente.");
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

export async function searchProspects(input: SearchInput) {
  const geometryResponse = await fetch(`https://servicodados.ibge.gov.br/api/v3/malhas/municipios/${escapeOverpass(input.ibgeCode)}?formato=application/vnd.geo+json`, { signal: AbortSignal.timeout(10000) });
  if (!geometryResponse.ok) throw new Error("Não foi possível localizar o município informado.");
  const geometry = await geometryResponse.json() as { features?: Array<{ geometry?: { coordinates?: unknown } }> };
  const bounds = boundsFromCoordinates(geometry.features?.[0]?.geometry?.coordinates);
  if (!Number.isFinite(bounds[0])) throw new Error("Não foi possível delimitar a área do município.");
  const tags = segmentQueries[input.segment] ?? ['["office"]', '["shop"]', '["craft"]', '["industrial"]'];
  const box = bounds.join(",");
  const query = `[out:json][timeout:12];( ${tags.map((tag) => `nwr["name"]${tag}(${box});`).join(" ")} );out center tags;`;
  const body = await queryOverpass(query);
  const seen = new Set<string>();
  return (body.elements ?? []).flatMap((item) => {
    const tags = item.tags ?? {}; const companyName = tags.name?.trim();
    if (!companyName || seen.has(companyName.toLowerCase())) return [];
    seen.add(companyName.toLowerCase());
    const email = tags.email || tags["contact:email"] || "";
    const phone = tags.phone || tags["contact:phone"] || "";
    const website = tags.website || tags["contact:website"] || "";
    const score = Math.min(95, 45 + (website ? 15 : 0) + (phone ? 15 : 0) + (email ? 20 : 0));
    return [{ id: `osm-${item.id}`, companyName, segment: input.segment, city: input.city, state: input.state, email, phone, website, score, reason: email ? "Contato público disponível e segmento compatível." : "Segmento compatível; complete o contato antes do disparo." }];
  }).sort((a, b) => b.score - a.score).slice(0, input.limit);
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
