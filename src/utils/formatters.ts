import {
  CollectionStatus,
  STATUS_COLORS,
  STATUS_LABELS,
  isAgrupado,
  isRenegociado,
} from "../types/status";

// "Agrupado"/"Renegociado" nao entram no enum CollectionStatus de proposito:
// o enum alimenta as opcoes de status escolhiveis a mao (AddTituloModal,
// getStatusOptions), e esses dois so vem do ERP. Tratados a parte so na
// exibicao.
const FORA_DA_COBRANCA_COLOR = "bg-gray-200 text-gray-600";
const labelDoErp = (status: string | null | undefined): string | null =>
  isAgrupado(status)
    ? "Agrupado"
    : isRenegociado(status)
      ? "Renegociado"
      : null;

const normalizeStatus = (
  status: string | null | undefined,
): CollectionStatus => {
  if (!status) return CollectionStatus.PENDENTE;

  const normalized = status.toLowerCase().trim();

  if (normalized === "cancelado") {
    return CollectionStatus.CANCELADO;
  }

  if (
    ["recebido", "pago", "paid", "received", "quitado", "finalizado"].includes(
      normalized,
    )
  ) {
    return CollectionStatus.PAGO;
  }

  if (
    [
      "parcialmente_pago",
      "parcialmente pago",
      "pago parcial",
      "partial",
      "parcial",
    ].includes(normalized)
  ) {
    return CollectionStatus.PARCIAL;
  }

  return CollectionStatus.PENDENTE;
};

export const getStatusColor = (status: string | null | undefined): string => {
  if (labelDoErp(status)) return FORA_DA_COBRANCA_COLOR;
  const normalizedStatus = normalizeStatus(status);
  return STATUS_COLORS[normalizedStatus] || "bg-gray-100 text-gray-800";
};

export const getStatusLabel = (status: string | null | undefined): string => {
  const erp = labelDoErp(status);
  if (erp) return erp;
  const normalizedStatus = normalizeStatus(status);
  return STATUS_LABELS[normalizedStatus] || "Indefinido";
};

// Função auxiliar para obter todos os status disponíveis
export const getAllStatuses = (): Array<{
  value: CollectionStatus;
  label: string;
}> => {
  return Object.values(CollectionStatus).map((status) => ({
    value: status,
    label: STATUS_LABELS[status],
  }));
};

// Função auxiliar para status que podem ser usados em cobrança
// Agora usa apenas os 3 status universais
export const getCollectionStatuses = (): Array<{
  value: CollectionStatus;
  label: string;
}> => {
  return [
    {
      value: CollectionStatus.PENDENTE,
      label: STATUS_LABELS[CollectionStatus.PENDENTE],
    },
    {
      value: CollectionStatus.PARCIAL,
      label: STATUS_LABELS[CollectionStatus.PARCIAL],
    },
    {
      value: CollectionStatus.PAGO,
      label: STATUS_LABELS[CollectionStatus.PAGO],
    },
  ];
};

export const formatCurrency = (
  value: number,
  includeCents: boolean = true,
): string => {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: includeCents ? 2 : 0,
    maximumFractionDigits: includeCents ? 2 : 0,
  }).format(value);
};

/**
 * Moeda curta para cartoes e espacos estreitos: ate R$ 99.999,99 mostra o
 * valor cheio; acima, "R$ 1,2 mi" / "R$ 350 mil". Use com o valor completo
 * (formatCurrency) no title, para nao perder precisao.
 */
export const formatCurrencyCompact = (value: number): string => {
  if (Math.abs(value) < 100_000) return formatCurrency(value);
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(value);
};

export const formatSafeDate = (
  date: string | Date | null | undefined,
): string => {
  if (!date) return "Data inválida";

  try {
    let parsedDate: Date;

    if (date instanceof Date) {
      parsedDate = date;
    } else {
      const dateStr = date.toString().trim();

      if (dateStr === "" || dateStr === "null" || dateStr === "undefined") {
        return "Data inválida";
      }

      // Tratar formato brasileiro DD/MM/YYYY
      if (dateStr.includes("/")) {
        const [day, month, year] = dateStr.split("/").map(Number);
        parsedDate = new Date(year, month - 1, day);
      } else if (dateStr.includes("-")) {
        // Tratar formato YYYY-MM-DD sem conversão de timezone
        if (dateStr.match(/^\d{4}-\d{2}-\d{2}$/)) {
          const [year, month, day] = dateStr.split("-").map(Number);
          parsedDate = new Date(year, month - 1, day);
        } else {
          // Para outros formatos com hífen, usar parsing normal
          parsedDate = new Date(dateStr);
        }
      } else {
        parsedDate = new Date(dateStr);
      }
    }

    // Verificar se a data é válida
    if (isNaN(parsedDate.getTime())) {
      return "Data inválida";
    }

    // Formatar para dd/MM/yyyy
    return parsedDate.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch (error) {
    console.error("Erro ao formatar data:", date, error);
    return "Data inválida";
  }
};

export const formatDate = (date: string | null | undefined): string => {
  if (
    !date ||
    date.toString().trim() === "" ||
    date === "null" ||
    date === "undefined"
  ) {
    return "-";
  }

  try {
    // Tentar diferentes formatos de data
    let parsedDate: Date;

    const dateStr = date.toString().trim();

    // Formato ISO iniciando com YYYY-MM-DD (aceita "T..", " 00:00:00+00", etc.)
    const isoLeading = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoLeading) {
      // Usa apenas a parte da DATA (ignora hora/fuso) criando data local, para
      // evitar o deslocamento de -1 dia quando vem como ISO com timezone.
      parsedDate = new Date(
        Number(isoLeading[1]),
        Number(isoLeading[2]) - 1,
        Number(isoLeading[3]),
      );
    }
    // Formato brasileiro (01/01/2024 ou 01-01-2024)
    else if (
      dateStr.includes("/") ||
      (dateStr.includes("-") && dateStr.length === 10)
    ) {
      const parts = dateStr.split(/[\/\-]/);
      if (parts.length === 3) {
        // Tentar dd/mm/yyyy primeiro (data local, sem conversao UTC)
        if (parseInt(parts[0]) <= 31 && parseInt(parts[1]) <= 12) {
          parsedDate = new Date(
            Number(parts[2]),
            Number(parts[1]) - 1,
            Number(parts[0]),
          );
        } else {
          parsedDate = new Date(dateStr);
        }
      } else {
        parsedDate = new Date(dateStr);
      }
    }
    // Timestamp numérico
    else if (!isNaN(Number(dateStr))) {
      parsedDate = new Date(Number(dateStr));
    }
    // Outros formatos
    else {
      parsedDate = new Date(dateStr);
    }

    // Verificar se a data é válida
    if (isNaN(parsedDate.getTime())) {
      console.warn("Data inválida encontrada:", date);
      return "-";
    }

    return parsedDate.toLocaleDateString("pt-BR");
  } catch (error) {
    console.warn("Erro ao formatar data:", date, error);
    return "-";
  }
};

export const calculateDaysSinceLastVisit = (
  lastVisitCreatedAt: string,
  today: Date,
): number => {
  if (!lastVisitCreatedAt) {
    return 999; // Never visited
  }

  try {
    let lastVisitDate: Date;
    const visitDateStr = lastVisitCreatedAt.split("T")[0];

    if (visitDateStr.includes("-")) {
      // Format YYYY-MM-DD
      const [year, month, day] = visitDateStr.split("-").map(Number);
      lastVisitDate = new Date(year, month - 1, day);
    } else if (visitDateStr.includes("/")) {
      // Format DD/MM/YYYY
      const [day, month, year] = visitDateStr.split("/").map(Number);
      lastVisitDate = new Date(year, month - 1, day);
    } else {
      // Try to parse as is
      lastVisitDate = new Date(visitDateStr);
    }

    lastVisitDate.setHours(0, 0, 0, 0);
    today.setHours(0, 0, 0, 0); // Ensure today is also at start of day for accurate diff

    const daysSinceLastVisit = Math.floor(
      (today.getTime() - lastVisitDate.getTime()) / (1000 * 60 * 60 * 24),
    );

    return Math.max(0, daysSinceLastVisit); // Ensure no negative days
  } catch (error) {
    console.error("Error calculating days since last visit:", error);
    return 999; // Fallback to never visited on error
  }
};

/**
 * Horario para exibicao: "10:00:00" (como o Postgres devolve `time`) vira
 * "10:00". Vazio/nulo vira "".
 */
export const formatHorario = (horario: string | null | undefined): string =>
  (horario ?? "").trim().slice(0, 5);

export const calculateOverdueDays = (
  dueDateStr: string | null | undefined,
): number => {
  if (!dueDateStr) return 0;

  try {
    let dueDate: Date;
    const cleanDateStr = dueDateStr.toString().trim();

    // Formato brasileiro DD/MM/YYYY
    if (cleanDateStr.includes("/")) {
      const parts = cleanDateStr.split("/");
      if (parts.length === 3) {
        const [day, month, year] = parts.map(Number);
        if (
          day >= 1 &&
          day <= 31 &&
          month >= 1 &&
          month <= 12 &&
          year >= 1900
        ) {
          dueDate = new Date(year, month - 1, day);
        } else {
          return 0;
        }
      } else {
        return 0;
      }
    }
    // Formato ISO iniciando com YYYY-MM-DD (aceita "T..Z" ou " 00:00:00+00")
    else if (cleanDateStr.includes("-")) {
      const isoLeading = cleanDateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (isoLeading) {
        dueDate = new Date(
          Number(isoLeading[1]),
          Number(isoLeading[2]) - 1,
          Number(isoLeading[3]),
        );
      } else {
        // MM-DD-YYYY ou outros
        const parts = cleanDateStr.split("-");
        if (parts.length === 3) {
          const [m, d, y] = parts.map(Number);
          dueDate = new Date(y, m - 1, d);
        } else {
          dueDate = new Date(cleanDateStr);
        }
      }
    } else {
      dueDate = new Date(cleanDateStr);
    }

    if (isNaN(dueDate.getTime())) {
      return 0;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    dueDate.setHours(0, 0, 0, 0);

    const diffTime = today.getTime() - dueDate.getTime();
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

    return Math.max(0, diffDays);
  } catch (error) {
    console.error("Erro ao calcular dias em atraso:", error, dueDateStr);
    return 0;
  }
};

/**
 * calculateOverdueDays com cache por data de vencimento. Para telas que somam
 * a carteira inteira (dezenas de milhares de titulos, poucos milhares de datas
 * distintas): cada chamada de calculateOverdueDays cria duas Date e roda uma
 * regex. Crie um por calculo (dentro do useMemo) -- o cache nao sabe que o dia
 * virou.
 */
export const criarCalculoAtraso = (): ((
  dueDateStr: string | null | undefined,
) => number) => {
  const cache = new Map<string, number>();
  return (dueDateStr) => {
    if (!dueDateStr) return 0;
    let dias = cache.get(dueDateStr);
    if (dias === undefined) {
      dias = calculateOverdueDays(dueDateStr);
      cache.set(dueDateStr, dias);
    }
    return dias;
  };
};

export const parseAndFormatDate = (
  dateStr: string | null | undefined,
): string => {
  if (!dateStr) return "N/A";

  const str = dateStr.trim();
  let date: Date | null = null;

  // Handles YYYY-MM-DD that might come from a date picker or ISO string
  if (str.includes("-")) {
    const parts = str.split("T")[0].split("-");
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      const day = parseInt(parts[2], 10);
      if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
        date = new Date(Date.UTC(year, month, day));
      }
    }
  }
  // Handles DD/MM/YYYY
  else if (str.includes("/")) {
    const parts = str.split("/");
    if (parts.length === 3) {
      const day = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1; // Month is 0-indexed
      const year = parseInt(parts[2], 10);
      if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
        // To avoid timezone issues, create date as UTC
        date = new Date(Date.UTC(year, month, day));
      }
    }
  }

  if (date && !isNaN(date.getTime())) {
    // Use UTC methods to format if created as UTC
    const day = String(date.getUTCDate()).padStart(2, "0");
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const year = date.getUTCFullYear();
    return `${day}/${month}/${year}`;
  }

  return "Data Inválida";
};

/** Valor arredondado para o numero grande: "R$ 5,7 mi", "R$ 341 mil". O
 * valor exato fica no "ver detalhes" e ao passar o mouse. */
export const formatValorCurto = (n: number): string => {
  const abs = Math.abs(n);
  if (abs >= 1_000_000)
    return `R$ ${(n / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (abs >= 10_000)
    return `R$ ${Math.round(n / 1000).toLocaleString("pt-BR")} mil`;
  return formatCurrency(n, false);
};

/** CPF (11 digitos) ou CNPJ (14) com pontuacao; outro tamanho volta como veio. */
export const formatCpfCnpj = (value: string): string => {
  const digits = (value || "").replace(/\D/g, "");
  if (digits.length === 11) {
    return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  }
  if (digits.length === 14) {
    return digits.replace(
      /(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/,
      "$1.$2.$3/$4-$5",
    );
  }
  return value || "";
};
