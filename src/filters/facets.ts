// Faceting (filtros dependentes entre si). Para cada dimensao categorica, as
// opcoes disponiveis sao os valores distintos que sobram ao aplicar TODOS os
// filtros ativos EXCETO o da propria dimensao. Omitir a propria dimensao e o que
// permite trocar o valor depois de seleciona-lo (o valor atual e os demais
// compativeis continuam visiveis). Opcoes sem resultado nao aparecem.
//
// Reutiliza o predicado puro clientMatchesFilters (src/filters/predicates) para
// nao duplicar a regra de filtragem no nivel do cliente.
import {
  FilterableClient,
  ClientFilters,
  ClientFilterLookups,
  clientMatchesFilters,
} from "./predicates";

/** Dedup + ordenacao pt-BR, descartando vazios. */
export const distinctSorted = (
  values: (string | null | undefined)[],
): string[] =>
  Array.from(
    new Set(values.filter((v): v is string => Boolean(v && v.trim()))),
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));

/** Quantos itens DISTINTOS (pela chave) tem cada valor -- ex.: clientes por
 * cidade, mesmo com o cliente repetido em varias parcelas (01/12). */
export const contarDistintosPorValor = <T,>(
  itens: T[],
  valor: (item: T) => string | null | undefined,
  chave: (item: T) => string | null | undefined,
): Record<string, number> => {
  const sets = new Map<string, Set<string>>();
  itens.forEach((item) => {
    const v = valor(item);
    const k = chave(item);
    if (!v || !v.trim() || !k) return;
    const s = sets.get(v);
    if (s) s.add(k);
    else sets.set(v, new Set([k]));
  });
  const out: Record<string, number> = {};
  sets.forEach((s, v) => (out[v] = s.size));
  return out;
};

/** Opcoes categoricas disponiveis no nivel do CLIENTE (aba Atribuicao). */
export interface ClientFacets {
  cities: string[];
  /** Clientes por cidade (com os outros filtros aplicados). */
  cityCounts: Record<string, number>;
  neighborhoods: string[];
  stores: string[];
  /** Vendedores do Ciclone presentes (so clientes do Ciclone tem). */
  vendedores: string[];
  /** Clientes por vendedor (com os outros filtros aplicados). */
  vendedorCounts: Record<string, number>;
  /** Values de situacao presentes; inclui o token "empty" (SITUACAO_OPTIONS). */
  situacoes: string[];
}

/**
 * Calcula as opcoes disponiveis de cada dimensao aplicando o conjunto de filtros
 * atual, porem sempre ignorando o filtro da propria dimensao que esta sendo
 * listada (invariante de faceting).
 */
export const computeClientFacets = (
  clients: FilterableClient[],
  filters: ClientFilters,
  lookups: ClientFilterLookups = {},
): ClientFacets => {
  const matching = (omit: keyof ClientFilters): FilterableClient[] =>
    clients.filter((c) =>
      clientMatchesFilters(c, { ...filters, [omit]: undefined }, lookups),
    );

  const situacaoCollections = matching("situacao").flatMap(
    (c) => c.collections,
  );
  const hasEmptySituacao = situacaoCollections.some(
    (col) => !col.situacao || col.situacao.trim() === "",
  );

  const daCidade = matching("city");
  const doVendedor = matching("vendedor");
  return {
    cities: distinctSorted(daCidade.map((c) => c.cidade)),
    cityCounts: contarDistintosPorValor(
      daCidade,
      (c) => c.cidade,
      (c) => c.documento,
    ),
    neighborhoods: distinctSorted(
      matching("neighborhood").map((c) => c.bairro),
    ),
    stores: distinctSorted(
      matching("store").flatMap((c) =>
        c.collections.map((col) => col.nome_da_loja),
      ),
    ),
    vendedores: distinctSorted(doVendedor.map((c) => c.vendedor)),
    vendedorCounts: contarDistintosPorValor(
      doVendedor,
      (c) => c.vendedor,
      (c) => c.documento,
    ),
    situacoes: [
      ...(hasEmptySituacao ? ["empty"] : []),
      ...distinctSorted(situacaoCollections.map((col) => col.situacao)),
    ],
  };
};
