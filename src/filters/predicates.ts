// Predicados puros de filtragem de cliente. Substituem a logica inline que
// existia no useMemo do ClientAssignment, para que a mesma regra possa ser
// reutilizada por outras telas (atribuicao, carteira) sem duplicacao.
//
// Operam no nivel do CLIENTE (cliente ja agrupado com suas collections), nao no
// nivel do titulo. O comportamento reproduz exatamente o que o ClientAssignment
// fazia antes desta extracao.
import { Collection } from "../types";
import { parseAndNormalizeDate, toYYYYMMDD } from "./dates";
import {
  AcordoAtivoOverdueMap,
  clientMatchesPaymentStatus,
  hasInstallmentBalance,
  normalizePaymentStatus,
} from "./clientStatus";
import { NOT_SCHEDULED_FILTER_VALUE } from "../config/visitStatus";
import { codigoClienteCombina, documentoCombina } from "./documento";

/** Forma minima de cliente que os predicados precisam para filtrar. */

/** Filtro de varios valores (cidade 01/12, vendedor 07/12). Aceita tambem o
 * formato antigo (uma string) por seguranca. Vazio/ausente = todos. */
export const valorNaLista = (
  valor: string | null | undefined,
  filtro: string[] | string | null | undefined,
): boolean => {
  if (!filtro || filtro.length === 0) return true;
  const lista = Array.isArray(filtro) ? filtro : [filtro];
  return !!valor && lista.includes(valor);
};
export const cidadeCombina = valorNaLista;

export interface FilterableClient {
  cliente?: string | null;
  documento: string;
  apelido?: string | null;
  razao_social?: string | null;
  codigo_cliente_erp?: string | null;
  /** clientes.id: busca "#4521" (codigoClienteCombina). */
  codigo_cliente?: number | null;
  collectorId?: string;
  cidade?: string | null;
  bairro?: string | null;
  /** Vendedor responsavel no Ciclone (clientes.vendedor_responsavel). */
  vendedor?: string | null;
  collections: Collection[];
}

/** Status de atribuicao (diferente do status de pagamento — ver clientStatus). */
export type AssignmentFilter = "" | "with_collector" | "without_collector";

/** Modelo de filtros aplicaveis a clientes (aba Atribuicao/Clientes). */
export interface ClientFilters {
  search?: string;
  collector?: string;
  assignment?: AssignmentFilter;
  /** Uma ou mais cidades (01/12); vazio = todas. */
  city?: string[];
  neighborhood?: string;
  store?: string;
  /** Valor de situacao, ou a marca especial "empty" para sem situacao. */
  situacao?: string;
  /** Origem do título: "planilha_antiga" ou "sistema" (Ciclone/SSÓtica). */
  origem?: string;
  /** Um ou mais vendedores do Ciclone (07/12); vazio = todos. */
  vendedor?: string[];
  /**
   * Status de pagamento agregado do cliente (pago | parcial | pendente | cancelado).
   * Aceita um valor unico ou uma lista (multi-select): casa se o status do
   * cliente bater com QUALQUER um dos selecionados.
   */
  paymentStatus?: string | string[];
  /** Intervalo de data de vencimento das parcelas. */
  dueFrom?: string;
  dueTo?: string;
  /** Inclui clientes sem nenhuma data de vencimento valida quando ha filtro de data. */
  includeWithoutDue?: boolean;
  /** Intervalo de data de lancamento (data_lancamento). */
  launchFrom?: string;
  launchTo?: string;
  /** Faixa do valor pendente total do cliente. */
  minAmount?: number;
  maxAmount?: number;
  /** Intervalo sobre clientes.created_at (mapa passado a parte). */
  createdFrom?: string;
  createdTo?: string;
  /**
   * Chave da observacao da ultima visita realizada (config/visitOutcomes),
   * ex.: "spc". O mapa documento -> chave e passado a parte, como o createdAt.
   */
  visitOutcome?: string;
  /**
   * Status da ULTIMA visita do cliente (config/visitStatus), ex.: "realizada".
   * Mapa documento -> status passado a parte, como o visitOutcome.
   */
  visitStatus?: string;
}

const matchesPaymentStatus = (
  client: FilterableClient,
  paymentStatus?: string | string[],
  acordoAtivoParcelas?: AcordoAtivoOverdueMap,
): boolean => {
  const list = (
    Array.isArray(paymentStatus)
      ? paymentStatus
      : paymentStatus
        ? [paymentStatus]
        : []
  ).filter(Boolean);
  if (list.length === 0) return true;
  // A base de clientes da Atribuicao e a ativa (sem cancelados): so
  // "Cancelado" marcado nao casa ninguem.
  if (list.every((p) => p.trim().toLowerCase() === "cancelado")) return false;
  // Pago/Parcial somam; "Em atraso" cruza com eles (ver clientStatus).
  return clientMatchesPaymentStatus(
    client.documento,
    client.collections,
    list,
    acordoAtivoParcelas,
  );
};

const matchesLaunchRange = (
  client: FilterableClient,
  filters: ClientFilters,
): boolean => {
  if (!filters.launchFrom && !filters.launchTo) return true;
  return client.collections.some((c) => {
    const launch = toYYYYMMDD(c.data_lancamento);
    if (!launch) return false;
    if (filters.launchFrom && launch < filters.launchFrom) return false;
    if (filters.launchTo && launch > filters.launchTo) return false;
    return true;
  });
};

const matchesAmount = (
  client: FilterableClient,
  filters: ClientFilters,
): boolean => {
  const hasMin = filters.minAmount != null && filters.minAmount > 0;
  const hasMax = filters.maxAmount != null && filters.maxAmount > 0;
  if (!hasMin && !hasMax) return true;

  const totalValue = client.collections.reduce(
    (sum, c) => sum + (c.valor_original || 0),
    0,
  );
  const totalReceived = client.collections.reduce(
    (sum, c) => sum + (c.valor_recebido || 0),
    0,
  );
  const pending = Math.max(0, totalValue - totalReceived);

  if (hasMin && pending < (filters.minAmount as number)) return false;
  if (hasMax && pending > (filters.maxAmount as number)) return false;
  return true;
};

/** Busca de cliente: nome, documento, apelido, razao social e codigo. */
export const matchesSearch = (
  client: Omit<FilterableClient, "collections">,
  search?: string,
): boolean => {
  const term = (search ?? "").toLowerCase();
  if (!term) return true;
  return Boolean(
    client.cliente?.toLowerCase().includes(term) ||
      documentoCombina(client.documento, search) ||
      client.apelido?.toLowerCase().includes(term) ||
      client.razao_social?.toLowerCase().includes(term) ||
      client.codigo_cliente_erp?.includes(term.trim()) ||
      codigoClienteCombina(client.codigo_cliente, search),
  );
};

const matchesAssignment = (
  client: FilterableClient,
  assignment?: AssignmentFilter,
): boolean => {
  if (!assignment) return true;
  if (assignment === "with_collector") return Boolean(client.collectorId);
  return !client.collectorId;
};

const matchesSituacao = (
  client: FilterableClient,
  situacao?: string,
): boolean => {
  if (!situacao) return true;
  return client.collections.some((c) => {
    if (situacao === "empty") return !c.situacao || c.situacao.trim() === "";
    return c.situacao === situacao;
  });
};

const matchesOrigem = (client: FilterableClient, origem?: string): boolean => {
  if (!origem) return true;
  return client.collections.some((c) =>
    origem === "planilha_antiga" ? c.origem === "planilha_antiga" : !c.origem,
  );
};

const matchesDueRange = (
  client: FilterableClient,
  filters: ClientFilters,
): boolean => {
  if (!filters.dueFrom && !filters.dueTo) return true;

  const fromDate = filters.dueFrom
    ? parseAndNormalizeDate(filters.dueFrom)
    : null;
  const toDate = filters.dueTo ? parseAndNormalizeDate(filters.dueTo) : null;

  // Datas de filtro invalidas -> nao restringe (inclui todos).
  if ((filters.dueFrom && !fromDate) || (filters.dueTo && !toDate)) return true;

  // So parcela EM ABERTO conta para o vencimento (2026-11-19): antes o filtro
  // "vence em novembro" trazia cliente cuja parcela de novembro ja estava
  // paga, e a Atribuicao nao batia com o Resumo por Cobrador. Excecao: quem
  // pediu o status "Pago" quer ver o que ja foi pago, entao a parcela quitada
  // continua valendo.
  const statuses = Array.isArray(filters.paymentStatus)
    ? filters.paymentStatus
    : filters.paymentStatus
      ? [filters.paymentStatus]
      : [];
  const incluiQuitadas = statuses.some(
    (s) => normalizePaymentStatus(s) === "pago",
  );

  let hasValidDate = false;
  let hasDateInRange = false;

  for (const collection of client.collections) {
    if (!incluiQuitadas && !hasInstallmentBalance(collection)) continue;
    const dueDate = parseAndNormalizeDate(collection.data_vencimento);
    if (!dueDate) continue;

    hasValidDate = true;
    let inRange = true;
    if (fromDate) inRange = inRange && dueDate >= fromDate;
    if (toDate) inRange = inRange && dueDate <= toDate;
    if (inRange) {
      hasDateInRange = true;
      break;
    }
  }

  if (hasDateInRange) return true;
  if (!hasValidDate && filters.includeWithoutDue) return true;
  return false;
};

const matchesCreatedRange = (
  client: FilterableClient,
  filters: ClientFilters,
  createdAt?: Map<string, Date>,
): boolean => {
  if (!filters.createdFrom && !filters.createdTo) return true;

  const created = createdAt?.get(client.documento);
  if (!created) return false;

  if (filters.createdFrom) {
    const fromDate = parseAndNormalizeDate(filters.createdFrom);
    if (fromDate && created < fromDate) return false;
  }
  if (filters.createdTo) {
    const toDate = parseAndNormalizeDate(filters.createdTo);
    if (toDate) {
      const endOfDay = new Date(toDate);
      endOfDay.setHours(23, 59, 59, 999);
      if (created > endOfDay) return false;
    }
  }
  return true;
};

const matchesVisitOutcome = (
  client: FilterableClient,
  outcome?: string,
  lastOutcome?: Map<string, string>,
): boolean => {
  if (!outcome) return true;
  // Sem o mapa nao ha como decidir; nao restringe (mesma politica do createdAt
  // quando o filtro esta inativo) para nao esvaziar a tela silenciosamente.
  if (!lastOutcome) return true;
  return lastOutcome.get(client.documento) === outcome;
};

const matchesVisitStatus = (
  client: FilterableClient,
  status?: string,
  lastStatus?: Map<string, string>,
): boolean => {
  if (!status) return true;
  if (!lastStatus) return true;
  // "Nao agendado": sem visita registrada ou cuja ultima visita nao esta com
  // status "agendada" (ex.: ja realizada/cancelada, sem compromisso futuro).
  if (status === NOT_SCHEDULED_FILTER_VALUE) {
    return lastStatus.get(client.documento) !== "agendada";
  }
  return lastStatus.get(client.documento) === status;
};

/**
 * Dados auxiliares indexados por documento, usados por filtros que nao podem
 * ser respondidos so com as collections do cliente.
 *
 * Ficam num objeto NOMEADO de proposito: `lastVisitOutcome` e `lastVisitStatus`
 * sao ambos Map<string, string>, entao como parametros posicionais poderiam ser
 * trocados entre si sem o compilador acusar nada.
 */
export interface ClientFilterLookups {
  /** documento -> clientes.created_at (filtro "Criado em"). */
  createdAt?: Map<string, Date>;
  /** documento -> chave da observacao da ultima visita realizada. */
  lastVisitOutcome?: Map<string, string>;
  /** documento -> status da ultima visita. */
  lastVisitStatus?: Map<string, string>;
  /** Parcelas do acordo ativo (filtro "Em atraso" segue o acordo). */
  acordoAtivoParcelas?: AcordoAtivoOverdueMap;
}

/** Aplica todos os filtros de cliente. */
export const clientMatchesFilters = (
  client: FilterableClient,
  filters: ClientFilters,
  lookups: ClientFilterLookups = {},
): boolean => {
  const { createdAt, lastVisitOutcome, lastVisitStatus, acordoAtivoParcelas } =
    lookups;
  return (
    matchesSearch(client, filters.search) &&
    (!filters.collector || client.collectorId === filters.collector) &&
    matchesAssignment(client, filters.assignment) &&
    cidadeCombina(client.cidade, filters.city) &&
    (!filters.neighborhood || client.bairro === filters.neighborhood) &&
    (!filters.store ||
      client.collections.some((c) => c.nome_da_loja === filters.store)) &&
    matchesSituacao(client, filters.situacao) &&
    matchesOrigem(client, filters.origem) &&
    valorNaLista(client.vendedor, filters.vendedor) &&
    matchesPaymentStatus(client, filters.paymentStatus, acordoAtivoParcelas) &&
    matchesDueRange(client, filters) &&
    matchesLaunchRange(client, filters) &&
    matchesAmount(client, filters) &&
    matchesCreatedRange(client, filters, createdAt) &&
    matchesVisitOutcome(client, filters.visitOutcome, lastVisitOutcome) &&
    matchesVisitStatus(client, filters.visitStatus, lastVisitStatus)
  );
};
