// Chance de recuperacao do cliente (pedido do dono, 02/12; regra aprovada
// pelo usuario no mesmo dia). Nota de 0 a 100 so com o que o app ja sabe:
//
//   pagou algo recentemente   ate 30 dias: 40 | ate 90 dias: 30   (maior peso)
//   atraso (dias do vencido)  ate 30: 30 | 60: 25 | 90: 18 | 180: 10 | 365: 5 | mais: 0
//   historico de pagamento    pagou >= 70% das compras: 20 | >= 40%: 12 | algo: 6
//   tem telefone              10
//
// Alta >= 60, Media >= 30, Baixa abaixo. "Valor provavel" = vencido x nota/100
// -- a ordem que o usuario escolheu: mostra onde esta o dinheiro mais facil
// (R$ 10 mil com chance media vem antes de R$ 500 com chance alta).
// E referencia para priorizar, nao previsao: nao grava nada.
import { ClientGroup } from "../types";
import { todayLocalStr } from "../config/visitStatus";
import { round2 } from "./clientStatus";

export type FaixaChance = "alta" | "media" | "baixa";

export interface ChanceRecuperacao {
  nota: number;
  faixa: FaixaChance;
  /** Dias desde o ultimo pagamento (null = nunca pagou). */
  diasUltimoPagamento: number | null;
  /** Fracao ja paga das compras (0..1). */
  pago: number;
  /** Motivos curtos, para a dica da tela. */
  motivos: string[];
}

export const FAIXA_CHANCE_LABEL: Record<FaixaChance, string> = {
  alta: "Alta",
  media: "Média",
  baixa: "Baixa",
};

const diasEntre = (de: string, ate: string): number => {
  const [y1, m1, d1] = de.slice(0, 10).split("-").map(Number);
  const [y2, m2, d2] = ate.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
};

/** Data (YYYY-MM-DD) do pagamento mais recente: parcelas e pagamentos do app. */
const ultimoPagamento = (g: Pick<ClientGroup, "sales">): string | null => {
  let ultimo: string | null = null;
  const ver = (d?: string | null) => {
    if (!d) return;
    const dia = d.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dia) && (!ultimo || dia > ultimo)) ultimo = dia;
  };
  g.sales?.forEach((s) => {
    s.installments?.forEach((i) => {
      if ((i.valor_recebido || 0) > 0) ver(i.data_de_recebimento);
    });
    s.payments?.forEach((p) => {
      if ((p.paymentAmount || 0) > 0) ver(p.paymentDate);
    });
  });
  return ultimo;
};

export const chanceRecuperacao = (
  g: Pick<ClientGroup, "sales" | "phone" | "mobile">,
  diasAtraso: number,
): ChanceRecuperacao => {
  const hoje = todayLocalStr();
  const motivos: string[] = [];
  let nota = 0;

  const ult = ultimoPagamento(g);
  const diasUlt = ult ? Math.max(0, diasEntre(ult, hoje)) : null;
  if (diasUlt !== null && diasUlt <= 30) {
    nota += 40;
    motivos.push(`pagou há ${diasUlt} dias`);
  } else if (diasUlt !== null && diasUlt <= 90) {
    nota += 30;
    motivos.push(`pagou há ${diasUlt} dias`);
  } else {
    motivos.push(diasUlt === null ? "nunca pagou" : "sem pagar há mais de 90 dias");
  }

  const pontosAtraso =
    diasAtraso <= 30 ? 30 : diasAtraso <= 60 ? 25 : diasAtraso <= 90 ? 18 : diasAtraso <= 180 ? 10 : diasAtraso <= 365 ? 5 : 0;
  nota += pontosAtraso;
  motivos.push(`${diasAtraso} dias de atraso`);

  let total = 0;
  let recebido = 0;
  g.sales?.forEach((s) => {
    total += s.totalValue || 0;
    recebido += (s.totalReceived || 0) + (s.totalDiscount || 0);
  });
  const pago = total > 0 ? Math.min(1, recebido / total) : 0;
  if (pago >= 0.7) nota += 20;
  else if (pago >= 0.4) nota += 12;
  else if (pago > 0) nota += 6;
  motivos.push(`já pagou ${Math.round(pago * 100)}% das compras`);

  if ((g.mobile || g.phone || "").replace(/\D/g, "").length >= 8) nota += 10;
  else motivos.push("sem telefone");

  const faixa: FaixaChance = nota >= 60 ? "alta" : nota >= 30 ? "media" : "baixa";
  return { nota, faixa, diasUltimoPagamento: diasUlt, pago: round2(pago), motivos };
};

/** Vencido x chance: quanto se espera recuperar (referencia de ordem). */
export const valorProvavel = (vencido: number, c: ChanceRecuperacao): number =>
  round2((vencido * c.nota) / 100);
