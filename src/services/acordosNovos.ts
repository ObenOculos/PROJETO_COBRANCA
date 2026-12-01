import { supabase } from "../lib/supabase";

// Acordos novos feitos por cobradores (01/12/2026): o cobrador manda ao
// financeiro (WhatsApp/Termo) e marca o envio; o gestor acompanha em
// Correcoes > Acordos novos e recebe aviso dos que ainda nao foram enviados.

/** O envio ao financeiro passou a existir em 01/12: acordo mais antigo nao
 * conta como pendente (nunca teve onde marcar). */
export const ACORDO_ENVIO_DESDE = "2026-12-01";

export interface AcordoNovo {
  id: string;
  clienteDocumento: string;
  clienteNome: string | null;
  valorNegociado: number;
  numeroParcelas: number;
  status: string;
  criadoEm: string;
  autorNome: string;
  autorTipo: string;
  enviadoFinanceiroEm: string | null;
}

/** Acordos dos ultimos `dias` feitos por cobrador (nao pelo gestor). */
export const listarAcordosNovos = async (dias = 30): Promise<AcordoNovo[]> => {
  const desde = new Date(Date.now() - dias * 86400000).toISOString();
  const { data, error } = await supabase
    .from("acordos")
    .select(
      "id, client_document, client_name, valor_negociado, numero_parcelas, status, created_at, enviado_financeiro_em, autor:users!acordos_created_by_id_fkey!inner(name, type)",
    )
    .gte("created_at", desde)
    .neq("autor.type", "manager")
    .order("created_at", { ascending: false })
    .order("id");
  if (error) throw error;
  return (data ?? []).map((r) => {
    const autor = (Array.isArray(r.autor) ? r.autor[0] : r.autor) as
      | { name: string | null; type: string | null }
      | null;
    return {
      id: r.id,
      clienteDocumento: r.client_document,
      clienteNome: r.client_name,
      valorNegociado: Number(r.valor_negociado) || 0,
      numeroParcelas: r.numero_parcelas,
      status: r.status,
      criadoEm: r.created_at,
      autorNome: autor?.name ?? "—",
      autorTipo: autor?.type ?? "",
      enviadoFinanceiroEm: r.enviado_financeiro_em,
    };
  });
};

/** Pendente: ativo, feito por cobrador desde o inicio do envio, sem envio. */
export const acordoFaltaEnviar = (a: AcordoNovo): boolean =>
  a.status === "ativo" &&
  !a.enviadoFinanceiroEm &&
  a.criadoEm.slice(0, 10) >= ACORDO_ENVIO_DESDE;

/** Quantos acordos de cobrador ainda nao foram enviados ao financeiro (so
 * conta, nao baixa linhas). */
export const contarAcordosSemEnvio = async (): Promise<number> => {
  const { count, error } = await supabase
    .from("acordos")
    .select("id, autor:users!acordos_created_by_id_fkey!inner(type)", {
      count: "exact",
      head: true,
    })
    .eq("status", "ativo")
    .is("enviado_financeiro_em", null)
    .gte("created_at", ACORDO_ENVIO_DESDE)
    .neq("autor.type", "manager");
  if (error) throw error;
  return count ?? 0;
};
