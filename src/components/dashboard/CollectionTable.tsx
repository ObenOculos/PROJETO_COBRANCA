import React, {
  useState,
  useMemo,
  useImperativeHandle,
} from "react";
import * as XLSX from "xlsx";
import { createPortal } from "react-dom";
import {
  Eye,
  Clock,
  AlertCircle,
  MapPin,
  User,
  Loader2,
  DollarSign,
  TrendingUp,
  TrendingDown,
  Filter,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  MoreHorizontal,
  Check,
  Trash2,
  FileDown,
  XCircle,
} from "lucide-react";
import { Collection, ClientGroup, UserType } from "../../types";
import Pagination from "../common/Pagination";
import {
  formatCurrency,
  parseAndFormatDate,
  calculateOverdueDays,
} from "../../utils/formatters";
import {
  clientBalanceSplit,
  foraDaCobrancaCliente,
  getClientPaymentStatus,
  totalEmCheque,
  valorPerda,
} from "../../filters/clientStatus";
import { SaldoAberto } from "../common/SaldoAberto";
import { countVendas, resolveSaleKey } from "../../filters/sales";
import ClientDetailModal from "./ClientDetailModal";
import ConfirmationModal from "../common/ConfirmationModal";
import { useCollection } from "../../contexts/CollectionContext";

import DeleteSalesModal from "./DeleteSalesModal";

interface CollectionTableProps {
  collections: Collection[];
  userType: UserType;
  showGrouped?: boolean;
  collectorId?: string;
  showFilterBar?: boolean;
  onToggleFilterBar?: () => void;
}

export interface CollectionTableRef {
  openSaleDetails: (saleNumber: number, clientDocument: string) => void;
}

export const CollectionTable = React.forwardRef<
  CollectionTableRef,
  CollectionTableProps
>(
  (
    {
      collections,
      userType,
      showGrouped = true,
      collectorId,
      showFilterBar,
      onToggleFilterBar,
    },
    ref,
  ) => {
    const {
      getClientGroups,
      loading,
      cancelarVendas,
      cancelarClientes,
      acordoAtivoOverdueMap,
      enderecosAtuais,
    } = useCollection();
    // Endereco atual (enderecos_historico) vem do contexto, ja paginado.
    // Antes esta tela fazia a propria consulta, sem paginar: so os 1.000
    // primeiros clientes (de ~15 mil) ganhavam o endereco atualizado.
    const currentAddresses = enderecosAtuais;

    const [selectedClientGroup, setSelectedClientGroup] =
      useState<ClientGroup | null>(null);
    const [isClientModalOpen, setIsClientModalOpen] = useState(false);

    // State for delete confirmation modal
    const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
    const [clientToDelete, setClientToDelete] = useState<ClientGroup | null>(
      null,
    );
    const [isDeleteMode, setIsDeleteMode] = useState(false);
    const [menuCabecalhoAberto, setMenuCabecalhoAberto] = useState(false);
    const [avisoCancelamento, setAvisoCancelamento] = useState<string | null>(
      null,
    );
    const [selectedClients, setSelectedClients] = useState<Set<string>>(
      new Set(),
    );
    const [showActivationModal, setShowActivationModal] = useState(false);
    const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
    const [bulkMotivo, setBulkMotivo] = useState("");
    const [bulkMotivoErro, setBulkMotivoErro] = useState(false);

    useImperativeHandle(ref, () => ({
      // Abre a ficha do cliente ja na venda (unificacao, etapa 2: a janela
      // de detalhe da venda foi aposentada).
      openSaleDetails: (saleNumber: number, clientDocument: string) => {
        abrirFicha(clientDocument, saleNumber);
      },
    }));

    const handleConfirmDeleteSales = async (
      selectedSaleNumbers: number[],
      motivo: string,
    ) => {
      if (clientToDelete && selectedSaleNumbers.length > 0 && motivo) {
        try {
          await cancelarVendas(
            clientToDelete.document,
            selectedSaleNumbers,
            motivo,
          );
        } catch (error) {
          console.error("Erro ao cancelar vendas:", error);
        }
        setClientToDelete(null);
        setShowDeleteConfirmation(false);
      }
    };

    const handleCancelDelete = () => {
      setClientToDelete(null);
      setShowDeleteConfirmation(false);
    };

    // Paginação
    const [currentPage, setCurrentPage] = useState(1);
    const [itemsPerPage, setItemsPerPage] = useState(10);

    // Estados para classificação
    const [sortField, setSortField] = useState<
      "cliente" | "valor" | "vencimento" | "status" | "cidade"
    >("vencimento");
    const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

    // Estados para filtros
    const [statusFilter, setStatusFilter] = useState<string>("");
    const [showFilters, setShowFilters] = useState(false);
    const [showSortOptions, setShowSortOptions] = useState(false);

    const [isMobile, setIsMobile] = useState(
      typeof window !== "undefined" && window.innerWidth < 640,
    );

    React.useEffect(() => {
      const handleResize = () => {
        const mobile = window.innerWidth < 640;
        setIsMobile(mobile);
      };

      window.addEventListener("resize", handleResize);
      return () => {
        window.removeEventListener("resize", handleResize);
      };
    }, []);

    const handleSort = (field: typeof sortField) => {
      if (sortField === field) {
        setSortDirection(sortDirection === "asc" ? "desc" : "asc");
      } else {
        setSortField(field);
        setSortDirection("asc");
      }
    };

    const getSortIcon = (field: typeof sortField) => {
      if (sortField !== field) {
        return <ArrowUpDown className="h-4 w-4 text-gray-400" />;
      }
      return sortDirection === "asc" ? (
        <ArrowUp className="h-4 w-4 text-white" />
      ) : (
        <ArrowDown className="h-4 w-4 text-white" />
      );
    };

    const handleViewClient = (clientGroup: ClientGroup) => {
      setSelectedClientGroup(clientGroup);
      setIsClientModalOpen(true);
    };

    const handleCloseClientModal = () => {
      setSelectedClientGroup(null);
      setIsClientModalOpen(false);
      setVendaInicialFicha(undefined);
    };

    // Ficha do cliente a partir do documento (a lista por venda nao guarda o
    // ClientGroup completo). Devolve false se o cliente nao esta carregado.
    const [vendaInicialFicha, setVendaInicialFicha] = useState<
      number | undefined
    >(undefined);
    const abrirFicha = (documento: string, venda?: number): boolean => {
      const grupo = clientGroups.find((cg) => cg.document === documento);
      if (!grupo) return false;
      setVendaInicialFicha(venda);
      handleViewClient(grupo);
      return true;
    };

    const handleExportXLSX = () => {
      // The report should now reflect the currently applied filters.
      // It will use the 'collections' prop, which is the filtered data.
      const reportData = collections.map((c) => ({
        Cliente: c.cliente,
        Documento: c.documento,
        Cobrador: c.nome_da_loja,
        "Venda Nº": resolveSaleKey(c) || "",
        "Parcela Nº": c.parcela,
        "Data de Lançamento": parseAndFormatDate(c.data_lancamento),
        "Data Vencimento": parseAndFormatDate(c.data_vencimento),
        "Data Recebimento": parseAndFormatDate(c.data_de_recebimento),
        "Dias em Atraso":
          c.status?.toLowerCase().includes("pago") ||
          c.valor_recebido >= c.valor_original
            ? 0
            : calculateOverdueDays(c.data_vencimento),
        "Valor Original": c.valor_original,
        "Valor Recebido": c.valor_recebido,
        Status: c.status,
      }));

      // Create a worksheet from the formatted data
      const worksheet = XLSX.utils.json_to_sheet(reportData);

      // Update column widths to match new order
      worksheet["!cols"] = [
        { wch: 35 }, // Cliente
        { wch: 18 }, // Documento
        { wch: 25 }, // Cobrador
        { wch: 10 }, // Venda Nº
        { wch: 12 }, // Parcela Nº
        { wch: 18 }, // Data de Lançamento
        { wch: 18 }, // Data Vencimento
        { wch: 18 }, // Data Recebimento
        { wch: 15 }, // Dias em Atraso
        { wch: 15 }, // Valor Original
        { wch: 15 }, // Valor Recebido
        { wch: 12 }, // Status
      ];

      // Create a new workbook and append the worksheet
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        workbook,
        worksheet,
        "Relatório de Cobranças Filtrado",
      );

      // Generate and trigger the download of the XLSX file
      XLSX.writeFile(workbook, "Relatorio_Cobrancas_Filtrado.xlsx");
    };

    const handleToggleSelectAll = (paginatedGroups: { document: string }[]) => {
      if (selectedClients.size === paginatedGroups.length) {
        setSelectedClients(new Set());
      } else {
        const allClientDocs = new Set(paginatedGroups.map((g) => g.document));
        setSelectedClients(allClientDocs);
      }
    };

    const handleToggleClientSelection = (clientDocument: string) => {
      const newSelection = new Set(selectedClients);
      if (newSelection.has(clientDocument)) {
        newSelection.delete(clientDocument);
      } else {
        newSelection.add(clientDocument);
      }
      setSelectedClients(newSelection);
    };

    const handleBulkDeleteConfirm = async () => {
      if (selectedClients.size === 0) return;
      if (!bulkMotivo.trim()) {
        setBulkMotivoErro(true);
        return;
      }
      try {
        const { pulados } = await cancelarClientes(
          Array.from(selectedClients),
          bulkMotivo.trim(),
        );
        // Item 89: cliente com acordo ativo nao e cancelado -- avisa quem.
        if (pulados.length > 0) {
          const nomes = pulados.map(
            (doc) =>
              clientGroups.find((g) => g.document === doc)?.client ?? doc,
          );
          setAvisoCancelamento(
            `${pulados.length} cliente${pulados.length !== 1 ? "s" : ""} com acordo ativo não ${pulados.length !== 1 ? "foram cancelados" : "foi cancelado"} (cancele o acordo antes): ${nomes.join(", ")}.`,
          );
        } else {
          setAvisoCancelamento(null);
        }
        setSelectedClients(new Set());
        setIsDeleteMode(false);
      } catch (error) {
        console.error("Erro ao cancelar clientes em massa:", error);
      } finally {
        setShowBulkDeleteModal(false);
        setBulkMotivo("");
        setBulkMotivoErro(false);
      }
    };

    // Mensagem do cancelamento em massa, com o motivo obrigatorio.
    const bulkCancelMessage = (
      <div className="space-y-3">
        <p>
          As vendas ativas de {selectedClients.size} cliente(s) ficam como{" "}
          <strong>Canceladas</strong> e saem da cobrança. Pagamentos
          recebidos, visitas realizadas e histórico são mantidos.
        </p>
        <p className="text-xs text-gray-500">
          Cancele também no ERP. Enquanto o ERP não cancelar, a venda segue
          cancelada aqui e aparece em Pedidos › Divergências. Cliente com acordo
          ativo não é cancelado (cancele o acordo antes).
        </p>
        <label className="block text-sm font-semibold text-gray-700">
          Motivo do cancelamento <span className="text-red-600">*</span>
          <textarea
            value={bulkMotivo}
            onChange={(e) => {
              setBulkMotivo(e.target.value);
              setBulkMotivoErro(false);
            }}
            rows={2}
            className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-2xl text-sm font-normal"
          />
        </label>
        {bulkMotivoErro && (
          <p className="text-sm text-red-600">Informe o motivo.</p>
        )}
      </div>
    );

    // Para gerentes, criar grupos de clientes baseados nas collections filtradas
    const clientGroups = useMemo(() => {
      if (collections.length === 0) return [];

      if (userType === "manager") {
        const groupsMap = new Map<string, ClientGroup>();

        collections.forEach((collection) => {
          const key = (collection.documento || collection.cliente || "").trim();
          if (!key) return;

          if (!groupsMap.has(key)) {
            const historicalAddress = currentAddresses.get(
              collection.documento || "",
            );

            groupsMap.set(key, {
              clientId: key,
              client: collection.cliente || "Cliente não informado",
              document: collection.documento || "",
              phone: collection.telefone || "",
              mobile: collection.celular || "",
              address: historicalAddress
                ? `${historicalAddress.logradouro || ""}, ${historicalAddress.numero || ""}`.trim()
                : `${collection.endereco || ""}, ${collection.numero || ""}`.trim(),
              number: historicalAddress
                ? historicalAddress.numero || ""
                : collection.numero || "",
              neighborhood: historicalAddress
                ? historicalAddress.bairro || ""
                : collection.bairro || "",
              city: historicalAddress
                ? historicalAddress.cidade || ""
                : collection.cidade || "",
              state: historicalAddress
                ? historicalAddress.estado || ""
                : collection.estado || "",
              totalValue: 0,
              totalReceived: 0,
              totalDiscount: 0,
              pendingValue: 0,
              sales: [],
            });
          }

          const clientGroup = groupsMap.get(key)!;
          const saleKey = resolveSaleKey(collection);
          let saleGroup = clientGroup.sales.find(
            (s) => s.saleNumber === saleKey,
          );

          if (!saleGroup) {
            saleGroup = {
              saleNumber: saleKey,
              titleNumber: collection.numero_titulo || 0,
              description: collection.descricao || "",
              installments: [],
              totalValue: 0,
              totalReceived: 0,
              pendingValue: 0,
              saleStatus: "pending" as const,
              payments: [],
              clientDocument: collection.documento || "",
            };
            clientGroup.sales.push(saleGroup);
          }
          saleGroup.installments.push(collection);
        });

        groupsMap.forEach((clientGroup) => {
          const roundTo2Decimals = (num: number) =>
            Math.round((num + Number.EPSILON) * 100) / 100;

          let clientTotalDiscount = 0;

          clientGroup.sales.forEach((saleGroup) => {
            const saleTotalValue = saleGroup.installments.reduce(
              (sum, inst) => sum + (inst.valor_original || 0),
              0,
            );
            const saleTotalReceived = saleGroup.installments.reduce(
              (sum, inst) => sum + (inst.valor_recebido || 0),
              0,
            );
            const saleTotalDiscount = saleGroup.installments.reduce(
              (sum, inst) => sum + (inst.desconto || 0),
              0,
            );

            saleGroup.totalValue = roundTo2Decimals(saleTotalValue);
            saleGroup.totalReceived = roundTo2Decimals(saleTotalReceived);
            saleGroup.totalDiscount = roundTo2Decimals(saleTotalDiscount);
            saleGroup.pendingValue = roundTo2Decimals(
              saleTotalValue - saleTotalReceived - saleTotalDiscount,
            );

            const effectiveSalePaid = saleTotalReceived + saleTotalDiscount;
            saleGroup.saleStatus =
              effectiveSalePaid === 0
                ? "pending"
                : saleGroup.pendingValue <= 0.01
                  ? "fully_paid"
                  : "partially_paid";

            clientTotalDiscount += saleGroup.totalDiscount;
          });

          const clientTotalValue = clientGroup.sales.reduce(
            (sum, sale) => sum + sale.totalValue,
            0,
          );
          const clientTotalReceived = clientGroup.sales.reduce(
            (sum, sale) => sum + sale.totalReceived,
            0,
          );

          clientGroup.totalValue = roundTo2Decimals(clientTotalValue);
          clientGroup.totalReceived = roundTo2Decimals(clientTotalReceived);
          clientGroup.totalDiscount = roundTo2Decimals(clientTotalDiscount);
          clientGroup.pendingValue = roundTo2Decimals(
            clientTotalValue - clientTotalReceived - clientTotalDiscount,
          );
        });

        return Array.from(groupsMap.values());
      } else {
        return getClientGroups(collectorId);
      }
    }, [userType, collections, getClientGroups, collectorId, currentAddresses]);

    const filteredClientGroups = useMemo(() => {
      if (!showGrouped || collections.length === 0) return [];

      // Optimize by using Set lookup which is O(1) instead of array.includes O(n)
      const collectionIds = new Set(collections.map((c) => c.id_parcela));

      let groups = clientGroups.filter((group) => {
        // Early return if group has no sales
        if (!group.sales || group.sales.length === 0) return false;

        return group.sales.some((sale) =>
          sale.installments.some((inst) => collectionIds.has(inst.id_parcela)),
        );
      });

      return groups;
    }, [showGrouped, clientGroups, collections]);

    // Paginação para grupos de clientes
    const paginatedClientGroups = useMemo(() => {
      if (!showGrouped || filteredClientGroups.length === 0) return [];

      // Apply sorting before pagination - only if needed
      let sortedGroups = filteredClientGroups;
      if (userType !== "manager" && sortField) {
        sortedGroups = [...filteredClientGroups].sort((a, b) => {
          let result = 0;
          switch (sortField) {
            case "cliente":
              result = a.client.localeCompare(b.client);
              break;
            case "valor":
              result = a.totalValue - b.totalValue;
              break;
            case "cidade":
              result = a.city.localeCompare(b.city);
              break;
            default:
              return 0;
          }
          return sortDirection === "asc" ? result : -result;
        });
      }

      const startIndex = (currentPage - 1) * itemsPerPage;
      return sortedGroups.slice(startIndex, startIndex + itemsPerPage);
    }, [
      filteredClientGroups,
      currentPage,
      itemsPerPage,
      showGrouped,
      userType,
      sortField,
      sortDirection,
    ]);

    // Filtrar e agrupar sales por cliente (para view simples)
    const filteredAndGroupedSales = useMemo(() => {
      if (showGrouped || clientGroups.length === 0) return [];

      // Early return if no filtering or sorting needed
      let filteredGroups = [...clientGroups];

      // Optimize status filtering
      if (userType !== "manager" && statusFilter) {
        const targetStatus = statusFilter.toLowerCase();
        filteredGroups = filteredGroups.filter((group) =>
          group.sales.some((sale) => {
            // Fonte unica de verdade (conta desconto como quitacao, igual ao
            // resto do sistema) em vez de recomputar a regra inline aqui.
            const status = getClientPaymentStatus(sale.installments);
            return status === targetStatus;
          }),
        );
      }

      // Create simplified groups with minimal transformation
      let simpleSalesGroups = filteredGroups.map((group) => ({
        client: group.client,
        document: group.document,
        cidade: group.city,
        bairro: group.neighborhood,
        sales: group.sales,
        totalValue: group.totalValue,
        totalReceived: group.totalReceived,
        pendingValue: group.pendingValue,
        totalDiscount: group.totalDiscount,
      }));

      // Optimize sorting - only sort if needed
      if (sortField) {
        simpleSalesGroups.sort((a, b) => {
          let result = 0;
          switch (sortField) {
            case "cliente":
              result = a.client.localeCompare(b.client);
              break;
            case "valor":
              result = a.totalValue - b.totalValue;
              break;
            case "cidade":
              result = a.cidade.localeCompare(b.cidade);
              break;
            default:
              result = a.client.localeCompare(b.client);
              break;
          }
          return sortDirection === "asc" ? result : -result;
        });
      }

      return simpleSalesGroups;
    }, [
      showGrouped,
      clientGroups,
      userType,
      statusFilter,
      sortField,
      sortDirection,
    ]);

    // Paginação para sales agrupadas por cliente
    const paginatedSalesGroups = useMemo(() => {
      if (showGrouped) return [];
      const startIndex = (currentPage - 1) * itemsPerPage;
      const endIndex = startIndex + itemsPerPage;
      return filteredAndGroupedSales.slice(startIndex, endIndex);
    }, [filteredAndGroupedSales, currentPage, itemsPerPage, showGrouped]);

    // Informações da paginação
    const totalItems = showGrouped
      ? filteredClientGroups.length
      : filteredAndGroupedSales.length;
    // Total de clientes (documentos únicos) e total de vendas exibidos.
    // Sao grandezas diferentes: um cliente pode ter varias vendas, e por isso a
    // soma das categorias de status (por venda) costuma passar do nº de clientes.
    const totalClientes = totalItems;
    // Visão do gerente (não agrupada): usa o helper único countVendas sobre as
    // collections exibidas — mesma regra de Lojas e Atribuição. A visão agrupada
    // do cobrador mantém a contagem pelas vendas já montadas para exibição.
    const totalVendas = showGrouped
      ? filteredClientGroups.reduce(
          (sum, group) => sum + (group.sales?.length || 0),
          0,
        )
      : countVendas(collections);
    const totalPages = Math.ceil(totalItems / itemsPerPage);

    // Paginacao padrao do projeto (common/Pagination).
    const paginacao = (
      <Pagination
        page={currentPage}
        total={totalItems}
        perPage={itemsPerPage}
        onChange={setCurrentPage}
        perPageOptions={[10, 20, 50, 100]}
        onPerPageChange={(n) => {
          setItemsPerPage(n);
          setCurrentPage(1);
        }}
        className="mt-4 px-1 py-3"
      />
    );

    if (loading) {
      return (
        <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-150 dark:border-dark-border p-8">
          <div className="flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-blue-600 dark:text-blue-400 mr-3" />
            <span className="text-gray-600 dark:text-dark-text-secondary">
              Carregando dados...
            </span>
          </div>
        </div>
      );
    }

    if (showGrouped && filteredClientGroups.length > 0) {
      return (
        <>
          <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-150 dark:border-dark-border overflow-hidden">
            <div className="px-4 py-4 border-b border-gray-200 dark:border-dark-border">
              {isDeleteMode ? (
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <input
                      type="checkbox"
                      className="h-5 w-5 rounded border-gray-300 dark:border-dark-border text-blue-600 focus:ring-blue-500 bg-white dark:bg-dark-bg"
                      checked={
                        selectedClients.size > 0 &&
                        selectedClients.size === paginatedClientGroups.length
                      }
                      onChange={() =>
                        handleToggleSelectAll(paginatedClientGroups)
                      }
                    />
                    <h2 className="text-lg font-semibold text-red-700 dark:text-red-400">
                      {selectedClients.size > 0
                        ? `${selectedClients.size} cliente(s) selecionado(s)`
                        : "Selecione os clientes para cancelar"}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setShowBulkDeleteModal(true)}
                      disabled={selectedClients.size === 0}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:bg-gray-400 transition-all duration-200"
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>Cancelar Selecionados</span>
                    </button>
                    <button
                      onClick={() => {
                        setIsDeleteMode(false);
                        setSelectedClients(new Set());
                      }}
                      className="p-3 rounded-lg text-gray-700 dark:text-dark-text bg-gray-200 dark:bg-dark-bg hover:bg-gray-300 dark:hover:bg-dark-bg-tertiary transition-all duration-200"
                      title="Sair do modo de exclusão"
                    >
                      <XCircle className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between">
                  <div id="teste_nome_mudar">
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        <h2 className="text-lg font-semibold text-gray-900 dark:text-dark-text">
                          {userType === "manager"
                            ? "Clientes e Cobranças"
                            : "Meus Clientes"}
                        </h2>
                        <p className="text-sm text-gray-600 dark:text-dark-text-secondary mt-1">
                          {totalClientes} cliente
                          {totalClientes !== 1 ? "s" : ""} • {totalVendas} venda
                          {totalVendas !== 1 ? "s" : ""}
                        </p>
                      </div>

                      {userType === "manager" && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={handleExportXLSX}
                            className="ml-4 flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-white bg-green-600 hover:bg-green-700 transition-all duration-200"
                            title="Exportar para Excel"
                          >
                            <FileDown className="h-4 w-4" />
                            <span>Exportar</span>
                          </button>
                          <button
                            onClick={() => setShowActivationModal(true)}
                            className="flex items-center gap-2 p-3 rounded-lg text-sm font-medium text-white bg-red-600 hover:bg-red-700 transition-all duration-200"
                            title="Ativar modo de exclusão em massa"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}

                      {/* Botão de Filtro para Cobrador */}
                      {userType !== "manager" && onToggleFilterBar && (
                        <button
                          id="toggle-filters-header"
                          name="toggleFiltersHeader"
                          onClick={onToggleFilterBar}
                          className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 ${
                            showFilterBar
                              ? "bg-blue-100 text-blue-700"
                              : "text-gray-500 hover:text-gray-700 hover:bg-gray-50 dark:text-dark-text-secondary dark:hover:text-dark-text dark:hover:bg-dark-bg-tertiary"
                          }`}
                          title={
                            showFilterBar
                              ? "Ocultar Filtros"
                              : "Mostrar Filtros"
                          }
                        >
                          <Filter className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    {/* Controles de Ordenação para Cobrador */}
                    {userType !== "manager" && (
                      <div className="flex items-center gap-2">
                        <button
                          id="sort-by-cliente"
                          name="sortByCliente"
                          onClick={() => handleSort("cliente")}
                          className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 ${
                            sortField === "cliente"
                              ? "bg-blue-100 text-blue-700"
                              : "text-gray-500 hover:text-gray-700 hover:bg-gray-50 dark:text-dark-text-secondary dark:hover:text-dark-text dark:hover:bg-dark-bg-tertiary"
                          }`}
                          title="Ordenar por Nome"
                        >
                          <User className="h-3.5 w-3.5" />
                          {getSortIcon("cliente")}
                        </button>
                        <button
                          id="sort-by-valor"
                          name="sortByValor"
                          onClick={() => handleSort("valor")}
                          className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 ${
                            sortField === "valor"
                              ? "bg-blue-100 text-blue-700"
                              : "text-gray-500 hover:text-gray-700 hover:bg-gray-50 dark:text-dark-text-secondary dark:hover:text-dark-text dark:hover:bg-dark-bg-tertiary"
                          }`}
                          title="Ordenar por Valor"
                        >
                          <DollarSign className="h-3.5 w-3.5" />
                          {getSortIcon("valor")}
                        </button>
                        <button
                          id="sort-by-cidade"
                          name="sortByCidade"
                          onClick={() => handleSort("cidade")}
                          className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 ${
                            sortField === "cidade"
                              ? "bg-blue-100 text-blue-700"
                              : "text-gray-500 hover:text-gray-700 hover:bg-gray-50 dark:text-dark-text-secondary dark:hover:text-dark-text dark:hover:bg-dark-bg-tertiary"
                          }`}
                          title="Ordenar por Cidade"
                        >
                          <MapPin className="h-3.5 w-3.5" />
                          {getSortIcon("cidade")}
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      {/* Selector de items por página */}
                      <div className="flex items-center gap-2">
                        <Eye className="h-4 w-4 text-gray-600 dark:text-dark-text-secondary" />
                        <select
                          id="items-per-page-grouped"
                          name="itemsPerPage"
                          aria-label="Itens por página"
                          value={itemsPerPage}
                          onChange={(e) => {
                            setItemsPerPage(Number(e.target.value));
                            setCurrentPage(1);
                          }}
                          className="text-sm border border-gray-300 dark:border-dark-border rounded-lg px-2 py-1.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white dark:bg-dark-bg-secondary text-gray-700 dark:text-dark-text"
                        >
                          <option value={10}>10</option>
                          <option value={20}>20</option>
                          <option value={50}>50</option>
                          <option value={100}>100</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="divide-y divide-gray-200 dark:divide-dark-border">
              {paginatedClientGroups.map((clientGroup) => (
                <div
                  key={clientGroup.clientId}
                  className={`bg-white dark:bg-dark-bg-secondary flex items-center ${isDeleteMode ? "pr-4" : ""}`}
                >
                  {isDeleteMode && (
                    <div className="pl-4">
                      <input
                        type="checkbox"
                        className="h-5 w-5 rounded border-gray-300 dark:border-dark-border text-blue-600 focus:ring-blue-500 bg-white dark:bg-dark-bg"
                        checked={selectedClients.has(clientGroup.document)}
                        onChange={() =>
                          handleToggleClientSelection(clientGroup.document)
                        }
                      />
                    </div>
                  )}
                  <div
                    className="flex-1 px-4 py-4 hover:bg-gray-50 dark:hover:bg-dark-bg cursor-pointer"
                    onClick={() =>
                      !isDeleteMode && handleViewClient(clientGroup)
                    }
                  >
                    <div className="flex items-center gap-1 justify-between">
                      <div className="flex items-center flex-1 min-w-0">
                        <div className="hidden sm:block flex-shrink-0 mr-3">
                          <User className="h-5 w-5 text-blue-600" />
                        </div>

                        <div className="flex-1 min-w-0 overflow-hidden">
                          <h3 className="text-base font-medium text-gray-900 dark:text-dark-text">
                            {isMobile && clientGroup.client.length > 25
                              ? `${clientGroup.client.slice(0, 25)}...`
                              : clientGroup.client}
                          </h3>
                          <p className="text-sm text-gray-500 dark:text-dark-text-secondary truncate">
                            {clientGroup.document}
                          </p>
                          <div className="flex items-center text-xs text-gray-500 dark:text-dark-text-secondary mt-1">
                            <MapPin className="h-3 w-3 mr-1" />
                            <span className="truncate">
                              {isMobile &&
                              `${clientGroup.neighborhood}, ${clientGroup.city}`
                                .length > 25
                                ? `${`${clientGroup.neighborhood}, ${clientGroup.city}`.slice(0, 25)}...`
                                : `${clientGroup.neighborhood}, ${clientGroup.city}`}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex-shrink-0 text-right">
                        <div className="text-sm font-medium text-gray-900 dark:text-dark-text">
                          {formatCurrency(clientGroup.totalValue)}
                        </div>
                        <div className="text-xs text-gray-500 dark:text-dark-text-secondary">
                          {clientGroup.sales.length} venda
                          {clientGroup.sales.length !== 1 ? "s" : ""}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      {!!clientGroup.totalReceived && (
                        <span className="inline-flex items-center px-2 py-1 text-xs font-semibold rounded-2xl bg-green-100 text-green-800">
                          <TrendingUp className="h-3 w-3 mr-1" />
                          {formatCurrency(clientGroup.totalReceived)}
                        </span>
                      )}
                      {(() => {
                        // 16/12: cancelado/agrupado/renegociado do Ciclone
                        // vem com desconto = valor; nao e desconto dado.
                        const fora = foraDaCobrancaCliente(clientGroup);
                        const desconto =
                          (clientGroup.totalDiscount || 0) -
                          totalEmCheque(clientGroup) -
                          fora.desconto;
                        return (
                          <>
                            {desconto > 0.01 && (
                              <span className="inline-flex items-center px-2 py-1 text-xs font-semibold rounded-2xl bg-blue-100 text-blue-800">
                                <TrendingDown className="h-3 w-3 mr-1" />
                                {formatCurrency(desconto)}
                              </span>
                            )}
                            {fora.cancelado > 0.01 && (
                              <span
                                title="Venda cancelada no sistema da loja: não é desconto nem dívida"
                                className="inline-flex items-center px-2 py-1 text-xs font-semibold rounded-2xl bg-gray-200 text-gray-600"
                              >
                                Cancelado {formatCurrency(fora.cancelado)}
                              </span>
                            )}
                          </>
                        );
                      })()}
                      {totalEmCheque(clientGroup) > 0.01 && (
                        <span className="inline-flex items-center px-2 py-1 text-xs font-semibold rounded-2xl bg-sky-100 text-sky-800">
                          Em cheque {formatCurrency(totalEmCheque(clientGroup))}
                        </span>
                      )}
                      {/* Vencido x a vencer (padrao, ver SaldoAberto). */}
                      <SaldoAberto
                        saldo={clientBalanceSplit(clientGroup, acordoAtivoOverdueMap)}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {filteredClientGroups.length === 0 && (
              <div className="py-12 text-center">
                <div className="text-gray-500 dark:text-dark-text-secondary">
                  <Clock className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>Nenhuma cobrança encontrada</p>
                </div>
              </div>
            )}
          </div>
          {totalPages > 1 && paginacao}
          {/* Client Detail Modal - Renderizado via Portal */}
          {isClientModalOpen &&
            selectedClientGroup &&
            createPortal(
              <ClientDetailModal
                clientGroup={selectedClientGroup}
                userType={userType}
                vendaInicial={vendaInicialFicha}
                onClose={handleCloseClientModal}
              />,
              document.body,
            )}

          {/* Confirmation Modal for Delete Client */}
          {clientToDelete && (
            <DeleteSalesModal
              isOpen={showDeleteConfirmation}
              onClose={handleCancelDelete}
              onConfirm={handleConfirmDeleteSales}
              clientGroup={clientToDelete}
            />
          )}
          {/* Modal de ativação do modo de exclusão */}
          <ConfirmationModal
            isOpen={showActivationModal}
            onClose={() => setShowActivationModal(false)}
            onConfirm={() => {
              setIsDeleteMode(true);
              setShowActivationModal(false);
            }}
            title="Ativar Cancelamento em Massa?"
            message="Ao ativar esta função, você poderá selecionar vários clientes e cancelar todas as vendas ativas deles de uma vez (vendas canceladas no ERP). Nada é apagado. Deseja continuar?"
            confirmButtonText="Ativar"
            cancelButtonText="Cancelar"
            isDestructive={true}
          />
          {/* Modal de confirmação da exclusão em massa */}
          <ConfirmationModal
            isOpen={showBulkDeleteModal}
            onClose={() => setShowBulkDeleteModal(false)}
            onConfirm={handleBulkDeleteConfirm}
            title={`Cancelar vendas de ${selectedClients.size} cliente(s)?`}
            message={bulkCancelMessage}
            confirmButtonText="Sim, Cancelar"
            cancelButtonText="Cancelar"
            isDestructive={true}
          />{" "}
        </>
      );
    }

    // Ordenar por cliente / valor / cidade: no topo (computador) ou numa
    // linha aberta pelo botao ⇅ (celular).
    const botoesOrdenar = (
      <>
        <button
          onClick={() => handleSort("cliente")}
          className={`p-2 rounded-2xl transition-colors ${
            sortField === "cliente"
              ? "bg-blue-600 text-white"
              : "text-gray-400 hover:text-gray-600 hover:bg-gray-50 dark:text-dark-text-secondary dark:hover:text-dark-text dark:hover:bg-dark-bg-tertiary"
          }
                                      `}
          title="Ordenar por Cliente"
        >
          <User className="h-4 w-4" />
        </button>
        <button
          onClick={() => handleSort("valor")}
          className={`p-2 rounded-2xl transition-colors ${
            sortField === "valor"
              ? "bg-blue-600 text-white"
              : "text-gray-400 hover:text-gray-600 hover:bg-gray-50 dark:text-dark-text-secondary dark:hover:text-dark-text dark:hover:bg-dark-bg-tertiary"
          }
                                      `}
          title="Ordenar por Valor"
        >
          <DollarSign className="h-4 w-4" />
        </button>
        <button
          onClick={() => handleSort("cidade")}
          className={`p-2 rounded-2xl transition-colors ${
            sortField === "cidade"
              ? "bg-blue-600 text-white"
              : "text-gray-400 hover:text-gray-600 hover:bg-gray-50 dark:text-dark-text-secondary dark:hover:text-dark-text dark:hover:bg-dark-bg-tertiary"
          }
                                      `}
          title="Ordenar por Cidade"
        >
          <MapPin className="h-4 w-4" />
        </button>
      </>
    );

    // Fallback to simple list view
    return (
      <>
        <div className="rounded-2xl">
          {avisoCancelamento && (
            <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <span className="flex-1">{avisoCancelamento}</span>
              <button
                type="button"
                onClick={() => setAvisoCancelamento(null)}
                className="text-xs font-medium text-amber-800 underline"
              >
                Fechar
              </button>
            </div>
          )}
          {/* Header Minimalista Refatorado */}
          <div className="bg-white dark:bg-dark-bg-secondary border border-gray-150 dark:border-dark-border p-4 rounded-2xl mb-4">
            <div className="flex flex-col gap-3">
              {" "}
              {/* Main vertical stack */}
              {/* Top Row: Title and Global Actions */}
              {isDeleteMode ? (
                /* Modo de cancelamento em massa (24/11): faixa vermelha
                   clara, sem checkbox -- toca no card para selecionar. */
                <div className="rounded-xl bg-red-50 dark:bg-red-900/20 px-3 py-2.5 sm:flex sm:items-center sm:justify-between sm:gap-3">
                  <div className="flex items-start justify-between gap-3 min-w-0">
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-red-800 dark:text-red-300">
                        Cancelamento de vendas
                      </h2>
                      <p className="text-xs text-red-700/80 dark:text-red-300/80">
                        {selectedClients.size > 0
                          ? `${selectedClients.size} cliente${selectedClients.size !== 1 ? "s" : ""} selecionado${selectedClients.size !== 1 ? "s" : ""}`
                          : "Toque nos clientes para selecionar"}
                      </p>
                    </div>
                    {/* Celular: Sair na linha do titulo. */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsDeleteMode(false);
                        setSelectedClients(new Set());
                      }}
                      className="sm:hidden shrink-0 px-3 h-9 rounded-xl text-sm font-medium text-gray-700 dark:text-dark-text bg-white dark:bg-dark-bg border border-gray-200 dark:border-dark-border"
                    >
                      Sair
                    </button>
                  </div>
                  <div className="mt-2 sm:mt-0 grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleSelectAll(paginatedSalesGroups)}
                      className="whitespace-nowrap px-2 sm:px-3 h-9 rounded-xl text-sm font-medium text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors"
                    >
                      {selectedClients.size > 0 &&
                      selectedClients.size === paginatedSalesGroups.length
                        ? "Desmarcar todos"
                        : "Marcar todos"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBulkDeleteModal(true)}
                      disabled={selectedClients.size === 0}
                      className="whitespace-nowrap flex items-center justify-center gap-1.5 px-2 sm:px-3 h-9 rounded-xl text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:bg-red-300 dark:disabled:bg-red-900/40 disabled:cursor-not-allowed transition-colors"
                    >
                      <Trash2 className="hidden sm:block h-4 w-4" />
                      Cancelar vendas
                      {selectedClients.size > 0 && ` (${selectedClients.size})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsDeleteMode(false);
                        setSelectedClients(new Set());
                      }}
                      className="hidden sm:block px-3 h-9 rounded-xl text-sm font-medium text-gray-700 dark:text-dark-text bg-white dark:bg-dark-bg border border-gray-200 dark:border-dark-border hover:bg-gray-50 transition-colors"
                      title="Sair do modo de cancelamento"
                    >
                      Sair
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div>
                      <h2 className="text-lg font-semibold text-gray-900 dark:text-dark-text">
                        {userType === "manager"
                          ? "Todas as Cobranças"
                          : "Minha Carteira"}
                      </h2>
                      <p className="text-sm text-gray-600 dark:text-dark-text-secondary mt-0.5">
                        {totalClientes.toLocaleString("pt-BR")} cliente
                        {totalClientes !== 1 ? "s" : ""} ·{" "}
                        {totalVendas.toLocaleString("pt-BR")} venda
                        {totalVendas !== 1 ? "s" : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!isMobile && (
                      <div className="flex items-center gap-1 mr-1">
                        {botoesOrdenar}
                      </div>
                    )}
                    {isMobile && (
                      <button
                        onClick={() => setShowSortOptions(!showSortOptions)}
                        className={`flex items-center justify-center w-9 h-9 rounded-xl border transition-colors ${
                          showSortOptions
                            ? "bg-blue-600 border-blue-600 text-white"
                            : "border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-text-secondary hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
                        }`}
                        title="Ordenar"
                        aria-label="Ordenar"
                        aria-expanded={showSortOptions}
                      >
                        <ArrowUpDown className="h-4 w-4" />
                      </button>
                    )}
                    {userType === "manager" && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={handleExportXLSX}
                          className="flex items-center justify-center w-9 h-9 rounded-xl border border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-text-secondary hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary transition-colors"
                          title="Exportar para Excel"
                          aria-label="Exportar para Excel"
                        >
                          <FileDown className="h-4 w-4" />
                        </button>
                        {/* Acao rara e destrutiva: no menu, nao a vista. */}
                        <div className="relative">
                          <button
                            onClick={() => setMenuCabecalhoAberto((v) => !v)}
                            className="flex items-center justify-center w-9 h-9 rounded-xl border border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-text-secondary hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary transition-colors"
                            title="Mais ações"
                            aria-label="Mais ações"
                            aria-expanded={menuCabecalhoAberto}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                          {menuCabecalhoAberto && (
                            <>
                              <div
                                className="fixed inset-0 z-10"
                                onClick={() => setMenuCabecalhoAberto(false)}
                              />
                              <div className="absolute right-0 mt-1 z-20 w-60 bg-white dark:bg-dark-bg-secondary border border-gray-200 dark:border-dark-border rounded-xl shadow-lg py-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuCabecalhoAberto(false);
                                    setShowActivationModal(true);
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 text-left"
                                >
                                  <Trash2 className="h-4 w-4" />
                                  Cancelar vendas em massa
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                    {userType !== "manager" && (
                      <button
                        id="toggle-filters"
                        name="toggleFilters"
                        onClick={() => setShowFilters(!showFilters)}
                        className={`p-2 rounded-2xl transition-colors ${
                          showFilters
                            ? "bg-blue-600 text-white"
                            : "text-gray-400 hover:text-gray-600 hover:bg-gray-50 dark:text-dark-text-secondary dark:hover:text-dark-text dark:hover:bg-dark-bg-tertiary"
                        }`}
                        title="Filtros"
                      >
                        <Filter className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}
              {/* Ordenacao. "Por pagina" e paginas ficam so na paginacao de
                  baixo (common/Pagination). */}
              {isMobile && showSortOptions && (
                <div className="flex items-center gap-1">{botoesOrdenar}</div>
              )}
              {/* Expanded Filters (Conditional) */}
              {userType !== "manager" && showFilters && (
                <div className="flex items-center gap-3 py-2 border-t border-gray-100 dark:border-dark-border">
                  <Filter className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <select
                    id="status-filter"
                    name="statusFilter"
                    aria-label="Filtrar por status"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="text-sm border border-gray-300 dark:border-dark-border rounded-2xl px-3 py-1.5 focus:ring-1 focus:ring-blue-500 focus:border-blue-500 bg-white dark:bg-dark-bg text-gray-700 dark:text-dark-text"
                  >
                    <option value="">Todos</option>
                    <option value="pendente">Pendente</option>
                    <option value="pago">Pago</option>
                    <option value="parcial">Parcial</option>
                  </select>
                  {statusFilter && (
                    <button
                      id="clear-filter"
                      name="clearFilter"
                      onClick={() => setStatusFilter("")}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-2xl transition-colors"
                      title="Limpar filtro"
                    >
                      <AlertCircle className="h-4 w-4" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Lista de Clientes Agrupados */}
          <div>
            {paginatedSalesGroups.map((clientGroup) => (
              <div
                key={clientGroup.document}
                className="mt-4 rounded-2xl hover:shadow-sm transition-all duration-200"
              >
                {/* Cabeçalho do Cliente */}
                <div
                  className={`flex items-center rounded-2xl border cursor-pointer overflow-hidden transition-colors ${
                    !isDeleteMode
                      ? "bg-white dark:bg-dark-bg-secondary border-gray-200 dark:border-dark-border"
                      : selectedClients.has(clientGroup.document)
                        ? "bg-red-50/60 dark:bg-red-900/10 border-red-400 ring-2 ring-red-200 dark:ring-red-900/40"
                        : "bg-white dark:bg-dark-bg-secondary border-dashed border-gray-300 dark:border-dark-border hover:border-red-300"
                  }`}
                  onClick={() =>
                    isDeleteMode
                      ? handleToggleClientSelection(clientGroup.document)
                      : abrirFicha(clientGroup.document)
                  }
                  title={
                    isDeleteMode
                      ? "Tocar para selecionar"
                      : "Abrir a ficha do cliente"
                  }
                  role={isDeleteMode ? "checkbox" : undefined}
                  aria-checked={
                    isDeleteMode
                      ? selectedClients.has(clientGroup.document)
                      : undefined
                  }
                >
                  {isDeleteMode && (
                    <div className="pl-3 sm:pl-4 shrink-0">
                      <span
                        className={`flex items-center justify-center w-6 h-6 rounded-full border-2 transition-colors ${
                          selectedClients.has(clientGroup.document)
                            ? "bg-red-600 border-red-600 text-white"
                            : "border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg"
                        }`}
                        aria-hidden
                      >
                        {selectedClients.has(clientGroup.document) && (
                          <Check className="h-4 w-4" />
                        )}
                      </span>
                    </div>
                  )}
                  <div className="flex-1 px-4 sm:px-6 py-3">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between">
                      {/* Client Info */}
                      <div className="flex items-center flex-1 min-w-0 pb-4 sm:pb-0 border-b sm:border-0 border-gray-100 dark:border-dark-border">
                        <div className="hidden sm:block flex-shrink-0 mr-4">
                          <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/20 rounded-full flex items-center justify-center">
                            <User className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                          </div>
                        </div>

                        <div className="flex-1 min-w-0 overflow-hidden">
                          <h3 className="text-base font-semibold text-gray-800 dark:text-dark-text">
                            {isMobile && clientGroup.client.length > 25
                              ? `${clientGroup.client.slice(0, 25)}...`
                              : clientGroup.client}
                          </h3>
                          <p className="text-sm text-gray-500 dark:text-dark-text-secondary truncate font-mono">
                            {clientGroup.document}
                          </p>
                          <div className="flex items-center text-xs text-gray-500 dark:text-dark-text-secondary mt-1.5">
                            <MapPin className="h-3 w-3 mr-1 text-gray-400 dark:text-dark-text-secondary" />
                            <span className="truncate">
                              {isMobile &&
                              `${clientGroup.bairro}, ${clientGroup.cidade}`
                                .length > 25
                                ? `${`${clientGroup.bairro}, ${clientGroup.cidade}`.slice(0, 25)}...`
                                : `${clientGroup.bairro}, ${clientGroup.cidade}`}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Financial Info */}
                      <div className="w-full sm:w-auto flex-shrink-0">
                        <div className="flex items-baseline justify-between sm:justify-end sm:gap-4">
                          <span className="text-sm sm:hidden text-gray-600 dark:text-dark-text-secondary">
                            Valor Total
                          </span>
                          <div className="text-2xl font-bold text-gray-800 dark:text-dark-text">
                            {formatCurrency(clientGroup.totalValue, !isMobile)}
                          </div>
                        </div>
                        <div className="text-xs text-gray-500 dark:text-dark-text-secondary sm:text-right mt-1">
                          {clientGroup.sales.length} venda
                          {clientGroup.sales.length !== 1 ? "s" : ""}
                        </div>
                        {/* Celular (24/11): mini-colunas numa linha so --
                            Pago, Vencido, A vencer. Desconto fica no
                            computador e na Ficha. */}
                        {(() => {
                          const saldo = clientBalanceSplit(
                            clientGroup,
                            acordoAtivoOverdueMap,
                          );
                          const itens = [
                            {
                              rotulo: "Pago",
                              valor: clientGroup.totalReceived ?? 0,
                              cor: "text-green-700 dark:text-green-400",
                            },
                            {
                              rotulo: "Vencido",
                              valor: saldo.vencido,
                              cor: "text-red-600 dark:text-red-400",
                            },
                            {
                              rotulo: "A vencer",
                              valor: saldo.aVencer,
                              cor: "text-gray-700 dark:text-dark-text",
                            },
                          ].filter((i) => i.valor > 0.01);
                          if (itens.length === 0) return null;
                          return (
                            <div className="sm:hidden mt-3 flex justify-between gap-2">
                              {itens.map((i) => (
                                <div key={i.rotulo} className="min-w-0">
                                  <div className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
                                    {i.rotulo}
                                  </div>
                                  <div
                                    className={`text-sm font-semibold tabular-nums whitespace-nowrap ${i.cor}`}
                                  >
                                    {formatCurrency(i.valor)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                        <div className="hidden sm:flex flex-wrap justify-end gap-2 mt-4">
                          {!!clientGroup.totalReceived && (
                            <span
                              title="Pago"
                              className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400 border border-green-200/20"
                            >
                              <TrendingUp className="h-3 w-3 mr-1.5" />
                              {formatCurrency(clientGroup.totalReceived)}
                            </span>
                          )}
                          {(() => {
                            // Item 102: a perda (Caixa Geral) sai do chip de
                            // desconto e ganha o seu.
                            const perda = clientGroup.sales.reduce(
                              (soma, venda) =>
                                soma +
                                venda.installments.reduce(
                                  (s2, i) => s2 + valorPerda(i),
                                  0,
                                ),
                              0,
                            );
                            // Item 139: cheque a compensar tambem.
                            const cheque = totalEmCheque(clientGroup);
                            // 16/12: cancelado/agrupado/renegociado do
                            // Ciclone vem com desconto = valor; nao e
                            // desconto dado. Cancelado ganha chip cinza.
                            const fora = foraDaCobrancaCliente(clientGroup);
                            const desconto =
                              (clientGroup.totalDiscount || 0) -
                              perda -
                              cheque -
                              fora.desconto;
                            return (
                              <>
                                {fora.cancelado > 0.01 && (
                                  <span
                                    title="Venda cancelada no sistema da loja: não é desconto nem dívida"
                                    className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-gray-200 dark:bg-dark-bg-tertiary text-gray-600 dark:text-dark-text-secondary border border-gray-300 dark:border-dark-border"
                                  >
                                    Cancelado {formatCurrency(fora.cancelado)}
                                  </span>
                                )}
                                {desconto > 0.01 && (
                                  <span
                                    title="Desconto já dado"
                                    className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-100 dark:bg-blue-900/20 text-blue-800 dark:text-blue-400 border border-blue-200/20"
                                  >
                                    <TrendingDown className="h-3 w-3 mr-1.5" />
                                    {formatCurrency(desconto)}
                                  </span>
                                )}
                                {cheque > 0.01 && (
                                  <span
                                    title="Pago em cheque pré-datado que ainda não compensou: vira recebido na data do cheque"
                                    className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-50 dark:bg-sky-900/20 text-sky-800 dark:text-sky-300 border border-sky-300"
                                  >
                                    Em cheque {formatCurrency(cheque)}
                                  </span>
                                )}
                                {perda > 0.01 && (
                                  <span
                                    title="Baixado no Caixa Geral do Ciclone como perda: saiu da cobrança, mas o dinheiro não entrou"
                                    className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-400 border border-amber-300"
                                  >
                                    Perda {formatCurrency(perda)}
                                  </span>
                                )}
                              </>
                            );
                          })()}
                          {/* Vencido x a vencer (padrao, ver SaldoAberto). */}
                          <SaldoAberto
                            saldo={clientBalanceSplit(clientGroup, acordoAtivoOverdueMap)}
                          />
                        </div>
                      </div>
                    </div>

                  </div>
                  {/* So no modo de cancelamento em massa (24/11): fora dele o
                      card fica limpo -- acao rara e sem volta. */}
                  {userType === "manager" && isDeleteMode && (
                    <button
                      onClick={async (e) => {
                        e.stopPropagation(); // Prevent opening client detail modal
                        const fullClientGroup = clientGroups.find(
                          (cg) => cg.document === clientGroup.document,
                        );
                        if (fullClientGroup) {
                          setClientToDelete(fullClientGroup);
                          setShowDeleteConfirmation(true);
                        }
                      }}
                      className="mr-3 hidden sm:flex items-center justify-center w-9 h-9 rounded-xl border border-red-200 dark:border-red-900/40 bg-white dark:bg-dark-bg text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors flex-shrink-0"
                      title="Cancelar só este cliente (escolher as vendas)"
                      aria-label="Cancelar só este cliente"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}{" "}
                </div>

              </div>
            ))}
          </div>

          {filteredAndGroupedSales.length === 0 && (
            <div className="py-16 text-center">
              <div className="text-gray-500 dark:text-dark-text-secondary">
                <div className="mx-auto w-20 h-20 bg-gray-100 dark:bg-dark-bg rounded-2xl flex items-center justify-center mb-6">
                  <Clock className="h-8 w-8 text-gray-400 dark:text-dark-text-secondary" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-dark-text mb-2">
                  Nenhum cliente com vendas encontrado
                </h3>
                <p className="text-gray-600 dark:text-dark-text-secondary max-w-md mx-auto">
                  {userType !== "manager" && statusFilter
                    ? "Tente ajustar os filtros para ver mais resultados."
                    : "Não há clientes com vendas disponíveis no momento."}
                </p>
                {userType !== "manager" && statusFilter && (
                  <button
                    id="clear-all-filters"
                    name="clearAllFilters"
                    onClick={() => setStatusFilter("")}
                    className="mt-4 px-4 py-2 bg-blue-600 text-white rounded-2xl hover:bg-blue-700 transition-colors font-medium"
                  >
                    Limpar filtros
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {totalPages > 1 && paginacao}

        {/* Ficha do cliente (unificacao, etapa 1) */}
        {isClientModalOpen &&
          selectedClientGroup &&
          createPortal(
            <ClientDetailModal
              clientGroup={selectedClientGroup}
              userType={userType}
              vendaInicial={vendaInicialFicha}
              onClose={handleCloseClientModal}
            />,
            document.body,
          )}

        {/* Confirmation Modal for Delete Client */}
        {clientToDelete && (
          <DeleteSalesModal
            isOpen={showDeleteConfirmation}
            onClose={handleCancelDelete}
            onConfirm={handleConfirmDeleteSales}
            clientGroup={clientToDelete}
          />
        )}

        {/* Modal de ativação do modo de exclusão */}
        <ConfirmationModal
          isOpen={showActivationModal}
          onClose={() => setShowActivationModal(false)}
          onConfirm={() => {
            setIsDeleteMode(true);
            setShowActivationModal(false);
          }}
          title="Ativar Cancelamento em Massa?"
          message="Ao ativar esta função, você poderá selecionar vários clientes e cancelar todas as vendas ativas deles de uma vez (vendas canceladas no ERP). Nada é apagado. Deseja continuar?"
          confirmButtonText="Ativar"
          cancelButtonText="Cancelar"
          isDestructive={true}
        />

        {/* Modal de confirmação da exclusão em massa */}
        <ConfirmationModal
          isOpen={showBulkDeleteModal}
          onClose={() => setShowBulkDeleteModal(false)}
          onConfirm={handleBulkDeleteConfirm}
          title={`Cancelar vendas de ${selectedClients.size} cliente(s)?`}
          message={bulkCancelMessage}
          confirmButtonText="Sim, Cancelar"
          cancelButtonText="Cancelar"
          isDestructive={true}
        />
      </>
    );
  },
);
