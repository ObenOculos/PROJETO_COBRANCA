import React, { Fragment, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp, Landmark, Loader2, X } from "lucide-react";
import { supabase } from "../../lib/supabase";
import {
  formatCurrency,
  formatValorCurto as fmtValorCurto,
} from "../../utils/formatters";
import { nomeCurtoLoja } from "../../config/lojas";
import { pilulaFiltro } from "../../utils/listaGestor";
import { CampoBusca } from "../common/KitListaGestor";
import Pagination from "../common/Pagination";
import { useFichaCliente } from "../../hooks/useFichaCliente";

// Financiado (17/12): as vendas por tras de uma linha das tabelas da safra
// (mes da venda, loja ou quantidade de parcelas). RPC
// safra_financiado_vendas, mesma regra de safra_financiado: a lista inteira
// soma o mesmo que a linha clicada. Paginada no banco (50 por pagina); o
// filtro e a busca tambem vao no banco, para valer na lista toda.

export type FiltroSafraVendas = "todos" | "vencido" | "pago" | "a_vencer";

export interface RecorteSafra {
  dim: "mes" | "loja" | "parcelas";
  chave: string;
  /** "Vendas de jul/25", "Vendas da Focco Brasil"... */
  titulo: string;
  /** Totais da linha clicada (os mesmos da tabela). */
  resumo: {
    vendas: number;
    financiado: number;
    pago: number;
    vencido: number;
    aVencer: number;
  };
  filtro: FiltroSafraVendas;
}

interface ParcelaVenda {
  parcela: number | null;
  vencimento: string | null;
  valor: number;
  pago: number;
  aberto: number;
  reneg: boolean;
  vencida: boolean;
}

interface VendaLinha {
  venda: string;
  documento: string;
  cliente: string;
  loja: string;
  dataVenda: string;
  parcelas: number;
  financiado: number;
  pago: number;
  vencido: number;
  aVencer: number;
  renegociado: number;
  diasAtraso: number | null;
  detalhe: ParcelaVenda[];
}

const POR_PAGINA = 50;

const FILTROS: { id: FiltroSafraVendas; rotulo: string }[] = [
  { id: "todos", rotulo: "Todas" },
  { id: "vencido", rotulo: "Com vencido" },
  { id: "pago", rotulo: "Com pagamento" },
  { id: "a_vencer", rotulo: "Com a vencer" },
];

const dataBr = (d: string | null) =>
  d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : "—";

const valorOuTraco = (v: number, cor = "") =>
  v > 0.5 ? (
    <span className={cor} title={formatCurrency(v, false)}>
      {fmtValorCurto(v)}
    </span>
  ) : (
    <span className="text-gray-400">—</span>
  );

/** Situacao da venda: cor so no que e alerta. */
const Situacao: React.FC<{ v: VendaLinha }> = ({ v }) => {
  const base =
    "inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap";
  if (v.vencido > 0.5)
    return (
      <span
        className={`${base} bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300`}
      >
        Atrasada{v.diasAtraso ? ` há ${v.diasAtraso} dias` : ""}
      </span>
    );
  if (v.renegociado > 0.5)
    return (
      <span
        className={`${base} bg-orange-50 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300`}
      >
        Renegociada
      </span>
    );
  if (v.aVencer > 0.5)
    return (
      <span
        className={`${base} bg-gray-100 text-gray-600 dark:bg-dark-bg dark:text-dark-text-secondary`}
      >
        Em dia
      </span>
    );
  return (
    <span
      className={`${base} bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300`}
    >
      Quitada
    </span>
  );
};

const Parcelas: React.FC<{ lista: ParcelaVenda[] }> = ({ lista }) => (
  <table className="w-full text-[11px]">
    <thead className="text-gray-500 dark:text-dark-text-secondary">
      <tr>
        <th className="px-2 py-1 text-left font-semibold">Parcela</th>
        <th className="px-2 py-1 text-left font-semibold">Vencimento</th>
        <th className="px-2 py-1 text-right font-semibold">Valor</th>
        <th className="px-2 py-1 text-right font-semibold">Pago</th>
        <th className="px-2 py-1 text-right font-semibold">Falta</th>
        <th className="px-2 py-1 text-left font-semibold">Situação</th>
      </tr>
    </thead>
    <tbody className="divide-y divide-gray-100 dark:divide-dark-border/40">
      {lista.map((p, i) => {
        const situacao = p.reneg
          ? { t: "Renegociada", c: "text-orange-600 dark:text-orange-400" }
          : p.aberto <= 0.01
            ? { t: "Paga", c: "text-green-600 dark:text-green-400" }
            : p.vencida
              ? {
                  t: "Vencida",
                  c: "text-red-600 dark:text-red-400 font-semibold",
                }
              : { t: "A vencer", c: "text-gray-500" };
        return (
          <tr key={i}>
            <td className="px-2 py-1 tabular-nums">{p.parcela ?? i + 1}</td>
            <td className="px-2 py-1 tabular-nums">{dataBr(p.vencimento)}</td>
            <td className="px-2 py-1 text-right tabular-nums">
              {formatCurrency(p.valor, false)}
            </td>
            <td className="px-2 py-1 text-right tabular-nums">
              {p.pago > 0.01 ? formatCurrency(p.pago, false) : "—"}
            </td>
            <td className="px-2 py-1 text-right tabular-nums">
              {p.aberto > 0.01 ? formatCurrency(p.aberto, false) : "—"}
            </td>
            <td className={`px-2 py-1 ${situacao.c}`}>{situacao.t}</td>
          </tr>
        );
      })}
    </tbody>
  </table>
);

const SafraVendasModal: React.FC<{
  recorte: RecorteSafra;
  de: string;
  ate: string;
  /** null = todas as lojas. */
  lojas: string[] | null;
  onClose: () => void;
}> = ({ recorte, de, ate, lojas, onClose }) => {
  const [filtro, setFiltro] = useState<FiltroSafraVendas>(recorte.filtro);
  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [pagina, setPagina] = useState(1);
  const [aberta, setAberta] = useState<string | null>(null);
  const [estado, setEstado] = useState<{
    linhas: VendaLinha[];
    total: number;
    carregando: boolean;
    erro: string | null;
  }>({ linhas: [], total: 0, carregando: true, erro: null });
  // Ficha do cliente: a lista some enquanto ela esta aberta (um modal por vez).
  const fichaCliente = useFichaCliente({ incluirQuitados: true });

  // Busca espera o gestor parar de digitar.
  useEffect(() => {
    const t = setTimeout(() => setBuscaAplicada(busca.trim()), 350);
    return () => clearTimeout(t);
  }, [busca]);
  useEffect(() => setPagina(1), [filtro, buscaAplicada]);

  // Lojas pelo conteudo: o pai monta um array novo a cada render.
  const chaveLojas = lojas ? lojas.join("|") : "";
  useEffect(() => {
    let cancelado = false;
    const lojasLista = chaveLojas ? chaveLojas.split("|") : null;
    setEstado((e) => ({ ...e, carregando: true, erro: null }));
    supabase
      .rpc("safra_financiado_vendas", {
        p_de: de,
        p_ate: ate,
        p_dim: recorte.dim,
        p_chave: recorte.chave,
        ...(lojasLista ? { p_lojas: lojasLista } : {}),
        p_filtro: filtro,
        ...(buscaAplicada ? { p_busca: buscaAplicada } : {}),
        p_limite: POR_PAGINA,
        p_offset: (pagina - 1) * POR_PAGINA,
      })
      .then(({ data, error }) => {
        if (cancelado) return;
        if (error) {
          console.error("Erro ao buscar as vendas da safra:", error);
          setEstado({
            linhas: [],
            total: 0,
            carregando: false,
            erro: error.message,
          });
          return;
        }
        const linhas = (data ?? []).map(
          (r): VendaLinha => ({
            venda: r.venda,
            documento: r.documento ?? "",
            cliente: r.cliente ?? "",
            loja: r.loja ?? "",
            dataVenda: String(r.data_venda ?? "").slice(0, 10),
            parcelas: Number(r.parcelas) || 0,
            financiado: Number(r.financiado) || 0,
            pago: Number(r.pago) || 0,
            vencido: Number(r.vencido) || 0,
            aVencer: Number(r.a_vencer) || 0,
            renegociado: Number(r.renegociado) || 0,
            diasAtraso: r.dias_atraso ?? null,
            detalhe: Array.isArray(r.detalhe)
              ? (r.detalhe as unknown as ParcelaVenda[])
              : [],
          }),
        );
        setEstado({
          linhas,
          total: Number(data?.[0]?.total_vendas) || 0,
          carregando: false,
          erro: null,
        });
      });
    return () => {
      cancelado = true;
    };
  }, [
    de,
    ate,
    chaveLojas,
    recorte.dim,
    recorte.chave,
    filtro,
    buscaAplicada,
    pagina,
  ]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !fichaCliente.ficha) onClose();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose, fichaCliente.ficha]);

  const r = recorte.resumo;
  const th = "px-2 py-2 text-right font-semibold whitespace-nowrap";
  const td = "px-2 py-2 text-right tabular-nums whitespace-nowrap";

  if (fichaCliente.ficha) return fichaCliente.ficha;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="safra-vendas-titulo"
        className="flex max-h-[92vh] w-full max-w-6xl flex-col rounded-2xl bg-white shadow-xl dark:bg-dark-bg-secondary"
      >
        {/* Cabecalho: titulo + os totais da linha clicada */}
        <div className="border-b border-gray-200 px-4 py-3 dark:border-dark-border sm:px-5">
          <div className="flex items-start gap-3">
            <Landmark className="mt-0.5 h-5 w-5 shrink-0 text-indigo-500" />
            <div className="min-w-0 flex-1">
              <h3
                id="safra-vendas-titulo"
                className="font-bold text-gray-900 dark:text-dark-text"
              >
                {recorte.titulo}
              </h3>
              <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-xs text-gray-500 dark:text-dark-text-secondary">
                <span>
                  <strong className="text-sm text-gray-900 dark:text-dark-text">
                    {r.vendas.toLocaleString("pt-BR")}
                  </strong>{" "}
                  vendas
                </span>
                <span title={formatCurrency(r.financiado, false)}>
                  <strong className="text-sm text-gray-900 dark:text-dark-text">
                    {fmtValorCurto(r.financiado)}
                  </strong>{" "}
                  financiado
                </span>
                <span title={formatCurrency(r.pago, false)}>
                  <strong className="text-sm text-green-700 dark:text-green-400">
                    {fmtValorCurto(r.pago)}
                  </strong>{" "}
                  pago
                </span>
                <span title={formatCurrency(r.vencido, false)}>
                  <strong className="text-sm text-red-600 dark:text-red-400">
                    {fmtValorCurto(r.vencido)}
                  </strong>{" "}
                  vencido
                </span>
                <span title={formatCurrency(r.aVencer, false)}>
                  <strong className="text-sm text-gray-900 dark:text-dark-text">
                    {fmtValorCurto(r.aVencer)}
                  </strong>{" "}
                  a vencer
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="rounded-md p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-dark-bg"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {FILTROS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`${pilulaFiltro(filtro === f.id)} whitespace-nowrap`}
                onClick={() => setFiltro(f.id)}
              >
                {f.rotulo}
              </button>
            ))}
            <CampoBusca valor={busca} onChange={setBusca} />
          </div>
          {fichaCliente.falhou && (
            <div className="mt-2 text-xs text-amber-700 dark:text-amber-400">
              Não foi possível abrir a ficha desse cliente.
            </div>
          )}
        </div>

        {/* Lista */}
        <div className="min-h-0 flex-1 overflow-auto px-2 sm:px-3">
          {estado.erro ? (
            <div className="m-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">
              Não foi possível carregar as vendas. Tente de novo.
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className="sticky top-0 z-10 bg-white text-gray-600 dark:bg-dark-bg-secondary dark:text-dark-text-secondary">
                <tr className="border-b border-gray-200 dark:border-dark-border">
                  <th className="w-6" />
                  <th className="px-2 py-2 text-left font-semibold">Cliente</th>
                  <th className="px-2 py-2 text-left font-semibold">Loja</th>
                  <th className="px-2 py-2 text-left font-semibold whitespace-nowrap">
                    Data da venda
                  </th>
                  <th className={th}>Parcelas</th>
                  <th className={th}>Financiado</th>
                  <th className={th}>Pago</th>
                  <th className={th}>Vencido</th>
                  <th className={th}>A vencer</th>
                  <th className="px-2 py-2 text-left font-semibold">
                    Situação
                  </th>
                </tr>
              </thead>
              <tbody
                className={`divide-y divide-gray-100 text-gray-800 dark:divide-dark-border/40 dark:text-dark-text ${estado.carregando ? "opacity-50" : ""}`}
              >
                {estado.linhas.map((v) => {
                  const estaAberta = aberta === v.venda;
                  const Seta = estaAberta ? ChevronUp : ChevronDown;
                  return (
                    <Fragment key={v.venda}>
                      <tr
                        className={
                          estaAberta
                            ? "bg-indigo-50/50 dark:bg-indigo-900/10"
                            : "hover:bg-gray-50 dark:hover:bg-dark-bg/60"
                        }
                      >
                        <td className="px-1 py-2 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setAberta(estaAberta ? null : v.venda)
                            }
                            aria-expanded={estaAberta}
                            aria-label="Ver parcelas"
                            className="rounded p-0.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-dark-bg"
                          >
                            <Seta className="h-4 w-4" />
                          </button>
                        </td>
                        <td className="px-2 py-2">
                          <button
                            type="button"
                            onClick={() => fichaCliente.abrir(v.documento)}
                            disabled={!!fichaCliente.pendente}
                            className="text-left font-semibold text-blue-700 hover:underline disabled:opacity-60 dark:text-blue-400"
                            title="Abrir a ficha do cliente"
                          >
                            {v.cliente || v.documento}
                          </button>
                          {fichaCliente.pendente === v.documento && (
                            <Loader2 className="ml-1 inline h-3 w-3 animate-spin text-gray-400" />
                          )}
                        </td>
                        <td
                          className="px-2 py-2 whitespace-nowrap"
                          title={v.loja}
                        >
                          {nomeCurtoLoja(v.loja)}
                        </td>
                        <td className="px-2 py-2 tabular-nums">
                          {dataBr(v.dataVenda)}
                        </td>
                        <td className={td}>{v.parcelas}x</td>
                        <td className={`${td} font-semibold`}>
                          {valorOuTraco(v.financiado)}
                        </td>
                        <td className={td}>{valorOuTraco(v.pago)}</td>
                        <td className={td}>
                          {valorOuTraco(
                            v.vencido,
                            "text-red-600 dark:text-red-400 font-semibold",
                          )}
                        </td>
                        <td className={td}>{valorOuTraco(v.aVencer)}</td>
                        <td className="px-2 py-2">
                          <Situacao v={v} />
                        </td>
                      </tr>
                      {estaAberta && (
                        <tr className="bg-indigo-50/30 dark:bg-indigo-900/10">
                          <td />
                          <td colSpan={9} className="px-2 pb-3">
                            <Parcelas lista={v.detalhe} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {!estado.carregando && estado.linhas.length === 0 && (
                  <tr>
                    <td
                      colSpan={10}
                      className="py-10 text-center text-sm text-gray-500"
                    >
                      Nenhuma venda com esse filtro.
                    </td>
                  </tr>
                )}
                {estado.carregando && estado.linhas.length === 0 && (
                  <tr>
                    <td
                      colSpan={10}
                      className="py-10 text-center text-sm text-gray-500"
                    >
                      <Loader2 className="mr-1.5 inline h-4 w-4 animate-spin" />
                      Carregando as vendas…
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        <div className="px-4 pb-3 sm:px-5">
          <Pagination
            page={pagina}
            total={estado.total}
            perPage={POR_PAGINA}
            onChange={(p) => {
              setPagina(p);
              setAberta(null);
            }}
            totais={`${estado.total.toLocaleString("pt-BR")} ${estado.total === 1 ? "venda" : "vendas"}`}
            className="mt-2 border-t border-gray-100 pt-3 dark:border-dark-border"
          />
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default SafraVendasModal;
