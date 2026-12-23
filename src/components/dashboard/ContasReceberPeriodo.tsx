import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  ChevronDown,
  ChevronRight,
  Gauge,
  HandCoins,
  TrendingDown,
  Users,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useCollection } from "../../contexts/CollectionContext";
import {
  formatCurrency,
  formatValorCurto as fmtValorCurto,
} from "../../utils/formatters";
import { todayLocalStr } from "../../config/visitStatus";
import {
  useConsultaCache,
  useHistorico,
} from "../../hooks/useInadimplenciaHistorico";
import FiltroMultiplo from "../common/FiltroMultiplo";
import { CardSimples, InfoDica } from "./ResumoEmpresa";
import ContasReceberFaixas from "./ContasReceberFaixas";
import ContasReceberClientesModal, {
  ColunaClientes,
  SelecaoClientes,
} from "./ContasReceberClientesModal";
import { useChequesACair } from "../../hooks/useChequesACair";
import { useJurosPagos } from "../../hooks/useJurosPagos";
import { fimDoMes, inicioDoMes } from "../../filters/periodo";

// Contas a receber por período (30/11, item 100): a tabela do Power BI da
// Focco ("Acompanhamento Contas a Receber por Período") dentro do app, no
// formato a que o gestor (Fábio) está acostumado. Cards do topo, gestão por
// cobrador e a tabela mês -> dia com as mesmas colunas do BI.
// Conta no banco (RPC contas_receber_periodo, migration 20261130000002):
// vencimento no sábado/domingo conta na segunda; colunas do título pela data
// de vencimento, colunas do dinheiro pela data do pagamento.
// O "% Inadimplência" daqui é o do BI (a receber ÷ título, inclui o que ainda
// vai vencer) -- NÃO é o número oficial (aba Inadimplência, item 98).

interface LinhaRpc {
  chave: string | null;
  titulo: number | string;
  recebido_titulo: number | string;
  a_receber: number | string;
  /** Do a receber, o que já venceu (vencimento original < hoje). */
  a_receber_vencido: number | string;
  clientes: number;
  recebido: number | string | null;
  pago_no_dia: number | string | null;
  ant_no_mes: number | string | null;
  ant_fora: number | string | null;
  atr_no_mes: number | string | null;
  atr_fora: number | string | null;
  /** Dos títulos, o que está em cheque pré-datado a compensar (item 139). */
  em_cheque?: number | string | null;
}

interface Valores {
  titulo: number;
  recebidoTitulo: number;
  aReceber: number;
  recebido: number;
  pagoNoDia: number;
  antNoMes: number;
  antFora: number;
  atrNoMes: number;
  atrFora: number;
  emCheque: number;
  /** Juros e multa pagos: informativo, fora de `recebido` (item 171). */
  juros: number;
}

const num = (v: number | string | null | undefined): number =>
  Number(v ?? 0) || 0;

const ZERO: Valores = {
  titulo: 0,
  recebidoTitulo: 0,
  aReceber: 0,
  recebido: 0,
  pagoNoDia: 0,
  antNoMes: 0,
  antFora: 0,
  atrNoMes: 0,
  atrFora: 0,
  emCheque: 0,
  juros: 0,
};

const daRpc = (l: LinhaRpc): Valores => ({
  titulo: num(l.titulo),
  recebidoTitulo: num(l.recebido_titulo),
  aReceber: num(l.a_receber),
  recebido: num(l.recebido),
  pagoNoDia: num(l.pago_no_dia),
  antNoMes: num(l.ant_no_mes),
  antFora: num(l.ant_fora),
  atrNoMes: num(l.atr_no_mes),
  atrFora: num(l.atr_fora),
  emCheque: num(l.em_cheque),
  juros: 0, // vem de contas_receber_juros
});

const somar = (a: Valores, b: Valores): Valores => ({
  titulo: a.titulo + b.titulo,
  recebidoTitulo: a.recebidoTitulo + b.recebidoTitulo,
  aReceber: a.aReceber + b.aReceber,
  recebido: a.recebido + b.recebido,
  pagoNoDia: a.pagoNoDia + b.pagoNoDia,
  antNoMes: a.antNoMes + b.antNoMes,
  antFora: a.antFora + b.antFora,
  atrNoMes: a.atrNoMes + b.atrNoMes,
  atrFora: a.atrFora + b.atrFora,
  emCheque: a.emCheque + b.emCheque,
  juros: a.juros + b.juros,
});

const pct = (parte: number, total: number): string =>
  total > 0
    ? `${((parte / total) * 100).toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}%`
    : "—";

/** Valor da tabela: inteiro, sem "R$" (como no BI); vazio quando zero. */
const v = (n: number): string =>
  Math.abs(n) < 0.5 ? "" : Math.round(n).toLocaleString("pt-BR");

const MESES = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

const rotuloMes = (ym: string): string => {
  const [a, m] = ym.split("-");
  return `${MESES[Number(m) - 1]}/${a.slice(2)}`;
};
const rotuloDia = (iso: string): string => {
  const [a, m, d] = iso.split("-").map(Number);
  // Meio-dia local: sem risco de virar o dia por fuso (CLAUDE.md).
  const sem = SEMANA[new Date(a, m - 1, d, 12).getDay()];
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")} ${sem}`;
};

const chaveLista = (l: string[] | null) => (l ? [...l].sort().join(",") : "*");

const useContasReceber = (
  de: string,
  ate: string,
  lojas: string[] | null,
  cobradores: string[] | null,
  agrupar: "dia" | "total" | "cobrador",
) =>
  useConsultaCache<LinhaRpc[]>(
    `contasReceber|${agrupar}|${de}|${ate}|${chaveLista(lojas)}|${chaveLista(cobradores)}`,
    async () => {
      const { data, error } = await supabase.rpc("contas_receber_periodo", {
        p_de: de,
        p_ate: ate,
        p_agrupar: agrupar,
        ...(lojas ? { p_lojas: lojas } : {}),
        ...(cobradores ? { p_cobradores: cobradores } : {}),
      });
      if (error) throw error;
      return (data ?? []) as LinhaRpc[];
    },
    !!de && !!ate && de <= ate,
    "Erro ao buscar o contas a receber:",
  );

/** Colunas da tabela, na ordem do BI. `grupo` separa as duas perguntas:
 * o que venceu (título) x o dinheiro que entrou (pagamento). */
const COLUNAS: {
  rotulo: string;
  /** Cabecalho em duas linhas: principal e complemento (menor). */
  linhas?: [string, string];
  grupo: "titulo" | "pagamento";
  valor: (x: Valores) => string;
  dica: string;
  /** Coluna-chave: negrito nos dias (o que o gestor lê primeiro). */
  destaque?: boolean;
  /** Só aparece quando há cheque a compensar no período. */
  soComCheque?: boolean;
  /** Clicar no valor abre os clientes que somam ele (item 167). */
  clientes?: ColunaClientes;
}[] = [
  {
    rotulo: "Título do Período",
    linhas: ["Título", "do período"],
    grupo: "titulo",
    valor: (x) => v(x.titulo),
    clientes: "titulo",
    dica: "Valor das parcelas que vencem (sábado e domingo contam na segunda)",
  },
  {
    rotulo: "Já pago desses títulos",
    linhas: ["Já pago", "desses títulos"],
    grupo: "titulo",
    valor: (x) => v(x.recebidoTitulo),
    clientes: "pago",
    dica: "Dessas parcelas, quanto já foi pago",
  },
  {
    rotulo: "Em cheque, no dia em que cai",
    linhas: ["Em cheque", "no dia que cai"],
    grupo: "titulo",
    soComCheque: true,
    valor: (x) => v(x.emCheque),
    clientes: "cheque_mes",
    dica: "Cheques pré-datados que ainda não compensaram, cada um no dia em que cai (não no vencimento da parcela). Por isso não fecha com o Título da mesma linha",
  },
  {
    rotulo: "A Receber",
    destaque: true,
    grupo: "titulo",
    valor: (x) => v(x.aReceber),
    clientes: "a_receber",
    dica: "Dessas parcelas, quanto falta pagar (desconto concedido não conta)",
  },
  {
    rotulo: "% Inad do Mês",
    linhas: ["% Inad", "do mês"],
    destaque: true,
    grupo: "titulo",
    valor: (x) => pct(x.aReceber, x.titulo),
    dica: "A Receber ÷ Título. Inclui o que ainda vai vencer",
  },
  {
    rotulo: "Total que entrou",
    linhas: ["Total", "que entrou"],
    grupo: "pagamento",
    valor: (x) => v(x.recebido),
    clientes: "entrou",
    dica: "Todo dinheiro que entrou, de qualquer parcela (pela data do pagamento). Sem os juros",
  },
  {
    rotulo: "Juros",
    linhas: ["Juros", "fora do total"],
    grupo: "pagamento",
    valor: (x) => v(x.juros),
    clientes: "juros",
    dica: "Juros e multa que o cliente pagou além da parcela. Só para informar: não soma no Total que entrou nem no Comport%",
  },
  {
    rotulo: "Vlr Pago no dia",
    linhas: ["Vlr Pago", "no dia"],
    grupo: "pagamento",
    valor: (x) => v(x.pagoNoDia),
    clientes: "no_dia",
    dica: "Pago no próprio dia do vencimento",
  },
  {
    rotulo: "Vlr Ant. No Mês",
    linhas: ["Vlr Ant.", "no mês"],
    grupo: "pagamento",
    valor: (x) => v(x.antNoMes),
    clientes: "ant_mes",
    dica: "Pago antes do vencimento, parcela do mesmo mês",
  },
  {
    rotulo: "Vlr Ant. Fora do Mês",
    linhas: ["Vlr Ant.", "fora do mês"],
    grupo: "pagamento",
    valor: (x) => v(x.antFora),
    clientes: "ant_fora",
    dica: "Pago antes do vencimento, parcela de mês seguinte",
  },
  {
    rotulo: "Vlr Atr. Fora do Mês",
    linhas: ["Vlr Atr.", "fora do mês"],
    grupo: "pagamento",
    valor: (x) => v(x.atrFora),
    clientes: "atr_fora",
    dica: "Pago atrasado, parcela de mês anterior",
  },
  {
    rotulo: "Vlr Atr. no Mês",
    linhas: ["Vlr Atr.", "no mês"],
    grupo: "pagamento",
    valor: (x) => v(x.atrNoMes),
    clientes: "atr_mes",
    dica: "Pago atrasado, parcela do mesmo mês",
  },
  {
    rotulo: "Vlr Pagos Atr. Total",
    linhas: ["Vlr Pagos", "atr. total"],
    grupo: "pagamento",
    valor: (x) => v(x.atrFora + x.atrNoMes),
    clientes: "atrasados",
    dica: "Atrasado fora do mês + atrasado no mês",
  },
  {
    rotulo: "Comport%",
    destaque: true,
    grupo: "pagamento",
    valor: (x) => pct(x.recebido, x.titulo),
    dica: "Total que entrou ÷ Título do Período. Acima de 100% = entrou mais do que venceu (atrasados e antecipados)",
  },
];

/** Larguras fixas: titulo, linhas e total sao tres tabelas alinhadas. */
// Minimo de 877 px: cabe sem rolagem horizontal em 1366 px com o menu aberto.
const LARGURA_PERIODO = 84;
const LARGURA_COLUNA = 61;

const ContasReceberPeriodo: React.FC<{ dateFrom: string; dateTo: string }> = ({
  dateFrom,
  dateTo,
}) => {
  const { users } = useCollection();
  const [lojasExcluidas, setLojasExcluidas] = useState<Set<string>>(new Set());
  const [cobExcluidos, setCobExcluidos] = useState<Set<string>>(new Set());
  const [abertos, setAbertos] = useState<Set<string>>(new Set());

  // Lojas: a mesma consulta (com cache) que a aba Inadimplência usa.
  const mesHoje = todayLocalStr().slice(0, 7);
  const porLoja = useHistorico(mesHoje, mesHoje, null, "loja");
  const lojas = useMemo(
    () =>
      [...new Set((porLoja.dados ?? []).map((p) => p.chave as string))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "pt-BR")),
    [porLoja.dados],
  );
  const cobradores = useMemo(
    () => [
      ...users
        .filter((u) => u.type !== "manager")
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
        .map((u) => ({ id: u.id, nome: u.name, tipo: u.type })),
      { id: "", nome: "Sem cobrador", tipo: null },
    ],
    [users],
  );
  const lojasFiltro =
    lojasExcluidas.size === 0
      ? null
      : lojas.filter((l) => !lojasExcluidas.has(l));
  const cobFiltro =
    cobExcluidos.size === 0
      ? null
      : cobradores.map((c) => c.id).filter((id) => !cobExcluidos.has(id));

  const dias = useContasReceber(
    dateFrom,
    dateTo,
    lojasFiltro,
    cobFiltro,
    "dia",
  );
  const total = useContasReceber(
    dateFrom,
    dateTo,
    lojasFiltro,
    cobFiltro,
    "total",
  );

  const juros = useJurosPagos(
    "entrou",
    dateFrom,
    dateTo,
    lojasFiltro,
    cobFiltro,
  );

  // Cheque a compensar no dia em que cai (item 172), nao no vencimento da
  // parcela como a RPC devolve: uma parcela pode ter 10 cheques.
  const cheques = useChequesACair(lojasFiltro, cobFiltro);

  // Mês -> dias (a RPC devolve por dia; o mês soma aqui).
  const meses = useMemo(() => {
    const m = new Map<
      string,
      { valores: Valores; dias: [string, Valores][] }
    >();
    if (!dias.dados) return [];
    const porDia = new Map(
      dias.dados
        .filter((l) => l.chave)
        .map((l) => [l.chave as string, { ...daRpc(l), emCheque: 0 }]),
    );
    (cheques.dados ?? []).forEach((c) => {
      if (c.dia < dateFrom || c.dia > dateTo) return;
      const x = porDia.get(c.dia) ?? ZERO;
      porDia.set(c.dia, { ...x, emCheque: x.emCheque + num(c.valor) });
    });
    (juros.dados ?? []).forEach((j) => {
      const x = porDia.get(j.dia) ?? ZERO;
      porDia.set(j.dia, { ...x, juros: x.juros + num(j.juros) });
    });
    [...porDia]
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([dia, val]) => {
        const ym = dia.slice(0, 7);
        const atual = m.get(ym) ?? { valores: ZERO, dias: [] };
        atual.valores = somar(atual.valores, val);
        atual.dias.push([dia, val]);
        m.set(ym, atual);
      });
    return [...m.entries()];
  }, [dias.dados, juros.dados, cheques.dados, dateFrom, dateTo]);
  const totalTabela = useMemo(
    () => meses.reduce((s, [, x]) => somar(s, x.valores), ZERO),
    [meses],
  );
  const colunas = useMemo(
    () => COLUNAS.filter((c) => !c.soComCheque || totalTabela.emCheque > 0.01),
    [totalTabela.emCheque],
  );
  // Primeira coluna do grupo "dinheiro que entrou" (linha separadora).
  const inicioPagamento = colunas.findIndex((c) => c.grupo === "pagamento");
  // Um mês só (ex.: "Mês atual"): já abre os dias.
  const abertosEfetivos = meses.length === 1 ? new Set([meses[0][0]]) : abertos;

  const t = total.dados?.[0];
  const tv = t ? daRpc(t) : null;
  const carregando = !total.dados && !total.erro;

  const alternar = (ym: string) =>
    setAbertos((atual) => {
      const novo = new Set(atual);
      if (novo.has(ym)) novo.delete(ym);
      else novo.add(ym);
      return novo;
    });

  const erro = dias.erro || total.erro;

  // So as linhas rolam na vertical (23/12); na horizontal as tres andam juntas.
  const partesTabela = useRef<(HTMLDivElement | null)[]>([]);
  const [corpo, setCorpo] = useState<HTMLDivElement | null>(null);
  const [larguraBarra, setLarguraBarra] = useState(0);
  const refCorpo = useCallback((el: HTMLDivElement | null) => {
    partesTabela.current[1] = el;
    setCorpo(el);
  }, []);
  // Largura da barra vertical (0 quando as linhas cabem sem rolar).
  useEffect(() => {
    if (!corpo) return;
    const medir = () => setLarguraBarra(corpo.offsetWidth - corpo.clientWidth);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(corpo);
    if (corpo.firstElementChild) observador.observe(corpo.firstElementChild);
    return () => observador.disconnect();
  }, [corpo]);
  const acompanharRolagem = (e: React.UIEvent<HTMLDivElement>) => {
    const { scrollLeft } = e.currentTarget;
    partesTabela.current.forEach((p) => {
      if (p && p.scrollLeft !== scrollLeft) p.scrollLeft = scrollLeft;
    });
  };
  const larguraMinima = LARGURA_PERIODO + colunas.length * LARGURA_COLUNA;
  const larguras = (comBarra: boolean) => (
    <colgroup>
      <col style={{ width: LARGURA_PERIODO }} />
      {colunas.map((c) => (
        <col key={c.rotulo} />
      ))}
      {comBarra && larguraBarra > 0 && <col style={{ width: larguraBarra }} />}
    </colgroup>
  );

  const nomeCobrador = useMemo(
    () => new Map(users.map((u) => [u.id, u.name])),
    [users],
  );
  const [selecao, setSelecao] = useState<SelecaoClientes | null>(null);
  const periodoTotal = `${dateFrom.split("-").reverse().join("/")} a ${dateTo.split("-").reverse().join("/")}`;
  const abrirTotal = (coluna: ColunaClientes, nome: string) => () =>
    setSelecao({
      coluna,
      nome,
      de: dateFrom,
      ate: dateTo,
      periodo: periodoTotal,
    });
  /** Valor da tabela; nas colunas de dinheiro, clicar abre os clientes. */
  const celula = (
    c: (typeof COLUNAS)[number],
    x: Valores,
    de: string,
    ate: string,
    periodo: string,
  ) => {
    const texto = c.valor(x);
    const coluna = c.clientes;
    if (!coluna || !texto) return texto;
    return (
      <button
        type="button"
        title={`Ver os clientes: ${c.rotulo}, ${periodo}`}
        onClick={(e) => {
          // A linha do mes abre/fecha os dias.
          e.stopPropagation();
          setSelecao({ coluna, nome: c.rotulo, de, ate, periodo });
        }}
        className="tabular-nums underline decoration-dotted decoration-gray-400 underline-offset-4 hover:text-blue-600 hover:decoration-solid dark:hover:text-blue-400"
      >
        {texto}
      </button>
    );
  };

  return (
    <>
    <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 lg:p-5 space-y-4">
      {/* Filtros numa linha (o período vem do cabeçalho) */}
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
        <div className="flex items-center gap-1.5">
          Cobrador
          <FiltroMultiplo
            opcoes={cobradores}
            excluidos={cobExcluidos}
            onChange={setCobExcluidos}
            textos={{
              todos: "Todos os cobradores",
              nenhum: "Nenhum cobrador",
              plural: "cobradores",
            }}
          />
        </div>
        <span className="ml-auto">
          <InfoDica>
            Mesma conta do Power BI da Focco: vencimento no sábado ou domingo
            conta na segunda. Títulos pela data de vencimento; dinheiro pela
            data do pagamento (no ERP, boleto baixa no dia do crédito do banco,
            por isso os números podem diferir um pouco do BI).
          </InfoDica>
        </span>
      </div>

      {cobFiltro && (
        <p className="rounded-lg bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
          Com filtro de cobrador, o valor vai para quem está com o cliente hoje,
          não para quem recebeu. Quem quitou e saiu da carteira está em “Sem
          cobrador”.
        </p>
      )}

      {erro && (
        <div className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          Não foi possível carregar o contas a receber. Tente de novo.
        </div>
      )}

      {/* Cards do topo (os do BI) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
        <CardSimples
          icon={Banknote}
          titulo="Vlr Recebido"
          tema="green"
          numero={tv ? fmtValorCurto(tv.recebidoTitulo) : "…"}
          numeroHint={tv ? formatCurrency(tv.recebidoTitulo, false) : undefined}
          numeroLoading={carregando}
          onNumero={abrirTotal("pago", "Já pago desses títulos")}
          frase="pago dos títulos do período"
          pilulas={
            tv && tv.emCheque > 0.01
              ? [
                  {
                    valor: fmtValorCurto(tv.emCheque),
                    rotulo: "em cheque, a compensar",
                    tom: "gray",
                    hint: `${formatCurrency(tv.emCheque, false)} pagos em cheque pré-datado que ainda não compensou. Fora do número de cima: vira recebido na data do cheque.`,
                  },
                ]
              : []
          }
        />
        <CardSimples
          icon={HandCoins}
          titulo="Vlr A Receber"
          tema="slate"
          numero={tv ? fmtValorCurto(tv.aReceber) : "…"}
          numeroHint={tv ? formatCurrency(tv.aReceber, false) : undefined}
          numeroLoading={carregando}
          onNumero={abrirTotal("a_receber", "A Receber")}
          frase="falta pagar"
          pilulas={
            t
              ? [
                  {
                    valor: fmtValorCurto(num(t.a_receber_vencido)),
                    rotulo: "vencido",
                    tom: num(t.a_receber_vencido) > 0.5 ? "red" : "green",
                    hint: formatCurrency(num(t.a_receber_vencido), false),
                  },
                  {
                    valor: fmtValorCurto(
                      Math.max(num(t.a_receber) - num(t.a_receber_vencido), 0),
                    ),
                    rotulo: "a vencer",
                    tom: "gray",
                    hint: formatCurrency(
                      Math.max(num(t.a_receber) - num(t.a_receber_vencido), 0),
                      false,
                    ),
                  },
                ]
              : []
          }
        />
        <CardSimples
          icon={TrendingDown}
          titulo="% Inadimplência"
          tema="red"
          numero={tv ? pct(tv.aReceber, tv.titulo) : "…"}
          numeroLoading={carregando}
          frase="dos títulos sem pagar"
          info={
            <>
              Conta do BI: A Receber ÷ Título do período, incluindo o que ainda
              vai vencer. O número oficial (12 meses, 3+ dias de atraso) fica na
              aba Inadimplência.
            </>
          }
        />
        <CardSimples
          icon={Users}
          titulo="Qtd da Carteira"
          tema="indigo"
          numero={t ? t.clientes.toLocaleString("pt-BR") : "…"}
          numeroLoading={carregando}
          onNumero={abrirTotal("a_receber", "A Receber")}
          frase="clientes com valor a receber"
        />
        <CardSimples
          icon={Gauge}
          titulo="Comportamento %"
          tema="blue"
          numero={tv ? pct(tv.recebido, tv.titulo) : "…"}
          numeroLoading={carregando}
          frase="entrou ÷ venceu no período"
          info={
            <>
              Todo dinheiro que entrou no período ÷ valor dos títulos que
              venceram nele. Acima de 100%: entrou mais do que venceu (atrasados
              e antecipados).
            </>
          }
        />
      </div>

      {/* Acompanhamento Contas a Receber por Período (tabela do BI) */}
      <section className="space-y-2">
        <h3 className="text-base font-bold text-gray-900 dark:text-dark-text">
          Acompanhamento Contas a Receber por Período
        </h3>
        {!dias.dados && !dias.erro ? (
          <div className="py-8 text-center text-sm text-gray-500">
            Carregando…
          </div>
        ) : meses.length === 0 ? (
          <div className="py-8 text-center text-sm text-gray-500">
            Nenhum título no período.
          </div>
        ) : (
          // Leitura (30/11): cabeçalho e total parados ao rolar, fonte maior,
          // mês em faixa cinza x dias em branco/zebra, linha mais grossa
          // separando "títulos" de "dinheiro que entrou", colunas-chave em
          // negrito. Cabeçalho escuro (contraste AA com texto branco).
          // Titulo e total tem uma coluna a mais, da largura da barra das linhas:
          // as colunas alinham e a cor vai ate a borda.
          <div className="isolate overflow-hidden rounded-xl border border-gray-300 dark:border-dark-border">
            <div
              ref={(el) => {
                partesTabela.current[0] = el;
              }}
              onScroll={acompanharRolagem}
              className="overflow-hidden bg-teal-800"
            >
            <table style={{ minWidth: larguraMinima + larguraBarra }} className="w-full table-fixed border-separate border-spacing-0 text-xs [@media(min-width:1800px)]:text-[13px] tabular-nums">
              {larguras(true)}
              <thead>
                <tr className="text-[11px] text-white [@media(min-width:1800px)]:text-xs">
                  <th className="sticky left-0 z-30 bg-slate-800 px-1 [@media(min-width:1800px)]:px-3 py-1.5" />
                  <th
                    colSpan={inicioPagamento}
                    className="bg-slate-800 px-1 [@media(min-width:1800px)]:px-3 py-1.5 text-center font-semibold tracking-wide"
                  >
                    TÍTULOS QUE VENCEM NO PERÍODO
                  </th>
                  <th
                    colSpan={
                      colunas.length - inicioPagamento + (larguraBarra > 0 ? 1 : 0)
                    }
                    className="border-l-2 border-white/60 bg-teal-800 px-1 [@media(min-width:1800px)]:px-3 py-1.5 text-center font-semibold tracking-wide"
                  >
                    DINHEIRO QUE ENTROU (pela data do pagamento)
                  </th>
                </tr>
                <tr className="text-[11px] text-white [@media(min-width:1800px)]:text-xs">
                  <th className="sticky left-0 z-30 border-t border-white/20 bg-slate-700 px-1 [@media(min-width:1800px)]:px-3 py-2 text-center font-semibold">
                    Período
                  </th>
                  {colunas.map((c, i) => (
                    <th
                      key={c.rotulo}
                      title={c.dica}
                      className={`cursor-help border-t border-white/20 px-1 [@media(min-width:1800px)]:px-3 py-2 text-center align-middle font-semibold leading-tight ${
                        c.grupo === "titulo" ? "bg-slate-700" : "bg-teal-700"
                      } ${i === inicioPagamento ? "border-l-2 border-l-white/60" : "border-l border-l-white/20"}`}
                    >
                      {c.linhas ? c.linhas[0] : c.rotulo}
                      {c.linhas && (
                        <span className="block text-[10px] font-normal text-white/85 [@media(min-width:1800px)]:text-[11px]">
                          {c.linhas[1]}
                        </span>
                      )}
                    </th>
                  ))}
                  {larguraBarra > 0 && (
                    <th
                      aria-hidden="true"
                      className="border-t border-white/20 bg-teal-700 p-0"
                    />
                  )}
                </tr>
              </thead>
            </table>
            </div>
            <div
              ref={refCorpo}
              onScroll={acompanharRolagem}
              className="max-h-[calc(70vh-7rem)] overflow-auto"
            >
            <table style={{ minWidth: larguraMinima }} className="w-full table-fixed border-separate border-spacing-0 text-xs [@media(min-width:1800px)]:text-[13px] tabular-nums">
              {larguras(false)}
              <tbody>
                {meses.map(([ym, mes]) => {
                  const aberto = abertosEfetivos.has(ym);
                  return (
                    <React.Fragment key={ym}>
                      <tr
                        className="group cursor-pointer font-semibold text-gray-900 dark:text-dark-text"
                        onClick={() => alternar(ym)}
                      >
                        <td className="sticky left-0 z-10 whitespace-nowrap border-b border-gray-300 bg-slate-100 px-1 text-center [@media(min-width:1800px)]:px-3 py-2 group-hover:bg-slate-200 dark:border-dark-border dark:bg-dark-bg dark:group-hover:bg-dark-bg/70">
                          <span className="inline-flex items-center gap-1">
                            {aberto ? (
                              <ChevronDown className="h-4 w-4 text-gray-500" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-gray-500" />
                            )}
                            {rotuloMes(ym)}
                          </span>
                        </td>
                        {colunas.map((c, i) => (
                          <td
                            key={c.rotulo}
                            className={`whitespace-nowrap border-b border-gray-300 bg-slate-100 px-1 [@media(min-width:1800px)]:px-3 py-2 text-center group-hover:bg-slate-200 dark:border-dark-border dark:bg-dark-bg dark:group-hover:bg-dark-bg/70 ${
                              i === inicioPagamento
                                ? "border-l-2 border-l-gray-300 dark:border-l-dark-border"
                                : "border-l border-l-gray-300 dark:border-l-dark-border"
                            }`}
                          >
                            {celula(
                              c,
                              mes.valores,
                              // O mes cortado pelo periodo do filtro.
                              inicioDoMes(ym) > dateFrom
                                ? inicioDoMes(ym)
                                : dateFrom,
                              fimDoMes(ym) < dateTo ? fimDoMes(ym) : dateTo,
                              rotuloMes(ym),
                            )}
                          </td>
                        ))}
                      </tr>
                      {aberto &&
                        mes.dias.map(([dia, x], n) => {
                          const fundo =
                            n % 2 === 0
                              ? "bg-white dark:bg-dark-bg-secondary"
                              : "bg-gray-50 dark:bg-dark-bg";
                          return (
                            <tr
                              key={dia}
                              className="group text-gray-700 dark:text-dark-text-secondary"
                            >
                              <td
                                className={`sticky left-0 z-10 whitespace-nowrap border-b border-gray-100 px-1 py-1.5 text-center group-hover:bg-blue-50 dark:border-dark-border dark:group-hover:bg-blue-900/20 ${fundo}`}
                              >
                                {rotuloDia(dia)}
                              </td>
                              {colunas.map((c, i) => (
                                <td
                                  key={c.rotulo}
                                  className={`whitespace-nowrap border-b border-gray-100 px-1 [@media(min-width:1800px)]:px-3 py-1.5 text-center group-hover:bg-blue-50 dark:border-dark-border dark:group-hover:bg-blue-900/20 ${fundo} ${
                                    c.destaque
                                      ? "font-semibold text-gray-900 dark:text-dark-text"
                                      : ""
                                  } ${
                                    i === inicioPagamento
                                      ? "border-l-2 border-l-gray-300 dark:border-l-dark-border"
                                      : "border-l border-l-gray-200 dark:border-l-dark-border"
                                  }`}
                                >
                                  {celula(c, x, dia, dia, rotuloDia(dia))}
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
            </div>
            <div
              ref={(el) => {
                partesTabela.current[2] = el;
              }}
              onScroll={acompanharRolagem}
              className="overflow-hidden bg-slate-800"
            >
            <table style={{ minWidth: larguraMinima + larguraBarra }} className="w-full table-fixed border-separate border-spacing-0 text-xs [@media(min-width:1800px)]:text-[13px] tabular-nums">
              {larguras(true)}
              <tfoot>
                <tr className="font-bold text-white">
                  <td className="sticky left-0 z-30 bg-slate-800 px-1 [@media(min-width:1800px)]:px-3 py-2 text-center">
                    Total
                  </td>
                  {colunas.map((c, i) => (
                    <td
                      key={c.rotulo}
                      className={`whitespace-nowrap bg-slate-800 px-1 [@media(min-width:1800px)]:px-3 py-2 text-center ${
                        i === inicioPagamento
                          ? "border-l-2 border-l-white/60"
                          : "border-l border-l-white/20"
                      }`}
                    >
                      {celula(c, totalTabela, dateFrom, dateTo, periodoTotal)}
                    </td>
                  ))}
                  {larguraBarra > 0 && (
                    <td aria-hidden="true" className="bg-slate-800 p-0" />
                  )}
                </tr>
              </tfoot>
            </table>
            </div>
          </div>
        )}
        <p className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
          Clique no mês para ver os dias e num valor para ver os clientes. Passe o mouse no nome da coluna para
          ver o que ela soma.
        </p>
        {cheques.erro && (
          <p className="text-[11px] text-red-700 dark:text-red-300">
            Não foi possível carregar os cheques: a coluna "Em cheque" ficou de fora.
          </p>
        )}
      </section>

      {/* Por faixa de atraso (08/12): atraso de hoje + recebido por faixa. */}
      <ContasReceberFaixas
        dateFrom={dateFrom}
        dateTo={dateTo}
        lojas={lojasFiltro}
        cobradores={cobFiltro}
        onClientes={setSelecao}
      />
    </div>
    {selecao && (
      <ContasReceberClientesModal
        selecao={selecao}
        lojas={lojasFiltro}
        cobradores={cobFiltro}
        nomeCobrador={nomeCobrador}
        onClose={() => setSelecao(null)}
      />
    )}
    </>
  );
};

export default ContasReceberPeriodo;
