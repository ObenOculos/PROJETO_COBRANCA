import React, { useMemo } from "react";
import { supabase } from "../../lib/supabase";
import {
  formatCurrency,
  formatValorCurto as fmtValorCurto,
} from "../../utils/formatters";
import { useConsultaCache } from "../../hooks/useInadimplenciaHistorico";
import { COR_EM_DIA, TONS_FAIXA } from "../../config/faixasAtraso";
import { fimDoMes, inicioDoMes } from "../../filters/periodo";
import type {
  ColunaClientes,
  SelecaoClientes,
} from "./ContasReceberClientesModal";
import { InfoDica } from "./ResumoEmpresa";

// Contas a receber por faixa de atraso (08/12, anotacoes: "incluir rec por
// faixa historico"). RPC contas_receber_faixas (migration 20261208000014),
// mesma base e filtros da aba:
//  - Atraso de hoje: saldo em aberto por faixa (foto de hoje).
//  - Recebido por faixa: dinheiro que entrou no periodo, por mes, pela faixa
//    de atraso no dia do pagamento (em dia, 1-30, 31-60...).

interface LinhaRpc {
  tipo: "recebido" | "aberto";
  mes: string | null;
  faixa: number;
  valor: number | string;
  parcelas: number;
}

const FAIXAS: { id: number; rotulo: string; curto: string }[] = [
  { id: 0, rotulo: "Em dia ou antecipado", curto: "Em dia" },
  { id: 1, rotulo: "1 a 30 dias", curto: "1–30" },
  { id: 31, rotulo: "31 a 60 dias", curto: "31–60" },
  { id: 61, rotulo: "61 a 90 dias", curto: "61–90" },
  { id: 91, rotulo: "91 a 180 dias", curto: "91–180" },
  { id: 181, rotulo: "181 a 365 dias", curto: "181–365" },
  { id: 366, rotulo: "Mais de 1 ano", curto: "+1 ano" },
];
const FAIXAS_ATRASO = FAIXAS.filter((f) => f.id > 0);

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloMes = (ym: string): string => {
  const [a, m] = ym.split("-");
  return `${MESES[Number(m) - 1]}/${a.slice(2)}`;
};

const num = (v: number | string | null | undefined): number =>
  Number(v ?? 0) || 0;

/** Valor da tabela: inteiro, sem "R$" (como a tabela do BI); vazio se zero. */
const v = (n: number): string =>
  Math.abs(n) < 0.5 ? "" : Math.round(n).toLocaleString("pt-BR");

const pct = (parte: number, total: number): string =>
  total > 0 ? `${Math.round((parte / total) * 100)}%` : "";

const chaveLista = (l: string[] | null) => (l ? [...l].sort().join(",") : "*");

const ContasReceberFaixas: React.FC<{
  dateFrom: string;
  dateTo: string;
  lojas: string[] | null;
  cobradores: string[] | null;
  /** Clicar num valor recebido: abre os clientes (item 167). */
  onClientes: (s: SelecaoClientes) => void;
}> = ({ dateFrom, dateTo, lojas, cobradores, onClientes }) => {
  const consulta = useConsultaCache<LinhaRpc[]>(
    `contasReceberFaixas|${dateFrom}|${dateTo}|${chaveLista(lojas)}|${chaveLista(cobradores)}`,
    async () => {
      const { data, error } = await supabase.rpc("contas_receber_faixas", {
        p_de: dateFrom,
        p_ate: dateTo,
        ...(lojas ? { p_lojas: lojas } : {}),
        ...(cobradores ? { p_cobradores: cobradores } : {}),
      });
      if (error) throw error;
      return (data ?? []) as LinhaRpc[];
    },
    !!dateFrom && !!dateTo && dateFrom <= dateTo,
    "Erro ao buscar o contas a receber por faixa:",
  );

  const { aberto, aVencer, vencido, meses, totalPorFaixa, totalGeral } =
    useMemo(() => {
      const rows = consulta.dados ?? [];
      const ab = new Map<number, { valor: number; parcelas: number }>();
      const porMes = new Map<string, Map<number, number>>();
      rows.forEach((r) => {
        if (r.tipo === "aberto") {
          ab.set(r.faixa, { valor: num(r.valor), parcelas: r.parcelas });
        } else if (r.mes) {
          const m = porMes.get(r.mes) ?? new Map<number, number>();
          m.set(r.faixa, (m.get(r.faixa) ?? 0) + num(r.valor));
          porMes.set(r.mes, m);
        }
      });
      const mesesOrd = [...porMes.entries()].sort((a, b) =>
        a[0].localeCompare(b[0]),
      );
      const tf = new Map<number, number>();
      mesesOrd.forEach(([, m]) =>
        m.forEach((val, f) => tf.set(f, (tf.get(f) ?? 0) + val)),
      );
      return {
        aberto: ab,
        aVencer: ab.get(-1)?.valor ?? 0,
        vencido: FAIXAS_ATRASO.reduce((s, f) => s + (ab.get(f.id)?.valor ?? 0), 0),
        meses: mesesOrd,
        totalPorFaixa: tf,
        totalGeral: [...tf.values()].reduce((s, x) => s + x, 0),
      };
    }, [consulta.dados]);

  /** Valor clicavel; ym = null: linha Total (o periodo todo). */
  const valorClicavel = (
    val: number,
    coluna: ColunaClientes,
    nome: string,
    ym: string | null,
  ) => {
    const texto = v(val);
    if (!texto) return null;
    // O mes cortado pelo periodo do filtro.
    const de = ym && inicioDoMes(ym) > dateFrom ? inicioDoMes(ym) : dateFrom;
    const ate = ym && fimDoMes(ym) < dateTo ? fimDoMes(ym) : dateTo;
    const periodo = ym
      ? rotuloMes(ym)
      : `${de.split("-").reverse().join("/")} a ${ate.split("-").reverse().join("/")}`;
    return (
      <button
        type="button"
        title={`Ver os clientes: ${nome}, ${periodo}`}
        onClick={() => onClientes({ coluna, nome, de, ate, periodo })}
        className="tabular-nums underline decoration-dotted decoration-gray-300 underline-offset-4 hover:text-blue-600 hover:decoration-solid dark:decoration-gray-600 dark:hover:text-blue-400"
      >
        {texto}
      </button>
    );
  };

  const maxAtraso = Math.max(
    1,
    ...FAIXAS_ATRASO.map((f) => aberto.get(f.id)?.valor ?? 0),
  );
  const carregando = !consulta.dados && !consulta.erro;

  if (consulta.erro) {
    return (
      <div className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
        Não foi possível carregar o contas a receber por faixa de atraso.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[14rem_minmax(0,1fr)] 2xl:grid-cols-[22rem_minmax(0,1fr)] gap-4">
      {/* Foto de hoje: saldo em aberto por faixa de atraso */}
      <section className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-dark-text">
          Atraso de hoje por faixa
          <InfoDica>
            Saldo em aberto hoje (a carteira toda nos filtros de loja e
            cobrador; não depende do período), pela idade do atraso.
          </InfoDica>
        </h3>
        <div className="rounded-xl border border-gray-200 dark:border-dark-border p-3 space-y-3">
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <div title={formatCurrency(vencido, false)}>
              <div className={`text-xl font-extrabold tabular-nums text-red-600 dark:text-red-400 ${carregando ? "animate-pulse" : ""}`}>
                {carregando ? "…" : fmtValorCurto(vencido)}
              </div>
              <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary">vencido</div>
            </div>
            <div title={formatCurrency(aVencer, false)}>
              <div className={`text-xl font-extrabold tabular-nums text-gray-900 dark:text-dark-text ${carregando ? "animate-pulse" : ""}`}>
                {carregando ? "…" : fmtValorCurto(aVencer)}
              </div>
              <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary">a vencer</div>
            </div>
          </div>
          <div className="space-y-1.5 border-t border-gray-200 dark:border-dark-border/60 pt-2.5">
            {FAIXAS_ATRASO.map((f) => {
              const a = aberto.get(f.id);
              const val = a?.valor ?? 0;
              return (
                <div
                  key={f.id}
                  className="grid grid-cols-[5.5rem_1fr_4.5rem] items-center gap-2 text-xs"
                  title={`${f.rotulo}: ${formatCurrency(val, false)} em ${a?.parcelas ?? 0} parcelas`}
                >
                  <span className="text-gray-700 dark:text-dark-text">{f.rotulo}</span>
                  <div className="h-2.5 rounded-full bg-gray-100 dark:bg-dark-bg">
                    {val > 0.5 && (
                      <div
                        className="h-full rounded-full bg-red-500"
                        style={{ width: `${Math.max((val / maxAtraso) * 100, 2)}%` }}
                      />
                    )}
                  </div>
                  <span className="text-right font-semibold tabular-nums text-gray-900 dark:text-dark-text">
                    {val > 0.5 ? fmtValorCurto(val) : "—"}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Recebido no periodo, por mes e faixa de atraso no pagamento */}
      <section className="space-y-2 min-w-0">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-dark-text">
          Recebido por faixa de atraso
          <InfoDica>
            Dinheiro que entrou no período, pela idade do atraso no dia do
            pagamento. Mostra se a cobrança está trazendo atraso recente ou
            antigo. Parcela paga em partes conta cada parte na sua data.
          </InfoDica>
        </h3>
        {carregando ? (
          <div className="py-8 text-center text-sm text-gray-500">Carregando…</div>
        ) : meses.length === 0 ? (
          <div className="py-8 text-center text-sm text-gray-500">
            Nenhum recebimento no período.
          </div>
        ) : (
          // 23/12: discreta de proposito (o destaque e a tabela de cima). O % fica
          // ao lado do valor e so desce se faltar largura, sem rolagem lateral.
          <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-dark-border">
            <table className="w-full min-w-[480px] border-separate border-spacing-0 text-center text-xs tabular-nums 2xl:text-[13px]">
              <thead>
                <tr className="bg-gray-100 text-xs text-gray-700 dark:bg-dark-bg dark:text-dark-text-secondary">
                  <th title="Mês do pagamento" className="px-1 py-1.5 font-semibold leading-tight">Mês</th>
                  {FAIXAS.map((f, i) => (
                    <th key={f.id} title={f.rotulo} className="px-1 py-1.5 font-semibold whitespace-nowrap">
                      <span
                        aria-hidden="true"
                        className={`mr-1 inline-block h-2 w-2 rounded-full ${i === 0 ? COR_EM_DIA : TONS_FAIXA[i - 1].bg}`}
                      />
                      {f.curto}
                    </th>
                  ))}
                  <th className="px-1 py-1.5 font-semibold">Total</th>
                </tr>
              </thead>
              <tbody className="text-gray-800 dark:text-dark-text">
                {meses.map(([ym, m], n) => {
                  const tot = [...m.values()].reduce((s, x) => s + x, 0);
                  return (
                    <tr
                      key={ym}
                      className={n % 2 ? "bg-gray-50 dark:bg-dark-bg/40" : "bg-white dark:bg-dark-bg-secondary"}
                    >
                      <td className="border-b border-gray-200 px-1 py-1 font-semibold whitespace-nowrap dark:border-dark-border">{rotuloMes(ym)}</td>
                      {FAIXAS.map((f) => {
                        const val = m.get(f.id) ?? 0;
                        return (
                          <td
                            key={f.id}
                            className="border-b border-gray-200 px-0.5 py-1 leading-tight dark:border-dark-border"
                            title={val > 0.5 ? `${formatCurrency(val, false)} (${pct(val, tot)} do mês)` : undefined}
                          >
                            {valorClicavel(
                              val,
                              `faixa_${f.id}`,
                              `Recebido · ${f.rotulo}`,
                              ym,
                            )}
                            {val > 0.5 && (
                              <span className="ml-1 inline-block text-[11px] text-gray-600 dark:text-dark-text-secondary">
                                {pct(val, tot)}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="border-b border-gray-200 px-1 py-1 font-semibold whitespace-nowrap dark:border-dark-border">{valorClicavel(tot, "entrou", "Total que entrou", ym)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-gray-100 font-semibold text-gray-900 dark:bg-dark-bg dark:text-dark-text">
                  <td className="px-1 py-1.5">Total</td>
                  {FAIXAS.map((f) => {
                    const val = totalPorFaixa.get(f.id) ?? 0;
                    return (
                      <td key={f.id} className="px-0.5 py-1.5 leading-tight">
                        {valorClicavel(
                          val,
                          `faixa_${f.id}`,
                          `Recebido · ${f.rotulo}`,
                          null,
                        )}
                        {val > 0.5 && (
                          <span className="ml-1 inline-block text-[11px] font-normal text-gray-600 dark:text-dark-text-secondary">
                            {pct(val, totalGeral)}
                          </span>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-1 py-1.5 whitespace-nowrap">{valorClicavel(totalGeral, "entrou", "Total que entrou", null)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default ContasReceberFaixas;
