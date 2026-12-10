import React, { useState, useMemo, useEffect, useRef } from "react";
import SeletorData from "../common/SeletorData";
import { createPortal } from "react-dom";
import {
  Calendar,
  Clock,
  MapPin,
  Home,
  DollarSign,
  AlertTriangle,
  CheckCircle,
  X,
  Search,
  Plus,
  Eye,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Filter,
  RefreshCw,
  Users,
  User,
  MapPinIcon,
  ArrowUpDown,
  Info,
} from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import { useAuth } from "../../contexts/AuthContext";
import { ScheduledVisit } from "../../types";
import {
  formatCurrency,
  calculateDaysSinceLastVisit,
} from "../../utils/formatters";
import ClientDetailModal from "./ClientDetailModal";
import { DateValidationModal } from "../common/DateValidationModal";
import ConfirmationModal from "../common/ConfirmationModal";
import Pagination from "../common/Pagination";
import {
  diasProgramadosSeForaDoDia,
  getNextAllowedVisitDate,
  resolveAllowedConfigs,
} from "../../utils/visitScheduling";
import {
  chaveCidade,
  clientesPorCidade,
  compararPorLocal,
  enderecoComNumero,
  localDaVisita,
} from "../../utils/visitasPorLocal";
import { useTravaDatasProgramadas } from "../../hooks/useTravaDatasProgramadas";
import { PAYABLE_STATUSES } from "../../types/status";
import { parseAndNormalizeDate } from "../../filters/dates";
import {
  clientBalanceSplit,
  clientOverdueInstallmentCount,
  hasOpenBalance,
} from "../../filters/clientStatus";
import { SaldoAberto } from "../common/SaldoAberto";
import { documentoCombina } from "../../filters/documento";
import { VISIT_OUTCOMES, exactVisitOutcome } from "../../config/visitOutcomes";
import {
  visitStatusLabel,
  isVisitOverdue,
  isVisitOpen,
  visitOverdueDays,
  todayLocalStr,
} from "../../config/visitStatus";
import {
  RESCHEDULE_REASONS,
  buildRescheduleNotes,
  countPriorReschedules,
} from "../../config/rescheduleReasons";
import {
  dataMaxRemarcacao,
  isentoDaReincidencia,
  precisaAutorizacaoRemarcacao,
} from "../../config/reincidencia";
import { pedirAutorizacaoRemarcacao } from "../../utils/casosGestor";

// Visitas por pagina na lista de atrasadas.
const OVERDUE_PER_PAGE = 10;

interface VisitSchedulerProps {
  onClose?: () => void;
  collectorId?: string;
  /** Abre ja no dia desta visita, com o card destacado. */
  initialVisitId?: string;
}

const VisitScheduler: React.FC<VisitSchedulerProps> = ({
  onClose,
  collectorId,
  initialVisitId,
}) => {
  const {
    getClientGroups,
    scheduleVisit,
    scheduledVisits,
    getVisitsByCollector,
    getClientDataForVisit,
    updateVisitStatus,
    requestVisitCancellation,
    rescheduleVisit,
    refreshData,
    isOnline,
    users, // Get users from context
    fetchScheduledVisits, // Add fetchScheduledVisits
    allowedVisitDates, // Add allowedVisitDates
    clientDataCache, // NOVO: Cache de dados dos clientes
    acordoAtivoOverdueMap,
    prefetchClientsData, // NOVO: Função de pré-carregamento
  } = useCollection();
  const { user } = useAuth();
  // Trava das Datas Programadas (Configurações): só para o próprio cobrador
  // externo; gestor agenda/remarca livre. O banco aplica o mesmo.
  const { ligada: travaDatasProgramadas } = useTravaDatasProgramadas();
  const aplicaTravaDias =
    travaDatasProgramadas && user?.type === "collector";

  // ✅ CORREÇÃO: Refs para prevenir execuções duplicadas
  const prefetchInProgressRef = useRef(false);
  const prefetchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [selectedCollectorId] = useState<string | null>(collectorId || null);

  const effectiveCollectorId = selectedCollectorId || collectorId || user?.id;

  const collectorName = useMemo(() => {
    if (!effectiveCollectorId) return null;
    const collector = users.find((u) => u.id === effectiveCollectorId);
    return collector?.name || null;
  }, [effectiveCollectorId, users]);

  const getLocalDate = () => {
    const today = new Date();
    // Garantir que pegamos a data local, não UTC
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const getDefaultTime = () => {
    const now = new Date();
    now.setHours(now.getHours() + 1);
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    return `${hours}:${minutes}`;
  };

  const [selectedDate, setSelectedDate] = useState<string>(getLocalDate());

  const [selectedTime] = useState<string>(getDefaultTime());
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [selectedClients, setSelectedClients] = useState<Set<string>>(
    new Set(),
  );
  const [isAllSelected, setIsAllSelected] = useState(false);
  const [clientSchedules, setClientSchedules] = useState<
    Map<string, { date: string; time: string }>
  >(new Map());
  const [notes, setNotes] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [modalStep, setModalStep] = useState<"selection" | "confirmation">(
    "selection",
  );
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<Date | null>(
    null,
  );

  useEffect(() => {
    if (selectedCalendarDate) {
      setSelectedDate(todayLocalStr(selectedCalendarDate));
    }
  }, [selectedCalendarDate]);
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [currentPage, setCurrentPage] = useState(1);
  const [visitsPerPage] = useState(10);
  const [, setClientsCurrentPage] = useState(1);

  const [modalCurrentPage, setModalCurrentPage] = useState(1);
  const modalClientsPerPage = 20;
  const [showNotification, setShowNotification] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState("");
  const [notificationType, setNotificationType] = useState<
    "success" | "error" | "info"
  >("success");
  const [showCancellationModal, setShowCancellationModal] = useState(false);
  const [selectedVisitForCancellation, setSelectedVisitForCancellation] =
    useState<ScheduledVisit | null>(null);
  const [cancellationReason, setCancellationReason] = useState("");
  const [showClientModal, setShowClientModal] = useState(false);
  const [selectedClientForModal, setSelectedClientForModal] =
    useState<any>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [isLoadingClients, setIsLoadingClients] = useState(false); // NOVO: Indicador de carregamento

  // Estados para Modal de Conflitos de Visitas
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [conflictData, setConflictData] = useState<
    Array<{ clientName: string; date: string }>
  >([]);
  const [filters, setFilters] = useState({
    city: [] as string[],
    neighborhood: [] as string[],
    minValue: "",
    maxValue: "",
    visitStatus: "",
    dueDateStart: "",
    dueDateEnd: "",
    onlyNew: false,
  });
  const [showCityDropdown, setShowCityDropdown] = useState(false);
  const [showNeighborhoodDropdown, setShowNeighborhoodDropdown] =
    useState(false);

  // Estados para ordenação
  const [sortField, setSortField] = useState<
    "cliente" | "valor" | "cidade" | null
  >(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  // Função para lidar com ordenação
  const handleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  };

  // Função para obter ícone de ordenação
  const getSortIcon = (field: typeof sortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-4 w-4 text-gray-400" />;
    }
    return sortDirection === "asc" ? (
      <ArrowUpDown className="h-4 w-4 text-white rotate-180" />
    ) : (
      <ArrowUpDown className="h-4 w-4 text-white" />
    );
  };
  const [showRescheduleModal, setShowRescheduleModal] = useState(false);
  const [selectedVisitForReschedule, setSelectedVisitForReschedule] =
    useState<ScheduledVisit | null>(null);
  const [rescheduleClientData, setRescheduleClientData] = useState<any>(null);

  // Estados para novos modais
  const [showCompletedModal, setShowCompletedModal] = useState(false);
  const [selectedVisitForCompletion, setSelectedVisitForCompletion] =
    useState<ScheduledVisit | null>(null);
  const [showNotFoundConfirmModal, setShowNotFoundConfirmModal] =
    useState(false);
  const [showNotFoundObservationModal, setShowNotFoundObservationModal] =
    useState(false);
  const [selectedVisitForNotFound, setSelectedVisitForNotFound] =
    useState<ScheduledVisit | null>(null);
  const [showPaymentQuestionModal, setShowPaymentQuestionModal] =
    useState(false);
  const [selectedVisitForPayment, setSelectedVisitForPayment] =
    useState<ScheduledVisit | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleTime, setRescheduleTime] = useState("");
  // Chave do motivo (config/rescheduleReasons). Obrigatório para reagendar.
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [isRescheduling, setIsRescheduling] = useState(false);
  const [customObservation, setCustomObservation] = useState("");
  const [showCustomObservationInput, setShowCustomObservationInput] =
    useState(false);
  const [customNotFoundObservation, setCustomNotFoundObservation] =
    useState("");
  const [
    showCustomNotFoundObservationInput,
    setShowCustomNotFoundObservationInput,
  ] = useState(false);
  const [showDateValidationModal, setShowDateValidationModal] = useState(false);
  const [dateValidationMessage, setDateValidationMessage] = useState("");
  const [showTimeWarningModal, setShowTimeWarningModal] = useState(false);
  const [timeWarningData, setTimeWarningData] = useState<{
    clientDocument: string;
    selectedTime: string;
    suggestedTime: string;
    previousTime: string;
  } | null>(null);

  // Estado para rastrear visitas que caem no domingo
  const [sundayVisits, setSundayVisits] = useState<Set<string>>(new Set());

  // Estado para data geral no modal de confirmação
  const [generalScheduleDate, setGeneralScheduleDate] = useState<string>("");

  // Estado para o modal de notificação de visitas atrasadas
  const [showOverdueNotificationModal, setShowOverdueNotificationModal] =
    useState(false);
  // Filtros da lista de atrasadas
  const [overdueSearch, setOverdueSearch] = useState("");
  const [overdueCity, setOverdueCity] = useState("");
  const [overdueSortBy, setOverdueSortBy] = useState<
    "atraso" | "cidade" | "nome"
  >("atraso");
  const [overduePage, setOverduePage] = useState(1);
  const overdueListRef = useRef<HTMLDivElement>(null);

  // NEW STATE: To track if the overdue modal has been shown.
  // Aberto ja focado numa visita: o aviso de atrasadas cobriria justamente o
  // dia que o gestor pediu para ver, entao nao e mostrado.
  const [hasOverdueModalBeenShown, setHasOverdueModalBeenShown] = useState(
    Boolean(initialVisitId),
  );

  // Estados para filtro das visitas do dia selecionado
  // "local" = Cidade > Bairro > Endereco, a ordem em que o dia ja abre.
  const [visitsSortBy, setVisitsSortBy] = useState<"local" | "name" | "value">(
    "local",
  );
  const [visitsSortOrder, setVisitsSortOrder] = useState<"asc" | "desc">("asc");
  // Cidade escolhida nas pilulas acima da lista (chaveCidade); null = todas.
  const [visitsCity, setVisitsCity] = useState<string | null>(null);

  // Busca de agendados em TODAS as datas — sem ela o cobrador precisava
  // adivinhar o dia e abrir o calendario dia por dia ate achar o cliente.
  const [visitSearch, setVisitSearch] = useState("");
  // Visita escolhida na busca: o dia e aberto, a pagina certa e selecionada e
  // o card fica destacado ate o efeito abaixo rolar ate ele.
  const [highlightedVisitId, setHighlightedVisitId] = useState<string | null>(
    null,
  );

  // Listen for visits scheduled by a manager to refresh data
  useEffect(() => {
    const handleVisitScheduled = async () => {
      if (!collectorId) {
        // Only collectors should refresh their own view
        await fetchScheduledVisits(false); // Force a fresh fetch, bypassing cache
      }
    };

    window.addEventListener("visitScheduledByManager", handleVisitScheduled);

    return () => {
      window.removeEventListener(
        "visitScheduledByManager",
        handleVisitScheduled,
      );
    };
  }, [collectorId, fetchScheduledVisits]);

  // Gerenciar scroll da página quando qualquer modal estiver ativo
  useEffect(() => {
    // Se o componente for renderizado com a prop onClose, assume-se que o controle de scroll é feito pelo componente pai.
    if (onClose) {
      return;
    }

    const anyModalOpen =
      showScheduleModal ||
      showCancellationModal ||
      showClientModal ||
      showRescheduleModal ||
      showCompletedModal ||
      showNotFoundConfirmModal ||
      showNotFoundObservationModal ||
      showPaymentQuestionModal ||
      showTimeWarningModal ||
      showDateValidationModal ||
      showOverdueNotificationModal;

    if (anyModalOpen) {
      document.documentElement.style.overflow = "hidden";
      document.body.style.overflow = "hidden";
    } else {
      document.documentElement.style.overflow = "";
      document.body.style.overflow = "";
    }

    return () => {
      // Apenas limpa o estilo se não for controlado pelo pai
      if (!onClose) {
        document.documentElement.style.overflow = "";
        document.body.style.overflow = "";
      }
    };
  }, [
    onClose, // Adicionado ao array de dependências
    showScheduleModal,
    showCancellationModal,
    showClientModal,
    showRescheduleModal,
    showCompletedModal,
    showNotFoundConfirmModal,
    showNotFoundObservationModal,
    showPaymentQuestionModal,
    showTimeWarningModal,
    showDateValidationModal,
    showOverdueNotificationModal,
  ]);

  // Fechar modal com tecla ESC
  useEffect(() => {
    const handleEscKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && showScheduleModal) {
        setShowScheduleModal(false);
        setModalStep("selection");
      }
    };

    if (showScheduleModal) {
      document.addEventListener("keydown", handleEscKey);
    }

    return () => {
      document.removeEventListener("keydown", handleEscKey);
    };
  }, [showScheduleModal]);

  // Adicionado para buscar visitas ao navegar entre os meses
  useEffect(() => {
    const debounceFetch = setTimeout(() => {
      if (user) {
        // Força a busca de visitas para o mês/ano que está sendo visualizado
        // Assumindo que fetchScheduledVisits pode ser otimizado no futuro para aceitar um range
        fetchScheduledVisits(false);
      }
    }, 500); // Debounce de 500ms para evitar buscas excessivas

    return () => {
      clearTimeout(debounceFetch);
    };
  }, [currentMonth, user, fetchScheduledVisits]);

  const baseFilteredClients = React.useMemo(() => {
    if (!effectiveCollectorId) return [];

    const clientGroups = getClientGroups(effectiveCollectorId);

    const activeVisits = getVisitsByCollector(effectiveCollectorId).filter(
      (visit) => visit.status === "agendada",
    );
    const activeClientDocuments = new Set(
      activeVisits.map((visit) => visit.clientDocument),
    );

    const availableClientGroups = clientGroups.filter(
      (client) =>
        !activeClientDocuments.has(client.document) &&
        hasOpenBalance(client.pendingValue),
    );

    let filteredClients = availableClientGroups;

    if (searchTerm) {
      const searchLower = searchTerm.toLowerCase();
      filteredClients = filteredClients.filter((client) => {
        return (
          client.client.toLowerCase().includes(searchLower) ||
          documentoCombina(client.document, searchTerm) ||
          Boolean(client.codigoErp?.includes(searchTerm.trim())) ||
          client.address.toLowerCase().includes(searchLower) ||
          client.city.toLowerCase().includes(searchLower) ||
          client.neighborhood.toLowerCase().includes(searchLower) ||
          (client.apelido && client.apelido.toLowerCase().includes(searchLower)) ||
          (client.razaoSocial &&
            client.razaoSocial.toLowerCase().includes(searchLower))
        );
      });
    }

    if (filters.minValue) {
      const minValue = parseFloat(filters.minValue);
      if (!isNaN(minValue)) {
        filteredClients = filteredClients.filter(
          (client) => client.pendingValue >= minValue,
        );
      }
    }

    if (filters.maxValue) {
      const maxValue = parseFloat(filters.maxValue);
      if (!isNaN(maxValue)) {
        filteredClients = filteredClients.filter(
          (client) => client.pendingValue <= maxValue,
        );
      }
    }

    if (filters.visitStatus) {
      const today = new Date();
      filteredClients = filteredClients.filter((client) => {
        const clientVisits = scheduledVisits
          .filter(
            (visit) =>
              visit.clientDocument === client.document &&
              (visit.status === "realizada" ||
                visit.status === "nao_encontrado"),
          )
          .sort((a, b) => {
            const dateA = a.dataVisitaRealizada || a.createdAt;
            const dateB = b.dataVisitaRealizada || b.createdAt;
            return new Date(dateB).getTime() - new Date(dateA).getTime();
          });

        const daysSinceLastVisit = calculateDaysSinceLastVisit(
          clientVisits.length > 0
            ? clientVisits[0].dataVisitaRealizada || clientVisits[0].createdAt
            : "",
          today,
        );

        switch (filters.visitStatus) {
          case "recent":
            return daysSinceLastVisit < 30;
          case "low":
            return daysSinceLastVisit >= 30 && daysSinceLastVisit < 60;
          case "medium":
            return daysSinceLastVisit >= 60 && daysSinceLastVisit < 90;
          case "high":
            return daysSinceLastVisit >= 90 && daysSinceLastVisit < 120;
          case "critical":
            return daysSinceLastVisit >= 120 && daysSinceLastVisit !== 999;
          case "never-visited":
            return daysSinceLastVisit === 999;
          default:
            return true;
        }
      });
    }

    if (filters.dueDateStart || filters.dueDateEnd) {
      // parseAndNormalizeDate e nao `new Date(str)`: para "YYYY-MM-DD" o
      // construtor cria meia-noite UTC e o setHours seguinte, no fuso local
      // (UTC-3), recuava a borda em 1 dia — o intervalo pegava o dia errado.
      const startDate = parseAndNormalizeDate(filters.dueDateStart);
      const endDate = parseAndNormalizeDate(filters.dueDateEnd);

      if (endDate) endDate.setHours(23, 59, 59, 999);

      filteredClients = filteredClients.filter((client) => {
        return client.sales.some((sale) => {
          return sale.installments.some((installment: any) => {
            if (
              !installment.data_vencimento ||
              !PAYABLE_STATUSES.includes(installment.status)
            ) {
              return false;
            }

            const dateStr = installment.data_vencimento;
            // Corrigido: Lógica robusta para parsear datas (DD/MM/YYYY e YYYY-MM-DD)
            const parts = dateStr.split(/[\/\-]/);
            let dueDate: Date | null = null;

            if (parts.length === 3) {
              // Heurística para diferenciar DD/MM/YYYY de YYYY-MM-DD
              if (parts[0].length === 4) {
                // Formato YYYY-MM-DD
                dueDate = new Date(
                  parseInt(parts[0]),
                  parseInt(parts[1]) - 1,
                  parseInt(parts[2]),
                );
              } else {
                // Formato DD/MM/YYYY
                dueDate = new Date(
                  parseInt(parts[2]),
                  parseInt(parts[1]) - 1,
                  parseInt(parts[0]),
                );
              }
            }

            // Se a data for inválida, pular esta parcela
            if (!dueDate || isNaN(dueDate.getTime())) {
              return false;
            }

            // A comparação de datas já considera o fuso horário local,
            // e os objetos `startDate` e `endDate` já estão com a hora zerada ou no fim do dia.
            if (startDate && dueDate < startDate) {
              return false;
            }
            if (endDate && dueDate > endDate) {
              return false;
            }

            return true;
          });
        });
      });
    }

    if (filters.onlyNew) {
      filteredClients = filteredClients.filter((client) => {
        const clientData = clientDataCache.get(client.document);
        if (clientData?.created_at) {
          const createdAt = new Date(clientData.created_at);
          const now = new Date();
          const diffDays = Math.floor(
            (now.getTime() - createdAt.getTime()) / (1000 * 60 * 60 * 24),
          );
          return diffDays <= 30;
        }
        return false;
      });
    }

    return filteredClients;
  }, [
    effectiveCollectorId,
    getClientGroups,
    getVisitsByCollector,
    searchTerm,
    filters.minValue,
    filters.maxValue,
    filters.visitStatus,
    filters.dueDateStart,
    filters.dueDateEnd,
    filters.onlyNew,
    scheduledVisits,
    clientDataCache,
  ]);

  const availableClients = React.useMemo(() => {
    let filteredClients = baseFilteredClients;

    if (filters.city.length > 0) {
      filteredClients = filteredClients.filter((client) =>
        filters.city.includes(client.city),
      );
    }

    if (filters.neighborhood.length > 0) {
      filteredClients = filteredClients.filter((client) =>
        filters.neighborhood.includes(client.neighborhood),
      );
    }

    if (sortField) {
      const sortedClients = [...filteredClients];
      sortedClients.sort((a, b) => {
        let result = 0;
        switch (sortField) {
          case "cliente":
            result = a.client.localeCompare(b.client);
            break;
          case "valor":
            result = a.pendingValue - b.pendingValue;
            break;
          case "cidade":
            result = a.city.localeCompare(b.city);
            break;
          default:
            result = 0;
        }
        return sortDirection === "asc" ? result : -result;
      });
      return sortedClients;
    }

    return filteredClients;
  }, [
    baseFilteredClients,
    filters.city,
    filters.neighborhood,
    filters.onlyNew,
    sortField,
    sortDirection,
  ]);

  // Contar clientes com visitas ativas

  // Paginação para clientes

  // Resetar página dos clientes quando a busca ou filtros mudarem
  React.useEffect(() => {
    setClientsCurrentPage(1);
  }, [searchTerm, filters]);

  // Obter visitas organizadas por data
  const { upcomingVisits, allVisits } = React.useMemo(() => {
    if (!effectiveCollectorId)
      return {
        upcomingVisits: [],
        allVisits: [],
      };

    // Usar a mesma lógica de data local
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");
    const todayStr = `${year}-${month}-${day}`;
    const visits = getVisitsByCollector(effectiveCollectorId);

    const upcomingVisits = visits
      .filter((visit) => {
        // Filtrar apenas visitas futuras (não incluir hoje)
        return visit.scheduledDate > todayStr;
      })
      .sort((a, b) => {
        const dateA = new Date(
          `${a.scheduledDate} ${a.scheduledTime || "00:00"}`,
        );
        const dateB = new Date(
          `${b.scheduledDate} ${b.scheduledTime || "00:00"}`,
        );
        return dateA.getTime() - dateB.getTime();
      });

    const allVisits = [...visits].sort((a, b) => {
      const dateA = new Date(
        `${a.scheduledDate} ${a.scheduledTime || "00:00"}`,
      );
      const dateB = new Date(
        `${b.scheduledDate} ${b.scheduledTime || "00:00"}`,
      );
      return dateA.getTime() - dateB.getTime();
    });

    return { upcomingVisits, allVisits };
  }, [user, getVisitsByCollector, scheduledVisits]);

  // Visitas atrasadas (regra unica em config/visitStatus). Derivada das
  // visitas, entao quem e reagendado sai da lista sozinho.
  const overdueVisits = useMemo(
    () => allVisits.filter((visit) => isVisitOverdue(visit)),
    [allVisits],
  );

  const overdueCities = useMemo(
    () =>
      Array.from(
        new Set(
          overdueVisits.map((v) => (v.clientCity || "").trim()).filter(Boolean),
        ),
      ).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [overdueVisits],
  );

  const filteredOverdueVisits = useMemo(() => {
    const term = overdueSearch.trim().toLocaleLowerCase("pt-BR");
    const list = overdueVisits.filter((v) => {
      if (overdueCity && (v.clientCity || "").trim() !== overdueCity) {
        return false;
      }
      if (!term) return true;
      return (
        documentoCombina(v.clientDocument, term) ||
        [v.clientName, v.clientNeighborhood, v.clientCity]
          .filter(Boolean)
          .some((s) => String(s).toLocaleLowerCase("pt-BR").includes(term))
      );
    });

    // Mais atrasada primeiro = data agendada mais antiga.
    const byDelay = (a: ScheduledVisit, b: ScheduledVisit) =>
      a.scheduledDate.localeCompare(b.scheduledDate) ||
      (a.scheduledTime || "").localeCompare(b.scheduledTime || "");

    return list.sort((a, b) => {
      if (overdueSortBy === "nome") {
        return (
          a.clientName.localeCompare(b.clientName, "pt-BR") || byDelay(a, b)
        );
      }
      if (overdueSortBy === "cidade") {
        return (
          (a.clientCity || "").localeCompare(b.clientCity || "", "pt-BR") ||
          (a.clientNeighborhood || "").localeCompare(
            b.clientNeighborhood || "",
            "pt-BR",
          ) ||
          byDelay(a, b)
        );
      }
      return byDelay(a, b);
    });
  }, [overdueVisits, overdueSearch, overdueCity, overdueSortBy]);

  // A cidade escolhida pode sumir da lista (todas dela reagendadas).
  useEffect(() => {
    if (overdueCity && !overdueCities.includes(overdueCity)) {
      setOverdueCity("");
    }
  }, [overdueCity, overdueCities]);

  // Filtro novo volta para a primeira pagina.
  useEffect(() => {
    setOverduePage(1);
  }, [overdueSearch, overdueCity, overdueSortBy]);

  // Reagendar a ultima visita da ultima pagina encolhe a lista: recua a pagina.
  const overdueTotalPages = Math.max(
    1,
    Math.ceil(filteredOverdueVisits.length / OVERDUE_PER_PAGE),
  );
  useEffect(() => {
    if (overduePage > overdueTotalPages) setOverduePage(overdueTotalPages);
  }, [overduePage, overdueTotalPages]);

  const pagedOverdueVisits = useMemo(
    () =>
      filteredOverdueVisits.slice(
        (overduePage - 1) * OVERDUE_PER_PAGE,
        overduePage * OVERDUE_PER_PAGE,
      ),
    [filteredOverdueVisits, overduePage],
  );

  const changeOverduePage = (page: number) => {
    setOverduePage(page);
    overdueListRef.current?.scrollTo({ top: 0 });
  };

  // Abre a lista de atrasadas uma vez, ao entrar na agenda.
  React.useEffect(() => {
    if (!user || hasOverdueModalBeenShown) return;
    if (overdueVisits.length > 0) {
      setShowOverdueNotificationModal(true);
      setHasOverdueModalBeenShown(true);
    }
  }, [user, overdueVisits.length, hasOverdueModalBeenShown]);

  const handleScheduleVisit = async () => {
    return handleScheduleMultipleVisits();
  };

  const handleFilterChange = (key: string, value: string) => {
    setFilters((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const handleCityFilterChange = (city: string) => {
    setFilters((prev) => {
      const newCities = prev.city.includes(city)
        ? prev.city.filter((c) => c !== city)
        : [...prev.city, city];
      return { ...prev, city: newCities, neighborhood: [] };
    });
  };

  const handleNeighborhoodFilterChange = (neighborhood: string) => {
    setFilters((prev) => {
      const newNeighborhoods = prev.neighborhood.includes(neighborhood)
        ? prev.neighborhood.filter((n) => n !== neighborhood)
        : [...prev.neighborhood, neighborhood];
      return { ...prev, neighborhood: newNeighborhoods };
    });
  };

  const clearAllFilters = () => {
    setFilters({
      city: [],
      neighborhood: [],
      minValue: "",
      maxValue: "",
      visitStatus: "",
      dueDateStart: "",
      dueDateEnd: "",
      onlyNew: false,
    });
    setSearchTerm("");
    setSelectedClients(new Set());
    setClientSchedules(new Map());
    setSundayVisits(new Set());
    setIsAllSelected(false);
  };

  // Reset pagination when filters change
  useEffect(() => {
    setModalCurrentPage(1);
  }, [searchTerm, filters]);

  // Obter lista de cidades únicas (apenas de clientes com pendências)
  const availableCities = React.useMemo(() => {
    const countMap = new Map<string, number>();
    for (const client of baseFilteredClients) {
      countMap.set(client.city, (countMap.get(client.city) ?? 0) + 1);
    }
    return [...countMap.entries()]
      .map(([city, count]) => ({ city, count }))
      .sort((a, b) => a.city.localeCompare(b.city));
  }, [baseFilteredClients]);

  const availableNeighborhoods = React.useMemo(() => {
    let clients = baseFilteredClients;

    if (filters.city.length > 0) {
      clients = clients.filter((client) => filters.city.includes(client.city));
    }

    const countMap = new Map<string, number>();
    for (const client of clients) {
      countMap.set(
        client.neighborhood,
        (countMap.get(client.neighborhood) ?? 0) + 1,
      );
    }
    return [...countMap.entries()]
      .map(([neighborhood, count]) => ({ neighborhood, count }))
      .sort((a, b) => a.neighborhood.localeCompare(b.neighborhood));
  }, [baseFilteredClients, filters.city]);

  // Funções do calendário
  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay();

    return { daysInMonth, startingDayOfWeek };
  };

  const getVisitsForDate = (date: Date) => {
    const dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

    return allVisits.filter((visit) => {
      const visitDate = visit.scheduledDate;
      return (
        visitDate === dateStr &&
        (visit.status === "agendada" ||
          visit.status === "realizada" ||
          visit.status === "nao_encontrado" ||
          visit.status === "cancelamento_solicitado" ||
          visit.status === "pending_sync")
      );
    });
  };

  const navigateMonth = (direction: "prev" | "next") => {
    const newMonth = new Date(currentMonth);
    if (direction === "prev") {
      newMonth.setMonth(newMonth.getMonth() - 1);
    } else {
      newMonth.setMonth(newMonth.getMonth() + 1);
    }
    setCurrentMonth(newMonth);
  };

  const selectDate = (date: Date) => {
    setSelectedCalendarDate(date);
    setCurrentPage(1); // Reset paginação ao selecionar nova data
    setVisitsCity(null); // Cada dia tem as suas cidades
  };

  // Função para navegar para o dia de uma visita atrasada
  const navigateToOverdueDate = (dateStr: string) => {
    const [year, month, day] = dateStr.split("-");
    const date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));

    // Atualizar o mês do calendário se necessário
    setCurrentMonth(new Date(date.getFullYear(), date.getMonth(), 1));

    // Selecionar a data
    selectDate(date);

    // Fechar o modal
    setShowOverdueNotificationModal(false);
  };

  const monthNames = [
    "Janeiro",
    "Fevereiro",
    "Março",
    "Abril",
    "Maio",
    "Junho",
    "Julho",
    "Agosto",
    "Setembro",
    "Outubro",
    "Novembro",
    "Dezembro",
  ];

  const monthNamesAbbr = [
    "Jan",
    "Fev",
    "Mar",
    "Abr",
    "Mai",
    "Jun",
    "Jul",
    "Ago",
    "Set",
    "Out",
    "Nov",
    "Dez",
  ];

  const weekDays = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

  const groupsByDocument = useMemo(
    () => new Map(getClientGroups().map((g) => [g.document, g] as const)),
    [getClientGroups],
  );

  // Visitas do dia selecionado no calendário (todas as cidades)
  const allSelectedDateVisits = useMemo(() => {
    if (!selectedCalendarDate) return [];

    return getVisitsForDate(selectedCalendarDate)
      .map((visit) => {
        const group = groupsByDocument.get(visit.clientDocument);
        const saldo = group
          ? clientBalanceSplit(group, acordoAtivoOverdueMap)
          : null;
        return {
          ...visit,
          // Flag de atrasada (regra unica em config/visitStatus)
          isOverdue: isVisitOverdue(visit),
          overdueDays: visitOverdueDays(visit),
          local: localDaVisita(
            visit,
            clientDataCache.get(visit.clientDocument),
          ),
          // Saldo de hoje; null = cliente fora da memoria (quitado, outra
          // carteira), ai vale o valor congelado no agendamento.
          saldo,
          parcelasVencidas: group
            ? clientOverdueInstallmentCount(group, acordoAtivoOverdueMap)
            : 0,
          valorAberto: saldo
            ? saldo.vencido + saldo.aVencer
            : visit.totalPendingValue || 0,
        };
      })
      .sort((a, b) => {
        const byLocal =
          compararPorLocal(a.local, b.local) ||
          a.clientName.localeCompare(b.clientName, "pt-BR");
        if (visitsSortBy === "local") return byLocal;

        const comparison =
          visitsSortBy === "name"
            ? a.clientName.localeCompare(b.clientName, "pt-BR")
            : a.valorAberto - b.valorAberto;
        return (visitsSortOrder === "asc" ? comparison : -comparison) || byLocal;
      });
  }, [
    selectedCalendarDate,
    allVisits,
    clientDataCache,
    groupsByDocument,
    acordoAtivoOverdueMap,
    visitsSortBy,
    visitsSortOrder,
  ]);

  const selectedDateCities = useMemo(
    () => clientesPorCidade(allSelectedDateVisits),
    [allSelectedDateVisits],
  );

  // Se a ultima visita da cidade saiu do dia (remarcada), volta a mostrar todas
  // em vez de uma lista vazia sem pilula para desmarcar.
  const activeVisitsCity = selectedDateCities.some(
    (c) => c.chave === visitsCity,
  )
    ? visitsCity
    : null;

  // Visitas da lista: as do dia, so da cidade escolhida quando houver.
  const selectedDateVisits = useMemo(
    () =>
      activeVisitsCity === null
        ? allSelectedDateVisits
        : allSelectedDateVisits.filter(
            (v) => chaveCidade(v.local.cidade) === activeVisitsCity,
          ),
    [allSelectedDateVisits, activeVisitsCity],
  );

  // Paginação para visitas do dia selecionado
  const paginatedSelectedDateVisits = useMemo(() => {
    const startIndex = (currentPage - 1) * visitsPerPage;
    const endIndex = startIndex + visitsPerPage;
    return selectedDateVisits.slice(startIndex, endIndex);
  }, [selectedDateVisits, currentPage, visitsPerPage]);

  const totalSelectedDatePages = Math.ceil(
    selectedDateVisits.length / visitsPerPage,
  );

  // A lista pode encolher (visita remarcada, filtro desfeito): nao deixa numa
  // pagina que nao existe mais.
  useEffect(() => {
    if (totalSelectedDatePages > 0 && currentPage > totalSelectedDatePages) {
      setCurrentPage(totalSelectedDatePages);
    }
  }, [currentPage, totalSelectedDatePages]);

  // Resultados da busca de agendados. Mesmo universo de status que o
  // calendario mostra (getVisitsForDate), para que todo resultado leve a um
  // dia onde a visita de fato aparece.
  const visitSearchResults = useMemo(() => {
    const normalize = (s: string) =>
      s
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase();
    const term = normalize(visitSearch.trim());
    if (term.length < 2) return [];

    const pending = isVisitOpen;

    return allVisits
      .filter((visit) => {
        if (
          visit.status !== "agendada" &&
          visit.status !== "realizada" &&
          visit.status !== "nao_encontrado" &&
          visit.status !== "cancelamento_solicitado" &&
          visit.status !== "pending_sync"
        ) {
          return false;
        }
        const apelido = clientDataCache.get(visit.clientDocument)?.apelido;
        const haystack = normalize(
          [
            visit.clientName,
            apelido,
            visit.clientAddress,
            visit.clientNeighborhood,
            visit.clientCity,
          ]
            .filter(Boolean)
            .join(" "),
        );
        if (haystack.includes(term)) return true;
        return documentoCombina(visit.clientDocument, visitSearch);
      })
      .sort((a, b) => {
        // Pendentes primeiro; dentro de cada grupo, data mais proxima antes.
        if (pending(a) !== pending(b)) return pending(a) ? -1 : 1;
        return pending(a)
          ? a.scheduledDate.localeCompare(b.scheduledDate)
          : b.scheduledDate.localeCompare(a.scheduledDate);
      });
  }, [visitSearch, allVisits, clientDataCache]);

  const goToSearchedVisit = (visit: ScheduledVisit) => {
    const [year, month, day] = visit.scheduledDate.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    setCurrentMonth(new Date(year, month - 1, 1));
    selectDate(date);
    setHighlightedVisitId(visit.id);
    setVisitSearch("");
  };

  // Abertura focada (ex.: clique no nome do cliente no Acompanhamento). As
  // visitas podem chegar depois do mount, entao espera ate encontrar a visita
  // e aplica uma vez so.
  const initialVisitAppliedRef = useRef(false);
  useEffect(() => {
    if (!initialVisitId || initialVisitAppliedRef.current) return;
    const visit = allVisits.find((v) => v.id === initialVisitId);
    if (!visit) return;
    initialVisitAppliedRef.current = true;
    goToSearchedVisit(visit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialVisitId, allVisits]);

  // Depois que o dia abre: vai para a pagina da visita, rola ate o card e
  // tira o destaque alguns segundos depois.
  useEffect(() => {
    if (!highlightedVisitId) return;
    const index = selectedDateVisits.findIndex(
      (v) => v.id === highlightedVisitId,
    );
    if (index === -1) return;
    const page = Math.floor(index / visitsPerPage) + 1;
    if (page !== currentPage) {
      setCurrentPage(page);
      return;
    }
    document
      .getElementById(`visit-card-${highlightedVisitId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    const timer = setTimeout(() => setHighlightedVisitId(null), 3000);
    return () => clearTimeout(timer);
  }, [highlightedVisitId, selectedDateVisits, currentPage, visitsPerPage]);

  // ✅ CORREÇÃO: Memoizar a lista de documentos para evitar re-execuções desnecessárias
  const clientsToPrefetch = useMemo(() => {
    const fromVisits = allSelectedDateVisits.map((v) => v.clientDocument);
    const fromAvailable = availableClients.map((c) => c.document);
    return JSON.stringify([...new Set([...fromVisits, ...fromAvailable])]);
  }, [allSelectedDateVisits, availableClients]);

  // ✅ CORREÇÃO: Pré-carregar dados dos clientes com proteção contra duplicação
  useEffect(() => {
    // Limpar timeout anterior
    if (prefetchTimeoutRef.current) {
      clearTimeout(prefetchTimeoutRef.current);
    }

    // Prevenir execução duplicada
    if (prefetchInProgressRef.current) {
      return;
    }

    // ✅ Debounce de 300ms para evitar chamadas rápidas
    prefetchTimeoutRef.current = setTimeout(() => {
      const allUniqueClients = JSON.parse(clientsToPrefetch);

      // Filtrar apenas os que não estão no cache
      const missingClients = allUniqueClients.filter(
        (doc: string) => !clientDataCache.has(doc),
      );

      if (missingClients.length > 0) {
        // ✅ Bloquear novas execuções
        prefetchInProgressRef.current = true;
        setIsLoadingClients(true);

        prefetchClientsData(missingClients).finally(() => {
          setIsLoadingClients(false);
          // ✅ Liberar para novas execuções
          prefetchInProgressRef.current = false;
        });
      }
    }, 300); // Debounce de 300ms

    // Cleanup: limpar timeout ao desmontar ou quando dependências mudarem
    return () => {
      if (prefetchTimeoutRef.current) {
        clearTimeout(prefetchTimeoutRef.current);
      }
    };
  }, [clientsToPrefetch, prefetchClientsData]);

  // Validação: Detectar conflitos de visitas (mesmo cliente, mesma data)
  const checkVisitConflicts = (): {
    hasConflicts: boolean;
    conflicts: Array<{ clientName: string; date: string }>;
  } => {
    const conflicts: Array<{ clientName: string; date: string }> = [];
    const selectedClientsData = getSelectedClientsData();

    for (const client of selectedClientsData) {
      const clientSchedule = clientSchedules.get(client.document);
      const visitDate = clientSchedule?.date || selectedDate;

      // Procurar por visitas agendadas para este cliente na mesma data
      const existingVisits = scheduledVisits.filter(
        (visit) =>
          visit.clientDocument === client.document &&
          visit.scheduledDate === visitDate &&
          (visit.status === "agendada" ||
            visit.status === "cancelamento_solicitado"),
      );

      if (existingVisits.length > 0) {
        conflicts.push({
          clientName: client.client,
          date: visitDate,
        });
      }
    }

    return {
      hasConflicts: conflicts.length > 0,
      conflicts,
    };
  };

  // Validação: Verificar se a data é válida (ex: 31 de fevereiro)
  const isValidDate = (dateString: string): boolean => {
    if (!dateString) return false;

    const [year, month, day] = dateString.split("-").map(Number);

    // Verificar se os valores estão no intervalo válido
    if (month < 1 || month > 12) return false;
    if (day < 1 || day > 31) return false;

    // Criar a data e verificar se o dia retornado é o mesmo que foi solicitado
    // Isso detecta datas inválidas como 31 de fevereiro
    const date = new Date(year, month - 1, day);
    return (
      date.getDate() === day &&
      date.getMonth() === month - 1 &&
      date.getFullYear() === year
    );
  };

  // Função auxiliar para processar agendamento com conflito já confirmado
  const continueWithScheduling = async () => {
    await executeScheduling();
  };

  const proceedWithScheduling = async () => {
    try {
      // ========== VALIDAÇÃO 1: CONFLITOS DE VISITAS ==========
      const conflictCheck = checkVisitConflicts();
      if (conflictCheck.hasConflicts) {
        // Armazenar dados do conflito e mostrar modal
        setConflictData(conflictCheck.conflicts);
        setShowConflictModal(true);
        return;
      }

      // Se não há conflitos, prosseguir direto
      await executeScheduling();
    } catch (error) {
      console.error("Erro ao iniciar agendamento:", error);
      triggerNotification("❌ Erro ao iniciar agendamento", "error");
    }
  };

  const executeScheduling = async () => {
    try {
      // ========== VALIDAÇÃO 2: DATAS INVÁLIDAS ==========
      const selectedClientsData = getSelectedClientsData();
      const invalidDates: string[] = [];

      for (const client of selectedClientsData) {
        const clientSchedule = clientSchedules.get(client.document);
        const visitDate = clientSchedule?.date || selectedDate;

        if (!isValidDate(visitDate)) {
          invalidDates.push(`${client.client}: ${visitDate}`);
        }
      }

      if (invalidDates.length > 0) {
        const invalidList = invalidDates.join("\n");
        triggerNotification(
          `❌ Erro: As seguintes datas são inválidas:\n${invalidList}`,
          "error",
        );
        return;
      }

      // ========== VALIDAÇÃO 3: DATAS NO PASSADO ==========
      const today = getLocalDate();
      const pastDates: string[] = [];

      for (const client of selectedClientsData) {
        const clientSchedule = clientSchedules.get(client.document);
        const visitDate = clientSchedule?.date || selectedDate;

        if (visitDate < today) {
          pastDates.push(`${client.client}: ${visitDate}`);
        }
      }

      if (pastDates.length > 0) {
        const pastList = pastDates.join("\n");
        triggerNotification(
          `❌ Erro: Não é possível agendar visitas para datas passadas:\n${pastList}`,
          "error",
        );
        return;
      }

      // ========== VALIDAÇÃO 4: DATAS PROGRAMADAS (trava ligada) ==========
      // Cidade/bairro com dia cadastrado: só nesses dias. Sem dia cadastrado:
      // livre.
      if (aplicaTravaDias) {
        const foraDoDia: string[] = [];
        for (const client of selectedClientsData) {
          const visitDate =
            clientSchedules.get(client.document)?.date || selectedDate;
          const dias = diasProgramadosSeForaDoDia(
            visitDate,
            client.city,
            client.neighborhood,
            allowedVisitDates,
            effectiveCollectorId,
          );
          if (dias) {
            foraDoDia.push(
              `${client.client} (${client.city}${client.neighborhood ? ` — ${client.neighborhood}` : ""}): só dia(s) ${dias.join(", ")}`,
            );
          }
        }
        if (foraDoDia.length > 0) {
          triggerNotification(
            `❌ Fora das datas programadas:\n${foraDoDia.join("\n")}`,
            "error",
          );
          return;
        }
      }

      setLoading(true);
      let successCount = 0;
      let errorCount = 0;

      for (const client of selectedClientsData) {
        try {
          const clientData = await getClientDataForVisit(client.document);
          if (!clientData) {
            triggerNotification(
              `⚠️ Dados do cliente ${client.client} não encontrados`,
              "error",
            );
            errorCount++;
            continue;
          }

          // Usar data e hora específicas do cliente
          const clientSchedule = clientSchedules.get(client.document);
          const visitDate = clientSchedule?.date || selectedDate;
          const visitTime = clientSchedule?.time || selectedTime;

          // ========== VALIDAÇÃO: HORA VÁLIDA ==========
          if (!visitTime || visitTime.length !== 5) {
            triggerNotification(
              `⚠️ Horário inválido para ${client.client}: ${visitTime}`,
              "error",
            );
            errorCount++;
            continue;
          }

          const visitData: Omit<ScheduledVisit, "id" | "createdAt"> = {
            collectorId: effectiveCollectorId!,
            clientDocument: client.document,
            clientName: client.client,
            scheduledDate: visitDate,
            scheduledTime: visitTime,
            status: "agendada",
            notes: notes.trim(),
            clientAddress: clientData.address,
            clientNeighborhood: clientData.neighborhood,
            clientCity: clientData.city,
            totalPendingValue: clientData.totalPendingValue,
            overdueCount: clientData.overdueCount,
            scheduled_by_manager_id: collectorId ? user?.id : undefined,
          };

          await scheduleVisit(visitData);
          successCount++;

          // If a manager is scheduling, dispatch an event
          if (collectorId && user?.type === "manager") {
            window.dispatchEvent(
              new CustomEvent("visitScheduledByManager", {
                detail: {
                  collectorId: effectiveCollectorId,
                  clientName: client.client,
                },
              }),
            );
          }
        } catch (error) {
          console.error(`Erro ao agendar visita para ${client.client}:`, error);

          // ========== TRATAMENTO DE ERRO MELHORADO ==========
          let errorMessage = `Erro ao agendar visita para ${client.client}`;

          if (error instanceof Error) {
            if (error.message.includes("network")) {
              errorMessage += ": Problema de conexão. Verifique sua internet.";
            } else if (error.message.includes("unauthorized")) {
              errorMessage += ": Você não tem permissão para agendar visitas.";
            } else if (error.message.includes("conflict")) {
              errorMessage +=
                ": Conflito detectado. Esta visita pode já estar agendada.";
            } else {
              errorMessage += `: ${error.message}`;
            }
          }

          triggerNotification(errorMessage, "error");
          errorCount++;
        }
      }

      // Limpar seleções
      setSelectedClients(new Set());
      setClientSchedules(new Map());
      setNotes("");
      clearAllFilters();
      setCurrentPage(1);
      setClientsCurrentPage(1);

      // Mostrar resultado
      if (successCount > 0) {
        triggerNotification(
          `✅ ${successCount} visita${successCount !== 1 ? "s" : ""} agendada${successCount !== 1 ? "s" : ""} com sucesso!`,
          "success",
        );
        // Sem refreshData: scheduleVisit ja poe a visita nova no estado local
        // e agendar so grava em scheduled_visits (o unico trigger dela so
        // mexe em updated_at). Recarregar tudo baixava a carteira inteira
        // de novo (~59 MB para o gestor, item 65). Ver o reagendamento.
      }
      if (errorCount > 0) {
        triggerNotification(
          `⚠️ ${errorCount} visita${errorCount !== 1 ? "s" : ""} não pode${errorCount !== 1 ? "m" : ""} ser agendada${errorCount !== 1 ? "s" : ""}. Verifique os detalhes acima.`,
          "error",
        );
      }
    } catch (error) {
      console.error("Erro crítico ao agendar visitas:", error);

      let errorMessage = "❌ Erro ao agendar visitas";
      if (error instanceof Error) {
        errorMessage += `: ${error.message}`;
      }
      triggerNotification(errorMessage, "error");
    } finally {
      setLoading(false);
    }
  };

  const handleScheduleMultipleVisits = async () => {
    if (selectedClients.size === 0 || !effectiveCollectorId) {
      alert("Selecione pelo menos um cliente para agendar as visitas");
      return;
    }

    await proceedWithScheduling();
  };

  useEffect(() => {
    if (modalStep === "confirmation") {
      const dates = Array.from(clientSchedules.values()).map((s) => s.date);
      if (dates.length > 0) {
        const dateCounts = dates.reduce(
          (acc, date) => {
            if (date) acc[date] = (acc[date] || 0) + 1;
            return acc;
          },
          {} as Record<string, number>,
        );

        if (Object.keys(dateCounts).length > 0) {
          const mostFrequentDate = Object.keys(dateCounts).reduce((a, b) =>
            dateCounts[a] > dateCounts[b] ? a : b,
          );
          setGeneralScheduleDate(mostFrequentDate);
        } else {
          setGeneralScheduleDate(selectedDate);
        }
      } else {
        setGeneralScheduleDate(selectedDate);
      }
    }
  }, [modalStep, clientSchedules, selectedDate]);

  const handleGeneralDateChange = (newDate: string) => {
    setGeneralScheduleDate(newDate);

    if (!newDate) return;

    const newSchedules = new Map(clientSchedules);
    const newSundayVisits = new Set(sundayVisits);

    selectedClients.forEach((clientDoc) => {
      const currentSchedule = newSchedules.get(clientDoc) || {
        date: "",
        time: selectedTime,
      };
      newSchedules.set(clientDoc, { ...currentSchedule, date: newDate });

      const [year, month, day] = newDate.split("-").map(Number);
      const dateObj = new Date(year, month - 1, day);
      if (dateObj.getDay() === 0) {
        newSundayVisits.add(clientDoc);
      } else {
        newSundayVisits.delete(clientDoc);
      }
    });

    setClientSchedules(newSchedules);
    setSundayVisits(newSundayVisits);
  };

  const handleUpdateVisitStatus = async (
    visitId: string,
    newStatus: ScheduledVisit["status"],
    visitNotes?: string,
  ) => {
    try {
      await updateVisitStatus(visitId, newStatus, visitNotes);
      // Find the updated visit from the scheduledVisits state
      const updatedVisit = scheduledVisits.find((v) => v.id === visitId);
      if (updatedVisit) {
        triggerNotification(
          `Visita marcada como ${getStatusLabel(updatedVisit)}`,
          "success",
        );
      } else {
        triggerNotification(
          `Visita marcada como ${newStatus}`, // Fallback if visit not found
          "success",
        );
      }
      // Sem refreshData: updateVisitStatus ja atualiza a visita no estado
      // local e, quando o desfecho libera o cliente da carteira, tambem a
      // carteira (user_id/situacao) -- ver CollectionContext. Nada mais muda.
      // Recarregar tudo custava a carteira inteira de novo (item 65).
    } catch (error) {
      console.error("Erro ao atualizar status da visita:", error);
      alert("Erro ao atualizar status da visita");
    }
  };

  // Função para abrir modal de conclusão de visita
  const handleMarkAsCompleted = (visit: ScheduledVisit) => {
    setSelectedVisitForCompletion(visit);
    setShowCompletedModal(true);
    setCustomObservation("");
    setShowCustomObservationInput(false);
  };

  // Função para confirmar conclusão com observação
  const handleConfirmCompletion = async (selectedNote: string) => {
    if (!selectedVisitForCompletion) return;

    // Primeiro fechar o modal atual
    setShowCompletedModal(false);

    // Buscar o ClientGroup completo para garantir que todos os dados estão disponíveis para o modal
    const allClientGroups = getClientGroups();
    const clientGroup = allClientGroups.find(
      (cg) => cg.document === selectedVisitForCompletion.clientDocument,
    );

    if (!clientGroup) {
      alert("Erro: dados do cliente não encontrados.");
      setSelectedVisitForCompletion(null);
      return;
    }

    let shouldUpdateStatus = true; // Flag to control status update

    const outcome = exactVisitOutcome(selectedNote);

    // Abrir modal do cliente imediatamente
    if (outcome?.key === "pagou_tudo" || outcome?.key === "pagou_parcial") {
      setSelectedClientForModal(clientGroup); // Passar o objeto ClientGroup completo
      setShowClientModal(true);
    } else if (
      outcome?.key === "agendou_pagamento" ||
      outcome?.key === "ausente"
    ) {
      handleOpenRescheduleModal(selectedVisitForCompletion);
      shouldUpdateStatus = false; // Prevent immediate status update
    }

    // Atualizar status da visita em background (conditionally)
    if (shouldUpdateStatus) {
      const visitToComplete = selectedVisitForCompletion;
      setTimeout(async () => {
        try {
          await updateVisitStatus(
            visitToComplete.id,
            "realizada",
            selectedNote,
          );
          if (outcome?.releasesTo) {
            // Desfecho terminal: o cliente saiu da carteira. Avisa com o motivo
            // (a notificacao padrao de "visita realizada" nao deixaria claro
            // por que o cliente sumiu da lista) e recarrega para refletir.
            triggerNotification(
              `${clientGroup.client} saiu da sua carteira (${outcome.releasesTo}) e voltou para o gerente redistribuir.`,
              "success",
            );
            if (isOnline) await refreshData();
          } else {
            triggerNotification(
              `Visita marcada como ${getStatusLabel(visitToComplete)}`,
              "success",
            );
          }
        } catch (error) {
          console.error("Erro ao atualizar status da visita:", error);
          // Não mostrar alert para não interromper o fluxo do usuário
        }
      }, 100);
    }

    setSelectedVisitForCompletion(null);
    setCustomObservation("");
    setShowCustomObservationInput(false);
  };

  // Função para abrir modal de confirmação "Não Localizado"
  const handleMarkAsNotFound = (visit: ScheduledVisit) => {
    setSelectedVisitForNotFound(visit);
    setShowNotFoundConfirmModal(true);
  };

  // Função para confirmar que quer marcar como "Não Localizado"
  const handleConfirmNotFoundFirst = () => {
    setShowNotFoundConfirmModal(false);
    setCustomNotFoundObservation("");
    setShowCustomNotFoundObservationInput(false);
    setShowNotFoundObservationModal(true);
  };

  // Função para confirmar "Não Localizado" com observação
  const handleConfirmNotFound = async (selectedNote: string) => {
    if (selectedVisitForNotFound) {
      await handleUpdateVisitStatus(
        selectedVisitForNotFound.id,
        "nao_encontrado",
        selectedNote,
      );
      setShowNotFoundObservationModal(false);
      setSelectedVisitForNotFound(null);
      setCustomNotFoundObservation("");
      setShowCustomNotFoundObservationInput(false);
    }
  };

  // Função para quando cliente fez pagamento
  const handleClientMadePayment = async () => {
    setShowPaymentQuestionModal(false);
    if (selectedVisitForPayment) {
      // Buscar dados do cliente para abrir modal de pagamento
      const clientData = await getClientDataForVisit(
        selectedVisitForPayment.clientDocument,
      );
      if (clientData) {
        // Criar um ClientGroup mock para o modal de pagamento
        const clientGroup = {
          clientId: clientData.document,
          client: clientData.name,
          document: clientData.document,
          phone: clientData.phone,
          mobile: clientData.mobile,
          address: clientData.address,
          number: "",
          neighborhood: clientData.neighborhood,
          city: clientData.city,
          state: "",
          sales: [],
          totalValue: clientData.totalPendingValue,
          totalReceived: 0,
          pendingValue: clientData.totalPendingValue,
        };

        setSelectedClientForModal(clientGroup);
        setShowClientModal(true);
      }
    }
    setSelectedVisitForPayment(null);
  };

  // Função para quando cliente não fez pagamento
  const handleClientDidNotPay = () => {
    setShowPaymentQuestionModal(false);
    setSelectedVisitForPayment(null);
  };

  const getStatusLabel = (visit: ScheduledVisit) => {
    // Verificar se é uma visita reagendada (tem rescheduledTo)
    if (visit.rescheduledTo) {
      return `Reagendada (${visit.rescheduleCount || 0}x)`;
    }

    // Verificar se é uma visita reagendada
    if (visit.status === "agendada" && (visit.rescheduleCount || 0) > 0) {
      const count = visit.rescheduleCount || 0;
      return count > 1 ? `Reagendada (${count}x)` : "Reagendada";
    }

    switch (visit.status) {
      case "agendada":
        return visit.scheduled_by_manager_id ? "Agend. Gerente" : "Agendada";
      case "realizada":
        return "Realizada";
      case "cancelada":
        return "Cancelada";
      case "nao_encontrado":
        return "Não Localizado";
      case "cancelamento_solicitado":
        return "Cancelamento Solicitado";
      case "pending_sync":
        return "Pendente";
      case "reagendada":
        return "Reagendada";
      default:
        return visit.status;
    }
  };

  const getStatusColor = (visit: ScheduledVisit) => {
    // Verificar se é uma visita reagendada (tem rescheduledTo)
    if (visit.rescheduledTo) {
      return "bg-orange-100 text-orange-800";
    }

    // Verificar se é uma visita agendada pelo gerente
    if (visit.status === "agendada" && visit.scheduled_by_manager_id) {
      return "bg-yellow-100 text-yellow-800";
    }

    // Verificar se é uma visita reagendada
    if (visit.status === "agendada" && (visit.rescheduleCount || 0) > 0) {
      return "bg-purple-100 text-purple-800";
    }

    switch (visit.status) {
      case "agendada":
        return "bg-blue-100 text-blue-800";
      case "realizada":
        return "bg-green-100 text-green-800";
      case "cancelada":
        return "bg-red-100 text-red-800";
      case "nao_encontrado":
        return "bg-orange-100 text-orange-800";
      case "cancelamento_solicitado":
        return "bg-yellow-100 text-yellow-800 border border-yellow-300";
      case "pending_sync":
        return "bg-gray-100 text-gray-800 border border-gray-300";
      case "reagendada":
        return "bg-orange-100 text-orange-800";
      default:
        return "bg-gray-100 text-gray-800";
    }
  };

  const triggerNotification = (
    message: string,
    type: "success" | "error" | "info" = "success",
  ) => {
    setNotificationMessage(message);
    setNotificationType(type);
    setShowNotification(true);

    // Automatically hide after 5 seconds
    setTimeout(() => {
      setShowNotification(false);
      setNotificationMessage("");
    }, 5000);
  };

  const formatSafeDate = (dateString: string) => {
    try {
      let date: Date;

      if (dateString.includes("-")) {
        // Format YYYY-MM-DD
        const [year, month, day] = dateString.split("-");
        date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      } else if (dateString.includes("/")) {
        // Format DD/MM/YYYY (Brazilian format)
        const [day, month, year] = dateString.split("/");
        date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      } else {
        // Try to parse as is
        date = new Date(dateString);
      }

      // Validate that the date is valid
      if (isNaN(date.getTime())) {
        return dateString;
      }

      return date.toLocaleDateString("pt-BR");
    } catch {
      return dateString;
    }
  };

  const formatSafeDateTime = (dateString: string, timeString?: string) => {
    try {
      let date: Date;

      if (dateString.includes("-")) {
        // Format YYYY-MM-DD
        const [year, month, day] = dateString.split("-");
        date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      } else if (dateString.includes("/")) {
        // Format DD/MM/YYYY (Brazilian format)
        const [day, month, year] = dateString.split("/");
        date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      } else {
        // Try to parse as is
        date = new Date(dateString);
      }

      // Validate that the date is valid
      if (isNaN(date.getTime())) {
        return `${dateString} às ${timeString || "00:00"}`;
      }

      const dateFormatted = date.toLocaleDateString("pt-BR");
      return `${dateFormatted} às ${timeString || "00:00"}`;
    } catch {
      return `${dateString} às ${timeString || "00:00"}`;
    }
  };

  const handleRequestCancellation = (visit: ScheduledVisit) => {
    setSelectedVisitForCancellation(visit);
    setShowCancellationModal(true);
  };

  const handleConfirmCancellation = async () => {
    if (!selectedVisitForCancellation || !cancellationReason.trim()) {
      alert("Por favor, informe o motivo do cancelamento");
      return;
    }

    try {
      await requestVisitCancellation(
        selectedVisitForCancellation.id,
        cancellationReason.trim(),
      );

      // Disparar evento para notificar outros componentes
      window.dispatchEvent(
        new CustomEvent("visitCancellationRequested", {
          detail: {
            visitId: selectedVisitForCancellation.id,
            clientName: selectedVisitForCancellation.clientName,
            collectorId: selectedVisitForCancellation.collectorId,
            reason: cancellationReason.trim(),
          },
        }),
      );

      setShowCancellationModal(false);
      setSelectedVisitForCancellation(null);
      setCancellationReason("");
      triggerNotification(
        "Solicitação de cancelamento enviada para aprovação",
        "info", // Changed to 'info' as it's a request, not a final success
      );
    } catch (error) {
      console.error("Erro ao solicitar cancelamento:", error);
      alert("Erro ao solicitar cancelamento. Tente novamente.");
    }
  };

  const handleCloseCancellationModal = () => {
    setShowCancellationModal(false);
    setSelectedVisitForCancellation(null);
    setCancellationReason("");
  };

  const handleOpenRescheduleModal = async (visit: ScheduledVisit) => {
    setSelectedVisitForReschedule(visit);

    // Buscar dados do cliente para obter cidade e bairro
    const clientData = await getClientDataForVisit(visit.clientDocument);
    setRescheduleClientData(clientData);

    let suggestedDate = getLocalDate();

    // Verificar se existe data permitida configurada para esta cidade
    if (clientData) {
      const allowedDate = getNextAllowedVisitDate(
        clientData.city,
        clientData.neighborhood,
        allowedVisitDates,
        visit.collectorId,
      );

      if (allowedDate) {
        suggestedDate = allowedDate;
      }
    }

    setRescheduleDate(suggestedDate);

    // Para visitas de hoje, usar hora atual + 1 hora; para outras visitas, manter o horário original
    const isToday = visit.scheduledDate === getLocalDate();
    setRescheduleTime(
      isToday ? getDefaultTime() : visit.scheduledTime || "09:00",
    );

    setShowRescheduleModal(true);
  };

  const handleCloseRescheduleModal = () => {
    if (isRescheduling) return;
    setShowRescheduleModal(false);
    setSelectedVisitForReschedule(null);
    setRescheduleDate("");
    setRescheduleTime("");
    setRescheduleReason("");
    setIsRescheduling(false);
  };

  // Quantas vezes ESTA cobrança já foi empurrada antes (cadeia para trás).
  // Alimenta o aviso de reincidência do modal.
  const rescheduleWarningCount = selectedVisitForReschedule
    ? countPriorReschedules(selectedVisitForReschedule, scheduledVisits)
    : 0;

  // Item 83 (config/reincidencia.ts; gestor isento): ate 60 dias do
  // agendamento e, depois da 3a remarcacao seguida, pedido ao gestor. O
  // banco aplica o mesmo (reagendar_visita); aqui e para o cobrador ver antes.
  const isentoReincidencia = isentoDaReincidencia(user?.type);
  const remarcacoesFeitas = selectedVisitForReschedule
    ? Math.max(
        selectedVisitForReschedule.rescheduleCount ?? 0,
        rescheduleWarningCount,
      )
    : 0;
  const remarcaPorLimite =
    !isentoReincidencia && precisaAutorizacaoRemarcacao(remarcacoesFeitas);
  // Datas Programadas (trava ligada): cidade/bairro gravados na visita, os
  // mesmos que o banco usa em reagendar_visita; cai no cadastro do cliente
  // se a visita não tiver.
  const cidadeRemarcacao =
    selectedVisitForReschedule?.clientCity || rescheduleClientData?.city;
  const bairroRemarcacao = selectedVisitForReschedule?.clientCity
    ? selectedVisitForReschedule.clientNeighborhood
    : rescheduleClientData?.neighborhood;
  const diasProgramadosRemarcacao =
    aplicaTravaDias && selectedVisitForReschedule && rescheduleDate
      ? diasProgramadosSeForaDoDia(
          rescheduleDate,
          cidadeRemarcacao,
          bairroRemarcacao,
          allowedVisitDates,
          selectedVisitForReschedule.collectorId,
        )
      : null;
  const remarcaForaDoDia = !!diasProgramadosRemarcacao;
  const remarcaVaiAoGestor = remarcaPorLimite || remarcaForaDoDia;
  const maxDataRemarcacao =
    selectedVisitForReschedule && !isentoReincidencia
      ? dataMaxRemarcacao(selectedVisitForReschedule.scheduledDate)
      : undefined;

  const handleConfirmReschedule = async () => {
    if (isRescheduling) return;
    if (!selectedVisitForReschedule || !rescheduleDate || !rescheduleTime) {
      alert("Por favor, selecione uma nova data e horário");
      return;
    }
    if (!rescheduleReason) {
      alert("Por favor, selecione o motivo do reagendamento");
      return;
    }

    // Validar se a data não está no passado
    const today = getLocalDate();
    if (rescheduleDate < today) {
      setDateValidationMessage(
        "Não é possível agendar visitas para datas passadas",
      );
      setShowDateValidationModal(true);
      return;
    }
    if (maxDataRemarcacao && rescheduleDate > maxDataRemarcacao) {
      setDateValidationMessage(
        `A nova data pode ir até ${maxDataRemarcacao.split("-").reverse().join("/")} (60 dias a partir do agendamento).`,
      );
      setShowDateValidationModal(true);
      return;
    }

    setIsRescheduling(true);
    try {
      if (remarcaVaiAoGestor) {
        const notas = buildRescheduleNotes(
          selectedVisitForReschedule,
          rescheduleDate,
          rescheduleTime,
          rescheduleReason,
        );
        await pedirAutorizacaoRemarcacao({
          visitId: selectedVisitForReschedule.id,
          novaData: rescheduleDate,
          novoHorario: rescheduleTime,
          motivoChave: rescheduleReason,
          notasOriginal: notas.original,
          notasNova: notas.nova,
        });
        triggerNotification(
          "Pedido de remarcação enviado ao gestor. A visita atual continua até ele decidir.",
          "success",
        );
        handleCloseRescheduleModal();
        return;
      }

      await rescheduleVisit(
        selectedVisitForReschedule.id,
        rescheduleDate,
        rescheduleTime,
        rescheduleReason,
      );

      triggerNotification("Visita reagendada com sucesso!", "success");
      handleCloseRescheduleModal();

      // Sem refreshData aqui: rescheduleVisit (CollectionContext) ja
      // atualiza scheduledVisits no estado local a partir da linha real
      // devolvida pela RPC reagendar_visita, e reagendar so toca na tabela
      // scheduled_visits - nao ha nada em collections/users/payments/metas
      // que possa ter mudado. O catch-all (fetch de tudo de novo, tela
      // "Atualizando dados...") so deixava a UI parecendo um F5 sem motivo.
    } catch (error) {
      console.error("Erro ao reagendar visita:", error);
      alert(
        error instanceof Error
          ? error.message
          : "Erro ao reagendar visita. Tente novamente.",
      );
    } finally {
      setIsRescheduling(false);
    }
  };

  const handleOpenClientModal = async (visit: ScheduledVisit) => {
    // Busca o ClientGroup completo para garantir que todos os dados (incluindo apelido, vendas, etc.)
    // estejam disponíveis para o ClientDetailModal.
    const allClientGroups = getClientGroups(); // Busca todos os grupos de clientes, sem filtro.
    const clientGroup = allClientGroups.find(
      (cg) => cg.document === visit.clientDocument,
    );

    if (clientGroup) {
      setSelectedClientForModal(clientGroup);
      setShowClientModal(true);
    } else {
      // Fallback para o método antigo caso o grupo completo não seja encontrado.
      // Isso evita que o modal quebre completamente, embora possa mostrar dados incompletos.
      console.warn(
        "ClientGroup completo não encontrado para o documento:",
        visit.clientDocument,
        ". Usando fallback getClientDataForVisit().",
      );
      const partialData = await getClientDataForVisit(visit.clientDocument);
      if (partialData) {
        setSelectedClientForModal(partialData);
        setShowClientModal(true);
      }
    }
  };

  const handleCloseClientModal = async (acordoMexeu?: boolean) => {
    setShowClientModal(false);
    setSelectedClientForModal(null);

    // So acordo (criar/cancelar) muda parcelas sem recarregar sozinho; o
    // resto da ficha (Atender, pagamento, estorno) ja se atualiza. Recarregar
    // a cada fechamento baixava a carteira inteira de novo (item 65).
    if (!acordoMexeu) return;
    try {
      await refreshData();
    } catch (error) {
      console.error("Erro ao atualizar dados:", error);
    }
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      const allClientDocuments = new Set(
        availableClients.map((client) => client.document),
      );

      const newSundayVisits = new Set<string>();

      // Criar schedules com datas permitidas quando disponíveis
      const allClientSchedules = new Map(
        availableClients.map((client) => {
          // Verificar se existe data permitida configurada
          const allowedDate = getNextAllowedVisitDate(
            client.city,
            client.neighborhood,
            allowedVisitDates,
            effectiveCollectorId,
          );

          const scheduledDate = allowedDate || selectedDate;

          // Verificar se cai em domingo
          if (allowedDate) {
            // Parsear data corretamente para evitar problemas de timezone
            const [year, month, day] = allowedDate.split("-").map(Number);
            const date = new Date(year, month - 1, day);
            const dayOfWeek = date.getDay(); // 0 = Domingo, 1 = Segunda, ..., 6 = Sábado

            if (dayOfWeek === 0) {
              newSundayVisits.add(client.document);
            }
          }

          return [client.document, { date: scheduledDate, time: selectedTime }];
        }),
      );

      setSelectedClients(allClientDocuments);
      setClientSchedules(allClientSchedules);
      setSundayVisits(newSundayVisits);
    } else {
      setSelectedClients(new Set());
      setClientSchedules(new Map());
      setSundayVisits(new Set());
    }
    setIsAllSelected(checked);
  };

  const handleToggleClientSelection = (clientDocument: string) => {
    const newSelection = new Set(selectedClients);
    const newSchedules = new Map(clientSchedules);
    const newSundayVisits = new Set(sundayVisits);

    if (newSelection.has(clientDocument)) {
      newSelection.delete(clientDocument);
      newSchedules.delete(clientDocument);
      newSundayVisits.delete(clientDocument);
    } else {
      newSelection.add(clientDocument);

      // Buscar dados do cliente para obter cidade e bairro
      const clientData = getClientGroups(effectiveCollectorId!).find(
        (c) => c.document === clientDocument,
      );

      let scheduledDate = selectedCalendarDate
        ? todayLocalStr(selectedCalendarDate)
        : selectedDate;

      // Verificar se existe data permitida configurada para esta cidade/bairro
      if (clientData) {
        const allowedDate = getNextAllowedVisitDate(
          clientData.city,
          clientData.neighborhood,
          allowedVisitDates,
          effectiveCollectorId,
        );

        if (allowedDate) {
          scheduledDate = allowedDate;

          // Verificar se a data cai em um domingo
          // Parsear data corretamente para evitar problemas de timezone
          const [year, month, day] = allowedDate.split("-").map(Number);
          const date = new Date(year, month - 1, day);
          const dayOfWeek = date.getDay(); // 0 = Domingo, 1 = Segunda, ..., 6 = Sábado

          if (dayOfWeek === 0) {
            newSundayVisits.add(clientDocument);
          }
        }
      }

      // Inicializar com data (permitida ou padrão) e hora padrão
      newSchedules.set(clientDocument, {
        date: scheduledDate,
        time: selectedTime,
      });
    }

    setSelectedClients(newSelection);
    setClientSchedules(newSchedules);
    setSundayVisits(newSundayVisits);

    // Update isAllSelected based on the new selection
    setIsAllSelected(newSelection.size === availableClients.length);
  };

  const getSelectedClientsData = () => {
    if (!effectiveCollectorId) return [];

    const allClients = getClientGroups(effectiveCollectorId);
    return allClients.filter((client) => selectedClients.has(client.document));
  };

  const updateClientSchedule = (
    clientDocument: string,
    field: "date" | "time",
    value: string,
  ) => {
    const newSchedules = new Map(clientSchedules);
    const currentSchedule = newSchedules.get(clientDocument) || {
      date: selectedDate,
      time: selectedTime,
    };

    newSchedules.set(clientDocument, {
      ...currentSchedule,
      [field]: value,
    });

    setClientSchedules(newSchedules);

    // Se o campo alterado foi a data, recalcular se é domingo
    if (field === "date") {
      const newSundayVisits = new Set(sundayVisits);

      // Parsear data corretamente para evitar problemas de timezone
      const [year, month, day] = value.split("-").map(Number);
      const date = new Date(year, month - 1, day); // Month é 0-indexed
      const dayOfWeek = date.getDay(); // 0 = Domingo, 1 = Segunda, ..., 6 = Sábado

      if (dayOfWeek === 0) {
        // É domingo - adicionar ao set e mostrar notificação
        newSundayVisits.add(clientDocument);

        // Buscar nome do cliente
        const clientData = getClientGroups(effectiveCollectorId!).find(
          (c) => c.document === clientDocument,
        );

        // Mostrar notificação
        triggerNotification(
          `⚠️ Atenção: Visita de ${clientData?.client || "cliente"} agendada para DOMINGO (${formatSafeDate(value)})`,
          "info",
        );
      } else {
        // Não é domingo - remover do set
        newSundayVisits.delete(clientDocument);
      }

      setSundayVisits(newSundayVisits);
    }
  };

  const getClientStatus = (client: any) => {
    // Check days without visit based on last visit
    const clientVisits = scheduledVisits
      .filter(
        (visit) =>
          visit.clientDocument === client.document &&
          (visit.status === "realizada" || visit.status === "nao_encontrado"),
      )
      .sort((a, b) => {
        const dateA = a.dataVisitaRealizada || a.createdAt;
        const dateB = b.dataVisitaRealizada || b.createdAt;
        return new Date(dateB).getTime() - new Date(dateA).getTime();
      });

    const today = new Date();
    const daysSinceLastVisit = calculateDaysSinceLastVisit(
      clientVisits.length > 0
        ? clientVisits[0].dataVisitaRealizada || clientVisits[0].createdAt
        : "",
      today,
    );

    // Determine status based on days without visit
    if (daysSinceLastVisit === 999) {
      return {
        type: "never-visited",
        label: "Nunca",
        color: "bg-red-100 text-red-800 border-red-200",
        days: "Nunca",
      };
    }
    if (daysSinceLastVisit >= 120) {
      return {
        type: "critical",
        label: "120+ dias",
        color: "bg-red-100 text-red-800 border-red-200",
        days: `${daysSinceLastVisit} dias`,
      };
    }
    if (daysSinceLastVisit >= 90) {
      return {
        type: "high",
        label: "90+ dias",
        color: "bg-orange-100 text-orange-800 border-orange-200",
        days: `${daysSinceLastVisit} dias`,
      };
    }
    if (daysSinceLastVisit >= 60) {
      return {
        type: "medium",
        label: "60+ dias",
        color: "bg-yellow-100 text-yellow-800 border-yellow-200",
        days: `${daysSinceLastVisit} dias`,
      };
    }
    if (daysSinceLastVisit >= 30) {
      return {
        type: "low",
        label: "30+ dias",
        color: "bg-blue-100 text-blue-800 border-blue-200",
        days: `${daysSinceLastVisit} dias`,
      };
    }
    return {
      type: "recent",
      label: "Recente",
      color: "bg-green-100 text-green-800 border-green-200",
      days: daysSinceLastVisit === 0 ? "Hoje" : `${daysSinceLastVisit} dias`,
    };
  };

  const Notification: React.FC<{
    message: string;
    type: "success" | "error" | "info";
    show: boolean;
  }> = ({ message, type, show }) => {
    if (!show) return null;

    const bgColor = {
      success: "bg-green-500",
      error: "bg-red-500",
      info: "bg-blue-500",
    }[type];

    const Icon = {
      success: CheckCircle,
      error: AlertTriangle,
      info: Info,
    }[type];

    return createPortal(
      <div
        className={`fixed top-4 right-4 ${bgColor} text-white px-4 py-2 rounded-2xl shadow-lg z-50 flex items-center transition-all duration-300 transform ${
          show ? "translate-x-0 opacity-100" : "translate-x-full opacity-0"
        }`}
      >
        {Icon && <Icon className="h-5 w-5 mr-2" />}
        {message}
      </div>,
      document.body,
    );
  };

  return (
    <>
      <div className="rounded-2xl">
        {/* Filtro e Listagem */}
        <div className="p-0 lg:p-0">
          <div className="space-y-6">
            {/* Calendário de Visitas */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
              <div className="relative p-2 sm:p-4 bg-gray-50 border-b">
                {onClose && (
                  <div className="flex justify-end">
                    <button
                      onClick={onClose}
                      className="p-2 text-gray-500 hover:text-gray-800 hover:bg-gray-200 rounded-full transition-colors"
                      title="Fechar"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                )}
              </div>
              <div className="p-2 sm:p-4">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex-1">
                    <h3 className="text-lg font-semibold text-gray-900 flex items-center">
                      <Calendar className="h-5 w-5 mr-2 text-blue-600" />
                      <div>
                        <span>Agendando</span>
                        {collectorName && (
                          <span className="block text-xs font-normal text-blue-500 -mt-1">
                            para {collectorName}
                          </span>
                        )}
                      </div>
                    </h3>
                  </div>
                  {overdueVisits.length > 0 && (
                    <button
                      onClick={() => setShowOverdueNotificationModal(true)}
                      className="mr-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-600 text-white text-xs sm:text-sm font-semibold hover:bg-red-700 transition-colors"
                      title="Ver e reagendar as visitas atrasadas"
                    >
                      <AlertTriangle className="h-4 w-4" />
                      <span className="hidden sm:inline">Atrasadas</span>
                      <span>{overdueVisits.length}</span>
                    </button>
                  )}
                  <div className="flex items-center">
                    <button
                      onClick={() => navigateMonth("prev")}
                      className="p-2 hover:bg-gray-100 rounded-full transition-colors"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <span className="text-sm font-medium min-w-[110px] text-center">
                      <span className="hidden sm:inline">
                        {monthNames[currentMonth.getMonth()]}
                      </span>
                      <span className="sm:hidden">
                        {monthNamesAbbr[currentMonth.getMonth()]}
                      </span>{" "}
                      {currentMonth.getFullYear()}
                    </span>
                    <button
                      onClick={() => navigateMonth("next")}
                      className="p-2 hover:bg-gray-100 rounded-full transition-colors"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </div>
                </div>

                {/* Busca de agendados (todas as datas) */}
                <div className="relative mb-4">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input
                    type="text"
                    value={visitSearch}
                    onChange={(e) => setVisitSearch(e.target.value)}
                    placeholder="Buscar agendado por nome, apelido, documento ou endereço..."
                    className="w-full pl-9 pr-9 py-2.5 text-sm border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                  {visitSearch && (
                    <button
                      onClick={() => setVisitSearch("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700 rounded-full"
                      title="Limpar busca"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}

                  {visitSearch.trim().length >= 2 && (
                    <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-80 overflow-y-auto">
                      {visitSearchResults.length === 0 ? (
                        <p className="px-4 py-3 text-sm text-gray-500">
                          Nenhum agendamento encontrado para "{visitSearch}".
                        </p>
                      ) : (
                        visitSearchResults.slice(0, 30).map((visit) => {
                          const [y, m, d] = visit.scheduledDate.split("-");
                          const isPending = isVisitOpen(visit);
                          const isLate = isVisitOverdue(visit);
                          const apelido = clientDataCache.get(
                            visit.clientDocument,
                          )?.apelido;
                          return (
                            <button
                              key={visit.id}
                              onClick={() => goToSearchedVisit(visit)}
                              className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-blue-50 border-b border-gray-100 last:border-b-0"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-gray-800 truncate">
                                  {visit.clientName}
                                  {apelido && (
                                    <span className="font-normal text-gray-500">
                                      {" "}
                                      ({apelido})
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-gray-500 truncate">
                                  {[visit.clientAddress, visit.clientCity]
                                    .filter(Boolean)
                                    .join(" - ")}
                                </p>
                              </div>
                              <div className="flex flex-col items-end shrink-0">
                                <span className="text-sm font-bold text-blue-700">
                                  {d}/{m}/{y}
                                </span>
                                <span
                                  className={`text-[11px] font-medium ${
                                    isLate
                                      ? "text-red-600"
                                      : isPending
                                        ? "text-yellow-700"
                                        : "text-green-700"
                                  }`}
                                >
                                  {isLate
                                    ? "Atrasada"
                                    : visitStatusLabel(visit.status)}
                                </span>
                              </div>
                            </button>
                          );
                        })
                      )}
                      {visitSearchResults.length > 30 && (
                        <p className="px-4 py-2 text-xs text-gray-500 bg-gray-50">
                          Mostrando 30 de {visitSearchResults.length}. Refine a
                          busca.
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Grade do Calendário */}
                <div className="grid grid-cols-7 gap-2 sm:gap-2 md:gap-3">
                  {/* Cabeçalho dos dias da semana */}
                  {weekDays.map((day) => (
                    <div
                      key={day}
                      className="flex items-center justify-center text-xs font-medium text-gray-500 pb-2"
                    >
                      {day}
                    </div>
                  ))}

                  {/* Dias do mês */}
                  {(() => {
                    const { daysInMonth, startingDayOfWeek } =
                      getDaysInMonth(currentMonth);
                    const days = [];
                    const today = new Date();
                    today.setHours(0, 0, 0, 0);

                    // Dias vazios no início
                    for (let i = 0; i < startingDayOfWeek; i++) {
                      days.push(
                        <div key={`empty-${i}`} className="h-10 sm:h-12" />,
                      );
                    }

                    // Dias do mês
                    for (let day = 1; day <= daysInMonth; day++) {
                      const date = new Date(
                        currentMonth.getFullYear(),
                        currentMonth.getMonth(),
                        day,
                      );
                      const visitsForDay = getVisitsForDate(date);
                      const isToday =
                        date.toDateString() === today.toDateString();
                      const isSelected =
                        selectedCalendarDate?.toDateString() ===
                        date.toDateString();
                      const isPast = date < today;
                      const hasVisits = visitsForDay.length > 0;

                      const getVisitStatusForDay = (
                        visits: ScheduledVisit[],
                      ) => {
                        if (visits.length === 0) return "";

                        // Regra unica em config/visitStatus. A versao
                        // anterior usava a data UTC e pintava o dia de hoje
                        // de vermelho a partir das 21h.
                        if (!visits.some((v) => isVisitOpen(v))) {
                          return "bg-green-500"; // Verde: Todas as visitas concluídas ou finalizadas
                        }

                        if (visits.some((v) => isVisitOverdue(v))) {
                          return "bg-red-500"; // Vermelho: Há visitas pendentes e atrasadas
                        }

                        return "bg-yellow-500"; // Amarelo: Há visitas pendentes, mas não atrasadas
                      };

                      const dotColor = getVisitStatusForDay(visitsForDay);

                      days.push(
                        <button
                          key={day}
                          onClick={() => selectDate(date)}
                          className={`
                          h-10 sm:h-12 md:h-16 rounded-lg flex flex-col items-center justify-center
                          relative transition-all duration-200 transform hover:scale-105
                          ${
                            isSelected
                              ? "bg-blue-600 text-white shadow-lg"
                              : isToday
                                ? "bg-blue-100 text-blue-800 font-bold"
                                : isPast
                                  ? "bg-gray-50 text-gray-400"
                                  : "hover:bg-gray-100 text-gray-700"
                          }
                          ${hasVisits ? "ring-2 ring-blue-400 ring-offset-1" : ""}
                        `}
                        >
                          <span className="text-sm font-medium">{day}</span>
                          {dotColor && (
                            <div className="absolute bottom-1">
                              <div
                                className={`w-2 h-2 rounded-full ${
                                  isSelected ? "bg-white" : dotColor
                                }`}
                              />
                            </div>
                          )}
                        </button>,
                      );
                    }

                    return days;
                  })()}
                </div>

                {/* Legenda */}
                <div className="mt-4 flex flex-wrap items-center justify-center gap-x-2 sm:gap-x-4 gap-y-1 sm:gap-y-2 text-xs text-gray-600">
                  <div className="flex items-center">
                    <div className="w-3 h-3 bg-green-500 rounded-full mr-1.5" />
                    <span>Concluídas</span>
                  </div>
                  <div className="flex items-center">
                    <div className="w-3 h-3 bg-red-500 rounded-full mr-1.5" />
                    <span>Atrasadas</span>
                  </div>
                  <div className="flex items-center">
                    <div className="w-3 h-3 bg-yellow-500 rounded-full mr-1.5" />
                    <span>Pendentes</span>
                  </div>
                  <div className="flex items-center">
                    <div className="w-3 h-3 bg-blue-100 rounded-full mr-1.5" />
                    <span>Hoje</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Visitas do dia selecionado */}
            {selectedCalendarDate ? (
              <div>
                <div className="relative bg-gradient-to-r from-blue-50/80 via-white to-blue-50/80 rounded-xl border border-blue-100/60 p-4 mb-6 shadow-sm backdrop-blur-sm">
                  <div className="absolute inset-0 bg-gradient-to-r from-blue-600/5 to-transparent rounded-xl"></div>
                  <div className="relative flex flex-col sm:flex-row sm:items-center justify-between space-y-3 sm:space-y-0">
                    <div className="flex items-center justify-between w-full">
                      <div className="flex items-center space-x-3">
                        <div>
                          <h3 className="text-lg font-bold text-gray-900 leading-tight">
                            {selectedCalendarDate.toLocaleDateString("pt-BR")}
                          </h3>
                          <p className="text-sm text-gray-600 font-medium">
                            {activeVisitsCity !== null &&
                              `${selectedDateVisits.length} de `}
                            {allSelectedDateVisits.length}{" "}
                            {allSelectedDateVisits.length === 1
                              ? "visita agendada"
                              : "visitas agendadas"}
                          </p>
                        </div>
                      </div>

                      {/* Busca e Filtros */}
                      {allSelectedDateVisits.length > 1 && (
                        <div className="bg-white/70 backdrop-blur-sm rounded-lg border border-white/50 px-3 py-2 shadow-sm">
                          {/* Botões de Ordenação com Ícones */}
                          <div className="flex items-center gap-2 justify-center">
                            <button
                              onClick={() => {
                                setVisitsSortBy("local");
                                setVisitsSortOrder("asc");
                                setCurrentPage(1);
                              }}
                              className={`flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium transition-all duration-200 ${
                                visitsSortBy === "local"
                                  ? "bg-blue-600 text-white"
                                  : "text-gray-500 hover:text-gray-700 hover:bg-gray-50"
                              }`}
                              title="Organizar por Cidade, Bairro e Endereço"
                              aria-label="Organizar por Cidade, Bairro e Endereço"
                              aria-pressed={visitsSortBy === "local"}
                            >
                              <Home className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => {
                                setVisitsSortBy("name");
                                setVisitsSortOrder(
                                  visitsSortBy === "name" &&
                                    visitsSortOrder === "asc"
                                    ? "desc"
                                    : "asc",
                                );
                              }}
                              className={`flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium transition-all duration-200 ${
                                visitsSortBy === "name"
                                  ? "bg-blue-600 text-white"
                                  : "text-gray-500 hover:text-gray-700 hover:bg-gray-50"
                              }`}
                              title="Ordenar por Nome"
                            >
                              <User className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => {
                                setVisitsSortBy("value");
                                setVisitsSortOrder(
                                  visitsSortBy === "value" &&
                                    visitsSortOrder === "asc"
                                    ? "desc"
                                    : "asc",
                                );
                              }}
                              className={`flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium transition-all duration-200 ${
                                visitsSortBy === "value"
                                  ? "bg-blue-600 text-white"
                                  : "text-gray-500 hover:text-gray-700 hover:bg-gray-50"
                              }`}
                              title="Ordenar por Valor"
                            >
                              <DollarSign className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Clientes por cidade: toca para ver só a cidade, toca de
                    novo para voltar a todas */}
                {selectedDateCities.length > 0 && (
                  <div
                    className="flex flex-wrap gap-2 mb-4"
                    role="group"
                    aria-label="Filtrar por cidade"
                  >
                    {selectedDateCities.map((c) => {
                      const ativa = c.chave === activeVisitsCity;
                      return (
                        <button
                          key={c.chave}
                          onClick={() => {
                            setVisitsCity(ativa ? null : c.chave);
                            setCurrentPage(1);
                          }}
                          aria-pressed={ativa}
                          title={
                            ativa
                              ? "Mostrar todas as cidades"
                              : `Ver só ${c.nome}`
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full border text-sm transition-colors ${
                            ativa
                              ? "bg-blue-600 border-blue-600 text-white"
                              : "bg-white border-gray-300 text-gray-700 hover:bg-gray-50"
                          }`}
                        >
                          <span className="font-bold">{c.clientes}</span>
                          <span aria-hidden="true">·</span>
                          <span>{c.nome}</span>
                          {ativa && <X className="h-4 w-4" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Paginação Minimalista */}
                {selectedDateVisits.length > visitsPerPage && (
                  <div className="flex items-center justify-center mt-6 mb-4 border-blue-300 bg-blue-50 rounded-2xl shadow-sm w-fit mx-auto">
                    <button
                      onClick={() =>
                        setCurrentPage(Math.max(1, currentPage - 1))
                      }
                      disabled={currentPage === 1}
                      className="p-2 text-gray-500 rounded-full hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <span className="text-sm font-medium text-gray-700 mx-4">
                      Página {currentPage} de {totalSelectedDatePages}
                    </span>
                    <button
                      onClick={() =>
                        setCurrentPage(
                          Math.min(totalSelectedDatePages, currentPage + 1),
                        )
                      }
                      disabled={currentPage === totalSelectedDatePages}
                      className="p-2 text-gray-500 rounded-full hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </div>
                )}

                {selectedDateVisits.length === 0 ? (
                  <div className="bg-blue-50 border border-blue-200 rounded-2xl p-6 text-center">
                    <Calendar className="h-8 w-8 text-blue-400 mx-auto mb-2" />
                    <p className="text-blue-600 font-medium">
                      Nenhuma visita agendada para{" "}
                      {selectedCalendarDate.toLocaleDateString("pt-BR")}.
                    </p>
                    <p className="text-blue-500 text-sm">
                      Que tal agendar uma nova visita?
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {isLoadingClients && (
                      <div className="flex justify-center items-center py-4">
                        <div className="animate-spin h-6 w-6 border-2 border-blue-600 border-t-transparent rounded-full"></div>
                        <span className="ml-2 text-sm text-gray-600">
                          Carregando detalhes...
                        </span>
                      </div>
                    )}
                    {paginatedSelectedDateVisits.map((visit) => {
                      // Obter dados do cliente do cache
                      const clientData = clientDataCache.get(
                        visit.clientDocument,
                      );
                      const displayApelido = clientData?.apelido;
                      const displayComplemento = clientData?.complemento;
                      const addressUpdateDays = clientData?.addressUpdateDays;

                      return (
                        <div
                          key={visit.id}
                          id={`visit-card-${visit.id}`}
                          className={`bg-white rounded-2xl shadow-sm border overflow-hidden transition-shadow ${
                            visit.isOverdue
                              ? "border-red-300 bg-red-50"
                              : "border-gray-200"
                          } ${
                            highlightedVisitId === visit.id
                              ? "ring-4 ring-blue-400"
                              : ""
                          }`}
                        >
                          {/* Card Header */}
                          <div className="px-5 py-4 border-b border-gray-100">
                            {/* Badge Novo - Mobile (seu próprio espaço) */}
                            {(() => {
                              // Verifica se o clientData tem created_at e se é "novo" (menos de 30 dias)
                              if (clientData?.created_at) {
                                const createdAt = new Date(
                                  clientData.created_at,
                                );
                                const now = new Date();
                                const diffDays = Math.floor(
                                  (now.getTime() - createdAt.getTime()) /
                                    (1000 * 60 * 60 * 24),
                                );
                                if (diffDays <= 30) {
                                  return (
                                    <div className="flex justify-center mb-2 sm:hidden">
                                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200 tracking-wide align-middle">
                                        Novo
                                      </span>
                                    </div>
                                  );
                                }
                              }
                              return null;
                            })()}
                            <div className="flex gap-x-2 gap-y-2 mb-2 justify-between items-start">
                              <div className="flex-1 min-w-0">
                                <div className="flex flex-col sm:flex-row sm:items-center sm:flex-wrap gap-1 sm:gap-2">
                                  <button
                                    onClick={() => handleOpenClientModal(visit)}
                                    className="text-base font-bold text-gray-800 hover:text-blue-600 hover:underline text-left truncate"
                                  >
                                    {visit.clientName}
                                  </button>
                                  {/* Badge Novo - Desktop (ao lado) */}
                                  {(() => {
                                    // Verifica se o clientData tem created_at e se é "novo" (menos de 30 dias)
                                    if (clientData?.created_at) {
                                      const createdAt = new Date(
                                        clientData.created_at,
                                      );
                                      const now = new Date();
                                      const diffDays = Math.floor(
                                        (now.getTime() - createdAt.getTime()) /
                                          (1000 * 60 * 60 * 24),
                                      );
                                      if (diffDays <= 30) {
                                        return (
                                          <span className="hidden sm:inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200 tracking-wide align-middle">
                                            Novo
                                          </span>
                                        );
                                      }
                                    }
                                    return null;
                                  })()}
                                </div>
                                {displayApelido && (
                                  <p className="text-sm text-gray-500 mt-1">
                                    ({displayApelido})
                                  </p>
                                )}
                              </div>
                              <span
                                className={`px-3 py-1 text-xs font-semibold rounded-full whitespace-nowrap ${getStatusColor(
                                  visit,
                                )}`}
                              >
                                {getStatusLabel(visit)}
                                {visit.isOverdue &&
                                  ` (${visit.overdueDays}d atraso)`}
                              </span>
                            </div>
                          </div>

                          {/* Card Body */}
                          <div className="px-5 py-4">
                            {/* Endereço: linha inteira (costuma ser comprido) */}
                            <div className="flex items-start gap-2 mb-3">
                              <MapPin className="h-5 w-5 text-gray-400 flex-shrink-0" />
                              <div className="min-w-0 break-words">
                                <p className="text-sm font-medium text-gray-800">
                                  {enderecoComNumero(visit.local) ||
                                    "Sem endereço"}
                                  {addressUpdateDays !== undefined &&
                                    addressUpdateDays <= 30 && (
                                      <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-green-100 text-green-800 border border-green-200 tracking-wide whitespace-nowrap">
                                        Novo ({addressUpdateDays} dias)
                                      </span>
                                    )}
                                </p>
                                {displayComplemento && (
                                  <p className="text-sm text-gray-600">
                                    {displayComplemento}
                                  </p>
                                )}
                              </div>
                            </div>

                            {/* Dados curtos: duas colunas também no celular */}
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-3 mb-4">
                              <div className="min-w-0 break-words">
                                <p className="text-xs text-gray-500">Bairro</p>
                                <p className="text-sm font-medium text-gray-800">
                                  {visit.local.bairro || "—"}
                                </p>
                              </div>
                              <div className="min-w-0 break-words">
                                <p className="text-xs text-gray-500">Cidade</p>
                                <p className="text-sm font-medium text-gray-800">
                                  {visit.local.cidade || "—"}
                                </p>
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs text-gray-500">
                                  {visit.saldo
                                    ? "Saldo"
                                    : "Valor no agendamento"}
                                </p>
                                {visit.saldo && visit.valorAberto > 0.01 ? (
                                  <SaldoAberto
                                    saldo={visit.saldo}
                                    variante="linhas"
                                  />
                                ) : (
                                  <p className="text-sm font-medium text-gray-800">
                                    {visit.saldo
                                      ? "Nada em aberto"
                                      : formatCurrency(visit.valorAberto)}
                                  </p>
                                )}
                              </div>
                              {visit.parcelasVencidas > 0 && (
                                <div className="min-w-0 self-center">
                                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-xs font-medium">
                                    <AlertTriangle className="h-3 w-3 flex-shrink-0" />
                                    {visit.parcelasVencidas}{" "}
                                    {visit.parcelasVencidas === 1
                                      ? "parcela"
                                      : "parcelas"}{" "}
                                    em atraso
                                  </span>
                                </div>
                              )}
                            </div>

                            {/* Actions: 2 x 2 no celular, uma linha na tela larga */}
                            {visit.status === "agendada" && (
                              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                                <button
                                  onClick={() => handleMarkAsCompleted(visit)}
                                  className="px-2 py-2.5 text-sm font-semibold text-white bg-green-600 rounded-lg hover:bg-green-700 transition-colors"
                                >
                                  Realizado
                                </button>
                                <button
                                  onClick={() => handleMarkAsNotFound(visit)}
                                  className="px-2 py-2.5 text-sm font-semibold text-white bg-orange-500 rounded-lg hover:bg-orange-600 transition-colors"
                                >
                                  Não Localizado
                                </button>
                                <button
                                  onClick={() =>
                                    handleOpenRescheduleModal(visit)
                                  }
                                  className="px-2 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
                                >
                                  Reagendar
                                </button>
                                <button
                                  onClick={() =>
                                    handleRequestCancellation(visit)
                                  }
                                  className="px-2 py-2.5 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors"
                                >
                                  Cancelar Visita
                                </button>
                              </div>
                            )}

                            {/* Observations */}
                            {visit.notes && (
                              <div className="mt-5 pt-4 border-t border-gray-100">
                                <p className="text-xs font-semibold text-gray-500 mb-2">
                                  Observações
                                </p>
                                <p className="text-sm text-gray-600 bg-gray-50 p-3 rounded-md italic whitespace-pre-line">
                                  {visit.notes}
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* Mensagem quando nenhuma data é selecionada */
              <div className="bg-blue-50 border border-blue-200 rounded-2xl p-6 text-center">
                <Calendar className="h-12 w-12 text-blue-400 mx-auto mb-3" />
                <p className="text-blue-700 font-medium text-lg mb-2">
                  Selecione um dia no calendário
                </p>
                <p className="text-blue-600 text-sm">
                  Clique em qualquer dia para visualizar as visitas agendadas
                </p>
              </div>
            )}

            {/* Próximas Visitas */}
            {upcomingVisits.length > 0 && false && (
              <div>
                <h3 className="text-base lg:text-lg font-semibold text-gray-900 mb-4 flex items-center">
                  <Calendar className="h-5 w-5 mr-2 text-gray-600" />
                  Próximas Visitas ({upcomingVisits.length})
                </h3>

                <div className="space-y-3">
                  {upcomingVisits.slice(0, 5).map((visit) => (
                    <div
                      key={visit.id}
                      className="border border-gray-200 rounded-2xl p-3 lg:p-4 hover:shadow-md transition-shadow"
                    >
                      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between space-y-3 lg:space-y-0">
                        <div className="flex-1">
                          <div className="flex flex-wrap items-center gap-2 mb-2">
                            <button
                              onClick={() => handleOpenClientModal(visit)}
                              className="font-semibold text-blue-600 hover:text-blue-800 hover:underline"
                            >
                              {visit.clientName}
                            </button>
                            <span
                              className={`px-2 py-1 rounded-full text-xs ${getStatusColor(visit)}`}
                            >
                              {getStatusLabel(visit)}
                            </span>
                          </div>

                          <div className="text-sm text-gray-600 space-y-1">
                            <div className="flex items-center">
                              <Calendar className="h-4 w-4 mr-2" />
                              {visit.status === "realizada" &&
                              visit.dataVisitaRealizada
                                ? `${formatSafeDateTime(visit.dataVisitaRealizada)} (Realizada)`
                                : formatSafeDateTime(
                                    visit.scheduledDate,
                                    visit.scheduledTime,
                                  )}
                            </div>
                            <div className="flex items-center">
                              <MapPin className="h-4 w-4 mr-2" />
                              {[
                                visit.clientNeighborhood,
                                visit.clientCity,
                                visit.clientAddress,
                              ]
                                .filter(Boolean)
                                .join(", ")}
                            </div>
                            {(visit.totalPendingValue ?? 0) > 0 && (
                              <div className="flex items-center">
                                <DollarSign className="h-4 w-4 mr-2" />
                                Pendente:{" "}
                                {formatCurrency(visit.totalPendingValue ?? 0)}
                                {visit.overdueCount &&
                                  visit.overdueCount > 0 && (
                                    <span className="ml-2 text-red-600">
                                      <AlertTriangle className="h-4 w-4 inline mr-1" />
                                      {visit.overdueCount}{" "}
                                      {visit.overdueCount === 1
                                        ? "título"
                                        : "títulos"}{" "}
                                      em atraso
                                    </span>
                                  )}
                              </div>
                            )}
                            {visit.notes && (
                              <div className="text-gray-500 italic whitespace-pre-line">
                                {visit.notes}
                              </div>
                            )}
                          </div>
                        </div>

                        {visit.status === "agendada" && (
                          <div className="flex flex-col sm:flex-row space-y-2 sm:space-y-0 sm:space-x-2 lg:ml-4">
                            <button
                              onClick={() => handleMarkAsCompleted(visit)}
                              className="px-3 py-2 bg-green-100 text-green-700 rounded-2xl text-sm hover:bg-green-200 transition-colors flex items-center justify-center"
                            >
                              Realizada
                            </button>
                            <button
                              onClick={() => handleMarkAsNotFound(visit)}
                              className="px-3 py-2 bg-orange-100 text-orange-700 rounded-2xl text-sm hover:bg-orange-200 transition-colors flex items-center justify-center"
                            >
                              Não Localizado
                            </button>
                            <button
                              onClick={() => handleOpenRescheduleModal(visit)}
                              className="px-3 py-2 bg-blue-100 text-blue-700 rounded-2xl text-sm hover:bg-blue-200 transition-colors flex items-center justify-center"
                            >
                              <RefreshCw className="h-4 w-4 mr-1" />
                              Reagendar
                            </button>
                            {!visit.cancellationRejectedBy && (
                              <button
                                onClick={() => handleRequestCancellation(visit)}
                                className="px-3 py-2 bg-red-100 text-red-700 rounded-2xl text-sm hover:bg-red-200 transition-colors flex items-center justify-center"
                              >
                                Cancelar Visita
                              </button>
                            )}
                          </div>
                        )}
                        {visit.status === "cancelamento_solicitado" && (
                          <div className="lg:ml-4 text-sm text-yellow-700 bg-yellow-50 px-3 py-2 rounded-2xl">
                            <div className="font-medium">
                              Cancelamento Solicitado
                            </div>
                            <div className="text-xs mt-1">
                              Aguardando aprovação do gerente
                            </div>
                            {visit.cancellationRequestReason && (
                              <div className="text-xs mt-1 italic">
                                Motivo: {visit.cancellationRequestReason}
                              </div>
                            )}
                          </div>
                        )}
                        {visit.cancellationRejectedBy &&
                          visit.status === "agendada" && (
                            <div className="lg:ml-4 text-sm text-red-700 bg-red-50 border border-red-200 px-3 py-2 rounded-2xl">
                              <div className="font-medium">
                                Cancelamento Rejeitado pelo Gerente
                              </div>
                              <div className="text-xs mt-1">
                                A visita permanece agendada
                              </div>
                              {visit.cancellationRejectionReason && (
                                <div className="text-xs mt-1 italic">
                                  Motivo da rejeição:{" "}
                                  {visit.cancellationRejectionReason}
                                </div>
                              )}
                              {visit.cancellationRejectedAt && (
                                <div className="text-xs mt-1 text-gray-600">
                                  Rejeitado em:{" "}
                                  {new Date(
                                    visit.cancellationRejectedAt,
                                  ).toLocaleDateString("pt-BR")}{" "}
                                  às{" "}
                                  {new Date(
                                    visit.cancellationRejectedAt,
                                  ).toLocaleTimeString("pt-BR", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                      </div>
                    </div>
                  ))}

                  {upcomingVisits.length > 5 && (
                    <div className="text-center py-2">
                      <span className="text-sm text-gray-500">
                        ... e mais {upcomingVisits.length - 5} visita
                        {upcomingVisits.length - 5 !== 1 ? "s" : ""}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Modal de Notificação de Visitas Atrasadas - Renderizado via Portal */}
        {/* Lista de visitas atrasadas: abre sozinha ao entrar na agenda e
            pelo botao "Atrasadas" do calendario. */}
        {showOverdueNotificationModal &&
          overdueVisits.length > 0 &&
          createPortal(
            <div
              className="fixed inset-0 bg-black/50 flex items-center justify-center p-2 sm:p-4 z-50"
              onClick={() => setShowOverdueNotificationModal(false)}
            >
              <div
                className="bg-white rounded-2xl shadow-xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-4 lg:px-6 py-4 border-b border-gray-200 bg-red-50">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center">
                      <AlertTriangle className="h-6 w-6 text-red-600 mr-2" />
                      <div>
                        <h3 className="text-lg font-semibold text-gray-900">
                          Visitas Atrasadas
                        </h3>
                        <p className="text-xs text-red-700">
                          {overdueVisits.length}{" "}
                          {overdueVisits.length === 1
                            ? "visita passou da data sem desfecho"
                            : "visitas passaram da data sem desfecho"}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setShowOverdueNotificationModal(false)}
                      className="text-gray-400 hover:text-gray-600"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>

                {/* Filtros */}
                <div className="px-4 lg:px-6 py-3 border-b border-gray-200 space-y-2">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Search className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={overdueSearch}
                        onChange={(e) => setOverdueSearch(e.target.value)}
                        placeholder="Buscar cliente, CPF, bairro..."
                        className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                      />
                    </div>
                    {overdueCities.length > 1 && (
                      <select
                        value={overdueCity}
                        onChange={(e) => setOverdueCity(e.target.value)}
                        className="sm:w-48 px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                      >
                        <option value="">Todas as cidades</option>
                        {overdueCities.map((city) => (
                          <option key={city} value={city}>
                            {city}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-xs">
                    <span className="text-gray-500 mr-1">Ordenar:</span>
                    {(
                      [
                        ["atraso", "Mais atrasadas"],
                        ["cidade", "Cidade / bairro"],
                        ["nome", "Nome"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() => setOverdueSortBy(key)}
                        className={`px-2.5 py-1 rounded-full font-medium transition-colors ${
                          overdueSortBy === key
                            ? "bg-red-600 text-white"
                            : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                    {(overdueSearch || overdueCity) && (
                      <span className="ml-auto text-gray-500">
                        {filteredOverdueVisits.length} de {overdueVisits.length}
                      </span>
                    )}
                  </div>
                </div>

                {/* Lista */}
                <div
                  ref={overdueListRef}
                  className="px-4 lg:px-6 py-3 overflow-y-auto flex-1"
                >
                  {filteredOverdueVisits.length === 0 ? (
                    <p className="text-sm text-gray-500 text-center py-8">
                      Nenhuma visita atrasada com esses filtros.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {pagedOverdueVisits.map((visit) => {
                        const days = visitOverdueDays(visit);
                        const place = [
                          visit.clientNeighborhood,
                          visit.clientCity,
                        ]
                          .filter(Boolean)
                          .join(" - ");
                        return (
                          <li
                            key={visit.id}
                            className="border border-red-200 rounded-lg p-3 bg-red-50/50"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-gray-900 text-sm truncate">
                                  {visit.clientName}
                                </p>
                                {place && (
                                  <p className="text-xs text-gray-600 flex items-center mt-0.5">
                                    <MapPin className="h-3 w-3 mr-1 flex-shrink-0" />
                                    <span className="truncate">{place}</span>
                                  </p>
                                )}
                                <p className="text-xs text-gray-500 mt-0.5">
                                  Agendada para{" "}
                                  {formatSafeDateTime(
                                    visit.scheduledDate,
                                    visit.scheduledTime,
                                  )}
                                  {(visit.rescheduleCount || 0) > 0 &&
                                    ` · já reagendada ${visit.rescheduleCount}x`}
                                </p>
                              </div>
                              <span className="flex-shrink-0 px-2 py-0.5 rounded-full bg-red-600 text-white text-xs font-semibold">
                                {days} {days === 1 ? "dia" : "dias"}
                              </span>
                            </div>
                            <div className="flex gap-2 mt-2">
                              {visit.status === "agendada" ? (
                                <button
                                  onClick={() =>
                                    handleOpenRescheduleModal(visit)
                                  }
                                  className="flex-1 px-3 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
                                >
                                  Reagendar
                                </button>
                              ) : (
                                <span className="flex-1 px-3 py-2 text-xs text-center text-gray-600 bg-gray-100 rounded-lg">
                                  {visitStatusLabel(visit.status)}
                                </span>
                              )}
                              <button
                                onClick={() =>
                                  navigateToOverdueDate(visit.scheduledDate)
                                }
                                className="flex-1 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
                              >
                                Ver no dia
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="px-4 lg:px-6 py-3 border-t border-gray-200">
                  {/* O rodape ja tem a linha divisoria; tira a do componente. */}
                  <div className="[&>div]:mt-0 [&>div]:pt-0 [&>div]:border-0 [&>div]:mb-3">
                    <Pagination
                      page={overduePage}
                      total={filteredOverdueVisits.length}
                      perPage={OVERDUE_PER_PAGE}
                      onChange={changeOverduePage}
                    />
                  </div>
                  <button
                    onClick={() => setShowOverdueNotificationModal(false)}
                    className="w-full px-4 py-2 bg-gray-200 text-gray-700 rounded-2xl hover:bg-gray-300 transition-colors font-medium"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* Modal de Detalhes do Cliente - Renderizado via Portal */}
        {showClientModal &&
          selectedClientForModal &&
          createPortal(
            <ClientDetailModal
              clientGroup={selectedClientForModal}
              userType={user?.type || "collector"}
              onClose={handleCloseClientModal}
            />,
            document.body,
          )}

        {/* Modal de Solicitação de Cancelamento - Renderizado via Portal */}
        {showCancellationModal &&
          selectedVisitForCancellation &&
          createPortal(
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
              <div className="bg-white rounded-2xl shadow-xl max-w-md w-full mx-4">
                <div className="px-4 lg:px-6 py-4 border-b border-gray-200">
                  <h3 className="text-lg font-semibold text-gray-900">
                    Solicitar Cancelamento de Visita
                  </h3>
                </div>

                <div className="px-4 lg:px-6 py-4">
                  <div className="mb-4">
                    <div className="text-sm text-gray-600 mb-2">
                      <strong>Cliente:</strong>{" "}
                      {selectedVisitForCancellation.clientName}
                    </div>
                    <div className="text-sm text-gray-600 mb-2">
                      <strong>Data:</strong>{" "}
                      {formatSafeDateTime(
                        selectedVisitForCancellation.scheduledDate,
                        selectedVisitForCancellation.scheduledTime,
                      )}
                    </div>
                  </div>

                  <div className="mb-4">
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Motivo do cancelamento *
                    </label>
                    <textarea
                      id="cancellation-reason"
                      name="cancellation-reason"
                      value={cancellationReason}
                      onChange={(e) => setCancellationReason(e.target.value)}
                      placeholder="Descreva o motivo para solicitar o cancelamento desta visita..."
                      rows={4}
                      className="w-full px-3 py-2 border border-gray-300 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      required
                    />
                  </div>

                  <div className="bg-yellow-50 border border-yellow-200 rounded-2xl p-3 mb-4">
                    <div className="flex items-start">
                      <AlertTriangle className="h-5 w-5 text-yellow-600 mr-2 flex-shrink-0 mt-0.5" />
                      <div className="text-sm text-yellow-700">
                        <strong>Atenção:</strong> Esta solicitação será enviada
                        para aprovação do gerente. A visita permanecerá agendada
                        até que seja aprovada ou rejeitada.
                      </div>
                    </div>
                  </div>
                </div>

                <div className="px-4 lg:px-6 py-4 border-t border-gray-200 flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={handleCloseCancellationModal}
                    className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-2xl hover:bg-gray-50 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleConfirmCancellation}
                    disabled={!cancellationReason.trim()}
                    className="flex-1 px-4 py-2 bg-red-500 text-white rounded-2xl hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    Solicitar
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* Modal de Reagendamento - Renderizado via Portal */}
        {showRescheduleModal &&
          selectedVisitForReschedule &&
          createPortal(
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
              <div className="bg-white rounded-2xl shadow-xl max-w-md w-full mx-4 max-h-[90vh] flex flex-col">
                <div className="px-4 lg:px-6 py-4 border-b border-gray-200 flex-shrink-0">
                  <h3 className="text-lg font-semibold text-gray-900 flex items-center">
                    <RefreshCw className="h-5 w-5 mr-2 text-blue-600" />
                    Reagendar Visita
                  </h3>
                </div>

                <div className="px-4 lg:px-6 py-4 overflow-y-auto">
                  <div className="mb-4">
                    <div className="text-sm text-gray-600 mb-2">
                      <strong>Cliente:</strong>{" "}
                      {selectedVisitForReschedule.clientName}
                    </div>
                    <div className="text-sm text-gray-600 mb-2">
                      <strong>Agendamento atual:</strong>{" "}
                      {formatSafeDateTime(
                        selectedVisitForReschedule.scheduledDate,
                        selectedVisitForReschedule.scheduledTime,
                      )}
                    </div>
                    <div className="text-sm text-gray-600 mb-4">
                      <strong>Endereço:</strong>{" "}
                      {[
                        selectedVisitForReschedule.clientNeighborhood,
                        selectedVisitForReschedule.clientCity,
                        selectedVisitForReschedule.clientAddress,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </div>{" "}
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Nova Data *
                      </label>
                      {(() => {
                        // Datas permitidas por cobrador + bairro→cidade: usa a
                        // regra do bairro se houver, senão a da cidade (mesma
                        // cidade/bairro que a trava usa).
                        const configs = cidadeRemarcacao
                          ? resolveAllowedConfigs(
                              allowedVisitDates,
                              cidadeRemarcacao,
                              bairroRemarcacao,
                              selectedVisitForReschedule?.collectorId,
                            )
                          : [];
                        const hasAllowedDate = configs.length > 0;
                        const allowedDays = [
                          ...new Set(configs.map((d) => d.allowed_date)),
                        ].sort((a, b) => a - b);

                        return (
                          <>
                            {hasAllowedDate && (
                              <div className="mb-2 p-2 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700 flex items-start">
                                <Info className="h-4 w-4 mr-2 flex-shrink-0 mt-0.5" />
                                <span>
                                  <strong>
                                    Data(s) programada(s) para {cidadeRemarcacao}
                                    {bairroRemarcacao &&
                                    configs.some((c) => c.neighborhood)
                                      ? ` — ${bairroRemarcacao}`
                                      : ""}
                                    :
                                  </strong>{" "}
                                  dia(s) {allowedDays.join(", ")} de cada mês
                                  {aplicaTravaDias &&
                                    ". Fora desses dias, a remarcação vai para o gestor autorizar."}
                                </span>
                              </div>
                            )}
                            <SeletorData
                              campo
                              id="reschedule-date"
                              valor={rescheduleDate}
                              onChange={setRescheduleDate}
                              min={getLocalDate()}
                              max={maxDataRemarcacao}
                              titulo="Nova data da visita"
                            />
                          </>
                        );
                      })()}
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Novo Horário *
                      </label>
                      <div className="relative">
                        <Clock className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                        <input
                          id="reschedule-time"
                          name="reschedule-time"
                          type="time"
                          value={rescheduleTime}
                          onChange={(e) => setRescheduleTime(e.target.value)}
                          className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                          required
                        />
                      </div>
                    </div>
                  </div>

                  {/* Motivo: obrigatório e pré-programado. É o que transforma
                      "reagendado 4x" em "reagendado 4x, 3 por ausência". */}
                  <div className="mt-4">
                    <label
                      htmlFor="reschedule-reason"
                      className="block text-sm font-medium text-gray-700 mb-2"
                    >
                      Motivo do reagendamento *
                    </label>
                    <select
                      id="reschedule-reason"
                      name="reschedule-reason"
                      value={rescheduleReason}
                      onChange={(e) => setRescheduleReason(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      required
                    >
                      <option value="">Selecione o motivo...</option>
                      {RESCHEDULE_REASONS.map((r) => (
                        <option key={r.key} value={r.key}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Item 83: no limite, a remarcacao vira pedido ao gestor. */}
                  {remarcaForaDoDia && !remarcaPorLimite ? (
                    <div className="mt-4 p-3 bg-amber-50 border border-amber-300 rounded-2xl flex items-start gap-2">
                      <AlertTriangle className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
                      <div className="text-xs text-amber-800">
                        <p className="font-semibold mb-1">
                          Fora das datas programadas de {cidadeRemarcacao}
                        </p>
                        <p>
                          Os dias programados são{" "}
                          {diasProgramadosRemarcacao?.join(", ")} de cada mês.
                          Para remarcar em outro dia, o pedido vai para o
                          gestor autorizar. A visita atual continua até ele
                          decidir.
                        </p>
                      </div>
                    </div>
                  ) : remarcaVaiAoGestor ? (
                    <div className="mt-4 p-3 bg-amber-50 border border-amber-300 rounded-2xl flex items-start gap-2">
                      <AlertTriangle className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
                      <div className="text-xs text-amber-800">
                        <p className="font-semibold mb-1">
                          Esta cobrança já foi reagendada {remarcacoesFeitas}x
                        </p>
                        <p>
                          A nova data vai para autorização do gestor, que
                          decide se o cliente continua na carteira ou vai
                          para o SPC. A visita atual continua até ele decidir.
                        </p>
                      </div>
                    </div>
                  ) : rescheduleWarningCount >= 2 && (
                    <div className="mt-4 p-3 bg-amber-50 border border-amber-300 rounded-2xl flex items-start gap-2">
                      <AlertTriangle className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
                      <div className="text-xs text-amber-800">
                        <p className="font-semibold mb-1">
                          Atenção: esta cobrança já foi reagendada{" "}
                          {rescheduleWarningCount}x
                        </p>
                        <p>
                          Verifique se um novo reagendamento resolve, ou se
                          outra ação é mais adequada — confirmar o endereço,
                          marcar como não localizado ou acionar o gerente.
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="px-4 lg:px-6 py-4 border-t border-gray-200 flex flex-col sm:flex-row gap-3 flex-shrink-0">
                  <button
                    onClick={handleCloseRescheduleModal}
                    disabled={isRescheduling}
                    className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-2xl hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleConfirmReschedule}
                    disabled={
                      !rescheduleDate ||
                      !rescheduleTime ||
                      !rescheduleReason ||
                      isRescheduling
                    }
                    className="flex-1 px-4 py-2 bg-blue-500 text-white rounded-2xl hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center"
                  >
                    {isRescheduling ? (
                      <div className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full mr-2" />
                    ) : (
                      <CheckCircle className="h-4 w-4 mr-2" />
                    )}
                    {isRescheduling
                      ? "Enviando..."
                      : remarcaVaiAoGestor
                        ? "Pedir autorização ao gestor"
                        : "Reagendar"}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* Modal de Conclusão da Visita com Observações Pré-programadas - Renderizado via Portal */}
        {showCompletedModal &&
          selectedVisitForCompletion &&
          createPortal(
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
              <div className="bg-white rounded-2xl shadow-xl max-w-md w-full mx-4 max-h-[90vh] flex flex-col">
                <div className="px-4 lg:px-6 py-4 border-b border-gray-200 flex-shrink-0">
                  <h3 className="text-lg font-semibold text-gray-900 flex items-center">
                    <CheckCircle className="h-5 w-5 mr-2 text-green-600" />
                    Marcar Visita como Realizada
                  </h3>
                  <p className="text-sm text-gray-600 mt-1">
                    Cliente: {selectedVisitForCompletion.clientName}
                  </p>
                </div>

                <div className="px-4 lg:px-6 py-4 overflow-y-auto flex-1">
                  <p className="text-sm text-gray-700 mb-4">
                    Selecione uma observação sobre como foi a visita:
                  </p>

                  <div className="grid grid-cols-2 lg:grid-cols-2 gap-2 lg:gap-2 mb-4">
                    {VISIT_OUTCOMES.map((outcome) => (
                      <button
                        key={outcome.key}
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleConfirmCompletion(outcome.note);
                        }}
                        className="w-full text-left px-4 py-3 bg-gray-50 hover:bg-green-50 hover:border-green-200 border border-gray-200 rounded-2xl transition-colors text-sm"
                      >
                        {outcome.note}
                        {outcome.releasesTo && (
                          <span className="block mt-1 text-[10px] font-semibold text-orange-600">
                            Sai da sua carteira
                          </span>
                        )}
                      </button>
                    ))}
                  </div>

                  {/* Botão "Outro" separado na parte inferior */}
                  <div className="border-t border-gray-200 pt-4">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setShowCustomObservationInput(true);
                      }}
                      className="w-full text-left px-4 py-3 bg-blue-50 hover:bg-blue-100 hover:border-blue-300 border border-blue-200 rounded-2xl transition-colors text-sm text-blue-700 font-medium"
                    >
                      Outro (digitar observação personalizada)
                    </button>
                  </div>

                  {showCustomObservationInput && (
                    <div className="mt-4">
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Digite sua observação personalizada:
                      </label>
                      <textarea
                        value={customObservation}
                        onChange={(e) => setCustomObservation(e.target.value)}
                        placeholder="Descreva o que aconteceu na visita..."
                        rows={3}
                        className="w-full px-3 py-2 border border-gray-300 rounded-2xl focus:ring-2 focus:ring-green-500 focus:border-green-500 resize-none"
                        autoFocus
                      />
                    </div>
                  )}
                </div>

                <div className="px-4 lg:px-6 py-4 border-t border-gray-200 flex-shrink-0">
                  {showCustomObservationInput ? (
                    <div className="flex flex-col sm:flex-row gap-3">
                      <button
                        onClick={() => {
                          setShowCustomObservationInput(false);
                          setCustomObservation("");
                        }}
                        className="flex-1 px-4 py-2 bg-gray-500 text-white rounded-2xl hover:bg-gray-700 transition-colors"
                      >
                        Voltar
                      </button>
                      <button
                        onClick={() => {
                          if (customObservation.trim()) {
                            handleConfirmCompletion(customObservation.trim());
                          }
                        }}
                        disabled={!customObservation.trim()}
                        className="flex-1 px-4 py-2 bg-green-500 text-white rounded-2xl hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        Confirmar Observação
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        setShowCompletedModal(false);
                        setSelectedVisitForCompletion(null);
                      }}
                      className="w-full px-4 py-2 bg-gray-500 text-white rounded-2xl hover:bg-gray-700 transition-colors"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* Modal de Confirmação para "Não Localizado" */}
        {showNotFoundConfirmModal &&
          selectedVisitForNotFound &&
          createPortal(
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
              <div className="bg-white rounded-2xl shadow-xl max-w-md w-full mx-4">
                <div className="px-4 lg:px-6 py-4 border-b border-gray-200">
                  <h3 className="text-lg font-semibold text-gray-900 flex items-center">
                    <AlertTriangle className="h-5 w-5 mr-2 text-orange-600" />
                    Confirmar "Não Localizado"
                  </h3>
                </div>

                <div className="px-4 lg:px-6 py-4">
                  <p className="text-gray-700 mb-2">
                    <strong>Cliente:</strong>{" "}
                    {selectedVisitForNotFound.clientName}
                  </p>
                  <p className="text-gray-700 mb-4">
                    <strong>Endereço:</strong>{" "}
                    {[
                      selectedVisitForNotFound.clientNeighborhood,
                      selectedVisitForNotFound.clientCity,
                      selectedVisitForNotFound.clientAddress,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                  <p className="text-gray-700">
                    Tem certeza de que deseja marcar esta visita como{" "}
                    <strong>"Não Localizado"</strong>?
                  </p>
                </div>

                <div className="px-4 lg:px-6 py-4 border-t border-gray-200 flex space-x-3">
                  <button
                    onClick={() => {
                      setShowNotFoundConfirmModal(false);
                      setSelectedVisitForNotFound(null);
                    }}
                    className="flex-1 px-4 py-2 bg-gray-500 text-white rounded-2xl hover:bg-gray-700 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleConfirmNotFoundFirst}
                    className="flex-1 px-4 py-2 bg-orange-500 text-white rounded-2xl hover:bg-orange-700 transition-colors"
                  >
                    Sim, Confirmar
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* Modal de "Não Localizado" com Observações Pré-programadas - Renderizado via Portal */}
        {showNotFoundObservationModal &&
          selectedVisitForNotFound &&
          createPortal(
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
              <div className="bg-white rounded-2xl shadow-xl max-w-md w-full mx-4 max-h-[90vh] flex flex-col">
                <div className="px-4 lg:px-6 py-4 border-b border-gray-200 flex-shrink-0">
                  <h3 className="text-lg font-semibold text-gray-900 flex items-center">
                    <AlertTriangle className="h-5 w-5 mr-2 text-orange-600" />
                    Marcar como "Não Localizado"
                  </h3>
                  <p className="text-sm text-gray-600 mt-1">
                    Cliente: {selectedVisitForNotFound.clientName}
                  </p>
                </div>

                <div className="px-4 lg:px-6 py-4 overflow-y-auto flex-1">
                  <p className="text-sm text-gray-700 mb-4">
                    Selecione o motivo de não ter encontrado o cliente:
                  </p>

                  <div className="grid grid-cols-2 lg:grid-cols-2 gap-2 lg:gap-2 mb-4">
                    {[
                      "Cliente não estava em casa",
                      "Cliente mudou de endereço",
                      "Cliente evitou o atendimento",
                      "Não foi possível localizar o endereço",
                    ].map((note, index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleConfirmNotFound(note);
                        }}
                        className="w-full text-left px-4 py-3 bg-gray-50 hover:bg-orange-50 hover:border-orange-200 border border-gray-200 rounded-2xl transition-colors text-sm"
                      >
                        {note}
                      </button>
                    ))}
                  </div>

                  {/* Botão "Outro" separado na parte inferior */}
                  <div className="border-t border-gray-200 pt-4">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setShowCustomNotFoundObservationInput(true);
                      }}
                      className="w-full text-left px-4 py-3 bg-blue-50 hover:bg-blue-100 hover:border-blue-300 border border-blue-200 rounded-2xl transition-colors text-sm text-blue-700 font-medium"
                    >
                      Outro (digitar observação personalizada)
                    </button>
                  </div>

                  {showCustomNotFoundObservationInput && (
                    <div className="mt-4">
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Digite sua observação personalizada:
                      </label>
                      <textarea
                        value={customNotFoundObservation}
                        onChange={(e) =>
                          setCustomNotFoundObservation(e.target.value)
                        }
                        placeholder="Descreva o motivo de não ter localizado o cliente..."
                        rows={3}
                        className="w-full px-3 py-2 border border-gray-300 rounded-2xl focus:ring-2 focus:ring-orange-500 focus:border-orange-500 resize-none"
                        autoFocus
                      />
                    </div>
                  )}
                </div>

                <div className="px-4 lg:px-6 py-4 border-t border-gray-200 flex-shrink-0">
                  {showCustomNotFoundObservationInput ? (
                    <div className="flex flex-col sm:flex-row gap-3">
                      <button
                        onClick={() => {
                          setShowCustomNotFoundObservationInput(false);
                          setCustomNotFoundObservation("");
                        }}
                        className="flex-1 px-4 py-2 bg-gray-500 text-white rounded-2xl hover:bg-gray-700 transition-colors"
                      >
                        Voltar
                      </button>
                      <button
                        onClick={() => {
                          if (customNotFoundObservation.trim()) {
                            handleConfirmNotFound(
                              customNotFoundObservation.trim(),
                            );
                          }
                        }}
                        disabled={!customNotFoundObservation.trim()}
                        className="flex-1 px-4 py-2 bg-orange-500 text-white rounded-2xl hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        Confirmar Observação
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        setShowNotFoundObservationModal(false);
                        setSelectedVisitForNotFound(null);
                        setCustomNotFoundObservation("");
                        setShowCustomNotFoundObservationInput(false);
                      }}
                      className="w-full px-4 py-2 bg-gray-500 text-white rounded-2xl hover:bg-gray-700 transition-colors"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* Modal de Pergunta sobre Pagamento - Renderizado via Portal */}
        {showPaymentQuestionModal &&
          selectedVisitForPayment &&
          createPortal(
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
              <div className="bg-white rounded-2xl shadow-xl max-w-md w-full mx-4">
                <div className="px-4 lg:px-6 py-4 border-b border-gray-200">
                  <h3 className="text-lg font-semibold text-gray-900 flex items-center">
                    <DollarSign className="h-5 w-5 mr-2 text-green-600" />
                    Pagamento Realizado?
                  </h3>
                  <p className="text-sm text-gray-600 mt-1">
                    Cliente: {selectedVisitForPayment.clientName}
                  </p>
                </div>

                <div className="px-4 lg:px-6 py-6">
                  <p className="text-gray-700 text-center mb-6">
                    O cliente fez algum pagamento durante esta visita?
                  </p>

                  <div className="flex space-x-3">
                    <button
                      onClick={handleClientMadePayment}
                      className="flex-1 px-4 py-3 bg-green-500 text-white rounded-2xl hover:bg-green-700 transition-colors font-medium flex items-center justify-center"
                    >
                      <CheckCircle className="h-4 w-4 mr-2" />
                      Sim, fez pagamento
                    </button>
                    <button
                      onClick={handleClientDidNotPay}
                      className="flex-1 px-4 py-3 bg-gray-500 text-white rounded-2xl hover:bg-gray-700 transition-colors font-medium flex items-center justify-center"
                    >
                      <X className="h-4 w-4 mr-2" />
                      Não fez pagamento
                    </button>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )}

        {showTimeWarningModal &&
          timeWarningData &&
          createPortal(
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
              <div className="bg-white rounded-2xl shadow-xl max-w-md w-full">
                <div className="p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-lg font-semibold text-gray-900">
                      Horário Inválido
                    </h3>
                    <button
                      onClick={() => setShowTimeWarningModal(false)}
                      className="text-gray-400 hover:text-gray-600 transition-colors"
                    >
                      <X size={24} />
                    </button>
                  </div>

                  <div className="mb-6">
                    <div className="flex items-center mb-3">
                      <AlertTriangle className="w-5 h-5 text-amber-500 mr-2" />
                      <p className="text-gray-700">
                        Não é possível agendar para um horário no passado.
                      </p>
                    </div>

                    <div className="bg-gray-50 rounded-2xl p-4 mb-4">
                      <p className="text-sm text-gray-600 mb-2">
                        <strong>Horário selecionado:</strong>{" "}
                        {timeWarningData.selectedTime}
                      </p>
                      <p className="text-sm text-gray-600">
                        <strong>Horário sugerido:</strong>{" "}
                        {timeWarningData.suggestedTime}
                      </p>
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <button
                      onClick={() => {
                        updateClientSchedule(
                          timeWarningData.clientDocument,
                          "time",
                          timeWarningData.suggestedTime,
                        );
                        setShowTimeWarningModal(false);
                        setTimeWarningData(null);
                      }}
                      className="flex-1 bg-blue-600 text-white py-2 px-4 rounded-2xl hover:bg-blue-700 transition-colors"
                    >
                      Usar Horário Sugerido
                    </button>

                    <button
                      onClick={() => {
                        // Reverter para o horário anterior
                        if (timeWarningData.previousTime) {
                          updateClientSchedule(
                            timeWarningData.clientDocument,
                            "time",
                            timeWarningData.previousTime,
                          );
                        }
                        setShowTimeWarningModal(false);
                        setTimeWarningData(null);
                      }}
                      className="flex-1 bg-gray-200 text-gray-800 py-2 px-4 rounded-2xl hover:bg-gray-300 transition-colors"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* Modal de Agendamento de Nova Visita - Renderizado via Portal */}
        {showScheduleModal &&
          createPortal(
            <div
              className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 overflow-hidden"
              onClick={(e) => {
                // Fechar modal ao clicar fora dele
                if (e.target === e.currentTarget) {
                  setShowScheduleModal(false);
                  setModalStep("selection");
                }
              }}
            >
              <div
                className="bg-white rounded-xl sm:rounded-2xl shadow-xl max-w-4xl w-full max-h-[90vh] flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bg-gradient-to-r from-blue-600 to-indigo-500 px-3 sm:px-4 lg:px-6 py-3 sm:py-4 rounded-t-xl sm:rounded-t-2xl flex-shrink-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center min-w-0 flex-1">
                      {modalStep === "selection" ? (
                        <Users className="h-4 w-4 sm:h-5 sm:w-5 text-white mr-1.5 sm:mr-2 flex-shrink-0" />
                      ) : (
                        <CheckCircle className="h-4 w-4 sm:h-5 sm:w-5 text-white mr-1.5 sm:mr-2 flex-shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm sm:text-lg font-semibold text-white truncate sm:ml-3">
                          {modalStep === "selection"
                            ? `Clientes para Visita (${selectedClients.size})`
                            : "Confirmar Agendamento"}
                        </h3>
                        <span className="text-[10px] sm:text-sm text-blue-100 block sm:inline sm:ml-3">
                          {modalStep === "selection"
                            ? "Passo 1 de 2"
                            : "Passo 2 de 2"}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => setShowScheduleModal(false)}
                      className="p-1.5 sm:p-2 hover:bg-white hover:bg-opacity-20 rounded-full transition-colors flex-shrink-0"
                      title="Fechar"
                    >
                      <X className="h-4 w-4 sm:h-5 sm:w-5 text-white" />
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto transform-gpu">
                  <div className="bg-gray-50 px-3 sm:px-4 lg:px-6 py-3 sm:py-4">
                    {/* Content from the schedule tab */}
                    {modalStep === "selection" ? (
                      <div className="space-y-4 sm:space-y-6">
                        {/* Busca e Filtros */}
                        <div>
                          <div className="flex items-center gap-2 mb-3">
                            <div className="relative flex-1">
                              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                              <input
                                id="search-clients"
                                type="text"
                                placeholder="Buscar por nome, documento, apelido, endereço ou cidade..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                              />
                            </div>
                            <button
                              onClick={() => setShowFilters(!showFilters)}
                              className={`flex items-center px-2 py-2 rounded-lg text-xs font-medium transition-all duration-200 ${
                                showFilters
                                  ? "bg-blue-600 text-white"
                                  : "text-gray-500 hover:text-gray-700 hover:bg-gray-50"
                              }`}
                              title="Filtros Avançados"
                            >
                              <Filter className="h-4 w-4" />
                            </button>
                          </div>

                          {/* Botões de Ordenação com Ícones */}
                          <div className="flex items-center justify-between gap-2">
                            <button
                              onClick={() => handleSort("cliente")}
                              className={`flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium transition-all duration-200 ${
                                sortField === "cliente"
                                  ? "bg-blue-600 text-white"
                                  : "text-gray-500 hover:text-gray-700 hover:bg-gray-50"
                              }`}
                              title="Ordenar por Nome"
                            >
                              <User className="h-4 w-4" />
                              {getSortIcon("cliente")}
                            </button>
                            <button
                              onClick={() => handleSort("valor")}
                              className={`flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium transition-all duration-200 ${
                                sortField === "valor"
                                  ? "bg-blue-600 text-white"
                                  : "text-gray-500 hover:text-gray-700 hover:bg-gray-50"
                              }`}
                              title="Ordenar por Valor"
                            >
                              <DollarSign className="h-4 w-4" />
                              {getSortIcon("valor")}
                            </button>
                            <button
                              onClick={() => handleSort("cidade")}
                              className={`flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium transition-all duration-200 ${
                                sortField === "cidade"
                                  ? "bg-blue-600 text-white"
                                  : "text-gray-500 hover:text-gray-700 hover:bg-gray-50"
                              }`}
                              title="Ordenar por Cidade"
                            >
                              <MapPinIcon className="h-4 w-4" />
                              {getSortIcon("cidade")}
                            </button>
                          </div>
                        </div>

                        {/* Filtros Expandidos */}
                        {showFilters && (
                          <div className="bg-gray-100 rounded-xl sm:rounded-2xl p-3 sm:p-4 space-y-3 sm:space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                              <div>
                                <label className="flex items-center text-xs sm:text-sm font-medium text-gray-700 mb-1">
                                  <MapPin className="h-3 w-3 mr-1 flex-shrink-0" />
                                  Cidade
                                </label>
                                <div className="relative">
                                  <button
                                    onClick={() =>
                                      setShowCityDropdown(!showCityDropdown)
                                    }
                                    className="w-full px-2.5 sm:px-3 py-1.5 sm:py-2 border border-gray-300 rounded-xl sm:rounded-2xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-xs sm:text-sm text-left bg-white"
                                  >
                                    {filters.city.length === 0
                                      ? "Todas as cidades"
                                      : `${filters.city.length} cidades selecionadas`}
                                  </button>
                                  {showCityDropdown && (
                                    <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-xl sm:rounded-2xl shadow-lg max-h-60 overflow-y-auto">
                                      {availableCities.map(
                                        ({ city, count }) => (
                                          <label
                                            key={city}
                                            className="flex items-center justify-between px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm text-gray-700 hover:bg-gray-100 cursor-pointer"
                                          >
                                            <div className="flex items-center">
                                              <input
                                                id={`city-filter-${city}`}
                                                type="checkbox"
                                                checked={filters.city.includes(
                                                  city,
                                                )}
                                                onChange={() =>
                                                  handleCityFilterChange(city)
                                                }
                                                className="mr-2"
                                              />
                                              {city}
                                            </div>
                                            <span className="ml-3 text-xs text-gray-400 font-medium">
                                              {count}
                                            </span>
                                          </label>
                                        ),
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div>
                                <label className="flex items-center text-xs sm:text-sm font-medium text-gray-700 mb-1">
                                  <MapPin className="h-3 w-3 mr-1 flex-shrink-0" />
                                  Bairro
                                </label>
                                <div className="relative">
                                  <button
                                    onClick={() =>
                                      setShowNeighborhoodDropdown(
                                        !showNeighborhoodDropdown,
                                      )
                                    }
                                    className="w-full px-2.5 sm:px-3 py-1.5 sm:py-2 border border-gray-300 rounded-xl sm:rounded-2xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-xs sm:text-sm text-left bg-white"
                                  >
                                    {filters.neighborhood.length === 0
                                      ? "Todos os bairros"
                                      : `${filters.neighborhood.length} bairros selecionados`}
                                  </button>
                                  {showNeighborhoodDropdown && (
                                    <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-xl sm:rounded-2xl shadow-lg max-h-60 overflow-y-auto">
                                      {availableNeighborhoods.map(
                                        ({ neighborhood, count }) => (
                                          <label
                                            key={neighborhood}
                                            className="flex items-center justify-between px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm text-gray-700 hover:bg-gray-100 cursor-pointer"
                                          >
                                            <div className="flex items-center">
                                              <input
                                                id={`neighborhood-filter-${neighborhood}`}
                                                type="checkbox"
                                                checked={filters.neighborhood.includes(
                                                  neighborhood,
                                                )}
                                                onChange={() =>
                                                  handleNeighborhoodFilterChange(
                                                    neighborhood,
                                                  )
                                                }
                                                className="mr-2"
                                              />
                                              {neighborhood}
                                            </div>
                                            <span className="ml-3 text-xs text-gray-400 font-medium">
                                              {count}
                                            </span>
                                          </label>
                                        ),
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div>
                                <label className="flex items-center text-xs sm:text-sm font-medium text-gray-700 mb-1">
                                  <DollarSign className="h-3 w-3 mr-1 flex-shrink-0" />
                                  Valor Mínimo
                                </label>
                                <div className="relative">
                                  <DollarSign className="absolute left-2 top-1/2 transform -translate-y-1/2 h-3 w-3 sm:h-4 sm:w-4 text-gray-400" />
                                  <input
                                    id="valorminimo"
                                    type="number"
                                    placeholder="0"
                                    value={filters.minValue}
                                    onChange={(e) =>
                                      setFilters({
                                        ...filters,
                                        minValue: e.target.value,
                                      })
                                    }
                                    className="w-full pl-7 sm:pl-8 pr-2 sm:pr-3 py-1.5 sm:py-2 border border-gray-300 rounded-xl sm:rounded-2xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-xs sm:text-sm"
                                  />
                                </div>
                              </div>
                              <div>
                                <label className="flex items-center text-xs sm:text-sm font-medium text-gray-700 mb-1">
                                  <DollarSign className="h-3 w-3 mr-1 flex-shrink-0" />
                                  Valor Máximo
                                </label>
                                <div className="relative">
                                  <DollarSign className="absolute left-2 top-1/2 transform -translate-y-1/2 h-3 w-3 sm:h-4 sm:w-4 text-gray-400" />
                                  <input
                                    id="valormaximo"
                                    type="number"
                                    placeholder="∞"
                                    value={filters.maxValue}
                                    onChange={(e) =>
                                      setFilters({
                                        ...filters,
                                        maxValue: e.target.value,
                                      })
                                    }
                                    className="w-full pl-7 sm:pl-8 pr-2 sm:pr-3 py-1.5 sm:py-2 border border-gray-300 rounded-xl sm:rounded-2xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-xs sm:text-sm"
                                  />
                                </div>
                              </div>
                              <div>
                                <label className="flex items-center text-xs sm:text-sm font-medium text-gray-700 mb-1">
                                  <Eye className="h-3 w-3 mr-1 flex-shrink-0" />
                                  Status da Visita
                                </label>
                                <div className="relative">
                                  <Eye className="absolute left-2 top-1/2 transform -translate-y-1/2 h-3 w-3 sm:h-4 sm:w-4 text-gray-400 pointer-events-none" />
                                  <select
                                    value={filters.visitStatus}
                                    onChange={(e) =>
                                      handleFilterChange(
                                        "visitStatus",
                                        e.target.value,
                                      )
                                    }
                                    className="w-full pl-7 sm:pl-8 pr-2 sm:pr-3 py-1.5 sm:py-2 border border-gray-300 rounded-xl sm:rounded-2xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-xs sm:text-sm bg-white appearance-none"
                                  >
                                    <option value="">Todos os status</option>
                                    <option value="recent">
                                      Recente (&lt; 30 dias)
                                    </option>
                                    <option value="low">30-59 dias</option>
                                    <option value="medium">60-89 dias</option>
                                    <option value="high">90-119 dias</option>
                                    <option value="critical">120+ dias</option>
                                    <option value="never-visited">
                                      Nunca visitado
                                    </option>
                                  </select>
                                </div>
                              </div>
                              <div>
                                <label className="flex items-center text-xs sm:text-sm font-medium text-gray-700 mb-1">
                                  <Calendar className="h-3 w-3 mr-1 flex-shrink-0" />
                                  Vencimento De
                                </label>
                                <input
                                  id="vencimentode"
                                  type="date"
                                  value={filters.dueDateStart}
                                  onChange={(e) =>
                                    handleFilterChange(
                                      "dueDateStart",
                                      e.target.value,
                                    )
                                  }
                                  className="w-full px-2.5 sm:px-3 py-1.5 sm:py-2 border border-gray-300 rounded-xl sm:rounded-2xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-xs sm:text-sm"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="vencimentoate"
                                  className="flex items-center text-xs sm:text-sm font-medium text-gray-700 mb-1"
                                >
                                  <Calendar className="h-3 w-3 mr-1 flex-shrink-0" />
                                  Vencimento Até
                                </label>
                                <input
                                  id="vencimentoate"
                                  type="date"
                                  value={filters.dueDateEnd}
                                  onChange={(e) =>
                                    handleFilterChange(
                                      "dueDateEnd",
                                      e.target.value,
                                    )
                                  }
                                  className="w-full px-2.5 sm:px-3 py-1.5 sm:py-2 border border-gray-300 rounded-xl sm:rounded-2xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-xs sm:text-sm"
                                />
                              </div>
                            </div>
                            <div>
                              <label className="flex items-center text-xs sm:text-sm font-medium text-gray-700 mb-1">
                                <input
                                  type="checkbox"
                                  checked={filters.onlyNew}
                                  onChange={(e) =>
                                    setFilters({
                                      ...filters,
                                      onlyNew: e.target.checked,
                                    })
                                  }
                                  className="mr-2"
                                />
                                Apenas clientes novos (últimos 30 dias)
                              </label>
                            </div>
                            <div className="flex flex-col items-center gap-2 mt-3 sm:mt-4">
                              <button
                                onClick={clearAllFilters}
                                className="px-3 py-1.5 text-xs sm:text-sm text-gray-600 hover:text-gray-800 transition-colors flex items-center"
                              >
                                <RefreshCw className="h-3 w-3 mr-1" />
                                Limpar filtros
                              </button>
                              <button
                                onClick={() => setShowFilters(false)}
                                className="mt-2 sm:mt-4 px-3 py-1.5 text-xs sm:text-sm bg-gray-200 text-gray-700 rounded-xl sm:rounded-2xl hover:bg-gray-300 transition-colors flex items-center"
                              >
                                <X className="h-3 w-3 mr-1" />
                                Fechar
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Lista de Clientes */}
                        <div className="space-y-6">
                          {false && selectedClients.size > 0 && (
                            <div
                              id="clienteselecionadosdalistagem"
                              className="bg-blue-50 border border-blue-200 rounded-2xl p-4"
                            >
                              <h4 className="font-semibold text-blue-900 mb-3 flex items-center">
                                <CheckCircle className="h-4 w-4 mr-2" />
                                Clientes Selecionados ({selectedClients.size})
                              </h4>
                              <div className="grid grid-cols-1 gap-3 max-h-95 overflow-y-auto">
                                {availableClients
                                  .filter((client) =>
                                    selectedClients.has(client.document),
                                  )
                                  .map((client) => {
                                    const schedule = clientSchedules.get(
                                      client.document,
                                    ) || {
                                      date: "",
                                      time: "",
                                    };
                                    return (
                                      <div key={client.document}>
                                        <div className="flex items-center justify-between mb-2">
                                          <div>
                                            <span className="font-medium text-gray-900">
                                              {client.client}
                                              {client.apelido && (
                                                <span className="text-sm text-blue-600 ml-1">
                                                  ({client.apelido})
                                                </span>
                                              )}
                                            </span>
                                            <span className="text-gray-500 ml-2">
                                              ({client.document})
                                            </span>
                                          </div>
                                          <div className="text-red-600 font-medium">
                                            {formatCurrency(
                                              client.pendingValue,
                                            )}
                                          </div>
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                          <div>
                                            <label
                                              htmlFor={`visit-date-${client.document}`}
                                              className="block text-xs font-medium text-gray-600 mb-1"
                                            >
                                              Data da Visita
                                            </label>
                                            <SeletorData
                                              campo
                                              compacto
                                              id={`visit-date-${client.document}`}
                                              valor={schedule.date}
                                              onChange={(v) =>
                                                updateClientSchedule(
                                                  client.document,
                                                  "date",
                                                  v,
                                                )
                                              }
                                              min={getLocalDate()}
                                              titulo="Data da visita"
                                            />
                                          </div>
                                          <div>
                                            <label
                                              htmlFor={`visit-time-${client.document}`}
                                              className="block text-xs font-medium text-gray-600 mb-1"
                                            >
                                              Horário
                                            </label>
                                            <div className="relative">
                                              <Clock className="absolute left-2 top-1/2 transform -translate-y-1/2 h-3 w-3 text-gray-400" />
                                              <input
                                                id={`visit-time-${client.document}`}
                                                name={`visit-time-${client.document}`}
                                                type="time"
                                                value={schedule.time}
                                                onChange={(e) => {
                                                  const selectedTime =
                                                    e.target.value;
                                                  updateClientSchedule(
                                                    client.document,
                                                    "time",
                                                    selectedTime,
                                                  );
                                                  // Verificar se é um horário no passado
                                                  const selectedDate =
                                                    schedule.date;
                                                  if (
                                                    selectedDate &&
                                                    selectedTime
                                                  ) {
                                                    const [year, month, day] =
                                                      selectedDate.split("-");
                                                    const [hours, minutes] =
                                                      selectedTime.split(":");
                                                    const selectedDateTime =
                                                      new Date(
                                                        parseInt(year),
                                                        parseInt(month) - 1,
                                                        parseInt(day),
                                                        parseInt(hours),
                                                        parseInt(minutes),
                                                      );
                                                    const now = new Date();
                                                    if (
                                                      selectedDateTime <= now
                                                    ) {
                                                      // Mostrar modal de aviso
                                                      setTimeWarningData({
                                                        clientDocument:
                                                          client.document,
                                                        selectedTime:
                                                          selectedTime,
                                                        suggestedTime: "",
                                                        previousTime: "",
                                                      });
                                                      setShowTimeWarningModal(
                                                        true,
                                                      );
                                                    }
                                                  }
                                                }}
                                                className="w-full pl-7 pr-2 py-1.5 text-sm border border-gray-300 rounded-2xl focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                                              />
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                              </div>
                            </div>
                          )}

                          {/* Resumo das Visitas Selecionadas */}
                          {false && selectedClients.size > 0 && (
                            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4">
                              <h4 className="font-semibold text-blue-900 mb-3 flex items-center">
                                <CalendarDays className="h-4 w-4 mr-2" />
                                Resumo do Agendamento
                              </h4>
                              <div className="space-y-2">
                                {availableClients
                                  .filter((client) =>
                                    selectedClients.has(client.document),
                                  )
                                  .map((client) => {
                                    const schedule = clientSchedules.get(
                                      client.document,
                                    ) || {
                                      date: "",
                                      time: "",
                                    };
                                    if (!schedule.date || !schedule.time)
                                      return null;
                                    return (
                                      <div
                                        key={client.document}
                                        className="flex items-center justify-between text-sm bg-white rounded-2xl p-2"
                                      >
                                        <div>
                                          <span className="font-medium">
                                            {client.client}
                                            {client.apelido && (
                                              <span className="text-sm text-blue-600 ml-1">
                                                ({client.apelido})
                                              </span>
                                            )}
                                          </span>
                                          <span className="text-gray-500 ml-2">
                                            ({client.document})
                                          </span>
                                        </div>
                                        <div className="text-right">
                                          <div className="font-medium text-blue-600">
                                            {formatSafeDate(schedule.date)} às{" "}
                                            {schedule.time}
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                              </div>
                            </div>
                          )}

                          {/* Lista de Clientes Disponíveis */}
                          <div>
                            <div className="flex items-center justify-between mb-3 gap-2">
                              <h4 className="font-semibold text-gray-900 flex items-center text-sm sm:text-base">
                                <Users className="h-4 w-4 sm:h-5 sm:w-5 mr-1 sm:mr-2 text-blue-600 flex-shrink-0" />
                                <span className="truncate">
                                  {availableClients.length === 0
                                    ? "Nenhum cliente"
                                    : `${availableClients.length} ${
                                        availableClients.length === 1
                                          ? "cliente"
                                          : "clientes"
                                      }`}
                                </span>
                              </h4>
                              <div className="flex items-center gap-2">
                                {availableClients.length > 0 && (
                                  <label
                                    className={`relative flex items-center text-xs sm:text-sm font-medium rounded-lg transition-colors cursor-pointer
                                      ${isAllSelected ? "bg-blue-100 text-blue-700" : "text-gray-600 hover:bg-gray-50"}
                                      px-2 py-1 sm:p-2 border border-gray-300`}
                                  >
                                    <input
                                      id="select-all"
                                      type="checkbox"
                                      checked={isAllSelected}
                                      onChange={(e) =>
                                        handleSelectAll(e.target.checked)
                                      }
                                      className="sr-only"
                                    />
                                    <span className="whitespace-nowrap">
                                      Todos
                                    </span>
                                  </label>
                                )}
                                {/* Indicador de Paginação */}
                                {availableClients.length >
                                  modalClientsPerPage && (
                                  <div className="flex items-center">
                                    <button
                                      onClick={() =>
                                        setModalCurrentPage(
                                          modalCurrentPage - 1,
                                        )
                                      }
                                      disabled={modalCurrentPage === 1}
                                      className="p-1 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                      title="Página anterior"
                                    >
                                      <ChevronLeft className="h-4 w-4" />
                                    </button>
                                    <span className="px-1 sm:px-2 text-xs sm:text-sm font-medium text-gray-700 min-w-[35px] sm:min-w-[40px] text-center">
                                      {modalCurrentPage}/
                                      {Math.ceil(
                                        availableClients.length /
                                          modalClientsPerPage,
                                      )}
                                    </span>
                                    <button
                                      onClick={() =>
                                        setModalCurrentPage(
                                          modalCurrentPage + 1,
                                        )
                                      }
                                      disabled={
                                        modalCurrentPage >=
                                        Math.ceil(
                                          availableClients.length /
                                            modalClientsPerPage,
                                        )
                                      }
                                      className="p-1 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                      title="Próxima página"
                                    >
                                      <ChevronRight className="h-4 w-4" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                            {loading ? (
                              <div className="flex items-center justify-center py-12">
                                <div className="animate-spin h-8 w-8 border-4 border-blue-600 border-t-transparent rounded-full"></div>
                              </div>
                            ) : availableClients.length === 0 ? (
                              <div className="text-center py-12">
                                <Users className="h-12 w-12 text-gray-400 mx-auto mb-4" />
                                <p className="text-gray-500">
                                  {searchTerm ||
                                  Object.values(filters).some(Boolean)
                                    ? "Nenhum cliente encontrado com os filtros aplicados."
                                    : "Nenhum cliente encontrado."}
                                </p>
                              </div>
                            ) : (
                              <div className="space-y-6">
                                {(() => {
                                  // Paginação dos clientes
                                  const startIndex =
                                    (modalCurrentPage - 1) *
                                    modalClientsPerPage;
                                  const endIndex =
                                    startIndex + modalClientsPerPage;
                                  const paginatedClients =
                                    availableClients.slice(
                                      startIndex,
                                      endIndex,
                                    );

                                  // Agrupar clientes paginados por bairro
                                  const groupedClients =
                                    paginatedClients.reduce(
                                      (groups, client) => {
                                        const neighborhood =
                                          client.neighborhood || "Outros";
                                        if (!groups[neighborhood]) {
                                          groups[neighborhood] = [];
                                        }
                                        groups[neighborhood].push(client);
                                        return groups;
                                      },
                                      {} as Record<
                                        string,
                                        typeof paginatedClients
                                      >,
                                    );

                                  return Object.entries(groupedClients).map(
                                    ([neighborhood, clients]) => (
                                      <div
                                        key={neighborhood}
                                        className="mb-3 sm:mb-4"
                                      >
                                        {/* Neighborhood Header */}
                                        <div className="flex items-center mb-2 pb-1.5 border-b border-gray-200">
                                          <MapPin className="h-3 w-3 sm:h-4 sm:w-4 text-gray-500 mr-1 sm:mr-2 flex-shrink-0" />
                                          <h4 className="text-xs sm:text-sm font-medium text-gray-700 truncate">
                                            {neighborhood}
                                          </h4>
                                          <span className="ml-1 sm:ml-2 text-[10px] sm:text-xs text-gray-500 whitespace-nowrap">
                                            ({clients.length}{" "}
                                            {clients.length !== 1
                                              ? "clientes"
                                              : "cliente"}
                                            )
                                          </span>
                                        </div>
                                        {/* Client Cards */}
                                        <div className="grid grid-cols-1 gap-2 sm:gap-3">
                                          {clients.map((client) => {
                                            const isSelected =
                                              selectedClients.has(
                                                client.document,
                                              );
                                            const status =
                                              getClientStatus(client);
                                            return (
                                              <div
                                                key={client.document}
                                                className={`relative bg-white rounded-xl sm:rounded-2xl border transition-all duration-200 cursor-pointer hover:shadow-md ${
                                                  isSelected
                                                    ? "border-blue-500 bg-blue-50 shadow-md ring-2 ring-blue-200"
                                                    : "border-gray-200 hover:border-gray-300"
                                                }`}
                                                onClick={() =>
                                                  handleToggleClientSelection(
                                                    client.document,
                                                  )
                                                }
                                              >
                                                <div className="absolute top-2 sm:top-3 right-2 sm:right-3 flex items-center gap-1">
                                                  {(() => {
                                                    const clientData =
                                                      clientDataCache.get(
                                                        client.document,
                                                      );
                                                    if (
                                                      clientData?.created_at
                                                    ) {
                                                      const createdAt =
                                                        new Date(
                                                          clientData.created_at,
                                                        );
                                                      const now = new Date();
                                                      const diffDays =
                                                        Math.floor(
                                                          (now.getTime() -
                                                            createdAt.getTime()) /
                                                            (1000 *
                                                              60 *
                                                              60 *
                                                              24),
                                                        );
                                                      if (diffDays <= 30) {
                                                        return (
                                                          <span className="px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full text-[10px] sm:text-xs font-medium border bg-blue-100 text-blue-800 border-blue-200 tracking-wide">
                                                            Novo
                                                          </span>
                                                        );
                                                      }
                                                    }
                                                    return null;
                                                  })()}
                                                  <div
                                                    className={`px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full text-[10px] sm:text-xs font-medium border ${status.color}`}
                                                  >
                                                    {status.days}
                                                  </div>
                                                </div>
                                                <div className="p-2.5 sm:p-4 bg-white border-1 rounded-xl sm:rounded-2xl">
                                                  <div className="flex items-start">
                                                    <div className="flex-1 min-w-0 pr-12 sm:pr-16">
                                                      {/* Client Info */}
                                                      <div className="flex items-start justify-between mb-1.5 sm:mb-2">
                                                        <div className="min-w-0 flex-1">
                                                          <h3 className="font-semibold text-gray-900 text-sm sm:text-lg leading-tight">
                                                            <span className="sm:hidden">
                                                              {client.client
                                                                .length > 25
                                                                ? `${client.client.substring(0, 25)}...`
                                                                : client.client}
                                                            </span>
                                                            <span className="hidden sm:inline">
                                                              {client.client}
                                                            </span>
                                                          </h3>
                                                          {client.apelido && (
                                                            <p className="text-xs sm:text-sm text-blue-600 mt-0.5 sm:mt-1">
                                                              {client.apelido}
                                                            </p>
                                                          )}
                                                          <p className="text-[11px] sm:text-sm text-gray-600 mt-0.5 sm:mt-1">
                                                            {client.document}
                                                          </p>
                                                        </div>
                                                      </div>
                                                      {/* Client Details */}
                                                      <div className="space-y-1 sm:space-y-2 text-xs sm:text-sm text-gray-600">
                                                        <div className="flex items-center">
                                                          <MapPin className="h-3 w-3 sm:h-4 sm:w-4 mr-1.5 sm:mr-2 flex-shrink-0" />
                                                          <span className="truncate">
                                                            {[
                                                              client.neighborhood,
                                                              client.city,
                                                              client.address,
                                                            ]
                                                              .filter(Boolean)
                                                              .join(", ")}
                                                          </span>
                                                        </div>
                                                        <div className="flex items-center">
                                                          <DollarSign className="h-3 w-3 sm:h-4 sm:w-4 mr-1.5 sm:mr-2 flex-shrink-0" />
                                                          <span className="font-medium text-red-600">
                                                            {formatCurrency(
                                                              client.pendingValue,
                                                            )}{" "}
                                                            <span className="hidden sm:inline">
                                                              pendente
                                                            </span>
                                                          </span>
                                                        </div>
                                                      </div>
                                                    </div>
                                                  </div>
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    ),
                                  );
                                })()}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : (
                      // Etapa de confirmação - Usando os componentes existentes
                      <div className="space-y-6">
                        <div className="bg-gray-100 border border-gray-200 rounded-2xl p-3 sm:p-4">
                          <h4 className="font-semibold text-gray-800 mb-2 text-sm sm:text-base flex items-center">
                            <Calendar className="h-4 w-4 mr-2 text-gray-600" />
                            Definir Data Geral para Todos
                          </h4>
                          <div className="grid grid-cols-1">
                            <div>
                              <label
                                htmlFor="general-date-input"
                                className="sr-only"
                              >
                                Data Geral
                              </label>
                              <div className="relative">
                                <SeletorData
                                  campo
                                  id="general-date-input"
                                  valor={generalScheduleDate}
                                  onChange={handleGeneralDateChange}
                                  min={getLocalDate()}
                                  titulo="Data para todos os selecionados"
                                />
                              </div>
                            </div>
                          </div>

                          {/* Sugestões de datas permitidas */}
                          {(() => {
                            const suggestedDates = new Map<string, number>(); // date -> count
                            const selectedClientsData =
                              getSelectedClientsData();

                            // Coletar TODAS as datas permitidas configuradas para os clientes
                            selectedClientsData.forEach((client) => {
                              // Datas permitidas por cobrador + bairro→cidade.
                              const clientAllowedDates = resolveAllowedConfigs(
                                allowedVisitDates,
                                client.city,
                                client.neighborhood,
                                effectiveCollectorId,
                              );

                              clientAllowedDates.forEach((config) => {
                                // Calcular as próximas 3 ocorrências do dia permitido
                                const today = new Date();
                                const currentYear = today.getFullYear();
                                const currentMonth = today.getMonth();
                                const currentDay = today.getDate();

                                // Mês atual
                                if (config.allowed_date >= currentDay) {
                                  const date = new Date(
                                    currentYear,
                                    currentMonth,
                                    config.allowed_date,
                                  );
                                  if (date.getDate() === config.allowed_date) {
                                    const dateStr = todayLocalStr(date);
                                    suggestedDates.set(
                                      dateStr,
                                      (suggestedDates.get(dateStr) || 0) + 1,
                                    );
                                  }
                                }

                                // Próximo mês
                                const nextMonthDate = new Date(
                                  currentYear,
                                  currentMonth + 1,
                                  config.allowed_date,
                                );
                                if (
                                  nextMonthDate.getDate() ===
                                  config.allowed_date
                                ) {
                                  const dateStr = todayLocalStr(nextMonthDate);
                                  suggestedDates.set(
                                    dateStr,
                                    (suggestedDates.get(dateStr) || 0) + 1,
                                  );
                                }

                                // Mês seguinte ao próximo
                                const nextNextMonthDate = new Date(
                                  currentYear,
                                  currentMonth + 2,
                                  config.allowed_date,
                                );
                                if (
                                  nextNextMonthDate.getDate() ===
                                  config.allowed_date
                                ) {
                                  const dateStr = todayLocalStr(nextNextMonthDate);
                                  suggestedDates.set(
                                    dateStr,
                                    (suggestedDates.get(dateStr) || 0) + 1,
                                  );
                                }
                              });
                            });

                            if (suggestedDates.size > 0) {
                              const sortedDates = Array.from(
                                suggestedDates,
                              ).sort(([dateA], [dateB]) =>
                                dateA.localeCompare(dateB),
                              );

                              return (
                                <div className="mt-3 pt-3 border-t border-gray-300">
                                  <p className="text-xs sm:text-sm text-gray-700 mb-2 font-medium">
                                    Datas permitidas:
                                  </p>
                                  <div className="flex flex-wrap gap-2">
                                    {sortedDates.map(
                                      ([date, clientWithDateCount]) => {
                                        // Verificar se é domingo
                                        const [year, month, day] = date
                                          .split("-")
                                          .map(Number);
                                        const dateObj = new Date(
                                          year,
                                          month - 1,
                                          day,
                                        );
                                        const isSunday = dateObj.getDay() === 0;

                                        // Contar visitas já agendadas para esta data
                                        const visitsOnThisDate =
                                          allVisits.filter(
                                            (visit) =>
                                              visit.scheduledDate === date &&
                                              visit.status !== "reagendada" &&
                                              visit.status !== "cancelada",
                                          ).length;

                                        return (
                                          <button
                                            key={date}
                                            onClick={() =>
                                              handleGeneralDateChange(date)
                                            }
                                            className={`px-3 py-1.5 text-xs sm:text-sm rounded-lg transition-colors font-medium relative ${
                                              isSunday
                                                ? "bg-yellow-100 border border-yellow-400 text-yellow-800 hover:bg-yellow-200"
                                                : "bg-white border border-blue-300 text-blue-700 hover:bg-blue-50"
                                            }`}
                                            title={`${clientWithDateCount} cliente${clientWithDateCount !== 1 ? "s" : ""} com esta data permitida. ${visitsOnThisDate} visita${visitsOnThisDate !== 1 ? "s" : ""} já agendada${visitsOnThisDate !== 1 ? "s" : ""}.${isSunday ? " (Domingo!)" : ""}`}
                                          >
                                            {formatSafeDate(date)}
                                            {isSunday && (
                                              <span className="ml-1 text-yellow-600">
                                                ⚠️
                                              </span>
                                            )}
                                            {visitsOnThisDate > 0 && (
                                              <span
                                                className={`ml-1 inline-flex items-center justify-center w-5 h-5 text-[10px] sm:text-xs rounded-full ${
                                                  isSunday
                                                    ? "bg-yellow-300 text-yellow-900"
                                                    : "bg-blue-200 text-blue-700"
                                                }`}
                                              >
                                                {visitsOnThisDate}
                                              </span>
                                            )}
                                          </button>
                                        );
                                      },
                                    )}
                                  </div>
                                </div>
                              );
                            }
                            return null;
                          })()}
                        </div>
                        {/* Lista de Clientes Selecionados - Mesmo conteúdo do componente principal */}
                        {selectedClients.size > 0 && (
                          <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3 sm:p-4">
                            <h4 className="font-semibold text-blue-900 mb-2 sm:mb-3 flex items-center text-sm sm:text-base">
                              <CheckCircle className="h-4 w-4 mr-2" />
                              Clientes Selecionados ({selectedClients.size})
                            </h4>
                            <div className="grid grid-cols-1 gap-2 sm:gap-3 max-h-95 overflow-y-auto">
                              {availableClients
                                .filter((client) =>
                                  selectedClients.has(client.document),
                                )
                                .map((client) => {
                                  const schedule = clientSchedules.get(
                                    client.document,
                                  ) || {
                                    date: "",
                                    time: "",
                                  };

                                  // Verificar se a data agendada é domingo
                                  const isSunday = schedule.date
                                    ? (() => {
                                        const [year, month, day] = schedule.date
                                          .split("-")
                                          .map(Number);
                                        const date = new Date(
                                          year,
                                          month - 1,
                                          day,
                                        );
                                        return date.getDay() === 0;
                                      })()
                                    : false;

                                  return (
                                    <div
                                      key={client.document}
                                      className={`rounded-xl sm:rounded-2xl p-2 sm:p-3 border ${
                                        isSunday
                                          ? "bg-orange-50 border-orange-300"
                                          : "bg-white border-gray-200"
                                      }`}
                                    >
                                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-2 gap-1 sm:gap-0">
                                        <div className="min-w-0">
                                          <span className="font-medium text-gray-900 text-xs sm:text-sm block truncate">
                                            {client.client.length > 30
                                              ? `${client.client.substring(0, 30)}...`
                                              : client.client}
                                            {client.apelido && (
                                              <span className="text-[10px] sm:text-sm text-blue-600 ml-1">
                                                ({client.apelido})
                                              </span>
                                            )}
                                          </span>
                                          <span className="text-gray-500 text-[10px] sm:text-sm block sm:inline sm:ml-2">
                                            {client.document}
                                          </span>
                                        </div>
                                        <div className="text-left sm:text-right flex-shrink-0">
                                          <div className="text-[11px] sm:text-sm text-gray-600">
                                            {formatSafeDate(schedule.date)} às{" "}
                                            {schedule.time}
                                          </div>
                                        </div>
                                      </div>
                                      <div className="grid grid-cols-2 gap-2 sm:gap-4">
                                        <div>
                                          <div className="flex items-center gap-1">
                                            <div className="min-w-0 flex-1">
                                            <SeletorData
                                              campo
                                              compacto
                                              id={`date-input-${client.document}`}
                                              valor={schedule.date}
                                              titulo="Data da visita"
                                              onChange={(valorData) => {
                                                const newSchedules = new Map(
                                                  clientSchedules,
                                                );
                                                newSchedules.set(
                                                  client.document,
                                                  {
                                                    ...schedule,
                                                    date: valorData,
                                                  },
                                                );
                                                setClientSchedules(
                                                  newSchedules,
                                                );

                                                // Recalcular se é domingo
                                                const newSundayVisits = new Set(
                                                  sundayVisits,
                                                );

                                                // Parsear data corretamente para evitar problemas de timezone
                                                const [year, month, day] =
                                                  valorData
                                                    .split("-")
                                                    .map(Number);
                                                const date = new Date(
                                                  year,
                                                  month - 1,
                                                  day,
                                                );
                                                const dayOfWeek = date.getDay(); // 0 = Domingo, 1 = Segunda, ..., 6 = Sábado

                                                if (dayOfWeek === 0) {
                                                  newSundayVisits.add(
                                                    client.document,
                                                  );

                                                  // Mostrar notificação
                                                  triggerNotification(
                                                    `⚠️ Atenção: Visita de ${client.client} agendada para DOMINGO (${formatSafeDate(valorData)})`,
                                                    "info",
                                                  );
                                                } else {
                                                  newSundayVisits.delete(
                                                    client.document,
                                                  );
                                                }

                                                setSundayVisits(
                                                  newSundayVisits,
                                                );
                                              }}
                                            />
                                            </div>
                                          </div>
                                        </div>
                                        <div>
                                          <div className="flex items-center gap-1">
                                            <Clock className="h-3 w-3 text-gray-400 flex-shrink-0" />
                                            <input
                                              id={`time-input-${client.document}`}
                                              type="time"
                                              value={schedule.time}
                                              onChange={(e) => {
                                                const newSchedules = new Map(
                                                  clientSchedules,
                                                );
                                                newSchedules.set(
                                                  client.document,
                                                  {
                                                    ...schedule,
                                                    time: e.target.value,
                                                  },
                                                );
                                                setClientSchedules(
                                                  newSchedules,
                                                );
                                              }}
                                              className="w-full text-[11px] sm:text-sm border border-gray-300 rounded-lg sm:rounded-2xl px-1.5 sm:px-2 py-1 focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                                            />
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                            </div>
                          </div>
                        )}

                        {/* Resumo dos Agendamentos - Mesmo conteúdo do componente principal */}
                        {selectedClients.size > 0 && (
                          <div className="bg-blue-50 border border-blue-200 rounded-xl sm:rounded-2xl p-3 sm:p-4">
                            <h3 className="font-semibold text-gray-900 mb-2 sm:mb-3 flex items-center text-sm sm:text-base">
                              <Calendar className="h-3 w-3 sm:h-4 sm:w-4 mr-1.5 sm:mr-2 flex-shrink-0" />
                              Resumo dos Agendamentos
                            </h3>
                            <div className="space-y-1.5 sm:space-y-2">
                              {getSelectedClientsData().map((client) => {
                                const schedule = clientSchedules.get(
                                  client.document,
                                ) || {
                                  date: selectedDate,
                                  time: selectedTime,
                                };
                                return (
                                  <div
                                    key={client.document}
                                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-0 text-xs sm:text-sm bg-white rounded-lg sm:rounded-2xl p-2 sm:p-2.5"
                                  >
                                    <div className="min-w-0">
                                      <span className="font-medium text-gray-900 block truncate">
                                        {client.client.length > 30
                                          ? `${client.client.substring(0, 30)}...`
                                          : client.client}
                                        {client.apelido && (
                                          <span className="text-[10px] sm:text-sm text-blue-600 ml-1">
                                            ({client.apelido})
                                          </span>
                                        )}
                                      </span>
                                      <span className="text-gray-500 text-[10px] sm:text-xs block sm:inline sm:ml-2">
                                        {client.document}
                                      </span>
                                    </div>
                                    <div className="text-left sm:text-right flex-shrink-0">
                                      <div className="font-medium text-blue-600 text-[11px] sm:text-sm whitespace-nowrap">
                                        {formatSafeDate(schedule.date)} às{" "}
                                        {schedule.time}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Aviso de Visitas em Domingo */}
                        {sundayVisits.size > 0 && (
                          <div className="bg-orange-50 border-2 border-orange-300 rounded-xl sm:rounded-2xl p-3 sm:p-4">
                            <div className="flex-1 min-w-0">
                              <h4 className="font-semibold text-orange-900 text-center sm:text-2xl mb-1.5 sm:mb-2">
                                Existe visitas agendadas para domingo!
                              </h4>
                              <p className="text-xs sm:text-sm text-justify text-orange-800 mb-2 sm:mb-3">
                                {sundayVisits.size === 1
                                  ? "Uma visita foi agendada"
                                  : `${sundayVisits.size} visitas foram agendadas`}{" "}
                                para um <strong>domingo</strong> devido à
                                configuração de data automática. Verifique se
                                deseja manter essa data ou ajustá-la
                                manualmente.
                              </p>
                              <div className="space-y-1.5 sm:space-y-2">
                                {getSelectedClientsData()
                                  .filter((client) =>
                                    sundayVisits.has(client.document),
                                  )
                                  .map((client) => {
                                    const schedule = clientSchedules.get(
                                      client.document,
                                    ) || { date: "", time: "" };
                                    return (
                                      <div
                                        key={client.document}
                                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-0 text-xs sm:text-sm bg-white rounded-lg sm:rounded-xl p-2 sm:p-3 border border-orange-200"
                                      >
                                        <div className="flex items-start sm:items-center min-w-0">
                                          <AlertTriangle className="h-3 w-3 sm:h-4 sm:w-4 text-orange-500 mr-1.5 sm:mr-2 flex-shrink-0 mt-0.5 sm:mt-0" />
                                          <div className="min-w-0 flex-1">
                                            <span className="font-medium text-gray-900 block truncate text-xs sm:text-sm">
                                              {client.client.length > 25
                                                ? `${client.client.substring(0, 25)}...`
                                                : client.client}
                                              {client.apelido && (
                                                <span className="text-[10px] sm:text-sm text-blue-600 ml-1">
                                                  ({client.apelido})
                                                </span>
                                              )}
                                            </span>
                                            <div className="text-[10px] sm:text-xs text-gray-500 truncate">
                                              {client.city} -{" "}
                                              {client.neighborhood}
                                            </div>
                                          </div>
                                        </div>
                                        <div className="text-left sm:text-right flex-shrink-0 ml-5 sm:ml-0">
                                          <div className="font-semibold text-orange-700 text-[11px] sm:text-sm whitespace-nowrap">
                                            {formatSafeDate(schedule.date)}
                                          </div>
                                          <div className="text-[10px] sm:text-xs text-orange-600">
                                            Domingo
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                              </div>
                              <div className="mt-2 sm:mt-3 text-[10px] sm:text-xs text-orange-700 bg-orange-100 rounded-md sm:rounded-lg p-1.5 sm:p-2">
                                <strong>Dica:</strong> Você pode ajustar a data
                                individualmente na lista acima, ou configurar um
                                dia diferente nas "Datas Permitidas" para evitar
                                domingos.
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <div className="px-4 lg:px-6 py-4 border-t border-gray-200 bg-white rounded-b-2xl flex-shrink-0">
                  {/* Mobile: Layout em duas linhas */}
                  <div className="sm:hidden space-y-3">
                    {/* Primeira linha mobile: Limpar e Cancelar */}
                    <div className="flex flex-row items-center justify-start space-x-4">
                      <button
                        onClick={() => {
                          setSelectedClients(new Set());
                          setClientSchedules(new Map());
                          setNotes("");
                          clearAllFilters();
                          setCurrentPage(1);
                          setClientsCurrentPage(1);
                          setModalCurrentPage(1);
                          setModalStep("selection");
                        }}
                        className="w-full px-4 py-2 border border-gray-300 text-gray-700 rounded-2xl hover:bg-gray-50 transition-colors flex items-center justify-center"
                      >
                        <RefreshCw className="h-4 w-4 mr-2" />
                        Limpar
                      </button>
                      <button
                        onClick={() => {
                          setShowScheduleModal(false);
                          setModalStep("selection");
                        }}
                        className="w-full px-4 py-2 border border-gray-300 text-gray-700 rounded-2xl hover:bg-gray-50 transition-colors flex items-center justify-center"
                      >
                        <X className="h-4 w-4 mr-2" />
                        Cancelar
                      </button>
                    </div>

                    {/* Segunda linha mobile: Botões de ação */}
                    <div className="flex flex-col items-stretch justify-end space-y-2">
                      {modalStep === "confirmation" && (
                        <button
                          onClick={() => setModalStep("selection")}
                          className="w-full sm:w-auto px-4 py-2 border border-gray-300 text-gray-700 rounded-2xl hover:bg-gray-50 transition-colors flex items-center justify-center"
                        >
                          <ChevronLeft className="h-4 w-4 mr-2" />
                          Voltar
                        </button>
                      )}
                      {modalStep === "selection" ? (
                        <button
                          onClick={() => setModalStep("confirmation")}
                          disabled={selectedClients.size === 0}
                          className="w-full sm:w-auto px-6 py-2 bg-gradient-to-r from-blue-600 to-indigo-500 text-white rounded-2xl hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 font-semibold flex items-center justify-center"
                        >
                          <ChevronRight className="h-4 w-4 mr-2" />
                          Avançar
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            handleScheduleVisit();
                            setShowScheduleModal(false);
                            setModalStep("selection");
                          }}
                          disabled={selectedClients.size === 0 || loading}
                          className="w-full sm:w-auto px-6 py-2 bg-gradient-to-r from-blue-600 to-indigo-500 text-white rounded-2xl hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 font-semibold flex items-center justify-center"
                        >
                          {loading ? (
                            <div className="animate-spin h-4 w-4 border border-white border-t-transparent rounded-full mr-2"></div>
                          ) : (
                            <CheckCircle className="h-4 w-4 mr-2" />
                          )}
                          {loading
                            ? "Agendando..."
                            : `Confirmar ${selectedClients.size} Visita${selectedClients.size > 1 ? "s" : ""}`}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Desktop: Layout em uma linha */}
                  <div className="hidden sm:flex items-center justify-between">
                    {/* Lado esquerdo: Limpar e Cancelar */}
                    <div className="flex items-center space-x-4">
                      <button
                        onClick={() => {
                          setSelectedClients(new Set());
                          setClientSchedules(new Map());
                          setNotes("");
                          clearAllFilters();
                          setCurrentPage(1);
                          setClientsCurrentPage(1);
                          setModalCurrentPage(1);
                          setModalStep("selection");
                        }}
                        className="px-4 py-2 border border-gray-300 text-gray-700 rounded-2xl hover:bg-gray-50 transition-colors flex items-center justify-center"
                      >
                        <RefreshCw className="h-4 w-4 mr-2" />
                        Limpar
                      </button>
                      <button
                        onClick={() => {
                          setShowScheduleModal(false);
                          setModalStep("selection");
                        }}
                        className="px-4 py-2 border border-gray-300 text-gray-700 rounded-2xl hover:bg-gray-50 transition-colors flex items-center justify-center"
                      >
                        <X className="h-4 w-4 mr-2" />
                        Cancelar
                      </button>
                    </div>

                    {/* Lado direito: Botões de ação */}
                    <div className="flex items-center space-x-4">
                      {modalStep === "confirmation" && (
                        <button
                          onClick={() => setModalStep("selection")}
                          className="px-4 py-2 border border-gray-300 text-gray-700 rounded-2xl hover:bg-gray-50 transition-colors flex items-center justify-center"
                        >
                          <ChevronLeft className="h-4 w-4 mr-2" />
                          Voltar
                        </button>
                      )}
                      {modalStep === "selection" ? (
                        <button
                          onClick={() => setModalStep("confirmation")}
                          disabled={selectedClients.size === 0}
                          className="px-6 py-2 bg-gradient-to-r from-blue-600 to-indigo-500 text-white rounded-2xl hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 font-semibold flex items-center justify-center"
                        >
                          <ChevronRight className="h-4 w-4 mr-2" />
                          Avançar
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            handleScheduleVisit();
                            setShowScheduleModal(false);
                            setModalStep("selection");
                          }}
                          disabled={selectedClients.size === 0 || loading}
                          className="px-6 py-2 bg-gradient-to-r from-blue-600 to-indigo-500 text-white rounded-2xl hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 font-semibold flex items-center justify-center"
                        >
                          {loading ? (
                            <div className="animate-spin h-4 w-4 border border-white border-t-transparent rounded-full mr-2"></div>
                          ) : (
                            <CheckCircle className="h-4 w-4 mr-2" />
                          )}
                          {loading
                            ? "Agendando..."
                            : `Confirmar ${selectedClients.size} Visita${selectedClients.size > 1 ? "s" : ""}`}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* DateValidationModal */}
        <DateValidationModal
          isOpen={showDateValidationModal}
          onClose={() => setShowDateValidationModal(false)}
          message={dateValidationMessage}
        />

        {/* Modal de Conflito de Visitas */}
        <ConfirmationModal
          isOpen={showConflictModal}
          onClose={() => {
            setShowConflictModal(false);
            setConflictData([]);
          }}
          onConfirm={continueWithScheduling}
          title="⚠️ Conflito Detectado!"
          message={
            <div>
              <p className="mb-3">
                As seguintes visitas <strong>já estão agendadas</strong>:
              </p>
              <ul className="space-y-2 mb-4">
                {conflictData.map((conflict, idx) => (
                  <li key={idx} className="flex items-center text-sm">
                    <span className="mr-2">•</span>
                    <strong>{conflict.clientName}</strong>
                    <span className="ml-1 text-gray-600">
                      em {formatSafeDate(conflict.date)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-sm">
                Deseja continuar mesmo assim? Isso criará visitas duplicadas.
              </p>
            </div>
          }
          confirmButtonText="Continuar Mesmo Assim"
          cancelButtonText="Cancelar"
        />
      </div>

      {/* Botão Flutuante para Agendar Nova Visita - Renderizado via Portal */}
      {createPortal(
        <button
          onClick={() => {
            setShowScheduleModal(true);
            setModalCurrentPage(1);
            setModalStep("selection");
          }}
          className="shadow-xl fixed bottom-6 right-6 w-14 h-14 bg-blue-600 text-white rounded-full hover:bg-blue-700 transition-all duration-200 flex items-center justify-center z-50 hover:scale-110"
          title="Agendar Nova Visita"
        >
          <Plus className="h-6 w-6" />
        </button>,
        document.body,
      )}

      <Notification
        message={notificationMessage}
        type={notificationType}
        show={showNotification}
      />
    </>
  );
};

export default VisitScheduler;
