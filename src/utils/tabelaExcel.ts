import { todayLocalStr } from "../config/visitStatus";
import { round2 } from "../filters/clientStatus";
import { baixarArquivo } from "./baixarArquivo";
import { AbaPlanilha, Celula, EstiloCelula, gerarXlsx } from "./planilhaXlsx";

// Aba de Excel a partir de uma lista e das colunas (30/12): titulo, cabecalho
// com filtro, linhas e total. Usada pelas listas de Correções.

export interface Coluna<T> {
  titulo: string;
  largura: number;
  lado?: "direita" | "meio";
  valor: (i: T) => Celula;
  /** Soma na linha de total. */
  soma?: (i: T) => number;
}

export const cel = (
  v: string | number | null,
  e: EstiloCelula = "texto",
): Celula => ({ v, e });

/** Instante do banco (ou YYYY-MM-DD) -> dia local. */
export const dia = (iso: string | null): Celula =>
  cel(
    !iso ? null : iso.length <= 10 ? iso : todayLocalStr(new Date(iso)),
    "data",
  );

export const texto = <T>(
  titulo: string,
  largura: number,
  valor: (i: T) => string | null,
  e: EstiloCelula = "texto",
): Coluna<T> => ({ titulo, largura, valor: (i) => cel(valor(i), e) });

export const data = <T>(
  titulo: string,
  valor: (i: T) => string | null,
): Coluna<T> => ({
  titulo,
  largura: Math.max(14, titulo.length + 4),
  lado: "meio",
  valor: (i) => dia(valor(i)),
});

export const inteiro = <T>(
  titulo: string,
  valor: (i: T) => number | null,
): Coluna<T> => ({
  titulo,
  largura: Math.max(12, titulo.length + 5),
  lado: "meio",
  valor: (i) => cel(valor(i), "inteiro"),
});

export const dinheiro = <T>(
  titulo: string,
  valor: (i: T) => number,
  e: EstiloCelula = "moeda",
): Coluna<T> => ({
  titulo,
  largura: Math.max(18, titulo.length + 5),
  lado: "direita",
  valor: (i) => cel(round2(valor(i)), e),
  soma: valor,
});

export const abaTabela = <T>(
  nome: string,
  titulo: string,
  tela: string,
  colunas: Coluna<T>[],
  itens: T[],
): AbaPlanilha => ({
  nome,
  larguras: colunas.map((c) => c.largura),
  cabecalho: 4,
  fimTabela: 4 + itens.length,
  linhas: [
    [cel(titulo, "titulo")],
    [
      cel(
        `${tela}  ·  ${itens.length} ${itens.length === 1 ? "item" : "itens"}  ·  Gerado em ${new Date().toLocaleString(
          "pt-BR",
          { dateStyle: "short", timeStyle: "short" },
        )}`,
        "subtitulo",
      ),
    ],
    [],
    colunas.map((c) =>
      cel(
        c.titulo,
        c.lado === "direita"
          ? "cabecalhoDireita"
          : c.lado === "meio"
            ? "cabecalhoMeio"
            : "cabecalho",
      ),
    ),
    ...itens.map((i) => colunas.map((c) => c.valor(i))),
    colunas.map((c, n) => {
      const soma = c.soma;
      return soma
        ? cel(round2(itens.reduce((s, i) => s + soma(i), 0)), "totalMoeda")
        : cel(n === 0 ? "Total" : null, "total");
    }),
  ],
});

/** Baixa as abas; sem nenhuma nao faz nada (planilha vazia nao abre). */
export const baixarExcel = (abas: AbaPlanilha[], nome: string): void => {
  if (!abas.length) return;
  baixarArquivo(
    gerarXlsx(abas),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    `${nome}_${todayLocalStr()}.xlsx`,
  );
};
