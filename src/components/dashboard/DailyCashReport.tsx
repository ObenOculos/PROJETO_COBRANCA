import React, {
  useState,
  useMemo,
  useCallback,
  useEffect,
  useRef,
  useDeferredValue,
} from "react";
import {
  Calendar,
  Download,
  FileText,
  Printer,
  RefreshCw,
  ChevronDown,
  FileSpreadsheet,
  Users,
  Store,
  Wallet,
} from "lucide-react";
import { createPortal } from "react-dom";
import { Collection, isCollectorType } from "../../types";
import { formatCurrency, formatDate } from "../../utils/formatters";
import { supabase } from "../../lib/supabase";
import { useCollection } from "../../contexts/CollectionContext";
import {
  isAjusteOuEstorno,
  resolveSaleKey,
  valorRecebidoTotal,
} from "../../filters/sales";
import { useAuth } from "../../contexts/AuthContext";
import ClientDetailModal from "./ClientDetailModal";
import Pagination from "../common/Pagination";
import FiltroMultiplo from "../common/FiltroMultiplo";
import {
  identificarCliente,
  razaoSocialDistinta,
  type IdentificacaoCliente,
} from "../../utils/clienteNome";
import MenuEscolha from "../common/MenuEscolha";
import { collectionsBalanceSplit } from "../../filters/clientStatus";
import { CampoBusca } from "../common/KitListaGestor";
import { documentoCombina } from "../../filters/documento";
import {
  formaAcordo,
  formaPagamentoGrupo,
  formaPagamentoRotulo,
} from "../../config/formasPagamento";
import { estiloFormaPagamento } from "../../config/formasPagamentoEstilo";
import { fetchAllRows } from "../../utils/fetchAllRows";
import {
  clientesDoCaixa,
  excelDoCaixa,
  impressaoDoCaixa,
  txtDoCaixa,
} from "../../utils/relatorioCaixa";
import { ClientGroup } from "../../types";

/** Cobradores à vista antes do "Ver todos". */
const COBRADORES_VISIVEIS = 8;

interface DailyCashReportProps {
  collections: Collection[];
}

interface DailyReportData {
  date: string;
  totalReceived: number;
  /** Quantidade de pagamentos (cada registro de pagamento conta 1). */
  totalPayments: number;
  /** Soma dos descontos dados NOS pagamentos do período. */
  totalPaymentDiscount: number;
  /** Juros/multa cobrados junto (ja incluidos em totalReceived). */
  totalPaymentJuros: number;
  /** Recebido por forma de pagamento (maior valor primeiro). */
  byMethod: { grupo: string; rotulo: string; valor: number; qtd: number }[];
  collectorSummary: {
    collectorId: string;
    collectorName: string;
    receivedAmount: number;
    /** Quantidade de pagamentos do cobrador. */
    transactionCount: number;
    jurosAmount: number;
    discountAmount: number;
    clients: string[];
    saleNumbers: string[];
  }[];
  payments: {
    saleKey: string;
    client: string;
    saleNumber: string;
    store: string;
    totalOriginalValue: number;
    totalReceivedValue: number;
    totalPendingValue: number;
    /** Desconto dado neste pagamento. */
    paymentDiscount: number;
    /** Juros/multa deste pagamento (ja incluidos em totalReceivedValue). */
    paymentJuros: number;
    totalDebt: number;
    remainingDebt: number;
    receivedDate: string;
    collectorId: string;
    collector: string;
    paymentMethod: string;
    /** Estorno/ajuste: de onde veio o valor (observacao + motivo). */
    observacao?: string;
    installments: {
      collectionId: number | string;
      originalValue: number;
      receivedValue: number;
      pendingValue: number;
    }[];
    clientDocument: string;
  }[];
}

// Estorno e ajuste no Caixa (01/12): mostra o porque junto da linha, para
// ninguem precisar perguntar de onde veio o valor. Pagamento comum: nada.
const observacaoAjuste = (p: {
  paymentAmount: number;
  paymentMethod?: string | null;
  estornoDe?: string | null;
  notes?: string | null;
  motivo?: string | null;
}): string | undefined => {
  if (!isAjusteOuEstorno(p)) return undefined;
  const motivo = p.motivo?.trim();
  const partes = [p.notes?.trim(), motivo ? `Motivo: ${motivo}` : ""].filter(
    Boolean,
  );
  return partes.length > 0 ? partes.join(" · ") : undefined;
};

const semAcento = (s: string): string =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Busca da lista: qualquer nome do cliente (sem acento), CPF/CNPJ, código
 * na loja ou começo do nº da venda. */
const pagamentoCombina = (
  p: { client: string; clientDocument: string; saleNumber: string },
  busca: string,
  identificar: (documento: string, nome: string) => IdentificacaoCliente,
): boolean => {
  const termo = semAcento(busca.trim());
  if (!termo) return true;
  const venda = termo.replace(/^#\s*/, "");
  const cliente = identificar(p.clientDocument, p.client);
  return (
    [p.client, cliente.principal, ...cliente.outros].some((n) =>
      semAcento(n).includes(termo),
    ) ||
    cliente.codigos.some((c) => c.codigo.toLowerCase() === termo) ||
    documentoCombina(p.clientDocument, busca) ||
    // Pagamento de acordo pode trazer várias vendas: "123, 456".
    (venda !== "" &&
      p.saleNumber.split(", ").some((n) => n.startsWith(venda)))
  );
};

// Helper function to get current date in Brazilian timezone
const getCurrentDateBR = (): string => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

// Helper function to format date to YYYY-MM-DD
const formatDateToInput = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

// Helper functions for quick date ranges
const getQuickDateRanges = () => {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  const day = today.getDate();

  return {
    hoje: {
      label: "Hoje",
      start: formatDateToInput(today),
      end: formatDateToInput(today),
      single: true,
    },
    ontem: {
      label: "Ontem",
      start: formatDateToInput(new Date(year, month, day - 1)),
      end: formatDateToInput(new Date(year, month, day - 1)),
      single: true,
    },
    semanaPassada: {
      label: "Semana Passada",
      start: formatDateToInput(new Date(year, month, day - 7)),
      end: formatDateToInput(new Date(year, month, day - 1)),
      single: false,
    },
    mesAtual: {
      label: "Mês Atual",
      start: formatDateToInput(new Date(year, month, 1)),
      end: formatDateToInput(today),
      single: false,
    },
    mesPassado: {
      label: "Mês Passado",
      start: formatDateToInput(new Date(year, month - 1, 1)),
      end: formatDateToInput(new Date(year, month, 0)), // Last day of previous month
      single: false,
    },
    ultimos30Dias: {
      label: "Últimos 30 dias",
      start: formatDateToInput(new Date(year, month, day - 30)),
      end: formatDateToInput(today),
      single: false,
    },
    trimestre: {
      label: "Último Trimestre",
      start: formatDateToInput(new Date(year, month - 3, day)),
      end: formatDateToInput(today),
      single: false,
    },
    semestre: {
      label: "Último Semestre",
      start: formatDateToInput(new Date(year, month - 6, day)),
      end: formatDateToInput(today),
      single: false,
    },
  };
};

// Linhas por página na lista de pagamentos (padrão 10).
const PER_PAGE_OPTIONS = [10, 25, 50, 100];

type QuickRangeKey = keyof ReturnType<typeof getQuickDateRanges>;

/** Períodos do dia a dia, em botão; os demais ficam em "Outro período". */
const PERIODOS_BOTAO: QuickRangeKey[] = [
  "hoje",
  "ontem",
  "mesAtual",
  "mesPassado",
];

const DailyCashReport: React.FC<DailyCashReportProps> = ({ collections }) => {
  const {
    users,
    salePayments,
    refreshData,
    getClientGroups,
    acordoAtivoOverdueMap,
    clientesRegistry,
  } = useCollection();
  const identificar = useCallback(
    (documento: string, nome: string) =>
      identificarCliente(clientesRegistry.get(documento), nome),
    [clientesRegistry],
  );
  const { user } = useAuth();

  const [selectedClientForModal, setSelectedClientForModal] =
    useState<ClientGroup | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(getCurrentDateBR());
  const [endDate, setEndDate] = useState<string>(getCurrentDateBR());
  // Paginação da lista de pagamentos: intervalos grandes podem gerar milhares
  // de linhas; renderizar tudo de uma vez trava o navegador.
  const [detailsPage, setDetailsPage] = useState(1);
  const [perPage, setPerPage] = useState(PER_PAGE_OPTIONS[0]);
  const [dateRangeMode, setDateRangeMode] = useState<"single" | "range">(
    "single",
  );
  // "Escolher datas" aberto (datas livres em vez de um atalho).
  const [customDates, setCustomDates] = useState(false);
  // Filtro de cobrador/loja por exclusão (igual ao Resumo por Cobrador):
  // conjunto vazio = todos selecionados; marcar/desmarcar no dropdown.
  const [excludedCollectorIds, setExcludedCollectorIds] = useState<
    Set<string>
  >(new Set());
  const [excludedStores, setExcludedStores] = useState<Set<string>>(
    new Set(),
  );
  // Clique na linha de quem não está no menu de cobradores (gestor, "Não
  // atribuído"): filtra só a lista. Cobrador do menu usa o filtro de cima.
  const [focusCollector, setFocusCollector] = useState<string | null>(null);
  // Tabela à vista: a lista de pagamentos ou o resumo por cobrador.
  const [tabela, setTabela] = useState<"pagamentos" | "cobradores">(
    "pagamentos",
  );
  const [verTodosCobradores, setVerTodosCobradores] = useState(false);
  // Forma de pagamento clicada no card do total: filtra só a lista.
  const [focusForma, setFocusForma] = useState<string | null>(null);
  // Busca por cliente, CPF ou venda: filtra só a lista, não o total.
  const [busca, setBusca] = useState("");
  const dfBusca = useDeferredValue(busca);
  const [showUpdateNotification, setShowUpdateNotification] = useState(false);
  const [showExportOptions, setShowExportOptions] = useState(false);
  const exportDropdownRef = useRef<HTMLDivElement>(null);

  // Item 66, etapa 3: pagamentos que o cliente fez na loja/banco, atribuídos
  // ao cobrador (pedido dele ou exceção do gestor aprovada) -- crédito de
  // desempenho, não é sale_payments (migration 20261116000003). Lê a view
  // atribuicoes_pagamento_vigentes (valor_vigente = LEAST(valor_aprovado,
  // valor_recebido atual); some se o ERP desfizer a baixa -- migration
  // 20261117000007). Busca uma vez; "Atualizar" (refreshData) não refaz
  // esta consulta local.
  const [atribuicoesAprovadas, setAtribuicoesAprovadas] = useState<
    {
      lote: string;
      documento: string;
      cliente: string | null;
      venda: number | null;
      valor: number;
      data_pagamento: string;
      solicitado_por_id: string;
    }[]
  >([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("atribuicoes_pagamento_vigentes")
        .select(
          "lote, documento, cliente, venda, valor_vigente, data_pagamento, solicitado_por_id",
        );
      if (error) {
        console.error(
          "Erro ao buscar pagamentos atribuídos (pago na loja):",
          error,
        );
        return;
      }
      if (!cancelled) {
        setAtribuicoesAprovadas(
          (data || [])
            .filter(
              (r) => r.lote && r.documento && r.solicitado_por_id && r.data_pagamento,
            )
            .map((r) => ({
              lote: r.lote as string,
              documento: r.documento as string,
              cliente: r.cliente,
              venda: r.venda,
              valor: Number(r.valor_vigente) || 0,
              data_pagamento: String(r.data_pagamento).slice(0, 10),
              solicitado_por_id: r.solicitado_por_id as string,
            })),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Parcelas de acordo recebidas (2026-11-23): registrar_pagamento_acordo
  // grava só em acordo_pagamentos, nunca em sale_payments -- sem isto o
  // Caixa não mostrava dinheiro de acordo (Meu desempenho, Resumo e
  // Conferência já mostravam). Decisões do usuário: forma "Acordo — <forma
  // combinada>" (o app não grava a forma ao receber; entrada = Pix); parcela
  // que a LOJA recebeu (espelho da SSÓtica) em linha à parte "Acordo pago na
  // loja"; soma por parcela e dia (correção técnica que se anula no mesmo dia
  // some; o que sobra negativo é estorno); juros/multa na coluna de juros.
  // Busca uma vez, como as atribuições.
  const [acordoPagamentos, setAcordoPagamentos] = useState<
    {
      parcelaId: string;
      numero: number;
      numeroParcelas: number;
      acordoId: string;
      documento: string;
      cliente: string | null;
      forma: string | null;
      titulos: number[];
      valor: number;
      encargos: number;
      data: string;
      collectorId: string | null;
      notes: string | null;
      registradoPorId: string | null;
    }[]
  >([]);
  useEffect(() => {
    let cancelled = false;
    type Linha = {
      acordo_parcela_id: string;
      valor_pago: number | string;
      valor_encargos: number | string | null;
      data_pagamento: string;
      collector_id: string | null;
      notes: string | null;
      registrado_por_id: string | null;
      acordo_parcelas: {
        numero: number;
        acordo_id: string;
        acordos: {
          client_document: string;
          client_name: string | null;
          forma_pagamento_parcelas: string | null;
          numero_parcelas: number;
          acordo_titulos: { collection_id: number }[];
        };
      };
    };
    (async () => {
      try {
        const linhas = await fetchAllRows<Linha>(
          (de, ate) =>
            supabase
              .from("acordo_pagamentos")
              .select(
                "acordo_parcela_id, valor_pago, valor_encargos, data_pagamento, collector_id, notes, registrado_por_id, acordo_parcelas!inner(numero, acordo_id, acordos!inner(client_document, client_name, forma_pagamento_parcelas, numero_parcelas, acordo_titulos(collection_id)))",
              )
              .order("id")
              .range(de, ate)
              .returns<Linha[]>(),
          () => cancelled,
        );
        if (cancelled) return;
        setAcordoPagamentos(
          linhas.map((l) => ({
            parcelaId: l.acordo_parcela_id,
            numero: l.acordo_parcelas.numero,
            numeroParcelas: l.acordo_parcelas.acordos.numero_parcelas,
            acordoId: l.acordo_parcelas.acordo_id,
            documento: l.acordo_parcelas.acordos.client_document,
            cliente: l.acordo_parcelas.acordos.client_name,
            forma: l.acordo_parcelas.acordos.forma_pagamento_parcelas,
            titulos: (l.acordo_parcelas.acordos.acordo_titulos ?? []).map(
              (t) => Number(t.collection_id),
            ),
            valor: Number(l.valor_pago) || 0,
            encargos: Number(l.valor_encargos) || 0,
            data: String(l.data_pagamento).slice(0, 10),
            collectorId: l.collector_id,
            notes: l.notes,
            registradoPorId: l.registrado_por_id,
          })),
        );
      } catch (err) {
        // Sem esta fonte o Caixa segue com os demais pagamentos.
        console.error("Erro ao buscar pagamentos de acordo:", err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Versões diferidas dos filtros que alimentam o cálculo pesado (reportData).
  // Os controles continuam usando o estado bruto (respondem na hora); o
  // recálculo roda numa renderização de baixa prioridade, o que permite pintar
  // o aviso de carregamento ANTES de ocupar a thread com o período.
  const dfSelectedDate = useDeferredValue(selectedDate);
  const dfEndDate = useDeferredValue(endDate);
  const dfDateRangeMode = useDeferredValue(dateRangeMode);
  const dfExcludedCollectorIds = useDeferredValue(excludedCollectorIds);
  const dfExcludedStores = useDeferredValue(excludedStores);

  // Enquanto o valor bruto e o diferido divergem, há um recálculo pendente.
  const isCalculating =
    selectedDate !== dfSelectedDate ||
    endDate !== dfEndDate ||
    dateRangeMode !== dfDateRangeMode ||
    excludedCollectorIds !== dfExcludedCollectorIds ||
    excludedStores !== dfExcludedStores;

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        exportDropdownRef.current &&
        !exportDropdownRef.current.contains(event.target as Node)
      ) {
        setShowExportOptions(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Aviso "Atualizado" quando chegam dados novos. O recálculo já acontece
  // sozinho (reportData depende de salePayments/collections).
  const isFirstDataRef = useRef(true);
  useEffect(() => {
    if (isFirstDataRef.current) {
      isFirstDataRef.current = false;
      return;
    }
    setShowUpdateNotification(true);

    // Esconder notificação após 3 segundos
    const timer = setTimeout(() => {
      setShowUpdateNotification(false);
    }, 3000);

    return () => clearTimeout(timer);
  }, [salePayments, collections]);

  const quickRanges = getQuickDateRanges();

  const applyQuickDateRange = (rangeKey: QuickRangeKey) => {
    const range = quickRanges[rangeKey];
    setCustomDates(false);
    setDateRangeMode(range.single ? "single" : "range");
    setSelectedDate(range.start);
    setEndDate(range.end);
  };

  // Atalho que corresponde às datas escolhidas (chip azul).
  const activeQuickRange = customDates
    ? null
    : ((Object.keys(quickRanges) as QuickRangeKey[]).find(
        (key) =>
          quickRanges[key].start === selectedDate &&
          (dateRangeMode === "single"
            ? quickRanges[key].single
            : quickRanges[key].end === endDate),
      ) ?? null);

  // Valor do menu "Outro período": vazio quando um dos botões está ativo.
  const outroPeriodo = !activeQuickRange
    ? "datas"
    : PERIODOS_BOTAO.includes(activeQuickRange)
      ? ""
      : activeQuickRange;

  const openCustomDates = () => {
    setCustomDates(true);
    setDateRangeMode("range");
    if (endDate < selectedDate) setEndDate(selectedDate);
  };

  // Get unique stores and collectors for filter options
  const availableStores = useMemo(() => {
    const stores = new Set<string>();
    collections.forEach((c) => {
      if (c.nome_da_loja) stores.add(c.nome_da_loja);
    });
    return Array.from(stores).sort();
  }, [collections]);

  const availableCollectors = useMemo(() => {
    return users
      .filter((u) => isCollectorType(u.type))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [users]);

  const handleOpenClientModal = (document: string) => {
    const groups = getClientGroups();
    const group = groups.find((g) => g.document === document);
    if (group) {
      setSelectedClientForModal(group);
    }
  };

  // Parcelas agrupadas por documento do cliente. Antes, cada pagamento
  // varria a carteira inteira 3–4 vezes (find/filter em `collections`). A
  // ordem dentro de cada grupo é a mesma de `collections`, então o "primeiro
  // que bate" continua o mesmo.
  const collectionsByDoc = useMemo(() => {
    const map = new Map<string, Collection[]>();
    for (const c of collections) {
      if (!c.documento) continue;
      const list = map.get(c.documento);
      if (list) list.push(c);
      else map.set(c.documento, [c]);
    }
    return map;
  }, [collections]);

  const reportData = useMemo((): DailyReportData => {
    // Lê os filtros diferidos (o cálculo pesado roda em baixa prioridade).
    const selectedDate = dfSelectedDate;
    const endDate = dfEndDate;
    const dateRangeMode = dfDateRangeMode;
    const excludedCollectorIds = dfExcludedCollectorIds;
    const excludedStores = dfExcludedStores;

    // Com cobradores escolhidos, so entra quem esta marcado: pagamento lancado
    // por gestor (ou sem cobrador) nao esta no menu e passava pelo filtro.
    const idsCobradores = new Set(availableCollectors.map((u) => u.id));
    const foraDoFiltro = (id: string | null | undefined) =>
      excludedCollectorIds.size > 0 &&
      (!id || excludedCollectorIds.has(id) || !idsCobradores.has(id));

    const NO_ROWS: Collection[] = [];
    const rowsOf = (doc: string | undefined) =>
      (doc && collectionsByDoc.get(doc)) || NO_ROWS;
    // Parcela da mesma venda; sem ela (ex.: venda 0), qualquer parcela do cliente.
    const relatedOf = (payment: (typeof salePayments)[number]) => {
      const rows = rowsOf(payment.clientDocument);
      return (
        rows.find((c) => resolveSaleKey(c) === payment.saleNumber) ?? rows[0]
      );
    };

    // Loja da venda paga (o cliente pode ter titulos em mais de uma); sem achar
    // a venda, a da primeira parcela do cliente.
    const lojaDe = (
      doc: string,
      ehDaVenda: (c: Collection) => boolean,
    ): string => {
      const rows = rowsOf(doc);
      return (rows.find((c) => ehDaVenda(c)) ?? rows[0])?.nome_da_loja || "";
    };

    const filteredPayments = salePayments.filter((payment) => {
      const paymentDate = payment.paymentDate;
      if (!paymentDate) return false;

      const isInDateRange =
        dateRangeMode === "single"
          ? paymentDate === selectedDate
          : paymentDate >= selectedDate && paymentDate <= endDate;
      if (!isInDateRange) return false;

      if (foraDoFiltro(payment.collectorId)) return false;

      // Loja vem da parcela (sale_payments não guarda a loja).
      if (excludedStores.size > 0) {
        const relatedCollection = relatedOf(payment);
        if (
          relatedCollection?.nome_da_loja &&
          excludedStores.has(relatedCollection.nome_da_loja)
        ) {
          return false;
        }
      }

      return true;
    });

    // Agrupar por cobrador (cada pagamento conta uma vez).
    const collectorMap = new Map<
      string,
      {
        collectorId: string;
        collectorName: string;
        receivedAmount: number;
        transactionCount: number;
        jurosAmount: number;
        discountAmount: number;
        clients: Set<string>;
        saleNumbers: Set<string>;
      }
    >();

    filteredPayments.forEach((payment) => {
      const collectorId = payment.collectorId || "unknown";
      if (!collectorMap.has(collectorId)) {
        collectorMap.set(collectorId, {
          collectorId,
          collectorName:
            users.find((u) => u.id === collectorId)?.name || "Não atribuído",
          receivedAmount: 0,
          transactionCount: 0,
          jurosAmount: 0,
          discountAmount: 0,
          clients: new Set(),
          saleNumbers: new Set(),
        });
      }
      const collectorData = collectorMap.get(collectorId)!;
      collectorData.receivedAmount += valorRecebidoTotal(payment);
      collectorData.transactionCount += 1;
      collectorData.jurosAmount += Number(payment.jurosAmount) || 0;
      collectorData.discountAmount += Number(payment.discountAmount) || 0;
      // Por documento: nomes iguais de pessoas diferentes contavam como um.
      collectorData.clients.add(
        payment.clientDocument || payment.clientName || "Cliente não informado",
      );
      const saleNumber = payment.saleNumber?.toString() || "";
      if (saleNumber) collectorData.saleNumbers.add(saleNumber);
    });

    // Uma linha por pagamento.
    const salesPaymentMap = new Map<
      string,
      DailyReportData["payments"][number]
    >();

    // Item 66, etapa 3: agrupa as atribuições aprovadas do período (um lote
    // pode ter parcelas de vendas diferentes do mesmo cliente -- ver caso da
    // Jucelia) e credita como se fosse mais um pagamento, forma própria.
    const atribPorLote = new Map<
      string,
      {
        documento: string;
        cliente: string | null;
        solicitadoPor: string;
        valor: number;
        dataPagamento: string;
        vendas: Set<string>;
      }
    >();
    atribuicoesAprovadas.forEach((a) => {
      const emIntervalo =
        dateRangeMode === "single"
          ? a.data_pagamento === selectedDate
          : a.data_pagamento >= selectedDate && a.data_pagamento <= endDate;
      if (!emIntervalo) return;
      if (foraDoFiltro(a.solicitado_por_id)) return;
      if (excludedStores.size > 0) {
        const loja = lojaDe(a.documento, (c) => resolveSaleKey(c) === a.venda);
        if (loja && excludedStores.has(loja)) return;
      }
      const atual = atribPorLote.get(a.lote) ?? {
        documento: a.documento,
        cliente: a.cliente,
        solicitadoPor: a.solicitado_por_id,
        valor: 0,
        dataPagamento: a.data_pagamento,
        vendas: new Set<string>(),
      };
      atual.valor += a.valor;
      atual.vendas.add(a.venda ? String(a.venda) : "avulsa");
      atribPorLote.set(a.lote, atual);
    });
    atribPorLote.forEach((info, lote) => {
      const collectorId = info.solicitadoPor || "unknown";
      if (!collectorMap.has(collectorId)) {
        collectorMap.set(collectorId, {
          collectorId,
          collectorName:
            users.find((u) => u.id === collectorId)?.name || "Não atribuído",
          receivedAmount: 0,
          transactionCount: 0,
          jurosAmount: 0,
          discountAmount: 0,
          clients: new Set(),
          saleNumbers: new Set(),
        });
      }
      const collectorData = collectorMap.get(collectorId)!;
      collectorData.receivedAmount += info.valor;
      collectorData.transactionCount += 1;
      collectorData.clients.add(info.documento);

      const clientRows = rowsOf(info.documento);
      const totalDebtValue = clientRows.reduce(
        (sum, c) => sum + (c.valor_original || 0),
        0,
      );
      const totalAlreadyPaidValue = clientRows.reduce(
        (sum, c) => sum + (c.valor_recebido || 0),
        0,
      );
      const totalDiscountValue = clientRows.reduce(
        (sum, c) => sum + (c.desconto || 0),
        0,
      );
      const currentRemainingDebt = Math.max(
        0,
        totalDebtValue - (totalAlreadyPaidValue + totalDiscountValue),
      );

      salesPaymentMap.set(`atrib:${lote}`, {
        saleKey: `atrib:${lote}`,
        client: info.cliente || clientRows[0]?.cliente || info.documento,
        clientDocument: info.documento,
        saleNumber: Array.from(info.vendas).join(", "),
        store: lojaDe(info.documento, (c) =>
          info.vendas.has(String(resolveSaleKey(c))),
        ),
        totalOriginalValue: info.valor,
        totalReceivedValue: info.valor,
        totalPendingValue: 0,
        paymentDiscount: 0,
        paymentJuros: 0,
        totalDebt: totalDebtValue,
        remainingDebt: currentRemainingDebt,
        receivedDate: info.dataPagamento,
        collectorId,
        collector: collectorData.collectorName,
        paymentMethod: "atribuicao_pago_loja",
        installments: [],
      });
    });

    // Parcelas de acordo: uma linha por parcela x dia x cobrador x origem
    // (cobrador recebeu / loja recebeu). Lançamentos que se anulam no mesmo
    // dia somem; saldo negativo vira estorno.
    const acordoPorChave = new Map<
      string,
      {
        documento: string;
        cliente: string | null;
        collectorId: string;
        acordoId: string;
        numero: number;
        numeroParcelas: number;
        forma: string;
        titulos: number[];
        valor: number;
        encargos: number;
        data: string;
      }
    >();
    acordoPagamentos.forEach((p) => {
      const emIntervalo =
        dateRangeMode === "single"
          ? p.data === selectedDate
          : p.data >= selectedDate && p.data <= endDate;
      if (!emIntervalo) return;
      const collectorId = p.collectorId || "unknown";
      if (foraDoFiltro(p.collectorId)) return;
      if (excludedStores.size > 0) {
        const loja = lojaDe(p.documento, (c) =>
          p.titulos.includes(c.id_parcela),
        );
        if (loja && excludedStores.has(loja)) return;
      }
      // Espelho da importação da SSÓtica: a loja recebeu (migration
      // 20261113000001, registrar_pagamento_acordo_interno sem autor).
      const pagoNaLoja =
        !p.registradoPorId && (p.notes ?? "").startsWith("SSÓtica:");
      const forma = pagoNaLoja
        ? "acordo_pago_loja"
        : formaAcordo(
            (p.notes ?? "").startsWith("Entrada via Pix") ? "Pix" : p.forma,
          );
      const chave = `${p.parcelaId}|${p.data}|${collectorId}|${pagoNaLoja ? "loja" : "cob"}`;
      const atual = acordoPorChave.get(chave) ?? {
        documento: p.documento,
        cliente: p.cliente,
        collectorId,
        acordoId: p.acordoId,
        numero: p.numero,
        numeroParcelas: p.numeroParcelas,
        forma,
        titulos: p.titulos,
        valor: 0,
        encargos: 0,
        data: p.data,
      };
      atual.valor += p.valor;
      atual.encargos += p.encargos;
      acordoPorChave.set(chave, atual);
    });
    acordoPorChave.forEach((info, chave) => {
      const valor = Math.round(info.valor * 100) / 100;
      if (Math.abs(valor) < 0.005) return;
      const encargos = Math.round(info.encargos * 100) / 100;
      const collectorId = info.collectorId;
      if (!collectorMap.has(collectorId)) {
        collectorMap.set(collectorId, {
          collectorId,
          collectorName:
            users.find((u) => u.id === collectorId)?.name || "Não atribuído",
          receivedAmount: 0,
          transactionCount: 0,
          jurosAmount: 0,
          discountAmount: 0,
          clients: new Set(),
          saleNumbers: new Set(),
        });
      }
      const clientRows = rowsOf(info.documento);
      const collectorData = collectorMap.get(collectorId)!;
      collectorData.receivedAmount += valor;
      collectorData.transactionCount += 1;
      collectorData.jurosAmount += encargos;
      collectorData.clients.add(info.documento);
      // Vendas dos títulos do acordo (para a coluna Venda).
      const vendas = new Set<string>();
      info.titulos.forEach((id) => {
        const row = clientRows.find((c) => c.id_parcela === id);
        const venda = row ? resolveSaleKey(row) : null;
        if (venda) vendas.add(String(venda));
      });
      vendas.forEach((v) => collectorData.saleNumbers.add(v));

      const totalDebtValue = clientRows.reduce(
        (sum, c) => sum + (c.valor_original || 0),
        0,
      );
      const totalAlreadyPaidValue = clientRows.reduce(
        (sum, c) => sum + (c.valor_recebido || 0),
        0,
      );
      const totalDiscountValue = clientRows.reduce(
        (sum, c) => sum + (c.desconto || 0),
        0,
      );
      const key = `acordo:${chave}`;
      salesPaymentMap.set(key, {
        saleKey: key,
        client: info.cliente || clientRows[0]?.cliente || info.documento,
        clientDocument: info.documento,
        saleNumber: Array.from(vendas).join(", "),
        store: lojaDe(info.documento, (c) =>
          info.titulos.includes(c.id_parcela),
        ),
        // Principal da parcela do acordo: o pendente da linha fica 0.
        totalOriginalValue: valor - encargos,
        totalReceivedValue: valor,
        totalPendingValue: 0,
        paymentDiscount: 0,
        paymentJuros: encargos,
        totalDebt: totalDebtValue,
        remainingDebt: Math.max(
          0,
          totalDebtValue - (totalAlreadyPaidValue + totalDiscountValue),
        ),
        receivedDate: info.data,
        collectorId,
        collector: collectorData.collectorName,
        // Saldo negativo no dia = estorno (mesmo grupo dos outros estornos).
        paymentMethod: valor < 0 ? "Estorno" : info.forma,
        installments: [
          {
            collectionId: `acordo ${info.numero}/${info.numeroParcelas}`,
            originalValue: valor - encargos,
            receivedValue: valor,
            pendingValue: 0,
          },
        ],
      });
    });

    // Do maior recebido para o menor (tela e exportações usam essa ordem).
    const collectorSummary = Array.from(collectorMap.values())
      .map((c) => ({
        ...c,
        clients: Array.from(c.clients),
        saleNumbers: Array.from(c.saleNumbers).sort(),
      }))
      .sort((a, b) => b.receivedAmount - a.receivedAmount);

    filteredPayments.forEach((payment) => {
      const saleKey = `${payment.id}`;
      const clientRows = rowsOf(payment.clientDocument);

      // 1. Tentar encontrar a parcela específica que foi paga
      const specificInstallment = clientRows.find(
        (c) =>
          resolveSaleKey(c) === payment.saleNumber &&
          c.id_parcela.toString() ===
            payment.distribution_details?.[0]?.installmentId?.toString(),
      );

      // 2. Se não achou a específica (ex: venda 0 ou ajuste manual), qualquer registro do cliente para pegar Nome/Loja
      const anyClientRecord = clientRows[0];

      // 3. Dívida do cliente (desta venda, ou geral se venda 0)
      const clientInstallments =
        payment.saleNumber && payment.saleNumber !== 0
          ? clientRows.filter((c) => resolveSaleKey(c) === payment.saleNumber)
          : clientRows;

      const totalDebtValue = clientInstallments.reduce(
        (sum, c) => sum + (c.valor_original || 0),
        0,
      );
      const totalAlreadyPaidValue = clientInstallments.reduce(
        (sum, c) => sum + (c.valor_recebido || 0),
        0,
      );
      const totalDiscountValue = clientInstallments.reduce(
        (sum, c) => sum + (c.desconto || 0),
        0,
      );

      // Pendente = original menos tudo que já foi recebido E descontos aplicados
      const currentRemainingDebt = Math.max(
        0,
        totalDebtValue - (totalAlreadyPaidValue + totalDiscountValue),
      );

      if (!salesPaymentMap.has(saleKey)) {
        salesPaymentMap.set(saleKey, {
          saleKey,
          client:
            payment.clientName ||
            anyClientRecord?.cliente ||
            payment.clientDocument ||
            "Cliente não informado",
          clientDocument:
            payment.clientDocument || anyClientRecord?.documento || "",
          saleNumber: payment.saleNumber?.toString() || "",
          store: relatedOf(payment)?.nome_da_loja || "",
          totalOriginalValue: specificInstallment?.valor_original || 0,
          // Recebido = parcela + juros (o que o cobrador entregou).
          totalReceivedValue: valorRecebidoTotal(payment),
          totalPendingValue: 0,
          paymentDiscount: Number(payment.discountAmount) || 0,
          paymentJuros: Number(payment.jurosAmount) || 0,
          totalDebt: totalDebtValue,
          remainingDebt: currentRemainingDebt,
          receivedDate: payment.paymentDate || selectedDate,
          collectorId: payment.collectorId || "unknown",
          collector:
            payment.collectorName ||
            users.find((u) => u.id === payment.collectorId)?.name ||
            "Não atribuído",
          paymentMethod: payment.paymentMethod || "Não informado",
          observacao: observacaoAjuste(payment),
          installments: [],
        });
      }

      const saleData = salesPaymentMap.get(saleKey)!;
      if (
        payment.distribution_details &&
        Array.isArray(payment.distribution_details)
      ) {
        payment.distribution_details.forEach((d) => {
          // Registros antigos trazem também o valor original da parcela.
          const detail = d as typeof d & { originalAmount?: number };
          saleData.installments.push({
            collectionId: detail.installmentId || payment.id,
            originalValue: detail.originalAmount || 0,
            receivedValue: detail.appliedAmount || 0,
            pendingValue: Math.max(
              0,
              (detail.originalAmount || 0) - (detail.appliedAmount || 0),
            ),
          });
          saleData.totalOriginalValue += detail.originalAmount || 0;
        });
      } else {
        // Sem detalhes de distribuição
        saleData.installments.push({
          collectionId: payment.id,
          originalValue: 0,
          receivedValue: payment.paymentAmount,
          pendingValue: 0,
        });
      }
    });

    const payments = Array.from(salesPaymentMap.values()).map((sale) => ({
      ...sale,
      totalPendingValue: Math.max(
        0,
        // Juros nao abatem parcela: o pendente usa so o principal.
        sale.totalOriginalValue - (sale.totalReceivedValue - sale.paymentJuros),
      ),
    }));

    const methodMap = new Map<
      string,
      { grupo: string; rotulo: string; valor: number; qtd: number }
    >();
    payments.forEach((p) => {
      const grupo = formaPagamentoGrupo(p.paymentMethod);
      const m = methodMap.get(grupo) ?? {
        grupo,
        rotulo: formaPagamentoRotulo(grupo),
        valor: 0,
        qtd: 0,
      };
      m.valor += p.totalReceivedValue;
      m.qtd += 1;
      methodMap.set(grupo, m);
    });
    const byMethod = Array.from(methodMap.values()).sort(
      (a, b) => b.valor - a.valor,
    );

    return {
      date:
        dateRangeMode === "single"
          ? formatDate(selectedDate)
          : `${formatDate(selectedDate)} - ${formatDate(endDate)}`,
      totalReceived: payments.reduce((sum, p) => sum + p.totalReceivedValue, 0),
      totalPaymentDiscount: payments.reduce(
        (sum, p) => sum + p.paymentDiscount,
        0,
      ),
      totalPaymentJuros: payments.reduce((sum, p) => sum + p.paymentJuros, 0),
      totalPayments: payments.length,
      byMethod,
      collectorSummary,
      payments,
    };
  }, [
    salePayments,
    collectionsByDoc,
    atribuicoesAprovadas,
    acordoPagamentos,
    dfSelectedDate,
    dfEndDate,
    dfDateRangeMode,
    dfExcludedCollectorIds,
    dfExcludedStores,
    users,
    availableCollectors,
  ]);

  // Lista de pagamentos (com o cobrador clicado, se houver).
  const listedPayments = useMemo(
    () =>
      reportData.payments
        .filter(
          (p) =>
            (!focusCollector || p.collectorId === focusCollector) &&
            (!focusForma ||
              formaPagamentoGrupo(p.paymentMethod) === focusForma) &&
            pagamentoCombina(p, dfBusca, identificar),
        )
        // Mais recente primeiro (slice: com ou sem hora, vale o dia).
        .sort(
          (a, b) =>
            b.receivedDate
              .slice(0, 10)
              .localeCompare(a.receivedDate.slice(0, 10)) ||
            a.client.localeCompare(b.client, "pt-BR"),
        ),
    [reportData.payments, focusCollector, focusForma, dfBusca, identificar],
  );
  const buscando = dfBusca.trim() !== "";
  const totalListado = useMemo(
    () => listedPayments.reduce((s, p) => s + p.totalReceivedValue, 0),
    [listedPayments],
  );

  const paginatedPayments = useMemo(
    () =>
      listedPayments.slice((detailsPage - 1) * perPage, detailsPage * perPage),
    [listedPayments, detailsPage, perPage],
  );

  // Saldo atual dos clientes da página, Vencido x A vencer: a mesma conta da
  // aba Clientes do Excel. null = sem título na base.
  const saldoPorDoc = useMemo(() => {
    const mapa = new Map<
      string,
      ReturnType<typeof collectionsBalanceSplit> | null
    >();
    paginatedPayments.forEach(({ clientDocument: doc }) => {
      if (mapa.has(doc)) return;
      const titulos = collectionsByDoc.get(doc);
      mapa.set(
        doc,
        titulos || acordoAtivoOverdueMap.has(doc)
          ? collectionsBalanceSplit(doc, titulos ?? [], acordoAtivoOverdueMap)
          : null,
      );
    });
    return mapa;
  }, [paginatedPayments, collectionsByDoc, acordoAtivoOverdueMap]);

  // Novo cálculo: some o foco num cobrador que não está mais no resultado.
  useEffect(() => {
    setFocusCollector((current) =>
      current &&
      reportData.collectorSummary.some((c) => c.collectorId === current)
        ? current
        : null,
    );
  }, [reportData.collectorSummary]);
  useEffect(() => {
    setFocusForma((current) =>
      current && reportData.byMethod.some((m) => m.grupo === current)
        ? current
        : null,
    );
  }, [reportData.byMethod]);

  // Qualquer mudança na lista volta à 1ª página.
  useEffect(() => {
    setDetailsPage(1);
  }, [listedPayments, perPage]);

  // Cobrador(es) do filtro no nome do arquivo: "_Francisco" ou "_3_cobradores".
  // Le o filtro diferido, o mesmo que gerou os dados exportados.
  const sufixoCobrador = () => {
    if (dfExcludedCollectorIds.size === 0) return "";
    const marcados = availableCollectors.filter(
      (u) => !dfExcludedCollectorIds.has(u.id),
    );
    if (marcados.length !== 1) return `_${marcados.length}_cobradores`;
    const nome = marcados[0].name
      .normalize("NFD")
      .replace(/[^a-zA-Z0-9 ]/g, "")
      .trim()
      .replace(/ +/g, "_");
    return nome ? `_${nome}` : "_1_cobrador";
  };

  const nomeArquivo = () => {
    const datas =
      dateRangeMode === "single"
        ? selectedDate
        : `${selectedDate}_a_${endDate}`;
    return `Relatorio_Caixa${sufixoCobrador()}_${datas}`;
  };

  /** Dados comuns ao Excel, ao TXT e a impressao. */
  const opcoesRelatorio = () => {
    const filtrado = dfExcludedCollectorIds.size > 0;
    const marcados = availableCollectors.filter(
      (u) => !dfExcludedCollectorIds.has(u.id),
    );
    return {
      dados: reportData,
      clientes: clientesDoCaixa(
        reportData.payments,
        collectionsByDoc,
        acordoAtivoOverdueMap,
      ),
      cobrador: !filtrado
        ? "Todos os cobradores"
        : marcados.map((u) => u.name).join(", ") || "Nenhum cobrador",
      umCobrador: filtrado && marcados.length === 1,
    };
  };

  const baixar = (conteudo: BlobPart, tipo: string, nome: string) => {
    const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
    const link = document.createElement("a");
    link.href = url;
    link.download = nome;
    link.click();
    URL.revokeObjectURL(url);
    setShowExportOptions(false);
  };

  const handleExportReport = () =>
    baixar(
      txtDoCaixa(opcoesRelatorio()),
      "text/plain;charset=utf-8",
      `${nomeArquivo()}.txt`,
    );

  const handleExportExcel = () =>
    baixar(
      excelDoCaixa(opcoesRelatorio()) as BlobPart,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      `${nomeArquivo()}.xlsx`,
    );

  const handlePrintReport = () => {
    const printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.write(
        impressaoDoCaixa(opcoesRelatorio(), nomeArquivo()),
      );
      printWindow.document.close();
      printWindow.print();
    }
  };

  const chipClass = (active: boolean) =>
    `px-3 py-1.5 rounded-full text-xs font-medium transition-colors touch-manipulation ${
      active
        ? "bg-blue-600 text-white"
        : "bg-gray-100 dark:bg-dark-bg text-gray-600 dark:text-dark-text-secondary hover:bg-gray-200 dark:hover:bg-dark-border"
    }`;
  const selectClass = (active: boolean) =>
    `px-3 py-1.5 rounded-full text-xs font-medium border-0 focus:outline-none focus:ring-2 focus:ring-blue-500 touch-manipulation ${
      active
        ? "bg-blue-600 text-white"
        : "bg-gray-100 dark:bg-dark-bg text-gray-600 dark:text-dark-text-secondary"
    }`;
  const dateInputClass =
    "px-2 py-1 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg text-xs text-gray-700 dark:text-dark-text";

  const periodoLabel =
    dateRangeMode === "single"
      ? formatDate(selectedDate)
      : `${formatDate(selectedDate)} até ${formatDate(endDate)}`;
  const cobradoresMarcados = availableCollectors.filter(
    (u) => !excludedCollectorIds.has(u.id),
  );
  // Um cobrador só marcado no filtro de cima.
  const cobradorUnico =
    excludedCollectorIds.size > 0 && cobradoresMarcados.length === 1
      ? cobradoresMarcados[0].id
      : null;
  /** Clique na linha do cobrador: marca só ele no filtro; de novo, todos. */
  const alternarCobrador = (id: string) => {
    if (id === cobradorUnico) {
      setExcludedCollectorIds(new Set());
      return;
    }
    if (id === focusCollector) {
      setFocusCollector(null);
      return;
    }
    if (availableCollectors.some((u) => u.id === id)) {
      setFocusCollector(null);
      setExcludedCollectorIds(
        new Set(availableCollectors.map((u) => u.id).filter((x) => x !== id)),
      );
    } else {
      setFocusCollector(id);
    }
    // Abre a lista já filtrada.
    setTabela("pagamentos");
  };

  // Os maiores primeiro; o cobrador clicado continua à vista ao recolher.
  const cobradoresNaTela = reportData.collectorSummary
    .map((cobrador, i) => ({ cobrador, posicao: i + 1 }))
    .filter(
      ({ cobrador, posicao }) =>
        verTodosCobradores ||
        posicao <= COBRADORES_VISIVEIS ||
        cobrador.collectorId === focusCollector,
    );
  const maiorRecebido = reportData.collectorSummary[0]?.receivedAmount ?? 0;

  const focusName = focusCollector
    ? reportData.collectorSummary.find((c) => c.collectorId === focusCollector)
        ?.collectorName
    : null;
  const focusLabels = [
    focusName,
    focusForma ? formaPagamentoRotulo(focusForma) : null,
  ].filter((x): x is string => !!x);

  return (
    <div className="space-y-4">
      {/* Aviso de carregamento (via portal no body): cobre a aplicação e
          bloqueia interações enquanto um período longo é processado. */}
      {isCalculating &&
        createPortal(
          <div
            className="flex items-center justify-center bg-black/50 cursor-wait"
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              width: "100vw",
              height: "100vh",
              zIndex: 9999,
            }}
            role="status"
            aria-live="polite"
          >
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary px-8 py-6 shadow-xl">
              <RefreshCw className="h-8 w-8 animate-spin text-blue-600 dark:text-blue-400" />
              <p className="text-sm font-semibold text-gray-700 dark:text-dark-text">
                Processando consulta…
              </p>
              <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                Isso pode levar alguns segundos para períodos longos.
              </p>
            </div>
          </div>,
          document.body,
        )}

      {/* Cabeçalho + período + filtros, sempre à vista */}
      <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {PERIODOS_BOTAO.map((key) => (
            <button
              key={key}
              onClick={() => applyQuickDateRange(key)}
              className={chipClass(activeQuickRange === key)}
            >
              {quickRanges[key].label}
            </button>
          ))}
          <MenuEscolha
            opcoes={[
              ...(Object.keys(quickRanges) as QuickRangeKey[])
                .filter((key) => !PERIODOS_BOTAO.includes(key))
                .map((key) => ({ id: key, nome: quickRanges[key].label })),
              { id: "datas", nome: "Escolher datas" },
            ]}
            valor={outroPeriodo}
            onChange={(id) => {
              if (id === "datas") openCustomDates();
              else applyQuickDateRange(id as QuickRangeKey);
            }}
            vazio="Outro período"
            pilula={{
              icone: <Calendar className="h-3.5 w-3.5" />,
              classe: selectClass(outroPeriodo !== ""),
            }}
          />

          <span
            aria-hidden="true"
            className="hidden sm:block h-5 w-px bg-gray-200 dark:bg-dark-border"
          />

          <FiltroMultiplo
            opcoes={availableCollectors.map((c) => ({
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
            pilula={{
              icone: <Users className="h-3.5 w-3.5" />,
              classe: selectClass(excludedCollectorIds.size > 0),
            }}
          />

          <FiltroMultiplo
            opcoes={availableStores.map((l) => ({ id: l, nome: l }))}
            excluidos={excludedStores}
            onChange={setExcludedStores}
            textos={{
              todos: "Todas as lojas",
              nenhum: "Nenhuma loja",
              plural: "lojas",
            }}
            pilula={{
              icone: <Store className="h-3.5 w-3.5" />,
              classe: selectClass(excludedStores.size > 0),
            }}
          />

          {(excludedCollectorIds.size > 0 || excludedStores.size > 0) && (
            <button
              type="button"
              onClick={() => {
                setExcludedCollectorIds(new Set());
                setExcludedStores(new Set());
              }}
              className="px-1 text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400"
            >
              Limpar filtros
            </button>
          )}

          <div className="ml-auto flex items-center gap-1">
            {showUpdateNotification && (
              <span className="mr-1 text-xs text-green-600 dark:text-green-400">
                Atualizado
              </span>
            )}
            <button
              onClick={() => refreshData()}
              className="p-2 text-gray-500 dark:text-dark-text-secondary hover:text-gray-900 dark:hover:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-bg rounded-lg transition-colors"
              title="Atualizar"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              onClick={handlePrintReport}
              className="p-2 text-gray-500 dark:text-dark-text-secondary hover:text-gray-900 dark:hover:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-bg rounded-lg transition-colors"
              title="Imprimir"
            >
              <Printer className="h-4 w-4" />
            </button>
            <div className="relative" ref={exportDropdownRef}>
              <button
                onClick={() => setShowExportOptions(!showExportOptions)}
                className="flex items-center gap-1 p-2 text-gray-500 dark:text-dark-text-secondary hover:text-gray-900 dark:hover:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-bg rounded-lg transition-colors"
                title="Exportar"
              >
                <Download className="h-4 w-4" />
                <ChevronDown
                  className={`h-3 w-3 transition-transform duration-200 ${showExportOptions ? "rotate-180" : ""}`}
                />
              </button>
              {showExportOptions && (
                <div className="absolute right-0 mt-2 w-48 bg-white dark:bg-dark-bg-secondary rounded-xl shadow-lg border border-gray-200 dark:border-dark-border py-1 z-50">
                  <button
                    onClick={handleExportReport}
                    className="w-full flex items-center gap-3 px-4 py-2 text-sm text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary transition-colors"
                  >
                    <FileText className="h-4 w-4 text-blue-500" />
                    Salvar em TXT
                  </button>
                  <button
                    onClick={handleExportExcel}
                    className="w-full flex items-center gap-3 px-4 py-2 text-sm text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary transition-colors"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-green-600" />
                    Salvar em Excel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {(customDates || !activeQuickRange) && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-dark-text-secondary">
            <Calendar className="h-3.5 w-3.5" />
            <label htmlFor="cash-date-start">De</label>
            <input
              type="date"
              id="cash-date-start"
              value={selectedDate}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                if (endDate < e.target.value) setEndDate(e.target.value);
              }}
              className={dateInputClass}
            />
            <label htmlFor="cash-date-end">até</label>
            <input
              type="date"
              id="cash-date-end"
              value={dateRangeMode === "single" ? selectedDate : endDate}
              min={selectedDate}
              onChange={(e) => {
                setDateRangeMode("range");
                setEndDate(e.target.value);
              }}
              className={dateInputClass}
            />
          </div>
        )}
      </div>

      {reportData.totalPayments === 0 ? (
        <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border px-6 py-12 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
          Nenhum recebimento em {periodoLabel} com os filtros escolhidos.
        </div>
      ) : (
        <>
          {/* Total do período */}
          <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4">
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 dark:text-dark-text-secondary">
                  <Wallet className="h-4 w-4 flex-shrink-0 text-green-600 dark:text-green-400" />
                  {dateRangeMode === "single" || selectedDate === endDate
                    ? `Recebido em ${formatDate(selectedDate)}`
                    : `Recebido de ${periodoLabel}`}
                </div>
                <div className="mt-1 text-3xl font-extrabold tracking-tight tabular-nums truncate text-gray-900 dark:text-dark-text">
                  {formatCurrency(reportData.totalReceived)}
                </div>
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {[
                  {
                    rotulo: "Pagamentos",
                    valor: String(reportData.totalPayments),
                  },
                  {
                    rotulo: "Juros incluídos",
                    valor: formatCurrency(reportData.totalPaymentJuros),
                  },
                  {
                    rotulo: "Descontos dados",
                    valor: formatCurrency(reportData.totalPaymentDiscount),
                    alerta: reportData.totalPaymentDiscount > 0,
                  },
                ].map((m) => (
                  <div key={m.rotulo}>
                    <div
                      className={`text-base font-bold tabular-nums whitespace-nowrap ${m.alerta ? "text-amber-600 dark:text-amber-400" : "text-gray-700 dark:text-dark-text"}`}
                    >
                      {m.valor}
                    </div>
                    <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
                      {m.rotulo}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-3 border-t border-gray-200 dark:border-dark-border pt-2.5">
              <div className="mb-2 text-xs font-semibold text-gray-500 dark:text-dark-text-secondary">
                Por forma de pagamento
              </div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-2">
                {reportData.byMethod.map((m) => {
                  const parte =
                    reportData.totalReceived > 0
                      ? Math.max(0, (m.valor / reportData.totalReceived) * 100)
                      : 0;
                  const parteTexto = `${parte.toFixed(1).replace(".", ",")}%`;
                  const ativo = focusForma === m.grupo;
                  const estilo = estiloFormaPagamento(m.grupo);
                  const Icone = estilo.icone;
                  return (
                    <button
                      key={m.grupo}
                      type="button"
                      aria-pressed={ativo}
                      onClick={() => {
                        setFocusForma(ativo ? null : m.grupo);
                        if (!ativo) setTabela("pagamentos");
                      }}
                      title={`${m.rotulo}: ${m.qtd} ${m.qtd === 1 ? "pagamento" : "pagamentos"}${m.valor > 0 ? `, ${parteTexto} do total` : ""}. Clique para filtrar a lista.`}
                      className={`min-w-0 rounded-xl border px-3 py-2.5 text-left transition-colors ${ativo ? "border-blue-400 bg-blue-50 dark:border-blue-700 dark:bg-blue-900/20" : "border-gray-200 dark:border-dark-border hover:bg-gray-50 dark:hover:bg-dark-bg"}`}
                    >
                      <div className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-dark-text-secondary">
                        <Icone
                          className={`h-4 w-4 flex-shrink-0 ${estilo.texto}`}
                        />
                        <span className="truncate">{m.rotulo}</span>
                      </div>
                      <div
                        className={`mt-1 truncate text-base font-bold tabular-nums ${m.valor < 0 ? "text-red-600 dark:text-red-400" : "text-gray-900 dark:text-dark-text"}`}
                      >
                        {formatCurrency(m.valor)}
                      </div>
                      <div className="mt-1.5 h-1 rounded-full bg-gray-100 dark:bg-dark-border overflow-hidden">
                        <div
                          className={`h-full rounded-full ${estilo.barra}`}
                          style={{ width: `${Math.min(100, parte)}%` }}
                        />
                      </div>
                      <div className="mt-1 flex justify-between gap-2 text-[11px] tabular-nums text-gray-500 dark:text-dark-text-secondary">
                        <span>
                          {m.qtd} {m.qtd === 1 ? "pagamento" : "pagamentos"}
                        </span>
                        {m.valor > 0 && <span>{parteTexto}</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Pagamentos ou cobradores, no mesmo espaço */}
          <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-gray-100 dark:border-dark-border">
              <div
                role="group"
                aria-label="Mostrar"
                className="flex w-full sm:w-auto rounded-md bg-gray-100 dark:bg-dark-bg p-0.5"
              >
                {(
                  [
                    ["pagamentos", `Pagamentos (${listedPayments.length})`],
                    [
                      "cobradores",
                      `Por cobrador (${reportData.collectorSummary.length})`,
                    ],
                  ] as const
                ).map(([id, rotulo]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={tabela === id}
                    onClick={() => setTabela(id)}
                    className={`flex-1 sm:flex-none px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors touch-manipulation ${
                      tabela === id
                        ? "bg-white dark:bg-dark-bg-secondary text-blue-600 dark:text-blue-400 shadow-sm"
                        : "text-gray-600 dark:text-dark-text-secondary hover:text-gray-900 dark:hover:text-dark-text"
                    }`}
                  >
                    {rotulo}
                  </button>
                ))}
              </div>
              {tabela === "pagamentos" ? (
                <>
                  <span className="min-w-0 flex-1 text-sm">
                      {focusLabels.length > 0 && (
                        <span className="font-normal text-gray-500 dark:text-dark-text-secondary">
                          {" "}
                          · {focusLabels.join(" · ")}
                        </span>
                      )}
                      {buscando && listedPayments.length > 0 && (
                        <span className="font-normal text-gray-500 dark:text-dark-text-secondary">
                          {" "}
                          · {formatCurrency(totalListado)} encontrados
                        </span>
                      )}
                  </span>
                  <div className="flex w-full sm:w-auto items-center gap-3">
                    {(focusLabels.length > 0 || busca !== "") && (
                      <button
                        onClick={() => {
                          setFocusCollector(null);
                          setFocusForma(null);
                          setBusca("");
                        }}
                        className="order-last sm:order-first whitespace-nowrap text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400"
                      >
                        Mostrar todos
                      </button>
                    )}
                    <div className="flex flex-1 sm:w-80 sm:flex-none">
                      <CampoBusca
                        valor={busca}
                        onChange={setBusca}
                        placeholder="Buscar cliente, CPF ou nº da venda"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <span className="hidden sm:inline text-[11px] text-gray-400 dark:text-dark-text-secondary">
                  Clique num cobrador para ver os pagamentos dele
                </span>
              )}
            </div>
            {tabela === "pagamentos" ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs font-semibold text-gray-500 dark:text-dark-text-secondary tracking-wide bg-gray-50 dark:bg-dark-bg [&>th]:font-semibold">
                        <th className="px-4 py-2 text-left">Cliente</th>
                        <th className="px-4 py-2 text-left hidden lg:table-cell">
                          Loja
                        </th>
                        <th className="px-4 py-2 text-left hidden sm:table-cell">
                          Data
                        </th>
                        <th className="px-4 py-2 text-left hidden lg:table-cell">
                          Cobrador
                        </th>
                        <th className="px-4 py-2 text-left hidden md:table-cell">
                          Forma
                        </th>
                        <th className="px-4 py-2 text-right">Recebido</th>
                        <th
                          className="px-4 py-2 text-right whitespace-nowrap"
                          title="Quanto o cliente deve hoje, somando todas as vendas"
                        >
                          Ainda deve
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-dark-border">
                      {listedPayments.length === 0 && (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-4 py-10 text-center text-sm text-gray-500 dark:text-dark-text-secondary"
                          >
                            {buscando
                              ? `Nenhum pagamento de "${dfBusca.trim()}" em ${periodoLabel} com os filtros escolhidos.`
                              : "Nenhum pagamento com os filtros escolhidos."}
                          </td>
                        </tr>
                      )}
                      {paginatedPayments.map((payment) => {
                        const estilo = estiloFormaPagamento(
                          payment.paymentMethod,
                        );
                        const Icone = estilo.icone;
                        const cliente = identificar(
                          payment.clientDocument,
                          payment.client,
                        );
                        const cadastro = clientesRegistry.get(
                          payment.clientDocument,
                        );
                        const apelido = cadastro?.apelido?.trim();
                        const razaoSocial = razaoSocialDistinta(
                          cadastro?.razao_social,
                          payment.client,
                        );
                        const forma = formaPagamentoRotulo(
                          payment.paymentMethod,
                        );
                        const saldo = saldoPorDoc.get(payment.clientDocument);
                        const deve =
                          !!saldo &&
                          (saldo.vencido > 0.01 || saldo.aVencer > 0.01);
                        return (
                          <tr
                            key={payment.saleKey}
                            className="align-middle hover:bg-gray-50 dark:hover:bg-dark-bg transition-colors"
                          >
                            <td className="px-4 py-2.5">
                              {/* Mesmo padrão da Atribuição de Cobradores. */}
                              <div className="flex flex-col">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenClientModal(
                                      payment.clientDocument,
                                    )
                                  }
                                  title={payment.client}
                                  className="block w-fit max-w-full text-left text-sm font-semibold text-gray-900 dark:text-dark-text hover:text-blue-600 dark:hover:text-blue-400 hover:underline transition-colors"
                                >
                                  {payment.client.length > 40
                                    ? `${payment.client.slice(0, 40)}...`
                                    : payment.client}
                                </button>
                                <span className="mt-0.5 text-[10px] font-medium tracking-tight text-gray-500 dark:text-dark-text-secondary">
                                  {payment.clientDocument}
                                  {cliente.codigos.map((c) => (
                                    <span
                                      key={c.sistema}
                                      title={`Código do cliente: ${c.sistema}`}
                                    >
                                      {" "}
                                      · Cód. {c.codigo}
                                    </span>
                                  ))}
                                </span>
                                {apelido && (
                                  <span className="mt-0.5 text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                                    "{apelido}"
                                  </span>
                                )}
                                {razaoSocial && (
                                  <span
                                    className="mt-0.5 text-[10px] text-gray-500 dark:text-dark-text-secondary"
                                    title={`Razão social: ${razaoSocial}`}
                                  >
                                    {razaoSocial}
                                  </span>
                                )}
                                <span className="mt-0.5 text-[10px] text-gray-500 dark:text-dark-text-secondary">
                                  {payment.saleNumber
                                    ? `Venda ${payment.saleNumber}`
                                    : "Venda sem número"}
                                  {payment.store && (
                                    <span className="lg:hidden">
                                      {" "}
                                      · {payment.store}
                                    </span>
                                  )}
                                </span>
                              </div>
                              {/* Celular: data e forma descem para cá. */}
                              <div className="flex items-center gap-1 text-[11px] text-gray-500 dark:text-dark-text-secondary md:hidden">
                                <Icone
                                  className={`h-3.5 w-3.5 flex-shrink-0 ${estilo.texto}`}
                                />
                                {forma}
                                <span className="sm:hidden">
                                  · {formatDate(payment.receivedDate)}
                                </span>
                              </div>
                              {payment.observacao && (
                                <div className="mt-0.5 max-w-md text-[11px] text-amber-700 dark:text-amber-400">
                                  {payment.observacao}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-gray-600 dark:text-dark-text-secondary hidden lg:table-cell">
                              {payment.store ? (
                                <span
                                  title={payment.store}
                                  className="inline-block max-w-[140px] truncate align-middle rounded border border-blue-100/30 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/20 dark:text-blue-400"
                                >
                                  {payment.store}
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-gray-500 dark:text-dark-text-secondary tabular-nums whitespace-nowrap hidden sm:table-cell">
                              {formatDate(payment.receivedDate)}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-gray-600 dark:text-dark-text-secondary hidden lg:table-cell">
                              <span className="inline-flex w-fit items-center rounded-md border border-green-100/50 bg-green-50 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-green-700 dark:border-green-900/30 dark:bg-green-900/20 dark:text-green-400">
                                {payment.collector}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-xs text-gray-600 dark:text-dark-text-secondary hidden md:table-cell">
                              <span className="flex items-center gap-1.5">
                                <Icone
                                  className={`h-4 w-4 flex-shrink-0 ${estilo.texto}`}
                                />
                                {forma}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                              <div
                                className={`text-sm font-bold ${payment.totalReceivedValue < 0 ? "text-red-600 dark:text-red-400" : "text-gray-900 dark:text-dark-text"}`}
                                title="Recebido neste pagamento"
                              >
                                {formatCurrency(payment.totalReceivedValue)}
                              </div>
                              {payment.paymentJuros > 0 && (
                                <div className="text-[10px] text-gray-500 dark:text-dark-text-secondary">
                                  {formatCurrency(payment.paymentJuros)} juros
                                </div>
                              )}
                              {payment.paymentDiscount > 0 && (
                                <div className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                  {formatCurrency(payment.paymentDiscount)} desconto
                                </div>
                              )}
                            </td>
                            {/* Saldo de hoje do cliente, em todas as vendas. */}
                            <td className="px-4 py-2.5 text-right text-xs tabular-nums whitespace-nowrap">
                              {saldo && saldo.vencido > 0.01 && (
                                <div
                                  className="font-semibold text-red-600 dark:text-red-400"
                                  title="Parcelas com vencimento passado"
                                >
                                  {formatCurrency(saldo.vencido)}
                                  <div className="text-[10px] font-medium">
                                    Vencido
                                  </div>
                                </div>
                              )}
                              {saldo && saldo.aVencer > 0.01 && (
                                <div
                                  className="mt-1 first:mt-0 font-semibold text-blue-600 dark:text-blue-400"
                                  title="Parcelas ainda dentro do prazo: não estão atrasadas"
                                >
                                  {formatCurrency(saldo.aVencer)}
                                  <div className="text-[10px] font-medium">
                                    A vencer
                                  </div>
                                </div>
                              )}
                              {!deve && (
                                <span className="text-gray-500 dark:text-dark-text-secondary">
                                  {saldo ? "Quitado" : "—"}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <Pagination
                  page={detailsPage}
                  total={listedPayments.length}
                  perPage={perPage}
                  onChange={setDetailsPage}
                  perPageOptions={PER_PAGE_OPTIONS}
                  onPerPageChange={setPerPage}
                  className="px-4 py-3 border-t border-gray-100 dark:border-dark-border"
                />
              </>
            ) : (
              <>
                <div className="max-h-[26rem] overflow-auto">
                  <table className="w-full text-sm tabular-nums">
                    <thead className="sticky top-0 z-10">
                      <tr className="text-xs font-semibold text-gray-500 dark:text-dark-text-secondary tracking-wide bg-gray-50 dark:bg-dark-bg [&>th]:font-semibold">
                        <th className="px-4 py-2 text-left">Cobrador</th>
                        <th className="px-4 py-2 text-right">Recebido</th>
                        <th className="px-4 py-2 text-left hidden sm:table-cell">
                          % do total
                        </th>
                        <th className="px-4 py-2 text-right hidden md:table-cell">
                          Pagamentos
                        </th>
                        <th className="px-4 py-2 text-right hidden md:table-cell">
                          Clientes
                        </th>
                        <th className="px-4 py-2 text-right hidden lg:table-cell">
                          Juros
                        </th>
                        <th className="px-4 py-2 text-right hidden lg:table-cell">
                          Descontos
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-dark-border">
                      {cobradoresNaTela.map(({ cobrador, posicao }) => {
                        const ativo =
                          cobrador.collectorId === cobradorUnico ||
                          cobrador.collectorId === focusCollector;
                        const parte =
                          reportData.totalReceived > 0
                            ? (cobrador.receivedAmount / reportData.totalReceived) *
                              100
                            : 0;
                        const barra =
                          maiorRecebido > 0
                            ? Math.max(
                                0,
                                (cobrador.receivedAmount / maiorRecebido) * 100,
                              )
                            : 0;
                        return (
                          <tr
                            key={cobrador.collectorId}
                            onClick={() =>
                              alternarCobrador(cobrador.collectorId)
                            }
                            className={`cursor-pointer transition-colors ${ativo ? "bg-blue-50 dark:bg-blue-900/20" : "hover:bg-gray-50 dark:hover:bg-dark-bg/40"}`}
                          >
                            <td className="px-4 py-2 w-full sm:w-auto max-w-0 sm:max-w-xs">
                              {/* O clique sobe para a linha; o botão dá o teclado. */}
                              <button
                                type="button"
                                aria-pressed={ativo}
                                title={cobrador.collectorName}
                                className="flex w-full items-baseline gap-2 text-left"
                              >
                                <span className="w-6 flex-shrink-0 text-right text-xs text-gray-400 dark:text-dark-text-secondary">
                                  {posicao}º
                                </span>
                                <span
                                  className={`truncate font-medium ${ativo ? "text-blue-700 dark:text-blue-300" : "text-gray-900 dark:text-dark-text"}`}
                                >
                                  {cobrador.collectorName}
                                </span>
                              </button>
                            </td>
                            <td
                              className={`px-4 py-2 text-right font-bold whitespace-nowrap ${cobrador.receivedAmount < 0 ? "text-red-600 dark:text-red-400" : "text-gray-900 dark:text-dark-text"}`}
                            >
                              {formatCurrency(cobrador.receivedAmount)}
                            </td>
                            <td className="px-4 py-2 hidden sm:table-cell">
                              <div className="flex items-center gap-2">
                                <div className="h-1.5 w-20 lg:w-28 flex-shrink-0 rounded-full bg-gray-100 dark:bg-dark-bg overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-green-500/70"
                                    style={{ width: `${barra}%` }}
                                  />
                                </div>
                                <span className="text-xs text-gray-500 dark:text-dark-text-secondary whitespace-nowrap">
                                  {parte.toFixed(1).replace(".", ",")}%
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-2 text-right text-gray-600 dark:text-dark-text-secondary hidden md:table-cell">
                              {cobrador.transactionCount}
                            </td>
                            <td className="px-4 py-2 text-right text-gray-600 dark:text-dark-text-secondary hidden md:table-cell">
                              {cobrador.clients.length}
                            </td>
                            <td className="px-4 py-2 text-right text-gray-600 dark:text-dark-text-secondary whitespace-nowrap hidden lg:table-cell">
                              {formatCurrency(cobrador.jurosAmount)}
                            </td>
                            <td
                              className={`px-4 py-2 text-right whitespace-nowrap hidden lg:table-cell ${cobrador.discountAmount > 0 ? "font-semibold text-amber-600 dark:text-amber-400" : "text-gray-600 dark:text-dark-text-secondary"}`}
                            >
                              {formatCurrency(cobrador.discountAmount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {reportData.collectorSummary.length > COBRADORES_VISIVEIS && (
                  <button
                    type="button"
                    onClick={() => setVerTodosCobradores((v) => !v)}
                    className="flex w-full items-center justify-center gap-1 border-t border-gray-100 dark:border-dark-border py-2 text-xs font-semibold text-gray-500 dark:text-dark-text-secondary hover:bg-gray-50 dark:hover:bg-dark-bg/40"
                  >
                    {verTodosCobradores
                      ? "Mostrar menos"
                      : `Ver todos os ${reportData.collectorSummary.length} cobradores`}
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${verTodosCobradores ? "rotate-180" : ""}`}
                    />
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* Modal de Detalhes do Cliente */}
      {selectedClientForModal && (
        <ClientDetailModal
          clientGroup={selectedClientForModal}
          userType={user?.type || "collector"}
          onClose={() => setSelectedClientForModal(null)}
        />
      )}
    </div>
  );
};

export default DailyCashReport;
