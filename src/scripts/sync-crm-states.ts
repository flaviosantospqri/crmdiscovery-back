import { pool } from "../db/pool.js";

type IbgeMunicipality = { nome: string; microrregiao?: { mesorregiao?: { UF?: { sigla?: string } } } };

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR");
}
function cityKey(value: string) {
  return normalize(value.split("/")[0]);
}

async function loadStatesByCity() {
  const response = await fetch("https://servicodados.ibge.gov.br/api/v1/localidades/municipios");
  if (!response.ok) throw Error("Não foi possível consultar localidades do IBGE.");
  const municipalities = await response.json() as IbgeMunicipality[];
  return new Map(municipalities.map((item) => [normalize(item.nome), item.microrregiao?.mesorregiao?.UF?.sigla || ""]));
}

async function main() {
  const statesByCity = await loadStatesByCity();
  const { rows } = await pool.query("SELECT id, city FROM leads WHERE COALESCE(city, '') <> '' AND COALESCE(state, '') = ''");
  let updated = 0;
  for (const lead of rows) {
    const state = statesByCity.get(cityKey(lead.city));
    if (!state) continue;
    await pool.query("UPDATE leads SET state=$2 WHERE id=$1", [lead.id, state]);
    updated++;
  }
  console.log(JSON.stringify({ inspected: rows.length, updated }));
}

main().finally(() => pool.end());
