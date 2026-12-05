import { supabase } from "../lib/supabase";
import { useConsultaCache } from "./useInadimplenciaHistorico";
import { LinhaMetasCobranca } from "../filters/metasCobranca";

// Metas contra a inadimplencia (RPC metas_cobranca_mes, migration
// 20261205000001) com o cache de tela. As contas ficam em
// filters/metasCobranca -- aqui so a busca.

/**
 * Linhas do mes (`mes` = YYYY-MM). `collectorId` null = todos (so gestor);
 * o cobrador recebe os proprios numeros + a linha da equipe. `versao` muda
 * quando o app grava um pagamento (refaz a consulta).
 */
export function useMetasCobranca(
  mes: string,
  collectorId: string | null,
  versao = 0,
  ativo = true,
): { dados: LinhaMetasCobranca[] | null; erro: boolean } {
  return useConsultaCache(
    `metasCobranca|${mes}|${collectorId ?? "*"}|${versao}`,
    async () => {
      const { data, error } = await supabase.rpc("metas_cobranca_mes", {
        p_mes: `${mes}-01`,
        ...(collectorId ? { p_collector: collectorId } : {}),
      });
      if (error) throw error;
      return (data ?? []) as LinhaMetasCobranca[];
    },
    ativo && !!mes,
    "Erro ao buscar as metas de cobrança:",
  );
}
