import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Banknote,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import { Collection } from "../../types";
import FiltroMultiplo from "../common/FiltroMultiplo";
import InfoDica from "../common/InfoDica";
import {
  compararRecebido,
  entradasPorLojaDia,
  fontesAtrasadas,
  GrupoLojas,
  LinhaComparada,
  noGrupo,
  Pareamento,
} from "../../filters/recebidoComparado";
import {
  formatarPct,
  rotuloDia,
  rotuloMes,
  somarMeses,
} from "../../filters/inadimplenciaHistorico";
import { addDiasStr, fimDoMes } from "../../filters/periodo";
import { nomeCurtoLoja } from "../../config/lojas";
import { formatCurrency, formatValorCurto } from "../../utils/formatters";

// "Comparar com o mes anterior" do card Recebido (22/12, pedido do gestor,
// que le melhor em TABELA): dia a dia e por loja ja abertos; o grafico e
// apoio, embaixo do numero. Tudo sai da base ja carregada (sem consulta).

const fmt = (n: number): string => formatCurrency(n, false);
/** Celula da tabela: inteiro, sem "R$" (como no Contas a receber). */
const cel = (n: number): string =>
  Math.abs(n) < 0.5 ? "–" : Math.round(n).toLocaleString("pt-BR");
const celDif = (n: number): string =>
  Math.abs(n) < 0.5
    ? "–"
    : `${n > 0 ? "+" : "−"}${Math.round(Math.abs(n)).toLocaleString("pt-BR")}`;
const corDif = (n: number): string =>
  Math.abs(n) < 0.5
    ? "text-gray-500 dark:text-dark-text-secondary"
    : n > 0
      ? "text-green-700 dark:text-green-400"
      : "text-red-600 dark:text-red-400";

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaSemana = (d: string): string => {
  const [a, m, x] = d.split("-").map(Number);
  return SEMANA[new Date(Date.UTC(a, m - 1, x)).getUTCDay()];
};

const NOME_GRUPO: Record<GrupoLojas, string> = {
  tudo: "Tudo",
  focco: "Focco",
  oticas: "Óticas",
};

function Chave<T extends string>({
  valor,
  opcoes,
  onChange,
  rotulo,
}: {
  valor: T;
  opcoes: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  rotulo: string;
}) {
  return (
    <div
      className="inline-flex rounded-lg bg-gray-100 p-0.5 dark:bg-dark-bg"
      role="group"
      aria-label={rotulo}
    >
      {opcoes.map(([id, nome]) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          aria-pressed={valor === id}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium touch-manipulation ${
            valor === id
              ? "bg-white text-blue-600 shadow-sm dark:bg-dark-bg-secondary dark:text-blue-400"
              : "text-gray-600 hover:text-gray-900 dark:text-dark-text-secondary dark:hover:text-dark-text"
          }`}
        >
          {nome}
        </button>
      ))}
    </div>
  );
}

const Variacao: React.FC<{ atual: number; anterior: number }> = ({
  atual,
  anterior,
}) => {
  if (!(anterior > 0)) return null;
  const p = (atual / anterior - 1) * 100;
  if (Math.abs(p) < 0.5)
    return <span className="text-sm font-semibold text-gray-500">igual</span>;
  const Icone = p > 0 ? ArrowUp : ArrowDown;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-base font-bold tabular-nums ${corDif(p)}`}
    >
      <Icone className="h-4 w-4" />
      {formatarPct(Math.abs(p), 0)}
    </span>
  );
};

// Grafico: acumulado dos dois meses. Anterior cinza, atual verde.
const W = 720;
const H = 250;
const M = { top: 12, right: 12, bottom: 24, left: 52 };

const Grafico: React.FC<{
  linhas: LinhaComparada[];
  nomeAnterior: string;
  nomeAtual: string;
}> = ({ linhas, nomeAnterior, nomeAtual }) => {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(
    1,
    ...linhas.flatMap((l) => [
      l.anterior?.acumulado ?? 0,
      l.atual?.acumulado ?? 0,
    ]),
  );
  const base = 10 ** Math.floor(Math.log10(max / 4));
  const passo =
    [1, 2, 2.5, 5, 10].map((k) => k * base).find((p) => p * 4 >= max) ??
    10 * base;
  const teto = passo * 4;
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const x = (i: number) =>
    M.left + (linhas.length <= 1 ? iw / 2 : (i / (linhas.length - 1)) * iw);
  const y = (v: number) => M.top + ih - (v / teto) * ih;
  const caminho = (qual: "anterior" | "atual") =>
    linhas
      .flatMap((l, i) => {
        const c = l[qual];
        return c ? [`${x(i).toFixed(1)},${y(c.acumulado).toFixed(1)}`] : [];
      })
      .map((p, i) => `${i === 0 ? "M" : "L"}${p}`)
      .join(" ");
  const h = hover != null ? linhas[hover] : null;
  const cadaN = Math.max(1, Math.ceil(linhas.length / 8));

  return (
    <div className="relative">
      <div className="mb-1 flex gap-4 text-xs text-gray-600 dark:text-dark-text-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-gray-400" /> {nomeAnterior}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-green-600" /> {nomeAtual}
        </span>
        <span className="ml-auto">soma do mês, dia a dia</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Recebido acumulado, ${nomeAnterior} e ${nomeAtual}`}
        onMouseLeave={() => setHover(null)}
      >
        {[0, 1, 2, 3, 4].map((n) => (
          <g key={n}>
            <line
              x1={M.left}
              x2={W - M.right}
              y1={y(n * passo)}
              y2={y(n * passo)}
              className="stroke-gray-200 dark:stroke-dark-border"
            />
            <text
              x={M.left - 6}
              y={y(n * passo) + 4}
              textAnchor="end"
              className="fill-gray-500 text-[12px] dark:fill-gray-400"
            >
              {n === 0
                ? "0"
                : `${((n * passo) / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`}
            </text>
          </g>
        ))}
        {linhas.map((l, i) =>
          i % cadaN === 0 ? (
            <text
              key={l.ordem}
              x={x(i)}
              y={H - 6}
              textAnchor="middle"
              className="fill-gray-500 text-[12px] dark:fill-gray-400"
            >
              {l.ordem}
            </text>
          ) : null,
        )}
        {hover != null && (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={M.top}
            y2={M.top + ih}
            className="stroke-gray-300 dark:stroke-gray-600"
          />
        )}
        <path
          d={caminho("anterior")}
          fill="none"
          strokeWidth={2}
          className="stroke-gray-400"
        />
        <path
          d={caminho("atual")}
          fill="none"
          strokeWidth={3}
          className="stroke-green-600 dark:stroke-green-500"
        />
        {linhas.map((l, i) => (
          <rect
            key={l.ordem}
            x={x(i) - iw / Math.max(linhas.length - 1, 1) / 2}
            y={M.top}
            width={iw / Math.max(linhas.length - 1, 1)}
            height={ih}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
          />
        ))}
      </svg>
      {h && hover != null && (
        <div
          className="pointer-events-none absolute top-6 z-10 whitespace-nowrap rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-700 shadow-md dark:border-dark-border dark:bg-dark-bg dark:text-dark-text"
          style={
            hover < linhas.length / 2
              ? { left: `${(x(hover) / W) * 100 + 2}%` }
              : { right: `${100 - (x(hover) / W) * 100 + 2}%` }
          }
        >
          {h.anterior && (
            <div>
              até {rotuloDia(h.anterior.dia)}:{" "}
              <strong>{fmt(h.anterior.acumulado)}</strong>
            </div>
          )}
          {h.atual && (
            <div className="text-green-700 dark:text-green-400">
              até {rotuloDia(h.atual.dia)}:{" "}
              <strong>{fmt(h.atual.acumulado)}</strong>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const TH = "px-2.5 py-2 text-right font-semibold whitespace-nowrap";
const TD =
  "px-2.5 py-1.5 text-right whitespace-nowrap border-b border-gray-100 dark:border-dark-border";
const FAIXA = "border-l-2 border-l-gray-300 dark:border-l-dark-border";

const RecebidoComparadoModal: React.FC<{
  /** Titulos do mesmo recorte do card Recebido. */
  titulos: Collection[];
  /** O card esta com alguma loja fora do filtro. */
  comFiltroDeLoja: boolean;
  today: string;
  /** Uma loja so (aba Por loja): titulos ja vem dela. */
  loja?: string;
  tabelaInicial?: "dias" | "lojas";
  onClose: () => void;
}> = ({
  titulos,
  comFiltroDeLoja,
  today,
  loja,
  tabelaInicial = "dias",
  onClose,
}) => {
  const mesHoje = today.slice(0, 7);
  const [mes, setMes] = useState(mesHoje);
  const [grupo, setGrupo] = useState<GrupoLojas>("tudo");
  const [modo, setModo] = useState<Pareamento>("data");
  const [tabela, setTabela] = useState<"dias" | "lojas">(
    loja ? "dias" : tabelaInicial,
  );
  // Mes atual: ate ONTEM (hoje ainda esta entrando); no dia 1o, hoje.
  const ontem = addDiasStr(today, -1);
  const cortePadrao = ontem.slice(0, 7) === mesHoje ? ontem : today;
  const [corteEscolhido, setCorteEscolhido] = useState(cortePadrao);
  const corte = mes === mesHoje ? corteEscolhido : fimDoMes(`${mes}-01`);
  const mesAnt = somarMeses(mes, -1);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  // Oticas: escolher quais lojas entram (22/12). Vale so nessa opcao.
  const [oticasFora, setOticasFora] = useState<Set<string>>(new Set());
  const oticas = useMemo(
    () =>
      [...new Set(titulos.map((c) => (c.nome_da_loja || "").trim()))]
        .filter((l) => l && noGrupo(l, "oticas"))
        .map((l) => ({ id: l, nome: nomeCurtoLoja(l) }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [titulos],
  );
  const entradas = useMemo(() => {
    const m = entradasPorLojaDia(
      titulos,
      `${mesAnt}-01`,
      fimDoMes(`${mes}-01`),
    );
    if (grupo === "oticas") oticasFora.forEach((l) => m.delete(l));
    return m;
  }, [titulos, mes, mesAnt, grupo, oticasFora]);
  const r = useMemo(
    () => compararRecebido(entradas, grupo, mes, mesAnt, corte, modo),
    [entradas, grupo, mes, mesAnt, corte, modo],
  );
  const atrasadas = useMemo(
    () => (mes === mesHoje ? fontesAtrasadas(entradas, grupo, corte) : []),
    [entradas, grupo, corte, mes, mesHoje],
  );

  const nomeAtual = rotuloMes(`${mes}-01`);
  const nomeAnt = rotuloMes(`${mesAnt}-01`);
  const mesFechado = mes !== mesHoje;
  const dif = r.atual - r.anterior;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Recebido comparado com o mês anterior"
        className="flex max-h-[98vh] lg:h-[96vh] w-full max-w-[1600px] flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl dark:border-dark-border dark:bg-dark-bg-secondary"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-gray-200 px-4 py-3 dark:border-dark-border">
          <span className="flex items-center gap-1.5 text-base font-bold text-gray-900 dark:text-dark-text">
            <Banknote className="h-5 w-5 text-green-600 dark:text-green-400" />
            Recebido
            {loja && ` · ${nomeCurtoLoja(loja)}`}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Mês anterior"
              onClick={() => setMes((m) => somarMeses(m, -1))}
              className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-dark-bg"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[4rem] text-center text-sm font-semibold text-gray-900 dark:text-dark-text">
              {nomeAtual}
            </span>
            <button
              type="button"
              aria-label="Próximo mês"
              disabled={mes >= mesHoje}
              onClick={() => setMes((m) => somarMeses(m, 1))}
              className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-dark-bg"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          {!loja && (
            <Chave
              rotulo="Lojas"
              valor={grupo}
              onChange={setGrupo}
              opcoes={[
                ["tudo", NOME_GRUPO.tudo],
                ["focco", NOME_GRUPO.focco],
                ["oticas", NOME_GRUPO.oticas],
              ]}
            />
          )}
          {!loja && grupo === "oticas" && oticas.length > 1 && (
            <FiltroMultiplo
              opcoes={oticas}
              excluidos={oticasFora}
              onChange={setOticasFora}
              textos={{
                todos: "Todas as óticas",
                nenhum: "Nenhuma ótica",
                plural: "óticas",
              }}
            />
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="ml-auto rounded-md p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-dark-text"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="minimal-scrollbar grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          {/* Numero e grafico */}
          <div className="min-w-0 space-y-3">
            <div>
              <div className="flex flex-wrap items-baseline gap-x-3">
                <span
                  title={fmt(r.atual)}
                  className="text-4xl font-extrabold tracking-tight tabular-nums text-gray-900 dark:text-dark-text"
                >
                  {formatValorCurto(r.atual)}
                </span>
                <Variacao atual={r.atual} anterior={r.anterior} />
              </div>
              <div className="flex flex-wrap items-center gap-x-1.5 text-sm text-gray-500 dark:text-dark-text-secondary">
                {mesFechado ? (
                  <>no mês inteiro</>
                ) : (
                  <label className="inline-flex items-center gap-1.5">
                    até
                    <select
                      value={corteEscolhido}
                      onChange={(e) => setCorteEscolhido(e.target.value)}
                      aria-label="Comparar até o dia"
                      className="rounded-md border border-gray-300 bg-white px-1.5 py-0.5 text-sm font-semibold text-gray-900 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text"
                    >
                      {Array.from({ length: Number(today.slice(8)) }, (_, i) =>
                        addDiasStr(today, -i),
                      ).map((d) => (
                        <option key={d} value={d}>
                          {rotuloDia(d)}
                          {d === today ? " (hoje)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <InfoDica>
                  Mesma conta do card Recebido: o que entrou, pela data do
                  pagamento, sem juros e multa. <strong>Por data</strong>{" "}
                  compara o dia 21 com o dia 21. <strong>Por dia útil</strong>{" "}
                  compara o 15º dia útil com o 15º dia útil, sem feriado e fim
                  de semana.
                </InfoDica>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-x-3 border-t border-gray-200 pt-2.5 dark:border-dark-border">
              {[
                {
                  v: formatValorCurto(r.anterior),
                  t: fmt(r.anterior),
                  l: mesFechado
                    ? nomeAnt
                    : `${nomeAnt} até ${rotuloDia(r.corteAnterior)}`,
                  c: "text-gray-800 dark:text-dark-text",
                },
                {
                  v: `${dif > 0 ? "+" : ""}${formatValorCurto(dif)}`,
                  t: fmt(dif),
                  l: "diferença",
                  c: corDif(dif),
                },
                {
                  v: formatValorCurto(r.anteriorMes),
                  t: fmt(r.anteriorMes),
                  l: `${nomeAnt} inteiro`,
                  c: "text-gray-800 dark:text-dark-text",
                },
              ].map((m) => (
                <div key={m.l} className="min-w-0" title={m.t}>
                  <div className={`text-base font-bold tabular-nums ${m.c}`}>
                    {m.v}
                  </div>
                  <div className="text-[11px] leading-tight text-gray-500 dark:text-dark-text-secondary">
                    {m.l}
                  </div>
                </div>
              ))}
            </div>
            {atrasadas.map((a) => (
              <button
                key={a.grupo}
                type="button"
                onClick={() => setCorteEscolhido(a.ultimo)}
                disabled={a.ultimo.slice(0, 7) !== mesHoje}
                className="flex w-full items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-left text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {loja ? nomeCurtoLoja(loja) : NOME_GRUPO[a.grupo]}: nada
                  entrou depois de {rotuloDia(a.ultimo)}.
                  {a.ultimo.slice(0, 7) === mesHoje && (
                    <strong> Comparar só até esse dia</strong>
                  )}
                </span>
              </button>
            ))}
            {comFiltroDeLoja && (
              <div className="text-xs text-gray-500 dark:text-dark-text-secondary">
                Só as lojas escolhidas no filtro da tela.
              </div>
            )}
            <Grafico
              linhas={r.linhas}
              nomeAnterior={nomeAnt}
              nomeAtual={nomeAtual}
            />
          </div>

          {/* Tabela */}
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {!loja && (
                <Chave
                  rotulo="Tabela"
                  valor={tabela}
                  onChange={setTabela}
                  opcoes={[
                    ["dias", "Dia a dia"],
                    ["lojas", "Por loja"],
                  ]}
                />
              )}
              <Chave
                rotulo="Comparar por"
                valor={modo}
                onChange={setModo}
                opcoes={[
                  ["data", "Por data"],
                  ["util", "Por dia útil"],
                ]}
              />
            </div>
            <div className="isolate overflow-auto rounded-xl border border-gray-300 dark:border-dark-border lg:max-h-[78vh]">
              {tabela === "dias" ? (
                <table className="w-full border-separate border-spacing-0 text-[13px] tabular-nums">
                  <thead className="sticky top-0 z-10 text-xs text-white">
                    <tr>
                      {modo === "util" && <th className="bg-slate-800" />}
                      <th
                        colSpan={3}
                        className="bg-slate-800 px-2.5 py-1.5 text-center font-semibold"
                      >
                        {nomeAnt}
                      </th>
                      <th
                        colSpan={3}
                        className="border-l-2 border-white/60 bg-teal-800 px-2.5 py-1.5 text-center font-semibold"
                      >
                        {nomeAtual}
                      </th>
                      <th className="border-l-2 border-white/60 bg-slate-800" />
                    </tr>
                    <tr>
                      {modo === "util" && (
                        <th className={`${TH} bg-slate-700`}>Dia útil</th>
                      )}
                      <th className={`${TH} bg-slate-700 !text-left`}>Data</th>
                      <th className={`${TH} bg-slate-700`}>No dia</th>
                      <th className={`${TH} bg-slate-700`}>Soma</th>
                      <th
                        className={`${TH} border-l-2 border-white/60 bg-teal-700 !text-left`}
                      >
                        Data
                      </th>
                      <th className={`${TH} bg-teal-700`}>No dia</th>
                      <th className={`${TH} bg-teal-700`}>Soma</th>
                      <th
                        className={`${TH} border-l-2 border-white/60 bg-slate-700`}
                        title={`Soma de ${nomeAtual} menos a soma de ${nomeAnt}`}
                      >
                        Diferença
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.linhas.map((l, i) => {
                      const futuro = i >= r.linhasNoCorte;
                      const d =
                        l.atual && l.anterior
                          ? l.atual.acumulado - l.anterior.acumulado
                          : null;
                      const fraco =
                        "text-gray-500 dark:text-dark-text-secondary";
                      return (
                        <tr
                          key={l.ordem}
                          className={`hover:bg-blue-50 dark:hover:bg-blue-900/20 ${
                            i % 2 ? "bg-gray-50 dark:bg-dark-bg" : ""
                          } ${futuro ? fraco : "text-gray-800 dark:text-dark-text"}`}
                        >
                          {modo === "util" && (
                            <td className={`${TD} ${fraco}`}>{l.ordem}º</td>
                          )}
                          <Celulas c={l.anterior} />
                          <Celulas c={l.atual} faixa />
                          <td
                            className={`${TD} ${FAIXA} font-semibold ${d == null ? "" : corDif(d)}`}
                          >
                            {d == null ? "" : celDif(d)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <table className="w-full border-separate border-spacing-0 text-[13px] tabular-nums">
                  <thead className="sticky top-0 z-10 text-xs text-white">
                    <tr>
                      <th className={`${TH} bg-slate-800 !text-left`}>Loja</th>
                      <th className={`${TH} bg-slate-800`}>
                        {nomeAnt}
                        {!mesFechado && ` até ${rotuloDia(r.corteAnterior)}`}
                      </th>
                      <th className={`${TH} bg-teal-800`}>
                        {nomeAtual}
                        {!mesFechado && ` até ${rotuloDia(corte)}`}
                      </th>
                      <th className={`${TH} bg-slate-800`}>Diferença</th>
                      <th className={`${TH} bg-slate-800`}>%</th>
                      {!mesFechado && (
                        <th className={`${TH} bg-slate-800`}>
                          {nomeAnt} inteiro
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {r.porLoja.map((l, i) => (
                      <LinhaLoja
                        key={l.loja}
                        nome={nomeCurtoLoja(l.loja)}
                        nomeInteiro={l.loja}
                        {...l}
                        mostrarMes={!mesFechado}
                        className={`text-gray-800 dark:text-dark-text ${i % 2 ? "bg-gray-50 dark:bg-dark-bg" : ""}`}
                      />
                    ))}
                    <LinhaLoja
                      nome="Total"
                      anterior={r.anterior}
                      atual={r.atual}
                      anteriorMes={r.anteriorMes}
                      mostrarMes={!mesFechado}
                      className="bg-slate-100 font-bold text-gray-900 dark:bg-dark-bg dark:text-dark-text"
                    />
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const Celulas: React.FC<{
  c: LinhaComparada["atual"];
  faixa?: boolean;
}> = ({ c, faixa = false }) => (
  <>
    <td className={`${TD} !text-left ${faixa ? FAIXA : ""}`}>
      {c && (
        <>
          {rotuloDia(c.dia)}{" "}
          <span className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
            {diaSemana(c.dia)}
          </span>
        </>
      )}
    </td>
    <td className={TD}>{c ? cel(c.valor) : ""}</td>
    <td className={`${TD} font-semibold`}>{c ? cel(c.acumulado) : ""}</td>
  </>
);

const LinhaLoja: React.FC<{
  nome: string;
  nomeInteiro?: string;
  anterior: number;
  atual: number;
  anteriorMes: number;
  mostrarMes: boolean;
  className: string;
}> = ({
  nome,
  nomeInteiro,
  anterior,
  atual,
  anteriorMes,
  mostrarMes,
  className,
}) => {
  const d = atual - anterior;
  return (
    <tr className={className}>
      <td className={`${TD} !text-left`} title={nomeInteiro}>
        {nome}
      </td>
      <td className={TD}>{cel(anterior)}</td>
      <td className={`${TD} font-semibold`}>{cel(atual)}</td>
      <td className={`${TD} font-semibold ${corDif(d)}`}>{celDif(d)}</td>
      <td className={`${TD} ${corDif(d)}`}>
        {anterior > 0
          ? `${d > 0 ? "+" : ""}${formatarPct((d / anterior) * 100, 0)}`
          : ""}
      </td>
      {mostrarMes && <td className={TD}>{cel(anteriorMes)}</td>}
    </tr>
  );
};

export default RecebidoComparadoModal;
