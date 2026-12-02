// Extrato da divida do cliente (pedido 2026-12-02): cada parcela em aberto
// com principal, multa, juros e valor atualizado de hoje. Fonte unica para o
// PDF (utils/extratoDividaPdf) -- as contas sao as mesmas da Ficha:
//   - vencido x a vencer: mesmo recorte de clientBalanceSplit (com acordo
//     ATIVO valem as parcelas do acordo, nao o titulo original);
//   - multa/juros: encargoParcela (Ciclone e SSOtica, regra de cada sistema);
//     parcela de acordo nao tem encargo.
import { ClientGroup } from "../types";
import { calculateOverdueDays } from "../utils/formatters";
import {
  AcordoAtivoOverdueMap,
  hasInstallmentBalance,
  round2,
} from "./clientStatus";
import { encargoParcela, isTituloCiclone } from "./encargos";
import { tituloDaParcela } from "./sales";

export interface LinhaExtrato {
  /** "Venda 2369", "Título 123", "Acordo" */
  origem: string;
  /** "3/9" ou "3" (parcela do titulo); numero na ordem do acordo. */
  parcela: string;
  loja: string | null;
  vencimento: string;
  /** Dias de atraso hoje (0 = no prazo). */
  dias: number;
  principal: number;
  multa: number;
  juros: number;
  /** principal + multa + juros */
  atualizado: number;
}

export interface ExtratoDivida {
  vencidas: LinhaExtrato[];
  aVencer: LinhaExtrato[];
  /** Cliente com acordo ativo: as linhas sao as parcelas do acordo. */
  emAcordo: boolean;
  totalVencido: { principal: number; multa: number; juros: number; atualizado: number };
  totalAVencer: number;
  /** Loja com mais saldo (define credor/logo do documento). */
  lojaPrincipal: string | null;
}

const porVencimento = (a: LinhaExtrato, b: LinhaExtrato) =>
  a.vencimento.localeCompare(b.vencimento) || a.origem.localeCompare(b.origem);

export const montarExtratoDivida = (
  group: Pick<ClientGroup, "sales" | "document">,
  acordoAtivoParcelas?: AcordoAtivoOverdueMap,
): ExtratoDivida => {
  const linhas: LinhaExtrato[] = [];
  const saldoPorLoja = new Map<string, number>();
  const parcelasAcordo = acordoAtivoParcelas?.get(group.document);

  if (parcelasAcordo) {
    parcelasAcordo
      .slice()
      .sort((a, b) => a.dataVencimento.localeCompare(b.dataVencimento))
      .forEach((p, i) => {
        const saldo = round2(p.saldo);
        if (saldo <= 0.01) return;
        linhas.push({
          origem: "Acordo",
          parcela: String(i + 1),
          loja: null,
          vencimento: p.dataVencimento,
          dias: Math.max(0, calculateOverdueDays(p.dataVencimento)),
          principal: saldo,
          multa: 0,
          juros: 0,
          atualizado: saldo,
        });
      });
  } else {
    group.sales?.forEach((sale) => {
      // Total = maior numero de parcela (a venda pode nao trazer todas).
      const total = Math.max(
        sale.installments?.length || 0,
        ...(sale.installments || []).map((i) => Number(i.parcela) || 0),
      );
      sale.installments?.forEach((inst) => {
        if (!hasInstallmentBalance(inst)) return;
        const principal = round2(
          (inst.valor_original || 0) - (inst.valor_recebido || 0) - (inst.desconto || 0),
        );
        if (principal <= 0.01) return;
        const e = encargoParcela(inst);
        const multa = e && !e.conferirNoErp ? e.multa : 0;
        const juros = e && !e.conferirNoErp ? e.juros : 0;
        const titulo = tituloDaParcela(inst) ?? (sale.saleNumber ? String(sale.saleNumber) : "");
        const tipo = isTituloCiclone(inst) ? "Título" : "Venda";
        const loja = inst.nome_da_loja || null;
        if (loja) saldoPorLoja.set(loja, (saldoPorLoja.get(loja) || 0) + principal);
        linhas.push({
          origem: titulo ? `${tipo} ${titulo}` : tipo,
          parcela: inst.parcela ? (total > 1 ? `${inst.parcela}/${total}` : String(inst.parcela)) : "",
          loja,
          vencimento: inst.data_vencimento || "",
          dias: Math.max(0, calculateOverdueDays(inst.data_vencimento)),
          principal,
          multa,
          juros,
          atualizado: round2(principal + multa + juros),
        });
      });
    });
  }

  const vencidas = linhas.filter((l) => l.dias > 0).sort(porVencimento);
  const aVencer = linhas.filter((l) => l.dias <= 0).sort(porVencimento);
  const soma = (ls: LinhaExtrato[], k: keyof Pick<LinhaExtrato, "principal" | "multa" | "juros" | "atualizado">) =>
    round2(ls.reduce((s, l) => s + l[k], 0));

  let lojaPrincipal: string | null = null;
  let maior = -1;
  saldoPorLoja.forEach((v, loja) => {
    if (v > maior) {
      maior = v;
      lojaPrincipal = loja;
    }
  });

  return {
    vencidas,
    aVencer,
    emAcordo: !!parcelasAcordo,
    totalVencido: {
      principal: soma(vencidas, "principal"),
      multa: soma(vencidas, "multa"),
      juros: soma(vencidas, "juros"),
      atualizado: soma(vencidas, "atualizado"),
    },
    totalAVencer: soma(aVencer, "principal"),
    lojaPrincipal,
  };
};
