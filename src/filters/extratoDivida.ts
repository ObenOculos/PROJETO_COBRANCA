// Extrato da divida do cliente (pedido 2026-12-02): cada parcela em aberto
// com principal, multa, juros e valor atualizado de hoje. Fonte unica para o
// PDF (utils/extratoDividaPdf) -- as contas sao as mesmas da Ficha:
//   - vencido x a vencer: mesmo recorte de clientBalanceSplit (com acordo
//     ATIVO valem as parcelas do acordo, nao o titulo original, + os titulos
//     que ficaram fora dele -- acordo por venda, 17/12);
//   - multa/juros: encargoParcela (Ciclone e SSOtica, regra de cada sistema);
//     parcela de acordo nao tem encargo.
// 17/12: cada linha sabe de que venda e (grupo), o PDF agrupa por venda com
// subtotal e o usuario pode escolher quais vendas entram.
import { ClientGroup } from "../types";
import { calculateOverdueDays } from "../utils/formatters";
import {
  AcordoAtivoOverdueMap,
  hasInstallmentBalance,
  round2,
  tituloForaDeAcordo,
} from "./clientStatus";
import { encargoParcela, isTituloCiclone } from "./encargos";
import { rotuloDaVenda, tituloDaParcela } from "./sales";

export interface LinhaExtrato {
  /** "Venda 2369", "Título 123", "Acordo" */
  origem: string;
  /** Grupo da linha no PDF: "Venda 1150" / "Acordo" (rotuloDaVenda). */
  grupo: string;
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
  /** Entram parcelas de acordo ativo. */
  emAcordo: boolean;
  /** Entram titulos fora do acordo (cliente com acordo ativo). */
  comVendasForaDoAcordo: boolean;
  totalVencido: { principal: number; multa: number; juros: number; atualizado: number };
  totalAVencer: number;
  /** Loja com mais saldo (define credor/logo do documento). */
  lojaPrincipal: string | null;
}

/** Chave de escolha no extrato: venda (saleNumber) ou o acordo. */
export const CHAVE_ACORDO = "acordo";
export type ChaveExtrato = number | typeof CHAVE_ACORDO;

/** O que pode entrar no extrato: o acordo ativo (se houver) e cada venda com
 * saldo fora dele. Base da escolha "quais vendas" na ficha. */
export interface OpcaoExtrato {
  chave: ChaveExtrato;
  rotulo: string;
  vencido: number;
  aVencer: number;
}

const porVencimento = (a: LinhaExtrato, b: LinhaExtrato) =>
  a.vencimento.localeCompare(b.vencimento) || a.origem.localeCompare(b.origem);

interface LinhaComChave extends LinhaExtrato {
  chave: ChaveExtrato;
}

const linhasDoCliente = (
  group: Pick<ClientGroup, "sales" | "document">,
  acordoAtivoParcelas?: AcordoAtivoOverdueMap,
): LinhaComChave[] => {
  const linhas: LinhaComChave[] = [];
  const parcelasAcordo = acordoAtivoParcelas?.get(group.document);

  parcelasAcordo
    ?.slice()
    .sort((a, b) => a.dataVencimento.localeCompare(b.dataVencimento))
    .forEach((p, i) => {
      const saldo = round2(p.saldo);
      if (saldo <= 0.01) return;
      linhas.push({
        chave: CHAVE_ACORDO,
        origem: "Acordo",
        grupo: "Acordo",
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

  group.sales?.forEach((sale) => {
    // Total = maior numero de parcela (a venda pode nao trazer todas).
    const total = Math.max(
      sale.installments?.length || 0,
      ...(sale.installments || []).map((i) => Number(i.parcela) || 0),
    );
    const grupo = rotuloDaVenda(sale.saleNumber, sale.installments ?? []);
    sale.installments?.forEach((inst) => {
      // Com acordo ativo: so os titulos fora dele (os dele estao acima).
      if (parcelasAcordo && !tituloForaDeAcordo(acordoAtivoParcelas, inst)) return;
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
      linhas.push({
        chave: sale.saleNumber,
        origem: titulo ? `${tipo} ${titulo}` : tipo,
        grupo,
        parcela: inst.parcela ? (total > 1 ? `${inst.parcela}/${total}` : String(inst.parcela)) : "",
        loja: inst.nome_da_loja || null,
        vencimento: inst.data_vencimento || "",
        dias: Math.max(0, calculateOverdueDays(inst.data_vencimento)),
        principal,
        multa,
        juros,
        atualizado: round2(principal + multa + juros),
      });
    });
  });
  return linhas;
};

/** Acordo e vendas que podem entrar no extrato (acordo primeiro). */
export const opcoesDoExtrato = (
  group: Pick<ClientGroup, "sales" | "document">,
  acordoAtivoParcelas?: AcordoAtivoOverdueMap,
): OpcaoExtrato[] => {
  const map = new Map<ChaveExtrato, OpcaoExtrato>();
  linhasDoCliente(group, acordoAtivoParcelas).forEach((l) => {
    let o = map.get(l.chave);
    if (!o) {
      o = { chave: l.chave, rotulo: l.grupo, vencido: 0, aVencer: 0 };
      map.set(l.chave, o);
    }
    if (l.dias > 0) o.vencido = round2(o.vencido + l.principal);
    else o.aVencer = round2(o.aVencer + l.principal);
  });
  const lista = Array.from(map.values());
  return [
    ...lista.filter((o) => o.chave === CHAVE_ACORDO),
    ...lista.filter((o) => o.chave !== CHAVE_ACORDO),
  ];
};

export const montarExtratoDivida = (
  group: Pick<ClientGroup, "sales" | "document">,
  acordoAtivoParcelas?: AcordoAtivoOverdueMap,
  /** So estas vendas/acordo (17/12). Ausente: tudo. */
  escolhidas?: ReadonlySet<ChaveExtrato>,
): ExtratoDivida => {
  const todas = linhasDoCliente(group, acordoAtivoParcelas);
  const linhas = escolhidas ? todas.filter((l) => escolhidas.has(l.chave)) : todas;

  const saldoPorLoja = new Map<string, number>();
  linhas.forEach((l) => {
    if (l.loja) saldoPorLoja.set(l.loja, (saldoPorLoja.get(l.loja) || 0) + l.principal);
  });

  const semChave = (l: LinhaComChave): LinhaExtrato => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { chave, ...resto } = l;
    return resto;
  };
  const vencidas = linhas.filter((l) => l.dias > 0).map(semChave).sort(porVencimento);
  const aVencer = linhas.filter((l) => l.dias <= 0).map(semChave).sort(porVencimento);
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
    emAcordo: linhas.some((l) => l.chave === CHAVE_ACORDO),
    comVendasForaDoAcordo:
      !!acordoAtivoParcelas?.get(group.document) &&
      linhas.some((l) => l.chave !== CHAVE_ACORDO),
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
