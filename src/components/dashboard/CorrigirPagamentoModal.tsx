import React, { useEffect, useMemo, useState } from "react";
import { invalidarHistoricoCliente } from "../../utils/cacheHistoricoCliente";
import { CheckCircle2, RotateCcw, Send, Store, Undo2, X } from "lucide-react";
import { ClientGroup } from "../../types";
import { useCollection } from "../../contexts/CollectionContext";
import { formatCurrency, formatDate } from "../../utils/formatters";
import { isAjusteOuEstorno } from "../../filters/sales";
import { round2 } from "../../filters/clientStatus";
import { supabase } from "../../lib/supabase";
import {
  listarPedidosCorrecao,
  PedidoCorrecao,
  pedirCorrecao,
} from "../../services/pedidosCorrecao";
import {
  AtribuicaoPagamento,
  desfazerAtribuicaoPagamento,
  listarAtribuicoesDoCliente,
} from "../../services/atribuicoesPagamento";

// Item 62: "Corrigir pagamento" -- substitui o "Editar pagamentos" antigo
// (token de autorizacao + redistribuicao do recebido da venda).
// * Gestor (modo "estornar"): escolhe um pagamento do app e estorna o total
//   ou uma parte, com motivo. A RPC estornar_pagamento grava o estorno como
//   registro novo (o original nao muda) e desfaz nas parcelas so o que aquele
//   pagamento aplicou. Se o pagamento tem pedido do cobrador em aberto, o
//   estorno decide o pedido (decidir_pedido_correcao).
// * Cobrador (modo "pedir"): escolhe um pagamento que ELE registrou e pede a
//   correcao ao gestor (tabela pedidos_correcao_pagamento).
// Nada trava a parcela: a sincronizacao do ERP/lojas continua valendo por cima.

interface Props {
  clientGroup: ClientGroup;
  modo: "estornar" | "pedir";
  usuarioId: string;
  nomePorId: Map<string, string>;
  onClose: () => void;
  onSuccess: () => void;
}

/** "1.234,56" / "1234.56" / "1234,5" -> numero (NaN se invalido). */
const lerValor = (texto: string): number => {
  const t = texto.trim();
  if (!t) return NaN;
  const normal = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  return Number(normal);
};

const ROTULO_DECISAO: Record<string, string> = {
  estornado: "Estornado",
  recusado: "Recusado",
};

const CorrigirPagamentoModal: React.FC<Props> = ({
  clientGroup,
  modo,
  usuarioId,
  nomePorId,
  onClose,
  onSuccess,
}) => {
  const {
    salePayments,
    estornarPagamento,
    desfazerEstorno,
    decidirPedidoCorrecao,
  } = useCollection();
  const gestor = modo === "estornar";
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [valorTexto, setValorTexto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pedidos, setPedidos] = useState<PedidoCorrecao[]>([]);
  const [versao, setVersao] = useState(0);
  const [resultado, setResultado] = useState<
    | {
        tipo: "estorno";
        valor: number;
        revertidoParcelas: number;
        parcelas: number;
        descontoRevertido: number;
      }
    | { tipo: "pedido"; valor: number }
    | null
  >(null);

  useEffect(() => {
    let cancelado = false;
    listarPedidosCorrecao({ documento: clientGroup.document })
      .then((p) => {
        if (!cancelado) setPedidos(p);
      })
      .catch((e) => {
        // Sem a tabela (migration nao aplicada) o modal segue sem pedidos.
        console.error("Erro ao carregar pedidos de correção:", e);
      });
    return () => {
      cancelado = true;
    };
  }, [clientGroup.document, versao]);

  // Pago na loja atribuído (30/11): a baixa é do ERP, não tem estorno -- o
  // gestor procura aqui para corrigir, então a atribuição aparece com o
  // Desfazer (mesma RPC de Correções → Pagos na loja).
  const [atribuicoes, setAtribuicoes] = useState<AtribuicaoPagamento[]>([]);
  const [desfazendo, setDesfazendo] = useState<string | null>(null);
  const [motivoDesfazer, setMotivoDesfazer] = useState("");
  const [avisoDesfeito, setAvisoDesfeito] = useState<string | null>(null);
  useEffect(() => {
    if (!gestor) return;
    let cancelado = false;
    listarAtribuicoesDoCliente(clientGroup.document)
      .then((a) => {
        if (!cancelado) setAtribuicoes(a);
      })
      .catch((e) => console.error("Erro ao carregar pagos na loja:", e));
    return () => {
      cancelado = true;
    };
  }, [clientGroup.document, gestor, versao]);

  /** Atribuições aprovadas e valendo, por lote (parcelas aprovadas juntas). */
  const lotesAtribuidos = useMemo(() => {
    const m = new Map<
      string,
      { lote: string; itens: AtribuicaoPagamento[]; total: number }
    >();
    atribuicoes
      .filter((a) => a.decisao === "aprovado" && !a.desfeita_em)
      .forEach((a) => {
        const l = m.get(a.lote) ?? { lote: a.lote, itens: [], total: 0 };
        l.itens.push(a);
        l.total = round2(l.total + Number(a.valor_aprovado ?? a.valor));
        m.set(a.lote, l);
      });
    return [...m.values()];
  }, [atribuicoes]);

  const confirmarDesfazer = async (lote: string, quem: string) => {
    if (!motivoDesfazer.trim()) return;
    setSalvando(true);
    setErro(null);
    try {
      const r = await desfazerAtribuicaoPagamento({
        lote,
        motivo: motivoDesfazer,
      });
      invalidarHistoricoCliente(clientGroup.document);
      setAvisoDesfeito(
        `Desfeito: ${formatCurrency(Number(r.valor))} não conta mais para ${quem}.`,
      );
      setDesfazendo(null);
      setVersao((v) => v + 1);
      onSuccess();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao desfazer.");
    } finally {
      setSalvando(false);
    }
  };

  // Estornos do cliente que ainda valem (11/12): estorno feito por engano
  // volta por aqui, sem ajuste manual no banco.
  const estornos = useMemo(() => {
    if (!gestor) return [];
    const doCliente = (salePayments ?? []).filter(
      (p) => p.clientDocument === clientGroup.document,
    );
    const desfeitos = new Set(doCliente.map((p) => p.desfazEstorno));
    const porId = new Map(doCliente.map((p) => [p.id, p]));
    return doCliente
      .filter(
        (p) => !!p.estornoDe && p.paymentAmount < 0 && !desfeitos.has(p.id),
      )
      .map((p) => ({ ...p, original: porId.get(p.estornoDe ?? "") }))
      .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  }, [salePayments, clientGroup.document, gestor]);

  const confirmarDesfazerEstorno = async (estornoId: string, quem: string) => {
    if (!motivoDesfazer.trim()) return;
    setSalvando(true);
    setErro(null);
    try {
      const r = await desfazerEstorno({
        estornoId,
        motivo: motivoDesfazer.trim(),
      });
      invalidarHistoricoCliente(clientGroup.document);
      setAvisoDesfeito(
        `Estorno desfeito: ${formatCurrency(r.valor)} voltou para ${quem}.` +
          (r.naoReaplicado > 0.009
            ? ` ${formatCurrency(r.naoReaplicado)} não voltou para a parcela (já paga de outra forma, em acordo ou renegociada).`
            : ""),
      );
      setDesfazendo(null);
      setVersao((v) => v + 1);
      onSuccess();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao desfazer o estorno.");
    } finally {
      setSalvando(false);
    }
  };

  const pedidoAbertoPorPagamento = useMemo(() => {
    const m = new Map<string, PedidoCorrecao>();
    pedidos.forEach((p) => {
      if (!p.decisao) m.set(p.sale_payment_id, p);
    });
    return m;
  }, [pedidos]);

  // Pagamentos do app deste cliente (cobrador: so os dele), com o que resta.
  const pagamentos = useMemo(() => {
    const doCliente = (salePayments ?? []).filter(
      (p) => p.clientDocument === clientGroup.document,
    );
    const jaEstornado = new Map<string, number>();
    doCliente.forEach((p) => {
      if (p.estornoDe)
        jaEstornado.set(
          p.estornoDe,
          (jaEstornado.get(p.estornoDe) ?? 0) - p.paymentAmount,
        );
    });
    return doCliente
      .filter((p) => !isAjusteOuEstorno(p))
      .filter((p) => gestor || p.collectorId === usuarioId)
      .map((p) => {
        const estornado = round2(jaEstornado.get(p.id) ?? 0);
        return {
          ...p,
          estornado,
          disponivel: round2(p.paymentAmount - estornado),
        };
      })
      .sort(
        (a, b) =>
          (b.paymentDate ?? "").localeCompare(a.paymentDate ?? "") ||
          (b.createdAt ?? "").localeCompare(a.createdAt ?? ""),
      );
  }, [salePayments, clientGroup.document, gestor, usuarioId]);

  // Parcelas que cada lancamento quitou/abateu, para o cobrador achar o
  // pagamento certo sem adivinhar pelo valor (o estorno e por lancamento,
  // nao por parcela). Vem de recebimentos_historico (origem 'app'); pagamento
  // antigo (antes de 06/10/2026) ou fora do alcance da RLS fica sem a linha.
  const idsPagamentos = useMemo(
    () =>
      pagamentos
        .map((p) => p.id)
        .sort()
        .join(","),
    [pagamentos],
  );
  const [parcelasPorPagamento, setParcelasPorPagamento] = useState<
    Map<string, string>
  >(new Map());
  useEffect(() => {
    if (!idsPagamentos) return;
    let cancelado = false;
    // id_parcela -> "parcela 3 da venda 1248"
    const rotuloParcela = new Map<
      number,
      { venda: number; parcela: number | null }
    >();
    clientGroup.sales.forEach((s) =>
      s.installments.forEach((i) =>
        rotuloParcela.set(i.id_parcela, {
          venda: s.saleNumber,
          parcela: i.parcela ?? null,
        }),
      ),
    );
    void (async () => {
      const { data, error } = await supabase
        .from("recebimentos_historico")
        .select("sale_payment_id, id_parcela, recebido_antes, recebido_depois")
        .in("sale_payment_id", idsPagamentos.split(","))
        .eq("origem", "app")
        .order("id", { ascending: true });
      if (cancelado) return;
      if (error) {
        console.error("Erro ao buscar parcelas dos pagamentos:", error);
        return;
      }
      // pagamento -> venda -> parcelas
      const porPag = new Map<string, Map<number, number[]>>();
      (data ?? []).forEach((r) => {
        if (!r.sale_payment_id) return;
        const aplicado =
          (Number(r.recebido_depois) || 0) - (Number(r.recebido_antes) || 0);
        if (aplicado <= 0.009) return;
        const info = rotuloParcela.get(r.id_parcela);
        if (!info || info.parcela == null) return;
        const vendas = porPag.get(r.sale_payment_id) ?? new Map();
        const lista = vendas.get(info.venda) ?? [];
        if (!lista.includes(info.parcela)) lista.push(info.parcela);
        vendas.set(info.venda, lista);
        porPag.set(r.sale_payment_id, vendas);
      });
      const textos = new Map<string, string>();
      porPag.forEach((vendas, pagId) => {
        const partes: string[] = [];
        vendas.forEach((parcelas, venda) => {
          const nums = [...parcelas].sort((a, b) => a - b);
          const lista =
            nums.length === 1
              ? `parcela ${nums[0]}`
              : `parcelas ${nums.slice(0, -1).join(", ")} e ${nums[nums.length - 1]}`;
          partes.push(venda ? `${lista} da venda ${venda}` : lista);
        });
        textos.set(pagId, partes.join("; "));
      });
      setParcelasPorPagamento(textos);
    })();
    return () => {
      cancelado = true;
    };
  }, [idsPagamentos, clientGroup.sales]);

  const atual = pagamentos.find((p) => p.id === escolhido) ?? null;
  const pedidoDoAtual = atual
    ? pedidoAbertoPorPagamento.get(atual.id)
    : undefined;
  const valor = lerValor(valorTexto);
  const valorOk =
    !!atual &&
    Number.isFinite(valor) &&
    valor >= 0.01 &&
    valor <= atual.disponivel + 0.001;
  const podeSalvar = valorOk && motivo.trim().length > 0 && !salvando;

  const escolher = (id: string, valorInicial: number) => {
    setEscolhido(id);
    setValorTexto(valorInicial.toFixed(2).replace(".", ","));
    setErro(null);
  };

  const salvar = async () => {
    if (!atual || !podeSalvar) return;
    setSalvando(true);
    setErro(null);
    try {
      if (!gestor) {
        await pedirCorrecao({
          salePaymentId: atual.id,
          documento: clientGroup.document,
          cliente: clientGroup.client,
          valor: round2(valor),
          motivo,
          usuarioId,
        });
        invalidarHistoricoCliente(clientGroup.document);
        setResultado({ tipo: "pedido", valor: round2(valor) });
        setVersao((v) => v + 1);
        return;
      }
      const r = pedidoDoAtual
        ? await decidirPedidoCorrecao({
            pedidoId: pedidoDoAtual.id,
            aprovar: true,
            valor: round2(valor),
            resposta: motivo,
          })
        : await estornarPagamento({
            pagamentoId: atual.id,
            valor: round2(valor),
            motivo: motivo.trim(),
          });
      invalidarHistoricoCliente(clientGroup.document);
      if (r) setResultado({ tipo: "estorno", ...r });
      onSuccess();
    } catch (e) {
      setErro(
        e instanceof Error
          ? e.message
          : gestor
            ? "Falha ao registrar o estorno."
            : "Falha ao enviar o pedido.",
      );
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[110]">
      <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100 dark:border-dark-border">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-dark-text">
              {gestor ? "Corrigir pagamento" : "Pedir correção de pagamento"}
            </h2>
            <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
              {clientGroup.client} · {clientGroup.document}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-dark-bg"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {resultado ? (
          <div className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-teal-700 dark:text-teal-300 font-semibold">
              <CheckCircle2 className="h-5 w-5" />
              {resultado.tipo === "pedido"
                ? `Pedido de correção de ${formatCurrency(resultado.valor)} enviado ao gestor.`
                : `Estorno de ${formatCurrency(resultado.valor)} registrado.`}
            </div>
            {resultado.tipo === "estorno" && (
              <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                {resultado.parcelas > 0
                  ? `${formatCurrency(resultado.revertidoParcelas)} desfeito em ${resultado.parcelas} parcela(s).`
                  : "Nenhuma parcela foi alterada."}
                {resultado.revertidoParcelas < resultado.valor - 0.009 &&
                  " O restante não estava aplicado em parcela por este pagamento (pagamento antigo, parcela em acordo ou já alterada pelo ERP/loja) — a parcela segue o sistema de origem."}
                {resultado.descontoRevertido > 0.009 &&
                  ` Desconto de ${formatCurrency(resultado.descontoRevertido)} desfeito (estorno total).`}
              </p>
            )}
            {resultado.tipo === "pedido" && (
              <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                O gestor vê o pedido na aba Correções. A resposta aparece aqui,
                na ficha do cliente.
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {/* Estorno e por lancamento: quem lancou duas parcelas em
                  pagamentos separados corrige o segundo em sequencia, com o
                  mesmo motivo ja preenchido. */}
              <button
                onClick={() => {
                  setResultado(null);
                  setEscolhido(null);
                  setValorTexto("");
                  setErro(null);
                }}
                className="rounded-lg border border-gray-300 dark:border-dark-border px-4 py-2 text-sm font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
              >
                {gestor
                  ? "Corrigir outro pagamento"
                  : "Pedir correção de outro pagamento"}
              </button>
              <button
                onClick={onClose}
                className="rounded-lg bg-gray-900 dark:bg-white px-4 py-2 text-sm font-semibold text-white dark:text-gray-900"
              >
                Fechar
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                {gestor ? (
                  <>
                    Escolha o pagamento lançado errado e quanto dele estornar. O
                    lançamento original fica no histórico; o estorno é um
                    registro novo. Valor a mais se registra em{" "}
                    <strong>Receber pagamento</strong>; baixa errada no ERP se
                    corrige no Ciclone ou na loja.
                  </>
                ) : (
                  <>
                    Escolha o pagamento que você registrou errado, quanto dele
                    deve ser estornado e o porquê. O gestor confere e faz o
                    estorno (ou responde).
                  </>
                )}
              </p>

              {pagamentos.length === 0 ? (
                <div className="py-6 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
                  {gestor
                    ? "Nenhum pagamento registrado no app para este cliente."
                    : "Você não tem pagamento registrado para este cliente."}
                </div>
              ) : (
                <div className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border/40">
                  {pagamentos.map((p) => {
                    const ativo = p.id === escolhido;
                    const aberto = pedidoAbertoPorPagamento.get(p.id);
                    const bloqueado =
                      p.disponivel < 0.01 || (!gestor && !!aberto);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={bloqueado}
                        onClick={() =>
                          escolher(
                            p.id,
                            aberto && gestor
                              ? Math.min(aberto.valor, p.disponivel)
                              : p.disponivel,
                          )
                        }
                        className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                          ativo
                            ? "bg-amber-50 dark:bg-amber-900/20"
                            : "hover:bg-gray-50 dark:hover:bg-dark-bg/40"
                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-gray-900 dark:text-dark-text">
                            {formatDate(p.paymentDate)} ·{" "}
                            {p.paymentMethod || "Pagamento"}
                            {p.saleNumber && !parcelasPorPagamento.get(p.id)
                              ? ` · venda #${p.saleNumber}`
                              : ""}
                          </div>
                          {parcelasPorPagamento.get(p.id) && (
                            <div className="text-xs text-gray-700 dark:text-dark-text">
                              Quitou/abateu: {parcelasPorPagamento.get(p.id)}
                            </div>
                          )}
                          <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary truncate">
                            {p.collectorName || "—"}
                            {p.notes ? ` · ${p.notes}` : ""}
                          </div>
                          {aberto && (
                            <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Pedido de correção em análise:{" "}
                              {formatCurrency(aberto.valor)} — {aberto.motivo}
                            </div>
                          )}
                        </div>
                        <div className="text-right whitespace-nowrap">
                          <div className="text-sm font-semibold text-gray-900 dark:text-dark-text">
                            {formatCurrency(p.paymentAmount)}
                          </div>
                          {p.estornado > 0.009 && (
                            <div className="text-[11px] text-red-600 dark:text-red-400">
                              {p.disponivel < 0.01
                                ? "estornado"
                                : `${formatCurrency(p.estornado)} já estornado`}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {gestor && avisoDesfeito && (
                <div className="flex items-start justify-between gap-3 rounded-lg bg-teal-50 dark:bg-teal-900/20 px-3 py-2 text-sm text-teal-800 dark:text-teal-300">
                  <span>{avisoDesfeito}</span>
                  <button
                    onClick={() => setAvisoDesfeito(null)}
                    className="text-xs font-medium underline"
                  >
                    ok
                  </button>
                </div>
              )}

              {estornos.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-dark-text">
                    <RotateCcw className="h-3.5 w-3.5 text-red-600" />
                    Estornos feitos
                  </div>
                  <div className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border">
                    {estornos.map((e) => {
                      const quem = e.collectorName || "o cobrador";
                      const valorEstorno = -e.paymentAmount;
                      return (
                        <div key={e.id} className="px-3 py-2.5 space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-gray-900 dark:text-dark-text">
                                {formatDate(e.paymentDate)} · estorno
                                {e.original
                                  ? ` do pagamento de ${formatDate(e.original.paymentDate)}`
                                  : ""}
                              </div>
                              <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
                                {quem}
                                {e.motivo ? ` · ${e.motivo}` : ""}
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1 whitespace-nowrap">
                              <div className="text-sm font-semibold text-red-600 dark:text-red-400">
                                −{formatCurrency(valorEstorno)}
                              </div>
                              {desfazendo !== e.id && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDesfazendo(e.id);
                                    setMotivoDesfazer("");
                                    setErro(null);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-gray-300 dark:border-dark-border px-2 py-0.5 text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
                                  title="O estorno foi um engano: o pagamento volta a valer (fica registrado quem desfez e por quê)"
                                >
                                  <Undo2 className="h-3.5 w-3.5" />
                                  Desfazer estorno
                                </button>
                              )}
                            </div>
                          </div>
                          {desfazendo === e.id && (
                            <div className="rounded-lg bg-gray-50 dark:bg-dark-bg p-3 space-y-2">
                              <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                                {formatCurrency(valorEstorno)} volta a contar
                                para {quem} com a data de hoje, e a parcela
                                volta a ficar paga no que o estorno tinha tirado.
                              </div>
                              <input
                                type="text"
                                value={motivoDesfazer}
                                onChange={(ev) =>
                                  setMotivoDesfazer(ev.target.value)
                                }
                                placeholder="Motivo (obrigatório). Ex.: estornei o pagamento errado"
                                className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-2.5 py-1.5 text-sm text-gray-900 dark:text-dark-text placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-500"
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setDesfazendo(null)}
                                  className="rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-medium text-gray-700 dark:text-dark-text"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void confirmarDesfazerEstorno(e.id, quem)
                                  }
                                  disabled={salvando || !motivoDesfazer.trim()}
                                  className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-40"
                                >
                                  {salvando
                                    ? "Gravando…"
                                    : "Confirmar: o pagamento vale"}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {gestor && lotesAtribuidos.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-dark-text">
                    <Store className="h-3.5 w-3.5 text-teal-600" />
                    Pago na loja atribuído a cobrador
                  </div>
                  <div className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border/40">
                    {lotesAtribuidos.map((l) => {
                      const p0 = l.itens[0];
                      const quem =
                        nomePorId.get(p0.solicitado_por_id) ?? "o cobrador";
                      return (
                        <div key={l.lote} className="px-3 py-2.5 space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-gray-900 dark:text-dark-text">
                                {formatDate(p0.data_pagamento)} · pago na loja
                                (baixa do ERP)
                              </div>
                              <div className="text-xs text-gray-700 dark:text-dark-text">
                                {l.itens
                                  .map(
                                    (it) =>
                                      `parcela ${it.parcela ?? "—"}${it.venda ? ` da venda ${it.venda}` : ""}`,
                                  )
                                  .join("; ")}
                              </div>
                              <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
                                Crédito de {quem}
                                {p0.excecao
                                  ? " · exceção do gestor"
                                  : ""} · {p0.observacao}
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1 whitespace-nowrap">
                              <div className="text-sm font-semibold text-gray-900 dark:text-dark-text">
                                {formatCurrency(l.total)}
                              </div>
                              {desfazendo !== l.lote && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDesfazendo(l.lote);
                                    setMotivoDesfazer("");
                                    setErro(null);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-gray-300 dark:border-dark-border px-2 py-0.5 text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
                                  title="Tirar este crédito do cobrador (fica registrado quem desfez e por quê)"
                                >
                                  <Undo2 className="h-3.5 w-3.5" />
                                  Desfazer
                                </button>
                              )}
                            </div>
                          </div>
                          {desfazendo === l.lote && (
                            <div className="rounded-lg bg-gray-50 dark:bg-dark-bg/40 p-3 space-y-2">
                              <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                                {formatCurrency(l.total)} deixa de contar para{" "}
                                {quem} (caixa, desempenho e meta). A baixa no
                                ERP não muda; a parcela fica livre e o registro
                                continua no histórico.
                              </div>
                              <input
                                type="text"
                                value={motivoDesfazer}
                                onChange={(e) =>
                                  setMotivoDesfazer(e.target.value)
                                }
                                placeholder="Motivo (obrigatório). Ex.: atribuído por engano"
                                className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-2.5 py-1.5 text-sm text-gray-900 dark:text-dark-text placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-500"
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setDesfazendo(null)}
                                  className="rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-medium text-gray-700 dark:text-dark-text"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void confirmarDesfazer(l.lote, quem)
                                  }
                                  disabled={salvando || !motivoDesfazer.trim()}
                                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40"
                                >
                                  {salvando
                                    ? "Gravando…"
                                    : "Confirmar desfazer"}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {atual?.paymentMethod === "Cedrus" && (
                <p className="rounded-lg bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                  Pagamento importado do Cedrus: o estorno não reabre a parcela,
                  só tira {formatCurrency(atual.paymentAmount)} do recebido de{" "}
                  {atual.collectorName || "quem recebeu"}, com a data de hoje.
                  Use só se o cliente não fez este pagamento.
                </p>
              )}

              {atual && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-xs font-semibold text-gray-700 dark:text-dark-text">
                      Valor a estornar
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={valorTexto}
                      onChange={(e) => setValorTexto(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-3 py-2 text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                    <span
                      className={`text-[11px] ${valorOk || !valorTexto ? "text-gray-500 dark:text-dark-text-secondary" : "text-red-600 dark:text-red-400"}`}
                    >
                      Até {formatCurrency(atual.disponivel)}
                    </span>
                  </label>
                  <label className="block">
                    <span className="text-xs font-semibold text-gray-700 dark:text-dark-text">
                      {gestor && pedidoDoAtual
                        ? "Resposta ao cobrador (obrigatória)"
                        : "Motivo (obrigatório)"}
                    </span>
                    <input
                      type="text"
                      value={motivo}
                      onChange={(e) => setMotivo(e.target.value)}
                      placeholder="Ex.: lançado em duplicidade"
                      className="mt-1 w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-3 py-2 text-sm text-gray-900 dark:text-dark-text placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </label>
                </div>
              )}

              {erro && (
                <div className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
                  {erro}
                </div>
              )}

              {pedidos.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-gray-700 dark:text-dark-text">
                    Pedidos de correção deste cliente
                  </div>
                  <ul className="space-y-1">
                    {pedidos.map((p) => (
                      <li
                        key={p.id}
                        className="text-[11px] text-gray-600 dark:text-dark-text-secondary"
                      >
                        <span
                          className={`font-semibold ${
                            p.decisao === "estornado"
                              ? "text-teal-600 dark:text-teal-400"
                              : p.decisao === "recusado"
                                ? "text-red-600 dark:text-red-400"
                                : "text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          {p.decisao ? ROTULO_DECISAO[p.decisao] : "Em análise"}
                        </span>{" "}
                        · {new Date(p.created_at).toLocaleDateString("pt-BR")} ·{" "}
                        {nomePorId.get(p.solicitado_por_id) ?? "cobrador"} pediu{" "}
                        {formatCurrency(Number(p.valor))}: {p.motivo}
                        {p.resposta && (
                          <span className="text-gray-800 dark:text-dark-text">
                            {" "}
                            — resposta: {p.resposta}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 px-5 py-3 border-t border-gray-100 dark:border-dark-border">
              <button
                onClick={onClose}
                className="rounded-lg border border-gray-200 dark:border-dark-border px-4 py-2 text-sm font-medium text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
              >
                Cancelar
              </button>
              <button
                onClick={() => void salvar()}
                disabled={!podeSalvar}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {gestor ? (
                  <RotateCcw className="h-4 w-4" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {salvando
                  ? gestor
                    ? "Registrando…"
                    : "Enviando…"
                  : gestor
                    ? valorOk
                      ? `Estornar ${formatCurrency(round2(valor))}`
                      : "Estornar"
                    : "Enviar pedido ao gestor"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default CorrigirPagamentoModal;
