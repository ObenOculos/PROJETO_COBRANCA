import { supabase } from "../lib/supabase";
import type { Collection } from "../types";

// ---------------------------------------------------------------------------
// Carteira do cobrador como era no FIM de um dia passado (migration
// 20261208000009, RPC carteira_mudancas_desde). Pedido de 08/12/2026: o mês
// fechado não pode mudar quando a carteira muda (cliente que saiu levava o
// "já pago" do mês e a inadimplência do fim do mês junto).
//
// A RPC devolve só a DIFERENÇA para a carteira de hoje:
//   entraram -> documentos que são dele hoje e não eram no dia (saem da conta)
//   sairam   -> parcelas de quem era dele no dia e saiu (entram na conta),
//               só com vencimento nos 12 meses até o dia.
// As contas continuam as mesmas (filters/resumoEmpresa, filters/inadimplencia);
// muda só o conjunto de títulos.
// ---------------------------------------------------------------------------

export interface MudancasCarteira {
  entraram: Set<string>;
  /** Linhas de BANCO_DADOS (colunas que as contas usam), ainda sem mapear. */
  sairam: Record<string, unknown>[];
}

// Uma busca por cobrador+dia na sessão: o passado não muda ao longo do dia.
const cache = new Map<string, Promise<MudancasCarteira>>();

export const carregarMudancasCarteira = (
  collectorId: string,
  dia: string,
): Promise<MudancasCarteira> => {
  const chave = `${collectorId}|${dia}`;
  let carga = cache.get(chave);
  if (!carga) {
    carga = (async () => {
      const { data, error } = await supabase.rpc("carteira_mudancas_desde", {
        p_dia: dia,
        p_collector: collectorId,
      });
      if (error) {
        cache.delete(chave); // tenta de novo na próxima vez
        throw error;
      }
      const d = (data ?? {}) as {
        entraram?: string[];
        sairam?: Record<string, unknown>[];
      };
      return {
        entraram: new Set(d.entraram ?? []),
        sairam: d.sairam ?? [],
      };
    })();
    cache.set(chave, carga);
  }
  return carga;
};

/** Títulos da carteira no fim de `dia`: os de hoje, menos quem entrou
 * depois, mais quem saiu depois (já mapeados). */
export const titulosNoDia = (
  atuais: Collection[],
  mudancas: MudancasCarteira,
  sairamMapeadas: Collection[],
): Collection[] => [
  ...atuais.filter((c) => !mudancas.entraram.has(c.documento ?? "")),
  ...sairamMapeadas,
];
