import React, {
  useState,
  useMemo,
  useEffect,
  useRef,
  useDeferredValue,
} from "react";
import {
  Calendar,
  Download,
  DollarSign,
  FileText,
  Printer,
  RefreshCw,
  ChevronDown,
  FileSpreadsheet,
  User,
  Users,
  Store,
  Check,
  Wallet,
} from "lucide-react";
import { createPortal } from "react-dom";
import * as XLSX from "xlsx";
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
import SummaryCard from "../common/SummaryCard";
import Pagination from "../common/Pagination";
import {
  formaAcordo,
  formaPagamentoGrupo,
  formaPagamentoRotulo,
} from "../../config/formasPagamento";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { ClientGroup } from "../../types";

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
  /** Situação atual das dívidas envolvidas, cada cliente/venda contado uma vez. */
  debtTotals: {
    totalDebt: number;
    totalPaidOnDebt: number;
    remainingDebt: number;
  };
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
    totalPaidOnDebt: number;
    totalPendingValue: number;
    /** Desconto dado neste pagamento. */
    paymentDiscount: number;
    /** Juros/multa deste pagamento (ja incluidos em totalReceivedValue). */
    paymentJuros: number;
    /** Chave cliente/venda da dívida (para não somar a mesma dívida 2x). */
    debtKey: string;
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

// Texto digitado pelo gestor (motivo) vai para o HTML da impressao.
const textoHtml = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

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

const DailyCashReport: React.FC<DailyCashReportProps> = ({ collections }) => {
  const { users, salePayments, refreshData, getClientGroups } = useCollection();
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
  const [collectorMenuOpen, setCollectorMenuOpen] = useState(false);
  const [storeMenuOpen, setStoreMenuOpen] = useState(false);
  const collectorMenuRef = useRef<HTMLDivElement>(null);
  const storeMenuRef = useRef<HTMLDivElement>(null);
  // Cobrador clicado nos cards: filtra só a lista de pagamentos.
  const [focusCollector, setFocusCollector] = useState<string | null>(null);
  // Forma de pagamento clicada no card do total: filtra só a lista.
  const [focusForma, setFocusForma] = useState<string | null>(null);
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
      if (
        collectorMenuRef.current &&
        !collectorMenuRef.current.contains(event.target as Node)
      ) {
        setCollectorMenuOpen(false);
      }
      if (
        storeMenuRef.current &&
        !storeMenuRef.current.contains(event.target as Node)
      ) {
        setStoreMenuOpen(false);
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

  const toggleCollectorFilter = (id: string) => {
    setExcludedCollectorIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleSelectAllCollectors = () => {
    setExcludedCollectorIds((prev) =>
      prev.size === 0
        ? new Set(availableCollectors.map((c) => c.id))
        : new Set(),
    );
  };
  const isCollectorFilterChecked = (id: string) => !excludedCollectorIds.has(id);
  const collectorFilterLabel =
    excludedCollectorIds.size === 0
      ? "Todos os cobradores"
      : excludedCollectorIds.size >= availableCollectors.length
        ? "Nenhum cobrador"
        : `${availableCollectors.length - excludedCollectorIds.size} de ${availableCollectors.length} cobradores`;

  const toggleStoreFilter = (store: string) => {
    setExcludedStores((prev) => {
      const next = new Set(prev);
      if (next.has(store)) next.delete(store);
      else next.add(store);
      return next;
    });
  };
  const toggleSelectAllStores = () => {
    setExcludedStores((prev) =>
      prev.size === 0 ? new Set(availableStores) : new Set(),
    );
  };
  const isStoreFilterChecked = (store: string) => !excludedStores.has(store);
  const storeFilterLabel =
    excludedStores.size === 0
      ? "Todas as lojas"
      : excludedStores.size >= availableStores.length
        ? "Nenhuma loja"
        : `${availableStores.length - excludedStores.size} de ${availableStores.length} lojas`;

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

    const filteredPayments = salePayments.filter((payment) => {
      const paymentDate = payment.paymentDate;
      if (!paymentDate) return false;

      const isInDateRange =
        dateRangeMode === "single"
          ? paymentDate === selectedDate
          : paymentDate >= selectedDate && paymentDate <= endDate;
      if (!isInDateRange) return false;

      if (
        excludedCollectorIds.size > 0 &&
        excludedCollectorIds.has(payment.collectorId || "")
      )
        return false;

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
      const relatedCollection = relatedOf(payment);
      const collectorData = collectorMap.get(collectorId)!;
      collectorData.receivedAmount += valorRecebidoTotal(payment);
      collectorData.transactionCount += 1;
      collectorData.jurosAmount += Number(payment.jurosAmount) || 0;
      collectorData.discountAmount += Number(payment.discountAmount) || 0;
      collectorData.clients.add(
        payment.clientName ||
          relatedCollection?.cliente ||
          payment.clientDocument ||
          "Cliente não informado",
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
      if (
        excludedCollectorIds.size > 0 &&
        excludedCollectorIds.has(a.solicitado_por_id || "")
      )
        return;
      if (excludedStores.size > 0) {
        const loja = rowsOf(a.documento)[0]?.nome_da_loja;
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
      collectorData.clients.add(info.cliente || info.documento);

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
        store: clientRows[0]?.nome_da_loja || "",
        totalOriginalValue: info.valor,
        totalReceivedValue: info.valor,
        totalPaidOnDebt: totalAlreadyPaidValue,
        totalPendingValue: 0,
        paymentDiscount: 0,
        paymentJuros: 0,
        debtKey: `${info.documento}|atrib:${lote}`,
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
      if (excludedCollectorIds.size > 0 && excludedCollectorIds.has(collectorId))
        return;
      if (excludedStores.size > 0) {
        const loja = rowsOf(p.documento)[0]?.nome_da_loja;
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
      collectorData.clients.add(
        info.cliente || clientRows[0]?.cliente || info.documento,
      );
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
        store: clientRows[0]?.nome_da_loja || "",
        // Principal da parcela do acordo: o pendente da linha fica 0.
        totalOriginalValue: valor - encargos,
        totalReceivedValue: valor,
        totalPaidOnDebt: totalAlreadyPaidValue,
        totalPendingValue: 0,
        paymentDiscount: 0,
        paymentJuros: encargos,
        debtKey: `${info.documento}|acordo:${info.acordoId}`,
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
          store: anyClientRecord?.nome_da_loja || "",
          totalOriginalValue: specificInstallment?.valor_original || 0,
          // Recebido = parcela + juros (o que o cobrador entregou).
          totalReceivedValue: valorRecebidoTotal(payment),
          totalPaidOnDebt: totalAlreadyPaidValue,
          totalPendingValue: 0,
          paymentDiscount: Number(payment.discountAmount) || 0,
          paymentJuros: Number(payment.jurosAmount) || 0,
          debtKey: `${payment.clientDocument}|${
            payment.saleNumber && payment.saleNumber !== 0
              ? payment.saleNumber
              : "*"
          }`,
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

    // Dívida (total, pago, pendente) é a situação ATUAL do cliente/venda e se
    // repete em cada pagamento dele: cada cliente/venda entra uma vez.
    const seenDebt = new Set<string>();
    const debtTotals = { totalDebt: 0, totalPaidOnDebt: 0, remainingDebt: 0 };
    payments.forEach((p) => {
      if (seenDebt.has(p.debtKey)) return;
      seenDebt.add(p.debtKey);
      debtTotals.totalDebt += p.totalDebt;
      debtTotals.totalPaidOnDebt += p.totalPaidOnDebt;
      debtTotals.remainingDebt += p.remainingDebt;
    });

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
      debtTotals,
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
  ]);

  // Lista de pagamentos (com o cobrador clicado, se houver).
  const listedPayments = useMemo(
    () =>
      reportData.payments.filter(
        (p) =>
          (!focusCollector || p.collectorId === focusCollector) &&
          (!focusForma || formaPagamentoGrupo(p.paymentMethod) === focusForma),
      ),
    [reportData.payments, focusCollector, focusForma],
  );

  const paginatedPayments = useMemo(
    () =>
      listedPayments.slice((detailsPage - 1) * perPage, detailsPage * perPage),
    [listedPayments, detailsPage, perPage],
  );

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

  const handleExportReport = () => {
    const reportContent = generateReportContent(
      reportData,
      dateRangeMode === "range",
    );
    const blob = new Blob([reportContent], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const exportDate =
      dateRangeMode === "single" ? selectedDate : `${selectedDate}_${endDate}`;
    link.download = `relatorio-caixa-${exportDate}.txt`;
    link.click();
    URL.revokeObjectURL(url);
    setShowExportOptions(false);
  };

  const handleExportExcel = () => {
    // 1. Aba de Resumo
    const summaryHeader = [
      ["RELATÓRIO DE CAIXA - FOCCO BRASIL"],
      [`Período: ${reportData.date}`],
      [`Data de Extração: ${new Date().toLocaleString("pt-BR")}`],
      [""],
      ["RESUMO"],
      ["Recebido no período", reportData.totalReceived],
      ["Juros (incluídos no recebido)", reportData.totalPaymentJuros],
      ["Descontos dados", reportData.totalPaymentDiscount],
      ["Pagamentos", reportData.totalPayments],
      ["Cobradores", reportData.collectorSummary.length],
      [""],
      ["POR FORMA DE PAGAMENTO"],
      ["Forma", "Recebido", "Pagamentos"],
      ...reportData.byMethod.map((m) => [m.rotulo, m.valor, m.qtd]),
      [""],
      ["POR COBRADOR"],
      [
        "Cobrador",
        "Recebido",
        "% do total",
        "Pagamentos",
        "Clientes",
        "Juros",
        "Descontos",
      ],
    ];

    const collectorRows = reportData.collectorSummary.map((c) => [
      c.collectorName,
      c.receivedAmount,
      reportData.totalReceived > 0
        ? c.receivedAmount / reportData.totalReceived
        : 0,
      c.transactionCount,
      c.clients.length,
      c.jurosAmount,
      c.discountAmount,
    ]);

    const summaryWS = XLSX.utils.aoa_to_sheet([
      ...summaryHeader,
      ...collectorRows,
    ]);

    summaryWS["!cols"] = [
      { wch: 30 }, // Cobrador
      { wch: 15 }, // Recebido
      { wch: 12 }, // %
      { wch: 12 }, // Pagamentos
      { wch: 10 }, // Clientes
      { wch: 12 }, // Juros
      { wch: 12 }, // Descontos
    ];

    // 2. Aba de Pagamentos
    const detailsHeader = [
      ["PAGAMENTOS"],
      [""],
      [
        "Cliente",
        "CPF/CNPJ",
        "Venda",
        "Loja",
        "Cobrador",
        "Forma Pagamento",
        "Valor Recebido",
        "Juros (incluídos)",
        "Total Pago (Histórico)",
        "Desconto",
        "Total da Dívida",
        "Pendente Atual",
        "Data Pagamento",
        "Observação",
      ],
    ];

    const detailRows = reportData.payments.map((p) => [
      p.client,
      p.clientDocument,
      p.saleNumber ? `#${p.saleNumber}` : "-",
      p.store,
      p.collector,
      formaPagamentoRotulo(p.paymentMethod),
      p.totalReceivedValue,
      p.paymentJuros,
      p.totalPaidOnDebt,
      p.paymentDiscount,
      p.totalDebt,
      p.remainingDebt,
      formatDate(p.receivedDate),
      p.observacao ?? "",
    ]);

    const detailsWS = XLSX.utils.aoa_to_sheet([
      ...detailsHeader,
      ...detailRows,
    ]);

    detailsWS["!cols"] = [
      { wch: 35 }, // Cliente
      { wch: 18 }, // CPF
      { wch: 10 }, // Venda
      { wch: 15 }, // Loja
      { wch: 20 }, // Cobrador
      { wch: 15 }, // Forma
      { wch: 18 }, // Recebido
      { wch: 14 }, // Juros
      { wch: 18 }, // Total Pago Histórico
      { wch: 12 }, // Desconto
      { wch: 15 }, // Total Dívida
      { wch: 15 }, // Pendente
      { wch: 15 }, // Data
      { wch: 60 }, // Observacao (estorno/ajuste)
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, summaryWS, "Resumo");
    XLSX.utils.book_append_sheet(wb, detailsWS, "Pagamentos");

    const filenameDate =
      dateRangeMode === "single"
        ? selectedDate
        : `${selectedDate}_a_${endDate}`;
    XLSX.writeFile(wb, `Relatorio_Caixa_${filenameDate}.xlsx`);
    setShowExportOptions(false);
  };

  const handlePrintReport = () => {
    const printContent = generatePrintableReport(
      reportData,
      dateRangeMode === "range",
    );
    const printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.write(printContent);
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
      <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 lg:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-xl lg:text-2xl font-bold text-gray-900 dark:text-dark-text flex items-center">
              <DollarSign className="h-5 w-5 lg:h-6 lg:w-6 mr-2 text-blue-600 dark:text-blue-400 flex-shrink-0" />
              Relatório do Caixa
            </h2>
            <p className="text-xs text-gray-500 dark:text-dark-text-secondary mt-0.5 flex items-center gap-2">
              {periodoLabel}
              {showUpdateNotification && (
                <span className="text-green-600 dark:text-green-400">
                  · Atualizado
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-1">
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

        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(quickRanges) as QuickRangeKey[]).map((key) => (
            <button
              key={key}
              onClick={() => applyQuickDateRange(key)}
              className={chipClass(activeQuickRange === key)}
            >
              {quickRanges[key].label}
            </button>
          ))}
          <button
            onClick={openCustomDates}
            className={chipClass(customDates || !activeQuickRange)}
          >
            Escolher datas
          </button>

          <div className="relative" ref={collectorMenuRef}>
            <button
              onClick={() => setCollectorMenuOpen((v) => !v)}
              className={`flex items-center gap-1.5 ${selectClass(excludedCollectorIds.size > 0)}`}
            >
              <Users className="h-3.5 w-3.5" />
              {collectorFilterLabel}
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {collectorMenuOpen && (
              <div className="absolute z-20 mt-1 w-64 max-h-80 overflow-y-auto rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary shadow-lg p-2">
                <button
                  onClick={toggleSelectAllCollectors}
                  className="w-full text-left px-2 py-1.5 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20"
                >
                  {excludedCollectorIds.size === 0
                    ? "Desmarcar todos"
                    : "Selecionar todos"}
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-dark-border/40" />
                {availableCollectors.map((collector) => (
                  <label
                    key={collector.id}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg cursor-pointer"
                  >
                    <span
                      className={`flex items-center justify-center h-4 w-4 rounded border ${
                        isCollectorFilterChecked(collector.id)
                          ? "bg-blue-600 border-blue-600"
                          : "border-gray-300 dark:border-dark-border"
                      }`}
                    >
                      {isCollectorFilterChecked(collector.id) && (
                        <Check className="h-3 w-3 text-white" />
                      )}
                    </span>
                    <input
                      type="checkbox"
                      className="hidden"
                      checked={isCollectorFilterChecked(collector.id)}
                      onChange={() => toggleCollectorFilter(collector.id)}
                    />
                    {collector.name}
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="relative" ref={storeMenuRef}>
            <button
              onClick={() => setStoreMenuOpen((v) => !v)}
              className={`flex items-center gap-1.5 ${selectClass(excludedStores.size > 0)}`}
            >
              <Store className="h-3.5 w-3.5" />
              {storeFilterLabel}
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {storeMenuOpen && (
              <div className="absolute z-20 mt-1 w-64 max-h-80 overflow-y-auto rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary shadow-lg p-2">
                <button
                  onClick={toggleSelectAllStores}
                  className="w-full text-left px-2 py-1.5 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20"
                >
                  {excludedStores.size === 0
                    ? "Desmarcar todas"
                    : "Selecionar todas"}
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-dark-border/40" />
                {availableStores.map((store) => (
                  <label
                    key={store}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg cursor-pointer"
                  >
                    <span
                      className={`flex items-center justify-center h-4 w-4 rounded border ${
                        isStoreFilterChecked(store)
                          ? "bg-blue-600 border-blue-600"
                          : "border-gray-300 dark:border-dark-border"
                      }`}
                    >
                      {isStoreFilterChecked(store) && (
                        <Check className="h-3 w-3 text-white" />
                      )}
                    </span>
                    <input
                      type="checkbox"
                      className="hidden"
                      checked={isStoreFilterChecked(store)}
                      onChange={() => toggleStoreFilter(store)}
                    />
                    {store}
                  </label>
                ))}
              </div>
            )}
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
          {/* Total do período, com a divisão por forma de pagamento */}
          <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4">
            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 md:gap-6">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 dark:text-dark-text-secondary">
                  <Wallet className="h-4 w-4 flex-shrink-0" />
                  Recebido no período
                </div>
                <div className="mt-1 text-3xl lg:text-4xl font-bold text-green-600 dark:text-green-400 truncate">
                  {formatCurrency(reportData.totalReceived)}
                </div>
                <div className="text-xs text-gray-500 dark:text-dark-text-secondary">
                  {reportData.totalPayments}{" "}
                  {reportData.totalPayments === 1 ? "pagamento" : "pagamentos"}{" "}
                  · {reportData.collectorSummary.length}{" "}
                  {reportData.collectorSummary.length === 1
                    ? "cobrador"
                    : "cobradores"}
                </div>
                <div className="mt-3 pt-2 border-t border-gray-100 dark:border-dark-border/40 space-y-1 text-xs">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-gray-500 dark:text-dark-text-secondary">
                      Juros incluídos
                    </span>
                    <span className="font-semibold text-gray-700 dark:text-dark-text">
                      {formatCurrency(reportData.totalPaymentJuros)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-gray-500 dark:text-dark-text-secondary">
                      Descontos dados
                    </span>
                    <span
                      className={`font-semibold ${reportData.totalPaymentDiscount > 0 ? "text-amber-600 dark:text-amber-400" : "text-gray-700 dark:text-dark-text"}`}
                    >
                      {formatCurrency(reportData.totalPaymentDiscount)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="min-w-0 md:border-l md:border-gray-100 md:dark:border-dark-border/40 md:pl-6">
                <div className="text-xs font-semibold text-gray-500 dark:text-dark-text-secondary mb-2">
                  Por forma de pagamento
                </div>
                <div className="space-y-1">
                  {reportData.byMethod.map((m) => {
                    const share =
                      reportData.totalReceived > 0
                        ? Math.max(
                            0,
                            (m.valor / reportData.totalReceived) * 100,
                          )
                        : 0;
                    const ativo = focusForma === m.grupo;
                    return (
                      <button
                        key={m.grupo}
                        type="button"
                        onClick={() =>
                          setFocusForma((current) =>
                            current === m.grupo ? null : m.grupo,
                          )
                        }
                        title="Mostrar só os pagamentos desta forma na lista"
                        className={`w-full text-left rounded-lg px-2 py-1.5 transition-colors ${ativo ? "bg-blue-50 dark:bg-blue-900/20 ring-1 ring-blue-300 dark:ring-blue-800" : "hover:bg-gray-50 dark:hover:bg-dark-bg/40"}`}
                      >
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="text-gray-700 dark:text-dark-text truncate">
                            {m.rotulo}
                            <span className="ml-1.5 text-[11px] text-gray-400 dark:text-dark-text-secondary">
                              {m.qtd}
                            </span>
                          </span>
                          <span
                            className={`font-semibold whitespace-nowrap ${m.valor < 0 ? "text-red-600 dark:text-red-400" : "text-gray-900 dark:text-dark-text"}`}
                          >
                            {formatCurrency(m.valor)}
                          </span>
                        </div>
                        <div className="mt-1 h-1 rounded-full bg-gray-100 dark:bg-dark-bg overflow-hidden">
                          <div
                            className="h-full rounded-full bg-green-500/70"
                            style={{ width: `${Math.min(100, share)}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Por cobrador */}
          <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-dark-text">
                Por cobrador
              </h3>
              {reportData.collectorSummary.length > 1 && (
                <span className="text-[11px] text-gray-400 dark:text-dark-text-secondary">
                  Clique num cobrador para ver só os pagamentos dele na lista
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
              {reportData.collectorSummary.map((collector, index) => {
                const percentage =
                  reportData.totalReceived > 0
                    ? (collector.receivedAmount / reportData.totalReceived) *
                      100
                    : 0;
                return (
                  <SummaryCard
                    key={collector.collectorId}
                    icon={User}
                    title={`${index + 1}º ${collector.collectorName}`}
                    value={formatCurrency(collector.receivedAmount)}
                    caption={`${percentage.toFixed(1)}% do total`}
                    selecionado={focusCollector === collector.collectorId}
                    onClick={() =>
                      setFocusCollector((current) =>
                        current === collector.collectorId
                          ? null
                          : collector.collectorId,
                      )
                    }
                    hint="Mostrar só os pagamentos deste cobrador na lista"
                    rows={[
                      {
                        label: "Pagamentos",
                        value: String(collector.transactionCount),
                      },
                      {
                        label: "Clientes",
                        value: String(collector.clients.length),
                      },
                      {
                        label: "Juros",
                        value: formatCurrency(collector.jurosAmount),
                      },
                      {
                        label: "Descontos",
                        value: formatCurrency(collector.discountAmount),
                        tone:
                          collector.discountAmount > 0 ? "amber" : undefined,
                      },
                    ]}
                  />
                );
              })}
            </div>
          </div>

          {/* Pagamentos */}
          <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-gray-100 dark:border-dark-border">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-dark-text">
                Pagamentos ({listedPayments.length})
                {focusLabels.length > 0 && (
                  <span className="font-normal text-gray-500 dark:text-dark-text-secondary">
                    {" "}
                    · {focusLabels.join(" · ")}
                  </span>
                )}
              </h3>
              {focusLabels.length > 0 && (
                <button
                  onClick={() => {
                    setFocusCollector(null);
                    setFocusForma(null);
                  }}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400"
                >
                  Mostrar todos
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[10px] font-bold text-gray-400 dark:text-dark-text-secondary uppercase tracking-wider bg-gray-50 dark:bg-dark-bg/50">
                    <th className="px-4 py-2 text-left">Cliente / Venda</th>
                    <th className="px-4 py-2 text-left whitespace-nowrap">
                      Data
                    </th>
                    <th className="px-4 py-2 text-left hidden lg:table-cell">
                      Cobrador
                    </th>
                    <th className="px-4 py-2 text-left hidden 2xl:table-cell">
                      Loja
                    </th>
                    <th className="px-4 py-2 text-left hidden xl:table-cell">
                      Forma
                    </th>
                    <th className="px-4 py-2 text-right">Recebido</th>
                    <th className="px-4 py-2 text-right hidden md:table-cell">
                      Desconto
                    </th>
                    <th className="px-4 py-2 text-right hidden xl:table-cell">
                      Dívida
                    </th>
                    <th className="px-4 py-2 text-right">Pendente</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-dark-border">
                  {paginatedPayments.map((payment) => (
                    <tr
                      key={payment.saleKey}
                      className="hover:bg-gray-50 dark:hover:bg-dark-bg/40 transition-colors"
                    >
                      <td className="px-4 py-2.5">
                        <button
                          onClick={() =>
                            handleOpenClientModal(payment.clientDocument)
                          }
                          className="font-semibold text-gray-900 dark:text-dark-text text-left hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                        >
                          {payment.client}
                        </button>
                        <div className="text-[11px] text-gray-400 dark:text-dark-text-secondary">
                          {payment.saleNumber
                            ? `Venda #${payment.saleNumber}`
                            : "Sem número"}
                          <span className="hidden sm:inline">
                            {" "}
                            · {payment.clientDocument}
                          </span>
                        </div>
                        {payment.observacao && (
                          <div className="mt-0.5 max-w-md text-[11px] text-amber-700 dark:text-amber-400">
                            {payment.observacao}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-600 dark:text-dark-text-secondary tabular-nums whitespace-nowrap">
                        {formatDate(payment.receivedDate)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-600 dark:text-dark-text-secondary hidden lg:table-cell">
                        {payment.collector}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-500 dark:text-dark-text-secondary hidden 2xl:table-cell">
                        <span className="block truncate max-w-[140px]">
                          {payment.store}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-600 dark:text-dark-text-secondary hidden xl:table-cell">
                        {formaPagamentoRotulo(payment.paymentMethod)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="font-semibold text-green-600 dark:text-green-400 whitespace-nowrap">
                          {formatCurrency(payment.totalReceivedValue)}
                        </div>
                        {payment.paymentJuros > 0 && (
                          <div className="text-[11px] text-gray-400 dark:text-dark-text-secondary whitespace-nowrap">
                            {formatCurrency(payment.paymentJuros)} de juros
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs hidden md:table-cell">
                        {payment.paymentDiscount > 0 ? (
                          <span className="font-semibold text-amber-600 dark:text-amber-400">
                            {formatCurrency(payment.paymentDiscount)}
                          </span>
                        ) : (
                          <span className="text-gray-300 dark:text-dark-text-secondary">
                            -
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs text-gray-500 dark:text-dark-text-secondary hidden xl:table-cell whitespace-nowrap">
                        {formatCurrency(payment.totalDebt)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {payment.remainingDebt > 0 ? (
                          <span className="font-semibold text-red-600 dark:text-red-400">
                            {formatCurrency(payment.remainingDebt)}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-gray-400 dark:text-dark-text-secondary">
                            Quitado
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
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

const generateReportContent = (
  data: DailyReportData,
  isRangeMode: boolean = false,
): string => {
  const lines = [
    "=".repeat(60),
    `RELATÓRIO DO CAIXA ${isRangeMode ? "DO PERÍODO" : "DO DIA"} - ${data.date}`,
    "=".repeat(60),
    "",
    `Total Recebido: ${formatCurrency(data.totalReceived)}`,
    `Juros (incluídos no total): ${formatCurrency(data.totalPaymentJuros)}`,
    `Total de Descontos: ${formatCurrency(data.totalPaymentDiscount)}`,
    `Pagamentos: ${data.totalPayments}`,
    `Cobradores: ${data.collectorSummary.length}`,
    "",
    "POR FORMA DE PAGAMENTO:",
    "-".repeat(60),
    ...data.byMethod.map(
      (m) => `  ${m.rotulo}: ${formatCurrency(m.valor)} (${m.qtd})`,
    ),
    "",
    "RESUMO POR COBRADOR:",
    "-".repeat(60),
  ];

  data.collectorSummary.forEach((collector) => {
    lines.push(
      `${collector.collectorName}:`,
      `  Valor Recebido: ${formatCurrency(collector.receivedAmount)}`,
      `  Pagamentos: ${collector.transactionCount}`,
      `  Clientes: ${collector.clients.length}`,
      `  Juros: ${formatCurrency(collector.jurosAmount)} | Descontos: ${formatCurrency(collector.discountAmount)}`,
      `  Números das Vendas: ${collector.saleNumbers.length > 0 ? `#${collector.saleNumbers.join(", #")}` : "Nenhuma venda com número"}`,
      "",
    );
  });

  if (data.payments.length > 0) {
    lines.push("PAGAMENTOS:", "-".repeat(60));

    data.payments.forEach((payment) => {
      lines.push(
        `Cliente: ${payment.client}`,
        `Data do Pagamento: ${formatDate(payment.receivedDate)}`,
        `${payment.saleNumber ? `Venda: #${payment.saleNumber}` : "Venda sem número"} | Loja: ${payment.store}`,
        `Forma de Pagamento: ${formaPagamentoRotulo(payment.paymentMethod)}`,
        `Valor Recebido: ${formatCurrency(payment.totalReceivedValue)}${payment.paymentJuros > 0 ? ` (juros ${formatCurrency(payment.paymentJuros)})` : ""} | Desconto: ${formatCurrency(payment.paymentDiscount)}`,
        `Total da Dívida: ${formatCurrency(payment.totalDebt)} | Pendente Atual: ${payment.remainingDebt > 0 ? formatCurrency(payment.remainingDebt) : "Quitado"}`,
        `Cobrador: ${payment.collector}`,
        ...(payment.observacao ? [`Observação: ${payment.observacao}`] : []),
        "",
      );
    });
  }

  lines.push("=".repeat(60));
  return lines.join("\n");
};

const generatePrintableReport = (
  data: DailyReportData,
  isRangeMode: boolean = false,
): string => {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Relatório do Caixa - ${data.date}</title>
      <style>
        @page { margin: 15mm; size: A4 landscape; }
        * { box-sizing: border-box; }
        body { 
          font-family: 'Arial', sans-serif; 
          margin: 0; 
          padding: 0; 
          line-height: 1.3;
          color: #333;
          background: #fff;
          text-align: center;
          font-size: 13px;
        }
        
        .container {
          max-width: 95%;
          margin: 0 auto;
          text-align: left;
        }
        
        .header { 
          text-align: center; 
          border-bottom: 2px solid #333; 
          padding: 8px 0; 
          margin-bottom: 15px; 
        }
        
        .header h1 { 
          margin: 0 0 4px 0; 
          color: #333; 
          font-size: 20px; 
          font-weight: bold;
        }
        
        .header h2 { 
          margin: 0; 
          color: #666; 
          font-size: 14px; 
          font-weight: normal;
        }
        
        .summary { 
          margin: 0 auto 15px auto; 
          padding: 8px;
          border: 1px solid #ddd;
          max-width: 100%;
        }
        
        .summary h3 {
          margin: 0 0 8px 0;
          color: #333;
          font-size: 16px;
          font-weight: bold;
          border-bottom: 1px solid #ddd;
          padding-bottom: 4px;
        }
        
        .summary-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 8px;
          margin-top: 8px;
        }
        
        .summary-item { 
          border: 1px solid #eee;
          padding: 6px;
        }
        
        .summary-item .label {
          font-size: 11px;
          color: #666;
          margin-bottom: 2px;
        }
        
        .summary-item .value {
          font-size: 14px;
          font-weight: bold;
          color: #333;
        }
        
        .section-title {
          color: #333;
          font-size: 16px;
          font-weight: bold;
          margin: 20px 0 8px 0;
          padding: 4px 0;
          border-bottom: 1px solid #ddd;
        }
        
        table { 
          width: 100%; 
          border-collapse: collapse; 
          margin: 8px auto 15px auto;
          border: 1px solid #ddd;
        }
        
        th { 
          background: #f5f5f5;
          color: #333;
          font-weight: bold;
          padding: 6px 8px;
          text-align: center;
          font-size: 12px;
          border: 1px solid #ddd;
        }
        
        td { 
          padding: 6px 8px;
          border: 1px solid #ddd;
          font-size: 12px;
          vertical-align: top;
          text-align: center;
        }
        
        tr:nth-child(even) { background-color: #fafafa; }
        
        .text-center { text-align: center; }
        .text-right { text-align: right; }
        .small-text { font-size: 10px; color: #666; }
        
        .total-section { 
          margin: 15px auto 0 auto; 
          padding: 8px;
          border: 1px solid #ddd;
          max-width: 100%;
        }
        
        .totals-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 15px;
          margin-top: 8px;
        }
        
        .totals-column {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        
        .total-section h3 {
          margin: 0 0 8px 0;
          color: #333;
          font-size: 16px;
          font-weight: bold;
        }
        
        .total-row { 
          display: flex; 
          justify-content: space-between; 
          align-items: center;
          margin: 4px 0; 
          font-size: 13px;
          padding: 2px 0;
        }
        
        .total-row .label {
          color: #333;
          font-weight: normal;
        }
        
        .total-row .value {
          font-weight: bold;
        }
        
        .total-row.grand-total { 
          font-size: 15px;
          border-top: 2px solid #333; 
          padding-top: 8px; 
          margin-top: 8px;
        }
        
        .grand-total .label {
          color: #333;
          font-weight: bold;
        }
        
        .grand-total .value {
          color: #333;
          font-weight: bold;
        }
        
        .footer {
          margin-top: 20px;
          padding-top: 8px;
          border-top: 1px solid #ddd;
          text-align: center;
          color: #666;
          font-size: 10px;
        }
        
        .generated-info {
          padding: 6px;
          margin-top: 15px;
          font-size: 10px;
          color: #666;
          text-align: center;
          border: 1px solid #ddd;
        }
        
        @media print {
          .header { break-inside: avoid; }
          .summary { break-inside: avoid; }
          .total-section { break-inside: avoid; }
          table { break-inside: avoid; }
          tr { break-inside: avoid; }
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>Relatório do Caixa ${isRangeMode ? "do Período" : "do Dia"}</h1>
          <h2>${data.date}</h2>
        </div>
      
      <div class="summary">
        <h3>Resumo Financeiro</h3>
        <div class="summary-grid">
          <div class="summary-item">
            <div class="label">Total Recebido</div>
            <div class="value">${formatCurrency(data.totalReceived)}</div>
            ${data.totalPaymentJuros > 0 ? `<div class="label">inclui ${formatCurrency(data.totalPaymentJuros)} de juros</div>` : ""}
          </div>
          <div class="summary-item">
            <div class="label">Descontos dados</div>
            <div class="value">${formatCurrency(data.totalPaymentDiscount)}</div>
          </div>
          <div class="summary-item">
            <div class="label">Pagamentos</div>
            <div class="value">${data.totalPayments}</div>
          </div>
          <div class="summary-item">
            <div class="label">Cobradores</div>
            <div class="value">${data.collectorSummary.length}</div>
          </div>
        </div>
      </div>

      <h3 class="section-title">Por Forma de Pagamento</h3>
      <table>
        <tr>
          <th>Forma</th>
          <th>Recebido</th>
          <th>Pagamentos</th>
        </tr>
        ${data.byMethod
          .map(
            (m) => `
          <tr>
            <td>${m.rotulo}</td>
            <td style="font-weight: bold; text-align: right;">${formatCurrency(m.valor)}</td>
            <td>${m.qtd}</td>
          </tr>
        `,
          )
          .join("")}
      </table>

      <h3 class="section-title">Resumo por Cobrador</h3>
      <table>
        <tr>
          <th>Cobrador</th>
          <th>Valor Recebido</th>
          <th>Pagamentos</th>
          <th>Clientes</th>
          <th>Juros</th>
          <th>Descontos</th>
          <th>Números das Vendas</th>
        </tr>
        ${data.collectorSummary
          .map(
            (c) => `
          <tr>
            <td>${c.collectorName}</td>
            <td style="font-weight: bold; text-align: right;">${formatCurrency(c.receivedAmount)}</td>
            <td>${c.transactionCount}</td>
            <td>${c.clients.length}</td>
            <td style="text-align: right;">${formatCurrency(c.jurosAmount)}</td>
            <td style="text-align: right;">${formatCurrency(c.discountAmount)}</td>
            <td class="small-text">${c.saleNumbers.length > 0 ? `#${c.saleNumbers.join(", #")}` : "-"}</td>
          </tr>
        `,
          )
          .join("")}
      </table>

      ${
        data.payments.length > 0
          ? `
      <h3 class="section-title">Pagamentos</h3>
      <table>
        <tr>
          <th>Data Pgto.</th>
          <th>Cliente</th>
          <th>Documento</th>
          <th>Venda</th>
          <th>Loja</th>
          <th>Forma Pag.</th>
          <th>Recebido</th>
          <th>Total Pago (Hist.)</th>
          <th>Desconto</th>
          <th>Total Dívida</th>
          <th>Pendente Atual</th>
          <th>Cobrador</th>
        </tr>
        ${data.payments
          .map(
            (p) => `
          <tr>
            <td style="white-space: nowrap;">${formatDate(p.receivedDate)}</td>
            <td>${p.client}${p.observacao ? `<div class="small-text">${textoHtml(p.observacao)}</div>` : ""}</td>
            <td>${p.clientDocument}</td>
            <td>${p.saleNumber ? `#${p.saleNumber}` : "Sem número"}</td>
            <td>${p.store}</td>
            <td>${formaPagamentoRotulo(p.paymentMethod)}</td>
            <td style="font-weight: bold; text-align: right;">${formatCurrency(p.totalReceivedValue)}${p.paymentJuros > 0 ? `<div class="small-text" style="font-weight: normal;">juros ${formatCurrency(p.paymentJuros)}</div>` : ""}</td>
            <td style="text-align: right;">${formatCurrency(p.totalPaidOnDebt)}</td>
            <td style="text-align: right; color: #e67e22;">${p.paymentDiscount > 0 ? formatCurrency(p.paymentDiscount) : "-"}</td>
            <td style="text-align: right;">${formatCurrency(p.totalDebt)}</td>
            <td style="font-weight: bold; text-align: right; color: ${p.remainingDebt > 0 ? "#e74c3c" : "#2ecc71"};">${p.remainingDebt > 0 ? formatCurrency(p.remainingDebt) : "Quitado"}</td>
            <td>${p.collector}</td>
          </tr>
        `,
          )
          .join("")}
      </table>
      
      <div class="total-section">
        <h3 style="margin-top: 0;">Totais Gerais</h3>
        <div class="totals-grid">
          <div class="totals-column">
            <div class="total-row">
              <span class="label">Pagamentos:</span>
              <span class="value">${data.totalPayments}</span>
            </div>
            <div class="total-row">
              <span class="label">Dívida Total dos Clientes:</span>
              <span class="value">${formatCurrency(data.debtTotals.totalDebt)}</span>
            </div>
            <div class="total-row">
              <span class="label">Já Pago pelos Clientes (Histórico):</span>
              <span class="value">${formatCurrency(data.debtTotals.totalPaidOnDebt)}</span>
            </div>
          </div>
          <div class="totals-column">
            <div class="total-row">
              <span class="label">Total Recebido${isRangeMode ? " no Período" : " no Dia"}:</span>
              <span class="value">${formatCurrency(data.totalReceived)}</span>
            </div>
            <div class="total-row">
              <span class="label">Juros (incluídos no total):</span>
              <span class="value">${formatCurrency(data.totalPaymentJuros)}</span>
            </div>
            <div class="total-row">
              <span class="label">Descontos dados:</span>
              <span class="value">${formatCurrency(data.totalPaymentDiscount)}</span>
            </div>
            <div class="total-row">
              <span class="label">Pendente Atual dos Clientes:</span>
              <span class="value">${formatCurrency(data.debtTotals.remainingDebt)}</span>
            </div>
          </div>
        </div>
        <div class="total-row grand-total">
          <span class="label">ARRECADAÇÃO LÍQUIDA:</span>
          <span class="value">${formatCurrency(data.totalReceived)}</span>
        </div>
      </div>
      `
          : ""
      }
      
      <div class="generated-info">
        <strong>Relatório Gerado Automaticamente</strong><br>
        Data de Geração: ${new Date().toLocaleString("pt-BR", {
          timeZone: "America/Sao_Paulo",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        })}<br>
        Sistema de Gestão de Cobrança
      </div>
      
        <div class="footer">
          <p>Este relatório contém informações confidenciais da empresa.</p>
          <p>Para dúvidas ou esclarecimentos, entre em contato com o setor financeiro.</p>
        </div>
      </div>
    </body>
    </html>
  `;
};

export default DailyCashReport;
