import React, { useMemo, useState } from "react";
import { Info } from "lucide-react";
import SortTh from "../common/SortTh";
import { formatCurrency, formatValorCurto } from "../../utils/formatters";
import { USER_TYPE_LABELS } from "../../config/profiles";
import { UserType } from "../../types";
import { SemEleCobrador } from "../../filters/origemRecebido";

// Item 145, etapa 1: "De onde veio o recebido", uma linha por cobrador.
// Compara o que passou por ele (app + pago na loja atribuido pelo gestor) com
// o que a loja recebeu de clientes dele sem nenhum registro dele. A conta do
// "sem ele" e de filters/origemRecebido; app e atribuido vem das mesmas
// somas do card Desempenho (CollectorsSummary).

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

/** Barra: verde = app, verde claro = atribuido, cinza = loja sem ele. */
const Barra: React.FC<{ app: number; atribuido: number; semEle: number }> = ({
  app,
  atribuido,
  semEle,
}) => {
  const t = Math.max(app, 0) + Math.max(atribuido, 0) + semEle;
  if (t <= 0) return null;
  const w = (n: number) => `${(Math.max(n, 0) / t) * 100}%`;
  return (
    <div
      className="mx-auto mt-1 flex h-2 w-24 overflow-hidden rounded-full bg-gray-200 dark:bg-dark-border"
      title={`App: ${fmtValor(app)} · Pago na loja atribuído: ${fmtValor(atribuido)} · Loja sem ele: ${fmtValor(semEle)}`}
    >
      <div className="h-full bg-green-500" style={{ width: w(app) }} />
      <div
        className="h-full bg-green-300 dark:bg-green-700"
        style={{ width: w(atribuido) }}
      />
      <div
        className="h-full bg-gray-400 dark:bg-gray-500"
        style={{ width: w(semEle) }}
      />
    </div>
  );
};

const OrigemRecebidoCobradores: React.FC<{
  linhas: OrigemCobradorLinha[];
  /** null = carregando. */
  semEle: Map<string, SemEleCobrador> | null;
  erro?: string | null;
  /** App e atribuido ainda carregando. */
  carregando?: boolean;
}> = ({ linhas, semEle, erro, carregando = false }) => {
  const [chave, setChave] = useState<Chave>("conta");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const ordenar = (k: Chave) => {
    if (k === chave) setDir((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setChave(k);
      setDir(k === "name" ? "asc" : "desc");
    }
  };

  const semEleCarregando = semEle === null && !erro;
  const contas = useMemo(
    () =>
      linhas.map((l) => {
        const app = l.direto + l.acordo;
        const conta = app + l.atribuido;
        const s = semEle?.get(l.id);
        const semEleValor = s?.valor ?? 0;
        const total = Math.max(conta, 0) + semEleValor;
        return {
          ...l,
          app,
          conta,
          semEleValor,
          semEleClientes: s?.clientes ?? 0,
          total,
          pct: total > 0 ? Math.max(conta, 0) / total : null,
        };
      }),
    [linhas, semEle],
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
      direto: 0,
      acordo: 0,
      app: 0,
      atribuido: 0,
      aguardandoQtd: 0,
      conta: 0,
      semEleValor: 0,
      semEleClientes: 0,
    };
    contas.forEach((c) => {
      t.direto += c.direto;
      t.acordo += c.acordo;
      t.app += c.app;
      t.atribuido += c.atribuido;
      t.aguardandoQtd += c.aguardando.qtd;
      t.conta += c.conta;
      t.semEleValor += c.semEleValor;
      t.semEleClientes += c.semEleClientes;
    });
    const soma = Math.max(t.conta, 0) + t.semEleValor;
    return {
      ...t,
      total: soma,
      pct: soma > 0 ? Math.max(t.conta, 0) / soma : null,
    };
  }, [contas]);

  const v = (n: number, loading = carregando) =>
    loading ? "…" : formatValorCurto(n);

  const th =
    "px-3 py-2.5 text-center whitespace-nowrap bg-gray-50 dark:bg-dark-bg";
  const sub =
    "block text-[11px] font-normal text-gray-500 dark:text-dark-text-secondary";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500 dark:text-dark-text-secondary">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-green-500" /> recebeu pelo
          app
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-green-300 dark:bg-green-700" />{" "}
          pago na loja atribuído pelo gestor
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-gray-400" /> a loja recebeu
          sem ele
        </span>
        <span
          className="ml-auto inline-flex items-center gap-1"
          title="“Sem ele”: o que o ERP baixou de clientes que eram da carteira do cobrador no dia do pagamento, sem pagamento no app nem atribuição do mesmo cliente. Registro num mês e baixa no vizinho (até 45 dias) não conta, como na Conferência."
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
                title="Lançado por ele no app no período, com as parcelas de acordo (estornos descontados)"
              >
                Recebeu pelo app
              </SortTh>
              <SortTh
                active={chave === "atribuido"}
                dir={dir}
                onClick={() => ordenar("atribuido")}
                className={th}
                title="O cliente pagou na loja e o gestor aprovou o pedido do cobrador (Correções > Pagos na loja)"
              >
                Pago na loja atribuído
              </SortTh>
              <SortTh
                active={chave === "conta"}
                dir={dir}
                onClick={() => ordenar("conta")}
                className={th}
                title="App + pago na loja atribuído: o que conta no desempenho e na meta"
              >
                Conta para ele
              </SortTh>
              <SortTh
                active={chave === "semEle"}
                dir={dir}
                onClick={() => ordenar("semEle")}
                className={`${th} border-l border-gray-200 dark:border-dark-border`}
                title="Clientes da carteira dele no dia do pagamento que pagaram na loja sem registro dele. Não conta para ele."
              >
                A loja recebeu sem ele
              </SortTh>
              <SortTh
                active={chave === "total"}
                dir={dir}
                onClick={() => ordenar("total")}
                className={th}
                title="Total recebido: o que conta para ele + o que a loja recebeu sem ele"
              >
                Total recebido
              </SortTh>
              <SortTh
                active={chave === "pct"}
                dir={dir}
                onClick={() => ordenar("pct")}
                className={th}
                title="Do total recebido, quanto passou por ele (conta para ele ÷ total recebido)"
              >
                Passou por ele
              </SortTh>
            </tr>
          </thead>
          <tbody>
            {ordenadas.map((c, i) => (
              <tr
                key={c.id}
                className="border-b border-gray-100 dark:border-dark-border even:bg-gray-50 dark:even:bg-dark-bg"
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
                <td
                  className="px-3 py-2.5 text-center tabular-nums"
                  title={carregando ? undefined : fmtValor(c.conta)}
                >
                  <span className="text-base font-extrabold text-gray-900 dark:text-dark-text">
                    {v(c.conta)}
                  </span>
                </td>
                <td
                  className="px-3 py-2.5 text-center tabular-nums border-l border-gray-200 dark:border-dark-border"
                  title={semEleCarregando ? undefined : fmtValor(c.semEleValor)}
                >
                  <span className="font-semibold text-gray-600 dark:text-dark-text-secondary">
                    {erro ? "—" : v(c.semEleValor, semEleCarregando)}
                  </span>
                  {!semEleCarregando && c.semEleClientes > 0 && (
                    <span className={sub}>
                      {plural(c.semEleClientes, "cliente", "clientes")}
                    </span>
                  )}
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
                    {erro ? "—" : v(c.total, carregando || semEleCarregando)}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-center tabular-nums">
                  {carregando || semEleCarregando || erro ? (
                    <span className="text-gray-400">…</span>
                  ) : c.pct === null ? (
                    <span className="text-gray-400">—</span>
                  ) : (
                    <>
                      <span className="font-semibold text-gray-900 dark:text-dark-text">
                        {Math.round(c.pct * 100)}%
                      </span>
                      <Barra
                        app={c.app}
                        atribuido={c.atribuido}
                        semEle={c.semEleValor}
                      />
                    </>
                  )}
                </td>
              </tr>
            ))}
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
                  {carregando ||
                  semEleCarregando ||
                  erro ||
                  total.pct === null ? (
                    <span className="text-gray-400">…</span>
                  ) : (
                    <>
                      {Math.round(total.pct * 100)}%
                      <Barra
                        app={total.app}
                        atribuido={total.atribuido}
                        semEle={total.semEleValor}
                      />
                    </>
                  )}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
};

export default OrigemRecebidoCobradores;
