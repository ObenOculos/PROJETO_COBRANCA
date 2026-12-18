import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarCheck,
  ChevronDown,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Gauge,
  PhoneCall,
  Target,
  Wallet,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { formatCurrency } from "../../utils/formatters";
import { addDaysLocalStr, todayLocalStr } from "../../config/visitStatus";
import SummaryCard, { SummaryCardRow } from "../common/SummaryCard";
import { valorRecebidoTotal } from "../../filters/sales";
import { inadimplenciaFotoEm, formatarInadimplencia } from "../../filters/inadimplencia";
import { useAtendimentosPeriodo } from "../../hooks/useAtendimentosPeriodo";
import { agendadosDaqui, useAgendaPeriodo } from "../../hooks/useAgendaPeriodo";
import { ritmoDaMeta, StatusRitmo } from "../../filters/ritmoMeta";
import { resumoEmpresa } from "../../filters/resumoEmpresa";
import { fimDoMes } from "../../filters/periodo";
import { useCollection } from "../../contexts/CollectionContext";
import { Collection } from "../../types";
import {
  carregarMudancasCarteira,
  MudancasCarteira,
  titulosNoDia,
} from "../../services/carteiraNoDia";

/**
 * "Meu desempenho" do cobrador de carteira: mesmo formato de card do Resumo
 * por Cobrador do gestor (pergunta, numero em destaque, detalhe em linhas).
 * Compacto e recolhivel -- fica acima da lista de trabalho.
 *
 * Pedido do usuario (2026-11-17): o mais simples possivel -- 4 grupos fixos
 * (Carteira, Vencido, Numero de clientes, Desempenho), sem recorte de
 * periodo na carteira. Carteira e Vencido foram unidos e depois separados
 * de novo (o gestor quis mais destaque pro valor vencido) -- pra nao
 * repetir "A vencer" nos dois cards, ele so aparece dentro de Carteira; o
 * card Vencido guarda só o valor vencido e o alerta de sem agendamento. O
 * Desempenho ganhou um alternador Dia/Semana/Mes: a meta so faz sentido no
 * mes, entao so aparece nessa opcao.
 */

const fmtNum = (n: number): string => n.toLocaleString("pt-BR");

/**
 * Titulos da carteira do cobrador no fim de `dia` (passado); `dia` null =
 * carteira de hoje. Enquanto busca (ou se falhar), usa a de hoje -- como era
 * antes, sem travar o card.
 */
const useTitulosNoDia = (
  userId: string,
  dia: string | null,
  atuais: Collection[],
): Collection[] => {
  const { mapearParcelas } = useCollection();
  const [mudancas, setMudancas] = useState<{
    chave: string;
    m: MudancasCarteira;
    sairam: Collection[];
  } | null>(null);
  const chave = dia ? `${userId}|${dia}` : "";
  useEffect(() => {
    if (!dia || !userId) return;
    let vivo = true;
    carregarMudancasCarteira(userId, dia)
      .then((m) => {
        if (vivo) setMudancas({ chave: `${userId}|${dia}`, m, sairam: mapearParcelas(m.sairam) });
      })
      .catch((e) => console.error("Erro ao carregar a carteira do dia:", e));
    return () => {
      vivo = false;
    };
  }, [userId, dia, mapearParcelas]);
  return useMemo(
    () =>
      dia && mudancas?.chave === chave
        ? titulosNoDia(atuais, mudancas.m, mudancas.sairam)
        : atuais,
    [dia, chave, mudancas, atuais],
  );
};

/** Atalhos dos cards para a Carteira completa ja filtrada. */
export type FiltroDesempenho = "todos" | "semAtendimento" | "agendados";

// Calendario anda ate 12 meses para frente: dia/mes futuro mostra a
// Previsao (o que vence nele); recebido e acionados ficam zerados.
const MESES_FUTUROS = 12;

type JanelaDesempenho = "dia" | "ontem" | "semana" | "mes";

const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const DIAS_SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];

/** "YYYY-MM" -> primeiro/ultimo dia do mes, como string local. */
const limitesDoMes = (mes: string): { inicio: string; fim: string } => {
  const [y, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { inicio: `${y}-${mm}-01`, fim: `${y}-${mm}-${String(ultimo).padStart(2, "0")}` };
};

const somarMes = (mes: string, delta: number): string => {
  const [y, m] = mes.split("-").map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
};

const nomeMes = (mes: string): string => {
  const nome = MESES[Number(mes.slice(5, 7)) - 1];
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)}`;
};

/** "YYYY-MM-DD" -> "DD/MM" (sem Date -- evita fuso, CLAUDE.md). */
const fmtDiaBr = (dia: string): string =>
  `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/** Ritmo da meta (filters/ritmoMeta): seta + cor, entendido sem ler. */
const SETA_RITMO: Record<StatusRitmo, string> = {
  batida: "✓",
  bom: "▲",
  regular: "■",
  ruim: "▼",
};
const TOM_RITMO: Record<StatusRitmo, "green" | "amber" | "red"> = {
  batida: "green",
  bom: "green",
  regular: "amber",
  ruim: "red",
};
const ROTULO_RITMO: Record<StatusRitmo, string> = {
  batida: "Meta batida",
  bom: "Ritmo bom",
  regular: "Ritmo regular",
  ruim: "Ritmo ruim",
};

interface Props {
  userId: string;
  /** Titulos do cobrador (para contar clientes e calcular inadimplencia). */
  myCollections: Collection[];
  salePayments: {
    collectorId?: string | null;
    paymentDate: string;
    paymentAmount: number;
    jurosAmount?: number;
  }[];
  /** Meta de recebimento do mes (0 = sem meta). */
  metaMes: number;
  /** Muda a cada registro feito na tela: rele os pagamentos de acordo. */
  versaoRegistros: number;
  carteira: {
    vencido: number;
    aVencer: number;
    clientes: number;
    /** Clientes com pelo menos um título vencido (pior status). */
    comAtraso: number;
    semAtendimento: number;
  };
  onFiltrar: (
    filtro: FiltroDesempenho,
    periodo?: { de: string; ate: string },
  ) => void;
  /** Ligacao/WhatsApp marcado de hoje em diante (carteira interna): linha
   * da Previsao que abre a Carteira completa no filtro Agendados. */
  agendados?: (
    de: string,
    ate: string,
  ) => { clientes: number; vencido: number; de: string; ate: string };
  /**
   * Cobrador externo (04/12, pedido do gestor): o mesmo painel, falando em
   * visita. Traz as visitas feitas no mes e a meta de visitas do mes
   * (monthly_goals.visits_goal; 0 = sem meta). Em `carteira.semAtendimento`
   * vem quem tem vencido e nenhuma visita marcada.
   */
  externo?: { visitasMes: number; metaVisitasMes: number };
}

const MeuDesempenho: React.FC<Props> = ({
  userId,
  myCollections,
  salePayments,
  metaMes,
  versaoRegistros,
  carteira,
  onFiltrar,
  agendados,
  externo,
}) => {
  const hoje = todayLocalStr();
  const inicioMes = `${hoje.slice(0, 7)}-01`;

  // Sem escolha salva: aberto no computador, recolhido no celular (a fila
  // aparece de cara; 2026-11-19). Depois vale o que o cobrador escolheu.
  const [aberto, setAberto] = useState(() => {
    const celular = (() => {
      try {
        return window.matchMedia("(max-width: 767px)").matches;
      } catch {
        return false;
      }
    })();
    try {
      const salvo = localStorage.getItem("meu_desempenho_aberto");
      if (salvo === null) return !celular;
      return salvo !== "0";
    } catch {
      return !celular;
    }
  });
  const alternar = () =>
    setAberto((v) => {
      try {
        localStorage.setItem("meu_desempenho_aberto", v ? "0" : "1");
      } catch {
        // armazenamento indisponivel -- so nao lembra
      }
      return !v;
    });

  // Slides do celular: qual card esta visivel (pontinhos abaixo).
  const TOTAL_SLIDES = 5;
  const slidesRef = useRef<HTMLDivElement>(null);
  const [slideAtual, setSlideAtual] = useState(0);
  const aoRolarSlides = () => {
    const el = slidesRef.current;
    const primeiro = el?.firstElementChild as HTMLElement | null;
    if (!el || !primeiro) return;
    const passo = primeiro.offsetWidth + 8; // gap-2
    setSlideAtual(
      Math.min(TOTAL_SLIDES - 1, Math.max(0, Math.round(el.scrollLeft / passo))),
    );
  };
  const irParaSlide = (i: number) => {
    const el = slidesRef.current;
    const primeiro = el?.firstElementChild as HTMLElement | null;
    if (!el || !primeiro) return;
    el.scrollTo({ left: i * (primeiro.offsetWidth + 8), behavior: "smooth" });
  };

  const [janela, setJanela] = useState<JanelaDesempenho | null>("mes");
  const ontem = useMemo(() => addDaysLocalStr(hoje, -1), [hoje]);

  // Navegador de mes/calendario no canto do card Desempenho (pedido do
  // usuario 2026-11-18): forma separada de ver um mes especifico (passado
  // ou futuro) ou um dia so, fora dos atalhos relativos de "janela" acima.
  // Os dois nao se misturam -- usar um desmarca o outro.
  const [mesCalendario, setMesCalendario] = useState(() => hoje.slice(0, 7));
  const [calendarioAberto, setCalendarioAberto] = useState(false);
  const [calendarData, setCalendarData] = useState<{
    inicio: string;
    fim: string;
    rotulo: string;
    /** Escolhido no modo "Intervalo": a Previsao vai ate o fim dele, nao
     * ate o fim do mes. */
    intervalo?: boolean;
    /** Atalho de fora (Amanha, Prox. semana, Prox. mes) que gerou o filtro. */
    atalho?: string;
  } | null>(null);
  // Modo do calendario (17/12): um dia so, ou intervalo (1o clique = inicio,
  // 2o = fim). mesVisivel = mes mostrado no calendario aberto, que anda sem
  // aplicar filtro (para o intervalo atravessar meses).
  const [modoCalendario, setModoCalendario] = useState<"dia" | "intervalo">(
    "dia",
  );
  const [inicioIntervalo, setInicioIntervalo] = useState<string | null>(null);
  const [mesVisivel, setMesVisivel] = useState(() => hoje.slice(0, 7));
  const calendarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!calendarioAberto) return;
    const fechar = (e: MouseEvent) => {
      if (!calendarRef.current?.contains(e.target as Node)) {
        setCalendarioAberto(false);
      }
    };
    document.addEventListener("mousedown", fechar);
    return () => document.removeEventListener("mousedown", fechar);
  }, [calendarioAberto]);

  const selecionarJanela = (j: JanelaDesempenho) => {
    setJanela(j);
    setCalendarData(null);
    setMesCalendario(hoje.slice(0, 7));
  };
  const irParaMes = (delta: number) => {
    const novoMes = somarMes(mesCalendario, delta);
    setMesCalendario(novoMes);
    const { inicio, fim } = limitesDoMes(novoMes);
    // Mes atual vai ate hoje (como antes); mes futuro (17/12, pedido do
    // usuario: ver a previsao adiante) vai ate o fim dele.
    setCalendarData({
      inicio,
      fim: novoMes === hoje.slice(0, 7) && fim > hoje ? hoje : fim,
      rotulo: `em ${nomeMes(novoMes).toLowerCase()}`,
    });
    setJanela(null);
  };
  const selecionarDia = (dia: string) => {
    if (modoCalendario === "intervalo") {
      if (!inicioIntervalo) {
        setInicioIntervalo(dia);
        return;
      }
      const [de, ate] =
        dia < inicioIntervalo ? [dia, inicioIntervalo] : [inicioIntervalo, dia];
      setCalendarData({
        inicio: de,
        fim: ate,
        rotulo: de === ate ? `em ${fmtDiaBr(de)}` : `de ${fmtDiaBr(de)} a ${fmtDiaBr(ate)}`,
        intervalo: true,
      });
      setInicioIntervalo(null);
      setJanela(null);
      setCalendarioAberto(false);
      return;
    }
    setCalendarData({ inicio: dia, fim: dia, rotulo: `em ${fmtDiaBr(dia)}` });
    setJanela(null);
    setCalendarioAberto(false);
  };
  // Atalhos do calendario (17/12): olhar a previsao adiante sem clicar dia
  // a dia. Proxima semana = segunda a domingo seguintes.
  const aplicarIntervalo = (
    de: string,
    ate: string,
    rotulo: string,
    atalho?: string,
  ) => {
    setCalendarData({ inicio: de, fim: ate, rotulo, intervalo: true, atalho });
    setMesCalendario(de.slice(0, 7));
    setInicioIntervalo(null);
    setJanela(null);
    setCalendarioAberto(false);
  };
  const amanha = addDaysLocalStr(hoje, 1);
  const [hy, hm, hd] = hoje.split("-").map(Number);
  const diaSemanaHoje = new Date(hy, hm - 1, hd).getDay(); // 0 = domingo
  const segundaQueVem = addDaysLocalStr(hoje, ((8 - diaSemanaHoje) % 7) || 7);
  const proximoMes = limitesDoMes(somarMes(hoje.slice(0, 7), 1));
  const atalhosCalendario = [
    {
      rotulo: "Amanhã",
      aplicar: () => aplicarIntervalo(amanha, amanha, "amanhã", "Amanhã"),
    },
    {
      rotulo: "Próx. semana",
      aplicar: () =>
        aplicarIntervalo(
          segundaQueVem,
          addDaysLocalStr(segundaQueVem, 6),
          `na próxima semana (${fmtDiaBr(segundaQueVem)} a ${fmtDiaBr(addDaysLocalStr(segundaQueVem, 6))})`,
          "Próx. semana",
        ),
    },
    {
      rotulo: "Próx. mês",
      aplicar: () =>
        aplicarIntervalo(
          proximoMes.inicio,
          proximoMes.fim,
          `em ${MESES[Number(proximoMes.inicio.slice(5, 7)) - 1]}`,
          "Próx. mês",
        ),
    },
  ];
  const abrirCalendario = () => {
    setCalendarioAberto((v) => {
      if (!v) {
        setMesVisivel(mesCalendario);
        setInicioIntervalo(null);
      }
      return !v;
    });
  };

  const inicioFiltro = useMemo(() => {
    if (calendarData) return calendarData.inicio;
    if (janela === "dia") return hoje;
    if (janela === "ontem") return ontem;
    if (janela === "semana") return addDaysLocalStr(hoje, -6);
    return inicioMes;
  }, [janela, calendarData, hoje, ontem, inicioMes]);
  // Limite superior: so "ontem" precisa, pra nao incluir o dia de hoje junto
  // (os outros vao sempre at'e hoje, que e o maior valor possivel nos dados).
  const fimFiltro = calendarData
    ? calendarData.fim
    : janela === "ontem"
      ? ontem
      : hoje;


  // Faixa buscada: o periodo escolhido E o mes atual (03/12): a meta do mes,
  // a meta de hoje e o ritmo aparecem em qualquer janela, nao so em "Mes".
  const buscaDe = inicioFiltro < inicioMes ? inicioFiltro : inicioMes;
  const buscaAte = fimFiltro > hoje ? fimFiltro : hoje;
  const faixaBusca = `${buscaDe}|${buscaAte}`;

  // Parcelas de acordo pagas (acordo_pagamentos nao passa por
  // sale_payments -- ver "Recuperacao do Mes" no CollectorDashboard).
  // Cada busca guarda a faixa a que pertence: ao trocar Hoje/Ontem/mes, o
  // total so aparece quando as duas buscas da faixa NOVA chegaram -- antes
  // somava os pagamentos do app (recalculados na hora) com acordos/atribuidos
  // da faixa anterior e o valor "passeava" (achado 2026-11-18).
  const [acordoPagos, setAcordoPagos] = useState<{
    faixa: string;
    linhas: { dia: string; valor: number }[];
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("acordo_pagamentos")
        .select("valor_pago, data_pagamento")
        .eq("collector_id", userId)
        .gte("data_pagamento", buscaDe)
        .lte("data_pagamento", buscaAte);
      if (error) {
        console.error("Erro ao buscar pagamentos de acordo:", error);
        // Como antes: conta 0 desta fonte (nao trava o card em "…").
        if (!cancelled) setAcordoPagos({ faixa: `${buscaDe}|${buscaAte}`, linhas: [] });
        return;
      }
      if (!cancelled) {
        setAcordoPagos({
          faixa: `${buscaDe}|${buscaAte}`,
          linhas: (data || []).map((p) => ({
            dia: (p.data_pagamento || "").slice(0, 10),
            valor: Number(p.valor_pago) || 0,
          })),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, versaoRegistros, buscaDe, buscaAte]);

  // Item 66, etapa 3: pagamento que o cliente fez na loja/banco, atribuido ao
  // cobrador (pedido dele ou excecao do gestor) -- nao passa por
  // sale_payments (ver migration 20261116000003). Le a view
  // atribuicoes_pagamento_vigentes (valor_vigente = LEAST(valor_aprovado,
  // valor_recebido atual); some se o ERP desfizer a baixa -- migration
  // 20261117000007).
  const [atribuicoesPagas, setAtribuicoesPagas] = useState<{
    faixa: string;
    linhas: { dia: string; valor: number }[];
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("atribuicoes_pagamento_vigentes")
        .select("valor_vigente, data_pagamento")
        .eq("solicitado_por_id", userId)
        .gte("data_pagamento", buscaDe)
        .lte("data_pagamento", buscaAte);
      if (error) {
        console.error("Erro ao buscar pagamentos atribuídos (pago na loja):", error);
        if (!cancelled) setAtribuicoesPagas({ faixa: `${buscaDe}|${buscaAte}`, linhas: [] });
        return;
      }
      if (!cancelled) {
        setAtribuicoesPagas({
          faixa: `${buscaDe}|${buscaAte}`,
          linhas: (data || []).map((p) => ({
            dia: (p.data_pagamento || "").slice(0, 10),
            valor: Number(p.valor_vigente) || 0,
          })),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, versaoRegistros, buscaDe, buscaAte]);

  // Recebido de `de` a `ate` (app + acordo + pago na loja atribuido). null =
  // ainda buscando a faixa atual (mostra "…" pulsando, nunca soma parcial).
  const recebidoEntre = useMemo(() => {
    if (
      acordoPagos?.faixa !== faixaBusca ||
      atribuicoesPagas?.faixa !== faixaBusca
    ) {
      return null;
    }
    const meus = salePayments
      .filter((p) => p.collectorId === userId)
      .map((p) => ({
        dia: (p.paymentDate || "").slice(0, 10),
        valor: valorRecebidoTotal(p),
      }));
    const todas = [...meus, ...acordoPagos.linhas, ...atribuicoesPagas.linhas];
    return (de: string, ate: string): number =>
      todas
        .filter((l) => l.dia >= de && l.dia <= ate)
        .reduce((s, l) => s + l.valor, 0);
  }, [salePayments, acordoPagos, atribuicoesPagas, faixaBusca, userId]);
  const recebidoPeriodo = recebidoEntre
    ? recebidoEntre(inicioFiltro, fimFiltro)
    : null;
  const recebidoMes = recebidoEntre ? recebidoEntre(inicioMes, hoje) : null;
  const recebidoHoje = recebidoEntre ? recebidoEntre(hoje, hoje) : null;
  const recebidoTexto =
    recebidoPeriodo === null ? "…" : formatCurrency(recebidoPeriodo, false);

  // Clientes acionados no periodo (mesma fonte do Resumo por Cobrador do
  // gestor -- collection_attempts / isEffectiveAttemptResult). Pedido do
  // usuario (2026-11-18): o cobrador reclamava de nao ter como ver "quantos
  // acionei hoje" sem abrir outra tela.
  const { atendimentos, erro: atendimentosErro } = useAtendimentosPeriodo(
    inicioFiltro,
    fimFiltro,
    userId,
    versaoRegistros,
  );
  const meusAtendimentos = atendimentos?.get(userId);
  // Agendados (03/12): os do periodo da janela (Hoje, Ontem, Semana, Mes)
  // no card Desempenho, junto dos clientes acionados; o total em aberto
  // (agora) no card Numero de clientes.
  const { agenda } = useAgendaPeriodo(
    inicioFiltro,
    fimFiltro,
    userId,
    versaoRegistros,
  );
  const minhaAgenda = agenda ? agenda.get(userId) : undefined;
  const agendaCarregando = agenda === null;
  // `n` indefinido so enquanto carrega/falha (mostra "…"/"erro" em vez de 0,
  // que pareceria "nao fiz nada").
  const atendimentosValor = (n: number | undefined): string =>
    atendimentosErro ? "erro" : atendimentos === null ? "…" : String(n ?? 0);

  // Ritmo da meta do mes ATUAL (03/12): aparece em qualquer janela.
  const ritmo =
    metaMes > 0 && recebidoMes !== null
      ? ritmoDaMeta(metaMes, recebidoMes, hoje, recebidoHoje ?? 0)
      : null;
  // Barra do card Minha meta: no "Hoje" e a meta do dia; no "Mes", a do mes.
  const barraMeta =
    ritmo && janela === "dia" && ritmo.metaHoje > 0
      ? Math.min((ritmo.recebidoHoje / ritmo.metaHoje) * 100, 100)
      : ritmo && janela === "mes"
        ? Math.min((ritmo.recebido / ritmo.meta) * 100, 100)
        : null;
  // Previsao (03/12, pedido do usuario: "o cobrador precisa ter a previsao
  // tambem"): o que deveria entrar no periodo do painel -- mesma conta do
  // card Previsao do gestor (filters/resumoEmpresa), so a carteira dele.
  // "Mes" (e mes do calendario) vai ate o fim do mes, como no gestor.
  const { scheduledVisits, acordoAtivoOverdueMap } = useCollection();
  const previsaoAte =
    calendarData?.intervalo
      ? calendarData.fim
      : janela === "mes" ||
          (calendarData && calendarData.inicio !== calendarData.fim)
        ? fimDoMes(inicioFiltro)
      : fimFiltro;
  // Periodo ja encerrado (ex.: novembro no calendario): a carteira e a do
  // ultimo dia dele, nao a de hoje (08/12 -- o mes fechado "so diminuia").
  const titulosPrevisao = useTitulosNoDia(
    userId,
    previsaoAte < hoje ? previsaoAte : null,
    myCollections,
  );
  const previsao = useMemo(
    () =>
      resumoEmpresa({
        collections: titulosPrevisao,
        scheduledVisits,
        acordoAtivoParcelas: acordoAtivoOverdueMap,
        dateFrom: inicioFiltro,
        dateTo: previsaoAte,
        today: hoje,
      }).previsao,
    [titulosPrevisao, scheduledVisits, acordoAtivoOverdueMap, inicioFiltro, previsaoAte, hoje],
  );
  // Agendados do mesmo periodo da Previsao (17/12).
  const agNoPeriodo = agendados ? agendados(inicioFiltro, previsaoAte) : null;
  const previsaoFrase =
    previsao.de === previsao.ate
      ? `deveria receber, vence em ${fmtDiaBr(previsao.de)}`
      : `deveria receber, vence de ${fmtDiaBr(previsao.de)} a ${fmtDiaBr(previsao.ate)}`;

  // Inadimplencia (12 meses, atraso de 3+ dias): hoje e no fim do mes
  // passado, para a seta (05/12, item 117). Mesma conta da aba
  // Inadimplencia (foto do dia).
  const fimMesPassado = addDaysLocalStr(inicioMes, -1);
  const inad = useMemo(
    () => inadimplenciaFotoEm(myCollections, hoje),
    [myCollections, hoje],
  );
  // Fim do mes passado com a carteira DAQUELE dia (08/12).
  const titulosFimMesPassado = useTitulosNoDia(
    userId,
    fimMesPassado,
    myCollections,
  );
  const inadAntes = useMemo(
    () => inadimplenciaFotoEm(titulosFimMesPassado, fimMesPassado),
    [titulosFimMesPassado, fimMesPassado],
  );
  const inadVariacao =
    inad.venceu > 0 && inadAntes.venceu > 0 ? inad.pct - inadAntes.pct : null;
  const inadTexto =
    formatarInadimplencia(inad.pct, inad.venceu) +
    (inadVariacao === null || Math.abs(inadVariacao) < 0.05
      ? ""
      : ` ${inadVariacao < 0 ? "▼" : "▲"} ${Math.abs(inadVariacao).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`);

  const valorTotal = carteira.vencido + carteira.aVencer;

  // Grade de dias do mes navegado no calendario (null = espaco vazio antes
  // do dia 1, pra alinhar com o dia da semana certo).
  const diasCalendario = useMemo(() => {
    const [y, m] = mesVisivel.split("-").map(Number);
    const primeiroDiaSemana = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const totalDias = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const dias: (string | null)[] = new Array(primeiroDiaSemana).fill(null);
    for (let d = 1; d <= totalDias; d++) {
      dias.push(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
    }
    return dias;
  }, [mesVisivel]);

  const legendaJanela = calendarData
    ? calendarData.rotulo
    : janela === "dia"
      ? "hoje"
      : janela === "ontem"
        ? "ontem"
        : janela === "semana"
          ? "últimos 7 dias"
          : "no mês";

  // 03/12 (usuario: "informacao segmentada aqui e acola"): cada card
  // responde a UMA pergunta. Minha meta e O que eu fiz seguem o periodo
  // escolhido no topo; Minha carteira e Minha agenda sao sempre "agora".
  const ag = minhaAgenda;
  const agN = (n: number | undefined): string =>
    agendaCarregando ? "…" : fmtNum(n ?? 0);
  // Externo: visitas feitas no mes x meta de visitas, sempre no fim do card.
  const linhaVisitas = (): SummaryCardRow[] => {
    if (!externo) return [];
    const { visitasMes, metaVisitasMes } = externo;
    return [
      {
        label: "Visitas no mês",
        value:
          metaVisitasMes > 0
            ? `${fmtNum(visitasMes)} de ${fmtNum(metaVisitasMes)}`
            : fmtNum(visitasMes),
        tone:
          metaVisitasMes > 0 && visitasMes >= metaVisitasMes ? "green" : undefined,
        hint:
          metaVisitasMes > 0
            ? "Visitas feitas no mês × meta de visitas do mês"
            : "Visitas feitas no mês (meta de visitas não definida)",
      },
    ];
  };
  const linhasMeta = (): SummaryCardRow[] => [
    ...linhasMetaValor(),
    ...linhaVisitas(),
  ];
  const linhasMetaValor = (): SummaryCardRow[] => {
    if (metaMes <= 0) return [{ label: "Meta do mês", value: "não definida" }];
    if (!ritmo) return [{ label: "Meta do mês", value: "…", loading: true }];
    if (ritmo.status === "batida") {
      return [
        { label: "Meta do mês", value: formatCurrency(metaMes, false) },
        { label: "Meta", value: "atingida", tone: "green" },
      ];
    }
    return [
      {
        label: `Falta p/ meta (${formatCurrency(metaMes, false)})`,
        value: formatCurrency(ritmo.falta, false),
      },
      ritmo.metaHoje > 0
        ? {
            label: "Meta de hoje",
            value: `${formatCurrency(ritmo.recebidoHoje, false)} de ${formatCurrency(ritmo.metaHoje, false)}`,
            tone: ritmo.recebidoHoje >= ritmo.metaHoje ? "green" : undefined,
            hint: `O que faltava até ontem dividido pelos ${ritmo.uteisRestantes} dias úteis que restam, contando hoje (segunda a sexta)`,
          }
        : {
            label: "Meta de hoje",
            value: "dia sem meta",
            hint: "Sábado e domingo não entram na conta",
          },
      {
        label: "Seu ritmo por dia útil",
        value: `${SETA_RITMO[ritmo.status]} ${formatCurrency(ritmo.porDia, false)}`,
        tone: TOM_RITMO[ritmo.status],
        hint: `${ROTULO_RITMO[ritmo.status]}: média de ${ritmo.uteisPassados} dias úteis do mês até hoje`,
      },
      {
        label: "Projeção do mês",
        value: formatCurrency(ritmo.projecao, false),
        tone: TOM_RITMO[ritmo.status],
        hint: `${Math.round((ritmo.projecao / ritmo.meta) * 100)}% da meta (bom a partir de 100%, regular a partir de 85%)`,
      },
    ];
  };

  return (
    <div className="bg-white dark:bg-dark-bg rounded-2xl border border-gray-200 dark:border-dark-border shadow-sm px-4 py-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={alternar}
          className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-dark-text"
        >
          <Gauge className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          Meu desempenho
          {aberto ? (
            <ChevronUp className="h-3.5 w-3.5 text-gray-400" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
          )}
        </button>
        {!aberto && (
          // Recolhido: uma linha com o essencial.
          <span className="text-xs text-gray-500 dark:text-dark-text-secondary truncate">
            {recebidoTexto} recebido {legendaJanela} ·{" "}
            {fmtNum(carteira.clientes)} clientes na carteira
          </span>
        )}
        {aberto && (
          // Periodo do painel (03/12): vale para Minha meta e O que eu fiz.
          <div className="ml-auto flex items-center gap-2">
          <div className="flex items-center gap-1">
            {(
              [
                { key: "dia", label: "Hoje" },
                { key: "ontem", label: "Ontem" },
                { key: "semana", label: "Semana" },
                { key: "mes", label: "Mês" },
              ] as { key: JanelaDesempenho; label: string }[]
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => selecionarJanela(opt.key)}
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium transition-colors touch-manipulation ${
                  janela === opt.key
                    ? "bg-green-600 text-white"
                    : "bg-gray-100 dark:bg-dark-bg text-gray-600 dark:text-dark-text-secondary hover:bg-gray-200 dark:hover:bg-dark-border"
                }`}
              >
                {opt.label}
              </button>
            ))}
            <span
              aria-hidden
              className="mx-0.5 h-3.5 w-px shrink-0 bg-gray-300 dark:bg-dark-border"
            />
            {atalhosCalendario.map((a) => (
              <button
                key={a.rotulo}
                type="button"
                onClick={a.aplicar}
                title="Ver o que vence adiante (previsão)"
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium transition-colors touch-manipulation whitespace-nowrap ${
                  calendarData?.atalho === a.rotulo
                    ? "bg-green-600 text-white"
                    : "bg-gray-100 dark:bg-dark-bg text-gray-600 dark:text-dark-text-secondary hover:bg-gray-200 dark:hover:bg-dark-border"
                }`}
              >
                {a.rotulo}
              </button>
            ))}
          </div>
          <div className="relative" ref={calendarRef}>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => irParaMes(-1)}
                aria-label="Mês anterior"
                className="p-0.5 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-200 dark:hover:bg-dark-bg dark:hover:text-dark-text"
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={abrirCalendario}
                title="Ver calendário do mês"
                className="text-[10px] font-semibold text-gray-500 dark:text-dark-text-secondary hover:text-blue-600 dark:hover:text-blue-400 px-0.5 whitespace-nowrap"
              >
                {MESES[Number(mesCalendario.slice(5, 7)) - 1]}
              </button>
              <button
                type="button"
                onClick={() => irParaMes(1)}
                disabled={mesCalendario >= somarMes(hoje.slice(0, 7), MESES_FUTUROS)}
                aria-label="Próximo mês"
                className="p-0.5 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-200 dark:hover:bg-dark-bg dark:hover:text-dark-text disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed"
              >
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
            {calendarioAberto && (
              <div className="absolute right-0 top-full mt-1 z-30 w-72 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary shadow-lg p-2">
                <div className="mb-2 grid grid-cols-2 gap-0.5 rounded-lg bg-gray-100 p-0.5 text-xs font-semibold dark:bg-dark-bg">
                  {(["dia", "intervalo"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setModoCalendario(m);
                        setInicioIntervalo(null);
                      }}
                      className={`rounded-md py-1 ${
                        modoCalendario === m
                          ? "bg-white text-gray-900 shadow-sm dark:bg-dark-bg-secondary dark:text-dark-text"
                          : "text-gray-500 dark:text-dark-text-secondary"
                      }`}
                    >
                      {m === "dia" ? "Um dia" : "Intervalo"}
                    </button>
                  ))}
                </div>
                <div className="mb-1 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setMesVisivel((v) => somarMes(v, -1))}
                    aria-label="Mês anterior no calendário"
                    className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-dark-bg"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="text-sm font-semibold text-gray-700 dark:text-dark-text">
                    {nomeMes(mesVisivel)} {mesVisivel.slice(0, 4)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMesVisivel((v) => somarMes(v, 1))}
                    disabled={
                      mesVisivel >= somarMes(hoje.slice(0, 7), MESES_FUTUROS)
                    }
                    aria-label="Próximo mês no calendário"
                    className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30 dark:hover:bg-dark-bg"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-gray-400 dark:text-dark-text-secondary mb-1">
                  {DIAS_SEMANA.map((d, i) => (
                    <span key={i}>{d}</span>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {diasCalendario.map((dia, i) =>
                    dia ? (
                      <button
                        key={dia}
                        type="button"
                        onClick={() => selecionarDia(dia)}
                        className={`h-8 w-full rounded-md text-xs ${
                          (calendarData?.inicio === dia &&
                            calendarData.fim === dia) ||
                          inicioIntervalo === dia ||
                          (modoCalendario === "intervalo" &&
                            calendarData?.intervalo &&
                            (dia === calendarData.inicio ||
                              dia === calendarData.fim))
                            ? "bg-green-600 text-white font-bold"
                            : modoCalendario === "intervalo" &&
                                calendarData?.intervalo &&
                                dia > calendarData.inicio &&
                                dia < calendarData.fim
                              ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300"
                            : dia > hoje
                              ? "text-gray-400 dark:text-dark-text-secondary hover:bg-gray-100 dark:hover:bg-dark-bg"
                              : `text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-bg ${dia === hoje ? "border border-blue-400" : ""}`
                        }`}
                      >
                        {Number(dia.slice(8, 10))}
                      </button>
                    ) : (
                      <span key={`b${i}`} />
                    ),
                  )}
                </div>
                {modoCalendario === "intervalo" && (
                  <p className="mt-1.5 text-center text-xs text-gray-500 dark:text-dark-text-secondary">
                    {inicioIntervalo
                      ? `De ${fmtDiaBr(inicioIntervalo)} até… clique no último dia`
                      : "Clique no primeiro dia"}
                  </p>
                )}
                <div className="mt-2 flex justify-end border-t border-gray-100 pt-2 dark:border-dark-border">
                  <button
                    type="button"
                    onClick={() => {
                      selecionarJanela("mes");
                      setMesVisivel(hoje.slice(0, 7));
                      setInicioIntervalo(null);
                      setCalendarioAberto(false);
                    }}
                    title="Voltar ao padrão: este mês"
                    className="rounded-md px-2 py-1 text-xs font-semibold text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:text-dark-text-secondary dark:hover:bg-dark-bg dark:hover:text-dark-text"
                  >
                    Limpar
                  </button>
                </div>
              </div>
            )}
          </div>
          </div>
        )}
      </div>

      {aberto && (
        <>
        {/* Celular: slides que arrastam para o lado (um card por vez, o
            proximo aparecendo na borda); a partir de sm, grade normal. */}
        <div
          ref={slidesRef}
          onScroll={aoRolarSlides}
          className="-mx-4 px-4 flex gap-2 overflow-x-auto snap-x snap-mandatory scroll-px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:w-[85%] [&>*]:shrink-0 [&>*]:snap-start sm:mx-0 sm:px-0 sm:grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 sm:overflow-visible sm:[&>*]:w-auto"
        >
          {/* 1. Minha meta: dinheiro -- recebido no periodo e a meta do mes. */}
          <SummaryCard
            compact
            icon={Target}
            title="Minha meta"
            info="Tudo o que você recebeu no período: o que lançou no app, parcelas de acordo e pagamentos feitos na loja que foram atribuídos a você. A meta do mês é definida pelo gestor."
            value={recebidoTexto}
            valueLoading={recebidoPeriodo === null}
            valueTone="green"
            caption={`recebido ${legendaJanela}`}
            rows={linhasMeta()}
          >
            {barraMeta !== null && (
              <div
                className="mt-1 h-1.5 bg-gray-200/70 dark:bg-dark-bg-secondary rounded-full overflow-hidden"
                title={janela === "dia" ? "Meta de hoje" : "Meta do mês"}
              >
                <div
                  className="h-full bg-green-500"
                  style={{ width: `${barraMeta}%` }}
                />
              </div>
            )}
          </SummaryCard>

          {/* Previsao: o que deveria entrar no periodo (mesma conta do
              gestor). */}
          <SummaryCard
            compact
            icon={TrendingUp}
            title="Previsão"
            info="O que deveria entrar no período: as parcelas da sua carteira que vencem nele. Mostra quanto já foi pago e quanto ainda falta."
            value={formatCurrency(previsao.total, false)}
            caption={previsaoFrase}
            rows={[
              {
                label: "Já pago",
                value: formatCurrency(previsao.pago, false),
                tone: previsao.pago > 0.01 ? "green" : undefined,
                hint: "Dessas parcelas, o que já foi pago (por você, na loja ou no banco)",
              },
              {
                label: "Falta — vencido",
                value: formatCurrency(previsao.faltaVencido, false),
                tone: previsao.faltaVencido > 0.01 ? "red" : undefined,
                hint: "Já venceram e não foram pagas",
              },
              {
                label: "Falta — a vencer",
                value: formatCurrency(previsao.faltaAVencer, false),
                hint: "Ainda vão vencer dentro do período",
              },
              ...(previsao.emCheque > 0.01
                ? [
                    {
                      label: "Em cheque, a compensar",
                      value: formatCurrency(previsao.emCheque, false),
                      hint: "Pago em cheque pré-datado: entra na data do cheque",
                    },
                  ]
                : []),
              {
                label: "Clientes com parcela",
                value: fmtNum(previsao.clientes),
              },
              ...(agNoPeriodo && agNoPeriodo.clientes > 0
                ? [
                    {
                      label: `Agendados (${fmtNum(agNoPeriodo.clientes)})`,
                      value: formatCurrency(agNoPeriodo.vencido, false),
                      onClick: () =>
                        onFiltrar("agendados", {
                          de: agNoPeriodo.de,
                          ate: agNoPeriodo.ate,
                        }),
                      hint: externo
                        ? `Vencido dos ${fmtNum(agNoPeriodo.clientes)} clientes com visita marcada de ${fmtDiaBr(agNoPeriodo.de)} a ${fmtDiaBr(agNoPeriodo.ate)}. Não soma na previsão. Clique para abrir a agenda.`
                        : `Vencido dos ${fmtNum(agNoPeriodo.clientes)} clientes com ligação ou WhatsApp marcado de ${fmtDiaBr(agNoPeriodo.de)} a ${fmtDiaBr(agNoPeriodo.ate)}. Não soma na previsão. Clique para ver a lista.`,
                    },
                  ]
                : []),
            ]}
          >
            {previsao.total > 0.01 && (
              <div
                className="mt-1 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-gray-200/70 dark:bg-dark-bg-secondary"
                title="Já pago × falta vencido × falta a vencer"
              >
                {[
                  { v: previsao.pago, cor: "bg-green-500" },
                  { v: previsao.faltaVencido, cor: "bg-red-500" },
                  { v: previsao.faltaAVencer, cor: "bg-gray-300 dark:bg-gray-600" },
                  { v: previsao.emCheque, cor: "bg-amber-400" },
                ]
                  .filter((x) => x.v > 0.01)
                  .map((x) => (
                    <div
                      key={x.cor}
                      className={`h-full ${x.cor}`}
                      style={{ width: `${(x.v / previsao.total) * 100}%` }}
                    />
                  ))}
              </div>
            )}
          </SummaryCard>

          {/* 2. O que eu fiz: atividade no periodo. */}
          <SummaryCard
            compact
            icon={PhoneCall}
            title="O que eu fiz"
            info="Clientes que você contatou ou visitou no período escolhido. O que ainda está marcado aparece no card Minha agenda."
            hint="Conta só o que aconteceu no período escolhido; o que ainda está marcado fica no card Minha agenda"
            value={atendimentosValor(meusAtendimentos?.clientes)}
            valueLoading={atendimentos === null && !atendimentosErro}
            caption={`clientes acionados ${legendaJanela}`}
            rows={[
              {
                label: "Conversaram",
                value: atendimentosValor(meusAtendimentos?.conversaram),
                hint: "Clientes com contato efetivo (atendeu, respondeu, negociou)",
                loading: atendimentos === null && !atendimentosErro,
              },
              {
                label: "Promessas de pagamento",
                value: atendimentosValor(meusAtendimentos?.promessas),
                loading: atendimentos === null && !atendimentosErro,
              },
              {
                label: externo ? "Visitas cumpridas" : "Agendamentos cumpridos",
                value: agendaCarregando
                  ? "…"
                  : `${fmtNum(ag?.periodoFeitos ?? 0)} de ${fmtNum(ag?.periodoTotal ?? 0)}`,
                loading: agendaCarregando,
                hint: externo
                  ? "Visitas com data no período e quantas já foram feitas"
                  : "Agendamentos com data no período e quantos já foram registrados",
              },
              {
                label: externo ? "Visitas marcadas" : "Agendamentos marcados",
                value: agN(ag?.periodoNovos),
                loading: agendaCarregando,
                hint: externo
                  ? "Visitas que você marcou no período (sem contar remarcação)"
                  : "Agendamentos que você marcou no período (sem contar remarcação)",
              },
            ]}
          />

          {/* 3. Minha carteira: foto de agora (valor e clientes). */}
          <SummaryCard
            compact
            icon={Wallet}
            title="Minha carteira"
            info="Quanto seus clientes devem hoje, separado em vencido e a vencer. Inadimplência: do que venceu no último ano, quanto está sem pagar (▼ caiu · ▲ subiu desde o fim do mês passado)."
            onClick={() => onFiltrar("todos")}
            hint="Ver a carteira completa"
            value={formatCurrency(valorTotal, false)}
            valueTone="neutral"
            caption="em aberto agora"
            rows={[
              {
                label: "Vencido",
                value: formatCurrency(carteira.vencido, false),
                tone: carteira.vencido > 0 ? "red" : undefined,
              },
              {
                label: "A vencer",
                value: formatCurrency(carteira.aVencer, false),
              },
              {
                label: "Clientes",
                value: `${fmtNum(carteira.clientes)} (${fmtNum(carteira.comAtraso)} em atraso)`,
                hint: `${fmtNum(carteira.clientes - carteira.comAtraso)} em dia`,
              },
              {
                label: "Inadimplência",
                value: inadTexto,
                tone:
                  inadVariacao === null || Math.abs(inadVariacao) < 0.05
                    ? undefined
                    : inadVariacao < 0
                      ? "green"
                      : "red",
                hint: `Do que venceu no último ano (atraso de 3 dias ou mais), quanto está sem pagar. No fim do mês passado: ${formatarInadimplencia(inadAntes.pct, inadAntes.venceu)}. ▼ caiu · ▲ subiu.`,
              },
            ]}
          >
            {valorTotal > 0 && (
              <div
                className="mt-1 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-gray-200/70 dark:bg-dark-bg-secondary"
                title="Vencido × a vencer"
              >
                <div
                  className="h-full bg-red-500"
                  style={{ width: `${(carteira.vencido / valorTotal) * 100}%` }}
                />
                <div className="h-full flex-1 bg-gray-300 dark:bg-gray-600" />
              </div>
            )}
          </SummaryCard>

          {/* 4. Minha agenda: o que vem pela frente (agora). */}
          <SummaryCard
            compact
            icon={CalendarCheck}
            title="Minha agenda"
            info="Visitas e contatos marcados de hoje em diante. Atrasados: a data já passou e não foi registrado — registre ou remarque."
            value={agN(ag ? agendadosDaqui(ag) : undefined)}
            valueLoading={agendaCarregando}
            caption={
              externo
                ? "visitas na agenda agora (hoje em diante)"
                : "na agenda agora (hoje em diante)"
            }
            rows={[
              {
                label: "Atrasados",
                value: agN(ag?.atrasados),
                tone: (ag?.atrasados ?? 0) > 0 ? "red" : undefined,
                loading: agendaCarregando,
                hint: externo
                  ? "A data da visita já passou e não foi registrada: registre ou remarque"
                  : "A data já passou e não foi registrado: registre ou remarque",
              },
              {
                label: "Para hoje",
                value: agN(ag?.faltamHoje),
                loading: agendaCarregando,
                hint: "Marcados para hoje e ainda sem registro",
              },
              {
                label: externo ? "Sem visita marcada" : "Sem agendamento",
                value: fmtNum(carteira.semAtendimento),
                tone: carteira.semAtendimento > 0 ? "amber" : undefined,
                onClick: () => onFiltrar("semAtendimento"),
                hint: externo
                  ? "Clientes com valor vencido e nenhuma visita marcada"
                  : "Ver quem está sem atendimento há 7 dias",
              },
            ]}
          />
        </div>
        <div className="sm:hidden flex justify-center gap-1.5 pt-0.5">
          {Array.from({ length: TOTAL_SLIDES }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Ir para o card ${i + 1}`}
              onClick={() => irParaSlide(i)}
              className={`h-1.5 rounded-full transition-all ${
                i === slideAtual
                  ? "w-4 bg-blue-600 dark:bg-blue-400"
                  : "w-1.5 bg-gray-300 dark:bg-dark-border"
              }`}
            />
          ))}
        </div>
        </>
      )}
    </div>
  );
};

export default MeuDesempenho;
