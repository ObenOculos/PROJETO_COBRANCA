import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarCheck,
  CalendarRange,
  RotateCcw,
  Users,
  Wallet,
  TrendingUp,
  Banknote,
  Gauge,
  ChevronDown,
  ChevronUp,
  PhoneCall,
  Target,
} from "lucide-react";
import { SummaryCardRow } from "../common/SummaryCard";
import InfoDica from "../common/InfoDica";
import FiltroMultiplo from "../common/FiltroMultiplo";
import { METRICA, TomPilula } from "../common/pilulaEstilo";
import { useCollection } from "../../contexts/CollectionContext";
import ClientesRecebidoModal from "./ClientesRecebidoModal";
import RecebidoComparadoModal from "./RecebidoComparadoModal";
import {
  resumoEmpresa,
  recorteDaBase,
  lojasDaBase,
  ResumoEmpresa as Resumo,
  RecebidoOrigem,
} from "../../filters/resumoEmpresa";
import {
  formatarInadimplencia,
  INADIMPLENCIA_A_PARTIR_DIAS,
  SAFRA_DIAS,
} from "../../filters/inadimplencia";
import {
  PERIODO_TUDO_ATE,
  PERIODO_TUDO_DE,
  addDiasStr,
} from "../../filters/periodo";
import { AgendaCobrador, agendadosDaqui } from "../../hooks/useAgendaPeriodo";
import { RitmoMeta, StatusRitmo } from "../../filters/ritmoMeta";
import {
  formatarPct,
  pctInadimplencia,
  rotuloDia,
  rotuloFoto,
  rotuloPeriodo,
  somarMeses,
} from "../../filters/inadimplenciaHistorico";
import { useHistorico } from "../../hooks/useInadimplenciaHistorico";
import {
  formatCurrency,
  formatValorCurto as fmtValorCurto,
} from "../../utils/formatters";

const fmtNum = (n: number): string => n.toLocaleString("pt-BR");
const fmtValor = (n: number): string => formatCurrency(n, false);
const toBr = (iso: string): string => {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
};
const clientesTxt = (n: number) =>
  `${fmtNum(n)} ${n === 1 ? "cliente" : "clientes"}`;

// ---------------------------------------------------------------------------
// Card simples (pedido 25/11: gestor leigo, "como se fosse para uma
// crianca", com bom contraste, MAS nas cores do projeto -- nada saturado:
// mesmo cinza de card e mesmos chips claros do SummaryCard). Um card = uma
// pergunta:
//   icone colorido (assunto) -> numero bem grande -> frase curta ->
//   no maximo 2-3 "pilulas" de alerta -> o resto em "ver detalhes".
// Os NOMES dos cards sao os da reuniao (Clientes, Previsao, Desempenho,
// Carteira, Inadimplencia) -- nao trocar.
//
// ORDEM (gestor, 26/11): Carteira -> Inadimplencia -> Previsao -> Recebido,
// e Clientes numa faixa larga embaixo. Nos cobradores a 2a posicao e a
// Recuperacao (a carteira do cobrador so tem atrasado, a inadimplencia dele
// sai sempre alta). O card de valor recebido se chama "Recebido" na empresa
// e nos cobradores (pedido do usuario 26/11; antes "Desempenho" nos
// cobradores). Por dentro continua o CardDesempenho (meta e acionados).
// ---------------------------------------------------------------------------

type Tema = "red" | "indigo" | "blue" | "green" | "slate";

/** Quadrinho do card: numero em cima, rotulo curto embaixo. */
export interface Pilula {
  valor: string;
  rotulo: string;
  tom: TomPilula;
  hint?: string;
  loading?: boolean;
  onClick?: () => void;
}

// Mesmas cores do valor do SummaryCard (valueClasses).
// Borda de cor no topo (o usuario gostou -- 25/11), em tom -400 para nao
// ficar saturado.
const TEMA: Record<Tema, { faixa: string; numero: string; icone: string }> = {
  red: {
    faixa: "border-t-red-400 dark:border-t-red-500/70",
    numero: "text-red-600 dark:text-red-400",
    icone: "text-red-600 dark:text-red-400",
  },
  // Clientes (25/11: nao repetir o azul da Previsao; indigo ja e do projeto,
  // na Meta da equipe).
  indigo: {
    faixa: "border-t-indigo-400 dark:border-t-indigo-500/70",
    numero: "text-indigo-600 dark:text-indigo-400",
    icone: "text-indigo-600 dark:text-indigo-400",
  },
  blue: {
    faixa: "border-t-blue-400 dark:border-t-blue-500/70",
    numero: "text-blue-600 dark:text-blue-400",
    icone: "text-blue-600 dark:text-blue-400",
  },
  green: {
    faixa: "border-t-green-400 dark:border-t-green-500/70",
    numero: "text-green-600 dark:text-green-400",
    icone: "text-green-600 dark:text-green-400",
  },
  slate: {
    faixa: "border-t-gray-400 dark:border-t-gray-500/70",
    numero: "text-gray-900 dark:text-dark-text",
    icone: "text-gray-500 dark:text-dark-text-secondary",
  },
};

/** (i) agora mora em common/InfoDica; reexportado para os imports antigos. */
export { InfoDica };

export const CardSimples: React.FC<{
  icon: React.ElementType;
  titulo: string;
  tema: Tema;
  numero: string;
  numeroHint?: string;
  numeroLoading?: boolean;
  /** Clicar no numero grande (22/12, Recebido: abre os clientes). */
  onNumero?: () => void;
  frase: string;
  pilulas?: Pilula[];
  /** 4 = quadrinhos numa linha so (card da largura toda, sm+). */
  colunas?: 2 | 4;
  detalhes?: SummaryCardRow[];
  /** Conteudo livre dentro do "ver detalhes" (ex.: faixas da regra). */
  detalhesExtra?: React.ReactNode;
  /** Logo abaixo da frase (ex.: barra com o mes passado). */
  extra?: React.ReactNode;
  /** Etiqueta no canto do titulo (ex.: mes do numero). */
  etiqueta?: string;
  /** Explicacao curta atras de um (i) no canto (26/11: texto no card
   * ficava grande demais). */
  info?: React.ReactNode;
  /** Link ao lado do "ver detalhes" (ex.: abrir a aba Inadimplencia). */
  acao?: { rotulo: string; onClick: () => void };
  /** Faixa larga e baixa (Clientes, 26/11): numero a esquerda e quadrinhos
   * numa linha so a direita (lg+). */
  faixa?: boolean;
  /** Faixa num espaco estreito (card de cada cobrador/loja): numero em
   * cima e quadrinhos numa linha so embaixo. */
  faixaEmpilhada?: boolean;
}> = ({
  icon: Icon,
  titulo,
  tema,
  numero,
  numeroHint,
  numeroLoading = false,
  onNumero,
  frase,
  pilulas = [],
  colunas = 2,
  detalhes = [],
  detalhesExtra,
  extra,
  etiqueta,
  info,
  acao,
  faixa = false,
  faixaEmpilhada = false,
}) => {
  const [aberto, setAberto] = useState(false);
  const lado = faixa && !faixaEmpilhada;
  const t = TEMA[tema];
  const temDetalhes = detalhes.length > 0 || !!detalhesExtra;
  // Hierarquia (26/11): 1o o numero grande (tinta neutra -- a cor do
  // assunto fica so no icone e na borda do topo); 2o a barra/partes; 3o as
  // metricas secundarias, em texto sem caixa (cor so quando e alerta);
  // 4o os links. Antes tudo tinha caixa, borda e cor e disputava atencao.
  // 3 colunas sempre que der (22/12), 2 se o card e estreito (cortava o valor); com 4 metricas, 2 x 2 (nao sobra uma
  // sozinha). O rotulo quebra em 2 linhas em vez de cortar. 4 lado a lado so no
  // card da largura toda.
  const colsMetricas =
    pilulas.length >= 4 && colunas === 4
      ? "grid-cols-2 sm:grid-cols-4"
      : pilulas.length >= 3 && pilulas.length !== 4
        ? "grid-cols-[repeat(auto-fill,minmax(max(5.25rem,30%),1fr))]"
        : "grid-cols-2";
  return (
    <div
      className={`min-w-0 flex flex-col rounded-xl border border-gray-200 dark:border-dark-border border-t-4 ${t.faixa} bg-gray-100 dark:bg-dark-bg px-4 pt-3 pb-2.5`}
    >
      <div className={lado ? "lg:flex lg:items-center lg:gap-8" : ""}>
        <div className={lado ? "lg:w-56 lg:shrink-0" : ""}>
          <div className="flex items-center gap-1.5 text-sm font-semibold text-gray-600 dark:text-dark-text-secondary">
            <Icon className={`h-4 w-4 ${t.icone}`} />
            {titulo}
            {etiqueta && (
              <span
                className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-gray-500 dark:text-dark-text-secondary"
                title="Mês do número grande"
              >
                <CalendarRange className="h-3 w-3" />
                {etiqueta}
              </span>
            )}
            {info && (
              <span className={etiqueta ? "" : "ml-auto"}>
                <InfoDica>{info}</InfoDica>
              </span>
            )}
          </div>
          <div
            title={numeroHint}
            className={`mt-1 text-3xl font-extrabold leading-tight tracking-tight truncate text-gray-900 dark:text-dark-text ${numeroLoading ? "animate-pulse" : ""}`}
          >
            {onNumero ? (
              <button
                type="button"
                onClick={onNumero}
                className="tracking-tight decoration-dotted decoration-2 underline-offset-4 hover:underline"
              >
                {numero}
              </button>
            ) : (
              numero
            )}
          </div>
          <div className="text-sm text-gray-500 dark:text-dark-text-secondary">
            {frase}
          </div>
        </div>
        {extra && (
          <div className={lado ? "lg:flex-1 min-w-0" : ""}>{extra}</div>
        )}

        {pilulas.length > 0 && (
          <div
            className={`mt-3 grid ${colsMetricas} gap-x-3 gap-y-2 border-t border-gray-200 dark:border-dark-border/60 pt-2.5 ${lado ? "lg:mt-0 lg:flex-1 lg:border-t-0 lg:pt-0" : ""}`}
          >
            {pilulas.map((p) => (
              <div
                key={p.rotulo}
                title={p.hint}
                onClick={p.onClick}
                role={p.onClick ? "button" : undefined}
                className={`min-w-0 ${p.onClick ? "cursor-pointer group" : ""}`}
              >
                <div
                  className={`text-base font-bold leading-tight truncate tabular-nums ${METRICA[p.tom]} ${p.onClick ? "group-hover:underline decoration-dotted" : ""} ${p.loading ? "animate-pulse" : ""}`}
                >
                  {p.valor}
                </div>
                <div className="text-[11px] leading-tight text-gray-500 dark:text-dark-text-secondary">
                  {p.rotulo}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {(temDetalhes || acao) && (
        <div className="mt-auto pt-3">
          {temDetalhes && aberto && (
            <div className="mb-1.5 space-y-1 border-t border-gray-300 dark:border-dark-border/60 pt-2">
              {detalhes.map((r) => (
                <div
                  key={r.label}
                  title={r.hint}
                  onClick={r.onClick}
                  className={`flex items-baseline justify-between gap-2 text-xs ${r.onClick ? "cursor-pointer" : ""}`}
                >
                  {/* "↪ ..." = parte da linha de cima: recuada (26/11). */}
                  <span
                    className={`text-gray-600 dark:text-dark-text-secondary truncate ${r.label.startsWith("↪") ? "pl-3" : ""}`}
                  >
                    {r.label}
                  </span>
                  <span
                    className={`font-bold whitespace-nowrap text-gray-900 dark:text-dark-text ${r.loading ? "animate-pulse" : ""}`}
                  >
                    {r.value}
                  </span>
                </div>
              ))}
              {detalhesExtra}
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            {temDetalhes ? (
              <button
                type="button"
                onClick={() => setAberto((v) => !v)}
                className="inline-flex items-center gap-0.5 text-xs font-medium text-gray-500 hover:text-gray-800 dark:text-dark-text-secondary dark:hover:text-dark-text"
              >
                {aberto ? "menos detalhes" : "ver detalhes"}
                {aberto ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            ) : (
              <span />
            )}
            {acao && (
              <button
                type="button"
                onClick={acao.onClick}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400"
              >
                {acao.rotulo}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Os 4 cards. Empresa = base inteira; cobradores (`cobrador`) = so os titulos
// da carteira deles (sem cobrador e sempre 0, e quitados viram "pagaram").
// ---------------------------------------------------------------------------

const COR_PARTE: Record<TomPilula, string> = {
  gray: "bg-gray-300 dark:bg-gray-600",
  green: "bg-green-500",
  amber: "bg-amber-400",
  orange: "bg-orange-500",
  red: "bg-red-500",
};

/** Partes que somam o total (26/11): uma barra so dividida + legenda com
 * os numeros. Mostra a proporcao sem quatro caixas coloridas disputando
 * atencao com o numero principal. */
export const BarraPartes: React.FC<{
  partes: (Pilula & { qtd: number })[];
  total: number;
  /** So a barra: os numeros vao nas metricas do card (Clientes, 03/12). */
  semLegenda?: boolean;
}> = ({ partes, total, semLegenda = false }) => (
  <div className="mt-3">
    <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-gray-200 dark:bg-dark-border">
      {total > 0 &&
        partes
          .filter((p) => p.qtd > 0)
          .map((p) => (
            <div
              key={p.rotulo}
              title={`${p.rotulo}: ${p.valor}`}
              className={`h-full ${COR_PARTE[p.tom]}`}
              style={{ width: `${(p.qtd / total) * 100}%` }}
            />
          ))}
    </div>
    {!semLegenda && (
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
        {partes.map((p) => (
          <div
            key={p.rotulo}
            title={p.hint}
            className="flex items-baseline gap-1.5"
          >
            <span
              className={`h-2 w-2 shrink-0 translate-y-[-1px] rounded-full ${p.qtd > 0 ? COR_PARTE[p.tom] : COR_PARTE.gray}`}
            />
            <span
              className={`text-base font-bold tabular-nums ${p.qtd > 0 ? METRICA[p.tom] : "text-gray-400 dark:text-gray-500"}`}
            >
              {p.valor}
            </span>
            <span className="text-xs text-gray-500 dark:text-dark-text-secondary">
              {p.rotulo}
            </span>
          </div>
        ))}
      </div>
    )}
  </div>
);

/** Rotulo do periodo do filtro: "Hoje", "Ontem", "Em 02/12" ou "No
 * periodo". */
const rotuloPeriodoAgenda = (de: string, ate: string, hoje: string): string => {
  if (de !== ate) return "No período";
  if (de === hoje) return "Hoje";
  if (de === addDiasStr(hoje, -1)) return "Ontem";
  return `Em ${toBr(de)}`;
};

/** 1. Clientes: o TOTAL e o numero principal e as etiquetas sao as PARTES
 * que somam o total (pedido do gestor 25/11: "quando somar vai bater com o
 * total"), na ordem dele: quitados, em dia, atraso com cobrador, atraso sem
 * cobrador. Cada cliente cai em uma parte so (filters/resumoEmpresa). O
 * "sem agendamento" e os acionados detalham o atraso com cobrador. */
export const CardClientes: React.FC<{
  r: Resumo;
  cobrador?: boolean;
  /** Agendados (03/12): undefined = nao mostra; a = null e carregando.
   * de/ate = periodo do filtro. */
  agenda?: { a: AgendaCobrador | null; de: string; ate: string };
  /** Visao geral do gestor: tabela por cobrador no "ver detalhes". */
  agendaPorCobrador?: { id: string; nome: string; a: AgendaCobrador }[];
  /** Faixa larga embaixo dos outros cards (gestor, 26/11). */
  faixa?: boolean;
  faixaEmpilhada?: boolean;
  /** Card estreito (1/3 da linha, 05/12): numeros em 2 colunas -- em 4 o
   * rotulo cortava ("agendamento a..."). */
  compacto?: boolean;
  /** Item 145: clientes que pagaram na loja sem registro do cobrador, pela
   * regra de filters/origemRecebido. Ausente = conta antiga (pagaramSoErp);
   * null = carregando. */
  semEleClientes?: number | null;
}> = ({
  r,
  cobrador = false,
  agenda,
  agendaPorCobrador,
  faixa = false,
  faixaEmpilhada = false,
  compacto = false,
  semEleClientes,
}) => {
  const c = r.clientes;
  const atrasoComCobrador = c.emAtraso - c.semCobrador;
  // Na carteira do cobrador nao ha quitado (quem quita sai da carteira) nem
  // "sem cobrador": as partes sao em dia + atraso com/sem agendamento, que
  // tambem somam o total (25/11).
  const partes: (Pilula & { qtd: number })[] = cobrador
    ? [
        {
          qtd: c.emDia,
          valor: fmtNum(c.emDia),
          rotulo: "em dia",
          tom: "green",
          hint: "Têm saldo, mas nada vencido",
        },
        // 03/12: o agendamento vencido saiu do amarelo -- parecia "sob
        // controle" e o cliente estava esquecido.
        {
          qtd: c.comAgendamento - c.comAgendamentoAtrasado,
          valor: fmtNum(c.comAgendamento - c.comAgendamentoAtrasado),
          rotulo: "agendado",
          tom: "amber",
          hint: "Têm parcela vencida e uma visita ou contato marcado para hoje ou depois",
        },
        {
          qtd: c.comAgendamentoAtrasado,
          valor: fmtNum(c.comAgendamentoAtrasado),
          rotulo: "agendamento atrasado",
          tom: "orange",
          hint: "Têm parcela vencida e o agendamento já passou da data sem registro: registre ou remarque",
        },
        {
          qtd: c.semAgendamento,
          valor: fmtNum(c.semAgendamento),
          rotulo: "sem agendamento",
          tom: "red",
          hint: "Têm parcela vencida e nenhuma visita ou contato marcado: ação mais urgente",
        },
      ]
    : [
        {
          qtd: c.quitados,
          valor: fmtNum(c.quitados),
          rotulo: "quitados",
          tom: "gray",
          hint: "Sem nenhum saldo em aberto",
        },
        {
          qtd: c.emDia,
          valor: fmtNum(c.emDia),
          rotulo: "em dia",
          tom: "green",
          hint: "Têm saldo, mas nada vencido",
        },
        {
          qtd: atrasoComCobrador,
          valor: fmtNum(atrasoComCobrador),
          rotulo: "atraso com cobrador",
          tom: "amber",
          hint: "Têm parcela vencida e estão na carteira de um cobrador",
        },
        {
          qtd: c.semCobrador,
          valor: fmtNum(c.semCobrador),
          rotulo: "atraso sem cobrador",
          tom: "red",
          hint: "Têm parcela vencida e não estão na carteira de nenhum cobrador: precisam ser incluídos",
        },
      ];
  const total = partes.reduce((soma, p) => soma + p.qtd, 0);

  return (
    <CardSimples
      icon={Users}
      titulo="Clientes"
      tema="indigo"
      numero={fmtNum(total)}
      frase={cobrador ? "clientes com saldo na carteira" : "clientes no total"}
      extra={
        <>
          {/* 03/12: o bloco de agendados embaixo repetia a barra (usuario:
              "o grafico ja diz o suficiente"); o periodo foi para o ver
              detalhes. */}
          <BarraPartes partes={partes} total={total} semLegenda />
        </>
      }
      // 03/12: numeros em grade (numero em cima, rotulo embaixo), como na
      // Carteira automatica; a bolinha de cor fica na barra. Zero = cinza.
      pilulas={partes.map((p) => ({ ...p, tom: p.qtd > 0 ? p.tom : "gray" }))}
      colunas={compacto ? 2 : 4}
      detalhesExtra={
        agendaPorCobrador && agendaPorCobrador.length > 1 ? (
          <TabelaAgendaCobradores linhas={agendaPorCobrador} />
        ) : undefined
      }
      faixa={faixa}
      faixaEmpilhada={faixaEmpilhada}
      detalhes={[
        ...(agenda?.a
          ? [
              {
                label: `Agendamentos com data ${rotuloPeriodoAgenda(agenda.de, agenda.ate, r.hoje).toLowerCase()}`,
                value: fmtNum(agenda.a.periodoTotal),
              },
              { label: "↪ cumpridos", value: fmtNum(agenda.a.periodoFeitos) },
              {
                label: "Agendamentos marcados",
                value: fmtNum(agenda.a.periodoNovos),
              },
            ]
          : []),
        // No cobrador o com/sem agendamento ja esta nos quadrinhos.
        ...(cobrador
          ? []
          : [
              {
                label: "Atraso com cobrador, sem agendamento",
                value: fmtNum(c.semAgendamento),
                hint: "Nenhuma visita ou contato marcado",
              },
            ]),
        {
          label: cobrador
            ? "Atraso sem agendamento, mas acionados"
            : "↪ desses, acionados no período",
          value:
            c.semAgendamentoAcionados === null
              ? "…"
              : fmtNum(c.semAgendamentoAcionados),
          loading: c.semAgendamentoAcionados === null,
          hint: "O cobrador ligou, mandou mensagem ou visitou no período, mesmo sem agendamento",
        },
        ...(cobrador
          ? []
          : [
              {
                label: "Atraso com cobrador, com agendamento",
                value: fmtNum(c.comAgendamento),
              },
            ]),
        ...(cobrador
          ? [
              {
                label: "Pagaram no período",
                value: fmtNum(c.pagaram),
                hint: "Registrado pelo cobrador ou baixado no ERP",
              },
              {
                label: "Pagaram só na loja (sem o cobrador)",
                value:
                  semEleClientes === undefined
                    ? fmtNum(c.pagaramSoErp)
                    : semEleClientes === null
                      ? "…"
                      : fmtNum(semEleClientes),
                loading: semEleClientes === null,
                hint: "Clientes da carteira dele no dia do pagamento que pagaram na loja sem registro dele",
              },
            ]
          : []),
      ]}
    />
  );
};

/** "ver detalhes" do card Clientes na visao geral: agendados por
 * cobrador (03/12). */
const TabelaAgendaCobradores: React.FC<{
  linhas: { id: string; nome: string; a: AgendaCobrador }[];
}> = ({ linhas }) => {
  // 03/12: so Cobrador, Em aberto e Atrasados -- com 6 colunas a tabela
  // vazava o card (celular e card estreito do desktop). O periodo de
  // cada um esta na aba Por cobrador.
  const base =
    "px-1.5 sm:px-2 py-1 font-medium text-gray-500 dark:text-dark-text-secondary whitespace-nowrap";
  const th = `${base} text-right`;
  const td = "px-1.5 sm:px-2 py-1 text-right tabular-nums whitespace-nowrap";
  // Quem mais acumula primeiro (atrasados, depois em aberto).
  const ordem = [...linhas].sort(
    (x, y) =>
      y.a.atrasados - x.a.atrasados ||
      agendadosDaqui(y.a) - agendadosDaqui(x.a),
  );
  return (
    <div className="overflow-x-auto pt-1">
      <div className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary mb-1">
        Agendados por cobrador
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-gray-200 dark:border-dark-border">
            <th className={`${base} text-left`}>Cobrador</th>
            <th className={th} title="Com data hoje ou depois">
              Agendados
            </th>
            <th className={th} title="Data já passou e ninguém registrou">
              Atrasados
            </th>
          </tr>
        </thead>
        <tbody>
          {ordem.map(({ id, nome, a }) => (
            <tr
              key={id}
              className="border-b border-gray-100 dark:border-dark-border/40 last:border-0"
            >
              <td className="px-1.5 sm:px-2 py-1 text-left text-gray-700 dark:text-dark-text truncate max-w-[6.5rem] sm:max-w-[10rem]">
                {nome}
              </td>
              <td
                className={`${td} font-bold text-gray-900 dark:text-dark-text`}
              >
                {fmtNum(agendadosDaqui(a))}
              </td>
              <td
                className={`${td} ${a.atrasados > 0 ? "font-bold text-red-600 dark:text-red-400" : "text-gray-400"}`}
              >
                {fmtNum(a.atrasados)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const TOM_RITMO: Record<StatusRitmo, TomPilula> = {
  batida: "green",
  bom: "green",
  regular: "amber",
  ruim: "red",
};
const ROTULO_RITMO: Record<StatusRitmo, string> = {
  batida: "Meta batida",
  bom: "Ritmo bom",
  regular: "Ritmo regular",
  ruim: "Ritmo abaixo",
};

/** Carteira da equipe (03/12): quanto devem (barra vencido x a vencer),
 * quanto do atraso voltou e quanto deveria entrar no periodo. */
const CardCarteiraEquipe: React.FC<{
  r: Resumo;
  onVerMesAMes?: () => void;
}> = ({ r, onVerMesAMes }) => {
  const total = r.carteira.vencido + r.carteira.aVencer;
  const rec = r.recuperacao && r.recuperacao.base > 0.01 ? r.recuperacao : null;
  const p = r.previsao;
  return (
    <CardSimples
      icon={Wallet}
      titulo="Carteira"
      tema="slate"
      numero={fmtValorCurto(total)}
      numeroHint={fmtValor(total)}
      frase="os clientes da carteira devem hoje"
      info="Só os clientes da carteira dos cobradores escolhidos. A visão da empresa, acima, tem a base inteira."
      extra={
        <BarraPartes
          total={total}
          partes={[
            {
              qtd: r.carteira.vencido,
              valor: fmtValorCurto(r.carteira.vencido),
              rotulo: "vencido",
              tom: "red",
              hint: fmtValor(r.carteira.vencido),
            },
            {
              qtd: r.carteira.aVencer,
              valor: fmtValorCurto(r.carteira.aVencer),
              rotulo: "a vencer",
              tom: "gray",
              hint: fmtValor(r.carteira.aVencer),
            },
          ]}
        />
      }
      pilulas={[
        {
          valor: rec ? formatarPct(rec.pct) : "—",
          rotulo: "do atraso voltou",
          tom: rec && rec.recuperado > 0.01 ? "green" : "gray",
          hint: rec
            ? `${fmtValor(rec.recuperado)} pagos, de ${fmtValor(rec.base)} que estavam em atraso antes do período`
            : "Sem atraso antes do período",
        },
        {
          valor: fmtValorCurto(p.total),
          rotulo: "previsto no período",
          tom: "gray",
          hint: `Parcelas que vencem de ${toBr(p.de)} a ${toBr(p.ate)}: ${fmtValor(p.pago)} já pagos, ${fmtValor(p.faltaVencido)} venceram sem pagar, ${fmtValor(p.faltaAVencer)} ainda vão vencer`,
        },
      ]}
      acao={
        onVerMesAMes
          ? { rotulo: "mês a mês", onClick: onVerMesAMes }
          : undefined
      }
      detalhes={[
        { label: "Vencido", value: fmtValor(r.carteira.vencido) },
        { label: "A vencer", value: fmtValor(r.carteira.aVencer) },
        ...(rec
          ? [
              {
                label: "Recuperado no período",
                value: fmtValor(rec.recuperado),
              },
              {
                label: "Em atraso antes do período",
                value: fmtValor(rec.base),
              },
            ]
          : []),
        { label: "Previsão: já pago", value: fmtValor(p.pago) },
        {
          label: "Previsão: venceu sem pagar",
          value: fmtValor(p.faltaVencido),
        },
        {
          label: "Previsão: ainda vai vencer",
          value: fmtValor(p.faltaAVencer),
        },
      ]}
    />
  );
};

/** O que a equipe fez no periodo (03/12): clientes acionados e, embaixo,
 * conversas, pagamentos e agendamentos. */
export const CardAtividade: React.FC<{
  r: Resumo;
  /** 1a linha de atendimentos (clientes acionados/visitados). */
  acionados: SummaryCardRow;
  conversaram: string;
  a: AgendaCobrador | null;
}> = ({ r, acionados, conversaram, a }) => (
  <CardSimples
    icon={PhoneCall}
    titulo="O que fizeram"
    tema="indigo"
    numero={String(acionados.value)}
    numeroLoading={acionados.loading}
    frase={`${acionados.label.toLowerCase()} no período`}
    info="Conta só o que aconteceu no período do filtro; o que ainda está marcado fica no card Agenda. Cada cliente conta uma vez, mesmo com vários contatos."
    pilulas={[
      {
        valor: conversaram,
        rotulo: "conversaram",
        tom: "gray",
        loading: acionados.loading,
      },
      {
        valor: fmtNum(r.clientes.pagaram),
        rotulo: "pagaram",
        tom: r.clientes.pagaram > 0 ? "green" : "gray",
        hint: "Clientes da carteira com pagamento no período (cobrador ou loja)",
      },
      {
        valor: a ? fmtNum(a.periodoFeitos) : "…",
        rotulo: "agendamentos cumpridos",
        tom: "gray",
        loading: !a,
        hint: "Agendamentos com data no período que foram registrados (visitado, contato feito ou não encontrado)",
      },
      {
        valor: a ? fmtNum(a.periodoNovos) : "…",
        rotulo: "agendamentos marcados",
        tom: "gray",
        loading: !a,
        hint: "Marcados no período, sem contar remarcação",
      },
    ]}
  />
);

/** Agenda da equipe (03/12, queixa: "quantos agendados eu tenho"). Numero
 * = em aberto agora; a barra mostra de quando: ja passou, hoje, depois. */
export const CardAgenda: React.FC<{
  a: AgendaCobrador | null;
  de: string;
  ate: string;
  hoje: string;
  porCobrador?: { id: string; nome: string; a: AgendaCobrador }[];
}> = ({ a, de, ate, hoje, porCobrador }) => {
  const quando = rotuloPeriodoAgenda(de, ate, hoje).toLowerCase();
  return (
    <CardSimples
      icon={CalendarCheck}
      titulo="Agenda"
      tema="indigo"
      numero={a ? fmtNum(agendadosDaqui(a)) : "…"}
      numeroLoading={!a}
      frase="na agenda agora (hoje em diante)"
      info="Agendado: visita, ligação ou mensagem marcada para hoje ou depois. Atrasado: a data passou e ninguém registrou. Um não entra no outro."
      pilulas={
        a
          ? [
              {
                valor: fmtNum(a.atrasados),
                rotulo: "atrasados",
                tom: a.atrasados > 0 ? "red" : "green",
                hint: "A data já passou e ninguém registrou: registre ou remarque",
              },
              {
                valor: fmtNum(a.faltamHoje),
                rotulo: "para hoje",
                tom: "gray",
              },
            ]
          : []
      }
      detalhes={
        a
          ? [
              { label: "Próximos dias", value: fmtNum(a.proximos) },
              {
                label: `Com data ${quando}`,
                value: fmtNum(a.periodoTotal),
              },
              { label: "↪ feitos", value: fmtNum(a.periodoFeitos) },
              { label: "↪ remarcados", value: fmtNum(a.periodoRemarcados) },
              { label: "↪ atrasaram", value: fmtNum(a.periodoSemRegistro) },
              { label: "Novos marcados", value: fmtNum(a.periodoNovos) },
            ]
          : []
      }
      detalhesExtra={
        porCobrador && porCobrador.length > 1 ? (
          <TabelaAgendaCobradores linhas={porCobrador} />
        ) : undefined
      }
    />
  );
};

/** 2. Previsao: quanto deve entrar de hoje ate o fim do periodo. */
export const CardPrevisao: React.FC<{ r: Resumo }> = ({ r }) => {
  const p = r.previsao;
  const tudo = p.de <= PERIODO_TUDO_DE && p.ate >= PERIODO_TUDO_ATE;
  const frase = tudo
    ? "deveria receber (todas as parcelas)"
    : p.de === p.ate
      ? `deveria receber, vence em ${toBr(p.de)}`
      : `deveria receber, vence de ${toBr(p.de)} a ${toBr(p.ate)}`;
  // 01/12 (reuniao 30/11): o que DEVERIA entrar -- parcelas que vencem no
  // filtro, passado ou futuro -- em ja pago x falta (vencido x a vencer).
  const partes: (Pilula & { qtd: number })[] = [
    {
      qtd: p.pago,
      valor: fmtValorCurto(p.pago),
      rotulo: "já pago",
      tom: "green",
      hint: `${fmtValor(p.pago)} dessas parcelas já foram pagos (pelo cobrador, na loja ou no banco)`,
    },
    {
      qtd: p.faltaVencido,
      valor: fmtValorCurto(p.faltaVencido),
      rotulo: "vencido",
      tom: "red",
      hint: `${fmtValor(p.faltaVencido)} já venceram e não foram pagos`,
    },
    {
      qtd: p.faltaAVencer,
      valor: fmtValorCurto(p.faltaAVencer),
      rotulo: "a vencer",
      tom: "gray",
      hint: `${fmtValor(p.faltaAVencer)} ainda vão vencer`,
    },
    {
      qtd: p.emCheque,
      valor: fmtValorCurto(p.emCheque),
      rotulo: "em cheque",
      tom: "amber",
      hint: `${fmtValor(p.emCheque)} pagos em cheque pré-datado que ainda não compensou`,
    },
  ];
  return (
    <CardSimples
      icon={TrendingUp}
      titulo="Previsão"
      tema="blue"
      numero={fmtValorCurto(p.total)}
      numeroHint={fmtValor(p.total)}
      frase={frase}
      info="Parcelas da carteira com vencimento dentro do período do filtro, já pagas ou não. Cliente com acordo entra pelas parcelas do acordo em aberto."
      extra={
        p.total > 0.01 ? (
          <BarraPartes
            partes={partes.filter((x) => x.qtd > 0.01)}
            total={
              p.pago + p.faltaVencido + p.faltaAVencer + p.perda + p.emCheque
            }
          />
        ) : undefined
      }
      detalhes={[
        {
          label: "Clientes com parcela no período",
          value: fmtNum(p.clientes),
        },
        ...(p.acordo > 0.01
          ? [
              {
                label: "↪ desses, parcelas de acordo em aberto",
                value: `${fmtValor(p.acordo)} · ${clientesTxt(p.acordoClientes)}`,
              },
            ]
          : []),
        ...(p.perda > 0.01
          ? [
              {
                label: "Baixado como perda",
                value: fmtValor(p.perda),
                hint: "Baixa no Caixa Geral sem dinheiro (não entrou)",
              },
            ]
          : []),
      ]}
    />
  );
};

/** 3a. Recebido (empresa ou loja): o que entrou no periodo, pela baixa do
 * ERP. "Pelos cobradores" e "acionados" saem do mesmo recorte (r), entao
 * acompanham o filtro de loja. */
export const CardRecebidoEmpresa: React.FC<{
  r: Resumo;
  /** Registros dos cobradores ainda carregando. */
  registradoCarregando?: boolean;
  /** Abre a comparacao com o mes anterior (22/12). */
  onComparar?: () => void;
  /** Texto curto no card estreito (aba Por loja). */
  rotuloComparar?: string;
  /** Abre a lista de clientes (22/12): quem pagou ou quem foi acionado. */
  onClientes?: (qual: "pagaram" | "acionados") => void;
}> = ({
  r,
  registradoCarregando = false,
  onComparar,
  rotuloComparar = "comparar com o mês anterior",
  onClientes,
}) => (
  <CardSimples
    icon={Banknote}
    titulo="Recebido"
    tema="green"
    numero={fmtValorCurto(r.recebido.erp)}
    numeroHint={
      onClientes
        ? `${fmtValor(r.recebido.erp)} · clique para ver quem pagou`
        : fmtValor(r.recebido.erp)
    }
    onNumero={
      onClientes && !registradoCarregando
        ? () => onClientes("pagaram")
        : undefined
    }
    frase="entrou no período"
    acao={
      onComparar
        ? { rotulo: rotuloComparar, onClick: onComparar }
        : undefined
    }
    pilulas={[
      {
        valor: registradoCarregando ? "…" : fmtValorCurto(r.recebido.cobrador),
        rotulo: "pelos cobradores",
        tom: "gray",
        loading: registradoCarregando,
        hint: "Registrado pelos cobradores no app. Já está dentro do total — não somar.",
      },
      {
        valor:
          r.clientes.acionados === null ? "…" : fmtNum(r.clientes.acionados),
        rotulo: onClientes ? "clientes acionados ›" : "clientes acionados",
        tom: "gray",
        loading: r.clientes.acionados === null,
        hint: "Clientes diferentes que algum cobrador ligou, mandou mensagem ou visitou no período. Clique para ver a lista.",
        onClick:
          onClientes && r.clientes.acionados !== null
            ? () => onClientes("acionados")
            : undefined,
      },
      ...(onClientes
        ? [
            {
              valor: registradoCarregando ? "…" : fmtNum(r.clientes.pagaram),
              rotulo: "clientes pagaram ›",
              tom: "gray" as const,
              loading: registradoCarregando,
              hint: "Clientes que pagaram algo no período. Clique para ver a lista.",
              onClick: registradoCarregando
                ? undefined
                : () => onClientes("pagaram"),
            },
          ]
        : []),
    ]}
    detalhes={[
      {
        label: "Pagaram na loja sem o cobrador",
        value: fmtValor(r.recebido.soErp),
        hint: "Baixado no ERP, de clientes sem pagamento registrado por cobrador",
      },
    ]}
  />
);

/** Progresso da meta do mes (01/12): trilha = meta; verde forte = o que o
 * cobrador recebeu ele mesmo (inclui acordo), verde claro = pago na loja
 * atribuido a ele. Os dois contam na meta. */
const BarraMeta: React.FC<{
  meta: number;
  eleMesmo: number;
  naLoja: number;
}> = ({ meta, eleMesmo, naLoja }) => {
  const pctEle = Math.min(Math.max(eleMesmo, 0) / meta, 1) * 100;
  const pctLoja = Math.min(Math.max(naLoja, 0) / meta, 1) * 100;
  const larguraLoja = Math.max(Math.min(pctLoja, 100 - pctEle), 0);
  return (
    <div className="mt-3">
      <div className="flex h-3 overflow-hidden rounded-full border border-gray-400/60 dark:border-gray-600 bg-gray-300/70 dark:bg-dark-border">
        {pctEle > 0 && (
          <div
            className="h-full bg-green-500"
            style={{ width: `${pctEle}%` }}
            title={`ele mesmo: ${fmtValor(eleMesmo)}`}
          />
        )}
        {larguraLoja > 0 && (
          <div
            className="h-full bg-green-300 dark:bg-green-700"
            style={{ width: `${larguraLoja}%` }}
            title={`pago na loja (atribuído): ${fmtValor(naLoja)}`}
          />
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span
          className="flex items-baseline gap-1.5"
          title={`${fmtValor(eleMesmo)} lançados pelo cobrador no app (inclui parcelas de acordo)`}
        >
          <span className="h-2 w-2 shrink-0 translate-y-[-1px] rounded-full bg-green-500" />
          <span className="text-sm font-bold tabular-nums text-gray-800 dark:text-dark-text">
            {fmtValorCurto(eleMesmo)}
          </span>
          <span className="text-xs text-gray-500 dark:text-dark-text-secondary">
            ele mesmo
          </span>
        </span>
        <span
          className="flex items-baseline gap-1.5"
          title={`${fmtValor(naLoja)} pagos na loja e atribuídos ao cobrador — contam na meta`}
        >
          <span className="h-2 w-2 shrink-0 translate-y-[-1px] rounded-full bg-green-300 dark:bg-green-700" />
          <span className="text-sm font-bold tabular-nums text-gray-800 dark:text-dark-text">
            {fmtValorCurto(naLoja)}
          </span>
          <span className="text-xs text-gray-500 dark:text-dark-text-secondary">
            pago na loja
          </span>
        </span>
      </div>
    </div>
  );
};

/** 3b. Desempenho (cobradores): o que o cobrador recebeu e a meta. */
export const CardDesempenho: React.FC<{
  r: Resumo;
  recebido: number;
  loading?: boolean;
  /** Meta do mes atual; null = sem meta definida. */
  meta: { meta: number; recebido: number; naLoja?: number } | null;
  /** Linhas de atendimento (acionados/acionamentos) para o "ver detalhes". */
  atendimentos: SummaryCardRow[];
  /** Divisao do recebido (barra "ele mesmo" x "pago na loja"). */
  origem?: RecebidoOrigem;
  /** Abre o recebido por loja. */
  onPorLoja?: () => void;
  /** Clicar no valor abre os clientes que pagaram (22/12). */
  onClientes?: () => void;
  /** Mes da meta ("nov/26"): o do "Ate" do filtro, no maximo o atual. */
  mesMeta?: string;
  titulo?: string;
  /** Ritmo da meta (03/12, visao da equipe): meta de hoje, ritmo por dia e
   * "nesse ritmo fecha o mes com". null = mes que ja passou. */
  ritmo?: RitmoMeta | null;
  /** Item 145: o que a loja recebeu de clientes da carteira dele no dia do
   * pagamento, sem registro dele (filters/origemRecebido). Ausente = a conta
   * antiga (r.recebido.soErp); null = carregando (linha some). */
  semEle?: number | null;
}> = ({
  r,
  recebido,
  loading = false,
  meta,
  atendimentos,
  origem,
  onPorLoja,
  onClientes,
  mesMeta,
  titulo = "Recebido",
  ritmo,
  semEle,
}) => {
  const naoConta = semEle === undefined ? r.recebido.soErp : semEle;
  const doMes = mesMeta ? `de ${mesMeta}` : "do mês";
  const pct = meta && meta.meta > 0 ? (meta.recebido / meta.meta) * 100 : 0;
  const pilulas: Pilula[] = meta
    ? [
        // 1a coluna (22/12): antes era um texto pequeno no canto da barra.
        {
          valor: fmtValorCurto(meta.meta),
          rotulo: `meta ${doMes}`,
          tom: "gray",
          hint: `Meta ${doMes}: ${fmtValor(meta.meta)}`,
        },
        {
          valor: loading ? "…" : `${pct.toFixed(0)}%`,
          rotulo: pct >= 100 ? "meta batida!" : "da meta",
          tom: loading
            ? "gray"
            : pct >= 100
              ? "green"
              : pct >= 70
                ? "amber"
                : "red",
          loading,
          hint: `${fmtValor(meta.recebido)} recebidos de ${fmtValor(meta.meta)} da meta ${doMes} (o mês inteiro, mesmo que o filtro pegue só parte dele)`,
        },
      ]
    : [{ valor: "—", rotulo: "sem meta definida", tom: "gray" }];
  if (ritmo && !loading) {
    const tomRitmo = TOM_RITMO[ritmo.status];
    pilulas.push({
      valor: fmtValorCurto(ritmo.projecao),
      rotulo: "nesse ritmo, fecha o mês",
      tom: tomRitmo,
      hint: `${ROTULO_RITMO[ritmo.status]}: recebendo ${fmtValor(ritmo.porDia)} por dia útil (seg a sex), o mês fecha com ${fmtValor(ritmo.projecao)}. Para bater a meta: ${fmtValor(ritmo.precisaPorDia)} por dia útil.`,
    });
    if (ritmo.metaHoje > 0.01) {
      const bateuHoje = ritmo.recebidoHoje >= ritmo.metaHoje - 0.01;
      pilulas.push({
        valor: fmtValorCurto(ritmo.recebidoHoje),
        rotulo: bateuHoje
          ? "hoje: meta do dia batida!"
          : `hoje, de ${fmtValorCurto(ritmo.metaHoje)}`,
        tom: bateuHoje ? "green" : "gray",
        hint: `O que falta da meta dividido pelos ${ritmo.uteisRestantes} dias úteis que restam (contando hoje)`,
      });
    }
    if (ritmo.status !== "batida") {
      pilulas.push({
        valor: fmtValorCurto(ritmo.precisaPorDia),
        rotulo: "por dia, para bater",
        // Ritmo atual no hint: no rotulo cortava.
        tom: "gray",
        hint: `Faltam ${fmtValor(ritmo.falta)} em ${ritmo.uteisRestantes} dias úteis (seg a sex). Ritmo atual: ${fmtValor(ritmo.porDia)} por dia útil.`,
      });
    }
  }
  // 1a linha de atendimentos = clientes acionados (ou visitados, externo):
  // vira etiqueta, como no card Recebido da empresa.
  const [clientesAtend, ...outrosAtend] = atendimentos;
  if (clientesAtend) {
    pilulas.push({
      valor: clientesAtend.value,
      rotulo: clientesAtend.label.toLowerCase(),
      tom: "gray",
      loading: clientesAtend.loading,
      hint: clientesAtend.hint,
    });
  }
  // 01/12: o recebido em duas partes -- o que ele mesmo recebeu (inclui
  // acordo) e o pago na loja atribuido a ele.
  const eleMesmo = origem ? origem.direto + origem.acordo : 0;
  // 01/12: com meta, a barra e o PROGRESSO da meta (o usuario lia a barra
  // verde como %): verde forte = ele mesmo, verde claro = pago na loja
  // atribuido -- os dois contam. Sem meta, so a divisao do recebido.
  const barraOrigem =
    meta && meta.meta > 0 && !loading ? (
      <BarraMeta
        meta={meta.meta}
        eleMesmo={meta.recebido - (meta.naLoja ?? 0)}
        naLoja={meta.naLoja ?? 0}
      />
    ) : origem && !loading && eleMesmo + origem.naLoja > 0 ? (
      <BarraPartes
        total={eleMesmo + origem.naLoja}
        partes={[
          {
            qtd: Math.max(eleMesmo, 0),
            valor: fmtValorCurto(eleMesmo),
            rotulo: "ele mesmo",
            tom: "green",
            hint: `${fmtValor(eleMesmo)} lançados pelo cobrador no app (inclui parcelas de acordo)`,
          },
          {
            qtd: Math.max(origem.naLoja, 0),
            valor: fmtValorCurto(origem.naLoja),
            rotulo: "pago na loja",
            tom: "gray",
            hint: `${fmtValor(origem.naLoja)} que o cliente pagou na loja e foram atribuídos ao cobrador`,
          },
        ]}
      />
    ) : undefined;
  return (
    <CardSimples
      icon={titulo === "Recebido" ? Gauge : Target}
      titulo={titulo}
      tema="green"
      numero={loading ? "…" : fmtValorCurto(recebido)}
      numeroHint={
        onClientes
          ? `${fmtValor(recebido)} · clique para ver quem pagou`
          : fmtValor(recebido)
      }
      onNumero={loading ? undefined : onClientes}
      numeroLoading={loading}
      frase="recebido no período"
      extra={barraOrigem}
      info="Soma do que o cobrador lançou no app, das parcelas de acordo dele e do que o cliente pagou na loja e foi atribuído a ele."
      acao={onPorLoja ? { rotulo: "por loja", onClick: onPorLoja } : undefined}
      pilulas={pilulas}
      detalhes={[
        ...(origem && !loading
          ? [
              {
                label: "Recebeu ele mesmo",
                value: fmtValor(origem.direto),
                hint: "Pix, dinheiro, boleto e cartão lançados pelo cobrador (estornos já descontados)",
              },
              {
                label: "Parcelas de acordo",
                value: fmtValor(origem.acordo),
              },
              {
                label: "Pago na loja atribuído a ele",
                value: fmtValor(origem.naLoja),
              },
            ]
          : []),
        ...(meta
          ? [
              { label: `Meta ${doMes}`, value: fmtValor(meta.meta) },
              // So quando o filtro nao e o mes inteiro (senao repete o
              // numero grande).
              ...(Math.abs(meta.recebido - recebido) > 0.5
                ? [
                    {
                      label: `Recebido ${doMes}`,
                      value: fmtValor(meta.recebido),
                    },
                  ]
                : []),
              {
                label: "Falta para a meta",
                value: fmtValor(Math.max(meta.meta - meta.recebido, 0)),
              },
            ]
          : []),
        ...outrosAtend,
      ]}
      detalhesExtra={
        // 01/12: nao e dinheiro do cobrador -- fica separado, em cinza,
        // para nao parecer parte do recebido ou da meta.
        naoConta != null && naoConta > 0.01 ? (
          <div
            className="mt-1.5 border-t border-dashed border-gray-300 dark:border-dark-border/60 pt-1.5 text-[11px] leading-snug text-gray-500 dark:text-dark-text-secondary"
            title="Baixado no ERP no período, de clientes da carteira dele no dia do pagamento, sem pagamento no app nem atribuição do mesmo cliente"
          >
            Não conta para o cobrador:{" "}
            <strong className="font-semibold text-gray-700 dark:text-dark-text">
              {fmtValor(naoConta)}
            </strong>{" "}
            pagos na loja sem registro dele
          </div>
        ) : undefined
      }
    />
  );
};

/** 4. Carteira: quanto os clientes devem hoje. */
export const CardCarteira: React.FC<{
  r: Resumo;
  empresa?: boolean;
  /** Pilulas a mais (ex.: "Saíram sem ação" do cobrador). */
  extraPilulas?: Pilula[];
  /** Visao da equipe (03/12): barra vencido x a vencer e, nas metricas,
   * recuperacao e previsao -- antes eram 2 cards a mais com o mesmo
   * titulo dos da empresa. */
  equipe?: { onVerMesAMes?: () => void };
}> = ({ r, empresa = false, extraPilulas = [], equipe }) => {
  const total = r.carteira.vencido + r.carteira.aVencer;
  if (equipe)
    return <CardCarteiraEquipe r={r} onVerMesAMes={equipe.onVerMesAMes} />;
  return (
    <CardSimples
      icon={Wallet}
      titulo="Carteira"
      tema="slate"
      numero={fmtValorCurto(total)}
      numeroHint={fmtValor(total)}
      frase={
        empresa
          ? "os clientes devem hoje"
          : "os clientes da carteira devem hoje"
      }
      pilulas={[
        {
          valor: fmtValorCurto(r.carteira.vencido),
          rotulo: "vencido",
          tom: r.carteira.vencido > 0 ? "red" : "green",
          hint: fmtValor(r.carteira.vencido),
        },
        {
          valor: fmtValorCurto(r.carteira.aVencer),
          rotulo: "a vencer",
          tom: "gray",
          hint: fmtValor(r.carteira.aVencer),
        },
        ...extraPilulas,
      ]}
      detalhes={[
        { label: "Vencido", value: fmtValor(r.carteira.vencido) },
        { label: "A vencer", value: fmtValor(r.carteira.aVencer) },
        {
          label: "Venceu no período",
          value: fmtValor(r.carteira.vencidoPeriodo),
          hint: "Parcelas com vencimento dentro do período escolhido que já venceram",
        },
        {
          label: "Vence no período",
          value: fmtValor(r.carteira.aVencerPeriodo),
          hint: "Parcelas com vencimento dentro do período escolhido que ainda vão vencer",
        },
        ...(empresa
          ? [
              {
                label: "Sem cobrador",
                value: fmtValor(r.carteira.foraDaCobranca),
                hint: "Saldo de clientes fora da carteira de qualquer cobrador",
              },
            ]
          : []),
      ]}
    />
  );
};

/** Perto das pontas da barra, o rotulo do tracinho centralizado vaza do
 * card: encosta o rotulo para dentro (01/12). */
const alinharMarcador = (frac: number) =>
  frac < 0.25
    ? "items-start"
    : frac > 0.75
      ? "items-end -translate-x-full"
      : "items-center -translate-x-1/2";

/** Barra cinza com o valor e um tracinho de referencia (mes passado) --
 * mesmo visual dos cards da aba Inadimplencia. */
export const BarraReferencia: React.FC<{
  pct: number;
  escala: number;
  referencia: number | null | undefined;
  rotulo: string;
  cor: string;
}> = ({ pct, escala, referencia, rotulo, cor }) => {
  const pos = (v: number) =>
    `${Math.max(0, Math.min(100, (v / escala) * 100))}%`;
  return (
    <div className="relative mt-2 mb-4">
      <div className="h-3 rounded-full bg-gray-300/70 dark:bg-dark-border border border-gray-400/60 dark:border-gray-600 overflow-hidden">
        <div
          className={`h-full rounded-full ${cor}`}
          style={{ width: pos(pct) }}
        />
      </div>
      {referencia != null && (
        <div
          className={`absolute top-[-3px] flex flex-col ${alinharMarcador(referencia / escala)}`}
          style={{ left: pos(referencia) }}
          title={`${rotulo}: ${formatarPct(referencia)}`}
        >
          <span className="h-[18px] w-0.5 rounded bg-gray-700 dark:bg-gray-200" />
          <span className="mt-0.5 whitespace-nowrap text-[10px] text-gray-500 dark:text-dark-text-secondary">
            {rotulo}{" "}
            <strong className="text-gray-700 dark:text-dark-text">
              {formatarPct(referencia)}
            </strong>
          </span>
        </div>
      )}
    </div>
  );
};

/** 2. Inadimplencia (empresa/loja). NUMERO OFICIAL (26/11, etapa 1): a foto
 * de 12 meses no ultimo dia do periodo -- das parcelas que venceram nos 12
 * meses antes desse dia, quanto estava sem pagar. E o mesmo numero do
 * grafico da aba Inadimplencia. Tracinho: a foto do fim do mes anterior. A
 * recuperacao (quadrinho verde) e a do periodo. */
export const CardInadimplencia: React.FC<{
  r: Resumo;
  onVerMesAMes?: () => void;
}> = ({ r, onVerMesAMes }) => {
  const i = r.inadimplencia;
  const rec = r.recuperacao && r.recuperacao.base > 0.01 ? r.recuperacao : null;
  const periodo = r.recuperacao
    ? rotuloPeriodo(r.recuperacao.de, r.recuperacao.ate, r.hoje)
    : null;
  const sf = r.safra;
  return (
    <CardSimples
      icon={AlertTriangle}
      titulo="Inadimplência"
      tema="red"
      etiqueta={rotuloFoto(r.inadimplenciaDia, r.hoje)}
      numero={formatarInadimplencia(i.pct, i.venceu)}
      frase="do que venceu em 12 meses não foi pago"
      extra={
        <BarraReferencia
          pct={i.venceu > 0 ? i.pct : 0}
          escala={100}
          referencia={r.inadimplenciaAnteriorPct}
          rotulo="mês anterior"
          cor="bg-red-500"
        />
      }
      pilulas={[
        {
          valor: fmtValorCurto(i.naoPago),
          rotulo: "sem pagar",
          tom: "red",
          hint: fmtValor(i.naoPago),
        },
        // 01/12: no lugar do "venceu em 12 meses" (base do %, com o que ja
        // foi pago), todo o vencido em aberto, de qualquer idade -- hoje.
        {
          valor: fmtValorCurto(r.carteira.vencido),
          rotulo:
            r.inadimplenciaDia === r.hoje
              ? "vencido em aberto"
              : "vencido hoje",
          tom: "gray",
          hint: `${fmtValor(r.carteira.vencido)} vencidos e não pagos hoje, de qualquer idade (o "sem pagar" é só a parte dos 12 meses). Base do %: ${fmtValor(i.venceu)} venceram em 12 meses.`,
        },
        ...(sf.venceu > 0
          ? [
              {
                valor: formatarPct(sf.pct),
                rotulo: `período · ${SAFRA_DIAS} dias`,
                tom: "gray" as const,
                hint: `Safra de ${SAFRA_DIAS} dias${periodo ? ` (${periodo})` : ""}: das parcelas que venceram no período, ${fmtValor(sf.semPagar)} de ${fmtValor(sf.venceu)} ficaram sem pagar ${SAFRA_DIAS} dias depois de vencer${sf.noPrazoVenceu > 0 ? `. ${fmtValor(sf.noPrazoVenceu)} venceram há menos de ${SAFRA_DIAS} dias e ainda estão no prazo` : ""}`,
              },
            ]
          : []),
        ...(rec
          ? [
              {
                valor: formatarPct(rec.pct),
                rotulo: "recuperação no período",
                tom: "green" as const,
                hint: `${periodo ?? "Período"}: ${fmtValor(rec.recuperado)} pagos de ${fmtValor(rec.base)} que estavam em atraso antes`,
              },
            ]
          : []),
      ]}
      info={
        <>
          Foto{" "}
          {rotuloFoto(r.inadimplenciaDia, r.hoje) === "hoje"
            ? "de hoje"
            : `do dia ${rotuloDia(r.inadimplenciaDia)}`}
          : das parcelas que venceram nos <strong>12 meses</strong> antes,
          quanto estava sem pagar (atraso de {INADIMPLENCIA_A_PARTIR_DIAS} dias
          ou mais). O tracinho é a do fim do mês anterior.{" "}
          <strong>Período · {SAFRA_DIAS} dias</strong>: das parcelas que
          venceram no período, quanto ficou sem pagar {SAFRA_DIAS} dias depois
          de vencer — serve para comparar um período com outro.{" "}
          <strong>Recuperação</strong>: do atraso de antes do período, quanto
          foi pago nele.
        </>
      }
      detalhes={[
        {
          label: "Sem pagar",
          value: fmtValor(i.naoPago),
          hint: `Atraso de ${INADIMPLENCIA_A_PARTIR_DIAS} dias ou mais, de parcelas que venceram nos 12 meses antes da foto`,
        },
        { label: "Venceu em 12 meses", value: fmtValor(i.venceu) },
        {
          label: `Atrasado há menos de ${INADIMPLENCIA_A_PARTIR_DIAS} dias`,
          value: fmtValor(i.atrasoRecente),
          hint: "Ainda não conta como inadimplência",
        },
        ...(r.inadimplenciaAnteriorPct != null
          ? [
              {
                label: "Fim do mês anterior",
                value: formatarPct(r.inadimplenciaAnteriorPct),
              },
            ]
          : []),
        ...(sf.venceu > 0
          ? [
              {
                label: `Período: sem pagar aos ${SAFRA_DIAS} dias`,
                value: `${fmtValor(sf.semPagar)} de ${fmtValor(sf.venceu)}`,
              },
            ]
          : []),
        ...(sf.noPrazoVenceu > 0
          ? [
              {
                label: `Período: ainda no prazo (< ${SAFRA_DIAS} dias)`,
                value: `${fmtValor(sf.noPrazoAberto)} de ${fmtValor(sf.noPrazoVenceu)}`,
                hint: `Venceram há menos de ${SAFRA_DIAS} dias: entram na conta do período quando completarem ${SAFRA_DIAS} dias`,
              },
            ]
          : []),
        ...(rec
          ? [
              {
                label: `Recuperado no período${periodo ? ` (${periodo})` : ""}`,
                value: fmtValor(rec.recuperado),
              },
              {
                label: "Em atraso antes do período",
                value: fmtValor(rec.base),
              },
            ]
          : []),
      ]}
      acao={
        onVerMesAMes
          ? { rotulo: "mês a mês", onClick: onVerMesAMes }
          : undefined
      }
    />
  );
};

/** 2. Recuperacao (cobradores, 26/11): do atraso que vinha de antes do
 * periodo do filtro, quanto voltou nele. Tracinho: periodo anterior do
 * mesmo tamanho. A inadimplencia da carteira fica secundaria: a carteira so
 * recebe cliente atrasado, entao ela sai alta e nao mede o trabalho. */
export const CardRecuperacao: React.FC<{
  r: Resumo;
  onVerMesAMes?: () => void;
}> = ({ r, onVerMesAMes }) => {
  const d = r.recuperacao && r.recuperacao.base > 0.01 ? r.recuperacao : null;
  // "Tudo" comeca antes da 1a parcela: nao ha atraso "antes" (26/11).
  const tudo = !!r.recuperacao && r.recuperacao.de <= PERIODO_TUDO_DE;
  const inad = r.inadimplencia;
  const ant = r.recuperacaoAnteriorPct;
  const escala = d
    ? Math.max(10, Math.ceil(Math.max(d.pct, ant ?? 0) / 10) * 10)
    : 10;
  return (
    <CardSimples
      icon={RotateCcw}
      titulo="Recuperação"
      tema="green"
      etiqueta={
        r.recuperacao
          ? rotuloPeriodo(r.recuperacao.de, r.recuperacao.ate, r.hoje)
          : undefined
      }
      numero={d ? formatarPct(d.pct) : "—"}
      frase={
        d
          ? "do atraso da carteira foi pago"
          : tudo
            ? "não se aplica a Tudo"
            : "sem atraso antes do período"
      }
      info={
        <>
          Do atraso de <strong>antes do período</strong>, quanto foi pago nele.
          Só a <strong>carteira dos cobradores</strong>; na empresa entra todo
          mundo, por isso o % muda. O tracinho é o período anterior, do mesmo
          tamanho.
          {tudo && (
            <>
              {" "}
              Com <strong>Tudo</strong> não existe um "antes" (o período começa
              antes da primeira parcela): escolha um período para ver a
              recuperação.
            </>
          )}
        </>
      }
      extra={
        d ? (
          <BarraReferencia
            pct={d.pct}
            escala={escala}
            referencia={ant}
            rotulo="período anterior"
            cor="bg-green-500"
          />
        ) : undefined
      }
      pilulas={
        d
          ? [
              {
                valor: fmtValorCurto(d.recuperado),
                rotulo: "recuperados",
                tom: "green",
                hint: fmtValor(d.recuperado),
              },
              {
                valor: fmtValorCurto(d.base),
                rotulo: "em atraso antes",
                tom: "gray",
                hint: fmtValor(d.base),
              },
              {
                valor: formatarInadimplencia(inad.pct, inad.venceu),
                rotulo: "inadimplência",
                tom: "gray" as const,
                hint: `${fmtValor(inad.naoPago)} sem pagar de ${fmtValor(inad.venceu)} que venceram em 12 meses (só a carteira). Alta porque a carteira só recebe cliente atrasado.`,
              },
            ]
          : []
      }
      acao={
        onVerMesAMes
          ? { rotulo: "mês a mês", onClick: onVerMesAMes }
          : undefined
      }
    />
  );
};

/**
 * Visao geral da empresa (reuniao 25/11): a base inteira de clientes -- nao
 * depende dos cobradores marcados no filtro. Regras em filters/resumoEmpresa.
 * Fica no mesmo quadro da visao geral dos cobradores (CollectorsSummary).
 */
const ResumoEmpresa: React.FC<{
  dateFrom: string;
  dateTo: string;
  today: string;
  /** Clientes acionados no periodo (todos os cobradores); null = carregando. */
  acionados: Set<string> | null;
  /** Clientes com pagamento registrado por algum cobrador no periodo. */
  registradosCobrador: Set<string>;
  /** Valor registrado pelos cobradores no periodo, por cliente. */
  registradoPorCliente: Map<string, number>;
  registradoCarregando?: boolean;
  /** Abre a aba Inadimplencia (link "mes a mes" do card). */
  onVerInadimplencia?: () => void;
}> = ({
  dateFrom,
  dateTo,
  today,
  acionados,
  registradosCobrador,
  registradoPorCliente,
  registradoCarregando = false,
  onVerInadimplencia,
}) => {
  const { collections, scheduledVisits, acordoAtivoOverdueMap, users } =
    useCollection();
  const nomeCobrador = useMemo(
    () => new Map(users.map((u) => [u.id, u.name])),
    [users],
  );
  const [lojasExcluidas, setLojasExcluidas] = useState<Set<string>>(
    () => new Set(),
  );
  // Minimizar/expandir, igual a visao dos cobradores (25/11).
  const [aberta, setAberta] = useState(true);

  const [comparando, setComparando] = useState(false);
  const [listaClientes, setListaClientes] = useState<
    "pagaram" | "acionados" | null
  >(null);

  const lojas = useMemo(() => lojasDaBase(collections), [collections]);
  const titulosComparar = useMemo(
    () =>
      comparando
        ? recorteDaBase(collections, lojasExcluidas).titulos.filter(
            (c) => !!c.documento, // o card soma por cliente
          )
        : [],
    [comparando, collections, lojasExcluidas],
  );

  const r = useMemo(
    () =>
      resumoEmpresa({
        collections,
        scheduledVisits,
        acordoAtivoParcelas: acordoAtivoOverdueMap,
        dateFrom,
        dateTo,
        today,
        lojasExcluidas,
        acionados,
        registradosCobrador,
        registradoPorCliente,
      }),
    [
      collections,
      scheduledVisits,
      acordoAtivoOverdueMap,
      dateFrom,
      dateTo,
      today,
      lojasExcluidas,
      acionados,
      registradosCobrador,
      registradoPorCliente,
    ],
  );

  // "Mes anterior" do card Inadimplencia (16/12): o retrato GUARDADO no fim
  // do mes anterior (inadimplencia_retrato, a mesma fonte do grafico e da
  // aba Inadimplencia), e nao a foto refeita hoje com os dados atuais -- que
  // mudava depois de venda cancelada/titulo corrigido e dava 19,4% aqui x
  // 19,7% na aba. Enquanto carrega, sem tracinho; se a consulta falhar ou o
  // mes nao tiver retrato, fica a foto refeita.
  const mesAnterior = somarMeses(r.inadimplenciaDia.slice(0, 7), -1);
  const lojasFiltro =
    lojasExcluidas.size === 0
      ? null
      : lojas.filter((l) => !lojasExcluidas.has(l));
  const retrato = useHistorico(mesAnterior, mesAnterior, lojasFiltro, null);
  const rCard = useMemo(() => {
    if (retrato.erro) return r;
    if (retrato.dados === null) return { ...r, inadimplenciaAnteriorPct: null };
    const ponto = retrato.dados.find(
      (p) => p.dia.slice(0, 7) === mesAnterior,
    );
    if (!ponto || ponto.venceu <= 0) return r;
    return { ...r, inadimplenciaAnteriorPct: pctInadimplencia(ponto) };
  }, [r, retrato.dados, retrato.erro, mesAnterior]);

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <button
          type="button"
          onClick={() => setAberta((v) => !v)}
          className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-dark-text"
        >
          <Building2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
          Visão geral da empresa
          {aberta ? (
            <ChevronUp className="h-4 w-4 text-gray-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-gray-400" />
          )}
        </button>
        <div className="sm:ml-auto flex items-center gap-1.5 text-sm text-gray-700 dark:text-dark-text-secondary">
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
      </div>

      {aberta && (
        // 05/12: no desktop, 3 cards na 1a linha e 2 na 2a (grade de 6:
        // 2+2+2 / 3+3), como no Resumo da equipe. O wrapper `grid` faz o
        // card ocupar a celula toda.
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3">
          <div className="grid min-w-0 xl:col-span-2">
            <CardCarteira r={r} empresa />
          </div>
          <div className="grid min-w-0 xl:col-span-2">
            <CardInadimplencia r={rCard} onVerMesAMes={onVerInadimplencia} />
          </div>
          <div className="grid min-w-0 xl:col-span-2">
            <CardPrevisao r={r} />
          </div>
          <div className="grid min-w-0 xl:col-span-3">
            <CardRecebidoEmpresa
              r={r}
              registradoCarregando={registradoCarregando}
              onComparar={() => setComparando(true)}
              onClientes={setListaClientes}
            />
          </div>
          <div className="grid min-w-0 col-span-full xl:col-span-3">
            <CardClientes r={r} faixa faixaEmpilhada />
          </div>
        </div>
      )}

      {listaClientes && (
        <ClientesRecebidoModal
          inicial={listaClientes}
          collections={collections}
          lojasExcluidas={lojasExcluidas}
          dateFrom={dateFrom}
          dateTo={dateTo}
          periodo={rotuloPeriodo(
            dateFrom,
            dateTo < today ? dateTo : today,
            today,
          )}
          acionados={acionados}
          registradosCobrador={registradosCobrador}
          nomeCobrador={nomeCobrador}
          onClose={() => setListaClientes(null)}
        />
      )}
      {comparando && (
        <RecebidoComparadoModal
          titulos={titulosComparar}
          comFiltroDeLoja={lojasExcluidas.size > 0}
          today={today}
          onClose={() => setComparando(false)}
        />
      )}
    </div>
  );
};

export default ResumoEmpresa;
