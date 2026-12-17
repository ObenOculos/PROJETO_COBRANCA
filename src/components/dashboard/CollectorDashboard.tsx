import React, { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { supabase } from "../../lib/supabase";
import { USER_TYPE_LABELS, isWalletCollectorType } from "../../config/profiles";
import {
  Target,
  Clock,
  CheckCircle,
  UserCheck,
  Users,
  Calendar,
  Trophy,
  Diamond,
  Medal,
  Award,
  Flame,
  Sun,
  CalendarDays,
  CalendarRange,
  TrendingUp,
  Zap,
  Rocket,
  ThumbsUp,
  AlertCircle,
  MessageSquare,
  ChevronDown,
  ChevronUp,
  Settings,
  Handshake,
  Copy,
  Check,
  Phone,
  X,
  Eye,
  EyeOff,
  CalendarClock,
  AlertTriangle,
  Hourglass,
  SkipForward,
  ShieldAlert,
  Repeat,
  Store,
  ChevronLeft,
  ChevronRight,
  Percent,
} from "lucide-react";
import FilterBar from "../common/FilterBar";
import { CollectionTable, CollectionTableRef } from "./CollectionTable";
import RouteMap from "./RouteMap";
import PagosNaLojaLista from "./PagosNaLojaLista";
import AtribuirPagamentoModal from "./AtribuirPagamentoModal";
import {
  listarPagosNaLojaPediveis,
  PagoNaLojaPedivel,
} from "../../services/atribuicoesPagamento";
import VisitScheduler from "./VisitScheduler";
import RadialApprovalChart from "./RadialApprovalChart";
import TabTransition from "../common/TabTransition";
import { useCollection } from "../../contexts/CollectionContext";
import { useAuth } from "../../contexts/AuthContext";
import {
  formatCurrency,
  calculateOverdueDays,
  formatHorario,
} from "../../utils/formatters";
import { FilterOptions, ClientGroup, User, ScheduledVisit } from "../../types";
import { Notification } from "../../contexts/NotificationContext";
import { resolveSaleKey, valorRecebidoTotal } from "../../filters/sales";
import { metaDoMes } from "../../filters/metas";
import {
  hasOpenBalance,
  hasInstallmentBalance,
  clientMaxOverdueDays,
  clientBalanceSplit,
  clientReferenceStore,
  clientStoresForDisplay,
  ClientBalanceSplit,
  QUITADO_VISIVEL_DIAS,
  dataQuitacao,
} from "../../filters/clientStatus";
import { encargoCliente, EncargoCliente } from "../../filters/encargos";
import { abrirWhatsApp } from "../../utils/whatsapp";
import {
  priorityBucket,
  PRIORITY_COLOR_CLASSES,
  URGENTE_SAIDA_CARTEIRA_DIAS,
  diasAteSairDasRegras,
} from "../../filters/priority";
import {
  ATTEMPT_RESULT_LABELS,
  SEM_CONTATO_DIAS,
  ULTIMO_CONTATO_JANELA_DIAS,
  EFFECTIVE_ATTEMPT_RESULT_LIST,
  notaContatoExibicao,
  countsTowardVisitsGoal,
} from "../../config/collectionAttempts";

import {
  MOTIVO_ADIAMENTO_LABEL,
  MOTIVO_ADIAMENTO_SELO,
  MotivoAdiamento,
  TurnoFila,
  UrgenciaLote,
  filaLigada,
  montarLoteFila,
  tamanhoDoLote,
  turnoDaFila,
} from "../../filters/filaCobranca";
import { AdiamentoDoDia, useFilaAdiamentos } from "../../hooks/useFilaAdiamentos";
import { EsperaFila, useFilaEspera } from "../../hooks/useFilaEspera";
import { textoEsperaFila } from "../../config/reincidencia";
import { useFilaLote } from "../../hooks/useFilaLote";
import { agendadosDaqui, useAgendaPeriodo } from "../../hooks/useAgendaPeriodo";
import { comRetentativa } from "../../utils/supabaseRetry";

import LogContactModal from "./LogContactModal";
import CancelContactModal from "./CancelContactModal";
import ContactScheduler from "./ContactScheduler";
import MeuDesempenho, { FiltroDesempenho } from "./MeuDesempenho";
import ClientDetailModal from "./ClientDetailModal";
import AcordoModal, { type SimulacaoAcordo } from "./AcordoModal";
import SimularAcordoModal from "./SimularAcordoModal";
import AcordoDetailModal from "./AcordoDetailModal";
import InfoDica from "../common/InfoDica";

// Lucide so tem icones genericos (sem logos de marca); o WhatsApp precisa
// do glifo reconhecivel pro botao de contato, entao fica inline em vez de
// puxar um pacote so por isso.
const WhatsAppIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.48 1.32 5L2 22l5.25-1.38a9.88 9.88 0 0 0 4.79 1.22h.01c5.46 0 9.9-4.45 9.9-9.91C21.96 6.47 17.5 2 12.04 2zm5.84 14.19c-.25.7-1.45 1.33-2 1.42-.52.08-1.17.11-1.89-.12-.44-.14-1-.32-1.72-.63-3.03-1.31-5-4.37-5.15-4.57-.15-.2-1.23-1.63-1.23-3.11 0-1.48.78-2.21 1.06-2.51.27-.3.6-.37.8-.37.2 0 .4 0 .57.01.18.01.43-.07.67.51.25.6.86 2.08.93 2.23.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.31.4-.45.54-.15.15-.3.31-.13.6.17.3.76 1.25 1.63 2.02 1.12 1 2.06 1.31 2.36 1.46.3.15.47.13.65-.08.18-.2.76-.88.96-1.18.2-.3.4-.25.68-.15.28.1 1.77.84 2.07.99.3.15.5.22.57.35.08.13.08.73-.17 1.43z" />
  </svg>
);
import {
  todayLocalStr,
  addDaysLocalStr,
  isVisitOverdue,
} from "../../config/visitStatus";

/** Dias de calendario entre duas datas YYYY-MM-DD (b - a). */
const diasEntre = (a: string, b: string): number => {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
};

/** Selo da escada da fila (por que o cliente voltou / limbo do gestor). */
const seloEspera = (e: EsperaFila): string =>
  textoEsperaFila(
    e.tentativas,
    Math.max(0, diasEntre(e.ultimaTentativa, todayLocalStr())),
    e.emLimbo,
  );

const toDate = (dateInput: string | Date | null | undefined): Date | null => {
  if (!dateInput) return null;
  if (dateInput instanceof Date) return new Date(dateInput);
  if (typeof dateInput === "string") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
      return new Date(dateInput + "T00:00:00");
    }
  }
  return new Date(dateInput);
};

const INITIAL_CARD_IDS = [
  "clients",
  "sales",
  "visits",
  "schedulesByCity",
  "clientsByCity",
];

/** Ultima interacao do cliente (qualquer resultado) + o ultimo contato
 * EFETIVO (falou com o cliente: promessa, pagamento, recusa, acordo...).
 * O efetivo decide "Ja contatados" (e quem fica fora do proximo lote da
 * fila); tentativa sem sucesso (nao atendeu, ocupado, telefone errado,
 * mensagem enviada) mostra o selo "Tentou hoje". A promessa vem do efetivo, para uma
 * tentativa sem sucesso depois nao apagar a data prometida. */
interface UltimoContato {
  note: string;
  date: Date;
  result: string;
  nextActionDate: string | null;
  efetivo: { date: Date; result: string; nextActionDate: string | null } | null;
}

// Busca em lotes porque .in() tem limite pratico de tamanho de URL/query.
const chunk = <T,>(arr: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

// Cobrador de carteira em duas telas (item 40, 2026-11-10, orientacao do
// gestor -- substitui a Agenda de 3 abas do item 38):
//  - "Fila de Cobranca": o trabalho do dia. Compromissos com data (contato
//    agendado, promessa vencendo) no topo, fora da contagem; abaixo, o LOTE
//    montado pela regra do gestor (faixas intercaladas, alerta primeiro
//    dentro da faixa). O proximo lote so vem com este todo finalizado
//    (qualquer registro conta -- ver fila_item_finalizado no banco).
//  - "Carteira completa": consulta de todos os clientes, com os filtros que
//    eram abas da Agenda (Para hoje, Sem contato, Ja contatados) e faixa.
type MotivoParaHoje = "agendado" | "promessa" | "quebrado" | "urgente";
type SituacaoCarteira =
  | "todos"
  | "paraHoje"
  | "atendidosHoje"
  | "atendidosSemana"
  | "semAtendimento"
  | "quitados"
  | "pagouNaLoja"
  | "agendados";
type QuandoAgendado = "todos" | "hoje" | "amanha" | "semana" | "depois";
type FaixaCarteira = "todas" | "critical" | "high" | "medium" | "low" | "emDia";

// Colunas ordenaveis, compartilhadas pela tabela da Carteira completa e
// pelas listas da Fila (mesmo cabecalho nos dois, ver WalletTableHead).
type WalletSortKey =
  | "cliente"
  | "ultimaInteracao"
  | "retorno"
  | "atraso"
  | "valorPendente";

interface SortableThProps {
  /** Um ou dois criterios na mesma coluna (colunas fundidas: "Ultimo ·
   * Proximo", "Deve · Atraso"); cada rotulo ordena pelo seu. */
  partes: { label: string; sortKeyName: WalletSortKey }[];
  align?: "left" | "right";
  widthClass?: string;
  activeKey: WalletSortKey | null;
  dir: "asc" | "desc";
  /** Sem onSort a coluna nao e clicavel (lista da Fila). */
  onSort?: (key: WalletSortKey) => void;
}

const SortableTh: React.FC<SortableThProps> = ({
  partes,
  align = "left",
  widthClass,
  activeKey,
  dir,
  onSort,
}) => (
  <th
    className={`px-4 py-3 select-none ${align === "right" ? "text-right" : ""} ${
      widthClass ?? ""
    }`}
  >
    <span
      className={`inline-flex items-center gap-1.5 ${
        align === "right" ? "justify-end" : ""
      }`}
    >
      {partes.map((parte, i) => (
        <React.Fragment key={parte.sortKeyName}>
          {i > 0 && <span className="text-gray-300">·</span>}
          <span
            className={`inline-flex items-center gap-0.5 ${
              onSort ? "cursor-pointer hover:text-indigo-600 transition-colors" : ""
            } ${activeKey === parte.sortKeyName ? "text-indigo-600" : ""}`}
            onClick={onSort ? () => onSort(parte.sortKeyName) : undefined}
          >
            {parte.label}
            {activeKey === parte.sortKeyName &&
              (dir === "asc" ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              ))}
          </span>
        </React.Fragment>
      ))}
    </span>
  </th>
);

interface WalletTableHeadProps {
  sortKey: WalletSortKey | null;
  sortDir: "asc" | "desc";
  onSort?: (key: WalletSortKey) => void;
}

// Cabecalho reusado pela tabela da "Carteira completa" (clicavel) e pelas
// listas da Fila (sem clique) -- mesmas colunas nos dois lugares.
// 4 colunas (03/12): "Ultima interacao" + "Proximo passo" viraram Contato e
// "Atraso" + "Em atraso" viraram Deve -- a tabela de 6 colunas passava de
// 1.700px e rolava para o lado ate em tela de 1920px.
const WalletTableHead: React.FC<WalletTableHeadProps> = ({
  sortKey,
  sortDir,
  onSort,
}) => (
  <thead>
    <tr className="bg-gray-50/50 dark:bg-dark-bg-secondary text-[11px] font-bold text-gray-400 tracking-wide">
      <SortableTh
        partes={[{ label: "Cliente", sortKeyName: "cliente" }]}
        activeKey={sortKey}
        dir={sortDir}
        onSort={onSort}
      />
      <SortableTh
        partes={[
          { label: "Último contato", sortKeyName: "ultimaInteracao" },
          { label: "Próximo", sortKeyName: "retorno" },
        ]}
        activeKey={sortKey}
        dir={sortDir}
        onSort={onSort}
      />
      <SortableTh
        partes={[
          { label: "Deve", sortKeyName: "valorPendente" },
          { label: "Atraso", sortKeyName: "atraso" },
        ]}
        align="right"
        activeKey={sortKey}
        dir={sortDir}
        onSort={onSort}
      />
      <th className="px-4 py-3 text-right">Ações</th>
    </tr>
  </thead>
);

/** Canal que o cobrador acabou de usar (botao Telefone/WhatsApp da linha):
 * o Atender abre ja com ele marcado. */
type CanalUsado = "ligacao" | "whatsapp";

interface InternalCollectorWalletProps {
  clientGroups: any[];
  user: any;
  monthlyGoals: any[];
  myCollections: any[];
  onOpenLog: (client: any, canal?: CanalUsado) => void;
  onOpenDetail: (client: any) => void;
  onOpenAcordo: (client: ClientGroup) => void;
  /** Muda a cada registro feito nos modais (Atender, acordo, detalhe): o
   * lote da fila relê a situação dos clientes. */
  versaoRegistros: number;
}

const InternalCollectorWallet: React.FC<InternalCollectorWalletProps> = ({
  clientGroups,
  user,
  monthlyGoals,
  myCollections,
  onOpenLog,
  onOpenDetail,
  onOpenAcordo,
  versaoRegistros,
}) => {
  const {
    getAcordoAtivoDoCliente,
    getAcordoQuebradoDoCliente,
    getFilteredCollections,
    salePayments,
    collectorOverdueRanges,
    acordoAtivoOverdueMap,
    acordos,
    scheduledVisits,
    users,
    // Carga dos titulos em andamento: o lote da fila so e montado com a
    // carteira inteira em maos.
    loading: carregandoTitulos,
  } = useCollection();
  // Janela do quitado na Carteira completa = o prazo em que ele sai da
  // carteira deste cobrador (cadastro, padrao 7; rotina das 7h, 01/12).
  const diasQuitadoVisivel =
    users.find((u) => u.id === user.id)?.diasQuitadoNaCarteira ??
    QUITADO_VISIVEL_DIAS;

  // Fila de Cobranca (item 39): "deixar para depois" do dia e o turno
  // (manha/tarde) que a fila do gestor usa -- reavaliado a cada minuto para
  // a lista mudar sozinha as 12h.
  const {
    adiamentos,
    adiar,
    carregado: adiamentosCarregados,
  } = useFilaAdiamentos(user?.id);
  // Escada da fila (2026-11-19): cliente sem retorno volta em 15/15/30/30
  // dias e, na 5a tentativa, vai para o limbo do gestor.
  const { espera: esperaFila, carregado: esperaCarregada } = useFilaEspera(
    user?.id,
    versaoRegistros,
  );
  const [turnoFila, setTurnoFila] = useState<TurnoFila>(() => turnoDaFila());
  useEffect(() => {
    const t = window.setInterval(() => setTurnoFila(turnoDaFila()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const [adiandoGroup, setAdiandoGroup] = useState<ClientGroup | null>(null);

  // Depois de tocar em WhatsApp, o cobrador sai para a conversa (outra aba
  // ou o app). Quando ele volta para esta tela, o Atender abre sozinho para
  // registrar como foi -- sem isso o contato acontecia e nao era registrado.
  const pendenteAtender = useRef<{
    group: ClientGroup;
    canal: CanalUsado;
    desde: number;
  } | null>(null);
  useEffect(() => {
    const aoVoltar = () => {
      if (document.visibilityState !== "visible") return;
      const pend = pendenteAtender.current;
      if (!pend || Date.now() - pend.desde < 1500) return;
      pendenteAtender.current = null;
      onOpenLog(pend.group, pend.canal);
    };
    window.addEventListener("focus", aoVoltar);
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      window.removeEventListener("focus", aoVoltar);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [onOpenLog]);
  const aposContato = React.useCallback(
    (group: ClientGroup, canal: CanalUsado) => {
      if (canal === "whatsapp") {
        pendenteAtender.current = { group, canal, desde: Date.now() };
      } else {
        onOpenLog(group, canal);
      }
    },
    [onOpenLog],
  );

  // Contato (ligacao/whatsapp) agendado em aberto, por cliente -- equivalente
  // ao agendamento do cobrador externo, mas so os canais de carteira (visita
  // presencial e do VisitScheduler, nao aparece aqui). No maximo 1 por
  // cliente (uniq_active_visit_per_client ja garante isso no banco).
  const scheduledContactByDocument = useMemo(() => {
    const map = new Map<string, ScheduledVisit>();
    scheduledVisits.forEach((v) => {
      if (
        v.collectorId === user?.id &&
        v.channel &&
        v.channel !== "presencial" &&
        v.status === "agendada"
      ) {
        map.set(v.clientDocument, v);
      }
    });
    return map;
  }, [scheduledVisits, user?.id]);
  const [walletTab, setWalletTab] = useState<"fila" | "carteira">("fila");
  // Filtros da Carteira completa (eram as abas da Agenda).
  const [situacaoCarteira, setSituacaoCarteira] =
    useState<SituacaoCarteira>("todos");
  const [faixaCarteira, setFaixaCarteira] = useState<FaixaCarteira>("todas");
  // Recorte por data dentro do filtro Agendados (Hoje, Amanha...).
  const [quandoAgendado, setQuandoAgendado] = useState<QuandoAgendado>("todos");
  // Filtro "Pagou na loja" (2026-11-23): o que o cobrador ainda pode pedir
  // ao gestor. Lido so com a Carteira completa aberta (e de novo ao fechar o
  // pedido); vem dos contatos dele, inclui cliente que saiu da carteira.
  const [pagosLoja, setPagosLoja] = useState<PagoNaLojaPedivel[]>([]);
  const [pedidoLoja, setPedidoLoja] = useState<{
    document: string;
    client: string;
  } | null>(null);
  const [versaoPagosLoja, setVersaoPagosLoja] = useState(0);
  // Modo foco: oculta os cards de desempenho (Recuperação do Mês, Total de
  // Clientes etc.) pra sobrar só a lista de trabalho. Preferencia pessoal de
  // tela, guardada no navegador -- nao sincroniza entre dispositivos.
  const [focusMode, setFocusMode] = useState(() => {
    try {
      return localStorage.getItem("wallet_focus_mode") === "1";
    } catch {
      return false;
    }
  });
  const toggleFocusMode = () => {
    setFocusMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("wallet_focus_mode", next ? "1" : "0");
      } catch {
        // armazenamento indisponivel (aba anonima, etc.) -- so nao persiste
      }
      return next;
    });
  };
  // Filtro único da Carteira completa, reaproveitando o
  // motor do FilterBar/getFilteredCollections da tela de Cobrança -- ele
  // filtra por título; aqui a tabela é por cliente, então o resultado vira
  // um conjunto de documentos usado pra recortar openClientGroups.
  const [walletFilters, setWalletFilters] = useState<FilterOptions>({});

  // Numero do acordo (prefixo do id, mesmo formato do Termo em PDF -- ver
  // src/utils/termoAcordo.ts) buscavel pelo MESMO campo de busca da carteira,
  // igual a pesquisar o CPF do cliente: um termo de 6+ caracteres que bate
  // com o prefixo de algum acordo vira a busca pelo documento do cliente
  // daquele acordo -- o cliente aparece na lista normal (com o badge "Em
  // acordo" de sempre), sem indicador/UI diferenciado.
  const walletFiltersParaFiltragem = useMemo(() => {
    const termo = (walletFilters.search || "").trim().toUpperCase();
    if (termo.length < 6) return walletFilters;
    const acordoMatch = acordos.find((a) => a.id.toUpperCase().startsWith(termo));
    if (!acordoMatch) return walletFilters;
    return { ...walletFilters, search: acordoMatch.clientDocument };
  }, [walletFilters, acordos]);

  const [currentPage, setCurrentPage] = useState(1);
  const [copiedDoc, setCopiedDoc] = useState<string | null>(null);
  const itemsPerPage = 10;

  const copyDocument = (document: string) => {
    navigator.clipboard.writeText(document);
    setCopiedDoc(document);
    setTimeout(() => setCopiedDoc((prev) => (prev === document ? null : prev)), 1500);
  };

  // Ultimo contato registrado por cliente (collection_attempts, ver
  // LogContactModal.tsx). Antes lia de scheduled_visits (visita falsa com
  // status "realizada") -- buscado a parte aqui porque o CollectionContext
  // nao carrega collection_attempts globalmente.
  type TentativaResumo = {
    date: string;
    result: string;
    notes: string | null;
    nextActionDate: string | null;
  };
  const [attemptsByCollection, setAttemptsByCollection] = useState<
    Record<string, TentativaResumo & { efetivo: TentativaResumo | null }>
  >({});
  // Ja leu os contatos? O lote da fila so e montado depois (senao entraria
  // quem foi contatado ontem).
  const [attemptsCarregados, setAttemptsCarregados] = useState(false);
  const [attemptsFalharam, setAttemptsFalharam] = useState(false);

  // Clientes deste cobrador que ja quitaram tudo, com o dia da quitacao. O
  // contexto carrega os quitados do cobrador de carteira junto com a
  // carteira (carregarQuitadosDoCobrador). Os dos ultimos
  // QUITADO_VISIVEL_DIAS dias ficam na Carteira completa com o selo
  // "Quitado"; os mais antigos, so pela busca. Nunca entram na Fila, no
  // painel nem nas contagens de saldo (2026-11-13).
  const quitadoEmPorDocumento = useMemo(() => {
    const mapa = new Map<string, string | null>();
    clientGroups.forEach((g) => {
      if (!hasOpenBalance(g.pendingValue)) mapa.set(g.document, dataQuitacao(g));
    });
    return mapa;
  }, [clientGroups]);
  const desdeQuitado = addDaysLocalStr(todayLocalStr(), -diasQuitadoVisivel);
  const quitadoRecente = React.useCallback(
    (doc: string) => (quitadoEmPorDocumento.get(doc) ?? "") >= desdeQuitado,
    [quitadoEmPorDocumento, desdeQuitado],
  );

  useEffect(() => {
    // Todos os titulos dos clientes que ainda devem -- inclusive os ja
    // pagos: o atendimento pode ter sido gravado num titulo quitado (ex.:
    // "diz que ja pagou") e, lendo so os em aberto, sumia da lista
    // (2026-11-12). Mais os quitados recentes, que aparecem na Carteira
    // completa (filtro "Atendidos hoje" e coluna "Ultima interacao").
    const docsEmAberto = new Set(
      (myCollections || [])
        .filter(
          (c) =>
            hasInstallmentBalance(c) ||
            (!!c.documento && quitadoRecente(c.documento)),
        )
        .map((c) => c.documento)
        .filter(Boolean),
    );
    const ids = Array.from(
      new Set(
        (myCollections || [])
          .filter((c) => c.documento && docsEmAberto.has(c.documento))
          .map((c) => c.id_parcela?.toString())
          .filter((id): id is string => Boolean(id)),
      ),
    );
    if (ids.length === 0) {
      setAttemptsByCollection({});
      setAttemptsCarregados(true);
      return;
    }
    // Releitura (carteira mudou): ate terminar, os contatos em maos sao da
    // carga anterior -- o lote da fila espera.
    setAttemptsCarregados(false);
    setAttemptsFalharam(false);
    let cancelled = false;
    (async () => {
      const map: Record<
        string,
        TentativaResumo & { efetivo: TentativaResumo | null }
      > = {};
      // O banco devolve, por titulo em aberto, so o ultimo contato e o
      // ultimo efetivo (RPC ultimos_contatos_titulos, migration
      // 20261111000005). Antes a tela lia todas as linhas de
      // collection_attempts da carteira e escolhia aqui -- com o historico
      // do Cedrus importado eram 2-4,5 mil linhas por cobrador.
      // `date` e text YYYY-MM-DD: comparacao de string serve.
      const desde = addDaysLocalStr(todayLocalStr(), -ULTIMO_CONTATO_JANELA_DIAS);
      // No maximo 2 linhas por titulo: lotes de 450 ficam abaixo do limite de
      // 1000 linhas por resposta do PostgREST. Lotes em paralelo.
      const respostas = await Promise.all(
        chunk(ids, 450).map((batch) =>
          comRetentativa(() =>
            supabase.rpc("ultimos_contatos_titulos", {
              p_ids: batch,
              p_desde: desde,
              p_efetivos: EFFECTIVE_ATTEMPT_RESULT_LIST,
            }),
          ),
        ),
      );
      for (const { data, error } of respostas) {
        if (error) {
          // Sem os contatos de um lote nao da para saber quem ja foi
          // contatado: nao libera o lote da fila com dado faltando.
          console.error("Erro ao buscar últimos contatos da carteira:", error);
          if (!cancelled) setAttemptsFalharam(true);
          return;
        }
        (data || []).forEach((row) => {
          const resumo: TentativaResumo = {
            date: row.date,
            result: row.result,
            notes: row.notes,
            nextActionDate: row.next_action_date,
          };
          const atual = map[row.collection_id] ?? {
            ...resumo,
            efetivo: null,
          };
          if (row.papel === "ultimo") {
            map[row.collection_id] = { ...resumo, efetivo: atual.efetivo };
          } else {
            map[row.collection_id] = { ...atual, efetivo: resumo };
          }
        });
      }
      if (!cancelled) {
        setAttemptsByCollection(map);
        setAttemptsCarregados(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [myCollections, versaoRegistros, user?.type, quitadoRecente]);

  // Pagamento de parcela de acordo registrado por ESTE cobrador neste mes.
  // Nao vem de `salePayments` (sale_payments) -- registrar_pagamento_acordo
  // so grava em acordo_pagamentos e espelha o saldo em BANCO_DADOS, nunca
  // cria linha em sale_payments (migration 20261031000001). Sem somar isto
  // aparte, "Recuperacao do Mes" ficaria sem o que vem de acordo.
  const [acordoPagamentosMes, setAcordoPagamentosMes] = useState(0);
  useEffect(() => {
    if (!user?.id) {
      setAcordoPagamentosMes(0);
      return;
    }
    let cancelled = false;
    const mesAtual = todayLocalStr().slice(0, 7);
    (async () => {
      // data_pagamento aqui e sempre YYYY-MM-DD (gravada via todayLocalStr
      // no AcordoDetailModal, nunca o texto livre de BANCO_DADOS), entao
      // comparar por prefixo do mes e seguro.
      const { data, error } = await supabase
        .from("acordo_pagamentos")
        .select("valor_pago, data_pagamento")
        .eq("collector_id", user.id)
        .gte("data_pagamento", `${mesAtual}-01`);
      if (error) {
        console.error("Erro ao buscar pagamentos de acordo do mês:", error);
        return;
      }
      if (!cancelled) {
        setAcordoPagamentosMes(
          (data || [])
            .filter((p) => p.data_pagamento.startsWith(mesAtual))
            .reduce((sum, p) => sum + Number(p.valor_pago), 0),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, versaoRegistros]);

  const lastContacts = useMemo(() => {
    const map: Record<string, UltimoContato> = {};
    (myCollections || []).forEach((c) => {
      if (!c.documento || !c.id_parcela) return;
      const attempt = attemptsByCollection[c.id_parcela.toString()];
      if (!attempt) return;
      const date = new Date(attempt.date + "T00:00:00");
      const current = map[c.documento];
      if (!current || date > current.date) {
        map[c.documento] = {
          note: notaContatoExibicao(attempt.notes),
          date,
          result: attempt.result,
          nextActionDate: attempt.nextActionDate,
          efetivo: current?.efetivo ?? null,
        };
      }
      const alvo = map[c.documento];
      if (attempt.efetivo) {
        const dataEfetivo = new Date(attempt.efetivo.date + "T00:00:00");
        if (!alvo.efetivo || dataEfetivo > alvo.efetivo.date) {
          alvo.efetivo = {
            date: dataEfetivo,
            result: attempt.efetivo.result,
            nextActionDate: attempt.efetivo.nextActionDate,
          };
        }
      }
    });
    return map;
  }, [myCollections, attemptsByCollection]);

  // Situacao de contato do cliente pela ULTIMA interacao registrada
  // (lastContacts, mesma fonte da coluna "Ultima interacao"): hoje, nos
  // ultimos SEM_CONTATO_DIAS dias, ou sem contato recente. Decide quem pode
  // entrar no lote da Fila e os filtros "Sem contato" / "Ja contatados".
  const interacaoDoCliente = React.useCallback(
    (documento: string): "hoje" | "semana" | "sem" => {
      const efetivo = lastContacts[documento]?.efetivo;
      if (!efetivo) return "sem";
      const hojeData = new Date(todayLocalStr() + "T00:00:00");
      const dias = Math.floor(
        (hojeData.getTime() - efetivo.date.getTime()) / 86400000,
      );
      if (dias <= 0) return "hoje";
      if (dias <= SEM_CONTATO_DIAS) return "semana";
      return "sem";
    },
    [lastContacts],
  );

  // Lista de trabalho: so quem ainda deve. Quem quitou segue atribuido e conta
  // no recebido (meta), mas sai da carteira.
  const openClientGroups = useMemo(
    () => clientGroups.filter((g) => hasOpenBalance(g.pendingValue)),
    [clientGroups],
  );

  // Mesmo motor de filtro do FilterBar (titulo a titulo) pra
  // Carteira completa -- recortado de volta pra cliente via o conjunto de
  // documentos que sobrou.
  const walletFilteredGroups = useMemo(() => {
    const matchedCollections = getFilteredCollections(
      walletFiltersParaFiltragem,
      user?.type || "collector",
      user?.id,
    );
    const matchedDocs = new Set(
      matchedCollections
        .map((c) => c.documento?.trim())
        .filter((d): d is string => Boolean(d)),
    );
    return openClientGroups.filter((g) => matchedDocs.has(g.document));
  }, [openClientGroups, walletFiltersParaFiltragem, getFilteredCollections, user]);

  // Quitados que aparecem na Carteira completa, depois de quem deve: os dos
  // ultimos QUITADO_VISIVEL_DIAS dias, ou qualquer um com busca digitada.
  // Mesmo motor de filtro, pedindo o status "Pago" (sem status, o motor
  // devolve so quem ainda deve). Filtro de status escolhido a mao: respeita.
  const quitadosNaCarteira = useMemo(() => {
    if (quitadoEmPorDocumento.size === 0) return [] as ClientGroup[];
    const statusEscolhido = walletFiltersParaFiltragem.status;
    if (Array.isArray(statusEscolhido) ? statusEscolhido.length > 0 : !!statusEscolhido)
      return [] as ClientGroup[];
    const temBusca = !!(walletFiltersParaFiltragem.search || "").trim();
    const matchedDocs = new Set(
      getFilteredCollections(
        { ...walletFiltersParaFiltragem, status: ["pago"] },
        user?.type || "collector",
        user?.id,
      )
        .map((c) => c.documento?.trim())
        .filter((d): d is string => Boolean(d)),
    );
    return clientGroups
      .filter(
        (g) =>
          quitadoEmPorDocumento.has(g.document) &&
          matchedDocs.has(g.document) &&
          (temBusca || quitadoRecente(g.document)),
      )
      .sort((a, b) =>
        (quitadoEmPorDocumento.get(b.document) ?? "").localeCompare(
          quitadoEmPorDocumento.get(a.document) ?? "",
        ),
      );
  }, [
    clientGroups,
    quitadoEmPorDocumento,
    quitadoRecente,
    walletFiltersParaFiltragem,
    getFilteredCollections,
    user,
  ]);

  // Tentou hoje sem falar com o cliente (nao atendeu, ocupado...).
  const tentouHojeSemSucesso = React.useCallback(
    (documento: string) => {
      const last = lastContacts[documento];
      return (
        !!last &&
        todayLocalStr(last.date) === todayLocalStr() &&
        interacaoDoCliente(documento) !== "hoje"
      );
    },
    [lastContacts, interacaoDoCliente],
  );


  // Item 34: saldo de cada cliente dividido em VENCIDO (o que se cobra hoje)
  // e A VENCER (so negociavel). Calculado uma vez por cliente e reusado na
  // ordenacao, nos cards e na contagem de clientes em dia.
  const saldoPorDocumento = useMemo(() => {
    const mapa = new Map<string, ClientBalanceSplit>();
    walletFilteredGroups.forEach((g) =>
      mapa.set(g.document, clientBalanceSplit(g, acordoAtivoOverdueMap)),
    );
    return mapa;
  }, [walletFilteredGroups, acordoAtivoOverdueMap]);

  // Item 34: cliente sem nada vencido CONTINUA na carteira e na
  // Carteira completa (decisao do gerente, 2026-11-09: "nao e para sair da
  // carteira, so deixar claro quando a divida e vencida ou a vencer"). So a
  // exibicao separa os dois valores; aqui so contamos quantos estao em dia.
  const clientesEmDia = useMemo(
    () =>
      walletFilteredGroups.filter(
        (g) => (saldoPorDocumento.get(g.document)?.vencido ?? 0) <= 0.01,
      ).length,
    [walletFilteredGroups, saldoPorDocumento],
  );

  // Regras vigentes DESTE cobrador (faixa x lojas, pode haver varias -- ver
  // collector_overdue_ranges, cadastradas em Distribuicao da carteira). Sem
  // regra com teto, "Clientes urgentes" fica vazia -- nao ha "perto de sair"
  // sem um limite definido.
  const minhasRegras = useMemo(
    // Pausada (inativa) tambem conta: ela segura os clientes que o cobrador
    // ja tem (migration 20261106000010), so nao entrega clientes novos.
    () => collectorOverdueRanges.filter((r) => r.collectorId === user?.id),
    [collectorOverdueRanges, user?.id],
  );
  const temRegraComTeto = minhasRegras.some((r) => r.maxDias != null);

  // Clientes urgentes: dentro da MINHA faixa mas a poucos dias do teto dela
  // (URGENTE_SAIDA_CARTEIRA_DIAS). "Sem nenhuma acao" reusa lastContacts
  // (mesma fonte do balde "Sem contato") -- ausencia de entrada ali so
  // acontece quando nenhum titulo em aberto do cliente tem uma unica
  // tentativa registrada, exatamente o que o pedido original definiu.
  const { urgenteInfoByDocument } = useMemo(() => {
    const info = new Map<string, { diasRestantes: number; semAcao: boolean }>();
    if (!temRegraComTeto) {
      return { urgentes: [] as ClientGroup[], urgenteInfoByDocument: info };
    }
    const ranked: { group: ClientGroup; diasRestantes: number }[] = [];
    // Carteira inteira, nao so o filtrado: o lote da fila ignora a busca.
    openClientGroups.forEach((group) => {
      const atraso = clientMaxOverdueDays(group, acordoAtivoOverdueMap);
      const diasRestantes = diasAteSairDasRegras(
        minhasRegras,
        atraso,
        clientReferenceStore(group),
      );
      if (diasRestantes == null || diasRestantes > URGENTE_SAIDA_CARTEIRA_DIAS)
        return;
      info.set(group.document, {
        diasRestantes,
        semAcao: !lastContacts[group.document],
      });
      ranked.push({ group, diasRestantes });
    });
    ranked.sort((a, b) => a.diasRestantes - b.diasRestantes);
    return {
      urgentes: ranked.map((r) => r.group),
      urgenteInfoByDocument: info,
    };
  }, [
    openClientGroups,
    minhasRegras,
    temRegraComTeto,
    lastContacts,
    acordoAtivoOverdueMap,
  ]);

  // Ordenacao clicavel no cabecalho da Carteira completa (WalletTableHead).
  // Nula = ordem vinda do filtro. Na Fila a ordem e a do lote (sem clique).
  const [sortKey, setSortKey] = useState<WalletSortKey | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const toggleSort = (key: WalletSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const sortedWalletFilteredGroups = useMemo(() => {
    if (!sortKey) return walletFilteredGroups;
    const valueFor = (g: ClientGroup): number | string => {
      switch (sortKey) {
        case "cliente":
          return (g.client || "").toLowerCase();
        case "ultimaInteracao":
          return lastContacts[g.document]?.date?.getTime() ?? -Infinity;
        case "retorno":
          return (
            scheduledContactByDocument.get(g.document)?.scheduledDate ??
            lastContacts[g.document]?.efetivo?.nextActionDate ??
            ""
          );
        case "atraso":
          return clientMaxOverdueDays(g, acordoAtivoOverdueMap);
        case "valorPendente":
          // Item 34: ordena pelo que ja venceu, nao pelo saldo total.
          return saldoPorDocumento.get(g.document)?.vencido ?? 0;
        default:
          return "";
      }
    };
    return [...walletFilteredGroups].sort((a, b) => {
      const va = valueFor(a);
      const vb = valueFor(b);
      const cmp =
        typeof va === "string" || typeof vb === "string"
          ? String(va).localeCompare(String(vb))
          : (va as number) - (vb as number);
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [
    walletFilteredGroups,
    sortKey,
    sortDir,
    lastContacts,
    acordoAtivoOverdueMap,
    saldoPorDocumento,
    scheduledContactByDocument,
  ]);

  const today = todayLocalStr();

  // Divida vencida por cliente da carteira inteira (nao so do filtro), com o
  // acordo ativo valendo no lugar dos titulos originais -- usada para a
  // promessa so cobrar quem ainda deve algo vencido.
  const vencidoPorDocumento = useMemo(() => {
    const mapa = new Map<string, number>();
    openClientGroups.forEach((g) =>
      mapa.set(g.document, clientBalanceSplit(g, acordoAtivoOverdueMap).vencido),
    );
    return mapa;
  }, [openClientGroups, acordoAtivoOverdueMap]);

  // Por que o cliente e "para hoje": compromisso com data (contato agendado,
  // promessa vencendo) -- fica acima do lote na Fila -- ou alerta sem
  // contato recente (acordo quebrado, perto de sair da faixa) -- entra no
  // lote na frente da faixa dele.
  const motivoParaHojeDe = React.useCallback(
    (doc: string): MotivoParaHoje | null => {
      const contatoRecente = interacaoDoCliente(doc) !== "sem";
      const agendado = scheduledContactByDocument.get(doc);
      const retorno = lastContacts[doc]?.efetivo?.nextActionDate;
      if (agendado && agendado.scheduledDate <= today) return "agendado";
      // Promessa/retorno vencido so e compromisso se ainda ha divida
      // vencida: quem pagou o prometido (ou esta em dia no acordo) nao fica
      // preso em "Marcados para hoje" ate alguem registrar outro contato
      // efetivo (2026-11-12). Contato AGENDADO acima continua valendo sempre.
      if (
        !agendado &&
        retorno &&
        retorno <= today &&
        (vencidoPorDocumento.get(doc) ?? 0) > 0.01
      )
        return "promessa";
      if (!contatoRecente && getAcordoQuebradoDoCliente(doc)) return "quebrado";
      if (!contatoRecente && urgenteInfoByDocument.has(doc)) return "urgente";
      return null;
    },
    [
      interacaoDoCliente,
      scheduledContactByDocument,
      lastContacts,
      getAcordoQuebradoDoCliente,
      urgenteInfoByDocument,
      today,
      vencidoPorDocumento,
    ],
  );

  // Fila: compromissos de hoje (fora da contagem do lote), agendado primeiro
  // -- e, entre os agendados, o pedido do gestor (Maiores devedores, 02/12).
  const compromissosHoje = useMemo(() => {
    const ordem: MotivoParaHoje[] = ["agendado", "promessa"];
    const doGestor = (doc: string) =>
      scheduledContactByDocument.get(doc)?.scheduled_by_manager_id ? 0 : 1;
    return openClientGroups
      .filter((g) => {
        const m = motivoParaHojeDe(g.document);
        return m === "agendado" || m === "promessa";
      })
      .sort(
        (a, b) =>
          ordem.indexOf(motivoParaHojeDe(a.document)!) -
            ordem.indexOf(motivoParaHojeDe(b.document)!) ||
          doGestor(a.document) - doGestor(b.document),
      );
  }, [openClientGroups, motivoParaHojeDe, scheduledContactByDocument]);

  // Quem pode entrar no PROXIMO lote: deve algo vencido (montarLoteFila
  // confere), sem compromisso marcado (hoje ou futuro), sem contato efetivo
  // nos ultimos SEM_CONTATO_DIAS dias, nao tentado nem deixado para depois
  // hoje, fora da espera da escada sem retorno e fora do limbo do gestor.
  const candidatosLote = useMemo(
    () =>
      openClientGroups.filter((g) => {
        const doc = g.document;
        if (scheduledContactByDocument.has(doc)) return false;
        if (lastContacts[doc]?.efetivo?.nextActionDate) {
          const retorno = lastContacts[doc]!.efetivo!.nextActionDate!;
          if (retorno >= today || motivoParaHojeDe(doc) === "promessa")
            return false;
        }
        if (interacaoDoCliente(doc) !== "sem") return false;
        if (tentouHojeSemSucesso(doc)) return false;
        if (adiamentos.has(doc)) return false;
        const espera = esperaFila.get(doc);
        if (espera?.emLimbo) return false;
        if (espera?.voltaEm && espera.voltaEm > today) return false;
        return true;
      }),
    [
      openClientGroups,
      scheduledContactByDocument,
      lastContacts,
      today,
      motivoParaHojeDe,
      interacaoDoCliente,
      tentouHojeSemSucesso,
      adiamentos,
      esperaFila,
    ],
  );

  const {
    lote,
    carregado: loteCarregado,
    erro: erroLote,
    recarregar: recarregarLote,
    abrirLote,
  } = useFilaLote(user?.id);
  const loteTodoFinalizado = !!lote && lote.itens.every((i) => i.finalizado);
  const dadosDaFilaProntos =
    !carregandoTitulos &&
    attemptsCarregados &&
    adiamentosCarregados &&
    esperaCarregada &&
    loteCarregado;
  // "Montando a sua fila..." so na primeira montagem. Fechar a Ficha ou o
  // Atender rele contatos/escada/lote (versaoRegistros) e, durante a
  // releitura, dadosDaFilaProntos fica falso -- a lista atual continua na
  // tela ate os dados novos chegarem. dadosDaFilaProntos segue travando a
  // abertura de lote novo (nunca com dado pela metade). 2026-11-19.
  const [filaJaMontada, setFilaJaMontada] = useState(false);
  useEffect(() => {
    if (dadosDaFilaProntos) setFilaJaMontada(true);
  }, [dadosDaFilaProntos]);

  // Registro novo (Atender, depois, pagamento...): rele a situacao do lote.
  useEffect(() => {
    if (loteCarregado) void recarregarLote();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versaoRegistros, adiamentos, attemptsByCollection]);

  // Sem lote aberto (ou com o atual todo finalizado): monta o proximo com a
  // regra do gestor e grava. O banco recusa abrir outro se ainda houver
  // pendente, entao chamada repetida e segura; em erro nao tenta de novo.
  const abrindoLote = useRef(false);
  useEffect(() => {
    if (!dadosDaFilaProntos || abrindoLote.current || erroLote) return;
    if (lote && !loteTodoFinalizado) return;
    const proximo = montarLoteFila(
      candidatosLote,
      minhasRegras,
      turnoFila,
      (g) => {
        const m = motivoParaHojeDe(g.document);
        return {
          atraso: clientMaxOverdueDays(g, acordoAtivoOverdueMap),
          loja: clientReferenceStore(g),
          vencido: clientBalanceSplit(g, acordoAtivoOverdueMap).vencido,
          urgencia: (m === "quebrado" || m === "urgente"
            ? m
            : null) as UrgenciaLote | null,
        };
      },
    );
    if (proximo.length === 0) return;
    abrindoLote.current = true;
    void abrirLote(
      proximo.map((p) => ({
        documento: p.item.document,
        regraId: p.regraId,
        urgencia: p.urgencia,
      })),
      filaLigada(minhasRegras) ? turnoFila : null,
      tamanhoDoLote(minhasRegras, turnoFila),
    ).finally(() => {
      abrindoLote.current = false;
    });
  }, [
    dadosDaFilaProntos,
    erroLote,
    lote,
    loteTodoFinalizado,
    candidatosLote,
    minhasRegras,
    turnoFila,
    motivoParaHojeDe,
    acordoAtivoOverdueMap,
    abrirLote,
  ]);

  // Clientes do lote na ordem entregue: pendentes e ja feitos. So quem
  // ainda deve: o quitado sai do lote (conta como finalizado), agora que os
  // quitados do cobrador tambem estao carregados.
  const { lotePendentes, loteFeitos } = useMemo(() => {
    const porDoc = new Map(openClientGroups.map((g) => [g.document, g]));
    const pendentes: ClientGroup[] = [];
    const feitos: ClientGroup[] = [];
    (lote?.itens ?? []).forEach((i) => {
      const g = porDoc.get(i.documento);
      if (!g) return; // saiu da carteira (conta como finalizado)
      (i.finalizado ? feitos : pendentes).push(g);
    });
    return { lotePendentes: pendentes, loteFeitos: feitos };
  }, [lote, openClientGroups]);

  // Faixa de atraso do cliente (filtro da Carteira completa).
  const faixaDoCliente = React.useCallback(
    (g: ClientGroup): Exclude<FaixaCarteira, "todas"> =>
      (saldoPorDocumento.get(g.document)?.vencido ?? 0) <= 0.01
        ? "emDia"
        : priorityBucket(clientMaxOverdueDays(g, acordoAtivoOverdueMap)),
    [saldoPorDocumento, acordoAtivoOverdueMap],
  );
  // Filtros da Carteira completa. NAO se excluem: um cliente "Para hoje"
  // que ja foi atendido hoje aparece nos dois. "Atendido" = o cobrador
  // registrou qualquer coisa (conversou ou nao) -- mesma regra do card
  // "Quantos atendi" e do Resumo por Cobrador do gestor (2026-11-12).
  const diasDesdeAtendimento = React.useCallback(
    (doc: string): number | null => {
      const ultimo = lastContacts[doc];
      if (!ultimo) return null;
      const hojeData = new Date(todayLocalStr() + "T00:00:00");
      return Math.floor(
        (hojeData.getTime() - ultimo.date.getTime()) / 86400000,
      );
    },
    [lastContacts],
  );
  const estaNaSituacao = React.useCallback(
    (g: ClientGroup, s: Exclude<SituacaoCarteira, "todos">): boolean => {
      if (s === "paraHoje") return motivoParaHojeDe(g.document) !== null;
      // Quitados tem lista propria (quitadosNaCarteira); quem deve nunca e.
      if (s === "quitados") return false;
      // Lista propria (pagosLoja), fora da carteira.
      if (s === "pagouNaLoja") return false;
      // Agendados (17/12): ligacao/WhatsApp marcado para hoje ou depois. Os
      // atrasados ficam em "Para hoje".
      if (s === "agendados") {
        const ag = scheduledContactByDocument.get(g.document);
        return !!ag && ag.scheduledDate >= today;
      }
      const dias = diasDesdeAtendimento(g.document);
      if (s === "atendidosHoje") return dias !== null && dias <= 0;
      if (s === "atendidosSemana")
        return dias !== null && dias > 0 && dias <= SEM_CONTATO_DIAS;
      return dias === null || dias > SEM_CONTATO_DIAS;
    },
    [motivoParaHojeDe, diasDesdeAtendimento, scheduledContactByDocument, today],
  );

  const contagemCarteira = useMemo(() => {
    const situacao = new Map<string, number>();
    const faixa = new Map<string, number>();
    walletFilteredGroups.forEach((g) => {
      (
        [
          "paraHoje",
          "atendidosHoje",
          "atendidosSemana",
          "semAtendimento",
          "agendados",
        ] as const
      ).forEach((s) => {
        if (estaNaSituacao(g, s)) situacao.set(s, (situacao.get(s) ?? 0) + 1);
      });
      const f = faixaDoCliente(g);
      faixa.set(f, (faixa.get(f) ?? 0) + 1);
    });
    // Quitado so conta em "Quitados": Atendidos hoje + Atendidos ha 1-7
    // dias + Sem atendimento + Quitados = Todos, sem cliente em dois chips
    // (o gestor soma os chips para conferir, 2026-12-11).
    situacao.set("quitados", quitadosNaCarteira.length);
    return { situacao, faixa };
  }, [walletFilteredGroups, quitadosNaCarteira, estaNaSituacao, faixaDoCliente]);

  const quandoDoAgendamento = React.useCallback(
    (doc: string): Exclude<QuandoAgendado, "todos"> | null => {
      const d = scheduledContactByDocument.get(doc)?.scheduledDate;
      if (!d || d < today) return null;
      if (d === today) return "hoje";
      if (d === addDaysLocalStr(today, 1)) return "amanha";
      if (d <= addDaysLocalStr(today, 7)) return "semana";
      return "depois";
    },
    [scheduledContactByDocument, today],
  );

  const carteiraFiltrada = useMemo(() => {
    const devendo = sortedWalletFilteredGroups.filter(
      (g) =>
        (situacaoCarteira === "todos" ||
          estaNaSituacao(g, situacaoCarteira)) &&
        (faixaCarteira === "todas" || faixaDoCliente(g) === faixaCarteira) &&
        (situacaoCarteira !== "agendados" ||
          quandoAgendado === "todos" ||
          quandoDoAgendamento(g.document) === quandoAgendado),
    );
    // Agendados sem ordem clicada: o mais proximo primeiro.
    if (situacaoCarteira === "agendados" && !sortKey) {
      const quando = (g: ClientGroup) => {
        const ag = scheduledContactByDocument.get(g.document);
        return `${ag?.scheduledDate ?? ""} ${ag?.scheduledTime ?? "99:99"}`;
      };
      devendo.sort((a, b) => quando(a).localeCompare(quando(b)));
    }
    // "Quitados" ignora a faixa (quitado nao tem faixa): senao o chip
    // mostraria (n) e a lista viria vazia.
    const quitados =
      situacaoCarteira === "quitados"
        ? quitadosNaCarteira
        : faixaCarteira === "todas" && situacaoCarteira === "todos"
          ? quitadosNaCarteira
          : [];
    return [...devendo, ...quitados];
  }, [
    sortedWalletFilteredGroups,
    quitadosNaCarteira,
    situacaoCarteira,
    faixaCarteira,
    estaNaSituacao,
    faixaDoCliente,
    sortKey,
    scheduledContactByDocument,
    quandoAgendado,
    quandoDoAgendamento,
  ]);

  // Resumo do filtro Agendados: quantos em cada data (respeita busca/faixa).
  const resumoAgendados = useMemo(() => {
    const r = { hoje: 0, amanha: 0, semana: 0, depois: 0 };
    walletFilteredGroups.forEach((g) => {
      const q = quandoDoAgendamento(g.document);
      if (!q) return;
      if (faixaCarteira !== "todas" && faixaDoCliente(g) !== faixaCarteira)
        return;
      r[q]++;
    });
    return r;
  }, [walletFilteredGroups, quandoDoAgendamento, faixaCarteira, faixaDoCliente]);

  // Agendados da carteira INTEIRA (card Previsao do Meu desempenho): quantos
  // e quanto devem de vencido hoje. Nao soma na previsao (o dinheiro ja esta
  // nas parcelas); e so o atalho para a lista.
  const agendadosPainel = useMemo(() => {
    let clientes = 0,
      vencido = 0;
    openClientGroups.forEach((g) => {
      if (!quandoDoAgendamento(g.document)) return;
      clientes++;
      vencido += vencidoPorDocumento.get(g.document) ?? 0;
    });
    return { clientes, vencido };
  }, [openClientGroups, quandoDoAgendamento, vencidoPorDocumento]);

  // Busca digitada com a Fila aberta: vai para a Carteira completa (a fila
  // e um lote fixo, a busca e na carteira toda).
  useEffect(() => {
    if (!(walletFilters.search || "").trim()) return;
    if (walletTab === "fila") setWalletTab("carteira");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletFilters.search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [walletFilters, walletTab, sortKey, sortDir, situacaoCarteira, faixaCarteira]);

  useEffect(() => {
    if (walletTab !== "carteira") return;
    let cancelado = false;
    listarPagosNaLojaPediveis()
      .then((r) => {
        if (!cancelado) setPagosLoja(r);
      })
      .catch((e) => {
        // Sem a lista o chip so nao aparece; a carteira segue normal.
        console.error("Erro ao carregar pagos na loja:", e);
        if (!cancelado) setPagosLoja([]);
      });
    return () => {
      cancelado = true;
    };
  }, [walletTab, versaoPagosLoja]);

  // Busca da carteira vale tambem para a lista do pago na loja.
  const pagosLojaFiltrados = useMemo(() => {
    const termo = (walletFilters.search || "").trim().toLowerCase();
    if (!termo) return pagosLoja;
    const digitos = termo.replace(/\D/g, "");
    return pagosLoja.filter(
      (p) =>
        (p.cliente ?? "").toLowerCase().includes(termo) ||
        (digitos.length > 0 &&
          p.documento.replace(/\D/g, "").includes(digitos)),
    );
  }, [pagosLoja, walletFilters.search]);
  const clientesPagosLoja = useMemo(
    () => new Set(pagosLojaFiltrados.map((p) => p.documento)).size,
    [pagosLojaFiltrados],
  );

  // Carteira completa: diretório com todo mundo em aberto, não só o lote
  // da fila — é a visão de consulta.
  const totalPages = Math.ceil(carteiraFiltrada.length / itemsPerPage);
  const paginatedClients = useMemo(() => {
    return carteiraFiltrada.slice(
      (currentPage - 1) * itemsPerPage,
      currentPage * itemsPerPage,
    );
  }, [carteiraFiltrada, currentPage]);

  const stats = useMemo(() => {
    const mesAtual = todayLocalStr().slice(0, 7);
    // Recuperado POR ESTE COBRADOR neste mes -- nao o valor_recebido da
    // carteira inteira (isso soma a vida toda do titulo, pagamento organico
    // do cliente incluso, sem ligacao com o trabalho do cobrador). Soma
    // sale_payments que ele mesmo registrou (pagamento normal) +
    // acordo_pagamentos que ele mesmo registrou (nao passa por sale_payments,
    // ver efeito de acordoPagamentosMes acima), os dois dentro do mes atual.
    const totalReceived =
      salePayments
        .filter(
          (p) =>
            p.collectorId === user?.id && p.paymentDate.startsWith(mesAtual),
        )
        .reduce((sum, p) => sum + valorRecebidoTotal(p), 0) + acordoPagamentosMes;
    // Item 34: o volume da carteira e o que JA VENCEU. O a vencer aparece a
    // parte, como informacao (o cliente continua na carteira).
    const totalPending = walletFilteredGroups.reduce(
      (sum, g) => sum + (saldoPorDocumento.get(g.document)?.vencido ?? 0),
      0,
    );
    const totalAVencer = walletFilteredGroups.reduce(
      (sum, g) => sum + (saldoPorDocumento.get(g.document)?.aVencer ?? 0),
      0,
    );
    const goal = metaDoMes(monthlyGoals, user?.id, mesAtual);
    // Sem fallback fixo: meta nao cadastrada mostra "sem meta" em vez de
    // comparar o recuperado contra um numero arbitrario (R$100mil) que o
    // gestor nunca definiu -- isso inflava a barra de progresso sem sentido.
    const hasGoal = !!goal && goal.payments_goal > 0;
    const targetValue = goal?.payments_goal ?? 0;
    const remaining = Math.max(0, targetValue - totalReceived);

    let critical = 0,
      high = 0;
    myCollections.forEach((c) => {
      const isPending = hasInstallmentBalance(c);
      if (isPending) {
        const bucket = priorityBucket(calculateOverdueDays(c.data_vencimento));
        if (bucket === "critical") critical++;
        else if (bucket === "high") high++;
      }
    });

    return {
      totalClients: walletFilteredGroups.length,
      clientesEmDia,
      totalPending,
      totalAVencer,
      totalReceived,
      progress: hasGoal
        ? Math.min((totalReceived / targetValue) * 100, 100)
        : 0,
      hasGoal,
      targetValue,
      remaining,
      critical,
      high,
    };
  }, [
    walletFilteredGroups,
    clientesEmDia,
    saldoPorDocumento,
    myCollections,
    monthlyGoals,
    user?.id,
    salePayments,
    acordoPagamentosMes,
  ]);

  // Clique num card do Meu desempenho: abre a Carteira completa ja
  // filtrada (busca/filtros anteriores limpos, para a lista bater com o
  // numero do card) e rola ate ela.
  const listaRef = useRef<HTMLDivElement>(null);
  const filtrarPeloPainel = React.useCallback((filtro: FiltroDesempenho) => {
    setWalletFilters({});
    setSituacaoCarteira(
      filtro === "semAtendimento" || filtro === "agendados" ? filtro : "todos",
    );
    setQuandoAgendado("todos");
    setFaixaCarteira("todas");
    setWalletTab("carteira");
    requestAnimationFrame(() =>
      listaRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }, []);

  // Numeros do "Meu desempenho": carteira INTEIRA (nao o recorte da busca/
  // filtro), com as mesmas regras da lista -- compromisso (motivoParaHojeDe),
  // faixa e situacao de contato.
  const painel = useMemo(() => {
    let agendados = 0,
      promessas = 0,
      acordosQuebrados = 0,
      vencido = 0,
      aVencer = 0,
      criticos = 0,
      semAtendimento = 0,
      comAtraso = 0;
    openClientGroups.forEach((g) => {
      const motivo = motivoParaHojeDe(g.document);
      if (motivo === "agendado") agendados++;
      else if (motivo === "promessa") promessas++;
      else if (motivo === "quebrado") acordosQuebrados++;
      const saldo = saldoPorDocumento.get(g.document);
      vencido += saldo?.vencido ?? 0;
      aVencer += saldo?.aVencer ?? 0;
      // Pior status do cliente: se tem algo vencido, conta so ali -- nao
      // soma nos dois grupos (card "Numero de clientes").
      if ((saldo?.vencido ?? 0) > 0) comAtraso++;
      if (faixaDoCliente(g) === "critical") criticos++;
      if (estaNaSituacao(g, "semAtendimento")) semAtendimento++;
    });
    return {
      compromissos: { agendados, promessas, acordosQuebrados },
      carteira: {
        vencido,
        aVencer,
        clientes: openClientGroups.length,
        comAtraso,
        criticos,
        semAtendimento,
      },
    };
  }, [
    openClientGroups,
    motivoParaHojeDe,
    saldoPorDocumento,
    faixaDoCliente,
    estaNaSituacao,
  ]);

  return (
    <div className="space-y-3 md:space-y-6">
      <div className="bg-white dark:bg-dark-bg rounded-2xl border border-gray-200 dark:border-dark-border px-4 py-3 md:p-6 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 md:space-y-1">
            <h1 className="text-base md:text-2xl font-bold text-gray-900 dark:text-dark-text truncate">
              Central de{" "}
              {USER_TYPE_LABELS[user?.type as keyof typeof USER_TYPE_LABELS] ??
                "Cobrança"}
            </h1>
            <p className="hidden md:block text-sm text-gray-500 dark:text-dark-text-secondary">
              Gestão de carteira ativa e recuperação de crédito.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={toggleFocusMode}
              title={
                focusMode
                  ? "Sair do modo foco (mostrar cards)"
                  : "Modo foco (ocultar cards de desempenho)"
              }
              className={`p-2.5 rounded-xl border transition-colors ${
                focusMode
                  ? "text-indigo-600 bg-indigo-50 border-indigo-100 dark:bg-indigo-900/30 dark:border-indigo-900/30"
                  : "text-gray-400 border-gray-200 dark:border-dark-border hover:text-indigo-600 hover:bg-gray-50 dark:hover:bg-dark-bg-secondary"
              }`}
            >
              {focusMode ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>

      {!focusMode && user?.id && (
        <MeuDesempenho
          userId={user.id}
          myCollections={myCollections || []}
          salePayments={salePayments}
          metaMes={stats.targetValue}
          versaoRegistros={versaoRegistros}
          carteira={painel.carteira}
          onFiltrar={filtrarPeloPainel}
          agendados={agendadosPainel}
        />
      )}

      {/* Alvo da rolagem quando um card do Meu desempenho aplica filtro. */}
      <div ref={listaRef} className="scroll-mt-4" />

      <FilterBar
        filters={walletFilters}
        onFilterChange={setWalletFilters}
        userType={user?.type || "collector"}
        context="collectionsCollector"
        searchPlaceholder="Buscar cliente, CPF, cidade ou nº do acordo..."
        showStatusPills={false}
        collapsible
        leading={
          // No celular: controle segmentado com rotulo curto ("Fila" |
          // "Carteira"); no computador, o nome completo.
          <div className="flex w-full md:w-auto shrink-0 gap-1 p-1 md:p-0 md:gap-2 rounded-xl bg-gray-100 dark:bg-dark-bg-secondary md:bg-transparent md:dark:bg-transparent">
            <button
              type="button"
              onClick={() => setWalletTab("fila")}
              className={`flex flex-1 md:flex-none items-center justify-center gap-1.5 md:gap-2 px-3 md:px-4 py-1.5 md:py-2 rounded-lg md:rounded-xl text-xs md:text-sm font-bold transition-colors ${
                walletTab === "fila"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-gray-500 hover:bg-gray-50 dark:hover:bg-dark-bg-secondary"
              }`}
            >
              <Rocket className="w-4 h-4" />
              <span className="md:hidden">Fila</span>
              <span className="hidden md:inline">Fila de Cobrança</span>
            </button>
            <button
              type="button"
              onClick={() => setWalletTab("carteira")}
              className={`flex flex-1 md:flex-none items-center justify-center gap-1.5 md:gap-2 px-3 md:px-4 py-1.5 md:py-2 rounded-lg md:rounded-xl text-xs md:text-sm font-bold transition-colors ${
                walletTab === "carteira"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-gray-500 hover:bg-gray-50 dark:hover:bg-dark-bg-secondary"
              }`}
            >
              <Users className="w-4 h-4" />
              <span className="md:hidden">Carteira</span>
              <span className="hidden md:inline">Carteira completa</span>
            </button>
          </div>
        }
      />

      {walletTab === "fila" ? (
        <>
          {compromissosHoje.length > 0 && (
            <AgendaSection
              titulo={`Marcados para hoje (${compromissosHoje.length})`}
              subtitulo="Contato agendado e promessa vencendo. Não contam no lote."
              accentBorderClass="border-l-purple-400 dark:border-l-purple-600"
              groups={compromissosHoje}
              emptyMessage=""
              lastContacts={lastContacts}
              getAcordoAtivoDoCliente={getAcordoAtivoDoCliente}
              copiedDoc={copiedDoc}
              copyDocument={copyDocument}
              user={user}
              onOpenDetail={onOpenDetail}
              onOpenLog={onOpenLog}
              onOpenAcordo={onOpenAcordo}
              urgenteInfoByDocument={urgenteInfoByDocument}
              scheduledContactByDocument={scheduledContactByDocument}
              aposContato={aposContato}
            />
          )}
          {erroLote || attemptsFalharam ? (
            <div className="bg-white dark:bg-dark-bg rounded-2xl border border-red-200 dark:border-red-900/40 shadow-sm p-6 text-center text-sm text-red-600 dark:text-red-400">
              {erroLote ??
                "Não foi possível carregar os contatos da sua carteira (instabilidade na conexão). Atualize a página em instantes."}
            </div>
          ) : !dadosDaFilaProntos && !filaJaMontada ? (
            <div className="bg-white dark:bg-dark-bg rounded-2xl border border-gray-200 dark:border-dark-border shadow-sm p-8 text-center text-sm text-gray-400">
              Montando a sua fila...
            </div>
          ) : (
            <AgendaSection
              titulo={
                lote && lotePendentes.length > 0
                  ? `Sua fila: faltam ${lotePendentes.length} de ${lote.itens.length}`
                  : "Sua fila"
              }
              subtitulo={
                lote && lotePendentes.length > 0
                  ? `Ordem definida pela gestão${lote.turno ? ` (${lote.turno === "manha" ? "manhã" : "tarde"})` : ""}. Os próximos clientes chegam quando você registrar estes.`
                  : undefined
              }
              accentBorderClass="border-l-indigo-400 dark:border-l-indigo-600"
              groups={lotePendentes}
              pageSize={lotePendentes.length || 10}
              emptyMessage={`Nenhum cliente na fila agora: os clientes das faixas definidas pela gestão já foram contatados nos últimos ${SEM_CONTATO_DIAS} dias, tentados ou deixados para depois hoje, estão esperando a próxima tentativa (15 ou 30 dias sem retorno) ou com o gestor. Consulte a Carteira completa.`}
              lastContacts={lastContacts}
              getAcordoAtivoDoCliente={getAcordoAtivoDoCliente}
              copiedDoc={copiedDoc}
              copyDocument={copyDocument}
              user={user}
              onOpenDetail={onOpenDetail}
              onOpenLog={onOpenLog}
              onOpenAcordo={onOpenAcordo}
              urgenteInfoByDocument={urgenteInfoByDocument}
              scheduledContactByDocument={scheduledContactByDocument}
              aposContato={aposContato}
              adiamentos={adiamentos}
              esperaFila={esperaFila}
              onAdiar={setAdiandoGroup}
            />
          )}
          {lotePendentes.length > 0 && loteFeitos.length > 0 && (
            <AgendaSection
              titulo={`Já registrados neste lote (${loteFeitos.length})`}
              iniciarRecolhido
              accentBorderClass="border-l-green-400 dark:border-l-green-600"
              groups={loteFeitos}
              emptyMessage=""
              lastContacts={lastContacts}
              getAcordoAtivoDoCliente={getAcordoAtivoDoCliente}
              copiedDoc={copiedDoc}
              copyDocument={copyDocument}
              user={user}
              onOpenDetail={onOpenDetail}
              onOpenLog={onOpenLog}
              onOpenAcordo={onOpenAcordo}
              urgenteInfoByDocument={urgenteInfoByDocument}
              scheduledContactByDocument={scheduledContactByDocument}
              aposContato={aposContato}
              adiamentos={adiamentos}
              esperaFila={esperaFila}
            />
          )}
          {adiandoGroup && (
            <DeixarParaDepoisModal
              group={adiandoGroup}
              onClose={() => setAdiandoGroup(null)}
              onConfirm={(motivo, obs) => adiar(adiandoGroup.document, motivo, obs)}
            />
          )}
        </>
      ) : (
        <div className="bg-white dark:bg-dark-bg rounded-2xl border border-gray-200 dark:border-dark-border shadow-sm overflow-hidden">
          <div className="px-4 py-3 md:p-4 border-b border-gray-100 dark:border-dark-border">
            <h3 className="hidden md:block font-bold text-gray-900 dark:text-dark-text">
              Carteira completa
            </h3>
            <CarteiraChips
              valor={situacaoCarteira}
              onChange={(v) => {
                setSituacaoCarteira(v as SituacaoCarteira);
                setQuandoAgendado("todos");
              }}
              total={walletFilteredGroups.length + quitadosNaCarteira.length}
              mostraSoma
              todosHint={`Cada cliente aparece em um grupo só: Atendidos hoje + Atendidos há 1 a ${SEM_CONTATO_DIAS} dias + Sem atendimento + Quitados = Todos. O "Todos" inclui os quitados recentes; o card "Número de clientes" acima conta só quem ainda deve.`}
              aParteDica={'"Para hoje" são os compromissos de hoje (agendados, promessas, acordos quebrados, urgentes) e "Agendados" são as ligações e WhatsApps marcados de hoje em diante: clientes que já estão nos grupos de cima — não some com eles. "Pagou na loja" é uma lista à parte, para pedir ao gestor.'}
              opcoes={[
                // Estes quatro somam o "Todos" (cada cliente em um so).
                {
                  key: "atendidosHoje",
                  label: "Atendidos hoje",
                  cor: "bg-green-500",
                },
                {
                  key: "atendidosSemana",
                  label: `Atendidos há 1 a ${SEM_CONTATO_DIAS} dias`,
                  cor: "bg-sky-500",
                },
                {
                  key: "semAtendimento",
                  label: `Sem atendimento há mais de ${SEM_CONTATO_DIAS} dias`,
                  cor: "bg-amber-500",
                },
                // Sem busca: quem quitou nos ultimos QUITADO_VISIVEL_DIAS
                // dias. Com busca: qualquer quitado que a busca achou.
                { key: "quitados", label: "Quitados", cor: "bg-gray-400" },
                // A parte (depois do divisor): recortes que nao entram na
                // soma -- "Para hoje" pega clientes dos grupos acima.
                {
                  key: "paraHoje",
                  label: "Para hoje",
                  aParte: true,
                  cor: "bg-indigo-500",
                },
                // Ligacao/WhatsApp marcado de hoje em diante, por data.
                {
                  key: "agendados",
                  label: "Agendados",
                  aParte: true,
                  cor: "bg-teal-500",
                },
                // Pagou na loja/banco depois de conversa dele: pedir ao
                // gestor. Conta clientes (some quando nao ha nenhum).
                {
                  key: "pagouNaLoja",
                  label: "Pagou na loja",
                  aParte: true,
                  cor: "bg-purple-500",
                },
              ].map((o) => ({
                ...o,
                count:
                  o.key === "pagouNaLoja"
                    ? clientesPagosLoja
                    : (contagemCarteira.situacao.get(o.key) ?? 0),
              }))}
            />
            {situacaoCarteira !== "pagouNaLoja" && (
              <CarteiraChips
                valor={faixaCarteira}
                onChange={(v) => setFaixaCarteira(v as FaixaCarteira)}
                total={walletFilteredGroups.length + quitadosNaCarteira.length}
                todosKey="todas"
                todosLabel="Todas as faixas"
                opcoes={[
                  { key: "critical", label: "Crítico +90d", cor: "bg-red-500" },
                  { key: "high", label: "60-90d", cor: "bg-orange-500" },
                  { key: "medium", label: "30-60d", cor: "bg-amber-500" },
                  { key: "low", label: "Até 30d", cor: "bg-yellow-400" },
                  { key: "emDia", label: "Em dia", cor: "bg-green-500" },
                ].map((o) => ({
                  ...o,
                  count: contagemCarteira.faixa.get(o.key) ?? 0,
                }))}
              />
            )}
            {situacaoCarteira === "agendados" && (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-teal-50 px-3 py-2 text-xs dark:bg-teal-900/20">
                <span className="inline-flex items-center gap-1 font-semibold text-teal-800 dark:text-teal-300">
                  <CalendarClock className="h-3.5 w-3.5" />
                  Agendados
                </span>
                {(
                  [
                    ["hoje", "Hoje", resumoAgendados.hoje],
                    ["amanha", "Amanhã", resumoAgendados.amanha],
                    ["semana", "Próximos 7 dias", resumoAgendados.semana],
                    ["depois", "Depois", resumoAgendados.depois],
                  ] as const
                ).map(([chave, rotulo, n]) => {
                  const ativo = quandoAgendado === chave;
                  return (
                    <button
                      type="button"
                      key={chave}
                      disabled={n === 0 && !ativo}
                      aria-pressed={ativo}
                      title={ativo ? "Clique para ver todos os agendados" : `Ver só ${rotulo.toLowerCase()}`}
                      onClick={() => {
                        setQuandoAgendado(ativo ? "todos" : chave);
                        setCurrentPage(1);
                      }}
                      className={`rounded-full px-2 py-0.5 ${
                        ativo
                          ? "bg-teal-600 text-white"
                          : n > 0
                            ? "text-gray-700 hover:bg-teal-100 dark:text-dark-text dark:hover:bg-teal-900/40"
                            : "cursor-default text-gray-400 dark:text-dark-text-secondary"
                      }`}
                    >
                      {rotulo} <strong className="tabular-nums">{n}</strong>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {situacaoCarteira === "pagouNaLoja" ? (
            <PagosNaLojaLista
              itens={pagosLojaFiltrados}
              onPedir={(document, client) =>
                setPedidoLoja({ document, client })
              }
            />
          ) : (
            <>
              {(["card", "row"] as const).map((layout) => {
                const linhas = paginatedClients.map((group) => (
                  <ClientQueueRow
                    key={group.clientId}
                    layout={layout}
                    group={group}
                    lastContact={lastContacts[group.document]}
                    acordoAtivo={!!getAcordoAtivoDoCliente(group.document)}
                    copiedDoc={copiedDoc}
                    copyDocument={copyDocument}
                    user={user}
                    onOpenDetail={onOpenDetail}
                    onOpenLog={onOpenLog}
                    onOpenAcordo={onOpenAcordo}
                    urgenteInfo={urgenteInfoByDocument.get(group.document)}
                    scheduledContact={scheduledContactByDocument.get(group.document)}
                    aposContato={aposContato}
                    quitadoEm={
                      quitadoEmPorDocumento.has(group.document)
                        ? (quitadoEmPorDocumento.get(group.document) ?? null)
                        : undefined
                    }
                    contatosNaoCarregados={
                      quitadoEmPorDocumento.has(group.document) &&
                      !quitadoRecente(group.document)
                    }
                  />
                ));
                const vazio = (
                  <p className="px-6 py-12 text-center text-sm text-gray-500">
                    Nenhum cliente encontrado.
                  </p>
                );
                return layout === "card" ? (
                  <div
                    key="card"
                    className="lg:hidden divide-y divide-gray-100 dark:divide-dark-border"
                  >
                    {linhas.length > 0 ? linhas : vazio}
                  </div>
                ) : (
                  <div key="row" className="hidden lg:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <WalletTableHead
                        sortKey={sortKey}
                        sortDir={sortDir}
                        onSort={toggleSort}
                      />
                      <tbody className="divide-y divide-gray-100 dark:divide-dark-border">
                        {linhas.length > 0 ? (
                          linhas
                        ) : (
                          <tr>
                            <td colSpan={4}>{vazio}</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                );
              })}

              {totalPages > 1 && (
                <Paginacao
                  page={currentPage}
                  totalPages={totalPages}
                  mostrando={paginatedClients.length}
                  total={carteiraFiltrada.length}
                  onChange={setCurrentPage}
                />
              )}
            </>
          )}
        </div>
      )}
      {pedidoLoja && (
        <AtribuirPagamentoModal
          clientGroup={pedidoLoja}
          onClose={() => {
            setPedidoLoja(null);
            setVersaoPagosLoja((v) => v + 1);
          }}
        />
      )}
    </div>
  );
};

const handleWhatsApp = (
  client: Pick<ClientGroup, "client" | "mobile" | "phone">,
  user: { name?: string } | null | undefined,
  valorEmAtraso: number,
  encargo?: EncargoCliente | null,
) => {
  const phone = client.mobile || client.phone || "";
  // Botao fica desabilitado quando o cliente nao tem telefone (ver render
  // acima); sem numero, abrirWhatsApp so ignora -- sem dialog nativo.
  // Valor da mensagem = so o que ja venceu (clientOverdueAmount), nao o
  // total em aberto com parcelas a vencer. Titulo do Ciclone com multa/juros
  // (item 67): o encargo vai separado, para o cliente ver o total de hoje.
  const comEncargo = !!encargo && encargo.encargo > 0.009;
  const assunto =
    valorEmAtraso > 0.01
      ? comEncargo
        ? `sua pendência em atraso de ${formatCurrency(valorEmAtraso)} + ${formatCurrency(
            encargo!.encargo,
          )} de multa e juros até hoje (total ${formatCurrency(
            valorEmAtraso + encargo!.encargo,
          )})`
        : `sua pendência em atraso de ${formatCurrency(valorEmAtraso)}`
      : "suas parcelas em aberto";
  abrirWhatsApp(
    phone,
    `Olá ${client.client}, sou o ${user?.name} do setor de cobrança. Gostaria de falar sobre ${assunto}. Podemos conversar?`,
  );
};

const handleCall = (client: Pick<ClientGroup, "mobile" | "phone">) => {
  const phone = (client.mobile || client.phone || "").replace(/\D/g, "");
  if (!phone) return;
  window.open(`tel:${phone}`, "_self");
};

interface ClientQueueRowProps {
  group: ClientGroup;
  lastContact:
    | UltimoContato
    | undefined;
  acordoAtivo: boolean;
  copiedDoc: string | null;
  copyDocument: (document: string) => void;
  user: User | null;
  onOpenDetail: (client: ClientGroup) => void;
  onOpenLog: (client: ClientGroup, canal?: CanalUsado) => void;
  onOpenAcordo: (client: ClientGroup) => void;
  /** Chamado depois de Telefone/WhatsApp: abre o Atender para registrar. */
  aposContato: (client: ClientGroup, canal: CanalUsado) => void;
  /** Presente quando o cliente esta perto de sair da faixa de atraso do
   * cobrador (ver urgentes/urgenteInfoByDocument em InternalCollectorWallet).
   * Mostrado em qualquer aba, nao so "Clientes urgentes" -- e informacao
   * util onde quer que o cobrador veja esse cliente. */
  urgenteInfo?: { diasRestantes: number; semAcao: boolean };
  /** Contato (ligacao/whatsapp) agendado em aberto deste cliente, se houver. */
  scheduledContact?: ScheduledVisit;
  /** Fila de Cobranca: deixado para depois hoje (selo). */
  adiamento?: AdiamentoDoDia;
  /** Escada sem retorno da fila: selo com a tentativa ou o limbo. */
  espera?: EsperaFila;
  /** Presente so no lote da fila: mostra o botao "Depois". */
  onAdiar?: (group: ClientGroup) => void;
  /** Cliente quitado (Carteira completa): dia da quitacao, ou null se o
   * dia nao e conhecido. Ausente = cliente ainda deve. A linha mostra o selo
   * "Quitado" e so a ficha -- nada de cobrar. */
  quitadoEm?: string | null;
  /** Quitado antigo achado pela busca: os contatos dele nao sao lidos (so
   * os dos quitados recentes), entao "Sem registros" seria falso. */
  contatosNaoCarregados?: boolean;
  /** "row" = linha da tabela (computador); "card" = cartao compacto do
   * celular. Mesma logica, so muda o desenho. */
  layout?: "row" | "card";
}

// Linha da agenda/fila de atendimento, reusada em cada secao priorizada
// (ver docs/plans — redesenho da carteira, etapa 3) e em "Resto da
// carteira". Extraida da tabela unica original pra nao repetir o JSX em
// cada secao.
const ClientQueueRow: React.FC<ClientQueueRowProps> = ({
  group,
  lastContact,
  acordoAtivo,
  copiedDoc,
  copyDocument,
  user,
  onOpenDetail,
  onOpenLog,
  onOpenAcordo,
  urgenteInfo,
  scheduledContact,
  aposContato,
  adiamento,
  espera,
  onAdiar,
  quitadoEm,
  contatosNaoCarregados,
  layout = "row",
}) => {
  const { acordoAtivoOverdueMap } = useCollection();
  const maxAtraso = clientMaxOverdueDays(group, acordoAtivoOverdueMap);
  // Item 34: vencido (o que se cobra) x a vencer (ainda no prazo).
  const saldo = clientBalanceSplit(group, acordoAtivoOverdueMap);
  const emDia = saldo.vencido <= 0.01;
  const quitado = quitadoEm !== undefined;
  // Item 67: multa e juros do Ciclone sobre o vencido (referencia de hoje).
  const encargo =
    quitado || emDia ? null : encargoCliente(group, acordoAtivoOverdueMap);
  const phoneValue = group.mobile || group.phone;
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  // Fechar o telefone depois de Ligar/Copiar abre o Atender.
  const usouTelefone = useRef(false);
  const fecharTelefone = () => {
    setShowPhoneModal(false);
    if (usouTelefone.current) {
      usouTelefone.current = false;
      aposContato(group, "ligacao");
    }
  };
  // saleNumber 0 = parcela avulsa (sem numero_titulo nem venda_n, ver
  // resolveSaleKey em filters/sales.ts) -- na pratica, titulo que nasceu de
  // uma renegociacao em vez de vir com numero de venda do ERP.
  const saleLabels = Array.from(
    new Set((group.sales ?? []).map((s) => s.saleNumber)),
  ).map((n) => (n ? `#${n}` : "#Renegociada"));
  // Loja(s) do cliente: cobrador com mais de uma loja precisa saber de qual
  // esta cobrando. A primeira e a da parcela em aberto mais antiga.
  const lojas = clientStoresForDisplay(group);

  // Proximo passo: retorno combinado no ultimo contato efetivo. Retorno de
  // acordo ("Acordo criado") e a proxima parcela do acordo, nao uma promessa.
  // Data passada com o cliente sem nada vencido = cumprida: cinza, nao
  // vermelho (2026-11-12; mesma regra de "Marcados para hoje").
  const retornoInfo = (() => {
    const retorno = lastContact?.efetivo?.nextActionDate;
    if (!retorno) return null;
    const deAcordo = lastContact?.efetivo?.result === "agreement";
    const passou = retorno < todayLocalStr();
    const cumprida = passou && emDia;
    const dataCurta = new Date(retorno + "T00:00:00").toLocaleDateString(
      "pt-BR",
      { day: "2-digit", month: "2-digit" },
    );
    const rotulo = deAcordo
      ? cumprida
        ? `Parcela do acordo de ${dataCurta} — em dia`
        : passou
          ? `Parcela do acordo venceu ${dataCurta}`
          : `Parcela do acordo em ${dataCurta}`
      : cumprida
        ? `Promessa de ${dataCurta} — em dia`
        : passou
          ? `Promessa venceu ${dataCurta}`
          : `Prometeu pagar ${dataCurta}`;
    const dica = deAcordo
      ? "Vencimento da próxima parcela do acordo"
      : "Data em que o cliente prometeu pagar";
    return { rotulo, dica, passou, cumprida };
  })();
  // Pedido do gestor (Maiores devedores, 02/12): agendamento feito por ele,
  // com o recado nas notas.
  const pedidoGestor = !!scheduledContact?.scheduled_by_manager_id;
  const dicaAgendado = pedidoGestor
    ? `Pedido do gestor${
        scheduledContact?.notes?.replace(/^Pedido do gestor:?\s*/, "")
          ? `: ${scheduledContact.notes.replace(/^Pedido do gestor:?\s*/, "")}`
          : ""
      }`
    : "Contato que você agendou no Atender";
  const agendadoRotulo = scheduledContact
    ? `${pedidoGestor ? "Gestor: " : ""}${isVisitOverdue(scheduledContact) ? "Atrasado: " : ""}${
        scheduledContact.channel === "whatsapp" ? "WhatsApp" : "Ligar"
      } em ${new Date(
        scheduledContact.scheduledDate + "T00:00:00",
      ).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}${
        scheduledContact.scheduledTime
          ? ` às ${formatHorario(scheduledContact.scheduledTime)}`
          : ""
      }`
    : null;

  const phoneModal =
    showPhoneModal &&
    phoneValue &&
    createPortal(
      <div
        className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[100]"
        onClick={fecharTelefone}
      >
        <div
          className="bg-white dark:bg-dark-bg rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden border border-gray-200 dark:border-dark-border"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-5 py-4 border-b border-gray-100 dark:border-dark-border flex items-center justify-between bg-gray-50 dark:bg-dark-bg-secondary">
            <h3 className="font-bold text-gray-900 dark:text-dark-text">
              {group.client}
            </h3>
            <button
              onClick={fecharTelefone}
              className="p-1.5 hover:bg-gray-200 dark:hover:bg-dark-bg-tertiary rounded-full transition-colors"
            >
              <X className="w-4 h-4 text-gray-500" />
            </button>
          </div>
          <div className="p-5 space-y-4">
            <p className="text-2xl font-bold text-gray-900 dark:text-dark-text text-center">
              {phoneValue}
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => {
                  usouTelefone.current = true;
                  copyDocument(phoneValue);
                }}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-gray-100 dark:bg-dark-bg-secondary text-gray-700 dark:text-dark-text font-bold text-sm rounded-xl hover:bg-gray-200 dark:hover:bg-dark-bg-tertiary transition-colors"
              >
                {copiedDoc === phoneValue ? (
                  <Check className="w-4 h-4 text-green-600" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                {copiedDoc === phoneValue ? "Copiado!" : "Copiar"}
              </button>
              <button
                onClick={() => {
                  usouTelefone.current = true;
                  handleCall(group);
                }}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 text-white font-bold text-sm rounded-xl hover:bg-indigo-700 transition-colors"
              >
                <Phone className="w-4 h-4" />
                Ligar
              </button>
            </div>
          </div>
        </div>
      </div>,
      document.body,
    );

  if (layout === "card") {
    // Celular (abaixo de md): cartao compacto. Selos so com icone + cor (o
    // texto vai no title/aria-label, ver feedback do usuario 2026-11-13);
    // CPF, razao social, apelido e vendas ficam na Ficha (toque no cartao).
    const hoje = todayLocalStr();
    const falouHoje =
      !!lastContact?.efetivo && todayLocalStr(lastContact.efetivo.date) === hoje;
    const tentouHoje =
      !falouHoje && !!lastContact && todayLocalStr(lastContact.date) === hoje;
    const selos: { key: string; icon: React.ReactNode; texto: string; cls: string; curto?: string }[] = [];
    if (acordoAtivo)
      selos.push({
        key: "acordo",
        icon: <Handshake className="w-3.5 h-3.5" />,
        texto: "Em acordo",
        cls: "bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800",
      });
    if (urgenteInfo)
      selos.push({
        key: "urgente",
        icon: <Hourglass className="w-3.5 h-3.5" />,
        curto: `${urgenteInfo.diasRestantes}d`,
        texto: `${urgenteInfo.semAcao ? "Sem nenhuma ação — " : ""}Faltam ${urgenteInfo.diasRestantes} ${urgenteInfo.diasRestantes === 1 ? "dia" : "dias"} na carteira`,
        cls: urgenteInfo.semAcao
          ? "bg-red-50 text-red-600 border-red-200 dark:bg-red-900/20 dark:text-red-400 dark:border-red-800"
          : "bg-pink-50 text-pink-600 border-pink-200 dark:bg-pink-900/20 dark:text-pink-300 dark:border-pink-800",
      });
    if (adiamento)
      selos.push({
        key: "adiado",
        icon: <SkipForward className="w-3.5 h-3.5" />,
        texto: `Deixado para depois: ${MOTIVO_ADIAMENTO_SELO[adiamento.motivo]}${adiamento.observacao ? ` (${adiamento.observacao})` : ""}`,
        cls: "bg-gray-100 text-gray-600 border-gray-200 dark:bg-dark-bg-tertiary dark:text-dark-text-secondary dark:border-dark-border",
      });
    if (espera && !quitado)
      selos.push({
        key: "espera",
        icon: espera.emLimbo ? (
          <ShieldAlert className="w-3.5 h-3.5" />
        ) : (
          <Repeat className="w-3.5 h-3.5" />
        ),
        curto: espera.emLimbo ? undefined : `${espera.tentativas}ª`,
        texto: seloEspera(espera),
        cls: espera.emLimbo
          ? "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-900/20 dark:text-purple-300 dark:border-purple-800"
          : "bg-slate-50 text-slate-600 border-slate-200 dark:bg-dark-bg-tertiary dark:text-dark-text-secondary dark:border-dark-border",
      });
    if (encargo?.conferirNoErp)
      selos.push({
        key: "conferir",
        icon: <AlertTriangle className="w-3.5 h-3.5" />,
        texto: "Conferir juros no Ciclone: o percentual cadastrado parece errado",
        cls: "bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800",
      });

    const botaoIcone =
      "flex items-center justify-center w-10 h-10 rounded-xl border transition-colors disabled:opacity-40 disabled:cursor-not-allowed";

    return (
      <>
        <div
          className="px-4 py-3 active:bg-gray-50 dark:active:bg-dark-bg-secondary cursor-pointer"
          onClick={() => onOpenDetail(group)}
        >
          {/* Nome + dias de atraso */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              {/* Nome em destaque = fantasia (como o cobrador conhece a loja);
                  embaixo, o nome de quem responde pela divida. Ciclone: nome
                  ja e o fantasia, embaixo a razao social. SSOtica: o fantasia
                  e o apelido ("Apelido / Nome Fantasia"), embaixo o nome da
                  pessoa (2026-11-19). */}
              <p
                className="font-bold text-sm text-gray-900 dark:text-dark-text truncate"
                title={group.apelido ? `Nome fantasia: ${group.apelido}` : group.client}
              >
                {group.apelido || group.client}
              </p>
              {[
                group.apelido ? group.client : null,
                group.razaoSocial ?? null,
              ]
                .filter((n): n is string => !!n)
                .map((n) => (
                  <p
                    key={n}
                    className="text-[11px] text-gray-500 dark:text-dark-text-secondary truncate"
                    title={n}
                  >
                    {n}
                  </p>
                ))}
              {lojas.length > 0 && (
                <p className="flex items-center gap-1 text-[11px] text-indigo-700 dark:text-indigo-300 truncate">
                  <Store className="w-3 h-3 shrink-0" />
                  <span className="truncate">{lojas.join(" | ")}</span>
                </p>
              )}
            </div>
            {quitado ? (
              <span
                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                title="Pagou tudo. Fica aqui alguns dias depois da quitação (prazo no cadastro do cobrador) e depois sai da carteira."
              >
                <CheckCircle className="w-3 h-3" />
                {quitadoEm
                  ? new Date(quitadoEm + "T00:00:00").toLocaleDateString("pt-BR", {
                      day: "2-digit",
                      month: "2-digit",
                    })
                  : "Quitado"}
              </span>
            ) : (
              <span
                className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-bold ${PRIORITY_COLOR_CLASSES[priorityBucket(maxAtraso)]}`}
                title="Dias de atraso"
              >
                {maxAtraso}d
              </span>
            )}
          </div>

          {/* Valor: selos Vencido (ja com multa/juros de hoje) x A vencer --
              padrao SaldoAberto, so icone + valor. A conta dos juros fica na
              Ficha (e no title). Quitado ja tem o selo no topo. */}
          {!quitado && (saldo.vencido > 0.01 || saldo.aVencer > 0.01) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {saldo.vencido > 0.01 && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700 dark:bg-red-900/20 dark:text-red-400"
                  title={
                    encargo && encargo.encargo > 0.009
                      ? `Vencido ${formatCurrency(saldo.vencido)} + multa ${formatCurrency(encargo.multa)} + juros ${formatCurrency(encargo.juros)} (até hoje). Cobre o total de hoje, não só o vencido.`
                      : "Vencido: parcelas com vencimento passado"
                  }
                >
                  <AlertCircle className="w-3 h-3" />
                  {formatCurrency(
                    saldo.vencido + (encargo && encargo.encargo > 0.009 ? encargo.encargo : 0),
                  )}
                  {encargo && encargo.encargo > 0.009 && (
                    <Percent
                      className="w-3 h-3 text-amber-600 dark:text-amber-400"
                      aria-label="com multa e juros de hoje"
                    />
                  )}
                </span>
              )}
              {saldo.aVencer > 0.01 && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-600 dark:bg-dark-bg-tertiary dark:text-dark-text-secondary"
                  title="A vencer: parcelas dentro do prazo, não estão atrasadas"
                >
                  <Clock className="w-3 h-3" />
                  {formatCurrency(saldo.aVencer)}
                </span>
              )}
            </div>
          )}

          {/* Ultimo contato ("ha X dias · resultado", sem a anotacao crua --
              ela fica na Ficha) + selos a direita */}
          {(contatosNaoCarregados || lastContact || selos.length > 0) && (
            <div className="mt-1.5 flex items-center justify-between gap-2 min-w-0">
              <p className="flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-dark-text-secondary min-w-0">
                {contatosNaoCarregados ? (
                  <>
                    <MessageSquare className="w-3.5 h-3.5 shrink-0 text-gray-400" />
                    <span className="italic">Histórico na ficha</span>
                  </>
                ) : lastContact ? (
                  (() => {
                    const dias = Math.max(
                      0,
                      diasEntre(todayLocalStr(lastContact.date), hoje),
                    );
                    const quando = falouHoje
                      ? "Falou hoje"
                      : tentouHoje
                        ? "Tentou hoje"
                        : dias === 1
                          ? "Ontem"
                          : `Há ${dias} dias`;
                    const resultado =
                      ATTEMPT_RESULT_LABELS[
                        lastContact.result as keyof typeof ATTEMPT_RESULT_LABELS
                      ] ?? lastContact.result;
                    return (
                      <>
                        {falouHoje ? (
                          <UserCheck className="w-3.5 h-3.5 shrink-0 text-green-600" />
                        ) : tentouHoje ? (
                          <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                        ) : (
                          <MessageSquare className="w-3.5 h-3.5 shrink-0 text-gray-400" />
                        )}
                        <span
                          className="truncate"
                          title={lastContact.note || undefined}
                        >
                          <span
                            className={`font-bold ${
                              falouHoje
                                ? "text-green-700 dark:text-green-400"
                                : tentouHoje
                                  ? "text-amber-700 dark:text-amber-300"
                                  : "text-gray-700 dark:text-dark-text"
                            }`}
                          >
                            {quando}
                          </span>
                          {resultado ? ` · ${resultado}` : ""}
                        </span>
                      </>
                    );
                  })()
                ) : null}
              </p>
              {selos.length > 0 && (
                <div className="flex shrink-0 gap-1">
                  {selos.map((s) => (
                    <span
                      key={s.key}
                      title={s.texto}
                      aria-label={s.texto}
                      className={`inline-flex items-center gap-0.5 h-6 px-1.5 rounded-full border text-[10px] font-bold ${s.cls}`}
                    >
                      {s.icon}
                      {s.curto}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          {agendadoRotulo && scheduledContact && (
            <p
              className={`mt-1 flex items-center gap-1.5 text-[11px] font-bold ${
                isVisitOverdue(scheduledContact)
                  ? "text-red-600 dark:text-red-400"
                  : "text-purple-600 dark:text-purple-300"
              }`}
              title={dicaAgendado}
            >
              <CalendarClock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{agendadoRotulo}</span>
            </p>
          )}
          {pedidoGestor && dicaAgendado !== "Pedido do gestor" && (
            <p className="mt-0.5 line-clamp-2 text-[11px] text-purple-700 dark:text-purple-300">
              {dicaAgendado}
            </p>
          )}
          {retornoInfo && (
            <p
              className={`mt-1 flex items-center gap-1.5 text-[11px] font-bold ${
                retornoInfo.cumprida
                  ? "text-gray-500 dark:text-dark-text-secondary"
                  : retornoInfo.passou
                    ? "text-red-600 dark:text-red-400"
                    : "text-amber-600 dark:text-amber-300"
              }`}
              title={retornoInfo.dica}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{retornoInfo.rotulo}</span>
            </p>
          )}

          {/* Acoes */}
          {!quitado && (
            <div
              className="mt-2.5 flex items-center gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setShowPhoneModal(true)}
                disabled={!phoneValue}
                title={phoneValue ? "Telefone" : "Cliente sem telefone"}
                aria-label="Telefone"
                className={`${botaoIcone} bg-indigo-50 text-indigo-600 border-indigo-100 dark:bg-indigo-900/20 dark:border-indigo-900/40`}
              >
                <Phone className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  handleWhatsApp(group, user, saldo.vencido, encargo);
                  aposContato(group, "whatsapp");
                }}
                disabled={!phoneValue}
                title={phoneValue ? "Chamar no WhatsApp" : "Cliente sem telefone"}
                aria-label="WhatsApp"
                className={`${botaoIcone} bg-green-50 text-green-600 border-green-100 dark:bg-green-900/20 dark:border-green-900/40`}
              >
                <WhatsAppIcon className="w-4 h-4" />
              </button>
              <button
                onClick={() => onOpenAcordo(group)}
                title="Negociar / Acordo"
                aria-label="Negociar / Acordo"
                className={`${botaoIcone} bg-amber-50 text-amber-600 border-amber-100 dark:bg-amber-900/20 dark:border-amber-900/40`}
              >
                <Handshake className="w-4 h-4" />
              </button>
              {onAdiar && !adiamento && (
                <button
                  onClick={() => onAdiar(group)}
                  title="Deixar para depois: sai do lote atual"
                  aria-label="Deixar para depois"
                  className={`${botaoIcone} text-gray-500 border-gray-200 dark:text-dark-text-secondary dark:border-dark-border`}
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              )}
              <button
                onClick={() => onOpenLog(group)}
                className="ml-auto flex-1 max-w-[9rem] h-10 inline-flex items-center justify-center gap-1.5 bg-blue-600 text-white active:bg-blue-700 rounded-xl text-xs font-bold shadow-sm"
                title="Registrar como foi o contato e agendar o próximo"
              >
                <MessageSquare className="w-4 h-4" />
                Atender
              </button>
            </div>
          )}
        </div>
        {phoneModal}
      </>
    );
  }

  return (
    <>
    <tr className="group hover:bg-gray-50/80 dark:hover:bg-dark-bg-secondary transition-colors cursor-pointer">
      {/* Cliente: sem os rotulos ("Loja:", "Razão social:", "Venda(s):",
          "CPF/CNPJ:") para caber em menos largura; o texto completo fica na
          dica de cada linha. */}
      <td className="px-4 py-3 min-w-[13rem] max-w-[17rem]" onClick={() => onOpenDetail(group)}>
        <div className="flex flex-col gap-0.5 min-w-0">
          <span
            className="block truncate font-bold text-gray-900 dark:text-dark-text group-hover:text-indigo-600 transition-colors"
            title={group.client}
          >
            {group.client}
          </span>
          {(lojas.length > 0 || group.apelido || group.razaoSocial) && (
            <span
              className="block truncate text-xs"
              title={[
                lojas.length > 0
                  ? `Loja${lojas.length > 1 ? "s" : ""}: ${lojas.join(", ")}`
                  : "",
                group.apelido ? `Apelido: ${group.apelido}` : "",
                group.razaoSocial ? `Razão social: ${group.razaoSocial}` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              {lojas.length > 0 && (
                <span className="font-medium text-indigo-700 dark:text-indigo-300">
                  {lojas.join(" | ")}
                </span>
              )}
              {group.apelido && (
                <span className="text-blue-600 dark:text-blue-400">
                  {lojas.length > 0 ? " · " : ""}
                  {group.apelido}
                </span>
              )}
              {group.razaoSocial && (
                <span className="text-gray-500 dark:text-dark-text-secondary">
                  {lojas.length > 0 || group.apelido ? " · " : ""}
                  {group.razaoSocial}
                </span>
              )}
            </span>
          )}
          <span className="flex items-center gap-1 text-[11px] text-gray-400 min-w-0">
            <span
              className="truncate"
              title={[
                saleLabels.length > 0 ? `Venda(s): ${saleLabels.join(", ")}` : "",
                `CPF/CNPJ: ${group.document}`,
                group.codigoErp ? `Código no Ciclone: ${group.codigoErp}` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              {group.document}
              {group.codigoErp ? ` · Cód. ${group.codigoErp}` : ""}
            </span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                copyDocument(group.document);
              }}
              title={copiedDoc === group.document ? "Copiado!" : "Copiar documento"}
              className={`p-0.5 rounded transition-colors shrink-0 ${
                copiedDoc === group.document
                  ? "text-green-600"
                  : "text-gray-300 hover:text-indigo-600"
              }`}
            >
              {copiedDoc === group.document ? (
                <Check className="w-3 h-3" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
            </button>
          </span>
          {/* Selos lado a lado (quebram linha só se nao couberem). */}
          <div className="flex flex-wrap items-center gap-1 empty:hidden">
          {acordoAtivo && (
            <span className="w-fit px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-600 border border-amber-100">
              Em acordo
            </span>
          )}
          {quitado && (
            <span
              className="inline-flex items-center gap-1 w-fit px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800"
              title="Pagou tudo. Fica aqui alguns dias depois da quitação (prazo no cadastro do cobrador) e depois sai da carteira."
            >
              <CheckCircle className="w-3 h-3" />
              Quitado
              {quitadoEm
                ? ` em ${new Date(quitadoEm + "T00:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`
                : ""}
            </span>
          )}
          {emDia && !quitado && (
            <span
              className="w-fit px-2 py-0.5 rounded-full text-[10px] font-bold bg-green-50 text-green-700 border border-green-200"
              title="Nenhuma parcela vencida: só parcelas a vencer, ainda dentro do prazo"
            >
              Em dia
            </span>
          )}
          {urgenteInfo && (
            <span
              className={`w-fit px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                urgenteInfo.semAcao
                  ? "bg-red-50 text-red-600 border-red-200"
                  : "bg-pink-50 text-pink-600 border-pink-100"
              }`}
            >
              {urgenteInfo.semAcao ? "Sem nenhuma ação — " : ""}
              Faltam {urgenteInfo.diasRestantes}{" "}
              {urgenteInfo.diasRestantes === 1 ? "dia" : "dias"} na carteira
            </span>
          )}
          {adiamento && (
            <span
              className="w-fit px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-600 border border-gray-200 dark:bg-dark-bg-tertiary dark:text-dark-text-secondary dark:border-dark-border"
              title={adiamento.observacao ?? undefined}
            >
              Deixado para depois: {MOTIVO_ADIAMENTO_SELO[adiamento.motivo]}
            </span>
          )}
          {espera && quitadoEm === undefined && (
            <span
              className={`w-fit px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                espera.emLimbo
                  ? "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-900/20 dark:text-purple-300 dark:border-purple-800"
                  : "bg-slate-50 text-slate-600 border-slate-200 dark:bg-dark-bg-tertiary dark:text-dark-text-secondary dark:border-dark-border"
              }`}
              title={
                espera.emLimbo
                  ? "Saiu da sua fila. O gestor decide: SPC ou volta para você cobrar."
                  : espera.voltaEm
                    ? `Sem retorno: volta à fila em ${espera.voltaEm.split("-").reverse().join("/")}`
                    : undefined
              }
            >
              {seloEspera(espera)}
            </span>
          )}
          </div>
        </div>
      </td>
      {/* Contato: em cima o que aconteceu (ultimo contato), embaixo o que vem
          (proximo passo). Dois fatos diferentes no proximo passo, com nome
          claro -- "Ligar/WhatsApp em" = contato que o COBRADOR agendou
          (scheduled_visits); "Prometeu pagar em" = data que o CLIENTE
          prometeu (collection_attempts.next_action_date). */}
      <td className="px-4 py-3 min-w-[12rem] max-w-[18rem]" onClick={() => onOpenDetail(group)}>
        <div className="flex flex-col gap-1.5">
          {contatosNaoCarregados ? (
            <span
              className="text-xs text-gray-400 italic"
              title="Os contatos de quem quitou há mais tempo não são carregados aqui"
            >
              Histórico na ficha
            </span>
          ) : lastContact ? (
            <>
              {lastContact.efetivo &&
              todayLocalStr(lastContact.efetivo.date) === todayLocalStr() ? (
                <span className="inline-flex items-center gap-1 w-fit px-2 py-0.5 rounded-full text-[10px] font-bold bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
                  <UserCheck className="w-3 h-3" />
                  Falou hoje
                </span>
              ) : todayLocalStr(lastContact.date) === todayLocalStr() ? (
                <span
                  className="inline-flex items-center gap-1 w-fit px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
                  title="Tentou hoje, mas ainda não falou com o cliente — continua em Ligar"
                >
                  <Clock className="w-3 h-3" />
                  Tentou hoje:{" "}
                  {ATTEMPT_RESULT_LABELS[
                    lastContact.result as keyof typeof ATTEMPT_RESULT_LABELS
                  ] ?? lastContact.result}
                </span>
              ) : null}
              <p
                className="text-xs text-gray-600 dark:text-dark-text-secondary line-clamp-2"
                title={`${new Date(lastContact.date).toLocaleDateString("pt-BR")}: ${lastContact.note ?? ""}`}
              >
                {todayLocalStr(lastContact.date) !== todayLocalStr() &&
                  !(
                    lastContact.efetivo &&
                    todayLocalStr(lastContact.efetivo.date) === todayLocalStr()
                  ) && (
                    <span className="font-bold text-indigo-600 dark:text-indigo-400">
                      {(() => {
                        const d = new Date(lastContact.date);
                        return d.getFullYear() === new Date().getFullYear()
                          ? d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
                          : d.toLocaleDateString("pt-BR");
                      })()}
                      {lastContact.note ? " · " : ""}
                    </span>
                  )}
                {lastContact.note ? (
                  <span className="italic">"{lastContact.note}"</span>
                ) : null}
              </p>
            </>
          ) : (
            <span className="text-xs text-gray-300 italic">Sem registros</span>
          )}
          {(scheduledContact || retornoInfo) && (
            <div className="flex flex-wrap gap-1">
              {scheduledContact && (
                <span
                  className={`inline-flex items-center gap-1 w-fit px-2 py-1 rounded-full text-[10px] font-bold border whitespace-nowrap ${
                    isVisitOverdue(scheduledContact)
                      ? "bg-red-50 text-red-600 border-red-200 dark:bg-red-900/20 dark:border-red-800 dark:text-red-400"
                      : "bg-purple-50 text-purple-600 border-purple-100 dark:bg-purple-900/20 dark:border-purple-800 dark:text-purple-300"
                  }`}
                  title={dicaAgendado}
                >
                  <CalendarClock className="w-3 h-3" />
                  {agendadoRotulo}
                </span>
              )}
              {retornoInfo && (
                <span
                  className={`inline-flex items-center gap-1 w-fit px-2 py-1 rounded-full text-[10px] font-bold border whitespace-nowrap ${
                    retornoInfo.cumprida
                      ? "bg-gray-50 text-gray-500 border-gray-200 dark:bg-dark-bg-tertiary dark:border-dark-border dark:text-dark-text-secondary"
                      : retornoInfo.passou
                        ? "bg-red-50 text-red-600 border-red-200 dark:bg-red-900/20 dark:border-red-800 dark:text-red-400"
                        : "bg-amber-50 text-amber-600 border-amber-100 dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-300"
                  }`}
                  title={retornoInfo.dica}
                >
                  <Clock className="w-3 h-3" />
                  {retornoInfo.rotulo}
                </span>
              )}
            </div>
          )}
          {pedidoGestor && dicaAgendado !== "Pedido do gestor" && (
            <span className="text-[11px] text-purple-700 dark:text-purple-300 line-clamp-2">
              {dicaAgendado}
            </span>
          )}
        </div>
      </td>
      {/* Deve: valor de hoje (com multa/juros do Ciclone somados, conta na
          dica) + a vencer + dias de atraso, tudo num lugar so. */}
      <td className="px-4 py-3 text-right whitespace-nowrap" onClick={() => onOpenDetail(group)}>
        <div className="flex flex-col items-end gap-1">
          {quitado ? (
            <span className="font-bold text-emerald-600 dark:text-emerald-400">
              Quitado
            </span>
          ) : emDia ? (
            <span className="font-bold text-gray-400">{formatCurrency(0)}</span>
          ) : encargo && encargo.encargo > 0.009 ? (
            // Item 67: com multa/juros o numero em destaque e o valor de HOJE
            // (o que se cobra). A conta fica na dica para nao alargar a coluna.
            <span
              className="flex flex-col items-end"
              title={`Vencido ${formatCurrency(saldo.vencido)} + multa ${formatCurrency(encargo.multa)} + juros ${formatCurrency(encargo.juros)} (até hoje). Cobre o total de hoje, não só o vencido.`}
            >
              <span className="inline-flex items-center gap-1 font-bold text-red-600 dark:text-red-400">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                {formatCurrency(saldo.vencido + encargo.encargo)}
              </span>
              <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                com juros
              </span>
            </span>
          ) : (
            <span className="font-bold text-red-600 dark:text-red-400">
              {formatCurrency(saldo.vencido)}
            </span>
          )}
          {encargo?.conferirNoErp && (
            <span
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800"
              title="O percentual de juros cadastrado no Ciclone parece errado. Confira o valor no Ciclone antes de cobrar."
            >
              <AlertTriangle className="h-3 w-3" />
              Conferir juros
            </span>
          )}
          {saldo.aVencer > 0.01 && (
            <span
              className="text-[10px] font-semibold text-gray-500 dark:text-dark-text-secondary"
              title="Parcelas ainda dentro do prazo: não estão atrasadas"
            >
              + {formatCurrency(saldo.aVencer)} a vencer
            </span>
          )}
          {!quitado && maxAtraso > 0 && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${PRIORITY_COLOR_CLASSES[priorityBucket(maxAtraso)]}`}
              title="Dias de atraso da parcela mais antiga"
            >
              {maxAtraso} dias
            </span>
          )}
        </div>
      </td>
      <td className="px-4 py-3">
        {quitado ? (
          <div className="flex items-center justify-end">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onOpenDetail(group);
              }}
              className="px-3 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 dark:text-dark-text-secondary dark:hover:bg-dark-bg-tertiary rounded-xl transition-all border border-gray-200 dark:border-dark-border"
              title="Abrir a ficha do cliente"
            >
              Ver ficha
            </button>
          </div>
        ) : (
        <div className="flex items-center justify-end gap-1.5">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowPhoneModal(true);
            }}
            disabled={!phoneValue}
            title={phoneValue ? "Telefone" : "Cliente sem telefone"}
            className="p-2 bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white rounded-xl transition-all border border-indigo-100 disabled:opacity-40 disabled:hover:bg-indigo-50 disabled:hover:text-indigo-600 disabled:cursor-not-allowed"
          >
            <Phone className="w-4 h-4" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleWhatsApp(group, user, saldo.vencido, encargo);
              aposContato(group, "whatsapp");
            }}
            disabled={!(group.mobile || group.phone)}
            title={group.mobile || group.phone ? "Chamar no WhatsApp" : "Cliente sem telefone"}
            className="p-2 bg-green-50 text-green-600 hover:bg-green-600 hover:text-white rounded-xl transition-all border border-green-100 disabled:opacity-40 disabled:hover:bg-green-50 disabled:hover:text-green-600 disabled:cursor-not-allowed"
          >
            <WhatsAppIcon className="w-4 h-4" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenAcordo(group);
            }}
            className="p-2 bg-amber-50 text-amber-600 hover:bg-amber-600 hover:text-white rounded-xl transition-all border border-amber-100"
            title="Negociar / Acordo"
          >
            <Handshake className="w-4 h-4" />
          </button>
          {onAdiar && !adiamento && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onAdiar(group);
              }}
              className="p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:text-dark-text-secondary dark:hover:bg-dark-bg-tertiary rounded-xl transition-all border border-gray-200 dark:border-dark-border"
              title="Deixar para depois: sai do lote atual"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenLog(group);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white hover:bg-blue-700 rounded-xl transition-all text-xs font-bold shadow-sm"
            title="Registrar como foi o contato e agendar o próximo"
          >
            <MessageSquare className="w-4 h-4" />
            Atender
          </button>
          {/* Agendar, remarcar e cancelar o contato agendado ficam dentro do
              "Atender" (LogContactModal). */}
        </div>
        )}
      </td>
    </tr>
    {phoneModal}
    </>
  );
};

/** "Deixar para depois" (Fila de Cobranca, item 39): motivo de lista curta;
 * conta como registrado no lote (item 40) e o cliente nao volta hoje. */
const DeixarParaDepoisModal: React.FC<{
  group: ClientGroup;
  onClose: () => void;
  onConfirm: (motivo: MotivoAdiamento, observacao: string | null) => Promise<void>;
}> = ({ group, onClose, onConfirm }) => {
  const [motivo, setMotivo] = useState<MotivoAdiamento | null>(null);
  const [obs, setObs] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  const confirmar = async () => {
    if (!motivo) {
      setErro("Escolha o motivo.");
      return;
    }
    if (motivo === "outro" && !obs.trim()) {
      setErro("Escreva o motivo.");
      return;
    }
    setSalvando(true);
    setErro("");
    try {
      await onConfirm(motivo, obs.trim() || null);
      onClose();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao salvar.");
      setSalvando(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[100]"
      onClick={() => !salvando && onClose()}
    >
      <div
        className="bg-white dark:bg-dark-bg rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden border border-gray-200 dark:border-dark-border"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-gray-100 dark:border-dark-border flex items-center justify-between bg-gray-50 dark:bg-dark-bg-secondary">
          <div className="min-w-0">
            <h3 className="font-bold text-gray-900 dark:text-dark-text">
              Deixar para depois
            </h3>
            <p className="text-xs text-gray-500 dark:text-dark-text-secondary truncate">
              {group.client}
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={salvando}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-dark-bg-tertiary rounded-full transition-colors"
          >
            <X className="w-4 h-4 text-gray-500" />
          </button>
        </div>
        <div className="p-5 space-y-3">
          <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
            O cliente sai do seu lote atual e não volta para a fila hoje.
            Ele continua na Carteira completa.
          </p>
          <div className="space-y-1.5">
            {(Object.keys(MOTIVO_ADIAMENTO_LABEL) as MotivoAdiamento[]).map((m) => (
              <label
                key={m}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer text-sm ${
                  motivo === m
                    ? "border-indigo-400 bg-indigo-50 text-indigo-900 dark:bg-indigo-900/20 dark:text-indigo-200 dark:border-indigo-700"
                    : "border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-dark-border dark:text-dark-text dark:hover:bg-dark-bg-secondary"
                }`}
              >
                <input
                  type="radio"
                  name="motivo-adiamento"
                  checked={motivo === m}
                  onChange={() => {
                    setMotivo(m);
                    setErro("");
                  }}
                />
                {MOTIVO_ADIAMENTO_LABEL[m]}
              </label>
            ))}
          </div>
          {motivo && (
            <textarea
              value={obs}
              onChange={(e) => {
                setObs(e.target.value);
                setErro("");
              }}
              rows={2}
              maxLength={300}
              placeholder={motivo === "outro" ? "Qual o motivo?" : "Observação (opcional)"}
              className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:bg-dark-bg dark:border-dark-border dark:text-dark-text"
            />
          )}
          {erro && <p className="text-xs text-red-600">{erro}</p>}
          <div className="flex gap-2 pt-1">
            <button
              onClick={onClose}
              disabled={salvando}
              className="flex-1 px-4 py-2.5 bg-gray-100 dark:bg-dark-bg-secondary text-gray-700 dark:text-dark-text font-bold text-sm rounded-xl hover:bg-gray-200 dark:hover:bg-dark-bg-tertiary transition-colors"
            >
              Voltar
            </button>
            <button
              onClick={() => void confirmar()}
              disabled={salvando}
              className="flex-1 px-4 py-2.5 bg-indigo-600 text-white font-bold text-sm rounded-xl hover:bg-indigo-700 transition-colors disabled:opacity-50"
            >
              {salvando ? "Salvando..." : "Deixar para depois"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

const AGENDA_PREVIEW_COUNT = 5;

// Filtro de uma linha da Carteira completa, segmentado por "|". So aparece
// opcao com cliente; a escolhida que esvazia volta para "Todos".
interface CarteiraChipsProps {
  valor: string;
  onChange: (valor: string) => void;
  total: number;
  /** `aParte`: recorte que nao entra na soma do "Todos" -- vai para a
   * linha "Fora da soma", para ninguem somar com os outros. `cor`: classe
   * bg-* da bolinha do grupo. */
  opcoes: {
    key: string;
    label: string;
    count: number;
    aParte?: boolean;
    cor?: string;
  }[];
  todosKey?: string;
  todosLabel?: string;
  /** (i) ao fim da linha da soma: explica a conta (ex.: inclui quitados,
   * que o card "Numero de clientes" nao conta). */
  todosHint?: React.ReactNode;
  /** (i) da linha "Fora da soma". */
  aParteDica?: React.ReactNode;
  /** Mostra "=" depois do "Todos": so quando as opcoes da linha somam
   * exatamente o total (cada cliente em uma so). */
  mostraSoma?: boolean;
}
const CarteiraChips: React.FC<CarteiraChipsProps> = ({
  valor,
  onChange,
  total,
  opcoes,
  todosKey = "todos",
  todosLabel = "Todos",
  todosHint,
  aParteDica,
  mostraSoma,
}) => {
  // Linha de cima: os que somam o "Todos". Linha de baixo (divisor
  // tracejado + rotulo): recortes fora da soma -- o gestor somava tudo e
  // achava que o total estava errado (2026-12-11).
  const visiveis = useMemo(
    () => opcoes.filter((o) => o.count > 0),
    [opcoes],
  );
  const daSoma = visiveis.filter((o) => !o.aParte);
  const aParte = visiveis.filter((o) => o.aParte);
  useEffect(() => {
    if (valor !== todosKey && !visiveis.some((o) => o.key === valor)) {
      onChange(todosKey);
    }
  }, [valor, todosKey, visiveis, onChange]);
  if (visiveis.length === 0) return null;
  // Pilulas no padrao das abas da tela (indigo quando escolhida); a
  // bolinha de cor identifica o grupo antes do texto. Dicas no (i), que
  // funciona no celular (title so aparece com mouse).
  const linha =
    "-mx-4 px-4 md:mx-0 md:px-0 flex flex-nowrap md:flex-wrap items-center gap-1.5 text-xs overflow-x-auto md:overflow-visible whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
  const chip = (o: { key: string; label: string; count: number; cor?: string }) => {
    const ativo = valor === o.key;
    return (
      <button
        key={o.key}
        type="button"
        onClick={() => onChange(o.key)}
        className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold transition-colors ${
          ativo
            ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
            : "border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-600 dark:text-dark-text-secondary hover:border-indigo-300 hover:text-indigo-700 dark:hover:text-indigo-300"
        }`}
      >
        {o.cor && (
          <span
            aria-hidden
            className={`h-2 w-2 rounded-full ${ativo ? "bg-white" : o.cor}`}
          />
        )}
        {o.label}
        <span
          className={`tabular-nums rounded-full px-1.5 text-[11px] font-bold ${
            ativo
              ? "bg-white/20 text-white"
              : "bg-gray-100 dark:bg-dark-bg-tertiary text-gray-700 dark:text-dark-text"
          }`}
        >
          {o.count}
        </span>
      </button>
    );
  };
  return (
    <div className="mt-3 space-y-2">
      {/* O (i) fica fora da linha que rola (overflow-x) -- senao o balao
          e cortado no celular. */}
      <div className="flex items-center gap-1.5">
        <div className={`${linha} min-w-0 flex-1`}>
          {chip({ key: todosKey, label: todosLabel, count: total })}
          {mostraSoma && daSoma.length > 0 && (
            <span aria-hidden className="shrink-0 px-0.5 text-gray-400 font-bold">
              =
            </span>
          )}
          {daSoma.map(chip)}
        </div>
        {todosHint && (
          <span className="shrink-0">
            <InfoDica>{todosHint}</InfoDica>
          </span>
        )}
      </div>
      {aParte.length > 0 && (
        <div className="flex items-center gap-1.5 pt-2 border-t border-dashed border-gray-200 dark:border-dark-border">
          <div className={`${linha} min-w-0 flex-1`}>
            <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
              Fora da soma
            </span>
            {aParte.map(chip)}
          </div>
          {aParteDica && (
            <span className="shrink-0">
              <InfoDica>{aParteDica}</InfoDica>
            </span>
          )}
        </div>
      )}
    </div>
  );
};

/** Paginacao das listas da carteira: no celular so as setas, no
 * computador com "Anterior"/"Proxima". */
const Paginacao: React.FC<{
  page: number;
  totalPages: number;
  mostrando: number;
  total: number;
  onChange: (page: number) => void;
}> = ({ page, totalPages, mostrando, total, onChange }) => {
  const botao =
    "inline-flex items-center gap-1 h-8 px-2 sm:px-3 text-xs font-bold text-gray-600 dark:text-dark-text-secondary bg-white dark:bg-dark-bg border border-gray-200 dark:border-dark-border rounded-lg hover:bg-gray-50 dark:hover:bg-dark-bg-secondary disabled:opacity-40";
  return (
    <div className="px-4 py-3 border-t border-gray-100 dark:border-dark-border flex items-center justify-between gap-2 bg-gray-50/30 dark:bg-dark-bg-secondary/30">
      <p className="text-xs text-gray-500">
        {mostrando} de {total}
      </p>
      <div className="flex items-center gap-2">
        <button
          onClick={() => onChange(Math.max(1, page - 1))}
          disabled={page === 1}
          className={botao}
          aria-label="Página anterior"
        >
          <ChevronLeft className="w-4 h-4" />
          <span className="hidden sm:inline">Anterior</span>
        </button>
        <span className="text-xs text-gray-500 tabular-nums">
          <span className="font-bold text-gray-900 dark:text-dark-text">{page}</span>
          {" / "}
          {totalPages}
        </span>
        <button
          onClick={() => onChange(Math.min(totalPages, page + 1))}
          disabled={page === totalPages}
          className={botao}
          aria-label="Próxima página"
        >
          <span className="hidden sm:inline">Próxima</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

interface AgendaSectionProps {
  /** Titulo e linha explicativa acima da lista. */
  titulo?: string;
  subtitulo?: string;
  /** Clientes por pagina (padrao AGENDA_PREVIEW_COUNT). */
  pageSize?: number;
  accentBorderClass: string;
  groups: ClientGroup[];
  emptyMessage: string;
  lastContacts: Record<string, UltimoContato>;
  getAcordoAtivoDoCliente: (clientDocument: string) => unknown;
  copiedDoc: string | null;
  copyDocument: (document: string) => void;
  user: User | null;
  onOpenDetail: (client: ClientGroup) => void;
  onOpenLog: (client: ClientGroup, canal?: CanalUsado) => void;
  onOpenAcordo: (client: ClientGroup) => void;
  aposContato: (client: ClientGroup, canal: CanalUsado) => void;
  urgenteInfoByDocument: Map<string, { diasRestantes: number; semAcao: boolean }>;
  scheduledContactByDocument: Map<string, ScheduledVisit>;
  /** Fila de Cobranca: deixados para depois hoje (selo na linha). */
  adiamentos?: Map<string, AdiamentoDoDia>;
  /** Escada sem retorno (selo "2a tentativa..." / "Aguardando o gestor"). */
  esperaFila?: Map<string, EsperaFila>;
  /** So no lote da fila: botao "Depois" na linha. */
  onAdiar?: (group: ClientGroup) => void;
  /** Sanfona: o bloco comeca fechado (ex.: "Ja registrados neste lote"). */
  iniciarRecolhido?: boolean;
}

// Bloco de lista da Fila de Cobranca (compromissos, lote, ja registrados):
// borda colorida, titulo, paginacao propria. Mesmas colunas da Carteira
// completa (WalletTableHead), sem ordenacao por clique -- a ordem e a do
// lote definida pela gestao.
const AgendaSection: React.FC<AgendaSectionProps> = ({
  titulo,
  subtitulo,
  pageSize = AGENDA_PREVIEW_COUNT,
  accentBorderClass,
  groups,
  emptyMessage,
  lastContacts,
  getAcordoAtivoDoCliente,
  copiedDoc,
  copyDocument,
  user,
  onOpenDetail,
  onOpenLog,
  onOpenAcordo,
  urgenteInfoByDocument,
  scheduledContactByDocument,
  aposContato,
  adiamentos,
  esperaFila,
  onAdiar,
  iniciarRecolhido = false,
}) => {
  const [page, setPage] = useState(1);
  useEffect(() => {
    setPage(1);
  }, [groups]);
  // Sanfona (2026-11-19): tocar no titulo abre/fecha o bloco. Cada bloco e
  // independente; "Ja registrados" comeca fechado.
  const [aberto, setAberto] = useState(!iniciarRecolhido);

  const cabecalho = titulo ? (
    <button
      type="button"
      onClick={() => setAberto((v) => !v)}
      aria-expanded={aberto}
      className={`w-full flex items-start justify-between gap-2 text-left px-4 md:px-6 pt-3 md:pt-4 ${aberto ? "pb-2" : "pb-3 md:pb-4"}`}
    >
      <span className="min-w-0">
        <span className="block font-bold text-sm md:text-base text-gray-900 dark:text-dark-text">
          {titulo}
        </span>
        {subtitulo && aberto && (
          <span className="block text-xs text-gray-500 dark:text-dark-text-secondary mt-0.5">
            {subtitulo}
          </span>
        )}
      </span>
      <ChevronDown
        className={`w-4 h-4 mt-0.5 shrink-0 text-gray-400 transition-transform ${aberto ? "rotate-180" : ""}`}
      />
    </button>
  ) : null;

  if (cabecalho && !aberto) {
    return (
      <div
        className={`bg-white dark:bg-dark-bg rounded-2xl border border-gray-200 dark:border-dark-border border-l-4 ${accentBorderClass} shadow-sm`}
      >
        {cabecalho}
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <div
        className={`bg-white dark:bg-dark-bg rounded-2xl border border-gray-200 dark:border-dark-border border-l-4 ${accentBorderClass} shadow-sm`}
      >
        {cabecalho}
        <p className="p-8 pt-4 text-center text-sm text-gray-400">
          {emptyMessage}
        </p>
      </div>
    );
  }

  const tamanhoPagina = Math.max(1, pageSize);
  const totalPages = Math.ceil(groups.length / tamanhoPagina);
  const visible = groups.slice(
    (page - 1) * tamanhoPagina,
    page * tamanhoPagina,
  );

  return (
    <div
      className={`bg-white dark:bg-dark-bg rounded-2xl border border-gray-200 dark:border-dark-border border-l-4 ${accentBorderClass} shadow-sm overflow-hidden`}
    >
      {cabecalho}
      {(["card", "row"] as const).map((layout) => {
        const linhas = visible.map((group) => (
          <ClientQueueRow
            key={group.clientId}
            layout={layout}
            group={group}
            lastContact={lastContacts[group.document]}
            acordoAtivo={!!getAcordoAtivoDoCliente(group.document)}
            copiedDoc={copiedDoc}
            copyDocument={copyDocument}
            user={user}
            onOpenDetail={onOpenDetail}
            onOpenLog={onOpenLog}
            onOpenAcordo={onOpenAcordo}
            urgenteInfo={urgenteInfoByDocument.get(group.document)}
            scheduledContact={scheduledContactByDocument.get(group.document)}
            aposContato={aposContato}
            adiamento={adiamentos?.get(group.document)}
            espera={esperaFila?.get(group.document)}
            onAdiar={onAdiar}
          />
        ));
        return layout === "card" ? (
          <div
            key="card"
            className="lg:hidden divide-y divide-gray-100 dark:divide-dark-border border-t border-gray-100 dark:border-dark-border"
          >
            {linhas}
          </div>
        ) : (
          <div key="row" className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <WalletTableHead sortKey={null} sortDir="desc" />
              <tbody className="divide-y divide-gray-100 dark:divide-dark-border">
                {linhas}
              </tbody>
            </table>
          </div>
        );
      })}
      {totalPages > 1 && (
        <Paginacao
          page={page}
          totalPages={totalPages}
          mostrando={visible.length}
          total={groups.length}
          onChange={setPage}
        />
      )}
    </div>
  );
};

interface CollectorDashboardProps {
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
}

interface CardProps {
  title: string;
  icon: React.ElementType;
  children: React.ReactNode;
  cardId: string;
  minimized: boolean;
  onToggleMinimize: (cardId: string) => void;
}

const Card: React.FC<CardProps> = ({
  title,
  icon: Icon,
  children,
  cardId,
  minimized,
  onToggleMinimize,
}) => {
  return (
    <div
      className={`bg-white dark:bg-dark-bg rounded-2xl border border-gray-200 dark:border-dark-border p-4 transition-all duration-300 ease-in-out ${minimized ? "h-20 overflow-hidden" : ""}`}
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className={`p-2 bg-purple-500 rounded-2xl`}>
            <Icon className="w-4 h-4 text-white" />
          </div>
          <h3 className="font-semibold text-gray-900 dark:text-dark-text transition-colors duration-300">
            {title}
          </h3>
        </div>
        <button
          onClick={() => onToggleMinimize(cardId)}
          className="p-1 rounded-md hover:bg-gray-200 dark:hover:bg-dark-bg-secondary transition-colors duration-300"
        >
          {minimized ? (
            <ChevronDown className="w-4 h-4 text-gray-600 dark:text-dark-text-secondary" />
          ) : (
            <ChevronUp className="w-4 h-4 text-gray-600 dark:text-dark-text-secondary" />
          )}
        </button>
      </div>
      {!minimized && children}
    </div>
  );
};

const CollectorDashboard: React.FC<CollectorDashboardProps> = ({
  activeTab: externalActiveTab,
  onTabChange,
}) => {
  const { user } = useAuth();
  const {
    getCollectorCollections,
    getFilteredCollections,
    getClientGroups,
    getVisitsByCollector,
    salePayments,
    monthlyGoals,
    getAcordoAtivoDoCliente,
    scheduledVisits,
    acordoAtivoOverdueMap,
  } = useCollection();
  const collectionTableRef = useRef<CollectionTableRef>(null);

  // Estados para modais (centralizados para evitar problemas de stacking context)
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  // Muda a cada registro feito nos modais: o lote da Fila de Cobranca rele.
  const [versaoRegistros, setVersaoRegistros] = useState(0);
  const [selectedClientForLog, setSelectedClientForLog] = useState<any>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  // Ficha aberta pelo Atender ("diz que ja pagou" com comprovante): ja abre
  // no registro do pagamento.
  const [abrirPagamentoNaFicha, setAbrirPagamentoNaFicha] = useState(false);
  const [selectedClientForDetail, setSelectedClientForDetail] =
    useState<any>(null);
  const [isAcordoModalOpen, setIsAcordoModalOpen] = useState(false);
  // Externo: o acordo comeca na simulacao (01/12, igual a Ficha).
  const [isSimularAcordoOpen, setIsSimularAcordoOpen] = useState(false);
  const [simulacaoAcordo, setSimulacaoAcordo] =
    useState<SimulacaoAcordo | null>(null);
  const [selectedClientForAcordo, setSelectedClientForAcordo] =
    useState<ClientGroup | null>(null);
  const [selectedAcordoId, setSelectedAcordoId] = useState<string | null>(
    null,
  );
  // Cancelamento direto (sem aprovacao) de um contato agendado -- item 16,
  // docs/PROGRESSO.md. Visita presencial usa outro fluxo (com aprovacao do
  // gestor, ver requestVisitCancellation/VisitScheduler).
  const [canalUsadoLog, setCanalUsadoLog] = useState<CanalUsado | undefined>(
    undefined,
  );
  const [cancelContactVisit, setCancelContactVisit] =
    useState<ScheduledVisit | null>(null);
  // Contato agendado ATIVO do cliente aberto no LogContactModal, se houver --
  // o registro decide o desfecho dele (concluir ou remarcar) na mesma
  // transacao (ver LogContactModal.linkedVisit / RPC registrar_contato).
  const linkedVisit = selectedClientForLog
    ? scheduledVisits.find(
        (v) =>
          v.clientDocument === selectedClientForLog.document &&
          v.collectorId === user?.id &&
          v.channel &&
          v.channel !== "presencial" &&
          v.status === "agendada",
      )
    : undefined;

  // Usa a aba externa se fornecida, senão gerencia internamente
  const internalActiveTab: "overview" | "collections" | "route" | "visits" =
    (localStorage.getItem("collectorActiveTab") as any) || "overview";

  const activeTab = externalActiveTab || internalActiveTab;

  const [filters, setFilters] = useState<FilterOptions>({});
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);
  const [showFilterBar, setShowFilterBar] = useState(false);

  // Clique em notificacao: o App ja trocou a aba; aqui so os filtros da
  // Minha Carteira (ex.: so clientes em atraso, vencimentos de hoje).
  useEffect(() => {
    const listener = (e: Event) => {
      const filtros = (e as CustomEvent<Notification>).detail?.destino?.filtros;
      if (!filtros) return;
      setFilters(filtros);
      setShowFilterBar(true);
    };
    window.addEventListener("notificationClick", listener);
    return () => window.removeEventListener("notificationClick", listener);
  }, []);
  const [isAutoSliding, setIsAutoSliding] = useState(true);
  const [showAllCities, setShowAllCities] = useState(false);
  const [showAllSchedules, setShowAllSchedules] = useState(false);

  const [cardOrder, setCardOrder] = useState<string[]>(INITIAL_CARD_IDS);
  const [visibleCards, setVisibleCards] = useState<string[]>(INITIAL_CARD_IDS);
  const [isCustomizeMenuOpen, setIsCustomizeMenuOpen] = useState(false);
  const [minimizedCards, setMinimizedCards] = useState<string[]>([]);

  // Configuração dos slides para mobile
  const mobileSlides = [
    { id: "daily", title: "Hoje", icon: Sun, color: "yellow" },
    { id: "weekly", title: "Esta Semana", icon: CalendarDays, color: "blue" },
    { id: "monthly", title: "Este Mês", icon: CalendarRange, color: "purple" },
  ];

  // Auto-slide effect
  useEffect(() => {
    if (!isAutoSliding || activeTab !== "overview") return;

    const interval = setInterval(() => {
      setCurrentSlideIndex((prevIndex) => {
        // Volta para o primeiro slide após o último
        return prevIndex === mobileSlides.length - 1 ? 0 : prevIndex + 1;
      });
    }, 5000); // 5 segundos

    return () => clearInterval(interval);
  }, [isAutoSliding, activeTab, mobileSlides.length]);

  // Função para pausar e reiniciar auto-slide
  const pauseAutoSlide = () => {
    setIsAutoSliding(false);
    // Reinicia após 10 segundos de inatividade
    setTimeout(() => {
      setIsAutoSliding(true);
    }, 10000);
  };

  // Funções de controle do slide
  const handleTouchStart = (e: React.TouchEvent) => {
    pauseAutoSlide();
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const handleTouchEnd = () => {
    if (!touchStart || !touchEnd) return;

    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > 50;
    const isRightSwipe = distance < -50;

    if (isLeftSwipe && currentSlideIndex < mobileSlides.length - 1) {
      setCurrentSlideIndex(currentSlideIndex + 1);
    }
    if (isRightSwipe && currentSlideIndex > 0) {
      setCurrentSlideIndex(currentSlideIndex - 1);
    }
  };

  const goToSlide = (index: number) => {
    pauseAutoSlide();
    setCurrentSlideIndex(index);
  };

  // Funções para calcular métricas por período
  const getMetricsByPeriod = (payments: any[], visits: any[]) => {
    const now = new Date();
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - now.getDay());
    startOfWeek.setHours(0, 0, 0, 0);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const currentMonthStr = todayLocalStr(now).slice(0, 7); // "YYYY-MM"

    // Find the goal for the current month
    const currentMonthGoal = metaDoMes(monthlyGoals, user?.id, currentMonthStr);

    // Define default goals
    const defaultGoals = {
      visits: 200,
      payments: 100000,
    };

    const monthlyVisitsGoal =
      currentMonthGoal?.visits_goal ?? defaultGoals.visits;
    const monthlyPaymentsGoal =
      currentMonthGoal?.payments_goal ?? defaultGoals.payments;

    // Derive daily and weekly goals from monthly
    const goals = {
      daily: {
        visits: Math.ceil(monthlyVisitsGoal / 22), // Assuming 22 working days
        payments: Math.ceil(monthlyPaymentsGoal / 22),
      },
      weekly: {
        visits: Math.ceil(monthlyVisitsGoal / 4),
        payments: Math.ceil(monthlyPaymentsGoal / 4),
      },
      monthly: {
        visits: monthlyVisitsGoal,
        payments: monthlyPaymentsGoal,
      },
    };

    // Filtrar pagamentos do cobrador atual
    const collectorPayments = payments.filter(
      (p) => p.collectorId === user?.id,
    );

    // Função para comparar datas (apenas dia)
    const isSameDay = (d1: Date | string, d2: Date | string) => {
      const date1 = toDate(d1);
      const date2 = toDate(d2);
      if (!date1 || !date2) return false;
      return todayLocalStr(date1) === todayLocalStr(date2);
    };

    const today = new Date();

    const dailyPayments = collectorPayments.filter((p) =>
      isSameDay(p.paymentDate, today),
    );

    // Meta do cobrador de carteira (interno/terceirizado/jurídico) conta
    // CONTATO EFETIVO (conseguiu falar com o cliente), não toda tentativa --
    // diferente do externo, onde "realizada" já é a visita feita, qualquer
    // desfecho. Ver countsTowardVisitsGoal (config/collectionAttempts).
    const isWalletCollectorGoal = isWalletCollectorType(user?.type);
    const countsAsRealizada = (v: ScheduledVisit) =>
      countsTowardVisitsGoal(v, isWalletCollectorGoal);

    const todayVisits = visits.filter((v) => {
      if (!countsAsRealizada(v)) return false;
      const dateToCheck = v.dataVisitaRealizada || v.scheduledDate;
      return isSameDay(dateToCheck, today);
    });

    // Calcular métricas reais
    const metrics = {
      daily: {
        visits: todayVisits.length,
        payments: dailyPayments.reduce((sum, p) => sum + valorRecebidoTotal(p), 0),
      },
      weekly: {
        visits: visits.filter((v) => {
          if (!countsAsRealizada(v)) return false;
          const dateToCheck = v.dataVisitaRealizada || v.scheduledDate;
          const visitDate = toDate(dateToCheck);
          return visitDate && visitDate >= startOfWeek;
        }).length,
        payments: collectorPayments
          .filter((p) => {
            const paymentDate = toDate(p.paymentDate);
            return paymentDate && paymentDate >= startOfWeek;
          })
          .reduce((sum, p) => sum + valorRecebidoTotal(p), 0),
      },
      monthly: {
        visits: visits.filter((v) => {
          if (!countsAsRealizada(v)) return false;
          const dateToCheck = v.dataVisitaRealizada || v.scheduledDate;
          const visitDate = toDate(dateToCheck);
          return visitDate && visitDate >= startOfMonth;
        }).length,
        payments: collectorPayments
          .filter((p) => {
            const paymentDate = toDate(p.paymentDate);
            return paymentDate && paymentDate >= startOfMonth;
          })
          .reduce((sum, p) => sum + valorRecebidoTotal(p), 0),
      },
    };

    return { metrics, goals };
  };

  // Funções para gamificação
  const getPerformanceLevel = (current: number, goal: number) => {
    const percentage = goal > 0 ? (current / goal) * 100 : 0;
    if (percentage >= 100)
      return {
        icon: Trophy,
        name: "Lendário",
        color: "text-yellow-500",
        bgColor: "bg-yellow-50",
      };
    if (percentage >= 90)
      return {
        icon: Diamond,
        name: "Diamante",
        color: "text-blue-500",
        bgColor: "bg-blue-50",
      };
    if (percentage >= 70)
      return {
        icon: Award,
        name: "Ouro",
        color: "text-yellow-600",
        bgColor: "bg-yellow-50",
      };
    if (percentage >= 50)
      return {
        icon: Medal,
        name: "Prata",
        color: "text-gray-500",
        bgColor: "bg-gray-50",
      };
    if (percentage >= 30)
      return {
        icon: ThumbsUp,
        name: "Bronze",
        color: "text-orange-600",
        bgColor: "bg-orange-50",
      };
    return {
      icon: Flame,
      name: "Iniciante",
      color: "text-red-500",
      bgColor: "bg-red-50",
    };
  };

  const getMotivationalMessage = (current: number, goal: number) => {
    const percentage = goal > 0 ? (current / goal) * 100 : 0;
    if (percentage >= 100)
      return { text: "Incrível! Meta superada!", icon: Rocket };
    if (percentage >= 90)
      return { text: "Quase lá! Última tacada!", icon: Zap };
    if (percentage >= 70)
      return { text: "Excelente progresso!", icon: TrendingUp };
    if (percentage >= 50) return { text: "No caminho certo!", icon: ThumbsUp };
    if (percentage >= 30) return { text: "Vamos acelerar!", icon: Zap };
    return { text: "Hora de começar!", icon: Target };
  };

  // Card Content Components
  const ClientsCardContent = () => (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <div className="flex items-center gap-1">
          <AlertCircle className="w-3 h-3 text-orange-500" />
          <span className="text-gray-600 dark:text-dark-text-secondary transition-colors duration-300">
            Pendentes
          </span>
        </div>
        <span className="font-medium text-orange-600 dark:text-orange-400 transition-colors duration-300">
          {stats.clientsWithPending}
        </span>
      </div>

      <div className="flex items-center justify-between text-sm">
        <div className="flex items-center gap-1">
          <CheckCircle className="w-3 h-3 text-green-500" />
          <span className="text-gray-600 dark:text-dark-text-secondary transition-colors duration-300">
            Em dia
          </span>
        </div>
        <span className="font-medium text-green-600 dark:text-green-400 transition-colors duration-300">
          {stats.clients - stats.clientsWithPending}
        </span>
      </div>

      <div className="flex items-center justify-between text-sm">
        <div className="flex items-center gap-1">
          <Users className="w-3 h-3 text-blue-500" />
          <span className="text-gray-600 dark:text-dark-text-secondary transition-colors duration-300">
            Total de Clientes
          </span>
        </div>
        <span className="font-medium text-blue-600 dark:text-blue-400 transition-colors duration-300">
          {stats.clients}
        </span>
      </div>

      <div className="pt-2 border-t border-gray-100 dark:border-dark-border transition-colors duration-300">
        <div className="text-xs text-gray-500 dark:text-dark-text-secondary transition-colors duration-300">
          {stats.pending} vendas pendentes
        </div>
      </div>
    </div>
  );

  const SalesCardContent = () => (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <div className="flex items-center gap-1">
          <CheckCircle className="w-3 h-3 text-green-500" />
          <span className="text-gray-600 dark:text-dark-text-secondary transition-colors duration-300">
            Finalizadas
          </span>
        </div>
        <span className="font-medium text-green-600 dark:text-green-400 transition-colors duration-300">
          {stats.completed}
        </span>
      </div>

      <div className="flex items-center justify-between text-sm">
        <div className="flex items-center gap-1">
          <AlertCircle className="w-3 h-3 text-yellow-500" />
          <span className="text-gray-600 dark:text-dark-text-secondary transition-colors duration-300">
            Parciais
          </span>
        </div>
        <span className="font-medium text-yellow-600 dark:text-yellow-400 transition-colors duration-300">
          {stats.partial}
        </span>
      </div>

      <div className="flex items-center justify-between text-sm">
        <div className="flex items-center gap-1">
          <Clock className="w-3 h-3 text-orange-500" />
          <span className="text-gray-600 dark:text-dark-text-secondary transition-colors duration-300">
            Pendentes
          </span>
        </div>
        <span className="font-medium text-orange-600 dark:text-orange-400 transition-colors duration-300">
          {stats.pending}
        </span>
      </div>

      <div className="pt-2 border-t border-gray-100 dark:border-dark-border transition-colors duration-300">
        <div className="text-xs text-gray-500 dark:text-dark-text-secondary transition-colors duration-300">
          {stats.total > 0
            ? ((stats.completed / stats.total) * 100).toFixed(1)
            : 0}
          % concluídas
        </div>
      </div>
    </div>
  );

  // 03/12: "Hoje / Realizadas / Agendadas" sem dizer de quando confundia
  // (queixa do gestor e dos cobradores). Agora: agendadas para hoje e
  // feitas, e o total em aberto com os atrasados (RPC agenda_periodo).
  const VisitsCardContent = () => {
    const a = minhaAgendaHoje;
    const n = (v: number | undefined) =>
      agendaHoje === null ? "…" : (v ?? 0).toLocaleString("pt-BR");
    const linhas: {
      icone: React.ElementType;
      corIcone: string;
      rotulo: string;
      valor: string;
      corValor: string;
      dica: string;
    }[] = [
      {
        icone: Sun,
        corIcone: "text-yellow-500",
        rotulo: "Agendadas para hoje",
        valor: n(a?.periodoTotal),
        corValor: "text-gray-900 dark:text-dark-text",
        dica: "Visitas com data de hoje",
      },
      {
        icone: CheckCircle,
        corIcone: "text-green-500",
        rotulo: "Feitas hoje",
        valor: n(a?.periodoFeitos),
        corValor: "text-green-600 dark:text-green-400",
        dica: "Das agendadas para hoje, quantas já foram registradas",
      },
      {
        icone: AlertTriangle,
        corIcone: "text-red-500",
        rotulo: "Atrasadas",
        valor: n(a?.atrasados),
        corValor:
          (a?.atrasados ?? 0) > 0
            ? "text-red-600 dark:text-red-400"
            : "text-gray-900 dark:text-dark-text",
        dica: "A data já passou e não foi registrada: registre ou remarque",
      },
    ];
    return (
      <div className="space-y-2">
        {linhas.map((l) => (
          <div
            key={l.rotulo}
            title={l.dica}
            className="flex items-center justify-between text-sm"
          >
            <div className="flex items-center gap-1">
              <l.icone className={`w-3 h-3 ${l.corIcone}`} />
              <span className="text-gray-600 dark:text-dark-text-secondary">
                {l.rotulo}
              </span>
            </div>
            <span className={`font-medium tabular-nums ${l.corValor}`}>
              {l.valor}
            </span>
          </div>
        ))}

        <div className="pt-2 border-t border-gray-100 dark:border-dark-border">
          <div className="text-xs text-gray-500 dark:text-dark-text-secondary">
            {n(a ? agendadosDaqui(a) : undefined)} agendadas de hoje em diante
          </div>
        </div>
      </div>
    );
  };

  const ClientsByCityCardContent = () => {
    const sortedCities = useMemo(() => {
      return Object.entries(clientsByCity).sort(
        ([, countA], [, countB]) => countB - countA,
      );
    }, [clientsByCity]);

    const visibleCities = showAllCities
      ? sortedCities
      : sortedCities.slice(0, 4);

    const handleCityClick = (city: string) => {
      setFilters((prevFilters) => ({ ...prevFilters, city: [city] }));
      if (onTabChange) {
        onTabChange("collections");
      }
    };

    return (
      <>
        <div className="grid grid-cols-2 gap-2 text-sm">
          {visibleCities.map(([city, count]) => (
            <button
              key={city}
              onClick={() => handleCityClick(city)}
              className="bg-gray-50 dark:bg-dark-bg-secondary p-2 rounded-lg text-center border border-gray-200 dark:border-dark-border hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary transition-colors"
            >
              <div className="font-bold text-gray-800 dark:text-dark-text">
                {count}
              </div>
              <div className="text-gray-600 dark:text-dark-text-secondary">
                {city}
              </div>
            </button>
          ))}
        </div>
        {sortedCities.length > 10 && (
          <div className="mt-4 text-center">
            <button
              onClick={() => setShowAllCities(!showAllCities)}
              className="text-sm font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 dark:hover:text-indigo-300 flex items-center justify-center w-full"
            >
              {showAllCities ? "Mostrar Menos" : "Mostrar Mais"}
              {showAllCities ? (
                <ChevronUp className="w-4 h-4 ml-1" />
              ) : (
                <ChevronDown className="w-4 h-4 ml-1" />
              )}
            </button>
          </div>
        )}
      </>
    );
  };

  const SchedulesByCityCardContent = () => {
    const sortedSchedules = useMemo(() => {
      return Object.entries(schedulesByCity).sort(
        ([, dataA], [, dataB]) => dataB.count - dataA.count,
      );
    }, [schedulesByCity]);

    const visibleSchedules = showAllSchedules
      ? sortedSchedules
      : sortedSchedules.slice(0, 4);

    return (
      <>
        <div className="grid grid-cols-2 gap-2 text-sm">
          {visibleSchedules.map(([city, data]) => (
            <div
              key={city}
              className="bg-gray-50 dark:bg-dark-bg-secondary p-2 rounded-lg text-center border border-gray-200 dark:border-dark-border"
            >
              <div className="font-bold text-gray-800 dark:text-dark-text">
                {data.count}
              </div>
              <div className="text-gray-600 dark:text-dark-text-secondary">
                {city}
              </div>
            </div>
          ))}
        </div>
        {sortedSchedules.length > 4 && (
          <div className="mt-4 text-center">
            <button
              onClick={() => setShowAllSchedules(!showAllSchedules)}
              className="text-sm font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 dark:hover:text-indigo-300 flex items-center justify-center w-full"
            >
              {showAllSchedules ? "Mostrar Menos" : "Mostrar Mais"}
              {showAllSchedules ? (
                <ChevronUp className="w-4 h-4 ml-1" />
              ) : (
                <ChevronDown className="w-4 h-4 ml-1" />
              )}
            </button>
          </div>
        )}
      </>
    );
  };

  // getCollectorCollections/getFilteredCollections/getClientGroups/
  // getVisitsByCollector sao fabricas memoizadas no contexto (useMemo com
  // deps em `collections`/`scheduledVisits`): a referencia delas muda quando
  // os dados mudam. Sem elas nas deps aqui, este useMemo so recalcula quando
  // `user?.id` muda (ex.: relogin) — uma atribuicao, um pagamento de acordo
  // etc. atualizam `collections` no contexto, mas a carteira exibida ficava
  // presa no resultado antigo ate um F5 forcar tudo a remontar do zero.
  const myCollections = useMemo(
    () => getCollectorCollections(user?.id || ""),
    [user?.id, getCollectorCollections],
  );
  const filteredCollections = useMemo(
    () => getFilteredCollections(filters, "collector", user?.id),
    [filters, user?.id, getFilteredCollections],
  );
  const clientGroups = useMemo(
    () => getClientGroups(user?.id),
    [user?.id, getClientGroups],
  );
  // Carteira ativa (quem ainda deve). clientGroups completo continua indo para
  // as metricas de recebido.
  const openClientGroups = useMemo(
    () => clientGroups.filter((g) => hasOpenBalance(g.pendingValue)),
    [clientGroups],
  );
  const myVisits = useMemo(
    () => getVisitsByCollector(user?.id || ""),
    [user?.id, getVisitsByCollector],
  );
  // Perfis de carteira (sem rota/visitas em campo): Interno, Terceirizado e Jurídico.
  const isWalletCollector =
    user?.type === "internal_collector" ||
    user?.type === "third_party_collector" ||
    user?.type === "legal_collector";

  // Agendados de hoje do externo (03/12), no card Visitas. O de carteira ve
  // os dele no Meu desempenho (pela janela Hoje/Ontem/Semana/Mes).
  const hojeAgenda = todayLocalStr();
  const { agenda: agendaHoje } = useAgendaPeriodo(
    hojeAgenda,
    hojeAgenda,
    !isWalletCollector && user?.id ? user.id : "",
    versaoRegistros,
  );
  const minhaAgendaHoje = user?.id ? agendaHoje?.get(user.id) : undefined;

  // Meu desempenho do externo (04/12, pedido do gestor: o externo nao tinha
  // onde ver como esta indo). Mesma carteira da Minha Carteira, saldo em
  // vencido x a vencer (clientBalanceSplit, ja segue acordo ativo). "Sem
  // visita marcada" = tem vencido e nenhuma visita agendada (atrasada conta
  // como marcada: aparece em "Atrasados" no card Minha agenda).
  const carteiraExterno = useMemo(() => {
    if (isWalletCollector) return null;
    const comVisita = new Set(
      myVisits
        .filter((v) => v.status === "agendada")
        .map((v) => v.clientDocument),
    );
    let vencido = 0,
      aVencer = 0,
      comAtraso = 0,
      semVisita = 0;
    openClientGroups.forEach((g) => {
      const saldo = clientBalanceSplit(g, acordoAtivoOverdueMap);
      vencido += saldo.vencido;
      aVencer += saldo.aVencer;
      if (saldo.vencido > 0.01) {
        comAtraso++;
        if (!comVisita.has(g.document)) semVisita++;
      }
    });
    return {
      vencido,
      aVencer,
      clientes: openClientGroups.length,
      comAtraso,
      semAtendimento: semVisita,
    };
  }, [isWalletCollector, myVisits, openClientGroups, acordoAtivoOverdueMap]);
  const metaExterno = useMemo(
    () => metaDoMes(monthlyGoals, user?.id, todayLocalStr().slice(0, 7)),
    [monthlyGoals, user?.id],
  );
  // Clique num card do painel do externo: so rola ate a lista (a lista dele
  // e a CollectionTable, sem os filtros da carteira do interno).
  const listaExternoRef = useRef<HTMLDivElement>(null);
  const irParaListaExterno = React.useCallback(() => {
    requestAnimationFrame(() =>
      listaExternoRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      }),
    );
  }, []);

  // Calcular métricas gamificadas
  const { metrics: periodMetrics, goals } = useMemo(
    () => getMetricsByPeriod(salePayments, myVisits),
    [salePayments, myVisits, monthlyGoals, user, getMetricsByPeriod],
  );

  // Simplified logic - group by sale to count correctly
  const salesMap = useMemo(() => {
    const map = new Map<
      string,
      {
        totalValue: number;
        receivedValue: number;
        discountValue: number;
        isPending: boolean;
        clientDocument: string;
      }
    >();

    myCollections.forEach((collection) => {
      const saleKey = `${resolveSaleKey(collection)}-${collection.documento}`;
      if (!map.has(saleKey)) {
        map.set(saleKey, {
          totalValue: 0,
          receivedValue: 0,
          discountValue: 0,
          isPending: false,
          clientDocument: collection.documento || "",
        });
      }

      const sale = map.get(saleKey)!;
      sale.totalValue =
        Number(sale.totalValue) + Number(collection.valor_original);
      sale.receivedValue =
        Number(sale.receivedValue) + Number(collection.valor_recebido);
      sale.discountValue =
        Number(sale.discountValue) + Number(collection.desconto || 0);
    });

    // Desconto quita junto com o recebido (mesma regra de
    // getClientPaymentStatus/calculateSaleBalance) — sem isso, venda quitada
    // com desconto ficava presa em "pendente" e derrubava a conversão de quem
    // negociou com desconto.
    map.forEach((sale) => {
      const pendingAmount =
        sale.totalValue - sale.receivedValue - sale.discountValue;
      sale.isPending = pendingAmount > 0.01; // Consider amounts > 1 cent as pending
    });

    return map;
  }, [myCollections]);

  const clientsByCity = useMemo(() => {
    return openClientGroups.reduce(
      (acc, group) => {
        const city = group.city || "Sem cidade";
        acc[city] = (acc[city] || 0) + 1;
        return acc;
      },
      {} as Record<string, number>,
    );
  }, [openClientGroups]);

  const schedulesByCity = useMemo(() => {
    const scheduled = myVisits.filter((v) => v.status === "agendada");
    return scheduled.reduce(
      (acc, visit) => {
        const city = visit.clientCity || "Sem cidade";
        if (!acc[city]) {
          acc[city] = { count: 0, dates: new Set<string>() };
        }
        acc[city].count++;
        acc[city].dates.add(visit.scheduledDate);
        return acc;
      },
      {} as Record<string, { count: number; dates: Set<string> }>,
    );
  }, [myVisits]);

  const stats = useMemo(() => {
    const salesArray = Array.from(salesMap.values());
    const completedSales = salesArray.filter((s) => !s.isPending);
    const partialSales = salesArray.filter(
      (s) => s.isPending && s.receivedValue > 0,
    );
    const fullyPendingSales = salesArray.filter(
      (s) => s.isPending && s.receivedValue <= 0,
    );

    // Count unique clients with pending sales (this includes partial and fully pending)
    const clientsWithPending = new Set(
      salesArray
        .filter((s) => s.isPending)
        .map((s) => s.clientDocument)
        .filter(Boolean),
    ).size;

    // Calcular métricas de visitas
    const today = new Date();
    const todayStr = todayLocalStr(today);

    const visitStats = {
      today: myVisits.filter((v) => {
        // Para visitas agendadas, usar scheduled_date
        // Para visitas realizadas, usar data_visita_realizada se existir
        if (v.status === "agendada") {
          return v.scheduledDate === todayStr;
        } else if (v.status === "realizada" && v.dataVisitaRealizada) {
          return v.dataVisitaRealizada === todayStr;
        }
        return false;
      }).length,
      scheduled: myVisits.filter((v) => v.status === "agendada").length,
      completed: myVisits.filter((v) => v.status === "realizada").length,
    };

    return {
      total: salesMap.size,
      clients: clientGroups.length,
      pending: fullyPendingSales.length,
      partial: partialSales.length,
      completed: completedSales.length,
      clientsWithPending: clientsWithPending,
      visits: visitStats.scheduled,
      visitStats: visitStats,
      totalAmount: salesArray.reduce((sum, s) => sum + s.totalValue, 0),
      receivedAmount: salesArray.reduce((sum, s) => sum + s.receivedValue, 0),
    };
  }, [salesMap, clientGroups, myVisits]);

  const handleToggleMinimize = (cardId: string) => {
    setMinimizedCards((prev) =>
      prev.includes(cardId)
        ? prev.filter((id) => id !== cardId)
        : [...prev, cardId],
    );
  };

  const renderTabContent = () => {
    const dashboardCards = [
      {
        id: "clients",
        Component: ClientsCardContent,
        title: "Clientes",
        icon: Users,
      },
      {
        id: "sales",
        Component: SalesCardContent,
        title: "Vendas",
        icon: Target,
      },
      {
        id: "visits",
        Component: VisitsCardContent,
        title: "Visitas",
        icon: Calendar,
      },
    ];

    // Cards separados para evitar conflito com o slider
    const cityCards = [
      {
        id: "schedulesByCity",
        Component: SchedulesByCityCardContent,
        title: "Agendamentos por Cidade",
        icon: Calendar,
      },
      {
        id: "clientsByCity",
        Component: ClientsByCityCardContent,
        title: "Clientes por Cidade",
        icon: Users,
      },
    ];

    const orderedAndVisibleCards = cardOrder
      .map((id) => dashboardCards.find((c) => c.id === id))
      .filter((c) => c && visibleCards.includes(c.id));

    const orderedAndVisibleCityCards = cardOrder
      .map((id) => cityCards.find((c) => c.id === id))
      .filter((c) => c && visibleCards.includes(c.id));

    const renderInternalWallet = () => (
      <InternalCollectorWallet
        clientGroups={clientGroups}
        user={user}
        monthlyGoals={monthlyGoals}
        myCollections={myCollections}
        versaoRegistros={versaoRegistros}
        onOpenLog={(client, canal) => {
          setSelectedClientForLog(client);
          setCanalUsadoLog(canal);
          setIsLogModalOpen(true);
        }}
        onOpenDetail={(client) => {
          setSelectedClientForDetail(client);
          setIsDetailModalOpen(true);
        }}
        onOpenAcordo={(client) => {
          const ativo = getAcordoAtivoDoCliente(client.document);
          if (ativo) {
            setSelectedAcordoId(ativo.id);
          } else {
            setSelectedClientForAcordo(client);
            setSimulacaoAcordo(null);
            // Externo comeca na simulacao; os demais, nas etapas de sempre.
            if (user?.type === "collector") setIsSimularAcordoOpen(true);
            else setIsAcordoModalOpen(true);
          }
        }}
      />
    );

    switch (activeTab) {
      case "overview":
        if (isWalletCollector) {
          return renderInternalWallet();
        }

        return (
          <div className="space-y-6">
            {/* Customize Button */}
            <div className="flex mb-4">
              <button
                onClick={() => setIsCustomizeMenuOpen(!isCustomizeMenuOpen)}
                className="flex items-center gap-2 text-sm font-medium text-gray-600 dark:text-dark-text-secondary bg-white dark:bg-dark-bg px-4 py-2 rounded-2xl border border-gray-200 dark:border-dark-border hover:bg-gray-50 dark:hover:bg-dark-bg-secondary transition-colors duration-300"
              >
                <Settings className="w-4 h-4" />
                <span>Personalizar</span>
              </button>
            </div>

            {/* Customize Menu */}
            {isCustomizeMenuOpen && (
              <div className="bg-white dark:bg-dark-bg rounded-2xl border border-gray-200 dark:border-dark-border p-4 mb-4 transition-colors duration-300">
                <h3 className="font-semibold text-gray-900 dark:text-dark-text mb-3 transition-colors duration-300">
                  Personalizar Cards
                </h3>
                <div className="space-y-2">
                  <h4 className="font-medium text-sm text-gray-700 dark:text-dark-text-secondary transition-colors duration-300">
                    Ordem e Visibilidade
                  </h4>
                  {cardOrder.map((cardId, index) => {
                    const card = [...dashboardCards, ...cityCards].find(
                      (c) => c.id === cardId,
                    );
                    if (!card) return null;

                    return (
                      <div
                        key={card.id}
                        className="flex items-center justify-between p-2 rounded-lg bg-gray-50 dark:bg-dark-bg-secondary transition-colors duration-300"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={visibleCards.includes(card.id)}
                            onChange={() => {
                              if (visibleCards.includes(card.id)) {
                                setVisibleCards(
                                  visibleCards.filter((id) => id !== card.id),
                                );
                              } else {
                                setVisibleCards([...visibleCards, card.id]);
                              }
                            }}
                            className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          <span className="text-sm font-medium text-gray-800 dark:text-dark-text transition-colors duration-300">
                            {card.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              if (index > 0) {
                                const newOrder = [...cardOrder];
                                const temp = newOrder[index];
                                newOrder[index] = newOrder[index - 1];
                                newOrder[index - 1] = temp;
                                setCardOrder(newOrder);
                              }
                            }}
                            disabled={index === 0}
                            className="p-1 rounded-md hover:bg-gray-200 dark:hover:bg-dark-bg-tertiary disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-300"
                          >
                            <ChevronUp className="w-4 h-4 text-gray-600 dark:text-dark-text-secondary" />
                          </button>
                          <button
                            onClick={() => {
                              if (index < cardOrder.length - 1) {
                                const newOrder = [...cardOrder];
                                const temp = newOrder[index];
                                newOrder[index] = newOrder[index + 1];
                                newOrder[index + 1] = temp;
                                setCardOrder(newOrder);
                              }
                            }}
                            disabled={index === cardOrder.length - 1}
                            className="p-1 rounded-md hover:bg-gray-200 dark:hover:bg-dark-bg-tertiary disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-300"
                          >
                            <ChevronDown className="w-4 h-4 text-gray-600 dark:text-dark-text-secondary" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Enhanced Mobile Stats Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-3 gap-4">
              {orderedAndVisibleCards.map((card) => {
                if (!card) return null;
                const { Component, ...rest } = card;
                return (
                  <div
                    key={card.id}
                    className="transition duration-300 hover:scale-105"
                  >
                    <Card
                      {...rest}
                      cardId={card.id}
                      minimized={minimizedCards.includes(card.id)}
                      onToggleMinimize={handleToggleMinimize}
                    >
                      <Component />
                    </Card>
                  </div>
                );
              })}
            </div>

            {/* City Cards Section - Separated to avoid slider conflicts */}
            {orderedAndVisibleCityCards.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {orderedAndVisibleCityCards.map((card) => {
                  if (!card) return null;
                  const { Component, ...rest } = card;
                  return (
                    <div
                      key={card.id}
                      className="transition duration-300 hover:scale-105"
                    >
                      <Card
                        {...rest}
                        cardId={card.id}
                        minimized={minimizedCards.includes(card.id)}
                        onToggleMinimize={handleToggleMinimize}
                      >
                        <Component />
                      </Card>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Métricas Gamificadas */}
            <div className="bg-white dark:bg-dark-bg rounded-2xl border border-gray-200 dark:border-dark-border overflow-hidden">
              {/* Header */}
              <div className="bg-gray-50 dark:bg-dark-bg-secondary p-4 border-b border-gray-200 dark:border-dark-border">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-indigo-100 dark:bg-dark-bg-tertiary rounded-2xl">
                      <Target className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
                    </div>
                    <div>
                      <h2 className="font-semibold text-gray-900 dark:text-dark-text">
                        Metas
                      </h2>
                    </div>
                  </div>
                  <div className="text-sm text-gray-600 dark:text-dark-text-secondary bg-white dark:bg-dark-bg px-3 py-1 rounded-lg border border-gray-200 dark:border-dark-border">
                    <div className="font-medium">
                      {new Date().toLocaleDateString("pt-BR", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Content */}
              <div className="p-4">
                {/* Layout Desktop: Grid 3x2 */}
                <div className="hidden lg:grid lg:grid-cols-3 lg:gap-4">
                  {/* Coluna Hoje */}
                  <div className="bg-white dark:bg-dark-bg rounded-lg p-4 border border-gray-200 dark:border-dark-border">
                    <h3 className="font-semibold text-gray-900 dark:text-dark-text mb-4 flex items-center gap-2 justify-center">
                      <Sun className="w-5 h-5 text-yellow-500" />
                      Hoje
                    </h3>
                    <div className="space-y-6">
                      <RadialApprovalChart
                        current={periodMetrics.daily.visits}
                        goal={goals.daily.visits}
                        title="Visitas Realizadas"
                        showValues={true}
                        isCurrency={false}
                        level={getPerformanceLevel(
                          periodMetrics.daily.visits,
                          goals.daily.visits,
                        )}
                        motivationalMessage={getMotivationalMessage(
                          periodMetrics.daily.visits,
                          goals.daily.visits,
                        )}
                      />
                      <RadialApprovalChart
                        current={periodMetrics.daily.payments}
                        goal={goals.daily.payments}
                        title="Valor Recebido"
                        showValues={true}
                        isCurrency={true}
                        level={getPerformanceLevel(
                          periodMetrics.daily.payments,
                          goals.daily.payments,
                        )}
                        motivationalMessage={getMotivationalMessage(
                          periodMetrics.daily.payments,
                          goals.daily.payments,
                        )}
                      />
                    </div>
                  </div>

                  {/* Coluna Esta Semana */}
                  <div className="bg-white dark:bg-dark-bg rounded-lg p-4 border border-gray-200 dark:border-dark-border">
                    <h3 className="font-semibold text-gray-900 dark:text-dark-text mb-4 flex items-center gap-2 justify-center">
                      <CalendarDays className="w-5 h-5 text-blue-500" />
                      Esta Semana
                    </h3>
                    <div className="space-y-6">
                      <RadialApprovalChart
                        current={periodMetrics.weekly.visits}
                        goal={goals.weekly.visits}
                        title="Visitas Realizadas"
                        showValues={true}
                        isCurrency={false}
                        level={getPerformanceLevel(
                          periodMetrics.weekly.visits,
                          goals.weekly.visits,
                        )}
                        motivationalMessage={getMotivationalMessage(
                          periodMetrics.weekly.visits,
                          goals.weekly.visits,
                        )}
                      />
                      <RadialApprovalChart
                        current={periodMetrics.weekly.payments}
                        goal={goals.weekly.payments}
                        title="Valor Recebido"
                        showValues={true}
                        isCurrency={true}
                        level={getPerformanceLevel(
                          periodMetrics.weekly.payments,
                          goals.weekly.payments,
                        )}
                        motivationalMessage={getMotivationalMessage(
                          periodMetrics.weekly.payments,
                          goals.weekly.payments,
                        )}
                      />
                    </div>
                  </div>

                  {/* Coluna Este Mês */}
                  <div className="bg-white dark:bg-dark-bg rounded-lg p-4 border border-gray-200 dark:border-dark-border">
                    <h3 className="font-semibold text-gray-900 dark:text-dark-text mb-4 flex items-center gap-2 justify-center">
                      <CalendarRange className="w-5 h-5 text-purple-500" />
                      Este Mês
                    </h3>
                    <div className="space-y-6">
                      <RadialApprovalChart
                        current={periodMetrics.monthly.visits}
                        goal={goals.monthly.visits}
                        title="Visitas Realizadas"
                        showValues={true}
                        isCurrency={false}
                        level={getPerformanceLevel(
                          periodMetrics.monthly.visits,
                          goals.monthly.visits,
                        )}
                        motivationalMessage={getMotivationalMessage(
                          periodMetrics.monthly.visits,
                          goals.monthly.visits,
                        )}
                      />
                      <RadialApprovalChart
                        current={periodMetrics.monthly.payments}
                        goal={goals.monthly.payments}
                        title="Valor Recebido"
                        showValues={true}
                        isCurrency={true}
                        level={getPerformanceLevel(
                          periodMetrics.monthly.payments,
                          goals.monthly.payments,
                        )}
                        motivationalMessage={getMotivationalMessage(
                          periodMetrics.monthly.payments,
                          goals.monthly.payments,
                        )}
                      />
                    </div>
                  </div>
                </div>

                {/* Layout Mobile: Slides */}
                <div className="lg:hidden">
                  <div
                    className="relative overflow-hidden"
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                  >
                    <div
                      className="flex transition-transform duration-300 ease-in-out"
                      style={{
                        transform: `translateX(-${currentSlideIndex * 100}%)`,
                      }}
                    >
                      {mobileSlides.map((slide) => {
                        const metrics =
                          slide.id === "daily"
                            ? periodMetrics.daily
                            : slide.id === "weekly"
                              ? periodMetrics.weekly
                              : periodMetrics.monthly;
                        const goalsPeriod =
                          slide.id === "daily"
                            ? goals.daily
                            : slide.id === "weekly"
                              ? goals.weekly
                              : goals.monthly;
                        const Icon = slide.icon;

                        return (
                          <div key={slide.id} className="w-full flex-shrink-0">
                            <div className="bg-white dark:bg-dark-bg rounded-lg p-3 border border-gray-200 dark:border-dark-border">
                              <h3 className="font-semibold text-gray-900 dark:text-dark-text mb-3 flex items-center gap-2">
                                <Icon
                                  className={`w-5 h-5 ${
                                    slide.color === "yellow"
                                      ? "text-yellow-500"
                                      : slide.color === "blue"
                                        ? "text-blue-500"
                                        : "text-purple-500"
                                  }`}
                                />
                                {slide.title}
                              </h3>
                              <div className="grid grid-cols-1 gap-2">
                                <RadialApprovalChart
                                  current={metrics.visits}
                                  goal={goalsPeriod.visits}
                                  title="Visitas Realizadas"
                                  showValues={true}
                                  isCurrency={false}
                                  level={getPerformanceLevel(
                                    metrics.visits,
                                    goalsPeriod.visits,
                                  )}
                                  motivationalMessage={getMotivationalMessage(
                                    metrics.visits,
                                    goalsPeriod.visits,
                                  )}
                                />
                                <RadialApprovalChart
                                  current={metrics.payments}
                                  goal={goalsPeriod.payments}
                                  title="Valor Recebido"
                                  showValues={true}
                                  isCurrency={true}
                                  level={getPerformanceLevel(
                                    metrics.payments,
                                    goalsPeriod.payments,
                                  )}
                                  motivationalMessage={getMotivationalMessage(
                                    metrics.payments,
                                    goalsPeriod.payments,
                                  )}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Indicadores de navegação */}
                  <div className="flex justify-center mt-3 space-x-2">
                    {mobileSlides.map((slide, index) => (
                      <button
                        key={slide.id}
                        onClick={() => goToSlide(index)}
                        className={`h-2 rounded-full transition-all duration-300 ${
                          index === currentSlideIndex
                            ? "w-8 bg-indigo-600 dark:bg-indigo-500"
                            : "w-2 bg-gray-300 dark:bg-dark-bg-tertiary hover:bg-gray-400 dark:hover:bg-dark-border"
                        }`}
                        aria-label={`Ir para ${slide.title}`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );

      case "collections":
        if (isWalletCollector) {
          return renderInternalWallet();
        }

        return (
          <div className="space-y-3 md:space-y-6">
            {user?.id && carteiraExterno && (
              <MeuDesempenho
                userId={user.id}
                myCollections={myCollections || []}
                salePayments={salePayments}
                metaMes={metaExterno?.payments_goal ?? 0}
                versaoRegistros={versaoRegistros}
                carteira={carteiraExterno}
                onFiltrar={irParaListaExterno}
                externo={{
                  visitasMes: periodMetrics.monthly.visits,
                  metaVisitasMes: metaExterno?.visits_goal ?? 0,
                }}
              />
            )}
            <div ref={listaExternoRef} className="scroll-mt-4">
            {showFilterBar && (
              <FilterBar
                filters={filters}
                onFilterChange={setFilters}
                userType={user?.type || "collector"}
              />
            )}
            <CollectionTable
              ref={collectionTableRef}
              collections={filteredCollections}
              userType={user?.type || "collector"}
              showGrouped={true}
              collectorId={user?.id}
              showFilterBar={showFilterBar}
              onToggleFilterBar={() => setShowFilterBar(!showFilterBar)}
            />
            </div>
          </div>
        );

      case "route":
        if (isWalletCollector) {
          return renderInternalWallet();
        }
        return <RouteMap clientGroups={getClientGroups(user?.id)} />;

      case "visits":
        if (isWalletCollector) {
          return renderInternalWallet();
        }
        return <VisitScheduler />;

      case "contact-schedule":
        if (!isWalletCollector || !user?.id) return null;
        return <ContactScheduler collectorId={user.id} />;

      default:
        return null;
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-16 pt-16 lg:pt-16">
      {/* Tab Content */}
      <TabTransition activeKey={activeTab}>{renderTabContent()}</TabTransition>

      {/* Modais Globais (fora do TabTransition para evitar conflitos de stacking context) */}
      {isLogModalOpen && selectedClientForLog && (
        <LogContactModal
          client={selectedClientForLog}
          linkedVisit={linkedVisit}
          canalUsado={canalUsadoLog}
          onCancelarAgendamento={(visita) => {
            setIsLogModalOpen(false);
            setSelectedClientForLog(null);
            setCancelContactVisit(visita);
          }}
          onClose={() => {
            setIsLogModalOpen(false);
            setSelectedClientForLog(null);
          }}
          onSuccess={() => {
            setIsLogModalOpen(false);
            setSelectedClientForLog(null);
            setVersaoRegistros((v) => v + 1);
          }}
          onRegistrarPagamento={() => {
            // "Cliente diz que ja pagou" com comprovante: abre a ficha ja no
            // registro do pagamento.
            setSelectedClientForDetail(selectedClientForLog);
            setAbrirPagamentoNaFicha(true);
            setIsDetailModalOpen(true);
          }}
        />
      )}

      {cancelContactVisit && (
        <CancelContactModal
          visit={cancelContactVisit}
          onClose={() => setCancelContactVisit(null)}
          onSuccess={() => {
            setCancelContactVisit(null);
            setVersaoRegistros((v) => v + 1);
          }}
        />
      )}

      {isDetailModalOpen && selectedClientForDetail && (
        <ClientDetailModal
          clientGroup={selectedClientForDetail}
          userType={user?.type || "collector"}
          abrirPagamento={abrirPagamentoNaFicha}
          onClose={() => {
            setIsDetailModalOpen(false);
            setSelectedClientForDetail(null);
            setAbrirPagamentoNaFicha(false);
            // Pode ter registrado pagamento no detalhe: o lote da fila rele.
            setVersaoRegistros((v) => v + 1);
          }}
        />
      )}

      {isSimularAcordoOpen && selectedClientForAcordo && (
        <SimularAcordoModal
          client={selectedClientForAcordo}
          onClose={() => {
            setIsSimularAcordoOpen(false);
            setSelectedClientForAcordo(null);
          }}
          onFecharAcordo={(sim) => {
            setSimulacaoAcordo(sim);
            setIsSimularAcordoOpen(false);
            setIsAcordoModalOpen(true);
          }}
        />
      )}

      {isAcordoModalOpen && selectedClientForAcordo && (
        <AcordoModal
          client={selectedClientForAcordo}
          simulacao={simulacaoAcordo}
          onClose={() => {
            setIsAcordoModalOpen(false);
            setSimulacaoAcordo(null);
            setSelectedClientForAcordo(null);
          }}
          onSuccess={() => {
            setIsAcordoModalOpen(false);
            setSimulacaoAcordo(null);
            setSelectedClientForAcordo(null);
            setVersaoRegistros((v) => v + 1);
          }}
        />
      )}

      {selectedAcordoId && (
        <AcordoDetailModal
          acordoId={selectedAcordoId}
          onClose={() => {
            setSelectedAcordoId(null);
            // Pode ter recebido parcela do acordo: Meu desempenho e a
            // Recuperacao do Mes releem acordo_pagamentos (2026-11-23 -- o
            // valor so aparecia depois de recarregar a pagina).
            setVersaoRegistros((v) => v + 1);
          }}
        />
      )}
    </div>
  );
};

export default CollectorDashboard;
