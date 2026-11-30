import React, { useMemo, useState } from "react";
import {
  Banknote,
  ChevronDown,
  ChevronRight,
  Gauge,
  HandCoins,
  TrendingDown,
  Users,
  Wallet,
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
  clientes: number;
  recebido: number | string | null;
  pago_no_dia: number | string | null;
  ant_no_mes: number | string | null;
  ant_fora: number | string | null;
  atr_no_mes: number | string | null;
  atr_fora: number | string | null;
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
  grupo: "titulo" | "pagamento";
  valor: (x: Valores) => string;
  dica: string;
}[] = [
  {
    rotulo: "Título do Período",
    grupo: "titulo",
    valor: (x) => v(x.titulo),
    dica: "Valor das parcelas que vencem (sábado e domingo contam na segunda)",
  },
  {
    rotulo: "Recebido do Mês",
    grupo: "titulo",
    valor: (x) => v(x.recebidoTitulo),
    dica: "Dessas parcelas, quanto já foi pago",
  },
  {
    rotulo: "A Receber",
    grupo: "titulo",
    valor: (x) => v(x.aReceber),
    dica: "Dessas parcelas, quanto falta pagar (desconto concedido não conta)",
  },
  {
    rotulo: "% Inad do Mês",
    grupo: "titulo",
    valor: (x) => pct(x.aReceber, x.titulo),
    dica: "A Receber ÷ Título. Inclui o que ainda vai vencer",
  },
  {
    rotulo: "Recebido no Mês",
    grupo: "pagamento",
    valor: (x) => v(x.recebido),
    dica: "Todo dinheiro que entrou, de qualquer parcela (pela data do pagamento)",
  },
  {
    rotulo: "Vlr Pago no dia",
    grupo: "pagamento",
    valor: (x) => v(x.pagoNoDia),
    dica: "Pago no próprio dia do vencimento",
  },
  {
    rotulo: "Vlr Ant. No Mês",
    grupo: "pagamento",
    valor: (x) => v(x.antNoMes),
    dica: "Pago antes do vencimento, parcela do mesmo mês",
  },
  {
    rotulo: "Vlr Ant. Fora do Mês",
    grupo: "pagamento",
    valor: (x) => v(x.antFora),
    dica: "Pago antes do vencimento, parcela de mês seguinte",
  },
  {
    rotulo: "Vlr Atr. Fora do Mês",
    grupo: "pagamento",
    valor: (x) => v(x.atrFora),
    dica: "Pago atrasado, parcela de mês anterior",
  },
  {
    rotulo: "Vlr Atr. no Mês",
    grupo: "pagamento",
    valor: (x) => v(x.atrNoMes),
    dica: "Pago atrasado, parcela do mesmo mês",
  },
  {
    rotulo: "Vlr Pagos Atr. Total",
    grupo: "pagamento",
    valor: (x) => v(x.atrFora + x.atrNoMes),
    dica: "Atrasado fora do mês + atrasado no mês",
  },
  {
    rotulo: "Comport%",
    grupo: "pagamento",
    valor: (x) => pct(x.recebido, x.titulo),
    dica: "Recebido no Mês ÷ Título do Período. Acima de 100% = entrou mais do que venceu (atrasados e antecipados)",
  },
];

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
        .map((u) => ({ id: u.id, nome: u.name })),
      { id: "", nome: "Sem cobrador" },
    ],
    [users],
  );
  const nomeCobrador = (id: string) =>
    id === ""
      ? "Sem cobrador"
      : (users.find((u) => u.id === id)?.name ?? "Cobrador removido");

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
  const porCob = useContasReceber(
    dateFrom,
    dateTo,
    lojasFiltro,
    cobFiltro,
    "cobrador",
  );

  // Mês -> dias (a RPC devolve por dia; o mês soma aqui).
  const meses = useMemo(() => {
    const m = new Map<
      string,
      { valores: Valores; dias: [string, Valores][] }
    >();
    (dias.dados ?? [])
      .filter((l) => l.chave)
      .sort((a, b) => (a.chave as string).localeCompare(b.chave as string))
      .forEach((l) => {
        const dia = l.chave as string;
        const ym = dia.slice(0, 7);
        const val = daRpc(l);
        const atual = m.get(ym) ?? { valores: ZERO, dias: [] };
        atual.valores = somar(atual.valores, val);
        atual.dias.push([dia, val]);
        m.set(ym, atual);
      });
    return [...m.entries()];
  }, [dias.dados]);
  const totalTabela = useMemo(
    () => meses.reduce((s, [, x]) => somar(s, x.valores), ZERO),
    [meses],
  );
  // Um mês só (ex.: "Mês atual"): já abre os dias.
  const abertosEfetivos = meses.length === 1 ? new Set([meses[0][0]]) : abertos;

  const t = total.dados?.[0];
  const tv = t ? daRpc(t) : null;
  const carregando = !total.dados && !total.erro;

  const barras = useMemo(
    () =>
      (porCob.dados ?? [])
        .map((l) => ({
          id: l.chave ?? "",
          aReceber: num(l.a_receber),
          clientes: l.clientes,
        }))
        .filter((b) => b.aReceber > 0.5)
        .sort((a, b) => b.aReceber - a.aReceber),
    [porCob.dados],
  );
  const maiorBarra = barras[0]?.aReceber ?? 0;

  const alternar = (ym: string) =>
    setAbertos((atual) => {
      const novo = new Set(atual);
      if (novo.has(ym)) novo.delete(ym);
      else novo.add(ym);
      return novo;
    });

  const erro = dias.erro || total.erro || porCob.erro;

  return (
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
          frase="pago dos títulos do período"
        />
        <CardSimples
          icon={HandCoins}
          titulo="Vlr A Receber"
          tema="slate"
          numero={tv ? fmtValorCurto(tv.aReceber) : "…"}
          numeroHint={tv ? formatCurrency(tv.aReceber, false) : undefined}
          numeroLoading={carregando}
          frase="falta pagar"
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

      {/* Gestão por cobrador: a receber de cada um (cobrador atual da parcela) */}
      <section className="rounded-xl border border-gray-200 dark:border-dark-border bg-gray-100 dark:bg-dark-bg px-4 py-3 space-y-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-gray-600 dark:text-dark-text-secondary">
          <Wallet className="h-4 w-4 text-gray-500" />
          Gestão por Cobrador
          <span className="font-normal text-gray-500">
            · a receber dos títulos do período
          </span>
        </h3>
        {!porCob.dados && !porCob.erro ? (
          <div className="py-4 text-center text-sm text-gray-500">
            Carregando…
          </div>
        ) : barras.length === 0 ? (
          <div className="py-4 text-center text-sm text-gray-500">
            Nada a receber no período.
          </div>
        ) : (
          <ul className="space-y-1.5">
            {barras.map((b) => (
              <li
                key={b.id}
                className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-sm"
                title={`${nomeCobrador(b.id)}: ${formatCurrency(b.aReceber, false)} · ${b.clientes} ${b.clientes === 1 ? "cliente" : "clientes"}`}
              >
                <span className="truncate text-gray-700 dark:text-dark-text">
                  {nomeCobrador(b.id)}
                </span>
                <span className="h-3 rounded-full bg-gray-200 dark:bg-dark-border overflow-hidden">
                  <span
                    className="block h-full rounded-full bg-blue-500"
                    style={{
                      width: `${Math.max(2, (b.aReceber / maiorBarra) * 100)}%`,
                    }}
                  />
                </span>
                <span className="tabular-nums font-semibold text-gray-900 dark:text-dark-text">
                  {fmtValorCurto(b.aReceber)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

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
          <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-dark-border">
            <table className="w-full min-w-[1100px] text-xs tabular-nums">
              <thead>
                <tr className="text-[11px] text-white">
                  <th className="sticky left-0 z-10 bg-indigo-800 px-2 py-1" />
                  <th
                    colSpan={4}
                    className="bg-indigo-800 px-2 py-1 font-semibold"
                  >
                    Títulos que vencem no período
                  </th>
                  <th
                    colSpan={8}
                    className="bg-indigo-500 px-2 py-1 font-semibold"
                  >
                    Dinheiro que entrou (pela data do pagamento)
                  </th>
                </tr>
                <tr className="text-white">
                  <th className="sticky left-0 z-10 bg-indigo-800 px-2 py-1.5 text-left font-semibold">
                    Período
                  </th>
                  {COLUNAS.map((c) => (
                    <th
                      key={c.rotulo}
                      title={c.dica}
                      className={`px-2 py-1.5 text-right font-semibold leading-tight cursor-help ${
                        c.grupo === "titulo" ? "bg-indigo-800" : "bg-indigo-500"
                      }`}
                    >
                      {c.rotulo}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-dark-border/40">
                {meses.map(([ym, mes]) => {
                  const aberto = abertosEfetivos.has(ym);
                  return (
                    <React.Fragment key={ym}>
                      <tr
                        className="cursor-pointer bg-white dark:bg-dark-bg-secondary font-semibold text-gray-900 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg/40"
                        onClick={() => alternar(ym)}
                      >
                        <td className="sticky left-0 bg-inherit px-2 py-1.5 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            {aberto ? (
                              <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-gray-400" />
                            )}
                            {rotuloMes(ym)}
                          </span>
                        </td>
                        {COLUNAS.map((c) => (
                          <td
                            key={c.rotulo}
                            className="px-2 py-1.5 text-right whitespace-nowrap"
                          >
                            {c.valor(mes.valores)}
                          </td>
                        ))}
                      </tr>
                      {aberto &&
                        mes.dias.map(([dia, x]) => (
                          <tr
                            key={dia}
                            className="bg-gray-50 dark:bg-dark-bg/40 text-gray-700 dark:text-dark-text-secondary"
                          >
                            <td className="sticky left-0 bg-inherit py-1 pl-7 pr-2 whitespace-nowrap">
                              {rotuloDia(dia)}
                            </td>
                            {COLUNAS.map((c) => (
                              <td
                                key={c.rotulo}
                                className="px-2 py-1 text-right whitespace-nowrap"
                              >
                                {c.valor(x)}
                              </td>
                            ))}
                          </tr>
                        ))}
                    </React.Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-indigo-100 dark:bg-indigo-900/30 font-bold text-gray-900 dark:text-dark-text">
                  <td className="sticky left-0 bg-inherit px-2 py-1.5">
                    Total
                  </td>
                  {COLUNAS.map((c) => (
                    <td
                      key={c.rotulo}
                      className="px-2 py-1.5 text-right whitespace-nowrap"
                    >
                      {c.valor(totalTabela)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
          Clique no mês para ver os dias. Passe o mouse no nome da coluna para
          ver o que ela soma.
        </p>
      </section>
    </div>
  );
};

export default ContasReceberPeriodo;
