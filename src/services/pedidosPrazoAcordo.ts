import { supabase } from "../lib/supabase";
import { fetchAllRows } from "../utils/fetchAllRows";
import { todayLocalStr } from "../config/visitStatus";
import { avisarPendenciasMudaram } from "./pendenciasCorrecoes";

// Prazo do acordo (21/12/2026, migration 20261221000005): o limite do
// cobrador e de PRAZO em meses (configuracao do gestor, hoje 12), nao de
// quantidade de parcelas. Passou disso, ele pede a liberacao ao gestor --
// mesmo molde da liberacao de desconto do acordo (pedidosDesconto.ts):
// aprovado vale 3 dias e um acordo; o criar_acordo confere e liga.

export interface PedidoPrazoAcordo {
  id: string;
  decisao: "aprovado" | "recusado" | null;
  meses_pedido: number;
  meses_aprovado: number | null;
  valido_ate: string | null; // YYYY-MM-DD
  resposta: string | null;
  usado: boolean;
  created_at: string;
}

/** Linha da tabela para o gestor. */
export interface PedidoPrazoGestor {
  id: string;
  documento: string;
  cliente: string | null;
  meses_pedido: number;
  ultima_parcela: string;
  numero_parcelas: number;
  valor_negociado: number;
  motivo: string;
  solicitado_por_id: string;
  created_at: string;
  decisao: "aprovado" | "recusado" | null;
  meses_aprovado: number | null;
  valido_ate: string | null;
  resposta: string | null;
  decidido_por_id: string | null;
  decidido_em: string | null;
}

/** Decisao do gestor sobre um pedido do cobrador (para o sino dele). */
export interface DecisaoPrazoMinha {
  id: string;
  documento: string;
  cliente: string | null;
  decisao: "aprovado" | "recusado";
  meses_aprovado: number | null;
  valido_ate: string | null;
  resposta: string | null;
  decidido_em: string;
}

const mensagem = (e: { message?: string } | null, padrao: string): string =>
  e?.message || padrao;
const num = (v: unknown): number => Number(v) || 0;

/** Meses liberados que ainda podem ser usados hoje -- ou null. */
export const prazoLiberadoVigente = (
  p: PedidoPrazoAcordo | null,
): number | null => {
  if (!p || p.decisao !== "aprovado" || p.usado) return null;
  if (!p.valido_ate || p.valido_ate < todayLocalStr()) return null;
  return p.meses_aprovado;
};

export const buscarPedidoPrazoAcordo = async (
  documento: string,
): Promise<PedidoPrazoAcordo | null> => {
  const { data, error } = await supabase.rpc("pedido_prazo_acordo_atual", {
    p_documento: documento,
  });
  if (error) {
    throw new Error(mensagem(error, "Falha ao carregar a liberação de prazo."));
  }
  if (!data) return null;
  const r = data as Record<string, unknown>;
  return {
    id: String(r.id),
    decisao: (r.decisao as PedidoPrazoAcordo["decisao"]) ?? null,
    meses_pedido: num(r.meses_pedido),
    meses_aprovado: r.meses_aprovado == null ? null : num(r.meses_aprovado),
    valido_ate: (r.valido_ate as string | null) ?? null,
    resposta: (r.resposta as string | null) ?? null,
    usado: Boolean(r.usado),
    created_at: String(r.created_at),
  };
};

export const pedirPrazoAcordo = async (p: {
  documento: string;
  meses: number;
  ultimaParcela: string;
  numeroParcelas: number;
  valorNegociado: number;
  motivo: string;
}): Promise<string> => {
  const { data, error } = await supabase.rpc("pedir_prazo_acordo", {
    p_documento: p.documento,
    p_meses: p.meses,
    p_ultima_parcela: p.ultimaParcela,
    p_numero_parcelas: p.numeroParcelas,
    p_valor_negociado: Math.round(p.valorNegociado * 100) / 100,
    p_motivo: p.motivo.trim(),
  });
  if (error) throw new Error(mensagem(error, "Falha ao enviar o pedido."));
  avisarPendenciasMudaram();
  return data as string;
};

export const decidirPedidoPrazo = async (p: {
  id: string;
  aprovar: boolean;
  mesesAprovado?: number;
  resposta?: string;
}): Promise<{ decisao: string; meses?: number; valido_ate?: string }> => {
  const { data, error } = await supabase.rpc("decidir_pedido_prazo_acordo", {
    p_id: p.id,
    p_aprovar: p.aprovar,
    p_meses_aprovado: p.aprovar ? p.mesesAprovado : undefined,
    p_resposta: p.resposta?.trim() || undefined,
  });
  if (error) throw new Error(mensagem(error, "Falha ao registrar a decisão."));
  avisarPendenciasMudaram();
  return data as { decisao: string; meses?: number; valido_ate?: string };
};

/** Gestor: pedidos em aberto + decididos desde `desde` (ISO) e, com `ate`,
 * antes dele (mesmo recorte de listarPedidosDescontoGestor). */
export const listarPedidosPrazoGestor = async (
  desde: string,
  ate?: string,
): Promise<PedidoPrazoGestor[]> => {
  const linhas = await fetchAllRows<PedidoPrazoGestor>((from, to) =>
    supabase
      .from("pedidos_prazo_acordo")
      .select("*")
      .or(
        ate
          ? `decisao.is.null,and(decidido_em.gte.${desde},decidido_em.lt.${ate})`
          : `decisao.is.null,decidido_em.gte.${desde}`,
      )
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to)
      .returns<PedidoPrazoGestor[]>(),
  );
  return linhas.map((r) => ({
    ...r,
    meses_pedido: num(r.meses_pedido),
    numero_parcelas: num(r.numero_parcelas),
    valor_negociado: num(r.valor_negociado),
    meses_aprovado: r.meses_aprovado == null ? null : num(r.meses_aprovado),
  }));
};

/** Pedidos do usuario logado decididos desde `desde` (ISO). */
export const listarMinhasDecisoesPrazo = async (
  userId: string,
  desde: string,
): Promise<DecisaoPrazoMinha[]> => {
  const { data, error } = await supabase
    .from("pedidos_prazo_acordo")
    .select(
      "id, documento, cliente, decisao, meses_aprovado, valido_ate, resposta, decidido_em",
    )
    .eq("solicitado_por_id", userId)
    .gte("decidido_em", desde)
    .order("decidido_em", { ascending: false })
    .order("id")
    .limit(50);
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...r,
    decisao: r.decisao as DecisaoPrazoMinha["decisao"],
    meses_aprovado: r.meses_aprovado == null ? null : num(r.meses_aprovado),
    decidido_em: r.decidido_em as string,
  }));
};
