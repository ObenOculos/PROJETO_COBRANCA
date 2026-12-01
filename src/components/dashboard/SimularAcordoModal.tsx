import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  Calculator,
  Check,
  ChevronDown,
  Copy,
  Handshake,
  Pencil,
  X,
} from "lucide-react";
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
  PARCELA_MINIMA,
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

/** "1.200,50", "1200,5" ou "1200.50" -> 1200.5 (campo de texto: o campo
 * numerico mudava o valor ao rolar a tela com o cursor em cima). */
const lerValor = (txt: string): number => {
  const limpo = txt.replace(/[^\d.,]/g, "");
  const normal = limpo.includes(",")
    ? limpo.replace(/\./g, "").replace(",", ".")
    : limpo;
  return Math.max(0, Number(normal) || 0);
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
      : lerValor(entradaInput);
  const entradaInvalida = !(entrada > 0) || entrada >= conta.total;

  // Planos prontos (externo): todos com parcela de pelo menos
  // PARCELA_MINIMA (decisao 01/12: "16x R$ 8,51" nao serve), no maximo 120.
  // A lista mostra 4 e o marcado; "ver mais" abre todos.
  const restoPlanos = Math.max(conta.total - (entradaInvalida ? 0 : entrada), 0);
  const maxPlanos = Math.max(
    1,
    Math.min(120, Math.floor(restoPlanos / PARCELA_MINIMA)),
  );
  const planos = useMemo(() => {
    return Array.from({ length: maxPlanos }, (_, i) => {
      const n = i + 1;
      const valores = dividirEmParcelas(restoPlanos, n);
      return {
        n,
        valor: valores[0] ?? 0,
        ultima: dataDaParcela(primeiraData, n - 1, periodicidade),
      };
    });
  }, [maxPlanos, restoPlanos, primeiraData, periodicidade]);
  const [todosPlanos, setTodosPlanos] = useState(false);
  const planosVisiveis = todosPlanos
    ? planos
    : planos.filter((p) => p.n <= 4 || p.n === nParcelas);
  // Plano marcado acima do possivel (entrada maior, desconto): cai no maior.
  useEffect(() => {
    if (externo && nParcelas > maxPlanos) setNParcelas(maxPlanos);
  }, [externo, nParcelas, maxPlanos]);
  const [titulosAbertos, setTitulosAbertos] = useState(false);
  const dataRef = useRef<HTMLInputElement | null>(null);
  const [verDatas, setVerDatas] = useState(false);
  // Leva o plano marcado para a vista (ao usar o + / −).
  // So quando o numero MUDA (ao abrir, nao: escondia o total no topo).
  const planoMarcadoRef = useRef<HTMLButtonElement | null>(null);
  const nParcelasAntes = useRef(nParcelas);
  useEffect(() => {
    if (nParcelasAntes.current === nParcelas) return;
    nParcelasAntes.current = nParcelas;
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
      className="fixed inset-0 z-[60] flex items-stretch sm:items-center justify-center bg-black/50 sm:p-4"
      onClick={onClose}
    >
      <div
        className={`w-full ${externo ? "sm:max-w-lg md:max-w-4xl" : "sm:max-w-4xl"} h-[100dvh] sm:h-auto sm:max-h-[95vh] flex flex-col sm:rounded-2xl bg-white dark:bg-dark-bg-secondary shadow-xl`}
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

        {externo ? (
        <div className="flex-1 overflow-y-auto minimal-scrollbar px-4 md:px-6 py-4 md:grid md:grid-cols-2 md:gap-6 md:items-start space-y-5 md:space-y-0">
          {/* Coluna 1 (no computador): total, desconto e entrada */}
          <div className="space-y-5">
          {/* Total + titulos (recolhidos: quase sempre vao todos) */}
          <div>
            <div className="text-xs font-semibold text-gray-500 dark:text-dark-text-secondary">
              Total do acordo
            </div>
            <div className="text-3xl font-extrabold tracking-tight tabular-nums text-gray-900 dark:text-dark-text">
              {formatCurrency(conta.total)}
            </div>
            <button
              type="button"
              onClick={() => setTitulosAbertos((v) => !v)}
              className="mt-1 inline-flex items-center gap-1 text-xs text-gray-600 dark:text-dark-text-secondary"
            >
              {selecionados.size} {selecionados.size === 1 ? "título" : "títulos"} ·{" "}
              {formatCurrency(conta.saldo)} + {formatCurrency(conta.encargos)} de multa e juros
              {conta.descontoValor > 0 && (
                <span className="text-green-700 dark:text-green-400">
                  {" "}− {formatCurrency(conta.descontoValor)}
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${titulosAbertos ? "rotate-180" : ""}`}
              />
            </button>
            {titulosAbertos && (
              <div className="mt-2 space-y-2">
                {lojas.length > 1 && (
                  <select
                    value={loja}
                    onChange={(e) => trocarLoja(e.target.value)}
                    className={inputClass}
                  >
                    {lojas.map((l) => (
                      <option key={l.loja} value={l.loja}>
                        {nomeCurtoLoja(l.loja) || "Sem loja"} · {formatCurrency(l.saldo)}
                      </option>
                    ))}
                  </select>
                )}
                <div className="max-h-48 overflow-y-auto minimal-scrollbar rounded-lg border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border">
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
                        className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm"
                      >
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${on ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 dark:border-dark-border"}`}
                        >
                          {on && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-gray-700 dark:text-dark-text">
                          {t.vencimento ? formatDate(t.vencimento) : "sem venc."}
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
            )}
          </div>

          {/* Desconto: so botoes */}
          <div>
            <div className="text-sm font-semibold text-gray-800 dark:text-dark-text">
              Desconto na multa e juros
            </div>
            <div className="mt-1.5 grid grid-cols-6 gap-1 rounded-xl bg-gray-100 dark:bg-dark-bg p-1">
              {DESCONTOS_EXTERNO.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDescontoInput(String(d))}
                  className={`rounded-lg py-2.5 text-sm font-semibold transition-colors ${
                    desconto === d
                      ? "bg-white dark:bg-dark-bg-secondary text-green-700 dark:text-green-400 shadow-sm"
                      : "text-gray-600 dark:text-dark-text-secondary"
                  }`}
                >
                  {d === 0 ? "Sem" : `${d}%`}
                </button>
              ))}
            </div>
          </div>

          {/* Entrada: o unico campo digitado */}
          <div>
            <label
              htmlFor="simular-entrada"
              className="text-sm font-semibold text-gray-800 dark:text-dark-text"
            >
              Entrada hoje
            </label>
            <div className="relative mt-1.5">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-lg text-gray-400">
                R$
              </span>
              <input
                id="simular-entrada"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={entradaInput ?? ""}
                placeholder="0,00"
                onChange={(e) => setEntradaInput(e.target.value)}
                className={`${inputClass} pl-10 py-3 text-xl font-semibold tabular-nums`}
              />
            </div>
            {conta.total > 0 && entradaInput !== "" && entradaInvalida && (
              <p className="mt-1 text-xs text-red-600">
                A entrada precisa ser maior que zero e menor que o total.
              </p>
            )}
          </div>

          </div>

          {/* Coluna 2 (no computador): como paga, planos e datas */}
          <div className="space-y-5">
          {/* Frequencia + planos */}
          <div>
            <div className="text-sm font-semibold text-gray-800 dark:text-dark-text">
              Como paga o resto
            </div>
            <div className="mt-1.5 grid grid-cols-4 gap-1 rounded-xl bg-gray-100 dark:bg-dark-bg p-1">
              {PERIODICIDADES.map((p) => (
                <button
                  key={p.valor}
                  type="button"
                  onClick={() => escolherPeriodicidade(p.valor)}
                  className={`rounded-lg py-2.5 text-sm font-medium transition-colors ${
                    periodicidade === p.valor
                      ? "bg-white dark:bg-dark-bg-secondary text-gray-900 dark:text-dark-text shadow-sm"
                      : "text-gray-600 dark:text-dark-text-secondary"
                  }`}
                >
                  {p.rotulo}
                </button>
              ))}
            </div>

            {conta.total > 0 && (
              <div className="mt-2 space-y-1.5">
                {planosVisiveis.map((pl) => {
                  const on = pl.n === nParcelas;
                  return (
                    <button
                      key={pl.n}
                      ref={on ? planoMarcadoRef : undefined}
                      type="button"
                      onClick={() => setNParcelas(pl.n)}
                      className={`w-full flex items-center gap-3 rounded-xl border px-3 py-3 text-left ${
                        on
                          ? "border-amber-500 bg-amber-50 dark:bg-amber-900/20"
                          : "border-gray-200 dark:border-dark-border"
                      }`}
                    >
                      <span
                        className={`h-5 w-5 shrink-0 rounded-full border-2 ${on ? "border-amber-600 bg-amber-600 ring-2 ring-white ring-inset" : "border-gray-300 dark:border-dark-border"}`}
                      />
                      <span className="flex-1 text-base text-gray-900 dark:text-dark-text">
                        <strong className="tabular-nums">
                          {pl.n}× {formatCurrency(pl.valor)}
                        </strong>
                      </span>
                      <span className="text-xs text-gray-500 dark:text-dark-text-secondary whitespace-nowrap">
                        até {formatDate(pl.ultima)}
                      </span>
                    </button>
                  );
                })}
                {planos.length > planosVisiveis.length || todosPlanos ? (
                  <button
                    type="button"
                    onClick={() => setTodosPlanos((v) => !v)}
                    className="w-full inline-flex items-center justify-center gap-1 py-1.5 text-sm font-medium text-blue-600"
                  >
                    {todosPlanos
                      ? "Menos planos"
                      : `Ver mais planos (${planos.length - planosVisiveis.length})`}
                    <ChevronDown
                      className={`h-4 w-4 transition-transform ${todosPlanos ? "rotate-180" : ""}`}
                    />
                  </button>
                ) : null}
                <p className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
                  Parcela mínima de {formatCurrency(PARCELA_MINIMA)}.
                </p>
              </div>
            )}
          </div>

          {/* Datas (01/12): um cartao so -- 1a e ultima parcela; tocar na
              data abre o calendario; o cronograma abre embaixo. */}
          {conta.total > 0 && (
            <div className="rounded-xl border border-gray-200 dark:border-dark-border">
              <div className="flex items-center gap-3 px-3 py-2.5">
                <CalendarDays className="h-5 w-5 shrink-0 text-gray-400" />
                <div className="flex-1 text-sm">
                  <div className="text-gray-500 dark:text-dark-text-secondary">
                    1ª parcela
                  </div>
                  {demais.length > 1 && (
                    <div className="text-xs text-gray-500 dark:text-dark-text-secondary">
                      última em{" "}
                      <span className="font-medium text-gray-700 dark:text-dark-text">
                        {formatDate(demais[demais.length - 1].data)}
                      </span>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const el = dataRef.current;
                    if (!el) return;
                    try {
                      el.showPicker();
                    } catch {
                      el.focus();
                    }
                  }}
                  className="relative inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg px-3 py-2 text-base font-semibold tabular-nums text-gray-900 dark:text-dark-text"
                  title="Mudar a data da 1ª parcela"
                >
                  {formatDate(primeiraData)}
                  <Pencil className="h-3.5 w-3.5 text-gray-400" />
                  <input
                    ref={dataRef}
                    type="date"
                    value={primeiraData}
                    min={hoje}
                    tabIndex={-1}
                    aria-label="Data da 1ª parcela"
                    onChange={(e) => {
                      if (!e.target.value) return;
                      setPrimeiraData(e.target.value);
                      setDataEditada(true);
                    }}
                    className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
                  />
                </button>
              </div>
              {cronograma.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setVerDatas((v) => !v)}
                    className="flex w-full items-center justify-between border-t border-gray-100 dark:border-dark-border px-3 py-2.5 text-sm font-medium text-blue-600"
                  >
                    {verDatas ? "Esconder as datas" : `Ver as ${demais.length} datas`}
                    <ChevronDown
                      className={`h-4 w-4 transition-transform ${verDatas ? "rotate-180" : ""}`}
                    />
                  </button>
                  {verDatas && (
                    <div className="border-t border-gray-100 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border text-sm">
                      {cronograma.map((p) => (
                        <div
                          key={p.numero}
                          className="flex items-center justify-between px-3 py-2"
                        >
                          <span className="text-gray-600 dark:text-dark-text-secondary">
                            <span className="inline-block w-14 font-medium text-gray-800 dark:text-dark-text">
                              {p.entrada ? "Entrada" : `${p.numero - 1}ª`}
                            </span>
                            {formatDate(p.data)}
                          </span>
                          <span className="tabular-nums font-medium text-gray-900 dark:text-dark-text">
                            {formatCurrency(p.valor)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          </div>
        </div>
        ) : (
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
                    Desconto (%)
                  </label>
                  <input
                    type="number"
                    onWheel={(e) => e.currentTarget.blur()}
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
                    onWheel={(e) => e.currentTarget.blur()}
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

              <div className="grid grid-cols-2 gap-3">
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
                    onWheel={(e) => e.currentTarget.blur()}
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
                      <span>− Desconto ({desconto}%)</span>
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

              {descontoExcede && (
                <p className="text-xs text-red-600">
                  O desconto passa do seu máximo ({descontoMax}%). Para fechar
                  assim, peça a liberação ao gestor no "Fazer acordo".
                </p>
              )}
              {conta.total > 0 && entradaInvalida && (
                <p className="text-xs text-red-600">
                  A entrada precisa ser maior que zero e menor que o total.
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
        )}
        {externo ? (
          <>
            {/* Rodape fixo: o resultado junto do botao */}
            <div className="border-t border-gray-200 dark:border-dark-border px-4 md:px-6 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:py-3 md:flex md:items-center md:justify-between md:gap-4">
              <div className="mb-2 md:mb-0 text-sm text-gray-800 dark:text-dark-text">
                {cronograma.length > 0 ? (
                  <>
                    <strong className="tabular-nums">{formatCurrency(entrada)}</strong> hoje +{" "}
                    <strong className="tabular-nums">
                      {nParcelas}× {formatCurrency(demais[0]?.valor ?? 0)}
                    </strong>{" "}
                    <span className="text-gray-500">
                      {nParcelas > 1 ? PLURAL[periodicidade] : ""}
                    </span>
                  </>
                ) : (
                  <span className="text-gray-500">
                    {conta.total > 0
                      ? "Digite a entrada para fechar o acordo."
                      : "Marque ao menos um título."}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copiar}
                  disabled={!textoCliente}
                  aria-label="Copiar para o cliente"
                  title="Copia a proposta em texto para mandar ao cliente"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-gray-200 dark:border-dark-border text-gray-700 dark:text-dark-text disabled:opacity-40"
                >
                  {copiado ? <Check className="h-5 w-5 text-green-600" /> : <Copy className="h-5 w-5" />}
                </button>
                {onFecharAcordo && (
                  <button
                    type="button"
                    onClick={fechar}
                    disabled={cronograma.length === 0}
                    className="flex-1 md:flex-none md:px-8 h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 text-base font-semibold text-white hover:bg-amber-700 active:bg-amber-700 disabled:opacity-40"
                  >
                    <Handshake className="h-5 w-5" />
                    Fechar acordo
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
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
          </>
        )}
      </div>
    </div>
  );
};

export default SimularAcordoModal;
