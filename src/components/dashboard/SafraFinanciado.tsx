import React, { useMemo, useState } from "react";
import { CalendarClock, HandCoins, Landmark, TrendingDown } from "lucide-react";
import { supabase } from "../../lib/supabase";
import {
  formatCurrency,
  formatValorCurto as fmtValorCurto,
} from "../../utils/formatters";
import { todayLocalStr } from "../../config/visitStatus";
import {
  useConsultaCache,
  useHistorico,
} from "../../hooks/useInadimplenciaHistorico";
import {
  INADIMPLENCIA_A_PARTIR_DIAS,
  nivelInadimplencia,
} from "../../filters/inadimplencia";
import FiltroMultiplo from "../common/FiltroMultiplo";
import { BarraPartes, CardSimples, InfoDica } from "./ResumoEmpresa";
import SafraVendasModal, {
  FiltroSafraVendas,
  RecorteSafra,
} from "./SafraVendasModal";

// Safra do financiado (08/12, pedido do Fabio -- urgentes 1 e 2 das
// anotacoes). Financiado = venda a prazo (carne / boleto / promissoria): toda
// parcela do app ja e isso. Tres perguntas dele: quanto vendi financiado
// (por mes da venda e loja), como esta pagando (inadimplencia da safra e por
// quantidade de parcelas) e quanto tenho a receber pelo vencimento (fluxo).
// Conta no banco (RPC safra_financiado, migration 20261208000013), mesma
// regra da inadimplencia: atraso de 3+ dias, desconto nao e divida, perda
// segue em aberto. A Etapa 2 (faturamento cartao / a vista) precisa de
// extracao nova -- ainda nao existe.

interface LinhaRpc {
  dim: "total" | "mes" | "parcelas" | "loja" | "fluxo";
  chave: string | null;
  vendas: number | null;
  financiado: number | string | null;
  pago: number | string | null;
  desconto: number | string | null;
  vencido: number | string | null;
  a_vencer: number | string | null;
  venceu: number | string | null;
  sem_pagar: number | string | null;
  renegociado: number | string | null;
}

interface Safra {
  chave: string;
  vendas: number;
  financiado: number;
  pago: number;
  desconto: number;
  vencido: number;
  aVencer: number;
  venceu: number;
  semPagar: number;
  renegociado: number;
}

const num = (v: number | string | null | undefined): number =>
  Number(v ?? 0) || 0;

const daRpc = (l: LinhaRpc): Safra => ({
  chave: l.chave ?? "",
  vendas: l.vendas ?? 0,
  financiado: num(l.financiado),
  pago: num(l.pago),
  desconto: num(l.desconto),
  vencido: num(l.vencido),
  aVencer: num(l.a_vencer),
  venceu: num(l.venceu),
  semPagar: num(l.sem_pagar),
  renegociado: num(l.renegociado),
});

/** % sem pagar do que venceu (null sem base). */
const pctInad = (s: Safra): number | null =>
  s.venceu > 0 ? (s.semPagar / s.venceu) * 100 : null;

/** Safra nova: venceu menos de 30% do financiado -- o % ainda nao diz muito. */
const imatura = (s: Safra): boolean =>
  s.financiado > 0 && s.venceu / s.financiado < 0.3;

const fmtPct = (p: number | null): string =>
  p === null
    ? "—"
    : `${p.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const COR_NIVEL = {
  baixa: "bg-green-500",
  media: "bg-amber-400",
  alta: "bg-red-500",
} as const;

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloMes = (ym: string): string => {
  const [a, m] = ym.split("-");
  return `${MESES[Number(m) - 1]}/${a.slice(2)}`;
};

const rotuloParcelas = (chave: string): string =>
  ({ "7": "7 a 9x", "10": "10 a 12x", "13": "13x ou mais" })[chave] ??
  `${chave}x`;

const chaveLista = (l: string[] | null) => (l ? [...l].sort().join(",") : "*");

/** Bolinha + % com a cor do nivel (mesmos cortes da aba Inadimplencia). */
const PctNivel: React.FC<{ s: Safra }> = ({ s }) => {
  const p = pctInad(s);
  if (p === null) return <span className="text-gray-400">—</span>;
  const nova = imatura(s);
  return (
    <span
      className={`inline-flex items-center justify-end gap-1.5 tabular-nums ${nova ? "text-gray-400 dark:text-gray-500" : "font-semibold text-gray-900 dark:text-dark-text"}`}
      title={
        nova
          ? "Venda recente: pouco venceu ainda, o % vai mudar"
          : `${formatCurrency(s.semPagar, false)} sem pagar de ${formatCurrency(s.venceu, false)} que venceu`
      }
    >
      <span
        className={`h-2 w-2 rounded-full ${nova ? "bg-gray-300 dark:bg-gray-600" : COR_NIVEL[nivelInadimplencia(p)]}`}
      />
      {fmtPct(p)}
    </span>
  );
};

/** Celula que abre a lista de vendas (17/12). */
const Abre: React.FC<{
  onClick: () => void;
  dica: string;
  children: React.ReactNode;
}> = ({ onClick, dica, children }) => (
  <button
    type="button"
    onClick={onClick}
    title={dica}
    className="rounded px-1 -mx-1 hover:bg-indigo-50 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 dark:hover:bg-indigo-900/20"
  >
    {children}
  </button>
);

/** Tabela de safras (por mes da venda ou por loja). Clicar numa celula abre
 * as vendas da linha, ja filtradas pela coluna. */
const TabelaSafra: React.FC<{
  titulo: string;
  primeira: string;
  linhas: Safra[];
  rotulo: (chave: string) => string;
  onAbrir: (l: Safra, filtro: FiltroSafraVendas) => void;
}> = ({ titulo, primeira, linhas, rotulo, onAbrir }) => {
  const temReneg = linhas.some((l) => l.renegociado > 0.5);
  const th = "px-2 py-2 text-right font-semibold whitespace-nowrap";
  const td = "px-2 py-1.5 text-right tabular-nums whitespace-nowrap";
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-gray-800 dark:text-dark-text">
        {titulo}
      </h3>
      <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-dark-border">
        <table className="w-full text-xs">
          <thead className="bg-gray-50 dark:bg-dark-bg text-gray-600 dark:text-dark-text-secondary">
            <tr>
              <th className="px-2 py-2 text-left font-semibold">{primeira}</th>
              <th className={th}>Vendas</th>
              <th className={th}>Financiado</th>
              <th className={th}>Pago</th>
              <th className={th} title="Parcelas que já venceram e seguem sem pagar">
                Vencido
              </th>
              <th className={th}>A vencer</th>
              {temReneg && <th className={th}>Renegociado</th>}
              <th
                className={th}
                title={`Do que venceu (${INADIMPLENCIA_A_PARTIR_DIAS}+ dias), quanto está sem pagar`}
              >
                % sem pagar
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-dark-border/40 text-gray-800 dark:text-dark-text">
            {linhas.map((l) => (
              <tr key={l.chave} className="hover:bg-gray-50 dark:hover:bg-dark-bg/60">
                <td className="px-2 py-1.5 font-medium whitespace-nowrap">
                  <Abre onClick={() => onAbrir(l, "todos")} dica="Ver as vendas">
                    {rotulo(l.chave)}
                  </Abre>
                </td>
                <td className={td}>
                  <Abre onClick={() => onAbrir(l, "todos")} dica="Ver as vendas">
                    {l.vendas.toLocaleString("pt-BR")}
                  </Abre>
                </td>
                <td className={`${td} font-semibold`}>
                  <Abre onClick={() => onAbrir(l, "todos")} dica="Ver as vendas">
                    {fmtValorCurto(l.financiado)}
                  </Abre>
                </td>
                <td className={td}>
                  {l.pago > 0.5 ? (
                    <Abre onClick={() => onAbrir(l, "pago")} dica="Ver as vendas com pagamento">
                      {fmtValorCurto(l.pago)}
                    </Abre>
                  ) : (
                    fmtValorCurto(l.pago)
                  )}
                </td>
                <td className={`${td} ${l.vencido > 0.5 ? "text-red-600 dark:text-red-400" : "text-gray-400"}`}>
                  {l.vencido > 0.5 ? (
                    <Abre onClick={() => onAbrir(l, "vencido")} dica="Ver as vendas com parcela vencida">
                      {fmtValorCurto(l.vencido)}
                    </Abre>
                  ) : (
                    "—"
                  )}
                </td>
                <td className={`${td} ${l.aVencer > 0.5 ? "" : "text-gray-400"}`}>
                  {l.aVencer > 0.5 ? (
                    <Abre onClick={() => onAbrir(l, "a_vencer")} dica="Ver as vendas com parcela a vencer">
                      {fmtValorCurto(l.aVencer)}
                    </Abre>
                  ) : (
                    "—"
                  )}
                </td>
                {temReneg && (
                  <td className={td}>
                    {l.renegociado > 0.5 ? fmtValorCurto(l.renegociado) : "—"}
                  </td>
                )}
                <td className={td}>
                  {pctInad(l) !== null ? (
                    <Abre onClick={() => onAbrir(l, "vencido")} dica="Ver as vendas com parcela vencida">
                      <PctNivel s={l} />
                    </Abre>
                  ) : (
                    <PctNivel s={l} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};

// 17/12: o periodo e o do Resumo Geral (atalhos + De/Ate), pela DATA DA
// VENDA -- antes eram so "ultimos 12/24/36 meses".
const SafraFinanciado: React.FC<{ dateFrom: string; dateTo: string }> = ({
  dateFrom,
  dateTo,
}) => {
  const [lojasExcluidas, setLojasExcluidas] = useState<Set<string>>(new Set());
  // Lista das vendas de uma linha (mes, loja ou faixa de parcelas).
  const [recorte, setRecorte] = useState<RecorteSafra | null>(null);
  const abrir = (
    dim: RecorteSafra["dim"],
    titulo: string,
    l: Safra,
    filtro: FiltroSafraVendas,
  ) =>
    setRecorte({
      dim,
      chave: l.chave,
      titulo,
      filtro,
      resumo: {
        vendas: l.vendas,
        financiado: l.financiado,
        pago: l.pago,
        vencido: l.vencido,
        aVencer: l.aVencer,
      },
    });

  // Lojas: a mesma consulta (com cache) do Contas a receber.
  const mesHoje = todayLocalStr().slice(0, 7);
  const porLojaHist = useHistorico(mesHoje, mesHoje, null, "loja");
  const lojas = useMemo(
    () =>
      [...new Set((porLojaHist.dados ?? []).map((p) => p.chave as string))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "pt-BR")),
    [porLojaHist.dados],
  );
  const lojasFiltro =
    lojasExcluidas.size === 0
      ? null
      : lojas.filter((l) => !lojasExcluidas.has(l));

  const consulta = useConsultaCache<LinhaRpc[]>(
    `safraFinanciado|${dateFrom}|${dateTo}|${chaveLista(lojasFiltro)}`,
    async () => {
      const { data, error } = await supabase.rpc("safra_financiado", {
        p_de: dateFrom,
        p_ate: dateTo,
        ...(lojasFiltro ? { p_lojas: lojasFiltro } : {}),
      });
      if (error) throw error;
      return (data ?? []) as LinhaRpc[];
    },
    true,
    "Erro ao buscar a safra do financiado:",
  );

  const dados = useMemo(() => {
    const rows = consulta.dados ?? [];
    const de = (d: LinhaRpc["dim"]) =>
      rows.filter((r) => r.dim === d).map(daRpc);
    const fluxo = rows.filter((r) => r.dim === "fluxo");
    return {
      total: de("total")[0] ?? null,
      mes: de("mes").sort((a, b) => b.chave.localeCompare(a.chave)),
      parcelas: de("parcelas").sort((a, b) => Number(a.chave) - Number(b.chave)),
      loja: de("loja").sort((a, b) => b.financiado - a.financiado),
      fluxoVencido: num(fluxo.find((r) => r.chave === "vencido")?.vencido),
      fluxoMeses: fluxo
        .filter((r) => r.chave !== "vencido")
        .map((r) => ({ mes: r.chave as string, valor: num(r.a_vencer) }))
        .sort((a, b) => a.mes.localeCompare(b.mes)),
    };
  }, [consulta.dados]);

  const t = dados.total;
  const carregando = !consulta.dados && !consulta.erro;
  const pctTotal = t ? pctInad(t) : null;
  const maxPctParcelas = Math.max(
    1,
    ...dados.parcelas.map((p) => pctInad(p) ?? 0),
  );
  const somaFluxo = dados.fluxoMeses.reduce((s, m) => s + m.valor, 0);
  const maxFluxo = Math.max(1, ...dados.fluxoMeses.map((m) => m.valor));

  const partes = t
    ? [
        { rotulo: "pago", qtd: t.pago, tom: "green" as const },
        { rotulo: "a vencer", qtd: t.aVencer, tom: "gray" as const },
        { rotulo: "vencido", qtd: t.vencido, tom: "red" as const },
        { rotulo: "desconto", qtd: t.desconto, tom: "amber" as const },
        ...(t.renegociado > 0.5
          ? [{ rotulo: "renegociado", qtd: t.renegociado, tom: "orange" as const }]
          : []),
      ].map((p) => ({
        ...p,
        valor: fmtValorCurto(p.qtd),
        hint: formatCurrency(p.qtd, false),
      }))
    : [];

  return (
    <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 lg:p-5 space-y-5">
      {/* Filtros numa linha */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-gray-700 dark:text-dark-text-secondary">
        <div className="flex items-center gap-1.5">
          Loja
          <FiltroMultiplo
            opcoes={lojas.map((l) => ({ id: l, nome: l }))}
            excluidos={lojasExcluidas}
            onChange={setLojasExcluidas}
            textos={{
              todos: "Todas as lojas",
              nenhum: "Nenhuma loja",
              plural: "lojas",
            }}
          />
        </div>
        <span className="ml-auto">
          <InfoDica>
            Financiado = venda a prazo (carnê, boleto, promissória). Safra = o
            mês da venda. Renegociação não conta como venda nova. Cartão e à
            vista ainda não estão no app (próxima etapa).
          </InfoDica>
        </span>
      </div>

      {consulta.erro && (
        <div className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          Não foi possível carregar a safra do financiado. Tente de novo.
        </div>
      )}

      {/* Cards do topo */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <CardSimples
          icon={Landmark}
          titulo="Financiado"
          tema="indigo"
          numero={t ? fmtValorCurto(t.financiado) : "…"}
          numeroHint={t ? formatCurrency(t.financiado, false) : undefined}
          numeroLoading={carregando}
          frase={
            t
              ? `vendido a prazo · ${t.vendas.toLocaleString("pt-BR")} vendas`
              : "vendido a prazo"
          }
          extra={t ? <BarraPartes partes={partes} total={partes.reduce((s, p) => s + p.qtd, 0)} /> : undefined}
          info={<>Soma das parcelas das vendas a prazo feitas no período (pela data da venda), e como está cada parte hoje.</>}
        />
        <CardSimples
          icon={TrendingDown}
          titulo="Sem pagar"
          tema="red"
          numero={carregando ? "…" : fmtPct(pctTotal)}
          numeroLoading={carregando}
          frase={`do que venceu (${INADIMPLENCIA_A_PARTIR_DIAS}+ dias de atraso)`}
          pilulas={
            t
              ? [
                  {
                    valor: fmtValorCurto(t.semPagar),
                    rotulo: "sem pagar",
                    tom: t.semPagar > 0.5 ? "red" : "green",
                    hint: formatCurrency(t.semPagar, false),
                  },
                  {
                    valor: fmtValorCurto(t.venceu),
                    rotulo: "já venceu",
                    tom: "gray",
                    hint: formatCurrency(t.venceu, false),
                  },
                ]
              : []
          }
          info={
            <>
              Mesma regra da aba Inadimplência: do valor das parcelas que já
              venceram há {INADIMPLENCIA_A_PARTIR_DIAS} dias ou mais, quanto
              segue sem pagar. Desconto não conta como dívida.
            </>
          }
        />
        <CardSimples
          icon={CalendarClock}
          titulo="A receber"
          tema="blue"
          numero={carregando ? "…" : fmtValorCurto(somaFluxo)}
          numeroHint={formatCurrency(somaFluxo, false)}
          numeroLoading={carregando}
          frase="vence de hoje até 6 meses"
          pilulas={
            carregando
              ? []
              : [
                  {
                    valor: fmtValorCurto(dados.fluxoVencido),
                    rotulo: "vencido (carteira toda)",
                    tom: dados.fluxoVencido > 0.5 ? "red" : "green",
                    hint: formatCurrency(dados.fluxoVencido, false),
                  },
                ]
          }
          extra={
            dados.fluxoMeses.length > 0 ? (
              <div className="mt-3 flex h-20 items-end gap-1.5">
                {dados.fluxoMeses.map((m) => (
                  <div
                    key={m.mes}
                    className="group flex h-full flex-1 flex-col justify-end"
                    title={`${rotuloMes(m.mes)}: ${formatCurrency(m.valor, false)}`}
                  >
                    <div
                      className="w-full rounded-t bg-blue-500/80 group-hover:bg-blue-600"
                      style={{ height: `${Math.max((m.valor / maxFluxo) * 100, 3)}%` }}
                    />
                    <div className="mt-1 text-center text-[10px] text-gray-500 dark:text-dark-text-secondary">
                      {rotuloMes(m.mes)}
                    </div>
                  </div>
                ))}
              </div>
            ) : undefined
          }
          info={
            <>
              O que vence em cada mês, da carteira toda (inclui renegociações).
              O mês atual conta de hoje em diante; o que já venceu está em
              &quot;vencido&quot;.
            </>
          }
        />
      </div>

      {/* Por quantidade de parcelas */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-800 dark:text-dark-text flex items-center gap-1.5">
          <HandCoins className="h-4 w-4 text-indigo-500" />
          Sem pagar por quantidade de parcelas
          <InfoDica>
            Cada venda entra na faixa do número de parcelas dela. A barra é o %
            sem pagar do que já venceu; ao lado, quanto foi financiado.
          </InfoDica>
        </h3>
        <div className="space-y-1.5 rounded-xl border border-gray-200 dark:border-dark-border p-3">
          {dados.parcelas.length === 0 && (
            <div className="py-3 text-center text-sm text-gray-500">
              {carregando ? "Carregando…" : "Nenhuma venda no período."}
            </div>
          )}
          {dados.parcelas.map((p) => {
            const pct = pctInad(p);
            return (
              <button
                type="button"
                key={p.chave}
                onClick={() =>
                  abrir(
                    "parcelas",
                    `Vendas em ${rotuloParcelas(p.chave)}`,
                    p,
                    p.vencido > 0.5 ? "vencido" : "todos",
                  )
                }
                className="grid w-full grid-cols-[4.5rem_1fr_3.5rem] sm:grid-cols-[6rem_1fr_3.5rem_11rem] items-center gap-2 rounded-md px-1 py-0.5 text-left text-xs hover:bg-indigo-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 dark:hover:bg-indigo-900/20"
                title={`${rotuloParcelas(p.chave)}: ${p.vendas} vendas, ${formatCurrency(p.financiado, false)} financiado; ${formatCurrency(p.semPagar, false)} sem pagar de ${formatCurrency(p.venceu, false)} que venceu. Clique para ver as vendas.`}
              >
                <span className="font-medium text-gray-700 dark:text-dark-text">
                  {rotuloParcelas(p.chave)}
                </span>
                <div className="h-3 rounded-full bg-gray-100 dark:bg-dark-bg">
                  {pct !== null && pct > 0 && (
                    <div
                      className="h-full rounded-full bg-red-500"
                      style={{ width: `${Math.max((pct / maxPctParcelas) * 100, 2)}%` }}
                    />
                  )}
                </div>
                <span className="text-right font-semibold tabular-nums text-gray-900 dark:text-dark-text">
                  {fmtPct(pct)}
                </span>
                <span className="hidden sm:block text-right tabular-nums text-gray-500 dark:text-dark-text-secondary">
                  {fmtValorCurto(p.financiado)} · {p.vendas.toLocaleString("pt-BR")} vendas
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {dados.mes.length > 0 && (
        <TabelaSafra
          titulo="Safra: mês a mês da venda"
          primeira="Mês da venda"
          linhas={dados.mes}
          rotulo={rotuloMes}
          onAbrir={(l, filtro) =>
            abrir("mes", `Vendas de ${rotuloMes(l.chave)}`, l, filtro)
          }
        />
      )}
      {dados.loja.length > 1 && (
        <TabelaSafra
          titulo="Por loja"
          primeira="Loja"
          linhas={dados.loja}
          rotulo={(c) => c}
          onAbrir={(l, filtro) =>
            abrir("loja", `Vendas da ${l.chave}`, l, filtro)
          }
        />
      )}
      <p className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
        % em cinza = venda recente (venceu menos de 30% do financiado): ainda
        vai mudar. Clique num valor para ver as vendas.
      </p>
      {recorte && (
        <SafraVendasModal
          recorte={recorte}
          de={dateFrom}
          ate={dateTo}
          lojas={lojasFiltro}
          onClose={() => setRecorte(null)}
        />
      )}
    </div>
  );
};

export default SafraFinanciado;
