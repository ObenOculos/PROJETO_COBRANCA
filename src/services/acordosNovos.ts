import { supabase } from "../lib/supabase";
import { ERP_LABEL } from "../config/divergencias";
import { IdentificacaoCliente } from "../utils/clienteNome";
import { formatCurrency, formatDate } from "../utils/formatters";

// Acordos no caminho app -> financeiro -> sistema da loja (01/12 e 29/12/2026).
// A situacao vem pronta do banco (acordos_lancamento_lista), que usa a mesma
// conferencia do detalhe do acordo: aqui ninguem decide se "bate".

export type SituacaoAcordo =
  | "falta_enviar"
  | "falta_lancar"
  | "diferente"
  | "lancado"
  | "sem_conferencia";

export interface AcordoNovo {
  id: string;
  clienteDocumento: string;
  clienteNome: string | null;
  valorNegociado: number;
  numeroParcelas: number;
  status: string;
  criadoEm: string;
  autorId: string | null;
  autorNome: string;
  autorTipo: string;
  enviadoFinanceiroEm: string | null;
  /** Sistemas do acordo ("ciclone", "ssotica") e os que ainda faltam. */
  sistemas: string[];
  sistemasFaltando: string[];
  situacao: SituacaoAcordo;
  /** Data do lancamento no sistema da loja (YYYY-MM-DD). */
  lancadoEm: string | null;
  divergencias: string[];
  parcelas: { numero: number; valor: number; vencimento: string }[];
}

/** Acordos ativos e os encerrados criados nos ultimos 30 dias. */
export const listarAcordosNovos = async (): Promise<AcordoNovo[]> => {
  const { data, error } = await supabase.rpc("acordos_lancamento_lista");
  if (error) throw error;
  return (data ?? []).map((r) => ({
    id: r.acordo_id,
    clienteDocumento: r.client_document,
    clienteNome: r.client_name,
    valorNegociado: Number(r.valor_negociado) || 0,
    numeroParcelas: r.numero_parcelas,
    status: r.status,
    criadoEm: r.criado_em,
    autorId: r.autor_id,
    autorNome: r.autor_nome ?? "—",
    autorTipo: r.autor_tipo ?? "",
    enviadoFinanceiroEm: r.enviado_financeiro_em,
    sistemas: r.sistemas ?? [],
    sistemasFaltando: r.sistemas_faltando ?? [],
    situacao: r.situacao as SituacaoAcordo,
    lancadoEm: r.lancado_em,
    divergencias: r.divergencias ?? [],
    parcelas: ((r.parcelas ?? []) as unknown as AcordoNovo["parcelas"]).map((p) => ({
      numero: p.numero,
      valor: Number(p.valor) || 0,
      vencimento: p.vencimento,
    })),
  }));
};

export const acordoFaltaEnviar = (a: AcordoNovo): boolean =>
  a.status === "ativo" && a.situacao === "falta_enviar";

/** So sai da lista quando esta lancado e batendo. */
export const acordoPendente = (a: AcordoNovo): boolean =>
  a.status === "ativo" &&
  (a.situacao === "falta_enviar" ||
    a.situacao === "falta_lancar" ||
    a.situacao === "diferente");

/** Lembrete ao entrar: acordo que a propria pessoa fez (gestor tambem), sem
 * envio registrado e ainda nao lancado. */
export const acordoLembrarEnvio = (a: AcordoNovo, usuarioId: string): boolean =>
  a.status === "ativo" &&
  a.autorId === usuarioId &&
  !a.enviadoFinanceiroEm &&
  (a.situacao === "falta_enviar" || a.situacao === "falta_lancar");

/** Desde quando espera: enviado conta do envio; o resto, da criacao. */
export const acordoEsperaDesde = (a: AcordoNovo): string =>
  a.situacao === "falta_lancar" && a.enviadoFinanceiroEm
    ? a.enviadoFinanceiroEm
    : a.criadoEm;

/** Dia de Brasilia de um instante (formatDate usa o dia UTC: a noite vira amanha). */
export const diaDoInstante = (iso: string): string =>
  new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export const nomesSistemas = (sistemas: string[]): string =>
  sistemas.map((s) => ERP_LABEL[s] ?? s).join(" e ");

/** Mensagem ao financeiro (WhatsApp). `cobranca`: ja foi enviado antes. */
export const textoAcordoFinanceiro = (
  a: AcordoNovo,
  cliente: IdentificacaoCliente,
  cobranca: boolean,
): string => {
  const onde = nomesSistemas(a.sistemasFaltando);
  return [
    cobranca ? "*Acordo ainda não lançado*" : "*Acordo novo para lançar*",
    `Cliente: ${cliente.principal}`,
    ...cliente.outros.map((n) => `Nome/razão social: ${n}`),
    `CPF/CNPJ: ${a.clienteDocumento}`,
    ...cliente.codigos.map((c) => `Código ${c.sistema}: ${c.codigo}`),
    `Feito por ${a.autorNome} em ${diaDoInstante(a.criadoEm)}`,
    `Total negociado: ${formatCurrency(a.valorNegociado)}`,
    ...a.parcelas.map(
      (p) =>
        `  ${p.numero === 1 ? "Entrada" : `${p.numero - 1}ª`} ${formatDate(p.vencimento)} – ${formatCurrency(p.valor)}`,
    ),
    onde ? `*Falta lançar no sistema: ${onde}*` : "",
  ]
    .filter(Boolean)
    .join("\n");
};

/** Quantos acordos de cobrador ainda nao foram enviados ao financeiro. Conta
 * barato primeiro; so havendo algum pergunta ao banco quais ja foram lancados
 * (lancado sem marcar o envio nao e pendencia). */
export const contarAcordosSemEnvio = async (): Promise<number> => {
  const { count, error } = await supabase
    .from("acordos")
    .select("id, autor:users!acordos_created_by_id_fkey!inner(type)", {
      count: "exact",
      head: true,
    })
    .eq("status", "ativo")
    .is("enviado_financeiro_em", null)
    .neq("autor.type", "manager");
  if (error) throw error;
  if (!count) return 0;
  return (await listarAcordosNovos()).filter(acordoFaltaEnviar).length;
};
