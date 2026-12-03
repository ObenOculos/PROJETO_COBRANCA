// Ritmo da meta do mes (03/12, pedido do usuario: "voce precisa fazer X por
// dia para bater a meta e seu ritmo atual esta ruim/regular/bom").
//
// Decisoes do usuario (03/12):
//  * Dia util = segunda a sexta (feriado ainda nao e descontado).
//  * Projecao pela media do MES ate hoje (nao a dos ultimos 7 dias).
//  * Faixas "o que for mais adequado": compara a projecao com a meta --
//    bom >= 100%, regular >= 85%, ruim abaixo disso.
//
// Datas sempre YYYY-MM-DD; contas so com getters UTC sobre a string (sem
// new Date("YYYY-MM-DD") -- ver CLAUDE.md).

import { addDiasStr, fimDoMes, inicioDoMes } from "./periodo";

export type StatusRitmo = "batida" | "bom" | "regular" | "ruim";

/** Faixa minima da projecao (em fracao da meta) para cada status. */
export const RITMO_BOM = 1;
export const RITMO_REGULAR = 0.85;

const diaDaSemana = (dia: string): number => {
  const [y, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** Dias uteis (seg a sex) de `de` a `ate`, contando os dois. */
export const diasUteis = (de: string, ate: string): number => {
  let n = 0;
  for (let d = de; d <= ate; d = addDiasStr(d, 1)) {
    const s = diaDaSemana(d);
    if (s !== 0 && s !== 6) n++;
  }
  return n;
};

export interface RitmoMeta {
  meta: number;
  recebido: number;
  falta: number;
  /** Dias uteis do mes inteiro. */
  uteisMes: number;
  /** Dias uteis do dia 1 ate hoje (hoje conta: o dia ja esta em curso). */
  uteisPassados: number;
  /** Dias uteis de hoje ate o fim do mes (hoje conta: ainda da tempo). */
  uteisRestantes: number;
  /** Media recebida por dia util ate agora. */
  porDia: number;
  /** Quanto precisa receber por dia util daqui ate o fim do mes. */
  precisaPorDia: number;
  /** Meta do dia (03/12): o que faltava ate ONTEM / dias uteis que restam
   * contando hoje -- fica fixa o dia todo (nao cai a cada pagamento).
   * 0 em sabado/domingo. */
  metaHoje: number;
  /** Recebido so hoje. */
  recebidoHoje: number;
  /** Nesse ritmo, quanto fecha o mes (media x dias uteis do mes). */
  projecao: number;
  status: StatusRitmo;
}

/** Ritmo do mes de `hoje`. null sem meta (meta <= 0). `recebido` = mes
 * ate agora (inclui hoje); `recebidoHoje` = so hoje. */
export const ritmoDaMeta = (
  meta: number,
  recebido: number,
  hoje: string,
  recebidoHoje = 0,
): RitmoMeta | null => {
  if (!(meta > 0)) return null;
  const ini = inicioDoMes(hoje);
  const fim = fimDoMes(hoje);
  const uteisMes = diasUteis(ini, fim);
  const uteisPassados = Math.max(1, diasUteis(ini, hoje));
  const uteisRestantes = diasUteis(hoje, fim);
  const falta = Math.max(0, meta - recebido);
  const porDia = recebido / uteisPassados;
  const precisaPorDia = uteisRestantes > 0 ? falta / uteisRestantes : falta;
  const hojeUtil = diasUteis(hoje, hoje) === 1;
  const faltavaAteOntem = Math.max(0, meta - (recebido - recebidoHoje));
  const metaHoje =
    hojeUtil && uteisRestantes > 0 ? faltavaAteOntem / uteisRestantes : 0;
  const projecao = Math.max(recebido, porDia * uteisMes);
  const fracao = projecao / meta;
  const status: StatusRitmo =
    falta <= 0
      ? "batida"
      : fracao >= RITMO_BOM
        ? "bom"
        : fracao >= RITMO_REGULAR
          ? "regular"
          : "ruim";
  return {
    meta,
    recebido,
    falta,
    uteisMes,
    uteisPassados,
    uteisRestantes,
    porDia,
    precisaPorDia,
    metaHoje,
    recebidoHoje,
    projecao,
    status,
  };
};
