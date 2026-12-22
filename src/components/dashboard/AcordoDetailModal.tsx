import React, { useEffect, useMemo, useRef, useState } from "react";
import SeletorData from "../common/SeletorData";
import ConfirmarDataPagamento from "../common/ConfirmarDataPagamento";
import {
  dataDePagamentoValida,
  DIAS_RETROATIVOS_PAGAMENTO,
  primeiraDataDePagamento,
} from "../../filters/acordoCalculo";
import { invalidarHistoricoCliente } from "../../utils/cacheHistoricoCliente";
import {
  X,
  CheckCircle2,
  AlertCircle,
  Ban,
  ChevronRight,
  Clock,
  Download,
} from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import { calculateOverdueDays, formatCurrency } from "../../utils/formatters";
import { nomeJuridicoCliente } from "../../utils/clienteNome";
import { todayLocalStr } from "../../config/visitStatus";
import { clientBalanceSplit } from "../../filters/clientStatus";
import { SaldoAberto } from "../common/SaldoAberto";
import {
  ACORDO_CANCEL_REASONS,
  ACORDO_CANCEL_REASON_OTHER,
  acordoCancelReasonLabel,
} from "../../config/acordoCancelReasons";
import {
  Acordo,
  AcordoParcela,
  AcordoPagamento,
  AcordoParcelaNoTitulo,
  AcordoTitulo,
} from "../../types";
import { gerarTermoAcordoPdf, nomeArquivoTermoAcordo } from "../../utils/termoAcordo";
import { lojaDosTitulos, resolverCredorAcordo } from "../../utils/credorAcordo";
import AcordoLancamentoCiclone from "./AcordoLancamentoCiclone";
import AvisoTopo from "../common/AvisoTopo";
import { useAuth } from "../../contexts/AuthContext";
import EscolhaCreditoAcordo, { OpcaoCredito } from "./EscolhaCreditoAcordo";

interface AcordoDetailModalProps {
  acordoId: string;
  onClose: () => void;
}

const STATUS_LABEL: Record<string, string> = {
  ativo: "Ativo",
  cumprido: "Cumprido",
  cancelado: "Cancelado",
  quebrado: "Quebrado",
};

const STATUS_COLOR: Record<string, string> = {
  ativo: "bg-blue-50 text-blue-600 border-blue-100",
  cumprido: "bg-green-50 text-green-600 border-green-100",
  cancelado: "bg-gray-100 text-gray-600 border-gray-200",
  quebrado: "bg-red-50 text-red-600 border-red-100",
};

// Atalhos do motivo da troca de crédito (16/12): preenchem o campo, que
// continua obrigatório e editável.
const MOTIVOS_TROCA_CREDITO = [
  "Responsável negociou",
  "Lançado no nome errado",
] as const;

const AcordoDetailModal: React.FC<AcordoDetailModalProps> = ({
  acordoId,
  onClose,
}) => {
  const {
    fetchAcordoDetalhe,
    registrarPagamentoAcordo,
    cancelarAcordo,
    getClientGroups,
    cadastroCredor,
    clientesRegistry,
    corrigirCreditoPagamentoAcordo,
    users,
  } = useCollection();
  const { user } = useAuth();
  const isGestor = user?.type === "manager";
  const nomeUsuario = (id?: string | null) =>
    (id && users.find((u) => u.id === id)?.name) || "—";

  const [acordo, setAcordo] = useState<Acordo | null>(null);
  const [titulos, setTitulos] = useState<AcordoTitulo[]>([]);
  const [parcelas, setParcelas] = useState<AcordoParcela[]>([]);
  const [pagamentos, setPagamentos] = useState<AcordoPagamento[]>([]);
  // Parcela quitada no título do Ciclone (16/12): conta como paga.
  const [noTitulo, setNoTitulo] = useState<Map<string, AcordoParcelaNoTitulo>>(
    new Map(),
  );
  const [noTituloFalhou, setNoTituloFalhou] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [payingParcelaId, setPayingParcelaId] = useState<string | null>(null);
  const [payValue, setPayValue] = useState("");
  const [payDate, setPayDate] = useState(todayLocalStr());
  const [confirmarDataAberto, setConfirmarDataAberto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelMotivoKey, setCancelMotivoKey] = useState("");
  const [cancelObservacao, setCancelObservacao] = useState("");
  // Acordo com pagamento: o que fazer com ele ao cancelar (obrigatorio).
  const [cancelDestino, setCancelDestino] = useState<
    "estornar" | "manter" | ""
  >("");
  const [showQuitadas, setShowQuitadas] = useState(false);
  const [showTitulosOrigem, setShowTitulosOrigem] = useState(false);
  const [baixandoTermo, setBaixandoTermo] = useState(false);
  // Item 129: gestor escolhe para quem conta o pagamento da parcela (acordo
  // de outro cobrador) e troca o de um pagamento já lançado.
  const [payCredito, setPayCredito] = useState<string | null>(null);
  const [trocandoId, setTrocandoId] = useState<string | null>(null);
  const [trocaPara, setTrocaPara] = useState<string | null>(null);
  const [trocaMotivo, setTrocaMotivo] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const detalhe = await fetchAcordoDetalhe(acordoId);
      setAcordo(detalhe.acordo);
      setTitulos(detalhe.titulos);
      setParcelas(detalhe.parcelas);
      setPagamentos(detalhe.pagamentos);
      setNoTitulo(
        new Map(detalhe.noTitulo.map((t) => [t.acordoParcelaId, t])),
      );
      setNoTituloFalhou(detalhe.noTituloFalhou);
    } catch (err) {
      setError(
        "Falha ao carregar acordo: " +
          (err instanceof Error ? err.message : "erro"),
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acordoId]);

  // Liquido ja pago no acordo (estornos entram negativos).
  const totalPagoNoAcordo = pagamentos.reduce((s, p) => s + p.valorPago, 0);
  const acordoTemPagamento = totalPagoNoAcordo > 0.009;

  const saldoDaParcela = (parcelaId: string, valorParcela: number) =>
    valorParcela -
    pagamentos
      .filter((p) => p.acordoParcelaId === parcelaId)
      .reduce((sum, p) => sum + p.valorPago, 0);

  const gruposTitulosPorVenda = useMemo(() => {
    const map = new Map<
      number,
      { saleLabel: string; titulos: AcordoTitulo[] }
    >();
    titulos.forEach((t) => {
      const key = t.saleNumber ?? -1;
      const grupo = map.get(key);
      if (grupo) grupo.titulos.push(t);
      else
        map.set(key, {
          saleLabel: t.saleLabel || `Título ${t.collectionId}`,
          titulos: [t],
        });
    });
    return Array.from(map.entries()).map(([saleKey, g]) => ({
      saleKey,
      ...g,
    }));
  }, [titulos]);

  const openPayForm = (parcela: AcordoParcela) => {
    setPayingParcelaId(parcela.id);
    setPayValue(saldoDaParcela(parcela.id, parcela.valorParcela).toFixed(2));
    setPayDate(todayLocalStr());
    setPayCredito(null);
    setError("");
  };

  // Gestor registrando parcela de acordo de outro cobrador: escolhe para
  // quem conta (nada marcado). Acordo dele mesmo: conta para ele.
  const escolheCreditoPagamento =
    isGestor && !!acordo && !!user && acordo.collectorId !== user.id;
  const opcoesCreditoPagamento: OpcaoCredito[] =
    escolheCreditoPagamento && acordo && user
      ? [
          {
            id: acordo.collectorId,
            nome: nomeUsuario(acordo.collectorId),
            dica: "Responsável do acordo — entra no desempenho e na meta dele",
          },
          { id: user.id, nome: `Eu (${user.name})`, dica: "Fica no seu nome" },
        ]
      : [];

  // Para quem um pagamento já lançado pode passar a contar (mesma regra da
  // RPC corrigir_credito_pagamento_acordo), sem quem já tem o crédito.
  const opcoesTroca = (pg: AcordoPagamento): OpcaoCredito[] => {
    if (!acordo || !user) return [];
    const vistos = new Set<string>();
    const lista: OpcaoCredito[] = [];
    const add = (id: string | null | undefined, dica: string) => {
      if (!id || vistos.has(id) || id === pg.collectorId) return;
      vistos.add(id);
      lista.push({ id, nome: id === user.id ? `Eu (${user.name})` : nomeUsuario(id), dica });
    };
    add(acordo.collectorId, "Responsável do acordo");
    add(pg.registradoPorId, "Quem registrou o pagamento");
    add(user.id, "Fica no seu nome");
    return lista;
  };

  // Troca de crédito como etapa do próprio modal (16/12, pedido do usuário:
  // nada de modal empilhado). Guarda a rolagem das parcelas para voltar no
  // mesmo ponto.
  const corpoRef = useRef<HTMLDivElement>(null);
  const rolagemAntesDaTroca = useRef<number | null>(null);
  const abrirTroca = (pg: AcordoPagamento) => {
    rolagemAntesDaTroca.current = corpoRef.current?.scrollTop ?? 0;
    setTrocandoId(pg.id);
    setTrocaPara(null);
    setTrocaMotivo("");
    setError("");
    corpoRef.current?.scrollTo({ top: 0 });
  };
  const fecharTroca = () => {
    setTrocandoId(null);
    setError("");
  };

  const confirmarTroca = async () => {
    if (!trocandoId || !trocaPara) {
      setError("Escolha para quem o pagamento passa a contar.");
      return;
    }
    if (!trocaMotivo.trim()) {
      setError("Informe o motivo da troca.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await corrigirCreditoPagamentoAcordo({
        acordoPagamentoId: trocandoId,
        creditoPara: trocaPara,
        motivo: trocaMotivo.trim(),
      });
      setTrocandoId(null);
      invalidarHistoricoCliente(acordo?.clientDocument);
      await load();
    } catch (err) {
      setError(
        "Falha ao trocar: " + (err instanceof Error ? err.message : "erro"),
      );
    } finally {
      setSaving(false);
    }
  };

  /** `dataConfirmada`: ja passou pelo "Tem certeza?" da data (22/12). */
  const confirmPayment = async (dataConfirmada = false) => {
    if (!payingParcelaId) return;
    const valor = parseFloat(payValue);
    if (!(valor > 0)) {
      setError("Valor do pagamento deve ser positivo.");
      return;
    }
    if (escolheCreditoPagamento && !payCredito) {
      setError("Escolha para quem conta o pagamento.");
      return;
    }
    const hoje = todayLocalStr();
    if (!dataDePagamentoValida(payDate, hoje)) {
      setError(
        `A data do pagamento precisa ser de até ${DIAS_RETROATIVOS_PAGAMENTO} dias atrás, sem data futura.`,
      );
      return;
    }
    if (payDate !== hoje && !dataConfirmada) {
      setConfirmarDataAberto(true);
      return;
    }
    setConfirmarDataAberto(false);
    setSaving(true);
    setError("");
    try {
      await registrarPagamentoAcordo({
        acordoParcelaId: payingParcelaId,
        valorPago: valor,
        dataPagamento: payDate,
        creditoPara: escolheCreditoPagamento ? payCredito : null,
      });
      setPayingParcelaId(null);
      invalidarHistoricoCliente(acordo?.clientDocument);
      await load();
    } catch (err) {
      setError(
        "Falha ao registrar pagamento: " +
          (err instanceof Error ? err.message : "erro"),
      );
    } finally {
      setSaving(false);
    }
  };

  const baixarTermo = async () => {
    if (!acordo) return;
    setBaixandoTermo(true);
    setError("");
    try {
      const clientGroup = getClientGroups().find(
        (g) => g.document === acordo.clientDocument,
      );
      const endereco = clientGroup
        ? [
            [clientGroup.address, clientGroup.number]
              .filter(Boolean)
              .join(", "),
            clientGroup.complemento,
            clientGroup.neighborhood,
            clientGroup.cep ? `CEP: ${clientGroup.cep}` : "",
            [clientGroup.city, clientGroup.state].filter(Boolean).join("/"),
          ]
            .filter(Boolean)
            .join(", ")
        : "";
      const pdf = await gerarTermoAcordoPdf({
        acordo,
        titulos,
        parcelas,
        // Loja dos títulos, com os dados vigentes quando o acordo foi
        // criado (trocar a chave hoje não muda o Termo de ontem).
        empresa: resolverCredorAcordo(
          cadastroCredor,
          lojaDosTitulos(titulos),
          acordo.createdAt,
        ),
        devedor: {
          // Razao social do CPF/CNPJ (ERP) quando existe; senao o nome
          // gravado no acordo.
          nome: nomeJuridicoCliente(
            clientesRegistry.get(acordo.clientDocument)?.razao_social,
            acordo.clientName || clientGroup?.client || acordo.clientDocument,
          ),
          documento: acordo.clientDocument,
          endereco: endereco || "endereço não informado",
        },
      });
      pdf.save(nomeArquivoTermoAcordo(acordo));
    } catch (err) {
      setError(
        "Falha ao gerar o Termo de Acordo: " +
          (err instanceof Error ? err.message : "erro"),
      );
    } finally {
      setBaixandoTermo(false);
    }
  };

  // Redesenho 09/12: uma lista de parcelas (entrada inclusive) com os
  // pagamentos de cada uma, e o dinheiro num quadro só, com o saldo em
  // Vencido x A vencer (clientBalanceSplit, a mesma regra da carteira).
  const hojeStr = todayLocalStr();
  const linhasParcelas = [...parcelas]
    .sort((a, b) => a.numero - b.numero)
    .map((p) => {
      const saldoApp = saldoDaParcela(p.id, p.valorParcela);
      // 16/12: quitada no título do Ciclone (paga na venda pelo app ou
      // baixada no ERP) conta como paga. Vale o maior lado, nunca a soma: a
      // entrada costuma estar paga nos dois.
      const titulo = noTitulo.get(p.id);
      const pagaNoTitulo = saldoApp > 0.01 && !!titulo?.quitada;
      const saldo = pagaNoTitulo ? 0 : saldoApp;
      const paga = saldo <= 0.01;
      const pagsDaParcela = pagamentos
        .filter((pg) => pg.acordoParcelaId === p.id && !pg.estornoDe)
        .sort((a, b) =>
          (a.dataPagamento + a.createdAt).localeCompare(
            b.dataPagamento + b.createdAt,
          ),
        );
      return {
        parcela: p,
        saldo,
        paga,
        pago: p.valorParcela - saldo,
        atraso: paga ? 0 : calculateOverdueDays(p.dataVencimento),
        pagamentos: pagsDaParcela,
        pagaNoTitulo: pagaNoTitulo ? titulo : undefined,
        ultimaData: pagaNoTitulo
          ? (titulo?.dataRecebimento ?? null)
          : pagsDaParcela.length > 0
            ? pagsDaParcela[pagsDaParcela.length - 1].dataPagamento
            : null,
      };
    });
  // Pago exibido = app + o que só o título quitou (sem contar duas vezes).
  const totalPagoExibido = linhasParcelas.reduce((s, l) => s + l.pago, 0);
  type LinhaParcela = (typeof linhasParcelas)[number];
  const totalParcelas = linhasParcelas.reduce(
    (s, l) => s + l.parcela.valorParcela,
    0,
  );
  const linhasPagas = linhasParcelas.filter((l) => l.paga);
  // Muitas pagas: agrupa numa linha que abre (as em aberto ficam à vista).
  const agrupaPagas = linhasPagas.length > 2;
  const saldoSplit = acordo
    ? clientBalanceSplit(
        { document: acordo.clientDocument, sales: [] },
        new Map([
          [
            acordo.clientDocument,
            linhasParcelas
              .filter((l) => !l.paga)
              .map((l) => ({
                dataVencimento: l.parcela.dataVencimento,
                saldo: l.saldo,
              })),
          ],
        ]),
      )
    : { vencido: 0, aVencer: 0 };
  // Cancelado/cumprido: o que falta não é mais cobrado no acordo.
  const mostraSaldo =
    acordo?.status === "ativo" || acordo?.status === "quebrado";
  const proximaParcela = linhasParcelas.find((l) => !l.paga);
  const pctDoTotal = (v: number) =>
    totalParcelas > 0 ? Math.max(0, Math.min(100, (v / totalParcelas) * 100)) : 0;
  const estornadoDe = (id: string) =>
    pagamentos
      .filter((e) => e.estornoDe === id)
      .reduce((s, e) => s + e.valorPago, 0);
  const dataBr = (d: string) =>
    new Date(d + "T00:00:00").toLocaleDateString("pt-BR");

  // Etapa "para quem conta": o pagamento escolhido e a parcela dele.
  const pgTroca = trocandoId
    ? pagamentos.find((pg) => pg.id === trocandoId)
    : undefined;
  const linhaTroca = pgTroca
    ? linhasParcelas.find((l) => l.parcela.id === pgTroca.acordoParcelaId)
    : undefined;
  // Volta da etapa: parcelas na mesma rolagem (depois de recarregar, se
  // a troca foi confirmada).
  useEffect(() => {
    if (trocandoId || loading || rolagemAntesDaTroca.current === null) return;
    const topo = rolagemAntesDaTroca.current;
    rolagemAntesDaTroca.current = null;
    requestAnimationFrame(() => corpoRef.current?.scrollTo({ top: topo }));
  }, [trocandoId, loading]);

  // Formulário de cancelamento abre no fim da rolagem: leva até ele.
  const cancelFormRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (showCancelForm)
      cancelFormRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [showCancelForm]);

  const fecharCancelamento = () => {
    setShowCancelForm(false);
    setCancelMotivoKey("");
    setCancelObservacao("");
    setCancelDestino("");
    setError("");
  };

  const confirmCancelar = async () => {
    if (!cancelMotivoKey) {
      setError("Selecione um motivo de cancelamento.");
      return;
    }
    const observacao = cancelObservacao.trim();
    if (cancelMotivoKey === ACORDO_CANCEL_REASON_OTHER && !observacao) {
      setError("Descreva o motivo do cancelamento.");
      return;
    }
    if (acordoTemPagamento && !cancelDestino) {
      setError("Escolha o que fazer com o valor já pago neste acordo.");
      return;
    }
    const label = acordoCancelReasonLabel(cancelMotivoKey);
    const motivo =
      cancelMotivoKey === ACORDO_CANCEL_REASON_OTHER
        ? observacao
        : observacao
          ? `${label} — ${observacao}`
          : label;

    setSaving(true);
    setError("");
    try {
      await cancelarAcordo(
        acordoId,
        motivo,
        acordoTemPagamento && cancelDestino ? cancelDestino : undefined,
      );
      invalidarHistoricoCliente(acordo?.clientDocument);
      onClose();
    } catch (err) {
      setError(
        "Falha ao cancelar acordo: " +
          (err instanceof Error ? err.message : "erro"),
      );
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[100]">
      <div className="bg-white dark:bg-dark-bg rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden border border-gray-200 dark:border-dark-border animate-in fade-in zoom-in duration-200 max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-gray-100 dark:border-dark-border flex items-center justify-between bg-gray-50 dark:bg-dark-bg-secondary shrink-0">
          <div>
            <h3 className="font-bold text-gray-900 dark:text-dark-text">
              Acordo{acordo ? ` — ${acordo.clientName || acordo.clientDocument}` : ""}
            </h3>
            {acordo && (
              <div className="flex items-center gap-2 mt-1">
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_COLOR[acordo.status]}`}
                >
                  {STATUS_LABEL[acordo.status]}
                </span>
                <span className="text-[10px] font-mono text-gray-400">
                  Nº {acordo.id.slice(0, 8).toUpperCase()}
                </span>
              </div>
            )}
            {acordo && (
              <p className="text-[11px] text-gray-500 dark:text-dark-text-secondary mt-1">
                Responsável{" "}
                <strong className="text-gray-700 dark:text-dark-text">
                  {nomeUsuario(acordo.collectorId)}
                </strong>
                {" · criado em "}
                {new Date(acordo.createdAt).toLocaleDateString("pt-BR")}
                {acordo.createdById && acordo.createdById !== acordo.collectorId
                  ? ` por ${nomeUsuario(acordo.createdById)}`
                  : ""}
                {acordo.formaPagamentoParcelas
                  ? ` · ${acordo.formaPagamentoParcelas}`
                  : ""}
              </p>
            )}
            {acordo?.motivoCancelamento && (
              <p className="text-[11px] text-gray-500 dark:text-dark-text-secondary italic mt-0.5">
                Motivo: {acordo.motivoCancelamento}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {acordo && (
              <button
                onClick={baixarTermo}
                disabled={baixandoTermo}
                title="Baixar Termo de Acordo"
                className="p-2 hover:bg-gray-200 dark:hover:bg-dark-bg-tertiary rounded-full transition-colors disabled:opacity-50"
              >
                {baixandoTermo ? (
                  <div className="w-5 h-5 border-2 border-gray-300 border-t-gray-600 rounded-full animate-spin" />
                ) : (
                  <Download className="w-5 h-5 text-gray-500" />
                )}
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 hover:bg-gray-200 dark:hover:bg-dark-bg-tertiary rounded-full transition-colors"
            >
              <X className="w-5 h-5 text-gray-500" />
            </button>
          </div>
        </div>

        <div
          ref={corpoRef}
          className="p-6 space-y-5 overflow-y-auto minimal-scrollbar"
        >
          {/* Erro desce do topo (toast, 03/12): nao empurra o formulario. */}
          <AvisoTopo mensagem={error} onFechar={() => setError("")} />

          {loading ? (
            <div className="flex justify-center py-10">
              <div className="w-8 h-8 border-2 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
            </div>
          ) : acordo && pgTroca ? (
            // Etapa "para quem conta" (16/12): ocupa o corpo do modal.
            <div className="space-y-4">
              <p className="text-sm font-bold text-gray-900 dark:text-dark-text">
                Para quem conta este pagamento
              </p>
              <div className="p-3 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg-secondary space-y-1">
                <p className="text-sm text-gray-800 dark:text-dark-text">
                  {linhaTroca
                    ? `Parcela #${linhaTroca.parcela.numero}${linhaTroca.parcela.numero === 1 ? " (entrada)" : ""} · `
                    : ""}
                  <strong className="tabular-nums">
                    {formatCurrency(pgTroca.valorPago)}
                  </strong>
                  {" · "}
                  {dataBr(pgTroca.dataPagamento)}
                </p>
                <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                  Hoje conta para{" "}
                  <strong className="text-gray-700 dark:text-dark-text">
                    {nomeUsuario(pgTroca.collectorId)}
                  </strong>
                  {pgTroca.registradoPorId &&
                    pgTroca.registradoPorId !== pgTroca.collectorId &&
                    ` · registrado por ${nomeUsuario(pgTroca.registradoPorId)}`}
                </p>
              </div>
              <EscolhaCreditoAcordo
                titulo="Passa a contar para:"
                opcoes={opcoesTroca(pgTroca)}
                escolhido={trocaPara}
                onEscolher={setTrocaPara}
              />
              <div className="space-y-2">
                <p className="text-xs font-bold text-gray-400">
                  Motivo (obrigatório)
                </p>
                <div className="flex flex-wrap gap-2">
                  {MOTIVOS_TROCA_CREDITO.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTrocaMotivo(m)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                        trocaMotivo === m
                          ? "border-teal-500 bg-teal-50 text-teal-700 dark:bg-teal-900/20 dark:text-teal-300"
                          : "border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-dark-border dark:text-dark-text-secondary dark:hover:bg-dark-bg-tertiary"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={trocaMotivo}
                  onChange={(e) => setTrocaMotivo(e.target.value)}
                  placeholder="Ou escreva o motivo"
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                />
              </div>
              <p className="text-[11px] text-gray-400">
                Muda só para quem o pagamento conta (desempenho e meta). Valor
                e data não mudam; a troca fica registrada.
              </p>
            </div>
          ) : acordo ? (
            <>
              {/* 1. Dinheiro do acordo num quadro só (09/12): total, barra
                  Pago / Vencido / A vencer e a próxima parcela. */}
              <div className="p-4 rounded-xl border border-gray-200 dark:border-dark-border space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                    <strong className="text-lg text-gray-900 dark:text-dark-text tabular-nums">
                      {formatCurrency(totalParcelas)}
                    </strong>{" "}
                    em {parcelas.length}{" "}
                    {parcelas.length === 1 ? "parcela" : "parcelas"}
                  </p>
                  <span className="text-xs text-gray-500 dark:text-dark-text-secondary shrink-0">
                    {linhasPagas.length}/{parcelas.length} pagas
                  </span>
                </div>
                <div
                  className="h-2.5 rounded-full bg-gray-200 dark:bg-dark-bg-tertiary overflow-hidden flex"
                  title="Verde: pago · Vermelho: vencido · Cinza: a vencer"
                >
                  <div
                    className="h-full bg-green-500"
                    style={{ width: `${pctDoTotal(totalPagoExibido)}%` }}
                  />
                  {mostraSaldo && (
                    <div
                      className="h-full bg-red-500"
                      style={{ width: `${pctDoTotal(saldoSplit.vencido)}%` }}
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400 border border-green-200/40">
                    <CheckCircle2 className="h-3 w-3 mr-1.5" />
                    Pago {formatCurrency(totalPagoExibido)}
                  </span>
                  {mostraSaldo && <SaldoAberto saldo={saldoSplit} />}
                </div>
                {mostraSaldo && proximaParcela && (
                  <p
                    className={`text-xs ${
                      proximaParcela.atraso > 0
                        ? "text-red-600 dark:text-red-400 font-semibold"
                        : "text-gray-600 dark:text-dark-text-secondary"
                    }`}
                  >
                    Próxima: #{proximaParcela.parcela.numero} ·{" "}
                    {dataBr(proximaParcela.parcela.dataVencimento)} ·{" "}
                    {formatCurrency(proximaParcela.saldo)}
                    {proximaParcela.atraso > 0 &&
                      ` · vencida há ${proximaParcela.atraso} ${proximaParcela.atraso === 1 ? "dia" : "dias"}`}
                  </p>
                )}
                {acordo.status === "cancelado" && (
                  <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                    Acordo cancelado: as parcelas em aberto não são mais
                    cobradas por ele.
                  </p>
                )}
              </div>

              {/* 2. Parcelas, entrada inclusive, com os pagamentos de cada
                  uma. O gestor vê para quem cada pagamento conta e troca. */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-gray-400">Parcelas</p>
                {noTituloFalhou && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    Não deu para conferir o título do Ciclone agora: parcela
                    paga lá pode aparecer em aberto. Feche e abra de novo.
                  </p>
                )}
                <div className="border border-gray-200 dark:border-dark-border rounded-xl divide-y divide-gray-100 dark:divide-dark-border overflow-hidden">
                  {agrupaPagas && (
                    <button
                      type="button"
                      onClick={() => setShowQuitadas((v) => !v)}
                      className="w-full flex items-center justify-between px-3 py-2 text-xs font-bold text-gray-500 dark:text-dark-text-secondary bg-gray-50 dark:bg-dark-bg-secondary hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary transition-colors"
                    >
                      <span className="flex items-center gap-1.5">
                        <ChevronRight
                          className={`w-3.5 h-3.5 transition-transform ${showQuitadas ? "rotate-90" : ""}`}
                        />
                        <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
                        {linhasPagas.length} parcelas pagas
                      </span>
                      <span className="text-green-600 tabular-nums">
                        {formatCurrency(
                          linhasPagas.reduce((s, l) => s + l.pago, 0),
                        )}
                      </span>
                    </button>
                  )}
                  {linhasParcelas
                    .filter((l) => !agrupaPagas || !l.paga || showQuitadas)
                    .map((l: LinhaParcela) => {
                      const p = l.parcela;
                      const vencida = l.atraso > 0;
                      const parcial = !l.paga && l.pago > 0.01;
                      const situacao = l.paga
                        ? `paga${l.ultimaData ? ` em ${dataBr(l.ultimaData)}` : ""}${
                            l.pagaNoTitulo
                              ? ` · no título ${l.pagaNoTitulo.numeroTitulo}`
                              : ""
                          }`
                        : [
                            parcial
                              ? `pago ${formatCurrency(l.pago)} · resta ${formatCurrency(l.saldo)}`
                              : "",
                            vencida
                              ? `vencida há ${l.atraso} ${l.atraso === 1 ? "dia" : "dias"}`
                              : p.dataVencimento === hojeStr
                                ? "vence hoje"
                                : parcial
                                  ? ""
                                  : "a vencer",
                          ]
                            .filter(Boolean)
                            .join(" · ");
                      return (
                        <div key={p.id}>
                          <div className="flex items-center gap-2 px-3 py-2 text-sm">
                            {l.paga ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0 text-green-600" />
                            ) : vencida ? (
                              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                            ) : (
                              <Clock className="w-4 h-4 shrink-0 text-gray-400" />
                            )}
                            <span className="w-7 shrink-0 text-xs text-gray-400">
                              #{p.numero}
                            </span>
                            <span className="w-20 shrink-0 text-xs text-gray-500 dark:text-dark-text-secondary">
                              {dataBr(p.dataVencimento)}
                            </span>
                            <span className="flex-1 min-w-0">
                              <span className="font-bold text-gray-900 dark:text-dark-text tabular-nums">
                                {formatCurrency(p.valorParcela)}
                              </span>
                              <span
                                className={`block text-[11px] ${
                                  l.paga
                                    ? "text-green-600 dark:text-green-400"
                                    : vencida
                                      ? "text-red-600 dark:text-red-400"
                                      : "text-gray-500 dark:text-dark-text-secondary"
                                }`}
                              >
                                {p.numero === 1 ? "entrada · " : ""}
                                {situacao}
                              </span>
                            </span>
                            {acordo.status === "ativo" && !l.paga && (
                              <button
                                onClick={() => openPayForm(p)}
                                className="shrink-0 px-2.5 py-1 bg-indigo-600 text-white text-xs font-bold rounded-lg hover:bg-indigo-700"
                              >
                                Pagar
                              </button>
                            )}
                          </div>

                          {isGestor && l.pagamentos.length > 0 && (
                            <div className="pl-12 pr-3 pb-2 space-y-1.5">
                              {l.pagamentos.map((pg) => {
                                const estornado = estornadoDe(pg.id);
                                const opcoes = opcoesTroca(pg);
                                return (
                                  <div key={pg.id} className="space-y-2">
                                    <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-dark-text-secondary">
                                      <span className="tabular-nums shrink-0">
                                        {formatCurrency(pg.valorPago)} em{" "}
                                        {dataBr(pg.dataPagamento)}
                                        {estornado < -0.009 &&
                                          ` (estornado ${formatCurrency(-estornado)})`}
                                      </span>
                                      <span
                                        className="flex-1 min-w-0 truncate"
                                        title={
                                          pg.registradoPorId &&
                                          pg.registradoPorId !== pg.collectorId
                                            ? `Registrado por ${nomeUsuario(pg.registradoPorId)}`
                                            : undefined
                                        }
                                      >
                                        · conta para{" "}
                                        <strong className="text-gray-700 dark:text-dark-text">
                                          {nomeUsuario(pg.collectorId)}
                                        </strong>
                                      </span>
                                      {opcoes.length > 0 && (
                                        <button
                                          type="button"
                                          onClick={() => abrirTroca(pg)}
                                          className="shrink-0 px-2 py-0.5 border border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-text-secondary text-[11px] font-bold rounded-lg hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
                                        >
                                          Trocar
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {payingParcelaId === p.id && escolheCreditoPagamento && (
                            <div className="px-3 pb-2">
                              <EscolhaCreditoAcordo
                                titulo="Este pagamento conta para:"
                                opcoes={opcoesCreditoPagamento}
                                escolhido={payCredito}
                                onEscolher={setPayCredito}
                              />
                            </div>
                          )}
                          {payingParcelaId === p.id && (
                            <div className="px-3 pb-3 flex items-end gap-2">
                              <div className="flex-1">
                                <label className="text-[10px] font-bold text-gray-400">
                                  Valor pago
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min={0}
                                  value={payValue}
                                  onChange={(e) => setPayValue(e.target.value)}
                                  className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                                />
                              </div>
                              <div className="flex-1">
                                <label className="text-[10px] font-bold text-gray-400">
                                  Data
                                </label>
                                <SeletorData
                                  campo
                                  valor={payDate}
                                  min={primeiraDataDePagamento(hojeStr)}
                                  max={hojeStr}
                                  onChange={setPayDate}
                                  titulo="Data do pagamento"
                                  ariaLabel="Data do pagamento"
                                />
                              </div>
                              <button
                                onClick={() => void confirmPayment()}
                                disabled={
                                  saving ||
                                  (escolheCreditoPagamento && !payCredito)
                                }
                                className="px-3 py-2 bg-green-600 text-white text-xs font-bold rounded-lg hover:bg-green-700 disabled:opacity-50"
                              >
                                Confirmar
                              </button>
                              <button
                                onClick={() => setPayingParcelaId(null)}
                                className="px-3 py-2 text-gray-500 text-xs font-bold"
                              >
                                Cancelar
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* 3. Títulos de origem (uma vez só, fechado). */}
              {titulos.length > 0 && (
                <div className="border border-gray-200 dark:border-dark-border rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowTitulosOrigem((v) => !v)}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-bold text-gray-500 dark:text-dark-text-secondary bg-gray-50 dark:bg-dark-bg-secondary hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary transition-colors"
                  >
                    <span className="flex items-center gap-1.5">
                      <ChevronRight
                        className={`w-3.5 h-3.5 transition-transform ${showTitulosOrigem ? "rotate-90" : ""}`}
                      />
                      Títulos de origem ({titulos.length})
                    </span>
                    <span className="tabular-nums">
                      negociado {formatCurrency(acordo.valorNegociado)}
                    </span>
                  </button>
                  {showTitulosOrigem && (
                    <div className="divide-y divide-gray-100 dark:divide-dark-border">
                      {gruposTitulosPorVenda.map((grupo) => (
                        <div key={grupo.saleKey}>
                          <p className="px-3 py-1.5 text-[11px] font-bold text-gray-400 bg-gray-50 dark:bg-dark-bg-secondary uppercase tracking-wide">
                            {grupo.saleLabel}
                          </p>
                          <div className="divide-y divide-gray-50 dark:divide-dark-border">
                            {grupo.titulos.map((t) => {
                              const temEncargo =
                                t.multaValor > 0 ||
                                t.jurosValor > 0 ||
                                t.descontoValor > 0;
                              const totalFinal =
                                t.saldoNoMomento +
                                t.multaValor +
                                t.jurosValor -
                                t.descontoValor;
                              return (
                                <div
                                  key={t.id}
                                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-gray-600 dark:text-dark-text-secondary"
                                >
                                  <div className="flex-1 min-w-0">
                                    <span>
                                      Título {t.collectionId}
                                      {t.vencimentoOriginal &&
                                        ` — venc. original ${dataBr(t.vencimentoOriginal)}`}
                                    </span>
                                    {temEncargo && (
                                      <p className="text-[10px] text-gray-400">
                                        Saldo {formatCurrency(t.saldoNoMomento)}
                                        {t.multaValor > 0 &&
                                          ` + multa ${formatCurrency(t.multaValor)}`}
                                        {t.jurosValor > 0 &&
                                          ` + juros ${formatCurrency(t.jurosValor)}`}
                                        {t.descontoValor > 0 &&
                                          ` − desconto ${formatCurrency(t.descontoValor)}`}
                                      </p>
                                    )}
                                  </div>
                                  <span className="font-bold text-gray-700 dark:text-dark-text shrink-0">
                                    {formatCurrency(totalFinal)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 4. No sistema (ERP): retaguarda, no fim e compacto. */}
              <div className="space-y-1.5">
                <AcordoLancamentoCiclone acordoId={acordo.id} />
                <AcordoLancamentoCiclone acordoId={acordo.id} sistema="ssotica" />
              </div>
              {acordo.status === "ativo" &&
                (showCancelForm ? (
                  <div
                    ref={cancelFormRef}
                    className="border border-red-200 rounded-xl p-3 space-y-2"
                  >
                    <label className="text-xs font-bold text-gray-400">
                      Motivo do cancelamento (obrigatório)
                    </label>
                    <select
                      value={cancelMotivoKey}
                      onChange={(e) => setCancelMotivoKey(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                      autoFocus
                    >
                      <option value="">Selecione um motivo...</option>
                      {ACORDO_CANCEL_REASONS.map((r) => (
                        <option key={r.key} value={r.key}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                    <label className="text-xs font-bold text-gray-400">
                      Observação{" "}
                      {cancelMotivoKey === ACORDO_CANCEL_REASON_OTHER
                        ? "(obrigatória)"
                        : "(opcional)"}
                    </label>
                    <textarea
                      value={cancelObservacao}
                      onChange={(e) => setCancelObservacao(e.target.value)}
                      rows={2}
                      className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                      placeholder={
                        cancelMotivoKey === ACORDO_CANCEL_REASON_OTHER
                          ? "Descreva o motivo do cancelamento"
                          : "Detalhe adicional, se precisar"
                      }
                    />
                    {acordoTemPagamento && (
                      <div className="space-y-1.5 pt-1">
                        <p className="text-xs font-bold text-gray-400">
                          Já foi pago {formatCurrency(totalPagoNoAcordo)} neste
                          acordo. O que fazer com esse valor? (obrigatório)
                        </p>
                        {(
                          [
                            [
                              "estornar",
                              "Estornar",
                              "O acordo vai ser refeito (a entrada será lançada de novo no acordo novo) ou o pagamento não aconteceu. A dívida volta ao valor de antes.",
                            ],
                            [
                              "manter",
                              "Manter como recebido",
                              "O cliente pagou e desistiu do acordo. O valor pago (inclusive os juros) abate a dívida.",
                            ],
                          ] as const
                        ).map(([valor, titulo, explicacao]) => (
                          <label
                            key={valor}
                            className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer text-sm ${
                              cancelDestino === valor
                                ? "border-red-300 bg-red-50 dark:bg-red-900/10"
                                : "border-gray-200 dark:border-dark-border"
                            }`}
                          >
                            <input
                              type="radio"
                              name="cancel-destino"
                              className="mt-1"
                              checked={cancelDestino === valor}
                              onChange={() => setCancelDestino(valor)}
                            />
                            <span>
                              <span className="font-bold text-gray-800 dark:text-dark-text">
                                {titulo}
                              </span>
                              <span className="block text-xs text-gray-500">
                                {explicacao}
                              </span>
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null)}
            </>
          ) : null}
        </div>

        {/* Rodapé fixo (09/12, pedido do usuário): Voltar + Cancelar acordo
            sempre à vista, sem rolar até o fim. Com o formulário aberto,
            vira Voltar (fecha o formulário) + Confirmar cancelamento. */}
        <div className="px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4 border-t border-gray-100 dark:border-dark-border shrink-0 flex items-center gap-2 bg-white dark:bg-dark-bg">
          {pgTroca && !loading ? (
            // Etapa da troca: Voltar (às parcelas) + Confirmar troca.
            <>
              <button
                type="button"
                onClick={fecharTroca}
                disabled={saving}
                className="flex-1 px-4 py-3 border border-gray-200 text-gray-600 font-bold rounded-xl hover:bg-gray-50 transition-all disabled:opacity-50 dark:border-dark-border dark:text-dark-text-secondary dark:hover:bg-dark-bg-tertiary"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={confirmarTroca}
                disabled={saving || !trocaPara || !trocaMotivo.trim()}
                className="flex-[2] px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition-all disabled:opacity-50"
              >
                {saving ? "Salvando..." : "Confirmar troca"}
              </button>
            </>
          ) : (
          <>
          <button
            type="button"
            onClick={showCancelForm ? fecharCancelamento : onClose}
            disabled={saving}
            className="flex-1 px-4 py-3 border border-gray-200 text-gray-600 font-bold rounded-xl hover:bg-gray-50 transition-all disabled:opacity-50 dark:border-dark-border dark:text-dark-text-secondary dark:hover:bg-dark-bg-tertiary"
          >
            Voltar
          </button>
          {acordo?.status === "ativo" &&
            (showCancelForm ? (
              <button
                type="button"
                onClick={confirmCancelar}
                disabled={saving}
                className="flex-[2] flex items-center justify-center gap-2 px-4 py-3 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 transition-all disabled:opacity-50"
              >
                <Ban className="w-4 h-4" />
                Confirmar cancelamento
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowCancelForm(true)}
                disabled={saving}
                className="flex-[2] flex items-center justify-center gap-2 px-4 py-3 border border-red-200 text-red-600 font-bold rounded-xl hover:bg-red-50 transition-all disabled:opacity-50 dark:border-red-900 dark:hover:bg-red-900/10"
              >
                <Ban className="w-4 h-4" />
                Cancelar acordo
              </button>
            ))}
          </>
          )}
        </div>
      </div>
      {confirmarDataAberto && payingParcelaId && (
        <ConfirmarDataPagamento
          oQue="do pagamento"
          valor={parseFloat(payValue) || 0}
          data={payDate}
          hoje={hojeStr}
          onCorrigir={() => setConfirmarDataAberto(false)}
          onConfirmar={() => void confirmPayment(true)}
        />
      )}
    </div>
  );
};

export default AcordoDetailModal;
