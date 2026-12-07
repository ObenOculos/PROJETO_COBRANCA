// Distancia entre cidades (07/12/2026): coordenadas da sede de cada municipio
// (IBGE, src/data/municipiosCoord.ts). Usada nas Datas Programadas para nao
// pôr no mesmo dia cidades longe uma da outra.

export type Coord = [number, number];

/** Duas cidades a mais que isto nao entram no mesmo dia (regra do gestor). */
export const LIMITE_KM_MESMO_DIA = 60;
/** Opcoes do painel de Datas Programadas (07/12): limite e tolerancia. */
export const OPCOES_LIMITE_KM = [40, 60, 80, 100];
export const OPCOES_TOLERANCIA_KM = [0, 10, 20, 30];

/** Mesmo formato da chave do arquivo: sem acento, minusculas, so letras/numeros. */
export const chaveMunicipio = (nome: string) =>
  nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Nomes antigos ou grafados diferente na carteira -> nome do IBGE. */
const APELIDOS: Record<string, string> = {
  itapage: "itapaje",
  jequirica: "jiquirica",
  "cachoeira de piria": "cachoeira do piria",
};

/** Indice nome -> [UF, coord][] para achar cidade sem UF. */
export const indexarMunicipios = (coords: Record<string, Coord>) => {
  const porNome = new Map<string, { uf: string; c: Coord }[]>();
  Object.entries(coords).forEach(([k, c]) => {
    const [uf, nome] = k.split("|");
    if (!porNome.has(nome)) porNome.set(nome, []);
    porNome.get(nome)!.push({ uf, c });
  });
  return { coords, porNome };
};
export type IndiceMunicipios = ReturnType<typeof indexarMunicipios>;

/**
 * Coordenada da cidade. Com UF, exata; sem UF (ou UF errada), aceita o nome
 * se for unico ou se estiver numa das UFs preferidas (as da carteira).
 */
export const localizarCidade = (
  idx: IndiceMunicipios,
  cidade: string,
  uf?: string | null,
  ufsPreferidas: string[] = [],
): Coord | null => {
  let nome = chaveMunicipio(cidade);
  nome = APELIDOS[nome] ?? nome;
  const sigla = (uf || "").toUpperCase().trim();
  if (sigla && idx.coords[`${sigla}|${nome}`]) return idx.coords[`${sigla}|${nome}`];
  const hits = idx.porNome.get(nome) ?? [];
  if (hits.length === 1) return hits[0].c;
  const pref = hits.find((h) => ufsPreferidas.includes(h.uf));
  return pref?.c ?? null;
};

/** Distancia em linha reta (km). */
export const kmEntre = (a: Coord, b: Coord) => {
  const R = 6371;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
