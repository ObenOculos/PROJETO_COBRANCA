// Capacidade de atendimento do cobrador (Resumo Geral > Por cobrador,
// 2026-12-11). Pergunta do gestor: "quantos clientes este cobrador da conta
// de atender? A carteira dele cabe nisso?".
//
// Regra: clientes DIFERENTES que ele atendeu na janela (mesma contagem do
// "Clientes acionados" -- RPC atendimentos_periodo), levados ao ritmo de um
// mes (x 30 / dias da janela). Esse ritmo e a carteira sugerida: quantos
// clientes ele consegue atender ao menos uma vez por mes. Comparado com a
// carteira atual (clientes que ainda devem).
//
// Datas sempre YYYY-MM-DD no fuso local (ver CLAUDE.md).

import { addDiasStr } from "./periodo";
import type { TomPilula } from "../components/common/pilulaEstilo";

export type JanelaCapacidade =
  | "30d"
  | "15d"
  | "7d"
  | "2s"
  | "3s"
  | "4s"
  | "intervalo";

/** Atalhos da janela. "1 semana" nao entra: e o mesmo que "7 dias". */
export const JANELAS_CAPACIDADE: {
  key: Exclude<JanelaCapacidade, "intervalo">;
  label: string;
  dias: number;
}[] = [
  { key: "30d", label: "30 dias", dias: 30 },
  { key: "15d", label: "15 dias", dias: 15 },
  { key: "7d", label: "7 dias", dias: 7 },
  { key: "2s", label: "2 semanas", dias: 14 },
  { key: "3s", label: "3 semanas", dias: 21 },
  { key: "4s", label: "4 semanas", dias: 28 },
];

export const JANELA_CAPACIDADE_PADRAO: JanelaCapacidade = "30d";

/** Dias de um mes para o ritmo (30, nao o mes do calendario: o numero nao
 * pode mudar so porque o mes tem 28 ou 31 dias). */
const DIAS_MES = 30;

/** Quantos dias tem [de, ate], contando os dois. */
export const diasNoIntervalo = (de: string, ate: string): number => {
  const [y1, m1, d1] = de.split("-").map(Number);
  const [y2, m2, d2] = ate.split("-").map(Number);
  return (
    Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000) +
    1
  );
};

/** Intervalo [de, ate] da janela: os ultimos N dias contando hoje (como os
 * atalhos "7 dias"/"15 dias" do filtro de periodo). */
export const intervaloDaJanela = (
  janela: JanelaCapacidade,
  hoje: string,
  intervalo: { de: string; ate: string },
): { de: string; ate: string; dias: number } => {
  if (janela === "intervalo") {
    return {
      de: intervalo.de,
      ate: intervalo.ate,
      dias: Math.max(1, diasNoIntervalo(intervalo.de, intervalo.ate)),
    };
  }
  const dias = JANELAS_CAPACIDADE.find((j) => j.key === janela)?.dias ?? 30;
  return { de: addDiasStr(hoje, -(dias - 1)), ate: hoje, dias };
};

export interface Capacidade {
  /** Carteira sugerida: clientes que ele atende por mes, no ritmo medido. */
  porMes: number;
  /** porMes / carteira (0..1+); null sem carteira. */
  cobertura: number | null;
  /** Clientes da carteira que ficam sem atendimento no mes. */
  foraDoAlcance: number;
  /** Verde: a carteira cabe. Ambar: ate 1,5x a capacidade. Vermelho: mais. */
  tom: TomPilula;
}

export const capacidadeAtendimento = (
  clientesAtendidos: number,
  dias: number,
  carteira: number,
): Capacidade => {
  const porMes = Math.round((clientesAtendidos * DIAS_MES) / Math.max(1, dias));
  if (carteira <= 0) {
    return { porMes, cobertura: null, foraDoAlcance: 0, tom: "gray" };
  }
  const cobertura = porMes / carteira;
  const tom: TomPilula =
    porMes >= carteira ? "green" : carteira <= porMes * 1.5 ? "amber" : "red";
  return {
    porMes,
    cobertura,
    foraDoAlcance: Math.max(0, carteira - porMes),
    tom,
  };
};
