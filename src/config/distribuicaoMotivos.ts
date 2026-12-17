// Distribuicao da carteira: por que um cliente NAO muda de cobrador na
// simulacao (migration 20261217000002). Fonte unica para a tela.

export interface ItemSimulacao {
  documento: string;
  cliente: string | null;
  loja: string | null;
  atraso: number;
  cobrador_atual: string | null;
  cobrador_destino: string | null;
  acao: string;
  bloqueado_por: string | null;
}

export type MotivoFica =
  | "agendamento_ativo"
  | "acao_recente"
  | "faixa_do_dono"
  | "retido"
  | "acordo_ativo";

/** Por que o cliente nao muda nesta simulacao (null = muda). */
export const motivoFica = (i: ItemSimulacao): MotivoFica | null => {
  if (i.bloqueado_por === "acordo_ativo") return "acordo_ativo";
  if (i.acao === "retido") return "retido";
  if (i.acao === "mantido")
    return i.bloqueado_por === "faixa_do_dono"
      ? "faixa_do_dono"
      : "acao_recente";
  if (i.bloqueado_por === "agendamento_ativo") return "agendamento_ativo";
  return null;
};
