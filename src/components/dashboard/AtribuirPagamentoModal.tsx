import React, { useEffect, useMemo, useState } from "react";
import { invalidarHistoricoCliente } from "../../utils/cacheHistoricoCliente";
import {
  CalendarCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Inbox,
  MessageSquare,
  Send,
  X,
} from "lucide-react";
import { ClientGroup } from "../../types";
import { formatCurrency, formatDate } from "../../utils/formatters";
import { round2 } from "../../filters/clientStatus";
import {
  AtribuicaoPagamento,
  listarAtribuicoesDoCliente,
  listarParcelasAtribuiveis,
  ParcelaAtribuivel,
  pedirAtribuicaoPagamento,
} from "../../services/atribuicoesPagamento";
import { ModelosMensagem } from "../common/ModelosMensagem";
import {
  AVISO_LACUNA_MODELO,
  MODELOS_PEDIDO_COBRADOR,
  temLacunaModelo,
} from "../../config/mensagensAtribuicao";
import { ultimaConversa } from "../../utils/ultimaConversa";

// Item 66: o cobrador pede ao gestor que a baixa do ERP (cliente pagou na
// loja/banco depois da tratativa) conte no desempenho dele. Nao e pagamento:
// o titulo nao muda e o valor nao entra no caixa dele. A RPC
// parcelas_para_atribuicao ja diz o que pode ser pedido (contato do cobrador
// nos 30 dias antes do pagamento, sem lancamento do app, fora de acordo).

interface Props {
  /** Só documento e nome: abre também para cliente que já saiu da carteira
   * (filtro "Pagou na loja" da Carteira completa). */
  clientGroup: Pick<ClientGroup, "document" | "client">;
  onClose: () => void;
}

const ROTULO_DECISAO: Record<string, string> = {
  aprovado: "Aprovado",
  recusado: "Recusado",
};

const AtribuirPagamentoModal: React.FC<Props> = ({ clientGroup, onClose }) => {
  const [parcelas, setParcelas] = useState<ParcelaAtribuivel[] | null>(null);
  const [pedidos, setPedidos] = useState<AtribuicaoPagamento[]>([]);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const [observacao, setObservacao] = useState("");
  const [verOutras, setVerOutras] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviado, setEnviado] = useState<{ valor: number; qtd: number } | null>(
    null,
  );

  useEffect(() => {
    let cancelado = false;
    Promise.all([
      listarParcelasAtribuiveis(clientGroup.document),
      listarAtribuicoesDoCliente(clientGroup.document),
    ])
      .then(([p, a]) => {
        if (cancelado) return;
        setParcelas(p);
        setPedidos(a);
      })
      .catch((e) => {
        if (cancelado) return;
        setParcelas([]);
        setErro(e instanceof Error ? e.message : "Falha ao carregar.");
      });
    return () => {
      cancelado = true;
    };
  }, [clientGroup.document]);

  // Podem ser pedidas, agrupadas pelo dia do pagamento (o que o cliente pagou
  // junto). As demais ficam recolhidas, com o motivo.
  const { grupos, outras } = useMemo(() => {
    const livres = (parcelas ?? []).filter((p) => !p.bloqueio);
    const porDia = new Map<string, ParcelaAtribuivel[]>();
    livres.forEach((p) => {
      const lista = porDia.get(p.data_pagamento) ?? [];
      lista.push(p);
      porDia.set(p.data_pagamento, lista);
    });
    return {
      grupos: [...porDia.entries()].sort((a, b) => b[0].localeCompare(a[0])),
      outras: (parcelas ?? []).filter((p) => !!p.bloqueio),
    };
  }, [parcelas]);

  const selecionadas = (parcelas ?? []).filter((p) =>
    marcadas.has(p.id_parcela),
  );
  const total = round2(selecionadas.reduce((s, p) => s + Number(p.valor), 0));
  const podeEnviar =
    selecionadas.length > 0 &&
    observacao.trim().length > 0 &&
    !temLacunaModelo(observacao) &&
    !salvando;

  const alternar = (ids: number[], marcar: boolean) =>
    setMarcadas((atual) => {
      const novo = new Set(atual);
      ids.forEach((id) => (marcar ? novo.add(id) : novo.delete(id)));
      return novo;
    });

  const enviar = async () => {
    if (!podeEnviar) return;
    setSalvando(true);
    setErro(null);
    try {
      await pedirAtribuicaoPagamento({
        documento: clientGroup.document,
        parcelas: selecionadas.map((p) => p.id_parcela),
        observacao,
      });
      invalidarHistoricoCliente(clientGroup.document);
      setEnviado({ valor: total, qtd: selecionadas.length });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao enviar o pedido.");
    } finally {
      setSalvando(false);
    }
  };

  // Ultimos pedidos deste cliente (um por lote; parcela desfeita separada da
  // que continua valendo no mesmo lote).
  const lotes = useMemo(() => {
    const m = new Map<
      string,
      AtribuicaoPagamento & { soma: number; qtd: number }
    >();
    pedidos.forEach((p) => {
      const chave = p.desfeita_em ? `${p.lote}:desfeito` : p.lote;
      const atual = m.get(chave);
      if (atual) {
        atual.soma += Number(p.valor_aprovado ?? p.valor);
        atual.qtd += 1;
      } else {
        m.set(chave, {
          ...p,
          soma: Number(p.valor_aprovado ?? p.valor),
          qtd: 1,
        });
      }
    });
    return [...m.values()];
  }, [pedidos]);

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[110]">
      <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100 dark:border-dark-border">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-dark-text">
              Cliente pagou na loja depois da minha cobrança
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

        {enviado ? (
          <div className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-teal-700 dark:text-teal-300 font-semibold">
              <CheckCircle2 className="h-5 w-5" />
              Pedido de {formatCurrency(enviado.valor)} ({enviado.qtd}{" "}
              {enviado.qtd === 1 ? "parcela" : "parcelas"}) enviado ao gestor.
            </div>
            <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
              Quando o gestor aprovar, o pagamento fica registrado no seu nome,
              na data em que foi pago. Ele não entra no seu caixa, porque o
              dinheiro foi recebido pela loja.
            </p>
            <div className="flex justify-end">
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
              {parcelas !== null && grupos.length > 0 && (
                <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                  Marque o que o cliente pagou na loja ou no banco depois que
                  você cobrou. O gestor confere e, se aprovar, o pagamento fica
                  registrado no seu nome. Não muda a parcela e não entra no seu
                  caixa.
                </p>
              )}

              {parcelas === null ? (
                <div className="py-6 text-center text-sm text-gray-500">
                  Carregando…
                </div>
              ) : grupos.length === 0 ? (
                <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg/40 p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-dark-text">
                    <Inbox className="h-4 w-4 text-gray-400" />
                    Nenhum pagamento para pedir neste cliente
                  </div>
                  <p className="mt-2 text-xs text-gray-600 dark:text-dark-text-secondary">
                    Para pedir, o pagamento precisa:
                  </p>
                  <ul className="mt-1.5 space-y-1.5 text-xs text-gray-600 dark:text-dark-text-secondary">
                    <li className="flex items-start gap-2">
                      <CalendarCheck className="h-3.5 w-3.5 mt-0.5 shrink-0 text-teal-600" />
                      <span>
                        ter sido feito <strong>na loja ou no banco</strong>{" "}
                        <strong>neste mês</strong> (o do mês anterior pode ser
                        pedido até o dia 5);
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <MessageSquare className="h-3.5 w-3.5 mt-0.5 shrink-0 text-teal-600" />
                      <span>
                        ter uma{" "}
                        <strong>conversa sua registrada no Atender</strong>{" "}
                        (promessa, contato realizado, acordo…) até 30 dias antes
                        dele.
                      </span>
                    </li>
                  </ul>
                  {outras.length > 0 && (
                    <p className="mt-3 text-[11px] text-gray-500 dark:text-dark-text-secondary">
                      Veja abaixo por que cada parcela paga não entra.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {grupos.map(([dia, lista]) => {
                    const ids = lista.map((p) => p.id_parcela);
                    const todas = ids.every((id) => marcadas.has(id));
                    const soma = round2(
                      lista.reduce((s, p) => s + Number(p.valor), 0),
                    );
                    return (
                      <div
                        key={dia}
                        className="rounded-xl border border-gray-200 dark:border-dark-border"
                      >
                        <label className="flex items-center justify-between gap-3 px-3 py-2 bg-gray-50 dark:bg-dark-bg/40 rounded-t-xl cursor-pointer">
                          <span className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-dark-text">
                            <input
                              type="checkbox"
                              checked={todas}
                              onChange={(e) => alternar(ids, e.target.checked)}
                            />
                            Pago em {formatDate(dia)}
                            {lista[0].loja ? ` · ${lista[0].loja}` : ""}
                          </span>
                          <span className="text-sm font-semibold text-gray-900 dark:text-dark-text">
                            {formatCurrency(soma)}
                          </span>
                        </label>
                        <div className="divide-y divide-gray-100 dark:divide-dark-border/40">
                          {lista.map((p) => (
                            <label
                              key={p.id_parcela}
                              className="flex items-center justify-between gap-3 px-3 py-2 pl-8 text-sm cursor-pointer hover:bg-gray-50 dark:hover:bg-dark-bg/40"
                            >
                              <span className="flex items-center gap-2 text-gray-700 dark:text-dark-text">
                                <input
                                  type="checkbox"
                                  checked={marcadas.has(p.id_parcela)}
                                  onChange={(e) =>
                                    alternar([p.id_parcela], e.target.checked)
                                  }
                                />
                                {p.venda
                                  ? `Venda #${p.venda}`
                                  : p.descricao || "Parcela avulsa"}{" "}
                                · parcela {p.parcela ?? "—"}
                                {p.data_vencimento
                                  ? ` · venc. ${formatDate(p.data_vencimento)}`
                                  : ""}
                              </span>
                              <span className="text-gray-900 dark:text-dark-text">
                                {formatCurrency(Number(p.valor))}
                              </span>
                            </label>
                          ))}
                        </div>
                        {lista[0].ultimo_contato_em && (
                          <div className="px-3 py-1.5 text-[11px] text-gray-500 dark:text-dark-text-secondary border-t border-gray-100 dark:border-dark-border/40">
                            Seu último contato antes do pagamento:{" "}
                            {new Date(
                              lista[0].ultimo_contato_em,
                            ).toLocaleDateString("pt-BR")}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {grupos.length > 0 && (
                <label className="block">
                  <span className="text-xs font-semibold text-gray-700 dark:text-dark-text">
                    Como foi a cobrança (obrigatório)
                  </span>
                  <div className="mt-1">
                    <ModelosMensagem
                      modelos={MODELOS_PEDIDO_COBRADOR}
                      data={ultimaConversa(
                        selecionadas.length
                          ? selecionadas
                          : grupos.flatMap(([, ps]) => ps),
                      )}
                      onEscolher={setObservacao}
                    />
                  </div>
                  <textarea
                    value={observacao}
                    onChange={(e) => setObservacao(e.target.value)}
                    rows={2}
                    placeholder="Ex.: cobrei pelo WhatsApp dia 05/11, ele prometeu pagar na loja"
                    className="mt-1 w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-3 py-2 text-sm text-gray-900 dark:text-dark-text placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                  {temLacunaModelo(observacao) && (
                    <span className="mt-1 block text-xs text-amber-700 dark:text-amber-400">
                      {AVISO_LACUNA_MODELO}
                    </span>
                  )}
                </label>
              )}

              {erro && (
                <div className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
                  {erro}
                </div>
              )}

              {outras.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setVerOutras((v) => !v)}
                    className="flex items-center gap-1 text-xs text-gray-500 dark:text-dark-text-secondary hover:text-gray-700"
                  >
                    {verOutras || grupos.length === 0 ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    {grupos.length === 0
                      ? `${outras.length} ${outras.length === 1 ? "parcela paga que não pode ser pedida" : "parcelas pagas que não podem ser pedidas"}`
                      : `Outras ${outras.length} parcelas pagas que não podem ser pedidas`}
                  </button>
                  {(verOutras || grupos.length === 0) && (
                    <ul className="mt-1 space-y-0.5">
                      {outras.map((p) => (
                        <li
                          key={p.id_parcela}
                          className="text-[11px] text-gray-500 dark:text-dark-text-secondary"
                        >
                          {formatDate(p.data_pagamento)} ·{" "}
                          {p.venda
                            ? `venda #${p.venda}`
                            : p.descricao || "parcela avulsa"}{" "}
                          parcela {p.parcela ?? "—"} ·{" "}
                          {formatCurrency(Number(p.valor))} — {p.bloqueio}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {lotes.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-gray-700 dark:text-dark-text">
                    Seus pedidos deste cliente
                  </div>
                  <ul className="space-y-1">
                    {lotes.map((l) => (
                      <li
                        key={`${l.lote}${l.desfeita_em ? ":desfeito" : ""}`}
                        className="text-[11px] text-gray-600 dark:text-dark-text-secondary"
                      >
                        <span
                          className={`font-semibold ${
                            l.desfeita_em
                              ? "text-gray-500 dark:text-dark-text-secondary"
                              : l.decisao === "aprovado"
                                ? "text-teal-600 dark:text-teal-400"
                                : l.decisao === "recusado"
                                  ? "text-red-600 dark:text-red-400"
                                  : "text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          {l.desfeita_em
                            ? "Desfeito pelo gestor"
                            : l.decisao
                              ? ROTULO_DECISAO[l.decisao]
                              : "Em análise"}
                          {!l.desfeita_em &&
                            l.excecao &&
                            " (atribuído pelo gestor)"}
                        </span>{" "}
                        · pago em {formatDate(l.data_pagamento)} ·{" "}
                        {formatCurrency(round2(l.soma))} ({l.qtd}{" "}
                        {l.qtd === 1 ? "parcela" : "parcelas"})
                        {l.desfeita_motivo && (
                          <span className="text-gray-800 dark:text-dark-text">
                            {" "}
                            — motivo: {l.desfeita_motivo}
                          </span>
                        )}
                        {!l.desfeita_em && l.resposta && (
                          <span className="text-gray-800 dark:text-dark-text">
                            {" "}
                            — resposta: {l.resposta}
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
                {grupos.length > 0 ? "Cancelar" : "Fechar"}
              </button>
              {grupos.length > 0 && (
                <button
                  onClick={() => void enviar()}
                  disabled={!podeEnviar}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Send className="h-4 w-4" />
                  {salvando
                    ? "Enviando…"
                    : selecionadas.length > 0
                      ? `Pedir ${formatCurrency(total)} ao gestor`
                      : "Pedir ao gestor"}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default AtribuirPagamentoModal;
