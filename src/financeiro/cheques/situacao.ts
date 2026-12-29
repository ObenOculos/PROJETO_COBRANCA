import { todayLocalStr } from "../../config/visitStatus";
import type { BaixaCheque, Cheque } from "./chequesApi";

/** Devolvida pelo banco (cheque_situacao): a tela nao recalcula a regra. */
export type SituacaoCheque =
  | "aguardando_destino"
  | "destino_definido"
  | "entregue"
  | "depositado"
  | "compensado"
  | "devolvido"
  | "cancelado";

export const SITUACAO_LABEL: Record<SituacaoCheque, string> = {
  aguardando_destino: "Aguardando destino",
  destino_definido: "Destino definido",
  entregue: "Entregue",
  depositado: "Depositado",
  compensado: "Compensado",
  devolvido: "Voltou",
  cancelado: "Cancelado",
};

export const MOVIMENTO_LABEL: Record<string, string> = {
  cadastrado: "Cadastrado",
  destino_definido: "Destino definido",
  entregue: "Entregue",
  depositado: "Depositado",
  devolvido: "Voltou",
  cancelado: "Cancelado",
  corrigido: "Dados corrigidos",
  vinculado: "Ligado ao Ciclone",
  desvinculado: "Desligado do Ciclone",
  devolucao_desfeita: "Devolução desfeita",
  divida_retirada: "Dívida saiu da cobrança",
};

export const TIPO_DESTINO_LABEL = { fornecedor: "Fornecedor", conta: "Depósito" } as const;

export const dataBR = (iso: string): string => iso.slice(0, 10).split("-").reverse().join("/");

/** Ainda com a empresa: falta decidir, entregar ou voltou. */
export const EM_MAOS: SituacaoCheque[] = ["aguardando_destino", "destino_definido", "devolvido"];

/** Dias entre duas datas de calendario YYYY-MM-DD (b - a). */
export function diasEntre(a: string, b: string): number {
  const utc = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(b) - utc(a)) / 86400000);
}

export interface Prazo {
  texto: string;
  tom: "neutro" | "alerta" | "vencido";
}

/** Vermelho/ambar so para cheque que ainda esta com a empresa. */
export function prazoDoCheque(c: Cheque, hoje = todayLocalStr()): Prazo {
  const comEmpresa = EM_MAOS.includes(c.situacao);
  if (!comEmpresa) {
    if (c.situacao !== "compensado" && c.compensa_em && c.vencimento < hoje) {
      return { texto: `Confirma em ${dataBR(c.compensa_em)}`, tom: "neutro" };
    }
    return { texto: `Vencimento ${dataBR(c.vencimento)}`, tom: "neutro" };
  }
  const n = diasEntre(hoje, c.vencimento);
  if (n < 0) return { texto: `Venceu há ${-n} ${n === -1 ? "dia" : "dias"}`, tom: "vencido" };
  if (n === 0) return { texto: "Vence hoje", tom: "vencido" };
  return {
    texto: `Vence em ${n} ${n === 1 ? "dia" : "dias"}`,
    tom: n <= 7 ? "alerta" : "neutro",
  };
}

/** "1.250,75", "1250,75" e "1250.75" -> 1250.75; invalido -> null. */
export function lerValor(texto: string): number | null {
  const t = texto.replace(/[R$\s]/g, "");
  const normal = t.includes(",")
    ? t.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(t)
      ? t.replace(/\./g, "")
      : t;
  if (!/^\d+(\.\d{1,2})?$/.test(normal)) return null;
  const n = Number(normal);
  return n > 0 ? n : null;
}

/** Numero do cheque escrito na observacao da baixa ("Cheque Nº404 - DATA
 * 17/12/2026" -> "404"). Ignora datas e valores; sem numero -> "". */
export function numeroDaBaixa(observacao: string | null): string {
  for (const m of (observacao ?? "").matchAll(/[\d./,-]*\d/g)) {
    if (/^\d{2,10}$/.test(m[0])) return m[0];
  }
  return "";
}

const semZeros = (n: string) => n.replace(/^0+/, "");

export interface Sugestao {
  baixa: BaixaCheque;
  confere: string[];
}

/** Baixas livres do mesmo cliente, a mais parecida primeiro. Uma pessoa confirma. */
export function sugerirBaixas(c: Cheque, baixas: BaixaCheque[]): Sugestao[] {
  const nota = (s: Sugestao) => s.confere.length + (s.confere.includes("número") ? 1 : 0);
  return baixas
    .filter((b) => !b.cheque_id && b.documento === c.cliente_documento)
    .map((b) => ({
      baixa: b,
      confere: [
        semZeros(numeroDaBaixa(b.observacao)) === semZeros(c.numero) && "número",
        Math.abs(b.valor - c.valor) < 0.005 && "valor",
        b.data_cheque === c.vencimento && "data",
      ].filter((x): x is string => !!x),
    }))
    .sort((a, b) => nota(b) - nota(a) || a.baixa.data_cheque.localeCompare(b.baixa.data_cheque));
}
