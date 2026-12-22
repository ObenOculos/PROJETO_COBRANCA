import React, {
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  addDiasStr,
  diasEntreStr,
  fimDoMes,
  inicioDoMes,
  ORIGEM_MAX_DIAS,
} from "../../filters/periodo";
import {
  capacidadeAtendimento,
  intervaloDaJanela,
  JANELA_CAPACIDADE_PADRAO,
  JANELAS_CAPACIDADE,
  JanelaCapacidade,
} from "../../filters/capacidade";
import { CardCapacidade, FiltroJanelaCapacidade } from "./CardCapacidade";
import {
  AvisoDetalhe,
  MaisDetalhesCobrador,
} from "./MaisDetalhesCobrador";
import { useDetalhesAbertos } from "../../hooks/useDetalhesAbertos";
import { PeriodoResumo } from "../../hooks/usePeriodoResumo";
import FiltroPeriodoResumo from "./FiltroPeriodoResumo";
import { buscarComCacheTela, lerCacheTela } from "../../utils/cacheTela";
import {
  CalendarClock,
  Repeat,
  ChevronDown,
  ChevronUp,
  Gauge,
  UserX,
  Shuffle,
  History,
  ArrowRightLeft,
} from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import { isCollectorType, UserType } from "../../types";
import { useAtendimentosPeriodo } from "../../hooks/useAtendimentosPeriodo";
import { useClientesAcionados } from "../../hooks/useClientesAcionados";
import {
  AGENDA_VAZIA,
  somarAgendas,
  useAgendaPeriodo,
} from "../../hooks/useAgendaPeriodo";
import FiltroMultiplo from "../common/FiltroMultiplo";
import SortTh from "../common/SortTh";
import ModoVisualizacao, { Modo } from "../common/ModoVisualizacao";
import ResumoPorLoja from "./ResumoPorLoja";
import { ListaClientesRecebido } from "./ClientesRecebidoModal";
import CabecalhoResumoGeral, { AbaResumoGeral } from "./CabecalhoResumoGeral";
import ResumoEmpresa, {
  CardAgenda,
  CardAtividade,
  CardCarteira,
  CardClientes,
  CardDesempenho,
  CardPrevisao,
  CardRecuperacao,
  CardSimples,
} from "./ResumoEmpresa";
import {
  clientesDosLancamentos,
  LancamentoCobrador,
  origemVazia,
  RecebidoOrigem,
} from "../../filters/resumoEmpresa";
import { ritmoDaMeta } from "../../filters/ritmoMeta";
import RecebidoPorLojaModal from "./RecebidoPorLojaModal";
import OrigemRecebidoCobradores, {
  OrigemCobradorLinha,
} from "./OrigemRecebidoCobradores";
import {
  contaPorFaixa,
  LojaSemCobradorLinha,
  ModoFaixa,
  RecebidoNaFaixa,
  semElePorCobrador,
} from "../../filters/origemRecebido";
import {
  buscarFaixas,
  buscarHistoricoPorAno,
  buscarNaFaixa,
  buscarSemEle,
  chaveFaixas as chaveFaixasDe,
  chaveNaFaixa as chaveNaFaixaDe,
  chaveSemEle as chaveSemEleDe,
  HistoricoOrigem,
  LinhaFaixa,
  pedacosPorAno,
  periodoDoHistorico,
} from "../../services/origemRecebido";
import { rotuloMes, rotuloPeriodo } from "../../filters/inadimplenciaHistorico";
import {
  resumoEmpresa,
  ResumoEmpresa as ResumoClientes,
} from "../../filters/resumoEmpresa";
import { USER_TYPE_LABELS, isWalletCollectorType } from "../../config/profiles";
import {
  isVisitOverdue,
  lastVisitStatusByClient,
  visitEffectiveDate,
  todayLocalStr,
  REMARCACOES_REINCIDENTE,
  ReincidenteCliente,
} from "../../config/visitStatus";
import {
  hasInstallmentBalance,
  clientMaxOverdueDays,
  clientReferenceStore,
  collectionsBalanceSplit,
  parcelaNoPeriodo,
} from "../../filters/clientStatus";
import {
  diasAteSairDasRegras,
  URGENTE_SAIDA_CARTEIRA_DIAS,
} from "../../filters/priority";
import { supabase } from "../../lib/supabase";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { inadimplenciaFotoEm } from "../../filters/inadimplencia";
import { Collection, CollectorOverdueRange, SaleGroup } from "../../types";
import { formatCurrency, formatValorCurto } from "../../utils/formatters";
import ContactScheduler from "./ContactScheduler";
import CollectorPerformanceModal from "./CollectorPerformanceModal";
import VisitScheduler from "./VisitScheduler";
import SaidasSemAcaoModal from "./SaidasSemAcao";
import { useSaidasSemAcao } from "../../hooks/useSaidasSemAcao";
import { useCarteiraMovimentacao } from "../../hooks/useCarteiraMovimentacao";
import { idsComEstorno, valorRecebidoTotal } from "../../filters/sales";
import { metaDoMes } from "../../filters/metas";
import CardMetasAtraso from "./CardMetasAtraso";
import { useMetasCobranca } from "../../hooks/useMetasCobranca";
import { REASON_REORGANIZACAO_ROTEIRO } from "../../config/rescheduleReasons";
import {
  mesAnteriorDe,
  numerosDe,
  temMetasAtraso,
} from "../../filters/metasCobranca";

interface CollectorRow {
  id: string;
  name: string;
  type: UserType;
  // Situacao atual (nao depende do periodo escolhido).
  clientesCarteira: number;
  // Clientes que ainda devem, SEM o recorte do periodo (o mesmo "Numero de
  // clientes" do painel do cobrador). Base da Capacidade de atendimento.
  clientesDevendo: number;
  // Cliente com pelo menos 1 titulo vencido dentro do periodo (pior status
  // -- nao soma junto com "em dia", que e clientesCarteira - este numero).
  clientesComAtraso: number;
  valorCarteira: number;
  vencidaQtd: number;
  vencidaValor: number;
  // Inadimplencia (filters/inadimplencia.ts): guarda os dois componentes
  // (nao o %) para a Visao geral poder somar entre cobradores certo -- a
  // media dos percentuais de cada um nao e o percentual do total.
  inadVenceu: number;
  inadNaoPago: number;
  emAtrasoVisitas: number;
  // Clientes da carteira sem proximo contato/visita marcado. Vale para
  // todos os perfis: na carteira o agendamento continua existindo (passo
  // "Proximo contato" do Atender e "Agendar em massa" do gestor).
  semAgendamentoClientes: number;
  // No periodo [dateFrom, dateTo].
  // Atendimentos registrados (collection_attempts: Atender, Fila, pagamento,
  // venda cancelada). Contados por CLIENTE, nunca por titulo (um registro
  // grava uma linha por titulo) nem por dia: cliente atendido 3 vezes = 1.
  clientesAtendidos: number;
  clientesConversaram: number;
  // Total de registros no periodo, sem deduplicar por cliente (ver
  // `tentativas` em AtendimentosCobrador).
  acionamentosQtd: number;
  previstaQtd: number;
  previstaValor: number;
  aReceberQtd: number;
  aReceberValor: number;
  recebidoPeriodo: number;
  agendadasQtd: number;
  agendadasValor: number;
  realizadasQtd: number;
  reagendadasQtd: number;
  reagendadasValor: number;
  naoEncontradoQtd: number;
  naoEncontradoValor: number;
  reincidentes: ReincidenteCliente[];
  // Mesma conta do painel Empresa (filters/resumoEmpresa), so com os
  // titulos da carteira deste cobrador: Carteira, Previsao e Clientes.
  resumo: ResumoClientes;
  // Documentos dos clientes com pagamento do cobrador no periodo.
  pagosDocs: Set<string>;
  /** Recebido dividido por origem e por loja (01/12). */
  recebidoOrigem: RecebidoOrigem;
  recebidoPorLoja: Map<string, RecebidoOrigem>;
}


// Chaves pelas quais a tabela/cards podem ser ordenados (clicando no titulo
// da coluna). "reincidentesQtd" nao e campo direto de CollectorRow (e o
// tamanho do array `reincidentes`), por isso o getter dedicado por chave em
// vez de indexar row[key] direto.
type SortKey =
  | "name"
  | "clientesSaldo"
  | "valorCarteira"
  | "vencidaValor"
  | "previstaValor"
  | "aReceberValor"
  | "recebidoPeriodo"
  | "emAtrasoVisitas"
  | "semAgendamentoClientes"
  | "clientesAtendidos"
  | "agendadasQtd"
  | "realizadasQtd"
  | "reagendadasQtd"
  | "naoEncontradoQtd"
  | "reincidentesQtd";

/** Clientes que ainda devem (em atraso + em dia): o tamanho da carteira na
 * coluna Clientes da tabela Por cobrador (07/12). Quitado nao entra. */
const clientesComSaldo = (r: ResumoClientes): number =>
  r.clientes.emAtraso + r.clientes.emDia;

const SORT_GETTERS: Record<SortKey, (row: CollectorRow) => number | string> = {
  name: (r) => r.name,
  clientesSaldo: (r) => clientesComSaldo(r.resumo),
  valorCarteira: (r) => r.resumo.carteira.vencido + r.resumo.carteira.aVencer,
  vencidaValor: (r) => r.vencidaValor,
  previstaValor: (r) => r.previstaValor,
  aReceberValor: (r) => r.aReceberValor,
  recebidoPeriodo: (r) => r.recebidoPeriodo,
  emAtrasoVisitas: (r) => r.emAtrasoVisitas,
  semAgendamentoClientes: (r) => r.resumo.clientes.semAgendamento,
  clientesAtendidos: (r) => r.clientesAtendidos,
  agendadasQtd: (r) => r.agendadasQtd,
  realizadasQtd: (r) => r.realizadasQtd,
  reagendadasQtd: (r) => r.reagendadasQtd,
  naoEncontradoQtd: (r) => r.naoEncontradoQtd,
  reincidentesQtd: (r) => r.reincidentes.length,
};

// Segmentacao tonal: Financeiro (parcelas de BANCO_DADOS) sempre no cinza mais
// claro, Agenda (scheduledVisits) no cinza um pouco mais escuro — mesma dupla
// de tons em todo lugar que separa os dois dominios (totais, cards, tabela),
// pra reforcar visualmente a independencia entre eles sem depender so do texto.
const TONE_FINANCEIRO = "bg-gray-50 dark:bg-white/[0.03]";
const TONE_AGENDA = "bg-gray-100/80 dark:bg-white/[0.07]";
// Atendimentos (collection_attempts): o que o cobrador de fato registrou,
// independente de ter havido agendamento antes.
const TONE_ATENDIMENTO = "bg-indigo-50/70 dark:bg-indigo-900/10";

// Atalhos do filtro de periodo: fonte unica em filters/periodo (os mesmos da
// Atribuicao de Cobradores). "Mes atual" e o padrao pedido pelo gestor.

/** dd/mm/aaaa a partir de uma string YYYY-MM-DD, sem passar por Date (ver CLAUDE.md). */

const fmtNum = (n: number): string => n.toLocaleString("pt-BR");

/** Textos de atendimento por perfil. Externo trabalha por visita
 * (pedido do usuario 2026-11-19: "acionamentos/conversaram" nao faz sentido
 * para ele); os demais por ligacao/WhatsApp. Mesmo numero, nome certo. */
const atendimentoTexto = (visita: boolean) =>
  visita
    ? {
        clientes: "Clientes visitados",
        conversou: "encontrado",
        conversaram: "encontrados",
        registros: "Visitas",
        registrosMin: "visitas",
        registrosHint:
          "Total de visitas concluídas no período (realizada, não encontrado ou reagendada)",
      }
    : {
        clientes: "Clientes acionados",
        conversou: "conversou",
        conversaram: "conversaram",
        registros: "Acionamentos",
        registrosMin: "acionamentos",
        registrosHint:
          "Total de registros no período, sem deduplicar por cliente",
      };
const ehExterno = (type: UserType): boolean => type === "collector";

/** Faixas da Carteira Automatica como mini cards (pedido do usuario
 * 2026-11-17: melhor leitura que 1 frase corrida com "·"), lado a lado com o
 * valor/legenda do card via a prop `aside` do SummaryCard. Clique expande as
 * lojas da faixa aqui mesmo, embaixo -- sem modal, pra ficar leve. */
const FaixasAlcance: React.FC<{ regras: CollectorOverdueRange[] }> = ({
  regras,
}) => {
  const [expandidaId, setExpandidaId] = useState<string | null>(null);
  const ordenadas = [...regras].sort((x, y) => x.minDias - y.minDias);
  const expandida = ordenadas.find((r) => r.id === expandidaId) ?? null;

  return (
    <div className="sm:mt-0 mt-2">
      <div
        className="text-[11px] font-semibold text-gray-500 dark:text-dark-text-secondary mb-1.5"
        title="Faixas de dias em atraso que a Atribuição Automática usa para dividir estes clientes entre lojas; clique numa faixa para ver quais lojas ela cobre"
      >
        Faixas de atraso × lojas
      </div>
      <div className="flex flex-wrap gap-2">
        {ordenadas.map((r) => {
          const aberta = r.id === expandidaId;
          const qtdLojas = r.lojas?.length ?? 0;
          return (
            <button
              key={r.id}
              type="button"
              onClick={() =>
                setExpandidaId((cur) => (cur === r.id ? null : r.id))
              }
              className={`px-2.5 py-1.5 rounded-lg border shadow-sm text-left transition-colors ${
                aberta
                  ? "border-blue-400 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/20"
                  : r.ativa
                    ? "border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg-secondary hover:border-blue-300"
                    : "border-amber-300 dark:border-amber-800/40 bg-amber-50 dark:bg-amber-900/10"
              }`}
            >
              <div className="text-[11px] font-bold text-gray-900 dark:text-dark-text whitespace-nowrap">
                {r.minDias}–{r.maxDias ?? "+"} dias
              </div>
              <div className="text-[10px] text-gray-500 dark:text-dark-text-secondary whitespace-nowrap">
                {qtdLojas > 0
                  ? `${qtdLojas} ${qtdLojas === 1 ? "loja" : "lojas"}`
                  : "todas as lojas"}
                {!r.ativa && " · pausada"}
              </div>
            </button>
          );
        })}
      </div>
      {expandida && (
        <div className="mt-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg px-3 py-2 text-xs text-gray-700 dark:text-dark-text-secondary">
          {expandida.lojas && expandida.lojas.length > 0
            ? expandida.lojas.join(" · ")
            : "Todas as lojas"}
          {!expandida.ativa && (
            <span className="ml-2 font-semibold text-amber-600 dark:text-amber-400">
              Faixa pausada
            </span>
          )}
        </div>
      )}
    </div>
  );
};

// Aba controlada pelo ManagerDashboard (25/11): a Inadimplencia abre sem
// montar esta tela (ver CabecalhoResumoGeral).
const CollectorsSummary: React.FC<{
  aba: AbaResumoGeral;
  onAba: (aba: AbaResumoGeral) => void;
  /** Periodo do Resumo, o mesmo em todas as abas (ManagerDashboard). */
  periodo: PeriodoResumo;
}> = ({ aba, onAba: setAba, periodo }) => {
  const {
    users,
    collections,
    scheduledVisits,
    salePayments,
    monthlyGoals,
    collectorOverdueRanges,
    acordoAtivoOverdueMap,
  } = useCollection();

  const today = todayLocalStr();
  const { dateFrom, dateTo } = periodo;

  // Item 66, etapa 3: pagamento que o cliente fez na loja/banco, atribuido ao
  // cobrador (pedido dele ou excecao do gestor), credita no "Recebido no
  // período" e nas metas -- mesma lógica do Caixa Diário/Meu desempenho. Lê
  // a view atribuicoes_pagamento_vigentes (valor_vigente = LEAST(valor_aprovado,
  // valor_recebido atual); some se o ERP desfizer a baixa -- migration
  // 20261117000007). Busca uma vez (gestor vê todas via RLS); não refaz a
  // cada novo período.
  // Guardada no cache de tela (2026-11-18): antes cada entrada na aba
  // comecava sem elas e o Recebido/metas "recalculavam" ao chegar. Agora a
  // volta mostra o guardado na hora; na 1a entrada o Recebido fica em "…"
  // ate chegar (nunca um valor sem o pago na loja).
  type AtribuicaoAprovada = {
    collectorId: string;
    valor: number;
    data: string;
    /** Cliente (para o recorte por loja do Resumo Geral). */
    documento: string;
    /** Venda da parcela (loja do recebido, 01/12). */
    venda: number | null;
  };
  const CHAVE_ATRIBUICOES = "atribuicoesVigentes|todas|doc|venda";
  const [atribuicoesEstado, setAtribuicoesEstado] = useState<
    AtribuicaoAprovada[] | null
  >(() => lerCacheTela<AtribuicaoAprovada[]>(CHAVE_ATRIBUICOES)?.valor ?? null);
  const atribuicoesProntas = atribuicoesEstado !== null;
  const atribuicoesAprovadas = useMemo(
    () => atribuicoesEstado ?? [],
    [atribuicoesEstado],
  );
  useEffect(() => {
    let cancelado = false;
    if (lerCacheTela(CHAVE_ATRIBUICOES)?.fresco) return;
    buscarComCacheTela(CHAVE_ATRIBUICOES, async () => {
      const { data, error } = await supabase
        .from("atribuicoes_pagamento_vigentes")
        .select(
          "solicitado_por_id, valor_vigente, data_pagamento, documento, venda",
        );
      if (error) throw error;
      return (data || [])
        .filter((r) => r.solicitado_por_id && r.data_pagamento)
        .map((r) => ({
          collectorId: r.solicitado_por_id as string,
          valor: Number(r.valor_vigente) || 0,
          data: String(r.data_pagamento).slice(0, 10),
          documento: r.documento ?? "",
          venda: r.venda == null ? null : Number(r.venda),
        }));
    })
      .then((lista) => {
        if (!cancelado) setAtribuicoesEstado(lista);
      })
      .catch((error) => {
        console.error(
          "Erro ao buscar pagamentos atribuídos (pago na loja):",
          error,
        );
        // Como antes: segue sem o pago na loja (nao trava em "…").
        if (!cancelado) setAtribuicoesEstado((v) => v ?? []);
      });
    return () => {
      cancelado = true;
    };
  }, []);
  // Item 145: o que a loja recebeu de clientes da carteira de cada cobrador
  // (dono no inicio do dia do pagamento) sem registro dele -- RPC
  // recebido_loja_por_cobrador, uma linha por cobrador x cliente. Por
  // periodo; guardada no cache de tela como as atribuicoes.
  const chaveSemEle = chaveSemEleDe(dateFrom, dateTo);
  // 17/12: as RPCs do Origem do recebido recusam mais de 400 dias ("Tudo"
  // ou mais de 13 meses). Aqui nao chama: o historico vai ano a ano, depois
  // que o gestor confirma (ver "historico" abaixo).
  const periodoLongo = diasEntreStr(dateFrom, dateTo) > ORIGEM_MAX_DIAS;
  const [semEleEstado, setSemEleEstado] = useState<{
    chave: string;
    linhas: LojaSemCobradorLinha[] | null;
    erro: string | null;
  }>(() => ({
    chave: chaveSemEle,
    linhas: lerCacheTela<LojaSemCobradorLinha[]>(chaveSemEle)?.valor ?? null,
    erro: null,
  }));
  useEffect(() => {
    let cancelado = false;
    const guardado = lerCacheTela<LojaSemCobradorLinha[]>(chaveSemEle);
    setSemEleEstado({ chave: chaveSemEle, linhas: guardado?.valor ?? null, erro: null });
    // So a aba Por cobrador usa (tabela e cards); nas outras nao busca.
    if (aba !== "cobrador" || guardado?.fresco || periodoLongo) return;
    buscarSemEle(dateFrom, dateTo)
      .then((linhas) => {
        if (!cancelado) setSemEleEstado({ chave: chaveSemEle, linhas, erro: null });
      })
      .catch((error) => {
        console.error("Erro ao buscar o recebido na loja sem o cobrador:", error);
        if (!cancelado)
          setSemEleEstado({
            chave: chaveSemEle,
            linhas: null,
            erro: error?.message ?? "erro desconhecido",
          });
      });
    return () => {
      cancelado = true;
    };
  }, [chaveSemEle, dateFrom, dateTo, aba, periodoLongo]);
  const semEleAtual = semEleEstado.chave === chaveSemEle ? semEleEstado : null;
  const semEleMapaPeriodo = useMemo(
    () => (semEleAtual?.linhas ? semElePorCobrador(semEleAtual.linhas) : null),
    [semEleAtual?.linhas],
  );
  // Item 145 (16/12): o que conta para cada cobrador por faixa de atraso do
  // cliente no dia do pagamento (RPC recebido_faixas_por_cobrador). Base do
  // "Passou por ele" (so atrasados) e da expansao.
  const chaveFaixas = chaveFaixasDe(dateFrom, dateTo);
  const [faixasEstado, setFaixasEstado] = useState<{
    chave: string;
    linhas: LinhaFaixa[] | null;
  }>(() => ({
    chave: chaveFaixas,
    linhas: lerCacheTela<LinhaFaixa[]>(chaveFaixas)?.valor ?? null,
  }));
  useEffect(() => {
    let cancelado = false;
    const guardado = lerCacheTela<LinhaFaixa[]>(chaveFaixas);
    setFaixasEstado({ chave: chaveFaixas, linhas: guardado?.valor ?? null });
    if (aba !== "cobrador" || guardado?.fresco || periodoLongo) return;
    buscarFaixas(dateFrom, dateTo)
      .then((linhas) => {
        if (!cancelado) setFaixasEstado({ chave: chaveFaixas, linhas });
      })
      .catch((error) => {
        console.error("Erro ao buscar o recebido por faixa:", error);
        // Sem as faixas o "Passou por ele" fica em "—" (nunca um % errado).
        if (!cancelado) setFaixasEstado({ chave: chaveFaixas, linhas: [] });
      });
    return () => {
      cancelado = true;
    };
  }, [chaveFaixas, dateFrom, dateTo, aba, periodoLongo]);
  const faixasLinhas =
    faixasEstado.chave === chaveFaixas ? faixasEstado.linhas : null;
  const contaFaixasMapaPeriodo = useMemo(
    () => (faixasLinhas ? contaPorFaixa(faixasLinhas) : null),
    [faixasLinhas],
  );

  /** Valor do "sem ele" de um cobrador para o card Desempenho (null =
   * carregando/erro: a linha some, nunca mostra a conta antiga). */
  const semEleDe = (id: string): number | null =>
    semEleMapa ? (semEleMapa.get(id)?.valor ?? 0) : null;

  // Pedidos de "Cliente pagou na loja" aguardando o gestor, por cobrador
  // (pagamento no periodo). So para a etiqueta da tabela; nao somam.
  const [aguardandoAtrib, setAguardandoAtrib] = useState<
    { collectorId: string; valor: number; data: string }[]
  >([]);
  const precisaAguardando = aba === "cobrador";
  useEffect(() => {
    if (!precisaAguardando) return;
    let cancelado = false;
    supabase
      .from("atribuicoes_pagamento")
      .select("solicitado_por_id, valor, data_pagamento")
      .is("decisao", null)
      .is("desfeita_em", null)
      .then(({ data, error }) => {
        if (error) {
          console.error("Erro ao buscar pedidos de pago na loja:", error);
          return;
        }
        if (cancelado) return;
        setAguardandoAtrib(
          (data || [])
            .filter((r) => r.solicitado_por_id && r.data_pagamento)
            .map((r) => ({
              collectorId: r.solicitado_por_id as string,
              valor: Number(r.valor) || 0,
              data: String(r.data_pagamento).slice(0, 10),
            })),
        );
      });
    return () => {
      cancelado = true;
    };
  }, [precisaAguardando]);

  /** Recebido em "…" ate o pago na loja chegar (1a entrada na aba). */
  // Recebido so aparece com as duas buscas prontas (pago na loja e acordo).
  const fmtRecebido = (v: number): string =>
    atribuicoesProntas && acordoPagosProntos ? formatCurrency(v, false) : "…";
  const [expandedReincidente, setExpandedReincidente] = useState<string | null>(
    null,
  );
  // Agendamento em massa de contato (ligação/WhatsApp) pro gestor, sem
  // precisar logar como o cobrador -- ver ContactScheduler.
  const [scheduleContactCollectorId, setScheduleContactCollectorId] = useState<
    string | null
  >(null);
  // Modal do cobrador (Historico, Pendencias, Carteira) -- veio da antiga
  // tela Desempenho, que saiu do menu (reuniao 16/11, item 4).
  const [detalheCobradorId, setDetalheCobradorId] = useState<string | null>(
    null,
  );
  // Cobrador externo agenda VISITA presencial (VisitScheduler, o mesmo do
  // "Nova Visita" do Acompanhamento); carteira agenda CONTATO
  // (ContactScheduler). Cada tipo so ve o botao do seu canal -- abrir o
  // VisitScheduler para interno criaria visita presencial por engano.
  const [scheduleVisitCollectorId, setScheduleVisitCollectorId] = useState<
    string | null
  >(null);
  // Modo de visualizacao das abas Por cobrador e Por loja (25/11: o gestor
  // escolhe Tabela ou Cards numa chave; antes o detalhe abria clicando na
  // linha). Padrao Tabela, melhor para comparar; a escolha fica salva.
  const [modo, setModo] = useState<Modo>(() =>
    localStorage.getItem("resumoGeralModo") === "cards" ? "cards" : "table",
  );
  useEffect(() => {
    localStorage.setItem("resumoGeralModo", modo);
  }, [modo]);
  // Item 145: terceira opcao so do Por cobrador ("Origem do recebido"),
  // salva a parte para nao vazar para o Por loja.
  const [verOrigem, setVerOrigem] = useState<boolean>(
    () => localStorage.getItem("resumoCobradorOrigem") === "1",
  );
  useEffect(() => {
    localStorage.setItem("resumoCobradorOrigem", verOrigem ? "1" : "0");
  }, [verOrigem]);
  // 17/12: "Recebido na faixa dele" (RPC recebido_na_faixa_por_cobrador):
  // tudo o que entrou na faixa do cobrador, de qualquer cliente. So a tabela
  // Origem do recebido usa; a faixa pode ser a de hoje ou a do dia.
  const [modoFaixa, setModoFaixa] = useState<ModoFaixa>("hoje");
  const chaveNaFaixa = chaveNaFaixaDe(dateFrom, dateTo, modoFaixa);
  const [naFaixaEstado, setNaFaixaEstado] = useState<{
    chave: string;
    mapa: Map<string, RecebidoNaFaixa> | null;
    erro: string | null;
  }>({ chave: "", mapa: null, erro: null });
  useEffect(() => {
    if (aba !== "cobrador" || !verOrigem || periodoLongo) return;
    let cancelado = false;
    const paraMapa = (linhas: [string, RecebidoNaFaixa][]) => new Map(linhas);
    const guardado =
      lerCacheTela<[string, RecebidoNaFaixa][]>(chaveNaFaixa);
    setNaFaixaEstado({
      chave: chaveNaFaixa,
      mapa: guardado?.valor ? paraMapa(guardado.valor) : null,
      erro: null,
    });
    if (guardado?.fresco) return;
    buscarNaFaixa(dateFrom, dateTo, modoFaixa)
      .then((linhas) => {
        if (!cancelado)
          setNaFaixaEstado({
            chave: chaveNaFaixa,
            mapa: paraMapa(linhas),
            erro: null,
          });
      })
      .catch((error) => {
        console.error("Erro ao buscar o recebido na faixa:", error);
        if (!cancelado)
          setNaFaixaEstado({
            chave: chaveNaFaixa,
            mapa: null,
            erro: error?.message ?? "erro desconhecido",
          });
      });
    return () => {
      cancelado = true;
    };
  }, [chaveNaFaixa, dateFrom, dateTo, modoFaixa, aba, verOrigem, periodoLongo]);
  const naFaixaAtual =
    naFaixaEstado.chave === chaveNaFaixa ? naFaixaEstado : null;

  // 17/12: "Tudo" ou mais de 13 meses. As RPCs aceitam ate 400 dias, entao o
  // historico e consultado ano a ano (services/origemRecebido), so depois
  // que o gestor confirma (pode levar uns segundos). A decisao vale para o
  // periodo; mudar a faixa (hoje/dia) com o periodo ja confirmado busca
  // direto. Os anos ja consultados ficam no cache de tela.
  const chavePeriodoLongo = `${dateFrom}|${dateTo}`;
  const [decisaoHistorico, setDecisaoHistorico] = useState<
    Record<string, "sim" | "nao">
  >({});
  const decisaoAtual = decisaoHistorico[chavePeriodoLongo];
  const decidirHistorico = (d: "sim" | "nao") =>
    setDecisaoHistorico((prev) => ({ ...prev, [chavePeriodoLongo]: d }));
  const [tentativaHistorico, setTentativaHistorico] = useState(0);
  const chaveHistorico = `${chavePeriodoLongo}|${modoFaixa}`;
  const [historico, setHistorico] = useState<{
    chave: string;
    status: "carregando" | "pronto" | "erro" | "vazio";
    feitos: number;
    total: number;
    anoAtual: number | null;
    de: string | null;
    dados: HistoricoOrigem | null;
    erro: string | null;
  } | null>(null);
  const buscarHistoricoAgora =
    periodoLongo && aba === "cobrador" && verOrigem && decisaoAtual === "sim";
  useEffect(() => {
    if (!buscarHistoricoAgora) return;
    let cancelado = false;
    const base = {
      chave: chaveHistorico,
      feitos: 0,
      total: 0,
      anoAtual: null,
      de: null,
      dados: null,
      erro: null,
    };
    setHistorico({ ...base, status: "carregando" });
    (async () => {
      const periodo = await periodoDoHistorico(dateFrom, dateTo);
      if (cancelado) return;
      if (!periodo) {
        setHistorico({ ...base, status: "vazio" });
        return;
      }
      const pedacos = pedacosPorAno(periodo.de, periodo.ate);
      const dados = await buscarHistoricoPorAno(
        pedacos,
        modoFaixa,
        (feitos, atual) => {
          if (!cancelado)
            setHistorico({
              ...base,
              status: "carregando",
              feitos,
              total: pedacos.length,
              anoAtual: atual?.ano ?? null,
              de: periodo.de,
            });
        },
        () => cancelado,
      );
      if (cancelado || !dados) return;
      setHistorico({
        ...base,
        status: "pronto",
        feitos: pedacos.length,
        total: pedacos.length,
        de: periodo.de,
        dados,
      });
    })().catch((error) => {
      console.error("Erro ao buscar o histórico do recebido:", error);
      if (!cancelado)
        setHistorico((h) => ({
          ...(h ?? base),
          chave: chaveHistorico,
          status: "erro",
          dados: null,
          erro: error?.message ?? "erro desconhecido",
        }));
    });
    return () => {
      cancelado = true;
    };
  }, [
    buscarHistoricoAgora,
    chaveHistorico,
    dateFrom,
    dateTo,
    modoFaixa,
    tentativaHistorico,
  ]);
  const historicoAtual =
    periodoLongo && historico?.chave === chaveHistorico ? historico : null;
  const historicoDados =
    historicoAtual?.status === "pronto" ? historicoAtual.dados : null;
  // Daqui para baixo, o periodo normal ou o historico juntado.
  const semEleMapa = periodoLongo
    ? (historicoDados?.semEle ?? null)
    : semEleMapaPeriodo;
  const contaFaixasHistorico = useMemo(
    () => (historicoDados ? contaPorFaixa(historicoDados.faixas) : null),
    [historicoDados],
  );
  const contaFaixasMapa = periodoLongo
    ? contaFaixasHistorico
    : contaFaixasMapaPeriodo;
  const nomePorIdOrigem = useMemo(
    () => new Map(users.map((u) => [u.id, u.name])),
    [users],
  );
  // "Visao geral" e sempre colapsavel, em qualquer contexto (1 cobrador ou
  // vários) — o botao no cabecalho funciona igual nos dois casos. Só o
  // VALOR PADRAO muda: comeca fechada quando sobra 1 só (ver efeito abaixo,
  // apos `rows`), porque af os totais seriam identicos ao card/linha unica.
  const [overviewOpen, setOverviewOpen] = useState(true);
  // Conjunto dos EXCLUIDOS (nao dos selecionados). Vazio = nada excluido =
  // todos aparecem; cheio (todo allCollectors) = todos excluidos = nenhum
  // aparece. Essa inversao deixa representar os 3 estados (todos/parcial/
  // nenhum) sem ambiguidade — com "selecionados" o conjunto vazio nao
  // consegue distinguir "todos" de "nenhum".
  const [excludedCollectorIds, setExcludedCollectorIds] = useState<Set<string>>(
    new Set(),
  );
  // Ordenacao (clicavel no titulo da coluna, tabela e cards compartilham).
  // Padrao: pior situacao primeiro, igual ao comportamento anterior fixo.
  const [sortKey, setSortKey] = useState<SortKey>("valorCarteira");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      // Nome comeca de A->Z (asc) por ser o mais intuitivo pra texto; os
      // demais comecam do maior valor (desc, "pior"/"mais" primeiro).
      setSortDir(key === "name" ? "asc" : "desc");
    }
  };

  const inPeriod = (dateStr: string | undefined | null): boolean =>
    !!dateStr && dateStr >= dateFrom && dateStr <= dateTo;

  // Atendimentos do periodo (collection_attempts). O CollectionContext nao
  // carrega essa tabela, entao a tela busca sozinha a cada troca de periodo.
  // Sem isto, a coluna "Realizadas" (scheduled_visits) era o unico sinal de
  // trabalho do cobrador de carteira -- e ela so conta contato que estava
  // agendado, o que quase nunca acontece na Fila de Cobranca.
  const { acionados } = useClientesAcionados(dateFrom, dateTo);
  // Agendados (03/12): total em aberto (agora) + o periodo do filtro, no
  // card Clientes.
  const { agenda } = useAgendaPeriodo(dateFrom, dateTo);
  const { atendimentos, erro: atendimentosErro } = useAtendimentosPeriodo(
    dateFrom,
    dateTo,
  );
  // Capacidade de atendimento (filters/capacidade): janela propria, fora do
  // filtro de periodo da tela -- padrao 30 dias para tras.
  const [janelaCap, setJanelaCap] = useState<JanelaCapacidade>(
    JANELA_CAPACIDADE_PADRAO,
  );
  const [intervaloCap, setIntervaloCap] = useState(() => ({
    de: addDiasStr(todayLocalStr(), -29),
    ate: todayLocalStr(),
  }));
  const cap = intervaloDaJanela(janelaCap, today, intervaloCap);
  const rotuloCap =
    janelaCap === "intervalo"
      ? `${cap.de.slice(8, 10)}/${cap.de.slice(5, 7)} a ${cap.ate.slice(8, 10)}/${cap.ate.slice(5, 7)}`
      : (JANELAS_CAPACIDADE.find((j) => j.key === janelaCap)?.label ?? "");
  const { atendimentos: atendCap, erro: atendCapErro } =
    useAtendimentosPeriodo(cap.de, cap.ate);

  // Pagamentos de parcela de acordo (acordo_pagamentos). Nao vem de
  // salePayments: registrar_pagamento_acordo grava so em acordo_pagamentos
  // (ver "Recuperacao do Mes" no CollectorDashboard). Entram no Desempenho e
  // na meta desta tela, como ja entravam no Meu desempenho (2026-11-19).
  // Sem duplicidade: (a) nao ha sale_payment para o mesmo dinheiro; (b) a
  // parcela da SSOtica paga na loja vira acordo_pagamentos UMA vez (espelho
  // da importacao, recebido_espelhado); (c) o titulo do acordo pago no ERP
  // nao pode virar "pago na loja" (atribuicao_bloqueio_parcela, migration
  // 20261119000001). Estorno e linha negativa: a soma ja desconta.
  // Busca periodo + mes atual (meta e sempre do mes) e guarda o intervalo:
  // ao trocar de periodo o valor so aparece quando a busca NOVA chega (mesmo
  // cuidado do Meu desempenho, achado 2026-11-18).
  // Mes da meta (01/12): o mes do "Ate" do filtro, no maximo o mes atual --
  // antes era sempre o mes atual, e com o filtro em novembro o card
  // mostrava o recebido de novembro e a meta de dezembro lado a lado.
  const diaMeta = dateTo && dateTo < today ? dateTo : today;
  const mesMeta = diaMeta.slice(0, 7);
  // Metas contra o atraso (item 117, etapa 3): numeros do mes da meta e a
  // referencia da equipe no mes anterior. So na aba Por cobrador.
  const metasAtraso = useMetasCobranca(mesMeta, null, 0, aba === "cobrador");
  const metasAtrasoRef = useMetasCobranca(
    mesAnteriorDe(mesMeta),
    null,
    0,
    aba === "cobrador",
  );
  const equipeRefMetas = useMemo(
    () =>
      metasAtrasoRef.dados ? numerosDe(metasAtrasoRef.dados, null) : null,
    [metasAtrasoRef.dados],
  );
  const buscaAcordoDe = [dateFrom, inicioDoMes(diaMeta), inicioDoMes(today)]
    .filter(Boolean)
    .sort()[0];
  const buscaAcordoAte = dateTo > fimDoMes(today) ? dateTo : fimDoMes(today);
  type LinhaAcordoPago = {
    collectorId: string;
    valor: number;
    data: string;
    documento: string;
  };
  const periodoAtual = `${buscaAcordoDe}|${buscaAcordoAte}`;
  // Cache de tela (26/11): era a unica busca do Resumo sem cache -- cada
  // volta a pagina refazia a consulta paginada e o Recebido/meta ficavam em
  // "…" ate chegar. Agora a volta mostra o guardado na hora.
  const chaveAcordoPagos = `acordoPagos|${periodoAtual}`;
  const [acordoPagos, setAcordoPagos] = useState<{
    periodo: string;
    linhas: LinhaAcordoPago[];
  } | null>(() => {
    const c = lerCacheTela<LinhaAcordoPago[]>(chaveAcordoPagos);
    return c ? { periodo: periodoAtual, linhas: c.valor } : null;
  });
  useEffect(() => {
    let cancelado = false;
    const periodo = periodoAtual;
    const cache = lerCacheTela<LinhaAcordoPago[]>(chaveAcordoPagos);
    if (cache) {
      setAcordoPagos({ periodo, linhas: cache.valor });
      if (cache.fresco) return;
    }
    buscarComCacheTela(chaveAcordoPagos, async () => {
      const brutas = await fetchAllRows<{
        collector_id: string | null;
        valor_pago: number | string;
        data_pagamento: string;
        acordo_parcelas: {
          acordos: { client_document: string } | null;
        } | null;
      }>(
        (de, ate) =>
          supabase
            .from("acordo_pagamentos")
            .select(
              "collector_id, valor_pago, data_pagamento, acordo_parcelas(acordos(client_document))",
            )
            .gte("data_pagamento", buscaAcordoDe)
            .lte("data_pagamento", buscaAcordoAte)
            .order("id")
            .range(de, ate),
      );
      // data_pagamento e sempre YYYY-MM-DD (coluna date).
      return brutas
        .filter((l) => !!l.collector_id)
        .map((l) => ({
          collectorId: l.collector_id as string,
          valor: Number(l.valor_pago || 0),
          data: l.data_pagamento,
          documento: l.acordo_parcelas?.acordos?.client_document ?? "",
        }));
    })
      .then((linhas) => {
        if (!cancelado) setAcordoPagos({ periodo, linhas });
      })
      .catch((err) => {
        console.error("Erro ao buscar pagamentos de acordo:", err);
        if (!cancelado && !cache) setAcordoPagos({ periodo, linhas: [] });
      });
    return () => {
      cancelado = true;
    };
    // `chaveAcordoPagos` ja carrega o periodo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveAcordoPagos]);
  const acordoPagosProntos = acordoPagos?.periodo === periodoAtual;
  /** Recebido em acordo por cobrador no intervalo [de, ate]. */
  const acordoRecebido = (
    collectorId: string,
    de: string,
    ate: string,
  ): number =>
    (acordoPagosProntos ? acordoPagos!.linhas : []).reduce(
      (sum, l) =>
        l.collectorId === collectorId && l.data >= de && l.data <= ate
          ? sum + l.valor
          : sum,
      0,
    );

  // Carteira automatica (item 55): clientes que sairam da faixa do cobrador
  // sem acao dele, no periodo. Numero no card/linha do cobrador (de
  // useCarteiraMovimentacao, agregado no banco pra todo mundo de uma vez);
  // o clique abre a lista detalhada de UM cobrador so (useSaidasSemAcao com
  // cobradorId -- nao busca nada enquanto nenhum modal esta aberto), onde o
  // gestor pode devolver os clientes ao cobrador.
  const [saidasCobradorId, setSaidasCobradorId] = useState<string | null>(null);
  const saidasCobrador = saidasCobradorId
    ? (users.find((u) => u.id === saidasCobradorId) ?? null)
    : null;
  const {
    porCobrador: saidasPorCobrador,
    recarregar: recarregarSaidasDetalhe,
  } = useSaidasSemAcao(dateFrom, dateTo, saidasCobradorId);
  const [movVersao, setMovVersao] = useState(0);
  const { movimentacao: movCarteira, carregando: movCarregando } =
    useCarteiraMovimentacao(dateFrom, dateTo, movVersao);
  const qtdSaidas = (id: string) => movCarteira.get(id)?.saidasSemAcao ?? 0;
  // "…" pulsando enquanto busca -- sem isso, "0" durante a busca parecia
  // "ninguem saiu sem ação" (pedido do usuario 2026-11-18: filtro "Tudo"
  // demora, e sem indicacao de carregamento parecia travado).
  const qtdSaidasValor = (id: string): string =>
    movCarregando ? "…" : fmtNum(qtdSaidas(id));
  // Devolver um cliente muda tanto a lista detalhada quanto os numeros
  // agregados (o historico ganha um evento novo de atribuicao).
  const recarregarSaidas = () => {
    recarregarSaidasDetalhe();
    setMovVersao((v) => v + 1);
  };

  const lastVisitStatus = useMemo(
    () => lastVisitStatusByClient(scheduledVisits),
    [scheduledVisits],
  );

  // Loja de um recebimento (01/12): a da venda paga; sem venda (Cedrus,
  // acordo), a loja onde o cliente comprou -- ou "Várias lojas" se comprou
  // em mais de uma. sale_payments.store_name vem sempre vazio.
  const lojaDoRecebido = useMemo(() => {
    const porVenda = new Map<string, string>();
    const porCliente = new Map<string, Set<string>>();
    collections.forEach((c) => {
      const loja = c.nome_da_loja?.trim();
      if (!loja || !c.documento) return;
      if (c.venda_n != null) porVenda.set(`${c.documento}|${c.venda_n}`, loja);
      const s = porCliente.get(c.documento);
      if (s) s.add(loja);
      else porCliente.set(c.documento, new Set([loja]));
    });
    return (documento: string, venda: number | null | undefined): string => {
      const daVenda =
        venda != null ? porVenda.get(`${documento}|${venda}`) : undefined;
      if (daVenda) return daVenda;
      const lojas = porCliente.get(documento);
      if (!lojas || lojas.size === 0) return "Sem loja";
      return lojas.size === 1 ? Array.from(lojas)[0] : "Várias lojas";
    };
  }, [collections]);

  const allCollectors = useMemo(
    () => users.filter((u) => isCollectorType(u.type) && u.active !== false),
    [users],
  );

  // Pagamentos que ja foram estornados (o estorno aponta para o original):
  // o cliente nao conta como "pagou no periodo".
  const estornados = useMemo(
    () => idsComEstorno(salePayments),
    [salePayments],
  );

  const rows = useMemo<CollectorRow[]>(() => {
    const collectors = allCollectors.filter(
      (c) => !excludedCollectorIds.has(c.id),
    );

    return collectors
      .map((collector) => {
        const myCollections = collections.filter(
          (c) => c.user_id === collector.id,
        );
        // Numero oficial: foto de 12 meses no ultimo dia do periodo (26/11).
        const inad = inadimplenciaFotoEm(
          myCollections,
          dateTo && dateTo < today ? dateTo : today,
        );

        const clientesCarteiraSet = new Set<string>();
        const clientesDevendoSet = new Set<string>();
        // Cliente com pelo menos 1 titulo vencido (dentro do periodo) entra
        // so aqui, nao soma nos dois grupos do card "Numero de clientes".
        const clientesVencidosSet = new Set<string>();
        let valorCarteira = 0;
        let vencidaQtd = 0;
        let vencidaValor = 0;
        let previstaQtd = 0;
        let previstaValor = 0;
        let aReceberQtd = 0;
        let aReceberValor = 0;

        myCollections.forEach((c) => {
          if (c.documento && hasInstallmentBalance(c))
            clientesDevendoSet.add(c.documento);
          // Saldo, vencida e "vence no periodo": mesma regra do card Valores
          // da Atribuicao de Cobradores (filters/clientStatus).
          const parcela = parcelaNoPeriodo(c, dateFrom, dateTo);
          if (!parcela) return;
          const { saldo, noPeriodo, vencida } = parcela;

          if (vencida) {
            // Pedido do usuario (2026-11-17): a coluna/card "Carteira" passa a
            // ser influenciada pelo período -- só entra o que vence dentro
            // do período escolhido. Vencida fora do período não soma em
            // nenhum total desta tela (fica só na "Carteira completa").
            if (noPeriodo) {
              vencidaQtd++;
              vencidaValor += saldo;
              if (c.documento) clientesVencidosSet.add(c.documento);
            }
          } else if (noPeriodo) {
            previstaQtd++;
            previstaValor += saldo;
          } else {
            aReceberQtd++;
            aReceberValor += saldo;
          }

          if (noPeriodo) {
            if (c.documento) clientesCarteiraSet.add(c.documento);
            valorCarteira += saldo;
          }
        });

        // Recebido por origem e por loja (01/12). A soma das tres origens e
        // o mesmo recebidoPeriodo de antes.
        const recebidoOrigem = origemVazia();
        const recebidoPorLoja = new Map<string, RecebidoOrigem>();
        const somar = (
          campo: "direto" | "naLoja" | "acordo",
          documento: string,
          venda: number | null | undefined,
          valor: number,
        ) => {
          const conta = valor > 0 ? 1 : 0;
          recebidoOrigem[campo] += valor;
          recebidoOrigem.qtd += conta;
          const loja = lojaDoRecebido(documento, venda);
          const o = recebidoPorLoja.get(loja) ?? origemVazia();
          o[campo] += valor;
          o.qtd += conta;
          recebidoPorLoja.set(loja, o);
        };
        salePayments.forEach((p) => {
          if (p.collectorId !== collector.id || !inPeriod(p.paymentDate)) {
            return;
          }
          somar(
            "direto",
            p.clientDocument,
            p.saleNumber,
            valorRecebidoTotal(p),
          );
        });
        atribuicoesAprovadas.forEach((a) => {
          if (a.collectorId !== collector.id || !inPeriod(a.data)) return;
          somar("naLoja", a.documento, a.venda, a.valor);
        });
        (acordoPagosProntos ? acordoPagos!.linhas : []).forEach((l) => {
          if (
            l.collectorId !== collector.id ||
            l.data < dateFrom ||
            l.data > dateTo
          ) {
            return;
          }
          somar("acordo", l.documento, null, l.valor);
        });
        const recebidoPeriodo =
          recebidoOrigem.direto + recebidoOrigem.naLoja + recebidoOrigem.acordo;

        const myVisits = scheduledVisits.filter(
          (v) => v.collectorId === collector.id,
        );

        // Em atraso: situacao atual (visita aberta com data ja passada), nao
        // filtra por periodo — e um alerta de "agora", nao do intervalo.
        const emAtrasoVisitas = myVisits.filter((v) =>
          isVisitOverdue(v),
        ).length;

        const semAgendamentoClientes = Array.from(clientesCarteiraSet).filter(
          (doc) => lastVisitStatus.get(doc) !== "agendada",
        ).length;

        let agendadasQtd = 0;
        let agendadasValor = 0;
        let realizadasQtd = 0;
        let reagendadasQtd = 0;
        let reagendadasValor = 0;
        let naoEncontradoQtd = 0;
        let naoEncontradoValor = 0;
        const remarcacoesPorCliente = new Map<
          string,
          { name: string; count: number }
        >();

        myVisits.forEach((v) => {
          if (!inPeriod(visitEffectiveDate(v))) return;
          const titleValue = Number(v.totalPendingValue || 0);
          if (v.status === "agendada" && !isVisitOverdue(v)) {
            agendadasQtd++;
            agendadasValor += titleValue;
          }
          if (v.status === "realizada") realizadasQtd++;
          if (v.status === "nao_encontrado") {
            naoEncontradoQtd++;
            naoEncontradoValor += titleValue;
          }
          // Reorganizacao do gestor (Agendar pelo Roteiro) nao e remarcacao
          // do cobrador.
          if (v.status === "reagendada" && v.rescheduleReason !== REASON_REORGANIZACAO_ROTEIRO) {
            reagendadasQtd++;
            reagendadasValor += titleValue;
            if (v.clientDocument) {
              const atual = remarcacoesPorCliente.get(v.clientDocument);
              remarcacoesPorCliente.set(v.clientDocument, {
                name: atual?.name || v.clientName || v.clientDocument,
                count: (atual?.count ?? 0) + 1,
              });
            }
          }
        });

        const atend = atendimentos?.get(collector.id);

        const pagosDocs = new Set<string>();
        salePayments.forEach((p) => {
          if (
            p.collectorId === collector.id &&
            inPeriod(p.paymentDate) &&
            !p.estornoDe &&
            !estornados.has(p.id) &&
            valorRecebidoTotal(p) > 0 &&
            p.clientDocument
          ) {
            pagosDocs.add(p.clientDocument);
          }
        });
        const resumo = resumoEmpresa({
          collections: myCollections,
          scheduledVisits,
          acordoAtivoParcelas: acordoAtivoOverdueMap,
          dateFrom,
          dateTo,
          today,
          acionados: acionados
            ? (acionados.get(collector.id) ?? new Set())
            : null,
          registradosCobrador: pagosDocs,
        });

        const reincidentes: ReincidenteCliente[] = Array.from(
          remarcacoesPorCliente.entries(),
        )
          .filter(([, v]) => v.count >= REMARCACOES_REINCIDENTE)
          .map(([document, v]) => ({ document, name: v.name, count: v.count }))
          .sort((a, b) => b.count - a.count);

        return {
          id: collector.id,
          name: collector.name,
          type: collector.type,
          clientesCarteira: clientesCarteiraSet.size,
          clientesDevendo: clientesDevendoSet.size,
          clientesComAtraso: clientesVencidosSet.size,
          valorCarteira,
          vencidaQtd,
          vencidaValor,
          inadVenceu: inad.venceu,
          inadNaoPago: inad.naoPago,
          emAtrasoVisitas,
          semAgendamentoClientes,
          previstaQtd,
          previstaValor,
          aReceberQtd,
          aReceberValor,
          recebidoPeriodo,
          // Para o externo estes numeros vem das VISITAS (atendimentos_periodo
          // conta visita presencial concluida; "realizada" = conversou) e a
          // tela os chama de visitados/encontrados/visitas (atendimentoTexto).
          clientesAtendidos: atend?.clientes ?? 0,
          clientesConversaram: atend?.conversaram ?? 0,
          acionamentosQtd: atend?.tentativas ?? 0,
          agendadasQtd,
          agendadasValor,
          realizadasQtd,
          reagendadasQtd,
          reagendadasValor,
          naoEncontradoQtd,
          naoEncontradoValor,
          reincidentes,
          resumo,
          pagosDocs,
          recebidoOrigem,
          recebidoPorLoja,
        };
      })
      .sort((a, b) => {
        const va = SORT_GETTERS[sortKey](a);
        const vb = SORT_GETTERS[sortKey](b);
        const cmp =
          typeof va === "string" || typeof vb === "string"
            ? String(va).localeCompare(String(vb), "pt-BR")
            : va - vb;
        return sortDir === "asc" ? cmp : -cmp;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    allCollectors,
    excludedCollectorIds,
    collections,
    scheduledVisits,
    salePayments,
    atribuicoesAprovadas,
    atendimentos,
    lastVisitStatus,
    dateFrom,
    dateTo,
    today,
    sortKey,
    sortDir,
    acordoPagos,
    acordoPagosProntos,
    acordoAtivoOverdueMap,
    estornados,
    acionados,
    lojaDoRecebido,
  ]);

  // Soma das origens/lojas dos cobradores visiveis (Visao geral).
  const recebidoGeral = useMemo(() => {
    const origem = origemVazia();
    const porLoja = new Map<string, RecebidoOrigem>();
    const juntar = (a: RecebidoOrigem, b: RecebidoOrigem) => {
      a.direto += b.direto;
      a.naLoja += b.naLoja;
      a.acordo += b.acordo;
      a.qtd += b.qtd;
    };
    rows.forEach((r) => {
      juntar(origem, r.recebidoOrigem);
      r.recebidoPorLoja.forEach((o, loja) => {
        const atual = porLoja.get(loja) ?? origemVazia();
        juntar(atual, o);
        porLoja.set(loja, atual);
      });
    });
    return { origem, porLoja };
  }, [rows]);
  // Item 145: linhas da tabela "Origem do recebido" (mesmas somas do card
  // Desempenho + pedidos de pago na loja aguardando, no periodo).
  const linhasOrigem = useMemo<OrigemCobradorLinha[]>(
    () =>
      rows.map((r) => {
        const aguardando = { qtd: 0, valor: 0 };
        aguardandoAtrib.forEach((a) => {
          if (a.collectorId === r.id && a.data >= dateFrom && a.data <= dateTo) {
            aguardando.qtd++;
            aguardando.valor += a.valor;
          }
        });
        return {
          id: r.id,
          name: r.name,
          type: r.type,
          direto: r.recebidoOrigem.direto,
          acordo: r.recebidoOrigem.acordo,
          atribuido: r.recebidoOrigem.naLoja,
          aguardando,
        };
      }),
    [rows, aguardandoAtrib, dateFrom, dateTo],
  );
  // "Sem ele" da equipe = soma dos cobradores da lista.
  const semEleEquipe = useMemo(
    () =>
      semEleMapa
        ? rows.reduce((s, r) => s + (semEleMapa.get(r.id)?.valor ?? 0), 0)
        : null,
    [rows, semEleMapa],
  );

  // Janela "Recebido por loja": id do cobrador ou "todos" (Visao geral).
  const [porLojaAlvo, setPorLojaAlvo] = useState<string | null>(null);
  // Clientes do recebido (22/12): cobrador ou "todos". Os lancamentos sao os
  // mesmos que `rows` soma em recebidoOrigem.
  const [clientesAlvo, setClientesAlvo] = useState<string | null>(null);
  const clientesDoAlvo = useMemo(() => {
    if (!clientesAlvo) return [];
    const ids = new Set(
      clientesAlvo === "todos" ? rows.map((r) => r.id) : [clientesAlvo],
    );
    const vale = (id: string, dia: string) =>
      ids.has(id) && !!dia && dia >= dateFrom && dia <= dateTo;
    const l: LancamentoCobrador[] = [];
    salePayments.forEach((p) => {
      if (!vale(p.collectorId, p.paymentDate)) return;
      l.push({
        documento: p.clientDocument,
        collectorId: p.collectorId,
        dia: p.paymentDate.slice(0, 10),
        valor: valorRecebidoTotal(p),
        loja: lojaDoRecebido(p.clientDocument, p.saleNumber),
        origem: "ele mesmo",
        nome: p.clientName,
      });
    });
    atribuicoesAprovadas.forEach((a) => {
      if (!vale(a.collectorId, a.data)) return;
      l.push({
        documento: a.documento,
        collectorId: a.collectorId,
        dia: a.data.slice(0, 10),
        valor: a.valor,
        loja: lojaDoRecebido(a.documento, a.venda),
        origem: "pago na loja",
      });
    });
    (acordoPagosProntos ? acordoPagos!.linhas : []).forEach((x) => {
      if (!vale(x.collectorId, x.data)) return;
      l.push({
        documento: x.documento,
        collectorId: x.collectorId,
        dia: x.data,
        valor: x.valor,
        loja: lojaDoRecebido(x.documento, null),
        origem: "acordo",
      });
    });
    const nomes = new Map<string, string>();
    collections.forEach((c) => {
      if (c.documento && c.cliente) nomes.set(c.documento, c.cliente);
    });
    return clientesDosLancamentos(l, nomes);
  }, [
    clientesAlvo,
    rows,
    salePayments,
    atribuicoesAprovadas,
    acordoPagos,
    acordoPagosProntos,
    collections,
    lojaDoRecebido,
    dateFrom,
    dateTo,
  ]);

  // Secao dos cobradores somada: a MESMA conta do painel Empresa sobre os
  // titulos dos cobradores marcados (cliente com 2 cobradores conta 1 vez).
  const resumoCobradores = useMemo(() => {
    const ids = new Set(rows.map((r) => r.id));
    const registrados = new Set<string>();
    rows.forEach((r) => r.pagosDocs.forEach((d) => registrados.add(d)));
    let acionadosSel: Set<string> | null = null;
    if (acionados) {
      acionadosSel = new Set<string>();
      rows.forEach((r) =>
        acionados.get(r.id)?.forEach((d) => acionadosSel!.add(d)),
      );
    }
    return resumoEmpresa({
      collections: collections.filter((c) => !!c.user_id && ids.has(c.user_id)),
      scheduledVisits,
      acordoAtivoParcelas: acordoAtivoOverdueMap,
      dateFrom,
      dateTo,
      today,
      acionados: acionadosSel,
      registradosCobrador: registrados,
    });
  }, [
    rows,
    collections,
    scheduledVisits,
    acordoAtivoOverdueMap,
    dateFrom,
    dateTo,
    today,
    acionados,
  ]);

  // Fim da tabela Por cobrador (07/12): linha "Sem cobrador" e linha Total.
  // Sem cobrador = cliente sem nenhuma parcela com saldo na carteira de
  // alguem (a mesma regra do "atraso sem cobrador" do resumoEmpresa); entram
  // as parcelas dele que nao tem cobrador. Total = cobradores da lista + sem
  // cobrador numa conta so (cliente com 2 cobradores conta 1 vez). So calcula
  // com a tabela aberta; a chave dos ids evita refazer ao reordenar.
  const tabelaCobradoresAberta = aba === "cobrador" && modo === "table";
  const idsLinhas = useMemo(
    () =>
      rows
        .map((r) => r.id)
        .sort()
        .join(","),
    [rows],
  );
  const rodapeCobradores = useMemo(() => {
    if (!tabelaCobradoresAberta) return null;
    const ids = new Set(idsLinhas ? idsLinhas.split(",") : []);
    const comCobrador = new Set<string>();
    collections.forEach((c) => {
      if (c.user_id && c.documento && hasInstallmentBalance(c)) {
        comCobrador.add(c.documento);
      }
    });
    const semTitulos: Collection[] = [];
    const totalTitulos: Collection[] = [];
    collections.forEach((c) => {
      if (!c.documento) return;
      if (c.user_id) {
        if (ids.has(c.user_id)) totalTitulos.push(c);
      } else if (!comCobrador.has(c.documento)) {
        semTitulos.push(c);
        totalTitulos.push(c);
      }
    });
    const base = {
      scheduledVisits,
      acordoAtivoParcelas: acordoAtivoOverdueMap,
      dateFrom,
      dateTo,
      today,
    };
    return {
      sem: resumoEmpresa({ ...base, collections: semTitulos }),
      total: resumoEmpresa({ ...base, collections: totalTitulos }),
    };
  }, [
    tabelaCobradoresAberta,
    idsLinhas,
    collections,
    scheduledVisits,
    acordoAtivoOverdueMap,
    dateFrom,
    dateTo,
    today,
  ]);
  // Somas das colunas que nao sao de cliente (dinheiro e agenda somam).
  const somaCobradores = useMemo(() => {
    const s = {
      recebido: 0,
      previstaValor: 0,
      atendidos: 0,
      conversaram: 0,
      emAtrasoVisitas: 0,
      agendadas: 0,
      realizadas: 0,
      naoEncontrado: 0,
      reagendadas: 0,
    };
    rows.forEach((r) => {
      s.recebido += r.recebidoPeriodo;
      s.previstaValor += r.previstaValor;
      s.atendidos += r.clientesAtendidos;
      s.conversaram += r.clientesConversaram;
      s.emAtrasoVisitas += r.emAtrasoVisitas;
      s.agendadas += r.agendadasQtd;
      s.realizadas += r.realizadasQtd;
      s.naoEncontrado += r.naoEncontradoQtd;
      s.reagendadas += r.reagendadasQtd;
    });
    return s;
  }, [rows]);

  // Visao da empresa: TODOS os cobradores (nao so os marcados no filtro).
  const empresaRegistrados = useMemo(() => {
    const docs = new Set<string>();
    salePayments.forEach((p) => {
      if (
        inPeriod(p.paymentDate) &&
        !p.estornoDe &&
        !estornados.has(p.id) &&
        valorRecebidoTotal(p) > 0 &&
        p.clientDocument
      ) {
        docs.add(p.clientDocument);
      }
    });
    return docs;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salePayments, estornados, dateFrom, dateTo]);
  const empresaAcionados = useMemo(() => {
    if (!acionados) return null;
    const docs = new Set<string>();
    acionados.forEach((set) => set.forEach((d) => docs.add(d)));
    return docs;
  }, [acionados]);
  // Registrado pelos cobradores no periodo, por cliente (pagamentos do app,
  // atribuicoes aprovadas e pagamentos de acordo): o card Recebido da
  // empresa soma so os clientes do recorte, entao segue o filtro de loja.
  const registradoPorCliente = useMemo(() => {
    const mapa = new Map<string, number>();
    const soma = (doc: string | null | undefined, valor: number) => {
      if (!doc) return;
      mapa.set(doc, (mapa.get(doc) ?? 0) + valor);
    };
    salePayments.forEach((p) => {
      if (inPeriod(p.paymentDate))
        soma(p.clientDocument, valorRecebidoTotal(p));
    });
    atribuicoesAprovadas.forEach((a) => {
      if (inPeriod(a.data)) soma(a.documento, a.valor);
    });
    (acordoPagosProntos ? acordoPagos!.linhas : []).forEach((l) => {
      if (inPeriod(l.data)) soma(l.documento, l.valor);
    });
    return mapa;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    salePayments,
    atribuicoesAprovadas,
    acordoPagos,
    acordoPagosProntos,
    dateFrom,
    dateTo,
  ]);

  // 26/11: saiu o efeito que recolhia a "Visao geral dos cobradores" ao
  // filtrar 1 cobrador so -- na aba Geral ela e o unico lugar desse
  // cobrador, e o usuario via o painel fechar ao escolher no filtro.

  // Cards globais: soma simples dos cobradores visiveis no momento (respeita
  // filtro de cobrador E de periodo, porque reusa `rows` ja filtrado/calculado
  // — nao ha uma segunda logica de agregacao para divergir da primeira).
  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          clientesCarteira: acc.clientesCarteira + r.clientesCarteira,
          clientesDevendo: acc.clientesDevendo + r.clientesDevendo,
          clientesComAtraso: acc.clientesComAtraso + r.clientesComAtraso,
          valorCarteira: acc.valorCarteira + r.valorCarteira,
          vencidaQtd: acc.vencidaQtd + r.vencidaQtd,
          vencidaValor: acc.vencidaValor + r.vencidaValor,
          inadVenceu: acc.inadVenceu + r.inadVenceu,
          inadNaoPago: acc.inadNaoPago + r.inadNaoPago,
          emAtrasoVisitas: acc.emAtrasoVisitas + r.emAtrasoVisitas,
          semAgendamentoClientes:
            acc.semAgendamentoClientes + r.semAgendamentoClientes,
          previstaQtd: acc.previstaQtd + r.previstaQtd,
          previstaValor: acc.previstaValor + r.previstaValor,
          aReceberQtd: acc.aReceberQtd + r.aReceberQtd,
          aReceberValor: acc.aReceberValor + r.aReceberValor,
          recebidoPeriodo: acc.recebidoPeriodo + r.recebidoPeriodo,
          // Clientes somados por cobrador: o mesmo cliente atendido por dois
          // cobradores conta para cada um (cada um fez o seu atendimento).
          clientesAtendidos: acc.clientesAtendidos + r.clientesAtendidos,
          clientesConversaram: acc.clientesConversaram + r.clientesConversaram,
          acionamentosQtd: acc.acionamentosQtd + r.acionamentosQtd,
          agendadasQtd: acc.agendadasQtd + r.agendadasQtd,
          agendadasValor: acc.agendadasValor + r.agendadasValor,
          realizadasQtd: acc.realizadasQtd + r.realizadasQtd,
          reagendadasQtd: acc.reagendadasQtd + r.reagendadasQtd,
          reagendadasValor: acc.reagendadasValor + r.reagendadasValor,
          naoEncontradoQtd: acc.naoEncontradoQtd + r.naoEncontradoQtd,
          naoEncontradoValor: acc.naoEncontradoValor + r.naoEncontradoValor,
          reincidentesQtd: acc.reincidentesQtd + r.reincidentes.length,
        }),
        {
          clientesCarteira: 0,
          clientesDevendo: 0,
          clientesComAtraso: 0,
          valorCarteira: 0,
          vencidaQtd: 0,
          vencidaValor: 0,
          inadVenceu: 0,
          inadNaoPago: 0,
          emAtrasoVisitas: 0,
          semAgendamentoClientes: 0,
          previstaQtd: 0,
          previstaValor: 0,
          aReceberQtd: 0,
          aReceberValor: 0,
          recebidoPeriodo: 0,
          clientesAtendidos: 0,
          clientesConversaram: 0,
          acionamentosQtd: 0,
          agendadasQtd: 0,
          agendadasValor: 0,
          realizadasQtd: 0,
          reagendadasQtd: 0,
          reagendadasValor: 0,
          naoEncontradoQtd: 0,
          naoEncontradoValor: 0,
          reincidentesQtd: 0,
        },
      ),
    [rows],
  );

  // Meta do MES ATUAL de cada cobrador, mesma base da meta da equipe acima
  // (salePayments do mes, valorRecebidoTotal). Mes atual e nao o periodo do
  // filtro: meta e mensal (mesma razao do teamGoal).
  const metaPorCobrador = useMemo(() => {
    const mesAtual = mesMeta;
    const recebidoMes = new Map<string, number>();
    salePayments.forEach((p) => {
      if (!p.collectorId || !p.paymentDate.startsWith(mesAtual)) return;
      recebidoMes.set(
        p.collectorId,
        (recebidoMes.get(p.collectorId) ?? 0) + valorRecebidoTotal(p),
      );
    });
    atribuicoesAprovadas.forEach((a) => {
      if (!a.collectorId || !a.data.startsWith(mesAtual)) return;
      recebidoMes.set(
        a.collectorId,
        (recebidoMes.get(a.collectorId) ?? 0) + a.valor,
      );
    });
    const naLojaMes = new Map<string, number>();
    atribuicoesAprovadas.forEach((a) => {
      if (!a.collectorId || !a.data.startsWith(mesAtual)) return;
      naLojaMes.set(a.collectorId, (naLojaMes.get(a.collectorId) ?? 0) + a.valor);
    });
    const mapa = new Map<
      string,
      { meta: number; recebido: number; naLoja: number; pct: number }
    >();
    rows.forEach((row) => {
      const meta = Number(
        metaDoMes(monthlyGoals, row.id, mesAtual)?.payments_goal || 0,
      );
      if (meta <= 0) return;
      const recebido =
        (recebidoMes.get(row.id) ?? 0) +
        acordoRecebido(row.id, inicioDoMes(diaMeta), fimDoMes(diaMeta));
      mapa.set(row.id, {
        meta,
        recebido,
        naLoja: naLojaMes.get(row.id) ?? 0,
        pct: (recebido / meta) * 100,
      });
    });
    return mapa;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    rows,
    monthlyGoals,
    salePayments,
    atribuicoesAprovadas,
    today,
    acordoPagos,
    acordoPagosProntos,
    mesMeta,
  ]);

  // Meta do mes somada dos cobradores VISIVEIS agora (mesma populacao de
  // `totals`, nao so a equipe vinculada ao gestor como em teamGoal) -- card
  // "Desempenho" da Visao geral.
  const metaGeral = useMemo(() => {
    let meta = 0;
    let recebido = 0;
    let naLoja = 0;
    rows.forEach((row) => {
      const m = metaPorCobrador.get(row.id);
      if (m) {
        meta += m.meta;
        recebido += m.recebido;
        naLoja += m.naLoja;
      }
    });
    return { meta, recebido, naLoja };
  }, [rows, metaPorCobrador]);

  // Ritmo da meta da equipe (03/12): mesma regra do painel do cobrador
  // (filters/ritmoMeta). So no mes atual -- mes passado nao tem ritmo.
  const ritmoEquipe = useMemo(() => {
    if (mesMeta !== today.slice(0, 7) || metaGeral.meta <= 0) return null;
    const ids = new Set(rows.map((r) => r.id));
    let hojeRec = 0;
    salePayments.forEach((p) => {
      if (p.collectorId && ids.has(p.collectorId) && p.paymentDate.startsWith(today))
        hojeRec += valorRecebidoTotal(p);
    });
    atribuicoesAprovadas.forEach((a) => {
      if (a.collectorId && ids.has(a.collectorId) && a.data.startsWith(today))
        hojeRec += a.valor;
    });
    ids.forEach((id) => {
      hojeRec += acordoRecebido(id, today, today);
    });
    return ritmoDaMeta(metaGeral.meta, metaGeral.recebido, today, hojeRec);
    // acordoRecebido le acordoPagos, que esta nas deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mesMeta, today, metaGeral, rows, salePayments, atribuicoesAprovadas, acordoPagos]);

  // ---- Card "Carteira automatica" (reuniao 16/11, itens 7/18/35) ----
  // O que a Atribuicao Automatica faz com a carteira de cada cobrador:
  // alcance (faixas e lojas), quem esta perto de sair (mesma conta da Fila
  // do cobrador: diasAteSairDasRegras, aviso a URGENTE_SAIDA_CARTEIRA_DIAS)
  // e quem entrou/saiu no periodo (atribuicoes_historico).
  type VaiSair = {
    documento: string;
    nome: string;
    diasRestantes: number;
    vencido: number;
  };
  const carteiraAuto = useMemo(() => {
    const regrasPor = new Map<string, CollectorOverdueRange[]>();
    collectorOverdueRanges.forEach((r) => {
      const l = regrasPor.get(r.collectorId);
      if (l) l.push(r);
      else regrasPor.set(r.collectorId, [r]);
    });
    const vaoSairPor = new Map<string, VaiSair[]>();
    regrasPor.forEach((regras, collectorId) => {
      if (!regras.some((r) => r.maxDias != null)) return;
      const porCliente = new Map<string, Collection[]>();
      collections.forEach((c) => {
        if (c.user_id !== collectorId || !c.documento) return;
        if (!hasInstallmentBalance(c)) return;
        const l = porCliente.get(c.documento);
        if (l) l.push(c);
        else porCliente.set(c.documento, [c]);
      });
      const lista: VaiSair[] = [];
      porCliente.forEach((titulos, documento) => {
        const group = {
          document: documento,
          sales: [{ installments: titulos } as SaleGroup],
        };
        const atraso = clientMaxOverdueDays(group, acordoAtivoOverdueMap);
        const dias = diasAteSairDasRegras(
          regras,
          atraso,
          clientReferenceStore(group),
        );
        if (dias == null || dias > URGENTE_SAIDA_CARTEIRA_DIAS) return;
        lista.push({
          documento,
          nome: titulos[0].cliente || titulos[0].apelido || documento,
          diasRestantes: dias,
          vencido: collectionsBalanceSplit(
            documento,
            titulos,
            acordoAtivoOverdueMap,
          ).vencido,
        });
      });
      lista.sort((a, b) => a.diasRestantes - b.diasRestantes);
      vaoSairPor.set(collectorId, lista);
    });
    return { regrasPor, vaoSairPor };
  }, [collectorOverdueRanges, collections, acordoAtivoOverdueMap]);

  const [expandedVaoSair, setExpandedVaoSair] = useState<string | null>(null);

  // Card de cada cobrador: 3 cards a vista (Carteira, Recebido, Clientes), o
  // resto atras de "Mais detalhes" (17/12; Metas contra o atraso tambem foi
  // para dentro). Os avisos dos cards escondidos aparecem na barra fechada.
  const detalhes = useDetalhesAbertos();
  const avisosEscondidos = (
    id: string,
    carteira: number,
    externo: boolean,
  ): AvisoDetalhe[] => {
    const avisos: AvisoDetalhe[] = [];
    if (carteiraAuto.regrasPor.has(id)) {
      const vaoSair = carteiraAuto.vaoSairPor.get(id)?.length ?? 0;
      if (vaoSair > 0)
        avisos.push({
          texto: `${fmtNum(vaoSair)} ${vaoSair === 1 ? "vai sair" : "vão sair"} da carteira em até ${URGENTE_SAIDA_CARTEIRA_DIAS} dias`,
          tom: "red",
        });
      const saidas = movCarregando ? 0 : qtdSaidas(id);
      if (saidas > 0)
        avisos.push({
          texto: `${fmtNum(saidas)} ${saidas === 1 ? "saiu" : "saíram"} sem ação`,
          tom: "red",
        });
    }
    const atendidos = atendCap ? (atendCap.get(id)?.clientes ?? 0) : undefined;
    if (atendidos !== undefined && !atendCapErro) {
      const c = capacidadeAtendimento(atendidos, cap.dias, carteira);
      if (c.tom !== "green" && c.tom !== "gray" && c.foraDoAlcance > 0)
        avisos.push({
          texto: `${fmtNum(c.foraDoAlcance)} ficam sem ${externo ? "visita" : "atendimento"}/mês`,
          tom: c.tom === "red" ? "red" : "amber",
        });
    }
    return avisos;
  };

  const nomeMesAtual = new Date(
    Number(today.slice(0, 4)),
    Number(today.slice(5, 7)) - 1,
    1,
  ).toLocaleDateString("pt-BR", { month: "short" });

  // Meta do mes na celula Recebido (16/12): barrinha + "45%" em vez do
  // texto "Meta de dez.: 45% de R$ 90.000", que alargava a coluna. Valor
  // da meta, recebido e o que falta ficam na dica.
  const barraMeta = (id: string): React.ReactNode => {
    const m = metaPorCobrador.get(id);
    if (!m) return null;
    if (!atribuicoesProntas) {
      return <div className="text-[10px] text-gray-500">meta …</div>;
    }
    const batida = m.pct >= 100;
    const falta = Math.max(0, m.meta - m.recebido);
    return (
      <div
        className="mx-auto mt-1 flex w-24 items-center gap-1.5"
        title={`Meta de ${nomeMesAtual}: ${formatCurrency(m.meta, false)}\n${formatCurrency(m.recebido, false)} recebidos no mês atual${batida ? " · meta batida" : ` · faltam ${formatCurrency(falta, false)}`}`}
      >
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-200 dark:bg-dark-border">
          <div
            className={`h-full rounded-full ${batida ? "bg-green-500" : "bg-indigo-500"}`}
            style={{ width: `${Math.min(100, Math.max(0, m.pct))}%` }}
          />
        </div>
        <span
          className={`text-[10px] font-semibold tabular-nums ${batida ? "text-green-700 dark:text-green-400" : "text-indigo-700 dark:text-indigo-400"}`}
        >
          {m.pct.toFixed(0)}%
        </span>
      </div>
    );
  };

  const detalheCobrador = detalheCobradorId
    ? users.find((u) => u.id === detalheCobradorId)
    : undefined;

  // Atendimentos vem de uma busca a parte: enquanto carrega (ou se falhar)
  // nao mostra 0, que pareceria "nao atendeu ninguem".
  const atendimentosValor = (n: number): string =>
    atendimentosErro ? "erro" : atendimentos === null ? "…" : String(n);
  const atendimentosSub = (conversaram: number, visita = false): string => {
    const t = atendimentoTexto(visita);
    return atendimentosErro
      ? "falha ao carregar"
      : atendimentos === null
        ? "carregando"
        : `${conversaram} ${conversaram === 1 ? t.conversou : t.conversaram}`;
  };

  // Linhas "Clientes acionados"/"Acionamentos" no card Desempenho (pedido do
  // usuario 2026-11-18: cobrador reclamava de nao ter como ver "quantos
  // acionei hoje" nem o gestor "quantos o Jose acionou hoje" sem abrir a
  // tabela; depois pediu tambem a quantidade total, sem deduplicar por
  // cliente). Mesmo dado de atendimentosValor/Sub, so que dentro do card em
  // vez de coluna de tabela -- e ja respeita o filtro de periodo escolhido.
  const linhaAtendimentos = (
    clientesAtendidos: number,
    clientesConversaram: number,
    visita = false,
  ) => {
    const t = atendimentoTexto(visita);
    return [
      {
        label: t.clientes,
        value: atendimentosValor(clientesAtendidos),
        hint: atendimentosSub(clientesConversaram, visita),
        loading: atendimentos === null && !atendimentosErro,
      },
      // 26/11: saiu a linha "Acionamentos" -- contava um registro por
      // PARCELA (contato com cliente de 9 parcelas = 9), ex.: 15 mil no mes
      // para ~1,8 mil clientes. O usuario so quer a quantidade de clientes.
    ];
  };

  const agendaEquipe = useMemo(
    () =>
      agenda
        ? somarAgendas(rows.map((r) => agenda.get(r.id) ?? AGENDA_VAZIA))
        : null,
    [agenda, rows],
  );

  return (
    <div className="space-y-4">
      <CabecalhoResumoGeral aba={aba} onAba={setAba}>
        <FiltroPeriodoResumo periodo={periodo} today={today} />
      </CabecalhoResumoGeral>

      {/* 03/12: a faixa "Meta da equipe" virou o 1o card da visao dos
          cobradores (com ritmo e projecao). */}
      {aba === "geral" && (
        <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border-2 border-blue-100 dark:border-blue-900/40 p-4 space-y-3">
          <ResumoEmpresa
            dateFrom={dateFrom}
            dateTo={dateTo}
            today={today}
            acionados={empresaAcionados}
            registradosCobrador={empresaRegistrados}
            registradoPorCliente={registradoPorCliente}
            registradoCarregando={!atribuicoesProntas || !acordoPagosProntos}
            onVerInadimplencia={() => setAba("inadimplencia")}
          />
          <div className="border-t-2 border-gray-200 dark:border-dark-border" />
          {/* Filtro de cobrador aqui, como o de Loja na visao da empresa
            (25/11): cada filtro fica junto do bloco que ele muda. */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <button
              onClick={() => setOverviewOpen((o) => !o)}
              className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-dark-text"
            >
              <Gauge className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              {rows.length === 1
                ? "Visão geral do cobrador"
                : "Visão geral dos cobradores"}
              {overviewOpen ? (
                <ChevronUp className="h-4 w-4 text-gray-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-gray-400" />
              )}
            </button>
            <div className="sm:ml-auto flex items-center gap-1.5 text-sm text-gray-700 dark:text-dark-text-secondary">
              Cobrador
              <FiltroMultiplo
                opcoes={allCollectors.map((c) => ({
                  id: c.id,
                  nome: c.name,
                  tipo: c.type,
                }))}
                excluidos={excludedCollectorIds}
                onChange={setExcludedCollectorIds}
                textos={{
                  todos: "Todos os cobradores",
                  nenhum: "Nenhum cobrador",
                  plural: "cobradores",
                }}
              />
            </div>
          </div>

          {overviewOpen && (
            // Pedido do usuario (2026-11-17): o mais simples possivel -- 4
            // grupos fixos (Carteira, Vencido, Numero de clientes,
            // Desempenho), mesmo layout do Meu desempenho do cobrador.
            // Carteira e Vencido ja foram unidos num card so, mas o gestor
            // pediu mais destaque pro valor vencido -- separados de novo,
            // sem repetir "A vencer" nos dois (fica so dentro de Carteira).
            // 03/12: as mesmas 4 perguntas do painel do cobrador, somadas
            // da equipe (Meta, O que fizeram, Carteira, Agenda) -- antes
            // Carteira/Previsao/Recebido repetiam os titulos da empresa.
            // 05/12: no desktop, 3 cards por linha (grade de 6, cada card
            // ocupa 2). O wrapper `grid` faz o card ocupar a celula toda.
            // 05/12 (pedido): Previsao volta, na mesma ordem do painel do
            // cobrador (Meta, Previsao, O que fizeram / Carteira, Agenda,
            // Clientes).
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3">
              <div className="grid min-w-0 xl:col-span-2">
                <CardDesempenho
                  titulo="Meta da equipe"
                  r={resumoCobradores}
                  recebido={totals.recebidoPeriodo}
                  loading={!atribuicoesProntas || !acordoPagosProntos}
                  origem={recebidoGeral.origem}
                  onPorLoja={() => setPorLojaAlvo("todos")}
                  onClientes={() => setClientesAlvo("todos")}
                  meta={metaGeral.meta > 0 ? metaGeral : null}
                  mesMeta={rotuloMes(`${mesMeta}-01`)}
                  ritmo={ritmoEquipe}
                  semEle={semEleEquipe}
                  atendimentos={[]}
                />
              </div>
              <div className="grid min-w-0 xl:col-span-2">
                <CardPrevisao r={resumoCobradores} />
              </div>
              <div className="grid min-w-0 xl:col-span-2">
                <CardAtividade
                  r={resumoCobradores}
                  acionados={
                    linhaAtendimentos(
                      totals.clientesAtendidos,
                      totals.clientesConversaram,
                      rows.length > 0 && rows.every((r) => ehExterno(r.type)),
                    )[0]
                  }
                  conversaram={atendimentosValor(totals.clientesConversaram)}
                  a={agendaEquipe}
                />
              </div>
              <div className="grid min-w-0 xl:col-span-2">
                <CardCarteira
                  r={resumoCobradores}
                  equipe={{ onVerMesAMes: () => setAba("inadimplencia") }}
                />
              </div>
              <div className="grid min-w-0 xl:col-span-2">
                <CardAgenda
                  a={agendaEquipe}
                  de={dateFrom}
                  ate={dateTo}
                  hoje={today}
                  porCobrador={
                    agenda
                      ? rows.map((r) => ({
                          id: r.id,
                          nome: r.name,
                          a: agenda.get(r.id) ?? AGENDA_VAZIA,
                        }))
                      : undefined
                  }
                />
              </div>
              <div className="grid min-w-0 xl:col-span-2">
                <CardClientes
                  r={resumoCobradores}
                  semEleClientes={
                    semEleMapa
                      ? rows.reduce(
                          (s, r) => s + (semEleMapa.get(r.id)?.clientes ?? 0),
                          0,
                        )
                      : null
                  }
                  cobrador
                  faixa
                  faixaEmpilhada
                  compacto
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Por cobrador: filtro de cobrador (o mesmo da aba Geral) e a
          lista. */}
      {aba === "cobrador" && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-sm text-gray-700 dark:text-dark-text-secondary">
              Cobrador
              <FiltroMultiplo
                opcoes={allCollectors.map((c) => ({
                  id: c.id,
                  nome: c.name,
                  tipo: c.type,
                }))}
                excluidos={excludedCollectorIds}
                onChange={setExcludedCollectorIds}
                textos={{
                  todos: "Todos os cobradores",
                  nenhum: "Nenhum cobrador",
                  plural: "cobradores",
                }}
              />
            </div>
            <div className="ml-auto">
              <ModoVisualizacao
                modo={modo}
                onChange={(m) => {
                  setModo(m);
                  setVerOrigem(false);
                }}
                extra={{
                  rotulo: "Origem do recebido",
                  icone: ArrowRightLeft,
                  ativo: verOrigem,
                  onClick: () => setVerOrigem(true),
                  title:
                    "Por cobrador: o que ele recebeu, o que pagou na loja com crédito dele e o que pagou na loja sem ele",
                }}
              />
            </div>
          </div>
          {verOrigem ? (
            <OrigemRecebidoCobradores
              linhas={linhasOrigem}
              semEle={semEleMapa}
              contaFaixas={contaFaixasMapa}
              erro={semEleAtual?.erro ?? null}
              periodoLongo={periodoLongo}
              historico={
                periodoLongo
                  ? {
                      decisao: decisaoAtual ?? null,
                      status: historicoAtual?.status ?? null,
                      feitos: historicoAtual?.feitos ?? 0,
                      total: historicoAtual?.total ?? 0,
                      anoAtual: historicoAtual?.anoAtual ?? null,
                      de: historicoAtual?.de ?? null,
                      erro: historicoAtual?.erro ?? null,
                      onDecidir: decidirHistorico,
                      onTentarDeNovo: () =>
                        setTentativaHistorico((t) => t + 1),
                    }
                  : null
              }
              naFaixa={
                periodoLongo
                  ? (historicoDados?.naFaixa ?? null)
                  : (naFaixaAtual?.mapa ?? null)
              }
              naFaixaErro={periodoLongo ? null : (naFaixaAtual?.erro ?? null)}
              modoFaixa={modoFaixa}
              onModoFaixa={setModoFaixa}
              nomePorId={nomePorIdOrigem}
              carregando={!atribuicoesProntas || !acordoPagosProntos}
              de={dateFrom}
              ate={dateTo}
            />
          ) : (
          <>
          {modo === "cards" && (
            <FiltroJanelaCapacidade
              janela={janelaCap}
              onJanela={setJanelaCap}
              intervalo={intervaloCap}
              onIntervalo={setIntervaloCap}
              hoje={today}
            />
          )}
          {modo === "cards" && rows.length > 0 && (
            <div className="flex justify-end">
              {(() => {
                const todosAbertos = rows.every((r) =>
                  detalhes.abertos.has(r.id),
                );
                return (
                  <button
                    type="button"
                    onClick={() =>
                      detalhes.definirTodos(
                        rows.map((r) => r.id),
                        !todosAbertos,
                      )
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-gray-800 dark:text-dark-text-secondary dark:hover:text-dark-text"
                  >
                    {todosAbertos ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                    {todosAbertos
                      ? "Fechar os detalhes de todos"
                      : "Abrir os detalhes de todos"}
                  </button>
                );
              })()}
            </div>
          )}

          {modo === "cards" ? (
            // Com 1 cobrador so, o card usa a largura toda em vez de ficar
            // espremido num terco da tela — nao ha mais ninguem pra formar grid.
            // Mesmos 4 blocos da Visao geral (Carteira, Vencido, Numero de
            // clientes, Desempenho), so que por cobrador.
            <div
              className={
                rows.length === 1
                  ? "grid grid-cols-1 gap-4"
                  : "grid grid-cols-1 lg:grid-cols-2 gap-4"
              }
            >
              {rows.map((row, index) => (
                <div
                  key={row.id}
                  className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="flex-shrink-0 mt-0.5 flex items-center justify-center h-5 w-5 rounded-full bg-gray-100 dark:bg-dark-bg text-[10px] font-bold text-gray-500 dark:text-dark-text-secondary">
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="font-bold text-gray-900 dark:text-dark-text truncate">
                          {row.name}
                        </div>
                        <div className="text-[10px] text-gray-400 dark:text-dark-text-secondary">
                          {USER_TYPE_LABELS[row.type]}
                        </div>
                      </div>
                    </div>
                    <div className="flex-shrink-0 flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setDetalheCobradorId(row.id)}
                        title="Histórico mês a mês, pendências e carteira"
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-700"
                      >
                        <History className="h-3.5 w-3.5" />
                        Histórico
                      </button>
                      {isWalletCollectorType(row.type) && (
                        <button
                          type="button"
                          onClick={() => setScheduleContactCollectorId(row.id)}
                          title="Agendar ligação/WhatsApp para vários clientes"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-700"
                        >
                          <CalendarClock className="h-3.5 w-3.5" />
                          Agendar contatos
                        </button>
                      )}
                      {row.type === "collector" && (
                        <button
                          type="button"
                          onClick={() => setScheduleVisitCollectorId(row.id)}
                          title="Agendar visitas presenciais"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-700"
                        >
                          <CalendarClock className="h-3.5 w-3.5" />
                          Agendar visitas
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <CardCarteira
                      r={row.resumo}
                      extraPilulas={
                        isWalletCollectorType(row.type) &&
                        !carteiraAuto.regrasPor.has(row.id) &&
                        qtdSaidas(row.id) > 0
                          ? [
                              {
                                valor: qtdSaidasValor(row.id),
                                rotulo: "saíram sem ação",
                                tom: "red" as const,
                                loading: movCarregando,
                                onClick: () => setSaidasCobradorId(row.id),
                                hint: "Clientes que passaram da faixa no período sem nenhuma ação do cobrador. Clique para ver e devolver.",
                              },
                            ]
                          : []
                      }
                    />
                    <CardDesempenho
                      r={row.resumo}
                      recebido={row.recebidoPeriodo}
                      loading={!atribuicoesProntas || !acordoPagosProntos}
                      origem={row.recebidoOrigem}
                      onPorLoja={() => setPorLojaAlvo(row.id)}
                      onClientes={() => setClientesAlvo(row.id)}
                      meta={metaPorCobrador.get(row.id) ?? null}
                      mesMeta={rotuloMes(`${mesMeta}-01`)}
                      semEle={semEleDe(row.id)}
                      atendimentos={linhaAtendimentos(
                        row.clientesAtendidos,
                        row.clientesConversaram,
                        ehExterno(row.type),
                      )}
                    />
                    <div className="sm:col-span-2">
                      <CardClientes
                        r={row.resumo}
                        semEleClientes={
                          semEleMapa
                            ? (semEleMapa.get(row.id)?.clientes ?? 0)
                            : null
                        }
                        cobrador
                        faixa
                        faixaEmpilhada
                        agenda={{
                          a: agenda
                            ? (agenda.get(row.id) ?? AGENDA_VAZIA)
                            : null,
                          de: dateFrom,
                          ate: dateTo,
                        }}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <MaisDetalhesCobrador
                        aberto={detalhes.abertos.has(row.id)}
                        onAlternar={() => detalhes.alternar(row.id)}
                        avisos={avisosEscondidos(
                          row.id,
                          row.clientesDevendo,
                          ehExterno(row.type),
                        )}
                      />
                    </div>
                    {detalhes.abertos.has(row.id) && (
                      <>
                    {metasAtraso.dados &&
                      equipeRefMetas &&
                      (() => {
                        const n = numerosDe(metasAtraso.dados, row.id);
                        return temMetasAtraso(n) ? (
                          <div className="sm:col-span-2">
                            <CardMetasAtraso
                              cobrador={n}
                              equipeRef={equipeRefMetas}
                              mes={rotuloMes(`${mesMeta}-01`)}
                              mesMeta={mesMeta}
                              hoje={today}
                              inad={row.resumo.inadimplencia}
                            />
                          </div>
                        ) : null;
                      })()}
                    <CardRecuperacao r={row.resumo} />
                    <CardPrevisao r={row.resumo} />
                    <div className="sm:col-span-2">
                      <CardCapacidade
                        atendidos={
                          atendCap
                            ? (atendCap.get(row.id)?.clientes ?? 0)
                            : null
                        }
                        erro={atendCapErro}
                        dias={cap.dias}
                        rotuloJanela={rotuloCap}
                        carteira={row.clientesDevendo}
                        visita={ehExterno(row.type)}
                      />
                    </div>
                    {carteiraAuto.regrasPor.has(row.id) &&
                      (() => {
                        const regras = carteiraAuto.regrasPor.get(row.id) ?? [];
                        const vaoSair =
                          carteiraAuto.vaoSairPor.get(row.id) ?? [];
                        const mov = movCarteira.get(row.id);
                        return (
                          <div className="sm:col-span-2">
                            {/* Mesmo modelo dos outros cards (25/11): numero
                            grande + quadrinhos (4 numa linha, card largo);
                            as faixas da regra ficam no "ver detalhes". */}
                            <CardSimples
                              icon={Shuffle}
                              titulo="Carteira automática"
                              tema="red"
                              numero={fmtNum(vaoSair.length)}
                              frase={`vão sair da carteira em até ${URGENTE_SAIDA_CARTEIRA_DIAS} dias`}
                              colunas={4}
                              pilulas={[
                                {
                                  valor: formatCurrency(
                                    vaoSair.reduce((s, v) => s + v.vencido, 0),
                                    false,
                                  ),
                                  rotulo: "vencido de quem vai sair",
                                  tom: vaoSair.length > 0 ? "red" : "gray",
                                  onClick:
                                    vaoSair.length > 0
                                      ? () =>
                                          setExpandedVaoSair((cur) =>
                                            cur === row.id ? null : row.id,
                                          )
                                      : undefined,
                                  hint:
                                    vaoSair.length > 0
                                      ? "Clique para ver os clientes"
                                      : undefined,
                                },
                                {
                                  valor: movCarregando
                                    ? "…"
                                    : mov
                                      ? fmtNum(mov.entraram)
                                      : "—",
                                  rotulo: "entraram no período",
                                  tom: "gray",
                                  loading: movCarregando,
                                  hint: "Data em que o cliente foi atribuído ao cobrador — não é o vencimento da parcela",
                                },
                                {
                                  valor: movCarregando
                                    ? "…"
                                    : mov
                                      ? fmtNum(mov.sairam)
                                      : "—",
                                  rotulo: "saíram no período",
                                  tom: "gray",
                                  loading: movCarregando,
                                  hint: "Data em que o cliente deixou de ser do cobrador — não é o vencimento da parcela",
                                },
                                {
                                  valor: qtdSaidasValor(row.id),
                                  rotulo: "saíram sem ação",
                                  tom: qtdSaidas(row.id) > 0 ? "red" : "gray",
                                  loading: movCarregando,
                                  onClick:
                                    qtdSaidas(row.id) > 0
                                      ? () => setSaidasCobradorId(row.id)
                                      : undefined,
                                  hint: "Clientes que passaram da faixa no período sem nenhuma ação do cobrador. Clique para ver e devolver.",
                                },
                              ]}
                              detalhesExtra={<FaixasAlcance regras={regras} />}
                            />
                            {expandedVaoSair === row.id &&
                              vaoSair.length > 0 && (
                                <ul className="mt-1.5 rounded-lg bg-red-50 dark:bg-red-900/10 border border-red-100 dark:border-red-800/30 px-3 py-2 text-xs text-red-800 dark:text-red-300 space-y-0.5 max-h-56 overflow-y-auto">
                                  {vaoSair.map((v) => (
                                    <li
                                      key={v.documento}
                                      className="flex justify-between gap-3"
                                    >
                                      <span className="truncate">{v.nome}</span>
                                      <span className="shrink-0 font-semibold">
                                        {v.diasRestantes <= 0
                                          ? "sai hoje"
                                          : `${v.diasRestantes} ${v.diasRestantes === 1 ? "dia" : "dias"}`}{" "}
                                        · {formatCurrency(v.vencido, false)}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                          </div>
                        );
                      })()}
                      </>
                    )}
                  </div>

                  {row.reincidentes.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedReincidente((cur) =>
                            cur === row.id ? null : row.id,
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:opacity-80"
                      >
                        <Repeat className="h-3.5 w-3.5" />
                        {row.reincidentes.length}{" "}
                        {row.reincidentes.length === 1
                          ? "cliente remarcado"
                          : "clientes remarcados"}{" "}
                        3x ou mais
                        {expandedReincidente === row.id ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                      {expandedReincidente === row.id && (
                        <ul className="mt-1.5 rounded-lg bg-amber-50 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-800/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 space-y-0.5">
                          {row.reincidentes.map((r) => (
                            <li
                              key={r.document}
                              className="flex justify-between"
                            >
                              <span>{r.name}</span>
                              <span className="font-semibold">{r.count}x</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {rows.length === 0 && (
                <div className="col-span-full bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border px-6 py-12 text-center text-sm text-gray-400 dark:text-dark-text-secondary">
                  Nenhum cobrador encontrado para esse filtro.
                </div>
              )}
            </div>
          ) : (
            // Tabela: as mesmas perguntas da Visao geral, uma coluna cada; o
            // detalhe vai na linha de baixo da celula. Antes eram 15 colunas.
            <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border overflow-x-auto">
              <table className="w-full text-sm [&_td.text-center>*:nth-child(2)]:mt-1">
                <thead>
                  <tr className="text-[10px] font-bold text-gray-600 dark:text-dark-text-secondary uppercase tracking-wider">
                    <th className="px-3 py-1.5 bg-gray-50 dark:bg-dark-bg/50" />
                    <th className="px-3 py-1.5 bg-gray-50 dark:bg-dark-bg/50" />
                    <th className="px-3 py-1.5 bg-gray-50 dark:bg-dark-bg/50" />
                    <th
                      colSpan={2}
                      className={`px-3 py-1.5 text-center border-l border-gray-200 dark:border-dark-border ${TONE_FINANCEIRO}`}
                    >
                      Dinheiro
                    </th>
                    <th
                      className={`px-3 py-1.5 text-center border-l border-gray-200 dark:border-dark-border ${TONE_ATENDIMENTO}`}
                    >
                      Atendimento
                    </th>
                    <th
                      colSpan={5}
                      className={`px-3 py-1.5 text-center border-l border-gray-200 dark:border-dark-border ${TONE_AGENDA}`}
                    >
                      Agenda
                    </th>
                  </tr>
                  <tr className="border-b border-gray-200 dark:border-dark-border/40 text-[10px] font-bold text-gray-600 dark:text-dark-text-secondary uppercase tracking-wider">
                    <th className="px-2 py-2.5 text-center whitespace-nowrap bg-gray-50 dark:bg-dark-bg/50">
                      #
                    </th>
                    <SortTh
                      active={sortKey === "name"}
                      dir={sortDir}
                      onClick={() => toggleSort("name")}
                      className="px-3 py-2.5 text-left whitespace-nowrap bg-gray-50 dark:bg-dark-bg/50"
                    >
                      Cobrador
                    </SortTh>
                    <SortTh
                      active={sortKey === "clientesSaldo"}
                      dir={sortDir}
                      onClick={() => toggleSort("clientesSaldo")}
                      className="px-3 py-2.5 text-center whitespace-nowrap bg-gray-50 dark:bg-dark-bg/50"
                      title="Clientes da carteira que ainda devem (em atraso + em dia)"
                    >
                      Clientes
                    </SortTh>
                    <SortTh
                      active={sortKey === "valorCarteira"}
                      dir={sortDir}
                      onClick={() => toggleSort("valorCarteira")}
                      className={`px-3 py-2.5 text-center whitespace-nowrap border-l border-gray-200 dark:border-dark-border ${TONE_FINANCEIRO}`}
                    >
                      Carteira
                    </SortTh>
                    <SortTh
                      active={sortKey === "recebidoPeriodo"}
                      dir={sortDir}
                      onClick={() => toggleSort("recebidoPeriodo")}
                      className={`px-3 py-2.5 text-center whitespace-nowrap ${TONE_FINANCEIRO}`}
                      title="Registrado pelo cobrador no app no período (a baixa do ERP fica na aba Geral)"
                    >
                      Recebido
                    </SortTh>
                    <SortTh
                      active={sortKey === "clientesAtendidos"}
                      dir={sortDir}
                      onClick={() => toggleSort("clientesAtendidos")}
                      className={`px-2 py-2.5 text-center border-l border-gray-200 dark:border-dark-border ${TONE_ATENDIMENTO}`}
                    >
                      <span className="block leading-tight">
                        Clientes
                        <br />
                        atendidos
                      </span>
                    </SortTh>
                    <SortTh
                      active={sortKey === "emAtrasoVisitas"}
                      dir={sortDir}
                      onClick={() => toggleSort("emAtrasoVisitas")}
                      className={`px-2 py-2.5 text-center whitespace-nowrap border-l border-gray-200 dark:border-dark-border ${TONE_AGENDA}`}
                    >
                      Atrasados
                    </SortTh>
                    <SortTh
                      active={sortKey === "agendadasQtd"}
                      dir={sortDir}
                      onClick={() => toggleSort("agendadasQtd")}
                      className={`px-2 py-2.5 text-center whitespace-nowrap ${TONE_AGENDA}`}
                    >
                      Agendados
                    </SortTh>
                    <SortTh
                      active={sortKey === "realizadasQtd"}
                      dir={sortDir}
                      onClick={() => toggleSort("realizadasQtd")}
                      className={`px-2 py-2.5 text-center whitespace-nowrap ${TONE_AGENDA}`}
                    >
                      Feitos
                    </SortTh>
                    <SortTh
                      active={sortKey === "reagendadasQtd"}
                      dir={sortDir}
                      onClick={() => toggleSort("reagendadasQtd")}
                      className={`px-2 py-2.5 text-center whitespace-nowrap ${TONE_AGENDA}`}
                    >
                      Remarcados
                    </SortTh>
                    <SortTh
                      active={sortKey === "semAgendamentoClientes"}
                      dir={sortDir}
                      onClick={() => toggleSort("semAgendamentoClientes")}
                      className={`px-2 py-2.5 text-center ${TONE_AGENDA}`}
                    >
                      <span className="block leading-tight">
                        Sem
                        <br />
                        agendamento
                      </span>
                    </SortTh>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-dark-border/20 text-gray-700 dark:text-dark-text">
                  {rows.map((row, index) => (
                    <tr
                      key={row.id}
                      // Zebra sutil (16/12): linha sim, linha nao um cinza
                      // bem claro para o olho seguir a linha ate o fim;
                      // hover um pouco mais forte que a zebra.
                      className={`transition-colors hover:bg-blue-50/50 dark:hover:bg-white/[0.06] ${
                        index % 2 === 1
                          ? // cor cheia: gray e var() no tema, e
                            // bg-gray-50/80 (com opacidade) nao gera CSS;
                            // gray-50 puro quase nao aparecia na tela.
                            "bg-[#f4f6f9] dark:bg-white/[0.03]"
                          : ""
                      }`}
                    >
                      <td className="px-2 py-3 text-center text-[10px] text-gray-500 dark:text-dark-text-secondary whitespace-nowrap">
                        {index + 1}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDetalheCobradorId(row.id)}
                          title="Histórico mês a mês, pendências e carteira"
                          className="font-medium text-gray-900 dark:text-dark-text hover:text-blue-600 dark:hover:text-blue-400 hover:underline text-left"
                        >
                          {row.name}
                        </button>
                        <div className="text-[10px] text-gray-500 dark:text-dark-text-secondary">
                          {USER_TYPE_LABELS[row.type]}
                        </div>
                        {isWalletCollectorType(row.type) && (
                          <button
                            type="button"
                            onClick={() =>
                              setScheduleContactCollectorId(row.id)
                            }
                            title="Agendar ligação/WhatsApp para vários clientes"
                            className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 hover:text-indigo-700"
                          >
                            <CalendarClock className="h-3 w-3" />
                            Agendar contatos
                          </button>
                        )}
                        {row.type === "collector" && (
                          <button
                            type="button"
                            onClick={() => setScheduleVisitCollectorId(row.id)}
                            title="Agendar visitas presenciais"
                            className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 hover:text-indigo-700"
                          >
                            <CalendarClock className="h-3 w-3" />
                            Agendar visitas
                          </button>
                        )}
                        {(carteiraAuto.vaoSairPor.get(row.id)?.length ?? 0) >
                          0 && (
                          <div
                            className="mt-1 flex items-center gap-1 text-[10px] font-bold text-red-600 dark:text-red-400"
                            title={`Clientes que saem da carteira em até ${URGENTE_SAIDA_CARTEIRA_DIAS} dias (veja no modo Cards)`}
                          >
                            <Shuffle className="h-3 w-3" />
                            {fmtNum(
                              carteiraAuto.vaoSairPor.get(row.id)!.length,
                            )}{" "}
                            vão sair em até {URGENTE_SAIDA_CARTEIRA_DIAS} dias
                          </div>
                        )}
                        {qtdSaidas(row.id) > 0 && (
                          <button
                            type="button"
                            onClick={() => setSaidasCobradorId(row.id)}
                            title="Clientes que passaram da faixa no período sem nenhuma ação do cobrador. Clique para ver e devolver."
                            className="mt-1 flex items-center gap-1 text-[10px] font-bold text-red-600 hover:text-red-700 dark:text-red-400"
                          >
                            <UserX className="h-3 w-3" />
                            {fmtNum(qtdSaidas(row.id))} saíram sem ação
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <div className="font-semibold">
                          {fmtNum(clientesComSaldo(row.resumo))}
                        </div>
                        {row.resumo.clientes.emAtraso > 0 && (
                          <div className="text-[10px] text-red-600 dark:text-red-400">
                            {fmtNum(row.resumo.clientes.emAtraso)} em atraso
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap border-l border-gray-100 dark:border-dark-border/40">
                        <div className="font-semibold">
                          {formatCurrency(
                            row.resumo.carteira.vencido +
                              row.resumo.carteira.aVencer,
                            false,
                          )}
                        </div>
                        {/* Linhas de apoio em "mil" (16/12); o exato no title. */}
                        <div
                          className="text-[10px] text-red-600 dark:text-red-400"
                          title={formatCurrency(row.resumo.carteira.vencido)}
                        >
                          {formatValorCurto(row.resumo.carteira.vencido)}{" "}
                          vencido
                        </div>
                        <div
                          className="text-[10px] text-gray-500 dark:text-dark-text-secondary"
                          title={formatCurrency(row.resumo.carteira.aVencer)}
                        >
                          {formatValorCurto(row.resumo.carteira.aVencer)} a
                          vencer
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <div
                          className={`font-semibold text-green-600 dark:text-green-400 ${atribuicoesProntas ? "" : "animate-pulse"}`}
                        >
                          <button
                            type="button"
                            disabled={!atribuicoesProntas || !acordoPagosProntos}
                            onClick={() => setClientesAlvo(row.id)}
                            title="Ver quem pagou"
                            className="decoration-dotted underline-offset-2 hover:underline"
                          >
                            {fmtRecebido(row.recebidoPeriodo)}
                          </button>
                        </div>
                        <div
                          className="text-[10px] text-gray-500 dark:text-dark-text-secondary"
                          title={formatCurrency(row.previstaValor)}
                        >
                          {formatValorCurto(row.previstaValor)} ainda vence
                        </div>
                        {barraMeta(row.id)}
                      </td>
                      <td className="px-2 py-3 text-center border-l border-gray-100 dark:border-dark-border/40">
                        <div
                          className="font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap"
                          title={atendimentoTexto(ehExterno(row.type)).clientes}
                        >
                          {atendimentosValor(row.clientesAtendidos)}
                        </div>
                        {(row.clientesAtendidos > 0 ||
                          atendimentos === null ||
                          atendimentosErro) && (
                          <div className="whitespace-nowrap text-[10px] leading-tight text-gray-500 dark:text-dark-text-secondary">
                            {/* "93 conversaram" numa linha so, mesmo tamanho
                                das outras linhas pequenas, com um respiro
                                abaixo do numero (16/12). */}
                            {atendimentosSub(
                              row.clientesConversaram,
                              ehExterno(row.type),
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-3 text-center whitespace-nowrap border-l border-gray-100 dark:border-dark-border/40">
                        <span
                          className={`font-semibold ${row.emAtrasoVisitas > 0 ? "text-red-600 dark:text-red-400" : ""}`}
                        >
                          {fmtNum(row.emAtrasoVisitas)}
                        </span>
                      </td>
                      <td className="px-2 py-3 text-center whitespace-nowrap font-semibold">
                        {fmtNum(row.agendadasQtd)}
                      </td>
                      <td className="px-2 py-3 text-center whitespace-nowrap">
                        <div className="font-semibold">
                          {fmtNum(row.realizadasQtd)}
                        </div>
                        {row.naoEncontradoQtd > 0 && (
                          <div className="text-[10px] leading-tight text-gray-500 dark:text-dark-text-secondary">
                            {fmtNum(row.naoEncontradoQtd)} não
                            <br />
                            encontrado
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-3 text-center whitespace-nowrap">
                        <div className="font-semibold">
                          {fmtNum(row.reagendadasQtd)}
                        </div>
                        {row.reincidentes.length > 0 && (
                          <div className="text-[10px] leading-tight text-amber-700 dark:text-amber-400">
                            {row.reincidentes.length}{" "}
                            {row.reincidentes.length === 1
                              ? "cliente"
                              : "clientes"}
                            <br />
                            3x ou mais
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-3 text-center whitespace-nowrap font-semibold">
                        {fmtNum(row.resumo.clientes.semAgendamento)}
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td
                        colSpan={11}
                        className="px-3 py-10 text-center text-sm text-gray-500 dark:text-dark-text-secondary"
                      >
                        Nenhum cobrador encontrado para esse filtro.
                      </td>
                    </tr>
                  )}
                  {rodapeCobradores && (
                    <tr className="bg-amber-50/40 dark:bg-amber-900/5">
                      <td className="px-2 py-3" />
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="font-medium text-amber-700 dark:text-amber-400">
                          Sem cobrador
                        </div>
                        <div className="text-[10px] text-gray-500 dark:text-dark-text-secondary">
                          clientes fora da carteira de todos
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <div className="font-semibold">
                          {fmtNum(clientesComSaldo(rodapeCobradores.sem))}
                        </div>
                        {rodapeCobradores.sem.clientes.emAtraso > 0 && (
                          <div className="text-[10px] text-red-600 dark:text-red-400">
                            {fmtNum(rodapeCobradores.sem.clientes.emAtraso)} em
                            atraso
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap border-l border-gray-100 dark:border-dark-border/40">
                        <div className="font-semibold">
                          {formatCurrency(
                            rodapeCobradores.sem.carteira.vencido +
                              rodapeCobradores.sem.carteira.aVencer,
                            false,
                          )}
                        </div>
                        <div className="text-[10px] text-red-600 dark:text-red-400">
                          {formatCurrency(
                            rodapeCobradores.sem.carteira.vencido,
                            false,
                          )}{" "}
                          vencido
                        </div>
                        <div className="text-[10px] text-gray-500 dark:text-dark-text-secondary">
                          {formatCurrency(
                            rodapeCobradores.sem.carteira.aVencer,
                            false,
                          )}{" "}
                          a vencer
                        </div>
                      </td>
                      {/* Sem cobrador nao registra recebido, atendimento nem
                          agenda. */}
                      {Array.from({ length: 7 }, (_, i) => (
                        <td
                          key={i}
                          className={`px-3 py-3 text-center text-gray-300 dark:text-dark-text-secondary/50 ${i === 1 || i === 2 ? "border-l border-gray-100 dark:border-dark-border/40" : ""}`}
                        >
                          —
                        </td>
                      ))}
                    </tr>
                  )}
                </tbody>
                {rodapeCobradores && (
                  <tfoot className="border-t-2 border-gray-300 dark:border-dark-border bg-gray-50 dark:bg-dark-bg/50 text-gray-900 dark:text-dark-text">
                    <tr>
                      <td className="px-2 py-3" />
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="font-bold">Total</div>
                        <div className="text-[10px] text-gray-500 dark:text-dark-text-secondary">
                          cliente com 2 cobradores conta 1 vez
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <div className="font-bold">
                          {fmtNum(clientesComSaldo(rodapeCobradores.total))}
                        </div>
                        {rodapeCobradores.total.clientes.emAtraso > 0 && (
                          <div className="text-[10px] text-red-600 dark:text-red-400">
                            {fmtNum(rodapeCobradores.total.clientes.emAtraso)}{" "}
                            em atraso
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap border-l border-gray-100 dark:border-dark-border/40">
                        <div className="font-bold">
                          {formatCurrency(
                            rodapeCobradores.total.carteira.vencido +
                              rodapeCobradores.total.carteira.aVencer,
                            false,
                          )}
                        </div>
                        <div
                          className="text-[10px] text-red-600 dark:text-red-400"
                          title={formatCurrency(
                            rodapeCobradores.total.carteira.vencido,
                          )}
                        >
                          {formatValorCurto(
                            rodapeCobradores.total.carteira.vencido,
                          )}{" "}
                          vencido
                        </div>
                        <div
                          className="text-[10px] text-gray-500 dark:text-dark-text-secondary"
                          title={formatCurrency(
                            rodapeCobradores.total.carteira.aVencer,
                          )}
                        >
                          {formatValorCurto(
                            rodapeCobradores.total.carteira.aVencer,
                          )}{" "}
                          a vencer
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <div
                          className={`font-bold text-green-600 dark:text-green-400 ${atribuicoesProntas ? "" : "animate-pulse"}`}
                        >
                          {fmtRecebido(somaCobradores.recebido)}
                        </div>
                        <div
                          className="text-[10px] text-gray-500 dark:text-dark-text-secondary"
                          title={formatCurrency(somaCobradores.previstaValor)}
                        >
                          {formatValorCurto(somaCobradores.previstaValor)}{" "}
                          ainda vence
                        </div>
                      </td>
                      <td
                        className="px-2 py-3 text-center whitespace-nowrap border-l border-gray-100 dark:border-dark-border/40"
                        title="Soma dos cobradores: cliente atendido por 2 cobradores conta nos dois"
                      >
                        <div className="font-bold text-blue-600 dark:text-blue-400">
                          {atendimentosValor(somaCobradores.atendidos)}
                        </div>
                      </td>
                      <td className="px-2 py-3 text-center whitespace-nowrap border-l border-gray-100 dark:border-dark-border/40">
                        <span
                          className={`font-bold ${somaCobradores.emAtrasoVisitas > 0 ? "text-red-600 dark:text-red-400" : ""}`}
                        >
                          {fmtNum(somaCobradores.emAtrasoVisitas)}
                        </span>
                      </td>
                      <td className="px-2 py-3 text-center whitespace-nowrap font-bold">
                        {fmtNum(somaCobradores.agendadas)}
                      </td>
                      <td className="px-2 py-3 text-center whitespace-nowrap">
                        <div className="font-bold">
                          {fmtNum(somaCobradores.realizadas)}
                        </div>
                        {somaCobradores.naoEncontrado > 0 && (
                          <div className="text-[10px] leading-tight text-gray-500 dark:text-dark-text-secondary">
                            {fmtNum(somaCobradores.naoEncontrado)} não
                            <br />
                            encontrado
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-3 text-center whitespace-nowrap font-bold">
                        {fmtNum(somaCobradores.reagendadas)}
                      </td>
                      <td
                        className="px-2 py-3 text-center whitespace-nowrap font-bold"
                        title="Dos cobradores da lista (os sem cobrador não entram aqui)"
                      >
                        {fmtNum(rodapeCobradores.total.clientes.semAgendamento)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
          </>
          )}
        </>
      )}

      {aba === "loja" && (
        <ResumoPorLoja
          dateFrom={dateFrom}
          dateTo={dateTo}
          today={today}
          acionados={empresaAcionados}
          registradosCobrador={empresaRegistrados}
          registradoPorCliente={registradoPorCliente}
          registradoCarregando={!atribuicoesProntas || !acordoPagosProntos}
          modo={modo}
          onModo={setModo}
        />
      )}

      {porLojaAlvo &&
        (() => {
          const row =
            porLojaAlvo === "todos"
              ? null
              : rows.find((r) => r.id === porLojaAlvo);
          if (porLojaAlvo !== "todos" && !row) return null;
          return (
            <RecebidoPorLojaModal
              titulo={`${row ? row.name : rows.length === 1 ? rows[0].name : `${rows.length} cobradores`} · ${rotuloPeriodo(dateFrom, dateTo, today)}`}
              porLoja={row ? row.recebidoPorLoja : recebidoGeral.porLoja}
              onClose={() => setPorLojaAlvo(null)}
            />
          );
        })()}

      {clientesAlvo && (
        <ListaClientesRecebido
          titulo={`Clientes do recebido · ${
            clientesAlvo === "todos"
              ? rows.length === 1
                ? rows[0].name
                : `${rows.length} cobradores`
              : (nomePorIdOrigem.get(clientesAlvo) ?? "")
          } · ${rotuloPeriodo(dateFrom, dateTo, today)}`}
          linhas={clientesDoAlvo}
          nomeCobrador={clientesAlvo === "todos" ? nomePorIdOrigem : undefined}
          onClose={() => setClientesAlvo(null)}
        />
      )}

      {saidasCobrador && (
        <SaidasSemAcaoModal
          cobrador={saidasCobrador}
          saidas={saidasPorCobrador.get(saidasCobrador.id) ?? []}
          users={users}
          onClose={() => setSaidasCobradorId(null)}
          onDevolvido={recarregarSaidas}
        />
      )}

      {detalheCobrador && (
        <CollectorPerformanceModal
          isOpen
          onClose={() => setDetalheCobradorId(null)}
          collector={{
            collectorId: detalheCobrador.id,
            collectorName: detalheCobrador.name,
            collectorType: detalheCobrador.type,
          }}
        />
      )}

      {scheduleVisitCollectorId && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
          onClick={() => setScheduleVisitCollectorId(null)}
        >
          <div
            className="rounded-2xl max-w-4xl xl:max-w-7xl w-full max-h-[95vh] overflow-y-auto minimal-scrollbar pr-4 xl:pr-0 xl:p-4 xl:bg-gray-50 dark:xl:bg-dark-bg"
            onClick={(e) => e.stopPropagation()}
          >
            <VisitScheduler
              collectorId={scheduleVisitCollectorId}
              onClose={() => setScheduleVisitCollectorId(null)}
            />
          </div>
        </div>
      )}

      {scheduleContactCollectorId && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
          onClick={() => setScheduleContactCollectorId(null)}
        >
          <div
            className="flex w-full max-w-5xl justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <ContactScheduler
              collectorId={scheduleContactCollectorId}
              onClose={() => setScheduleContactCollectorId(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default CollectorsSummary;
