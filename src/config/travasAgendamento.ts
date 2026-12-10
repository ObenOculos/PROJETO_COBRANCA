import { todayLocalStr } from "./visitStatus";

// "Liberar ate uma data" (10/12/2026): por um periodo, o gestor solta as duas
// travas que mandam o cobrador pedir autorizacao -- Datas Programadas e limite
// de 3 remarcacoes. O limite de 60 dias continua. Espelho em SQL:
// travas_agendamento_liberadas (migration 20261210000001). Mudou aqui, mude la.

/** Maximo de dias a frente para a liberacao (mesmo numero na RPC
 * definir_configuracao_sistema). */
export const MAX_DIAS_LIBERACAO = 180;

/** A liberacao ainda vale hoje (o ultimo dia conta). */
export const liberacaoVigente = (liberadaAte: string | null): boolean =>
  !!liberadaAte && todayLocalStr() <= liberadaAte;

/** Vale a data da VISITA: visita depois do prazo segue as travas normais,
 * mesmo marcada durante a liberacao. Datas em YYYY-MM-DD. */
export const travasLiberadasPara = (
  dataVisita: string,
  liberadaAte: string | null,
): boolean =>
  liberacaoVigente(liberadaAte) &&
  !!dataVisita &&
  dataVisita <= (liberadaAte as string);
