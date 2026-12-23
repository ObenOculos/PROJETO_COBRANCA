import { supabase } from "../lib/supabase";
import { useConsultaCache } from "./useInadimplenciaHistorico";
import type { ColunaClientes } from "../components/dashboard/ContasReceberClientesModal";

const chaveLista = (l: string[] | null) => (l ? [...l].sort().join(",") : "*");

/** Juros pagos por cliente e dia (RPC contas_receber_juros). Fora do valor
 * recebido: e so informacao. */
export interface LinhaJuros {
  documento: string;
  cliente: string | null;
  loja: string;
  empresa?: number | null;
  razao_social?: string | null;
  codigo?: string | null;
  cobrador: string;
  dia: string;
  juros: number;
}

export const useJurosPagos = (
  coluna: ColunaClientes,
  de: string,
  ate: string,
  lojas: string[] | null,
  cobradores: string[] | null,
  ativo = true,
) =>
  useConsultaCache<LinhaJuros[]>(
    `contasReceberJuros|${coluna}|${de}|${ate}|${chaveLista(lojas)}|${chaveLista(cobradores)}`,
    async () => {
      const { data, error } = await supabase.rpc("contas_receber_juros", {
        p_de: de,
        p_ate: ate,
        p_coluna: coluna,
        ...(lojas ? { p_lojas: lojas } : {}),
        ...(cobradores ? { p_cobradores: cobradores } : {}),
      });
      if (error) throw error;
      return (data ?? []) as unknown as LinhaJuros[];
    },
    ativo && !!de && !!ate && de <= ate,
    "Erro ao buscar os juros pagos:",
  );
