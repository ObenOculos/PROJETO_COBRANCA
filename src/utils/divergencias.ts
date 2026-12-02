import { supabase } from "../lib/supabase";
import { Database } from "../types/database.types";

// Chamadas do item 89 (cancelamento no app x ERP) -- regra na migration
// 20261124000001 e em config/divergencias.ts.

export type LinhaDivergenciaCancelamento =
  Database["public"]["Functions"]["divergencias_cancelamento"]["Returns"][number];

export const mensagemErroDivergencia = (err: unknown): string => {
  const e = err as { code?: string; message?: string } | null;
  if (e?.code === "PGRST202" || e?.code === "42883" || e?.code === "42P01")
    return "O painel de divergências ainda não existe no banco (falta aplicar a migration).";
  return e?.message || "Falha ao falar com o banco.";
};

export async function carregarDivergenciasCancelamento(): Promise<
  LinhaDivergenciaCancelamento[]
> {
  const { data, error } = await supabase.rpc("divergencias_cancelamento");
  if (error) throw error;
  return data ?? [];
}

// Pagamento do app que a loja nao baixou ou baixou menos (02/12, migration
// 20261202000010): gravado pela importacao da SSOtica, sai sozinho quando a
// loja alcanca o app.
export type LinhaDivergenciaPagamento =
  Database["public"]["Functions"]["divergencias_pagamento"]["Returns"][number];

export async function carregarDivergenciasPagamento(): Promise<LinhaDivergenciaPagamento[]> {
  const { data, error } = await supabase.rpc("divergencias_pagamento");
  if (error) throw error;
  return data ?? [];
}

/** Marca o pedido de baixa enviado a loja (so gestor). */
export async function marcarDivergenciaPagamentoEnviada(idParcela: number): Promise<void> {
  const { error } = await supabase.rpc("marcar_divergencia_pagamento_enviada", {
    p_id_parcela: idParcela,
  });
  if (error) throw error;
}

/** O que ainda falta a loja baixar, pelo recebido ATUAL do app (um estorno
 * no app tira a linha na hora, sem esperar a importacao). */
export const faltaBaixarNaLoja = (l: LinhaDivergenciaPagamento): number =>
  Math.max(
    0,
    Math.round((Number(l.recebido_app_atual ?? l.recebido_app) - Number(l.recebido_erp)) * 100) / 100,
  );

/** Estorno rapido: so quando o ultimo pagamento do app na parcela tocou essa
 * parcela so (o estorno parcial nao tem como errar de parcela). */
export const estornoRapido = (l: LinhaDivergenciaPagamento): number => {
  if (!l.pagamento_id || l.pagamento_parcelas !== 1) return 0;
  const v = Math.min(faltaBaixarNaLoja(l), Number(l.pagamento_disponivel) || 0);
  return v >= 0.01 ? Math.round(v * 100) / 100 : 0;
};

export async function reabrirVendaCancelada(
  vendaCanceladaId: number,
  motivo: string,
): Promise<number> {
  const { data, error } = await supabase.rpc("reabrir_venda_cancelada", {
    p_venda_cancelada_id: vendaCanceladaId,
    p_motivo: motivo,
  });
  if (error) throw error;
  return data ?? 0;
}
