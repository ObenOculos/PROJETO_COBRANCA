import React, { useEffect, useMemo, useRef, useState } from "react";
import { Calculator, Check, Copy, Handshake, X } from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import { useAuth } from "../../contexts/AuthContext";
import { ClientGroup } from "../../types";
import { todayLocalStr } from "../../config/visitStatus";
import {
  calculateOverdueDays,
  formatCurrency,
  formatDate,
} from "../../utils/formatters";
import { nomeCurtoLoja } from "../../config/lojas";
import {
  dataDaParcela,
  DESCONTOS_EXTERNO,
  DescontoBase,
  dividirEmParcelas,
  encargoDoTituloAcordo,
  lojasDosTitulos,
  montarCronograma,
  Periodicidade,
  PERIODICIDADES,
  primeiraDataSugerida,
  titulosAbertosDoCliente,
} from "../../filters/acordoCalculo";
import {
  buscarPedidoDescontoAcordo,
  liberacaoAcordoVigente,
} from "../../services/pedidosDesconto";
import type { SimulacaoAcordo } from "./AcordoModal";

/**
 * Simular acordo (01/12): tela unica para o cobrador mostrar ao cliente
 * quanto fica o acordo -- titulos, desconto, entrada, numero de parcelas e
 * Diario/Semanal/Quinzenal/Mensal, com o cronograma na hora. Mesmas contas
 * do "Fazer acordo" (filters/acordoCalculo): multa e juros do padrao do
 * gestor, desconto ate o maximo de quem simula. Nada e gravado; "Fechar
 * acordo com isto" abre o Fazer acordo ja preenchido.
 *
 * Cobrador externo (gestor, 01/12): quase nada para digitar. Desconto em
 * botoes (10..50%) SO sobre multa e juros, sem pedir liberacao; parcelas
 * numa lista de planos como simulador de emprestimo de banco (1 a 12 +
 * "outro numero"); so a entrada e digitada (comeca vazia). Para ele esta
 * tela e a porta do acordo: "Fechar acordo" vai direto a forma de pagamento.
 */
const PLURAL: Record<Periodicidade, string> = {
  diaria: "diárias",
  semanal: "semanais",
  quinzenal: "quinzenais",
  mensal: "mensais",
};

const inputClass =
  "w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-3 py-2 text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-blue-500/50";

const SimularAcordoModal: React.FC<{
  client: ClientGroup;
  onClose: () => void;
  /** Ausente = quem simula nao pode criar acordo (so simula e copia). */
  onFecharAcordo?: (simulacao: SimulacaoAcordo) => void;
}> = ({ client, onClose, onFecharAcordo }) => {
  const { acordoConfiguracaoPadrao } = useCollection();
  const { user } = useAuth();
  const hoje = todayLocalStr();
  const isGestor = user?.type === "manager";
  const externo = user?.type === "collector";
  const descontoBase: DescontoBase = externo ? "encargos" : "total";

  const titulos = useMemo(
    () => titulosAbertosDoCliente(client, calculateOverdueDays),
    [client],
  );
  const lojas = useMemo(() => lojasDosTitulos(titulos), [titulos]);
  const [loja, setLoja] = useState(() => lojas[0]?.loja ?? "");
  const titulosDaLoja = useMemo(
    () =>
      titulos
        .filter((t) => (t.loja ?? "") === loja)
        .sort((a, b) => (a.vencimento ?? "").localeCompare(b.vencimento ?? "")),
    [titulos, loja],
  );
  const [selecionados, setSelecionados] = useState<Set<number>>(
    () =>
      new Set(
        titulos
          .filter((t) => (t.loja ?? "") === (lojas[0]?.loja ?? ""))
          .map((t) => t.collectionId),
      ),
  );
  const trocarLoja = (l: string) => {
    setLoja(l);
    setSelecionados(
      new Set(
        titulos.filter((t) => (t.loja ?? "") === l).map((t) => t.collectionId),
      ),
    );
  };

  // Desconto: ate o maximo do padrao ou o liberado pelo gestor para este
  // cliente (mesma regra do Fazer acordo). Gestor sem limite.
  const multa = acordoConfiguracaoPadrao?.multaPercentual ?? 0;
  const juros = acordoConfiguracaoPadrao?.jurosPercentualAm ?? 0;
  const [descontoInput, setDescontoInput] = useState(() =>
    externo ? "0" : String(acordoConfiguracaoPadrao?.descontoPadraoPercentual ?? 0),
  );
  const [liberado, setLiberado] = useState<number | null>(null);
  useEffect(() => {
    if (isGestor || externo) return;
    let cancelado = false;
    buscarPedidoDescontoAcordo(client.document)
      .then((p) => {
        if (!cancelado) setLiberado(liberacaoAcordoVigente(p));
      })
      .catch((e) => console.error("Erro ao carregar liberação de desconto:", e));
    return () => {
      cancelado = true;
    };
  }, [isGestor, externo, client.document]);
  const descontoMax = isGestor
    ? Number.POSITIVE_INFINITY
    : externo
      ? 50
      : Math.max(acordoConfiguracaoPadrao?.descontoMaximoPercentual ?? 0, liberado ?? 0);
  const desconto = Math.min(Math.max(Number(descontoInput) || 0, 0), 100);
  const descontoExcede = desconto > descontoMax + 0.001;

  const conta = useMemo(() => {
    let saldo = 0;
    let encargos = 0;
    let descontoValor = 0;
    let total = 0;
    titulosDaLoja.forEach((t) => {
      if (!selecionados.has(t.collectionId)) return;
      const e = encargoDoTituloAcordo(
        t.saldo,
        t.diasAtraso,
        multa,
        juros,
        desconto,
        descontoBase,
      );
      saldo += t.saldo;
      encargos += e.multaValor + e.jurosValor;
      descontoValor += e.descontoValor;
      total += e.totalFinal;
    });
    const r2 = (n: number) => Math.round(n * 100) / 100;
    return {
      saldo: r2(saldo),
      encargos: r2(encargos),
      descontoValor: r2(descontoValor),
      total: r2(total),
    };
  }, [titulosDaLoja, selecionados, multa, juros, desconto, descontoBase]);

  const [nParcelas, setNParcelas] = useState(3);
  const [periodicidade, setPeriodicidade] = useState<Periodicidade>("mensal");
  const [primeiraData, setPrimeiraData] = useState(() =>
    primeiraDataSugerida(hoje, "mensal"),
  );
  const [dataEditada, setDataEditada] = useState(false);
  const escolherPeriodicidade = (p: Periodicidade) => {
    setPeriodicidade(p);
    if (!dataEditada) setPrimeiraData(primeiraDataSugerida(hoje, p));
  };

  // Entrada acompanha o total (uma parte igual) ate o cobrador digitar.
  // Externo: comeca vazia -- e o unico campo que ele digita.
  const [entradaInput, setEntradaInput] = useState<string | null>(
    externo ? "" : null,
  );
  const entradaSugerida = dividirEmParcelas(conta.total, nParcelas + 1)[0] ?? 0;
  const entrada =
    entradaInput === null
      ? entradaSugerida
      : Math.max(0, Number(entradaInput.replace(",", ".")) || 0);
  const entradaInvalida = !(entrada > 0) || entrada >= conta.total;

  // Planos prontos (externo): 1 a 12 parcelas depois da entrada; com
  // "outro numero" acima de 12, a lista cresce ate ele (01/12: o numero
  // subia, mas nao aparecia na lista e parecia que nada acontecia).
  const planos = useMemo(() => {
    const resto = Math.max(conta.total - (entradaInvalida ? 0 : entrada), 0);
    return Array.from({ length: Math.max(12, nParcelas) }, (_, i) => {
      const n = i + 1;
      const valores = dividirEmParcelas(resto, n);
      return {
        n,
        valor: valores[0] ?? 0,
        ultima: dataDaParcela(primeiraData, n - 1, periodicidade),
      };
    });
  }, [conta.total, entrada, entradaInvalida, primeiraData, periodicidade, nParcelas]);
  // Leva o plano marcado para a vista (ao usar o + / −).
  const planoMarcadoRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    planoMarcadoRef.current?.scrollIntoView({ block: "nearest" });
  }, [nParcelas]);

  const cronograma = useMemo(
    () =>
      conta.total > 0 && !entradaInvalida
        ? montarCronograma({
            total: conta.total,
            entrada,
            nParcelas,
            periodicidade,
            primeiraData,
            hoje,
          })
        : [],
    [conta.total, entrada, entradaInvalida, nParcelas, periodicidade, primeiraData, hoje],
  );
  const demais = cronograma.filter((p) => !p.entrada);
  const valoresDemais = Array.from(new Set(demais.map((p) => p.valor)));

  const textoCliente = useMemo(() => {
    if (cronograma.length === 0) return "";
    const ultima = demais[demais.length - 1];
    const linhas = [
      `Proposta de acordo – ${client.client}`,
      `Total: ${formatCurrency(conta.total)}${conta.descontoValor > 0 ? ` (com ${formatCurrency(conta.descontoValor)} de desconto)` : ""}`,
      `Entrada hoje: ${formatCurrency(entrada)}`,
      `+ ${nParcelas > 1 ? `${nParcelas} parcelas ${PLURAL[periodicidade]}` : "1 parcela"} de ${formatCurrency(demais[0]?.valor ?? 0)}${valoresDemais.length > 1 ? ` (a última de ${formatCurrency(ultima.valor)})` : ""}`,
      `1ª parcela em ${formatDate(primeiraData)}${ultima && nParcelas > 1 ? `, última em ${formatDate(ultima.data)}` : ""}.`,
      `Valores válidos para hoje (${formatDate(hoje)}).`,
    ];
    return linhas.join("\n");
  }, [cronograma, demais, valoresDemais, client.client, conta, entrada, nParcelas, periodicidade, primeiraData, hoje]);

  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(textoCliente);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch (e) {
      console.error("Não foi possível copiar:", e);
    }
  };

  const fechar = () => {
    if (!onFecharAcordo || cronograma.length === 0) return;
    onFecharAcordo({
      loja,
      titulos: Array.from(selecionados),
      descontoPercentual: desconto,
      descontoBase,
      travada: externo,
      parcelas: cronograma.map((p) => ({
        numero: p.numero,
        valor: p.valor,
        data: p.data,
      })),
    });
  };

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const todosMarcados =
    titulosDaLoja.length > 0 &&
    titulosDaLoja.every((t) => selecionados.has(t.collectionId));

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/50 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-4xl max-h-[95vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-dark-bg-secondary shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecalho */}
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 dark:border-dark-border px-4 sm:px-6 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-base sm:text-lg font-semibold text-gray-900 dark:text-dark-text">
              <Calculator className="h-5 w-5 text-amber-600" />
              Simular acordo
            </div>
            <div className="truncate text-xs text-gray-500 dark:text-dark-text-secondary">
              {client.client} · simulação, nada é gravado
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-dark-bg"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto minimal-scrollbar grid grid-cols-1 md:grid-cols-2 gap-5 px-4 sm:px-6 py-4">
          {/* Coluna 1: o que entra e como paga */}
          <div className="space-y-4">
            {lojas.length > 1 && (
              <div>
                <label className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
                  Loja (um acordo por loja)
                </label>
                <select
                  value={loja}
                  onChange={(e) => trocarLoja(e.target.value)}
                  className={`${inputClass} mt-1`}
                >
                  {lojas.map((l) => (
                    <option key={l.loja} value={l.loja}>
                      {nomeCurtoLoja(l.loja) || "Sem loja"} · {formatCurrency(l.saldo)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
                  Títulos ({selecionados.size} de {titulosDaLoja.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelecionados(
                      todosMarcados
                        ? new Set()
                        : new Set(titulosDaLoja.map((t) => t.collectionId)),
                    )
                  }
                  className="text-xs font-medium text-blue-600 hover:text-blue-700"
                >
                  {todosMarcados ? "Desmarcar todos" : "Marcar todos"}
                </button>
              </div>
              <div className="mt-1 max-h-44 overflow-y-auto minimal-scrollbar rounded-lg border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border">
                {titulosDaLoja.map((t) => {
                  const on = selecionados.has(t.collectionId);
                  return (
                    <button
                      key={t.collectionId}
                      type="button"
                      onClick={() =>
                        setSelecionados((prev) => {
                          const n = new Set(prev);
                          if (n.has(t.collectionId)) n.delete(t.collectionId);
                          else n.add(t.collectionId);
                          return n;
                        })
                      }
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-gray-50 dark:hover:bg-dark-bg"
                    >
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 dark:border-dark-border"}`}
                      >
                        {on && <Check className="h-3 w-3" />}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-gray-700 dark:text-dark-text">
                        {t.saleLabel} · {t.vencimento ? formatDate(t.vencimento) : "sem venc."}
                        {t.vencido && (
                          <span className="ml-1 text-red-600">({t.diasAtraso} d)</span>
                        )}
                      </span>
                      <span className="tabular-nums text-gray-900 dark:text-dark-text">
                        {formatCurrency(t.saldo)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {externo && (
              <div>
                <span className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
                  Desconto em multa e juros
                </span>
                <div className="mt-1 grid grid-cols-6 gap-1 rounded-lg bg-gray-100 dark:bg-dark-bg p-1">
                  {DESCONTOS_EXTERNO.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDescontoInput(String(d))}
                      className={`rounded-md py-2 text-sm font-semibold transition-colors ${
                        desconto === d
                          ? "bg-white dark:bg-dark-bg-secondary text-green-700 dark:text-green-400 shadow-sm"
                          : "text-gray-600 dark:text-dark-text-secondary hover:text-gray-900"
                      }`}
                    >
                      {d === 0 ? "Sem" : `${d}%`}
                    </button>
                  ))}
                </div>
                <div className="mt-0.5 text-[11px] text-gray-500 dark:text-dark-text-secondary">
                  O saldo dos títulos não tem desconto.
                </div>
              </div>
            )}
            {externo && (
              <div>
                <label className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
                  Entrada hoje (R$)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  value={entradaInput ?? ""}
                  placeholder="Digite o valor da entrada"
                  onChange={(e) => setEntradaInput(e.target.value)}
                  className={`${inputClass} mt-1 text-lg`}
                />
              </div>
            )}

            {!externo && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
                  Desconto (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={descontoInput}
                  onChange={(e) => setDescontoInput(e.target.value)}
                  className={`${inputClass} mt-1 ${descontoExcede ? "border-red-400" : ""}`}
                />
                <div className="mt-0.5 text-[11px] text-gray-500 dark:text-dark-text-secondary">
                  {isGestor ? "sem limite (gestor)" : `até ${descontoMax}%`}
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
                  Entrada hoje (R$)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={entradaInput ?? entradaSugerida.toFixed(2)}
                  onChange={(e) => setEntradaInput(e.target.value)}
                  className={`${inputClass} mt-1 ${entradaInvalida && conta.total > 0 ? "border-red-400" : ""}`}
                />
                {entradaInput !== null && (
                  <button
                    type="button"
                    onClick={() => setEntradaInput(null)}
                    className="mt-0.5 text-[11px] text-blue-600 hover:text-blue-700"
                  >
                    usar parte igual
                  </button>
                )}
              </div>
            </div>
            )}

            <div>
              <span className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
                Como paga o resto
              </span>
              <div className="mt-1 grid grid-cols-4 gap-1 rounded-lg bg-gray-100 dark:bg-dark-bg p-1">
                {PERIODICIDADES.map((p) => (
                  <button
                    key={p.valor}
                    type="button"
                    onClick={() => escolherPeriodicidade(p.valor)}
                    className={`rounded-md py-1.5 text-sm font-medium transition-colors ${
                      periodicidade === p.valor
                        ? "bg-white dark:bg-dark-bg-secondary text-gray-900 dark:text-dark-text shadow-sm"
                        : "text-gray-600 dark:text-dark-text-secondary hover:text-gray-900"
                    }`}
                  >
                    {p.rotulo}
                  </button>
                ))}
              </div>
            </div>

            <div className={externo ? "" : "grid grid-cols-2 gap-3"}>
              {!externo && (
              <div>
                <label className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
                  Nº de parcelas (além da entrada)
                </label>
                <div className="mt-1 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setNParcelas((n) => Math.max(1, n - 1))}
                    className="h-9 w-9 rounded-lg border border-gray-200 dark:border-dark-border text-lg text-gray-700 dark:text-dark-text"
                    aria-label="Menos parcelas"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={nParcelas}
                    onChange={(e) =>
                      setNParcelas(Math.min(120, Math.max(1, Number(e.target.value) || 1)))
                    }
                    className={`${inputClass} text-center`}
                  />
                  <button
                    type="button"
                    onClick={() => setNParcelas((n) => Math.min(120, n + 1))}
                    className="h-9 w-9 rounded-lg border border-gray-200 dark:border-dark-border text-lg text-gray-700 dark:text-dark-text"
                    aria-label="Mais parcelas"
                  >
                    +
                  </button>
                </div>
              </div>
              )}
              <div>
                <label className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
                  1ª parcela em
                </label>
                <input
                  type="date"
                  value={primeiraData}
                  min={hoje}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setPrimeiraData(e.target.value);
                    setDataEditada(true);
                  }}
                  className={`${inputClass} mt-1`}
                />
              </div>
            </div>
          </div>

          {/* Coluna 2: resultado */}
          <div className="space-y-3">
            <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg px-4 py-3">
              <div className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
                Total do acordo
              </div>
              <div className="text-3xl font-extrabold tracking-tight tabular-nums text-gray-900 dark:text-dark-text">
                {formatCurrency(conta.total)}
              </div>
              <div className="mt-2 space-y-0.5 text-xs text-gray-600 dark:text-dark-text-secondary">
                <div className="flex justify-between">
                  <span>Saldo dos títulos</span>
                  <span className="tabular-nums">{formatCurrency(conta.saldo)}</span>
                </div>
                <div className="flex justify-between" title={`Multa ${multa}% + juros ${juros}% a.m. pelos dias de atraso (padrão do gestor)`}>
                  <span>+ Multa e juros</span>
                  <span className="tabular-nums">{formatCurrency(conta.encargos)}</span>
                </div>
                {conta.descontoValor > 0 && (
                  <div className="flex justify-between text-green-700 dark:text-green-400">
                    <span>
                      − Desconto ({desconto}%{externo ? " da multa e juros" : ""})
                    </span>
                    <span className="tabular-nums">{formatCurrency(conta.descontoValor)}</span>
                  </div>
                )}
              </div>
              {cronograma.length > 0 && (
                <div className="mt-3 border-t border-gray-200 dark:border-dark-border pt-2 text-sm text-gray-800 dark:text-dark-text">
                  <strong>{formatCurrency(entrada)}</strong> hoje +{" "}
                  <strong>
                    {nParcelas}× {formatCurrency(demais[0]?.valor ?? 0)}
                  </strong>{" "}
                  {nParcelas > 1 ? PLURAL[periodicidade] : ""}
                </div>
              )}
            </div>

            {externo && conta.total > 0 && (
              <div className="rounded-xl border border-gray-200 dark:border-dark-border">
                <div className="px-3 py-2 text-xs font-semibold text-gray-600 dark:text-dark-text-secondary border-b border-gray-100 dark:border-dark-border">
                  Escolha o plano{" "}
                  <span className="font-normal">
                    ({PERIODICIDADES.find((p) => p.valor === periodicidade)?.rotulo.toLowerCase()})
                  </span>
                </div>
                <div className="max-h-64 overflow-y-auto minimal-scrollbar divide-y divide-gray-100 dark:divide-dark-border">
                  {planos.map((pl) => {
                    const on = pl.n === nParcelas;
                    return (
                      <button
                        key={pl.n}
                        ref={on ? planoMarcadoRef : undefined}
                        type="button"
                        onClick={() => setNParcelas(pl.n)}
                        className={`w-full flex items-center gap-2 px-3 py-2 text-left text-sm ${on ? "bg-amber-50 dark:bg-amber-900/20" : "hover:bg-gray-50 dark:hover:bg-dark-bg"}`}
                      >
                        <span
                          className={`h-4 w-4 shrink-0 rounded-full border-2 ${on ? "border-amber-600 bg-amber-600 ring-2 ring-white ring-inset" : "border-gray-300 dark:border-dark-border"}`}
                        />
                        <span className="min-w-0 flex-1 text-gray-800 dark:text-dark-text">
                          {!entradaInvalida && (
                            <span className="text-gray-500">{formatCurrency(entrada)} + </span>
                          )}
                          <strong className="tabular-nums">
                            {pl.n}× {formatCurrency(pl.valor)}
                          </strong>
                        </span>
                        <span className="text-[11px] text-gray-500 dark:text-dark-text-secondary whitespace-nowrap">
                          até {formatDate(pl.ultima)}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-gray-100 dark:border-dark-border px-3 py-2">
                  <span className="text-xs text-gray-600 dark:text-dark-text-secondary">
                    Outro número de parcelas
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setNParcelas((n) => Math.max(1, n - 1))}
                      className="h-8 w-8 rounded-lg border border-gray-200 dark:border-dark-border text-gray-700 dark:text-dark-text"
                      aria-label="Menos parcelas"
                    >
                      −
                    </button>
                    <span className="w-8 text-center text-sm font-semibold tabular-nums text-gray-900 dark:text-dark-text">
                      {nParcelas}
                    </span>
                    <button
                      type="button"
                      onClick={() => setNParcelas((n) => Math.min(120, n + 1))}
                      className="h-8 w-8 rounded-lg border border-gray-200 dark:border-dark-border text-gray-700 dark:text-dark-text"
                      aria-label="Mais parcelas"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            )}

            {descontoExcede && (
              <p className="text-xs text-red-600">
                O desconto passa do seu máximo ({descontoMax}%). Para fechar
                assim, peça a liberação ao gestor no "Fazer acordo".
              </p>
            )}
            {conta.total > 0 && entradaInvalida && (
              <p className={`text-xs ${externo && !entradaInput ? "text-gray-500" : "text-red-600"}`}>
                {externo && !entradaInput
                  ? "Digite a entrada para ver o cronograma e fechar o acordo."
                  : "A entrada precisa ser maior que zero e menor que o total."}
              </p>
            )}
            {conta.total <= 0 && (
              <p className="text-xs text-gray-500">Marque ao menos um título.</p>
            )}

            {cronograma.length > 0 && (
              <div className="rounded-xl border border-gray-200 dark:border-dark-border">
                <div className="px-3 py-2 text-xs font-semibold text-gray-600 dark:text-dark-text-secondary border-b border-gray-100 dark:border-dark-border">
                  Cronograma
                </div>
                <div className="max-h-56 overflow-y-auto minimal-scrollbar divide-y divide-gray-100 dark:divide-dark-border">
                  {cronograma.map((p) => (
                    <div
                      key={p.numero}
                      className="flex items-center justify-between px-3 py-1.5 text-sm"
                    >
                      <span className="text-gray-600 dark:text-dark-text-secondary">
                        {p.entrada ? "Entrada" : `${p.numero - 1}ª`} ·{" "}
                        {formatDate(p.data)}
                      </span>
                      <span className="tabular-nums font-medium text-gray-900 dark:text-dark-text">
                        {formatCurrency(p.valor)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Rodape */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 border-t border-gray-200 dark:border-dark-border px-4 sm:px-6 py-3">
          <button
            type="button"
            onClick={copiar}
            disabled={!textoCliente}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 dark:border-dark-border px-3 py-2 text-sm font-medium text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg disabled:opacity-50"
            title="Copia a proposta em texto para mandar ao cliente"
          >
            {copiado ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
            {copiado ? "Copiado" : "Copiar para o cliente"}
          </button>
          {onFecharAcordo && (
            <button
              type="button"
              onClick={fechar}
              disabled={cronograma.length === 0}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              <Handshake className="h-4 w-4" />
              Fechar acordo com isto
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default SimularAcordoModal;
