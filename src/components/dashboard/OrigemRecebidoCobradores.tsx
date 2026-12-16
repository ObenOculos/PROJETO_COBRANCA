import React, { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Info } from "lucide-react";
import SortTh from "../common/SortTh";
import { formatCurrency, formatValorCurto } from "../../utils/formatters";
import { USER_TYPE_LABELS } from "../../config/profiles";
import { UserType } from "../../types";
import PagamentosCobradorModal from "./PagamentosCobradorModal";
import {
  COR_FAIXA_RECEBIMENTO as COR_FAIXA,
  FAIXAS_RECEBIMENTO,
  PorFaixa,
  DICA_FAIXA_RECEBIMENTO,
  ROTULO_FAIXA_RECEBIMENTO,
  SemEleCobrador,
  somaAtrasado,
} from "../../filters/origemRecebido";
import { FAIXA_ACORDO, FAIXA_OUTROS } from "../../filters/metasCobranca";

// Item 145: "De onde veio o recebido", uma linha por cobrador.
// Compara o que passou por ele (app + pago na loja atribuido pelo gestor) com
// o que a loja recebeu de clientes dele sem nenhum registro dele. A conta do
// "sem ele" e das faixas e de filters/origemRecebido; app e atribuido vem das
// mesmas somas do card Desempenho (CollectorsSummary).
// 16/12: clicar em "Conta para ele" ou "A loja recebeu sem ele" abre, embaixo
// do cobrador, os dois lados por faixa de atraso no dia do pagamento (nao no
// inicio do periodo, como nas metas). "Passou por ele" conta so dinheiro de cliente
// atrasado (decisao do usuario: em dia nao e trabalho de cobranca).

export interface OrigemCobradorLinha {
  id: string;
  name: string;
  type: UserType;
  /** Lancado no app (pix, dinheiro, boleto, cartao; estornos descontados). */
  direto: number;
  /** Parcelas de acordo recebidas por ele. */
  acordo: number;
  /** Pago na loja atribuido a ele (aprovado pelo gestor, valor vigente). */
  atribuido: number;
  /** Pedidos de "Cliente pagou na loja" aguardando o gestor. */
  aguardando: { qtd: number; valor: number };
}

type Chave =
  | "name"
  | "app"
  | "atribuido"
  | "conta"
  | "semEle"
  | "total"
  | "pct";

const fmtValor = (n: number) => formatCurrency(n, false);
const plural = (n: number, um: string, varios: string) =>
  `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

/** Barra do "Passou por ele": verde = o que passou por ele, cinza = loja sem
 * ele, so de cliente atrasado. */
const BarraPassou: React.FC<{ dele: number; semEle: number }> = ({
  dele,
  semEle,
}) => {
  const t = Math.max(dele, 0) + Math.max(semEle, 0);
  if (t <= 0) return null;
  return (
    <div
      className="mx-auto mt-1 flex h-2 w-24 overflow-hidden rounded-full bg-gray-200 dark:bg-dark-border"
      title={`Cliente atrasado — passou por ele: ${fmtValor(dele)} · loja sem ele: ${fmtValor(semEle)}`}
    >
      <div
        className="h-full bg-green-500"
        style={{ width: `${(Math.max(dele, 0) / t) * 100}%` }}
      />
      <div
        className="h-full bg-gray-400 dark:bg-gray-500"
        style={{ width: `${(Math.max(semEle, 0) / t) * 100}%` }}
      />
    </div>
  );
};

/** Um lado da linha expandida: total, barra dividida por faixa e legenda. */
const LadoFaixas: React.FC<{
  titulo: string;
  total: number;
  faixas: PorFaixa | undefined;
  /** "Sem ele" nao tem acordo (acordo e sempre registro do cobrador). */
  semAcordo?: boolean;
  carregando: boolean;
  /** Abre a lista de pagamentos (so no "Total dele"). */
  onAbrir?: (faixa?: number) => void;
}> = ({ titulo, total, faixas, semAcordo = false, carregando, onAbrir }) => {
  const lista = FAIXAS_RECEBIMENTO.filter(
    (f) => !(semAcordo && f === FAIXA_ACORDO),
  );
  const soma = lista.reduce((s, f) => s + Math.max(faixas?.[f] ?? 0, 0), 0);
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-dark-text-secondary">
          {titulo}
        </span>
        <span
          className="text-base font-bold tabular-nums text-gray-900 dark:text-dark-text"
          title={fmtValor(total)}
        >
          {carregando ? "…" : formatValorCurto(total)}
        </span>
      </div>
      {carregando ? (
        <div className="mt-2 h-3 rounded-full bg-gray-200 dark:bg-dark-border animate-pulse" />
      ) : soma <= 0 ? (
        <div className="mt-2 text-[11px] text-gray-400">Nada no período.</div>
      ) : (
        <>
          <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-gray-200 dark:bg-dark-border">
            {lista.map((f) => {
              const v = Math.max(faixas?.[f] ?? 0, 0);
              if (v <= 0) return null;
              return (
                <div
                  key={f}
                  className={`h-full ${COR_FAIXA[f]}`}
                  style={{ width: `${(v / soma) * 100}%` }}
                  title={`${ROTULO_FAIXA_RECEBIMENTO[f]}: ${fmtValor(v)}`}
                />
              );
            })}
          </div>
          <ul className="mt-2 max-w-sm space-y-0.5">
            {lista.map((f) => {
              const v = Math.max(faixas?.[f] ?? 0, 0);
              const clicavel = !!onAbrir && v > 0;
              return (
                <li
                  key={f}
                  onClick={clicavel ? () => onAbrir(f) : undefined}
                  className={`flex items-center gap-2 text-[11px] ${
                    f === FAIXA_OUTROS
                      ? "mt-1 border-t border-dashed border-gray-200 dark:border-dark-border pt-1"
                      : ""
                  } ${v > 0 ? "text-gray-700 dark:text-dark-text" : "text-gray-400"} ${
                    clicavel
                      ? "-mx-1 cursor-pointer rounded px-1 hover:bg-white dark:hover:bg-dark-bg"
                      : ""
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${COR_FAIXA[f]}`}
                  />
                  <span
                    className={`flex-1 ${clicavel ? "" : "cursor-help"}`}
                    title={
                      clicavel
                        ? `${DICA_FAIXA_RECEBIMENTO[f]} Clique para ver os pagamentos.`
                        : DICA_FAIXA_RECEBIMENTO[f]
                    }
                  >
                    {ROTULO_FAIXA_RECEBIMENTO[f]}
                    {f === FAIXA_OUTROS && (
                      <span className="text-gray-400"> · fora do %</span>
                    )}
                  </span>
                  <span
                    className="font-semibold tabular-nums"
                    title={fmtValor(v)}
                  >
                    {formatValorCurto(v)}
                  </span>
                  <span className="w-9 text-right tabular-nums text-gray-400">
                    {soma > 0 ? `${Math.round((v / soma) * 100)}%` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
          {onAbrir && (
            <button
              type="button"
              onClick={() => onAbrir()}
              className="mt-2 text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              Ver pagamentos um a um →
            </button>
          )}
        </>
      )}
    </div>
  );
};

const OrigemRecebidoCobradores: React.FC<{
  linhas: OrigemCobradorLinha[];
  /** null = carregando. */
  semEle: Map<string, SemEleCobrador> | null;
  /** Conta para ele por faixa (null = carregando). */
  contaFaixas: Map<string, PorFaixa> | null;
  erro?: string | null;
  /** App e atribuido ainda carregando. */
  carregando?: boolean;
  /** Periodo (YYYY-MM-DD), para a lista de pagamentos. */
  de: string;
  ate: string;
}> = ({ linhas, semEle, contaFaixas, erro, carregando = false, de, ate }) => {
  const [lista, setLista] = useState<{
    id: string;
    nome: string;
    faixa?: number;
  } | null>(null);
  const [chave, setChave] = useState<Chave>("conta");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [aberto, setAberto] = useState<string | null>(null);
  const ordenar = (k: Chave) => {
    if (k === chave) setDir((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setChave(k);
      setDir(k === "name" ? "asc" : "desc");
    }
  };
  const alternar = (id: string) => setAberto((a) => (a === id ? null : id));

  const semEleCarregando = semEle === null && !erro;
  const faixasCarregando = contaFaixas === null;
  /** O % precisa das duas faixas (conta e sem ele). */
  const pctCarregando = semEleCarregando || faixasCarregando;

  const pctDe = (dele: number, semEleAtr: number): number | null => {
    const t = Math.max(dele, 0) + Math.max(semEleAtr, 0);
    return t > 0 ? Math.max(dele, 0) / t : null;
  };

  const contas = useMemo(
    () =>
      linhas.map((l) => {
        const app = l.direto + l.acordo;
        const conta = app + l.atribuido;
        const s = semEle?.get(l.id);
        const semEleValor = s?.valor ?? 0;
        const faixasConta = contaFaixas?.get(l.id);
        const contaAtrasado = somaAtrasado(faixasConta);
        const semEleAtrasado = somaAtrasado(s?.porFaixa);
        return {
          ...l,
          app,
          conta,
          semEleValor,
          semEleClientes: s?.clientes ?? 0,
          total: Math.max(conta, 0) + semEleValor,
          faixasConta,
          faixasSemEle: s?.porFaixa,
          contaAtrasado,
          semEleAtrasado,
          pct: pctDe(contaAtrasado, semEleAtrasado),
        };
      }),
    [linhas, semEle, contaFaixas],
  );

  const ordenadas = useMemo(() => {
    const valor = (c: (typeof contas)[number]): number | string => {
      switch (chave) {
        case "name":
          return c.name;
        case "app":
          return c.app;
        case "atribuido":
          return c.atribuido;
        case "semEle":
          return c.semEleValor;
        case "total":
          return c.total;
        case "pct":
          return c.pct ?? -1;
        default:
          return c.conta;
      }
    };
    return [...contas].sort((a, b) => {
      const va = valor(a);
      const vb = valor(b);
      const r =
        typeof va === "string"
          ? va.localeCompare(String(vb), "pt-BR")
          : va - (vb as number);
      return dir === "asc" ? r : -r;
    });
  }, [contas, chave, dir]);

  const total = useMemo(() => {
    const t = {
      app: 0,
      atribuido: 0,
      aguardandoQtd: 0,
      conta: 0,
      semEleValor: 0,
      semEleClientes: 0,
      contaAtrasado: 0,
      semEleAtrasado: 0,
    };
    contas.forEach((c) => {
      t.app += c.app;
      t.atribuido += c.atribuido;
      t.aguardandoQtd += c.aguardando.qtd;
      t.conta += c.conta;
      t.semEleValor += c.semEleValor;
      t.semEleClientes += c.semEleClientes;
      t.contaAtrasado += c.contaAtrasado;
      t.semEleAtrasado += c.semEleAtrasado;
    });
    return {
      ...t,
      total: Math.max(t.conta, 0) + t.semEleValor,
      pct: pctDe(t.contaAtrasado, t.semEleAtrasado),
    };
  }, [contas]);

  const v = (n: number, loading = carregando) =>
    loading ? "…" : formatValorCurto(n);

  const th =
    "px-3 py-2.5 text-center whitespace-nowrap bg-gray-50 dark:bg-dark-bg";
  const sub =
    "block text-[11px] font-normal text-gray-500 dark:text-dark-text-secondary";
  /** Celula clicavel (abre as faixas): sublinhado pontilhado no hover. */
  const botaoCelula =
    "inline-flex flex-col items-center rounded-md px-2 py-0.5 hover:bg-blue-50 dark:hover:bg-blue-900/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500 dark:text-dark-text-secondary">
        <span>
          Clique em <strong>Total dele</strong> ou{" "}
          <strong>Pagou na loja sem ele</strong> para ver por faixa de atraso.
          Passe o mouse nos títulos para entender cada coluna.
        </span>
        <span
          className="ml-auto inline-flex items-center gap-1"
          title="Cada cliente conta para o cobrador que era dono da carteira no dia em que pagou. “Pagou na loja sem ele” só entra se o cobrador não lançou nada daquele cliente no app (pagamento num mês e baixa no mês vizinho, até 45 dias, não conta). A faixa é o atraso no dia do pagamento, a partir de 1 dia — nas Metas é o atraso no início do mês, por isso os valores por faixa não batem com elas."
        >
          <Info className="h-3.5 w-3.5" /> como é contado
        </span>
      </div>

      {erro && (
        <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          Não foi possível calcular o que a loja recebeu sem o cobrador: {erro}
        </div>
      )}

      <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 dark:border-dark-border text-[10px] font-bold text-gray-600 dark:text-dark-text-secondary uppercase tracking-wider">
              <th className={`${th} w-8`}>#</th>
              <SortTh
                active={chave === "name"}
                dir={dir}
                onClick={() => ordenar("name")}
                className={`${th} text-left`}
              >
                Cobrador
              </SortTh>
              <SortTh
                active={chave === "app"}
                dir={dir}
                onClick={() => ordenar("app")}
                className={`${th} border-l border-gray-200 dark:border-dark-border`}
                title="O cobrador recebeu do cliente e lançou no app: Pix, dinheiro, boleto, cartão e parcelas de acordo. Estornos já descontados."
              >
                Recebeu ele mesmo
              </SortTh>
              <SortTh
                active={chave === "atribuido"}
                dir={dir}
                onClick={() => ordenar("atribuido")}
                className={th}
                title="O cliente pagou na loja depois que o cobrador falou com ele. O cobrador pediu e o gestor aprovou (Correções > Pagos na loja), então o valor conta para ele."
              >
                Pagou na loja, crédito dele
              </SortTh>
              <SortTh
                active={chave === "conta"}
                dir={dir}
                onClick={() => ordenar("conta")}
                className={th}
                title="Recebeu ele mesmo + pagou na loja com crédito dele. É o que conta no desempenho e na meta do cobrador. Clique no valor para ver por faixa de atraso."
              >
                Total dele
              </SortTh>
              <SortTh
                active={chave === "semEle"}
                dir={dir}
                onClick={() => ordenar("semEle")}
                className={`${th} border-l border-gray-200 dark:border-dark-border`}
                title="Clientes da carteira dele que pagaram na loja ou no boleto sem nenhum registro do cobrador. Não conta para ele. Clique no valor para ver por faixa de atraso."
              >
                Pagou na loja sem ele
              </SortTh>
              <SortTh
                active={chave === "total"}
                dir={dir}
                onClick={() => ordenar("total")}
                className={th}
                title="Tudo o que entrou dos clientes dele no período: total dele + pagou na loja sem ele."
              >
                Total que entrou
              </SortTh>
              <SortTh
                active={chave === "pct"}
                dir={dir}
                onClick={() => ordenar("pct")}
                className={th}
                title="Só clientes atrasados: dos atrasados que pagaram, quanto passou pelo cobrador. Quem pagou em dia não entra, porque pagaria de qualquer jeito. Verde = passou por ele; cinza = pagou na loja sem ele."
              >
                % cobrado por ele
              </SortTh>
            </tr>
          </thead>
          <tbody>
            {ordenadas.map((c, i) => {
              const estaAberto = aberto === c.id;
              const Seta = estaAberto ? ChevronUp : ChevronDown;
              return (
                <Fragment key={c.id}>
                  <tr
                    className={`border-b border-gray-100 dark:border-dark-border ${
                      estaAberto
                        ? "bg-blue-50/60 dark:bg-blue-900/10"
                        : "even:bg-gray-50 dark:even:bg-dark-bg"
                    }`}
                  >
                    <td className="px-2 py-2.5 text-center text-[11px] text-gray-400">
                      {i + 1}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-gray-900 dark:text-dark-text whitespace-nowrap">
                        {c.name}
                      </div>
                      <div className="text-[10px] text-gray-400 dark:text-dark-text-secondary">
                        {USER_TYPE_LABELS[c.type]}
                      </div>
                    </td>
                    <td
                      className="px-3 py-2.5 text-center tabular-nums border-l border-gray-200 dark:border-dark-border"
                      title={carregando ? undefined : fmtValor(c.app)}
                    >
                      <span className="font-semibold text-gray-900 dark:text-dark-text">
                        {v(c.app)}
                      </span>
                      {!carregando && c.acordo > 0.01 && (
                        <span className={sub}>
                          {formatValorCurto(c.acordo)} de acordo
                        </span>
                      )}
                    </td>
                    <td
                      className="px-3 py-2.5 text-center tabular-nums"
                      title={carregando ? undefined : fmtValor(c.atribuido)}
                    >
                      <span className="font-semibold text-gray-900 dark:text-dark-text">
                        {v(c.atribuido)}
                      </span>
                      {c.aguardando.qtd > 0 && (
                        <span
                          className="block text-[11px] font-semibold text-amber-700 dark:text-amber-400"
                          title={`${fmtValor(c.aguardando.valor)} em pedidos aguardando sua decisão (Correções > Pagos na loja). Não somam até aprovar.`}
                        >
                          {plural(
                            c.aguardando.qtd,
                            "pedido aguardando",
                            "pedidos aguardando",
                          )}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums">
                      <button
                        type="button"
                        onClick={() => alternar(c.id)}
                        aria-expanded={estaAberto}
                        className={botaoCelula}
                        title={
                          carregando
                            ? undefined
                            : `${fmtValor(c.conta)} · clique para ver por faixa`
                        }
                      >
                        <span className="inline-flex items-center gap-1 text-base font-extrabold text-gray-900 dark:text-dark-text">
                          {v(c.conta)}
                          <Seta className="h-3.5 w-3.5 text-gray-400" />
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums border-l border-gray-200 dark:border-dark-border">
                      <button
                        type="button"
                        onClick={() => alternar(c.id)}
                        aria-expanded={estaAberto}
                        className={botaoCelula}
                        title={
                          semEleCarregando
                            ? undefined
                            : `${fmtValor(c.semEleValor)} · clique para ver por faixa`
                        }
                      >
                        <span className="inline-flex items-center gap-1 font-semibold text-gray-600 dark:text-dark-text-secondary">
                          {erro ? "—" : v(c.semEleValor, semEleCarregando)}
                          <Seta className="h-3.5 w-3.5 text-gray-400" />
                        </span>
                        {!semEleCarregando && c.semEleClientes > 0 && (
                          <span className={sub}>
                            {plural(c.semEleClientes, "cliente", "clientes")}
                          </span>
                        )}
                      </button>
                    </td>
                    <td
                      className="px-3 py-2.5 text-center tabular-nums"
                      title={
                        carregando || semEleCarregando || erro
                          ? undefined
                          : fmtValor(c.total)
                      }
                    >
                      <span className="font-bold text-gray-900 dark:text-dark-text">
                        {erro
                          ? "—"
                          : v(c.total, carregando || semEleCarregando)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums">
                      {erro ? (
                        <span className="text-gray-400">—</span>
                      ) : pctCarregando ? (
                        <span className="text-gray-400">…</span>
                      ) : c.pct === null ? (
                        <span
                          className="text-gray-400"
                          title="Nenhum dinheiro de cliente atrasado no período"
                        >
                          —
                        </span>
                      ) : (
                        <>
                          <span className="font-semibold text-gray-900 dark:text-dark-text">
                            {Math.round(c.pct * 100)}%
                          </span>
                          <BarraPassou
                            dele={c.contaAtrasado}
                            semEle={c.semEleAtrasado}
                          />
                        </>
                      )}
                    </td>
                  </tr>
                  {estaAberto && (
                    <tr className="border-b border-gray-200 dark:border-dark-border bg-blue-50/40 dark:bg-blue-900/10">
                      <td />
                      <td colSpan={7} className="px-3 pb-4 pt-2">
                        <div className="mb-2 text-[11px] text-gray-500 dark:text-dark-text-secondary">
                          Por faixa de atraso no dia em que o cliente pagou.
                        </div>
                        <div className="grid gap-6 md:grid-cols-2">
                          <LadoFaixas
                            titulo="Total dele"
                            total={c.conta}
                            faixas={c.faixasConta}
                            carregando={carregando || faixasCarregando}
                            onAbrir={(faixa) =>
                              setLista({ id: c.id, nome: c.name, faixa })
                            }
                          />
                          <LadoFaixas
                            titulo="Pagou na loja sem ele"
                            total={c.semEleValor}
                            faixas={c.faixasSemEle}
                            semAcordo
                            carregando={semEleCarregando}
                          />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {ordenadas.length === 0 && (
              <tr>
                <td
                  colSpan={8}
                  className="px-6 py-12 text-center text-sm text-gray-400 dark:text-dark-text-secondary"
                >
                  Nenhum cobrador encontrado para esse filtro.
                </td>
              </tr>
            )}
          </tbody>
          {ordenadas.length > 1 && (
            <tfoot>
              <tr className="border-t-2 border-gray-300 dark:border-dark-border bg-gray-100 dark:bg-dark-bg font-bold">
                <td />
                <td className="px-3 py-2.5 text-gray-900 dark:text-dark-text">
                  Total
                </td>
                <td
                  className="px-3 py-2.5 text-center tabular-nums border-l border-gray-200 dark:border-dark-border"
                  title={fmtValor(total.app)}
                >
                  {v(total.app)}
                </td>
                <td
                  className="px-3 py-2.5 text-center tabular-nums"
                  title={fmtValor(total.atribuido)}
                >
                  {v(total.atribuido)}
                  {total.aguardandoQtd > 0 && (
                    <span className="block text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                      {plural(total.aguardandoQtd, "aguardando", "aguardando")}
                    </span>
                  )}
                </td>
                <td
                  className="px-3 py-2.5 text-center tabular-nums text-base font-extrabold"
                  title={fmtValor(total.conta)}
                >
                  {v(total.conta)}
                </td>
                <td
                  className="px-3 py-2.5 text-center tabular-nums border-l border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-text-secondary"
                  title={fmtValor(total.semEleValor)}
                >
                  {erro ? "—" : v(total.semEleValor, semEleCarregando)}
                  {!semEleCarregando && total.semEleClientes > 0 && (
                    <span className={sub}>
                      {plural(total.semEleClientes, "cliente", "clientes")}
                    </span>
                  )}
                </td>
                <td
                  className="px-3 py-2.5 text-center tabular-nums"
                  title={
                    carregando || semEleCarregando || erro
                      ? undefined
                      : fmtValor(total.total)
                  }
                >
                  {erro ? "—" : v(total.total, carregando || semEleCarregando)}
                </td>
                <td className="px-3 py-2.5 text-center tabular-nums">
                  {erro || pctCarregando || total.pct === null ? (
                    <span className="text-gray-400">
                      {pctCarregando && !erro ? "…" : "—"}
                    </span>
                  ) : (
                    <>
                      {Math.round(total.pct * 100)}%
                      <BarraPassou
                        dele={total.contaAtrasado}
                        semEle={total.semEleAtrasado}
                      />
                    </>
                  )}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {lista && (
        <PagamentosCobradorModal
          cobradorId={lista.id}
          cobradorNome={lista.nome}
          de={de}
          ate={ate}
          faixaInicial={lista.faixa}
          onClose={() => setLista(null)}
        />
      )}
    </div>
  );
};

export default OrigemRecebidoCobradores;
