// Recebido do mes x mes anterior (22/12, pedido do gestor): dia a dia e por
// loja, sempre ate o mesmo corte. Parte da mesma base e da mesma regra do
// card Recebido (pagamentosDaParcela = recebidoNoPeriodo por data), entao o
// total do mes bate com o card.
//
// Dois jeitos de parear os dias:
//   data -> dia 21 com dia 21 (o total ate o corte e o que se espera ler);
//   util -> 15o dia util com 15o dia util (tira o efeito de fim de semana e
//           feriado; o que entra em dia nao util soma no dia util seguinte).

import { Collection } from "../types";
import { pagamentosDaParcela } from "./clientStatus";
import { LOJA_CICLONE } from "./encargos";
import { addDiasStr, fimDoMes } from "./periodo";
import { ehFeriado } from "../config/feriados";

export type GrupoLojas = "tudo" | "focco" | "oticas";
export type Pareamento = "data" | "util";

/** loja -> dia (YYYY-MM-DD) -> valor que entrou. */
export type EntradasPorLoja = Map<string, Map<string, number>>;

export const entradasPorLojaDia = (
  titulos: Collection[],
  de: string,
  ate: string,
): EntradasPorLoja => {
  const m: EntradasPorLoja = new Map();
  titulos.forEach((c) => {
    if (!((c.valor_recebido || 0) > 0)) return;
    const loja = (c.nome_da_loja || "").trim() || "Sem loja";
    pagamentosDaParcela(c).forEach(({ data, valor }) => {
      if (data < de || data > ate) return;
      const dias = m.get(loja) ?? new Map<string, number>();
      dias.set(data, (dias.get(data) ?? 0) + valor);
      m.set(loja, dias);
    });
  });
  return m;
};

export const noGrupo = (loja: string, grupo: GrupoLojas): boolean =>
  grupo === "tudo" || (loja === LOJA_CICLONE) === (grupo === "focco");

const diaDaSemana = (dia: string): number => {
  const [y, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

export const ehDiaUtil = (dia: string): boolean => {
  const s = diaDaSemana(dia);
  return s !== 0 && s !== 6 && !ehFeriado(dia);
};

const diasDe = (de: string, ate: string): string[] => {
  const l: string[] = [];
  for (let d = de; d <= ate; d = addDiasStr(d, 1)) l.push(d);
  return l;
};

/** Um passo da comparacao: um dia, ou um dia util com os nao uteis antes
 * dele (o ultimo passo do mes leva tambem os nao uteis do fim). */
interface Passo {
  de: string;
  ate: string;
  /** Dia que aparece na tela. */
  dia: string;
}

const passosDoMes = (ym: string, modo: Pareamento): Passo[] => {
  const dias = diasDe(`${ym}-01`, fimDoMes(`${ym}-01`));
  if (modo === "data") return dias.map((d) => ({ de: d, ate: d, dia: d }));
  const passos: Passo[] = [];
  let inicio: string | null = null;
  dias.forEach((d) => {
    inicio = inicio ?? d;
    if (!ehDiaUtil(d)) return;
    passos.push({ de: inicio, ate: d, dia: d });
    inicio = null;
  });
  if (inicio && passos.length > 0)
    passos[passos.length - 1].ate = dias[dias.length - 1];
  return passos;
};

export interface CelulaDia {
  dia: string;
  valor: number;
  acumulado: number;
}

export interface LinhaComparada {
  ordem: number;
  /** null = o mes nao tem esse dia. */
  anterior: CelulaDia | null;
  /** null = depois do corte (ainda nao aconteceu) ou o mes nao tem o dia. */
  atual: CelulaDia | null;
}

export interface LojaComparada {
  loja: string;
  anterior: number;
  atual: number;
  anteriorMes: number;
}

export interface RecebidoComparado {
  linhas: LinhaComparada[];
  /** Quantas linhas estao dentro do corte. */
  linhasNoCorte: number;
  atual: number;
  /** Mes anterior ate o mesmo ponto. */
  anterior: number;
  anteriorMes: number;
  /** Ultimo dia do mes anterior que entrou na comparacao. */
  corteAnterior: string;
  porLoja: LojaComparada[];
}

export const compararRecebido = (
  entradas: EntradasPorLoja,
  grupo: GrupoLojas,
  mesAtual: string,
  mesAnterior: string,
  corte: string,
  modo: Pareamento,
): RecebidoComparado => {
  const lojas = [...entradas.keys()].filter((l) => noGrupo(l, grupo));
  const soma = (ls: string[], de: string, ate: string): number =>
    ls.reduce((s, l) => {
      entradas.get(l)?.forEach((v, d) => {
        if (d >= de && d <= ate) s += v;
      });
      return s;
    }, 0);

  const pAtual = passosDoMes(mesAtual, modo);
  const pAnt = passosDoMes(mesAnterior, modo);
  const fimAtual = fimDoMes(`${mesAtual}-01`);
  const fimAnt = fimDoMes(`${mesAnterior}-01`);
  const mesInteiro = corte >= fimAtual;

  // Mes ja fechado compara mes inteiro com mes inteiro, mesmo que um tenha
  // mais dias. Senao, para no passo do corte (dia nao util fica no passo do
  // dia util seguinte, com o que ja entrou).
  const nAtual = mesInteiro
    ? pAtual.length
    : Math.max(1, pAtual.filter((p) => p.de <= corte).length);
  // Corte no meio de um passo (fim de semana, modo util): o mes anterior
  // para no ultimo passo COMPLETO, senao levaria um dia util a mais.
  const completo = mesInteiro || (pAtual[nAtual - 1]?.ate ?? "") <= corte;
  const nAnt = mesInteiro
    ? pAnt.length
    : Math.min(pAnt.length, completo ? nAtual : nAtual - 1);
  const corteAnterior = mesInteiro
    ? fimAnt
    : nAnt > 0
      ? pAnt[nAnt - 1].ate
      : `${mesAnterior}-01`;
  const corteEfetivo = corte > fimAtual ? fimAtual : corte;

  const celulas = (passos: Passo[], limite: string): (CelulaDia | null)[] => {
    let acumulado = 0;
    return passos.map((p) => {
      if (p.de > limite) return null;
      const valor = soma(lojas, p.de, p.ate < limite ? p.ate : limite);
      acumulado += valor;
      return { dia: p.dia, valor, acumulado };
    });
  };
  const cAtual = celulas(pAtual, corteEfetivo);
  const cAnt = celulas(pAnt, fimAnt);
  const linhas = Array.from(
    { length: Math.max(cAtual.length, cAnt.length) },
    (_, i): LinhaComparada => ({
      ordem: i + 1,
      anterior: cAnt[i] ?? null,
      atual: cAtual[i] ?? null,
    }),
  );

  const iniAnt = `${mesAnterior}-01`;
  const ateAnt = nAnt > 0 ? corteAnterior : addDiasStr(iniAnt, -1);
  return {
    linhas,
    linhasNoCorte: mesInteiro ? linhas.length : nAtual,
    atual: soma(lojas, `${mesAtual}-01`, corteEfetivo),
    anterior: soma(lojas, iniAnt, ateAnt),
    anteriorMes: soma(lojas, iniAnt, fimAnt),
    corteAnterior,
    porLoja: lojas
      .map((loja) => ({
        loja,
        anterior: soma([loja], iniAnt, ateAnt),
        atual: soma([loja], `${mesAtual}-01`, corteEfetivo),
        anteriorMes: soma([loja], iniAnt, fimAnt),
      }))
      .filter((l) => l.atual > 0 || l.anteriorMes > 0)
      .sort((a, b) => b.atual - a.atual),
  };
};

/** Ultimo dia com entrada de cada fonte, quando ja passou algum dia util
 * inteiro sem NENHUMA entrada ate o corte: sinal de carga atrasada. So pega
 * a falta total -- pagamento lancado no app no dia esconde o atraso. */
export const fontesAtrasadas = (
  entradas: EntradasPorLoja,
  grupo: GrupoLojas,
  corte: string,
): { grupo: "focco" | "oticas"; ultimo: string }[] =>
  (["focco", "oticas"] as const).flatMap((g) => {
    if (grupo !== "tudo" && grupo !== g) return [];
    let ultimo = "";
    entradas.forEach((dias, loja) => {
      if (!noGrupo(loja, g)) return;
      dias.forEach((v, d) => {
        if (v > 0 && d <= corte && d > ultimo) ultimo = d;
      });
    });
    if (!ultimo) return [];
    const parados = diasDe(addDiasStr(ultimo, 1), corte).filter(ehDiaUtil);
    return parados.length > 0 ? [{ grupo: g, ultimo }] : [];
  });
