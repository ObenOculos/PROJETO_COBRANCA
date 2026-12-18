import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import * as XLSX from "xlsx";
import { Download, Loader2, Search, X } from "lucide-react";
import { supabase } from "../../lib/supabase";
import SortTh from "../common/SortTh";
import {
  formatCpfCnpj,
  formatCurrency,
  formatDate,
  formatValorCurto,
} from "../../utils/formatters";
import { useFichaCliente } from "../../hooks/useFichaCliente";
import {
  COR_FAIXA_RECEBIMENTO,
  DICA_FAIXA_RECEBIMENTO,
  FAIXAS_RECEBIMENTO,
  ROTULO_CURTO_FAIXA,
  ROTULO_FAIXA_RECEBIMENTO,
} from "../../filters/origemRecebido";
import { FAIXA_ACORDO, FAIXA_OUTROS } from "../../filters/metasCobranca";

// Item 145 (16/12): lista do que conta para um cobrador no periodo, pagamento
// a pagamento, com a faixa em que cada um entrou. Para o gestor confrontar o
// cobrador: "estes clientes nao estavam atrasados quando pagaram" (caso real:
// credito de loja de 85 clientes em dia, R$ 11,5 mil, nov/26). A conta e a
// mesma dos totais por faixa (RPC recebido_pagamentos_do_cobrador ->
// recebido_pagamentos_faixa), entao os numeros batem com a linha expandida.

type Origem = "app" | "loja_credito" | "acordo";

interface Pagamento {
  id: string;
  origem: Origem;
  cliente: string;
  documento: string;
  loja: string;
  dia: string;
  valor: number;
  faixa: number;
  atraso: number | null;
  /** Parte na faixa do cliente (faixa 6 quando ele nao estava atrasado). */
  valorFaixa: number;
  /** Parte que passou do que o cliente devia em atraso (vai para faixa 6). */
  valorAlem: number;
  vencimento: string | null;
  aprovadoPor: string | null;
  aprovadoEm: string | null;
  /** Estorno do app: o lancamento que ele desfaz, o motivo e a data dele. */
  estornoDe?: string | null;
  motivo?: string | null;
  diaDoEstornado?: string | null;
}

/** Estorno do app (valor negativo): busca o vinculo com o lancamento
 * desfeito e o motivo em sale_payments (a RPC nao traz). */
const comVinculoDosEstornos = async (
  pagamentos: Pagamento[],
): Promise<Pagamento[]> => {
  const ids = pagamentos
    .filter((p) => p.origem === "app" && p.valor < 0)
    .map((p) => p.id);
  if (ids.length === 0) return pagamentos;
  const { data: estornos, error } = await supabase
    .from("sale_payments")
    .select("id, estorno_de, motivo")
    .in("id", ids);
  if (error || !estornos) return pagamentos;
  const originais = estornos
    .map((e) => e.estorno_de)
    .filter((x): x is string => !!x);
  const diaDe = new Map<string, string>();
  if (originais.length > 0) {
    const { data } = await supabase
      .from("sale_payments")
      .select("id, payment_date")
      .in("id", originais);
    (data || []).forEach((o) => diaDe.set(o.id, o.payment_date));
  }
  const porId = new Map(estornos.map((e) => [e.id, e]));
  return pagamentos.map((p) => {
    const e = porId.get(p.id);
    if (!e) return p;
    return {
      ...p,
      estornoDe: e.estorno_de,
      motivo: e.motivo,
      diaDoEstornado: e.estorno_de ? (diaDe.get(e.estorno_de) ?? null) : null,
    };
  });
};

const ROTULO_ORIGEM: Record<Origem, string> = {
  app: "Ele mesmo",
  loja_credito: "Pagou na loja, crédito dele",
  acordo: "Parcela de acordo",
};

const DICA_ORIGEM: Record<Origem, string> = {
  app: "O cobrador recebeu e lançou no app.",
  loja_credito:
    "O cliente pagou na loja e o gestor aprovou o crédito para o cobrador (Correções > Pagos na loja).",
  acordo: "Parcela de acordo de renegociação recebida pelo cobrador.",
};

const fmt = (n: number) => formatCurrency(n, false);

/** Diferenca em dias entre duas datas YYYY-MM-DD (b - a), sem fuso. */
const diasEntre = (a: string, b: string): number => {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round(
    (Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000,
  );
};

const dias = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;

/** Quanto do pagamento cai numa faixa (pagamento dividido entre a faixa de
 * atraso e o "alem do atraso"). */
const valorNaFaixa = (p: Pagamento, f: number): number =>
  (p.faixa === f ? p.valorFaixa : 0) + (f === FAIXA_OUTROS ? p.valorAlem : 0);

const ehCobranca = (f: number) => f !== FAIXA_OUTROS;

type FiltroFaixa = "tudo" | "cobranca" | number;
type FiltroOrigem = "tudo" | Origem;
type Chave = "valor" | "dia" | "cliente";

const PagamentosCobradorModal: React.FC<{
  cobradorId: string;
  cobradorNome: string;
  de: string;
  ate: string;
  /** Faixa ja escolhida ao abrir (clique na legenda). */
  faixaInicial?: number;
  onClose: () => void;
}> = ({ cobradorId, cobradorNome, de, ate, faixaInicial, onClose }) => {
  const [lista, setLista] = useState<Pagamento[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtroFaixa, setFiltroFaixa] = useState<FiltroFaixa>(
    faixaInicial ?? "tudo",
  );
  const [filtroOrigem, setFiltroOrigem] = useState<FiltroOrigem>("tudo");
  const [busca, setBusca] = useState("");
  const [chave, setChave] = useState<Chave>("valor");
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  // Clique no nome abre a Ficha do cliente (pelo CPF/CNPJ).
  const fichaCliente = useFichaCliente({ incluirQuitados: true });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !fichaCliente.ficha) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, fichaCliente.ficha]);

  useEffect(() => {
    let cancelado = false;
    setLista(null);
    setErro(null);
    supabase
      .rpc("recebido_pagamentos_do_cobrador", {
        p_cobrador: cobradorId,
        p_de: de,
        p_ate: ate,
      })
      .then(async ({ data, error }) => {
        if (cancelado) return;
        if (error) {
          console.error("Erro ao buscar os pagamentos do cobrador:", error);
          setErro(error.message);
          return;
        }
        const pagamentos = await comVinculoDosEstornos(
          (data || []).map(
            (r): Pagamento => ({
              id: r.ref_id,
              origem: (r.origem as Origem) ?? "app",
              cliente: r.cliente?.trim() || "Cliente sem nome",
              documento: r.documento ?? "",
              loja: r.loja ?? "",
              dia: r.dia,
              valor: Number(r.valor) || 0,
              faixa: Number(r.faixa) || FAIXA_OUTROS,
              atraso: r.atraso === null ? null : Number(r.atraso),
              valorFaixa: Number(r.valor_faixa) || 0,
              valorAlem: Number(r.valor_alem) || 0,
              vencimento: r.vencimento,
              aprovadoPor: r.aprovado_por,
              aprovadoEm: r.aprovado_em,
            }),
          ),
        );
        if (!cancelado) setLista(pagamentos);
      });
    return () => {
      cancelado = true;
    };
  }, [cobradorId, de, ate]);

  /** Lancamento desfeito: o lancamento e o estorno dele se anulam -- caso
   * real: lancado com a data errada, estornado e lancado de novo com a data
   * certa. Par pelo vinculo do estorno (estorno_de), mesmo em dias
   * diferentes; sem vinculo, mesmo cliente, dia e valor. Saem da lista; o
   * total nao muda. */
  const { ativos, desfeitos } = useMemo(() => {
    const todos = lista ?? [];
    const fora = new Set<string>();
    todos
      .filter((e) => e.valor < 0)
      .forEach((e) => {
        const par = todos.find(
          (p) =>
            !fora.has(p.id) &&
            p.valor > 0 &&
            p.origem === e.origem &&
            (e.estornoDe ? p.id === e.estornoDe : p.dia === e.dia) &&
            p.documento === e.documento &&
            Math.abs(p.valor + e.valor) < 0.005,
        );
        if (par) {
          fora.add(par.id);
          fora.add(e.id);
        }
      });
    return {
      ativos: todos.filter((p) => !fora.has(p.id)),
      desfeitos: fora.size / 2,
    };
  }, [lista]);

  const porOrigem = useMemo(
    () =>
      ativos.filter(
        (p) => filtroOrigem === "tudo" || p.origem === filtroOrigem,
      ),
    [ativos, filtroOrigem],
  );

  /** Totais por faixa (para os botoes) com o filtro de "como recebeu".
   * Filtro por linha inteira (correcao 16/12): o pagamento fica na faixa do
   * cliente quando pagou; a sobra "alem do que devia" de cliente atrasado
   * aparece so na coluna "Conta como", nao joga a linha em "Nao". */
  const somaFaixa = useMemo(() => {
    const t: Record<number, number> = {};
    porOrigem.forEach((p) => {
      t[p.faixa] = (t[p.faixa] ?? 0) + p.valor;
    });
    return t;
  }, [porOrigem]);
  const somaTudo = FAIXAS_RECEBIMENTO.reduce(
    (s, f) => s + (somaFaixa[f] ?? 0),
    0,
  );
  const somaCobranca = somaTudo - (somaFaixa[FAIXA_OUTROS] ?? 0);

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const r = porOrigem.filter(
      (p) =>
        (filtroFaixa === "tudo" ||
          (filtroFaixa === "cobranca"
            ? p.faixa !== FAIXA_OUTROS
            : p.faixa === filtroFaixa)) &&
        (!termo ||
          p.cliente.toLowerCase().includes(termo) ||
          p.documento.includes(termo.replace(/\D/g, "") || "\u0000")),
    );
    const v = (p: Pagamento): number | string =>
      chave === "dia" ? p.dia : chave === "cliente" ? p.cliente : p.valor;
    return r.sort((a, b) => {
      const va = v(a);
      const vb = v(b);
      const c =
        typeof va === "string"
          ? va.localeCompare(String(vb), "pt-BR")
          : va - (vb as number);
      return dir === "asc" ? c : -c;
    });
  }, [porOrigem, busca, chave, dir, filtroFaixa]);

  const totalVisivel = visiveis.reduce((s, p) => s + p.valor, 0);
  const clientesVisiveis = new Set(
    visiveis.map((p) => p.documento || p.cliente),
  ).size;

  /** Destaque do topo: o que conta para ele de cliente que nao estava
   * atrasado -- credito de loja e recebido por ele mesmo no app (cobrador
   * interno so deveria receber atrasado; pedido do usuario, 16/12). */
  const destaque = useMemo(() => {
    const de = (o: Origem) => {
      const r = ativos.filter(
        (p) => p.origem === o && p.faixa === FAIXA_OUTROS && p.valor > 0,
      );
      return {
        valor: r.reduce((s, p) => s + p.valor, 0),
        clientes: new Set(r.map((p) => p.documento || p.cliente)).size,
      };
    };
    return { loja: de("loja_credito"), app: de("app") };
  }, [ativos]);

  const totalGeral = (lista ?? []).reduce((s, p) => s + p.valor, 0);
  const totalCobranca = (lista ?? []).reduce(
    (s, p) => s + p.valor - valorNaFaixa(p, FAIXA_OUTROS),
    0,
  );
  const totalNao = totalGeral - totalCobranca;
  /** Sobra de cliente atrasado que pagou alem do que devia (esta no cinza,
   * mas a linha aparece em "Sim"). */
  const totalAlem = (lista ?? []).reduce(
    (s, p) => s + (p.faixa !== FAIXA_OUTROS ? p.valorAlem : 0),
    0,
  );

  const ordenar = (k: Chave) => {
    if (k === chave) setDir((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setChave(k);
      setDir(k === "cliente" ? "asc" : "desc");
    }
  };

  /** "Estava atrasado quando pagou?" em palavras. */
  const estavaAtrasado = (p: Pagamento): string =>
    p.origem === "acordo"
      ? "Parcela de acordo"
      : p.atraso === null
        ? "Não"
        : `Sim, ${dias(p.atraso)}`;

  /** Vencimento da parcela e quantos dias antes/depois ele pagou. No app
   * nao se sabe a parcela: e a mais antiga em aberto do cliente no dia (a
   * que o app abate primeiro). */
  const vencInfo = (p: Pagamento): { data: string; sub: string } => {
    if (!p.vencimento)
      return {
        data: "—",
        sub: p.origem === "app" ? "sem parcela em aberto" : "",
      };
    // Com atraso calculado, usa o mesmo numero da coluna ao lado (no app
    // achado pela baixa do ERP, conta ate a baixa, nao ate o lancamento).
    const d = p.atraso ?? diasEntre(p.vencimento, p.dia);
    return {
      data: formatDate(p.vencimento),
      sub:
        d < 0
          ? `pagou ${dias(-d)} antes de vencer`
          : d === 0
            ? "pagou no dia do vencimento"
            : `pagou ${dias(d)} depois de vencer`,
    };
  };

  const exportar = () => {
    const linhas = visiveis.map((p) => {
      const vi = vencInfo(p);
      return [
        p.cliente,
        p.documento,
        p.loja,
        vi.data,
        formatDate(p.dia),
        vi.sub,
        estavaAtrasado(p),
        p.valor,
        p.faixa === FAIXA_OUTROS ? 0 : p.valorFaixa,
        p.faixa === FAIXA_OUTROS ? "" : ROTULO_FAIXA_RECEBIMENTO[p.faixa],
        valorNaFaixa(p, FAIXA_OUTROS),
        ROTULO_ORIGEM[p.origem],
        p.aprovadoPor ?? "",
        p.aprovadoEm ? new Date(p.aprovadoEm).toLocaleDateString("pt-BR") : "",
      ];
    });
    const ws = XLSX.utils.aoa_to_sheet([
      [
        "Cliente",
        "Documento",
        "Loja",
        "Vencimento",
        "Pagou em",
        "Antes/depois do vencimento",
        "Estava atrasado?",
        "Valor pago",
        "Valor que é cobrança",
        "Faixa de atraso",
        "Valor que não é cobrança",
        "Como recebeu",
        "Aprovado por",
        "Aprovado em",
      ],
      ...linhas,
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Pagamentos");
    const nome = cobradorNome.replace(/[^\p{L}\p{N}]+/gu, "_");
    XLSX.writeFile(wb, `pagamentos_${nome}_${de}_a_${ate}.xlsx`);
  };

  const chip = (ativo: boolean) =>
    `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
      ativo
        ? "border-blue-600 bg-blue-600 text-white"
        : "border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
    }`;
  const th =
    "px-3 py-2 text-left whitespace-nowrap bg-gray-50 dark:bg-dark-bg text-[10px] font-bold uppercase tracking-wider text-gray-600 dark:text-dark-text-secondary";

  const contaComo = (p: Pagamento) => {
    const partes: [number, number][] = [];
    if (p.faixa !== FAIXA_OUTROS && Math.abs(p.valorFaixa) > 0.004)
      partes.push([p.faixa, p.valorFaixa]);
    const nao = valorNaFaixa(p, FAIXA_OUTROS);
    if (Math.abs(nao) > 0.004) partes.push([FAIXA_OUTROS, nao]);
    return (
      <div className="space-y-0.5">
        {partes.map(([f, v]) => (
          <div
            key={f}
            className="flex items-center gap-1.5 text-xs"
            title={DICA_FAIXA_RECEBIMENTO[f]}
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${COR_FAIXA_RECEBIMENTO[f]}`}
            />
            <span
              className={
                ehCobranca(f)
                  ? "font-semibold text-gray-900 dark:text-dark-text"
                  : "text-gray-500 dark:text-dark-text-secondary"
              }
            >
              {ehCobranca(f)
                ? f === FAIXA_ACORDO
                  ? "Cobrança (acordo)"
                  : `Cobrança (${ROTULO_CURTO_FAIXA[f]})`
                : partes.length > 1
                  ? "Além do que devia"
                  : "Não é cobrança"}
            </span>
            {partes.length > 1 && (
              <span className="tabular-nums text-gray-500">{fmt(v)}</span>
            )}
          </div>
        ))}
      </div>
    );
  };

  const pctCob =
    totalGeral > 0 ? (Math.max(totalCobranca, 0) / totalGeral) * 100 : 0;

  // Ficha aberta: a lista some (um modal por vez) e volta ao fechar, com os
  // filtros como estavam.
  if (fichaCliente.ficha) return fichaCliente.ficha;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pagamentos-cobrador-titulo"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[94vh] w-full max-w-[min(96vw,1600px)] flex-col overflow-hidden rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary shadow-xl">
        {/* Cabecalho */}
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 dark:border-dark-border px-5 py-3">
          <div>
            <h2
              id="pagamentos-cobrador-titulo"
              className="text-lg font-bold text-gray-900 dark:text-dark-text"
            >
              O que conta para {cobradorNome}
            </h2>
            <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
              {formatDate(de)} a {formatDate(ate)} · cada linha é um pagamento.
              A pergunta é:{" "}
              <strong>o cliente estava atrasado quando pagou?</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-dark-bg"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {erro ? (
            <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
              Não foi possível carregar os pagamentos: {erro}
            </div>
          ) : lista === null ? (
            <div className="space-y-2">
              <div className="h-16 rounded-xl bg-gray-100 dark:bg-dark-bg animate-pulse" />
              <div className="h-64 rounded-xl bg-gray-100 dark:bg-dark-bg animate-pulse" />
            </div>
          ) : (
            <>
              {/* Resumo: cobranca x nao e cobranca + destaque */}
              <div className="grid gap-3 lg:grid-cols-[1fr_auto]">
                <div className="rounded-xl border border-gray-200 dark:border-dark-border p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <span className="font-semibold text-gray-900 dark:text-dark-text">
                      Total que conta para ele: {fmt(totalGeral)}
                    </span>
                  </div>
                  <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-gray-200 dark:bg-dark-border">
                    <div
                      className="h-full bg-green-500"
                      style={{ width: `${pctCob}%` }}
                    />
                    <div
                      className="h-full bg-gray-300 dark:bg-gray-600"
                      style={{ width: `${100 - pctCob}%` }}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs">
                    <span
                      className="inline-flex items-center gap-1.5"
                      title="Cliente estava atrasado quando pagou (ou parcela de acordo): é trabalho de cobrança."
                    >
                      <span className="h-2 w-2 rounded-full bg-green-500" />
                      <strong className="tabular-nums">
                        {fmt(totalCobranca)}
                      </strong>
                      é cobrança de atraso ({Math.round(pctCob)}%)
                    </span>
                    <span
                      className="inline-flex items-center gap-1.5"
                      title={DICA_FAIXA_RECEBIMENTO[FAIXA_OUTROS]}
                    >
                      <span className="h-2 w-2 rounded-full bg-gray-300 dark:bg-gray-600" />
                      <strong className="tabular-nums">{fmt(totalNao)}</strong>
                      não é cobrança: o cliente não estava atrasado (
                      {Math.round(100 - pctCob)}%)
                    </span>
                  </div>
                  {totalAlem > 0.5 && (
                    <p className="mt-1 text-[11px] text-gray-500 dark:text-dark-text-secondary">
                      O cinza inclui {fmt(totalAlem)} que clientes atrasados
                      pagaram além do que deviam (a linha deles fica em “Sim”,
                      com a sobra em “Além do que devia”).
                    </p>
                  )}
                </div>
                {destaque.loja.valor + destaque.app.valor > 0.004 && (
                  <div className="rounded-xl border border-amber-300 dark:border-amber-700 border-l-4 bg-white dark:bg-dark-bg-secondary p-3 lg:w-80">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                      Ponto de atenção · cliente não estava atrasado
                    </div>
                    {(
                      [
                        ["loja_credito", destaque.loja, "crédito de loja"],
                        ["app", destaque.app, "recebeu ele mesmo"],
                      ] as [
                        Origem,
                        { valor: number; clientes: number },
                        string,
                      ][]
                    )
                      .filter(([, d]) => d.valor > 0.004)
                      .map(([o, d, rotulo]) => (
                        <button
                          key={o}
                          type="button"
                          onClick={() => {
                            setFiltroFaixa(FAIXA_OUTROS);
                            setFiltroOrigem(o);
                          }}
                          className="mt-1 flex w-full items-baseline justify-between gap-2 rounded px-1 -mx-1 text-left hover:bg-amber-50 dark:hover:bg-amber-900/10"
                          title="Clique para ver só esses pagamentos"
                        >
                          <span className="text-xs text-gray-600 dark:text-dark-text-secondary">
                            <span className="font-semibold text-gray-800 dark:text-dark-text">
                              {rotulo}
                            </span>{" "}
                            · {d.clientes}{" "}
                            {d.clientes === 1 ? "cliente" : "clientes"}
                          </span>
                          <span className="text-base font-extrabold tabular-nums text-gray-900 dark:text-dark-text">
                            {fmt(d.valor)}
                          </span>
                        </button>
                      ))}
                    <div className="mt-1 text-[11px] text-blue-600 dark:text-blue-400">
                      Clique numa linha para ver quais →
                    </div>
                  </div>
                )}
              </div>

              {/* Filtros rapidos */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-28 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                    Estava atrasado?
                  </span>
                  <button
                    type="button"
                    className={chip(filtroFaixa === "tudo")}
                    onClick={() => setFiltroFaixa("tudo")}
                  >
                    Todos · {formatValorCurto(somaTudo)}
                  </button>
                  <button
                    type="button"
                    className={chip(filtroFaixa === FAIXA_OUTROS)}
                    onClick={() => setFiltroFaixa(FAIXA_OUTROS)}
                    title={DICA_FAIXA_RECEBIMENTO[FAIXA_OUTROS]}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${COR_FAIXA_RECEBIMENTO[FAIXA_OUTROS]}`}
                    />
                    Não · {formatValorCurto(somaFaixa[FAIXA_OUTROS] ?? 0)}
                  </button>
                  <button
                    type="button"
                    className={chip(filtroFaixa === "cobranca")}
                    onClick={() => setFiltroFaixa("cobranca")}
                    title="Todos os pagamentos de cliente atrasado e de acordo"
                  >
                    <span className="h-2 w-2 rounded-full bg-green-500" />
                    Sim · {formatValorCurto(somaCobranca)}
                  </button>
                  <span className="mx-1 h-4 w-px bg-gray-200 dark:bg-dark-border" />
                  {FAIXAS_RECEBIMENTO.filter((f) => f !== FAIXA_OUTROS).map(
                    (f) => (
                      <button
                        key={f}
                        type="button"
                        className={chip(filtroFaixa === f)}
                        onClick={() => setFiltroFaixa(f)}
                        title={DICA_FAIXA_RECEBIMENTO[f]}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${COR_FAIXA_RECEBIMENTO[f]}`}
                        />
                        {ROTULO_CURTO_FAIXA[f]} ·{" "}
                        {formatValorCurto(somaFaixa[f] ?? 0)}
                      </button>
                    ),
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-28 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                    Como recebeu
                  </span>
                  {(
                    ["tudo", "app", "loja_credito", "acordo"] as FiltroOrigem[]
                  ).map((o) => (
                    <button
                      key={o}
                      type="button"
                      className={chip(filtroOrigem === o)}
                      onClick={() => setFiltroOrigem(o)}
                      title={o === "tudo" ? undefined : DICA_ORIGEM[o]}
                    >
                      {o === "tudo" ? "Todos" : ROTULO_ORIGEM[o]}
                    </button>
                  ))}
                  <div className="relative ml-auto">
                    <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                    <input
                      value={busca}
                      onChange={(e) => setBusca(e.target.value)}
                      placeholder="Buscar cliente"
                      className="w-48 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg py-1 pl-7 pr-2 text-xs text-gray-900 dark:text-dark-text"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={exportar}
                    disabled={visiveis.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1 text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg disabled:opacity-50"
                    title="Baixa em Excel só as linhas que estão na tela"
                  >
                    <Download className="h-3.5 w-3.5" /> Excel
                  </button>
                </div>
              </div>

              {/* Tabela */}
              <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-dark-border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-dark-border">
                      <SortTh
                        active={chave === "cliente"}
                        dir={dir}
                        onClick={() => ordenar("cliente")}
                        className={th}
                      >
                        Cliente
                      </SortTh>
                      <SortTh
                        active={chave === "dia"}
                        dir={dir}
                        onClick={() => ordenar("dia")}
                        className={th}
                      >
                        Pagou em
                      </SortTh>
                      <th
                        className={th}
                        title="Vencimento da parcela paga. No “Recebeu ele mesmo” o app não diz a parcela: é a mais antiga em aberto do cliente no dia, que o app abate primeiro."
                      >
                        Vencimento
                      </th>
                      <th
                        className={th}
                        title="No dia em que pagou, o cliente tinha alguma parcela vencida e não paga?"
                      >
                        Estava atrasado?
                      </th>
                      <SortTh
                        active={chave === "valor"}
                        dir={dir}
                        onClick={() => ordenar("valor")}
                        className={`${th} text-right`}
                      >
                        Valor
                      </SortTh>
                      <th
                        className={th}
                        title="Se o cliente estava atrasado, é cobrança (na faixa do atraso). Se não estava, não é cobrança. Quando pagou mais do que devia em atraso, a sobra aparece como “além do que devia”."
                      >
                        Conta como
                      </th>
                      <th className={th}>Como recebeu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiveis.map((p) => {
                      const vi = vencInfo(p);
                      return (
                        <tr
                          key={`${p.origem}-${p.id}`}
                          className="border-b border-gray-100 dark:border-dark-border even:bg-gray-50 dark:even:bg-dark-bg"
                        >
                          <td className="px-3 py-2">
                            {p.documento ? (
                              <button
                                type="button"
                                onClick={() => fichaCliente.abrir(p.documento)}
                                disabled={!!fichaCliente.pendente}
                                className="text-left font-semibold text-blue-700 hover:underline disabled:opacity-60 dark:text-blue-400"
                                title="Abrir a ficha do cliente"
                              >
                                {p.cliente}
                                {fichaCliente.pendente === p.documento && (
                                  <Loader2 className="ml-1 inline h-3 w-3 animate-spin text-gray-400" />
                                )}
                              </button>
                            ) : (
                              <div className="font-semibold text-gray-900 dark:text-dark-text">
                                {p.cliente}
                              </div>
                            )}
                            {(p.documento || p.loja) && (
                              <div className="text-[11px] text-gray-400">
                                {p.documento && (
                                  <span className="tabular-nums">
                                    {formatCpfCnpj(p.documento)}
                                  </span>
                                )}
                                {p.documento && p.loja && " · "}
                                {p.loja}
                              </div>
                            )}
                            {fichaCliente.falhou === p.documento &&
                              p.documento && (
                                <div className="text-[11px] text-amber-700 dark:text-amber-400">
                                  Não foi possível abrir a ficha.
                                </div>
                              )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums text-gray-700 dark:text-dark-text">
                            {formatDate(p.dia)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <div className="tabular-nums text-gray-700 dark:text-dark-text">
                              {vi.data}
                            </div>
                            {vi.sub && (
                              <div
                                className={`text-[11px] ${
                                  vi.sub.includes("antes")
                                    ? "font-semibold text-amber-700 dark:text-amber-400"
                                    : "text-gray-400"
                                }`}
                              >
                                {vi.sub}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <div
                              className={`font-semibold ${
                                p.atraso === null && p.origem !== "acordo"
                                  ? "text-gray-500 dark:text-dark-text-secondary"
                                  : "text-gray-900 dark:text-dark-text"
                              }`}
                            >
                              {estavaAtrasado(p)}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums text-gray-900 dark:text-dark-text">
                            {fmt(p.valor)}
                          </td>
                          <td className="px-3 py-2">{contaComo(p)}</td>
                          <td className="px-3 py-2">
                            <div
                              className={`text-xs font-semibold ${
                                p.origem === "loja_credito" && p.atraso === null
                                  ? "text-amber-700 dark:text-amber-400"
                                  : "text-gray-700 dark:text-dark-text"
                              }`}
                              title={
                                p.valor < 0
                                  ? "Estorno: um lançamento desfeito. Desconta do total."
                                  : DICA_ORIGEM[p.origem]
                              }
                            >
                              {p.valor < 0
                                ? "Estorno (desconta)"
                                : ROTULO_ORIGEM[p.origem]}
                            </div>
                            {p.valor < 0 && p.diaDoEstornado && (
                              <div
                                className="max-w-[16rem] truncate text-[11px] text-gray-400"
                                title={p.motivo ?? undefined}
                              >
                                do lançamento de {formatDate(p.diaDoEstornado)}
                                {p.motivo && ` · ${p.motivo}`}
                              </div>
                            )}
                            {p.aprovadoPor && (
                              <div className="text-[11px] text-gray-400">
                                aprovado por {p.aprovadoPor.split(" ")[0]}
                                {p.aprovadoEm &&
                                  ` em ${new Date(p.aprovadoEm).toLocaleDateString("pt-BR")}`}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {visiveis.length === 0 && (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-6 py-10 text-center text-sm text-gray-400"
                        >
                          Nenhum pagamento com esse filtro.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {visiveis.length > 0 && (
                    <tfoot>
                      <tr className="border-t-2 border-gray-300 dark:border-dark-border bg-gray-100 dark:bg-dark-bg font-bold">
                        <td
                          className="px-3 py-2 text-gray-900 dark:text-dark-text"
                          colSpan={4}
                        >
                          {visiveis.length}{" "}
                          {visiveis.length === 1 ? "pagamento" : "pagamentos"} ·{" "}
                          {clientesVisiveis}{" "}
                          {clientesVisiveis === 1 ? "cliente" : "clientes"}
                          {desfeitos > 0 && (
                            <span
                              className="ml-2 text-[11px] font-normal text-gray-500"
                              title="Lançamento que o cobrador fez e depois estornou (por exemplo, com a data errada). Um anula o outro, então não aparecem."
                            >
                              · {desfeitos}{" "}
                              {desfeitos === 1
                                ? "lançamento desfeito não aparece"
                                : "lançamentos desfeitos não aparecem"}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-900 dark:text-dark-text">
                          {fmt(totalVisivel)}
                        </td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default PagamentosCobradorModal;
