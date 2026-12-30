import { todayLocalStr } from "../config/visitStatus";

// Funcoes do kit das listas de decisao do gestor (Correções, 02/12). Os
// componentes ficam em components/common/KitListaGestor e a Ficha em
// hooks/useFichaCliente.

export const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

/** Itens por pagina das listas de Correções. */
export const POR_PAGINA_CORRECOES = 20;

/** Dias inteiros desde um instante (timestamp do banco). */
export const diasDesde = (iso: string): number =>
  Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));

/** Mes atual (YYYY-MM, fuso local). */
export const mesAtualStr = (): string => todayLocalStr().slice(0, 7);

/** Inicio e fim (exclusivo) de um mes YYYY-MM como instantes ISO, para
 * filtrar colunas timestamptz pela meia-noite local. */
export const limitesDoMes = (mes: string): { de: string; ate: string } => {
  const [y, m] = mes.split("-").map(Number);
  return {
    de: new Date(y, m - 1, 1).toISOString(),
    ate: new Date(y, m, 1).toISOString(),
  };
};

/** "dezembro" a partir de YYYY-MM. */
export const nomeDoMes = (mes: string): string =>
  MESES[Number(mes.slice(5, 7)) - 1].toLowerCase();

/** Classe do botao de filtro (pilula). */
export const pilulaFiltro = (ativo: boolean): string =>
  `inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
    ativo
      ? "border-blue-600 bg-blue-600 text-white"
      : "border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-600 dark:text-dark-text-secondary hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
  }`;

/** Pilula de filtro em menu (FiltroMultiplo) na barra de acoes: mesma altura
 * dos botoes de components/common/AcoesLista (30/12). */
export const pilulaMenu = (ativo: boolean): string => `${pilulaFiltro(ativo)} h-8`;

/** Conta itens por cobrador. */
export const contarPorCobrador = <T,>(
  itens: T[],
  cobradorDe: (t: T) => string,
): [string, number][] => {
  const m = new Map<string, number>();
  itens.forEach((t) => m.set(cobradorDe(t), (m.get(cobradorDe(t)) ?? 0) + 1));
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
};
