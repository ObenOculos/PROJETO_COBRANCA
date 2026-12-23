import { supabase } from "../lib/supabase";
import type { LinhaClientes } from "../components/dashboard/ContasReceberClientesModal";
import { useConsultaCache } from "./useInadimplenciaHistorico";

const chaveLista = (l: string[] | null) => (l ? [...l].sort().join(",") : "*");

/** Cheques pre-datados que ainda vao cair, pela data do cheque (item 172).
 * Nao depende do periodo da tela: sao todos daqui para a frente. */
export const useChequesACair = (
  lojas: string[] | null,
  cobradores: string[] | null,
  ativo = true,
) =>
  useConsultaCache<LinhaClientes[]>(
    `contasReceberCheques|${chaveLista(lojas)}|${chaveLista(cobradores)}`,
    async () => {
      const { data, error } = await supabase.rpc("contas_receber_cheques", {
        ...(lojas ? { p_lojas: lojas } : {}),
        ...(cobradores ? { p_cobradores: cobradores } : {}),
      });
      if (error) throw error;
      return (data ?? []) as unknown as LinhaClientes[];
    },
    ativo,
    "Erro ao buscar os cheques a cair:",
  );
