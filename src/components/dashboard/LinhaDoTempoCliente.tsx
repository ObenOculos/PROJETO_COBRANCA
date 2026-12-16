import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArrowRightLeft,
  CalendarClock,
  CalendarX,
  Camera,
  Car,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Handshake,
  History,
  LogIn,
  LogOut,
  MessageCircle,
  Phone,
  RefreshCw,
  Smartphone,
  Undo2,
  UserX,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { fetchAllRows } from "../../utils/fetchAllRows";
import {
  guardarHistoricoCliente,
  invalidarHistoricoCliente,
  lerHistoricoCliente,
} from "../../utils/cacheHistoricoCliente";
import {
  PagamentoCedrus,
  ligarCedrusAsBaixas,
} from "../../utils/pagamentosCedrus";
import { comRetentativa } from "../../utils/supabaseRetry";
import { formatCurrency, parseAndFormatDate } from "../../utils/formatters";
import { USER_TYPE_LABELS } from "../../config/profiles";
import { round2 } from "../../filters/clientStatus";
import {
  ATTEMPT_TYPE_LABELS,
  ATTEMPT_RESULT_LABELS,
  notaContatoExibicao,
} from "../../config/collectionAttempts";
import {
  clientesReincidentes,
  rescheduleReasonLabel,
} from "../../config/rescheduleReasons";
import { isVisitOverdue, todayLocalStr } from "../../config/visitStatus";
import { useCollection } from "../../contexts/CollectionContext";
import { SaleGroup } from "../../types";
import { Database } from "../../types/database.types";

// Historico do cliente numa linha do tempo so (antes eram 5 blocos com
// ordem, estilo e rolagem proprios). Junta, sem recalcular nada:
// - contatos do Atender (collection_attempts, agrupados por contato);
// - visitas presenciais com desfecho e agendamentos cancelados
//   (scheduled_visits -- contato agendado concluido ja aparece como contato);
// - acordos criados/encerrados (acordos);
// - recebimentos/baixas e, para o gestor, a carteira (recebimentos_historico,
//   atribuicoes_historico -- append-only, migration 20261005000002).
// Cobrador nao ve a carteira nem quem registrou pagamento (o banco tambem
// filtra -- migration 20261109000007).

type Categoria = "contato" | "visita" | "pagamento" | "acordo" | "carteira";

interface EventoLinha {
  chave: string;
  /** Instante para ordenar (ms). Data sem hora conta como fim do dia. */
  ordem: number;
  /** Data (e hora, quando houver) como aparece na linha. */
  quandoTexto: string;
  categoria: Categoria;
  icone: React.ReactNode;
  titulo: React.ReactNode;
  autor?: string | null;
  /** Onde (ex.: vendas do contato): vai na linha do autor, em cinza. */
  contexto?: React.ReactNode;
  detalhes?: React.ReactNode[];
}

const CATEGORIAS: { id: Categoria; rotulo: string }[] = [
  { id: "contato", rotulo: "Contatos" },
  { id: "visita", rotulo: "Visitas" },
  { id: "pagamento", rotulo: "Pagamentos" },
  { id: "acordo", rotulo: "Acordos" },
  { id: "carteira", rotulo: "Carteira" },
];

const CANAL: Record<string, string> = {
  presencial: "Visita",
  ligacao: "Ligação",
  whatsapp: "WhatsApp",
};

const POR_PAGINA = 30;

// Motivos de atribuicoes_historico gravados pelo proprio banco (gatilhos e
// rotinas), sem um gestor apertando botao. Texto vai no titulo do evento.
const MOTIVO_CARTEIRA_AUTOMATICO: Record<string, string> = {
  cobrador_inativado: "cobrador inativado",
  distribuicao_automatica: "carteira automática",
  fora_da_faixa_sem_acao: "carteira automática — fora da faixa",
  // Item 87: cheque em carteira no Ciclone ou "Paga em cheque" do gestor.
  condicao_cheque: "condição de cheque — fica só com o gestor",
  "heranca: parcela sem cobrador": "parcela nova herdou o cobrador do cliente",
  // Item 104: cliente quitado sai da carteira N dias depois (padrao 7).
  quitado: "cliente quitado — sai da carteira dias depois de quitar",
  // 16/12: venda cancelada (SSOtica, gestor ou Ciclone) deixou o cliente sem
  // saldo -- sai da carteira na hora (migration 20261216000003).
  venda_cancelada: "venda cancelada — sem nada a cobrar",
};

// Correcoes de carteira feitas direto no banco (SQL aprovado pela gestao),
// sem usuario gravado. 11/12/2026: cobradora inativada por engano, 1.179
// clientes devolvidos.
const MOTIVO_CARTEIRA_CORRECAO: Record<string, string> = {
  correcao_inativacao_engano: "correção: inativação por engano",
};

type CarteiraRow = Database["public"]["Tables"]["atribuicoes_historico"]["Row"];
type RecebimentoRow =
  Database["public"]["Tables"]["recebimentos_historico"]["Row"];

interface PagamentoApp {
  id: string;
  collector_name: string | null;
  payment_method: string | null;
  notes: string | null;
}

interface AcordoLinha {
  id: string;
  status: string;
  valor_negociado: number;
  numero_parcelas: number;
  created_at: string;
  resolved_at: string | null;
  motivo_cancelamento: string | null;
  collector_id: string;
  created_by_id: string | null;
  encargos_reimputados: number | null;
  destino_pagamentos: string | null;
}

interface ContatoRow {
  id: string;
  collection_id: string;
  created_at: string;
  type: string;
  result: string;
  notes: string | null;
  next_action: string | null;
  next_action_date: string | null;
  collector_id: string | null;
}

// ---------- datas ----------

/** Timestamp ISO -> ms; data pura YYYY-MM-DD -> fim do dia LOCAL. */
const instante = (valor: string | null | undefined): number => {
  if (!valor) return 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    const [y, m, d] = valor.split("-").map(Number);
    return new Date(y, m - 1, d, 23, 59, 59).getTime();
  }
  const t = Date.parse(valor);
  return Number.isNaN(t) ? 0 : t;
};

const dataHoraTexto = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
};

/** dd/mm de uma data YYYY-MM-DD (sem passar por Date: sem fuso). */
const diaMes = (data: string): string => {
  const [, m, d] = data.split("T")[0].split("-");
  return d && m ? `${d}/${m}` : data;
};

/** Nome sem o perfil repetido ("Jose - Cobranca Interna" -> "Jose"). */
const autorCurto = (autor: string): string =>
  Object.values(USER_TYPE_LABELS).reduce(
    (txt, perfil) => txt.replace(` - ${perfil}`, ""),
    autor,
  );

const mesAno = (ms: number): string =>
  new Date(ms)
    .toLocaleDateString("pt-BR", { month: "long", year: "numeric" })
    .replace(/^\w/, (c) => c.toUpperCase());

/** Alteracoes de saldo que nao vieram de um pagamento do app. */
const ORIGENS_BAIXA = new Set([
  "erp_ou_manual",
  "ciclone",
  "script",
  "edicao_app",
  "edicao_banco",
]);

/**
 * Registro antigo ('erp_ou_manual', antes de 07/12/2026, sem distinguir
 * Ciclone de edicao manual): no horario de uma rodada do sincronismo do
 * Ciclone (5h, 8h30, 12h e 17h, ate 10 min depois) e quase certamente ele.
 */
const rodadaCiclone = (iso: string): string | null => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const min = d.getHours() * 60 + d.getMinutes();
  const rodadas = [5 * 60, 8 * 60 + 30, 12 * 60, 17 * 60];
  const r = rodadas.find((ini) => min >= ini && min <= ini + 10);
  if (r === undefined) return null;
  const h = Math.floor(r / 60);
  return r % 60 ? `${h}h${r % 60}` : `${h}h`;
};

const delta = (antes: number | null, depois: number | null) =>
  round2((depois ?? 0) - (antes ?? 0));

// ---------- componente ----------

interface Props {
  clientDocument: string;
  /** Vendas completas do cliente (para dizer a qual venda foi o contato). */
  sales: SaleGroup[];
  /** Gestor: carteira e nomes de quem registrou pagamento. */
  mostrarCarteira: boolean;
}

const LinhaDoTempoCliente: React.FC<Props> = ({
  clientDocument,
  sales,
  mostrarCarteira,
}) => {
  const { scheduledVisits, users, reincidenciaResets, collections } =
    useCollection();

  const [contatos, setContatos] = useState<ContatoRow[]>([]);
  const [acordos, setAcordos] = useState<AcordoLinha[]>([]);
  const [carteira, setCarteira] = useState<CarteiraRow[]>([]);
  const [recebimentos, setRecebimentos] = useState<RecebimentoRow[]>([]);
  const [pagamentos, setPagamentos] = useState<Map<string, PagamentoApp>>(
    new Map(),
  );
  const [cedrus, setCedrus] = useState<PagamentoCedrus[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [falhas, setFalhas] = useState<string[]>([]);
  // Cache do historico (utils/cacheHistoricoCliente): quando os dados
  // mostrados foram buscados e um contador para o "Atualizar".
  const [atualizadoEm, setAtualizadoEm] = useState<number | null>(null);
  const [versaoBusca, setVersaoBusca] = useState(0);

  const [filtro, setFiltro] = useState<Categoria | "todos">("todos");
  const [limite, setLimite] = useState(POR_PAGINA);
  const [reagAberto, setReagAberto] = useState(false);

  // parcela -> descricao da venda
  const vendaDaParcela = useMemo(() => {
    const m = new Map<string, string>();
    sales.forEach((sale) =>
      sale.installments?.forEach((inst) =>
        m.set(
          inst.id_parcela.toString(),
          sale.description || `Venda ${sale.titleNumber}`,
        ),
      ),
    );
    return m;
  }, [sales]);
  // parcela -> titulo do cliente (inclui agrupadas/renegociadas/canceladas,
  // que podem nao estar nas vendas): o "Ver titulos" das baixas do ERP.
  const parcelaPorId = useMemo(() => {
    const m = new Map<number, (typeof collections)[number]>();
    collections.forEach((c) => {
      if (c.documento === clientDocument) m.set(c.id_parcela, c);
    });
    return m;
  }, [collections, clientDocument]);
  const idsParcelas = useMemo(
    () => Array.from(vendaDaParcela.keys()).sort().join(","),
    [vendaDaParcela],
  );

  useEffect(() => {
    if (!clientDocument) return;
    let cancelado = false;

    // Ja buscado ha pouco e nada gravado no cliente desde entao: usa o cache.
    const chaveCache = `${mostrarCarteira ? "gestor" : "cobrador"}|${idsParcelas}`;
    const guardado = lerHistoricoCliente<{
      contatos: ContatoRow[];
      acordos: AcordoLinha[];
      carteira: CarteiraRow[];
      recebimentos: RecebimentoRow[];
      pagamentos: Map<string, PagamentoApp>;
      cedrus: PagamentoCedrus[];
    }>(clientDocument, chaveCache);
    if (guardado) {
      setContatos(guardado.dados.contatos);
      setAcordos(guardado.dados.acordos);
      setCarteira(guardado.dados.carteira);
      setRecebimentos(guardado.dados.recebimentos);
      setPagamentos(guardado.dados.pagamentos);
      setCedrus(guardado.dados.cedrus);
      setFalhas([]);
      setAtualizadoEm(guardado.quando);
      setCarregando(false);
      return;
    }

    setCarregando(true);
    setFalhas([]);

    const ids = idsParcelas ? idsParcelas.split(",") : [];

    const carregarContatos = async (): Promise<ContatoRow[]> => {
      if (ids.length === 0) return [];
      const { data, error } = await comRetentativa(() =>
        supabase
          .from("collection_attempts")
          .select(
            "id, collection_id, created_at, type, result, notes, next_action, next_action_date, collector_id",
          )
          .in("collection_id", ids)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true }),
      );
      if (error) throw new Error("contatos");
      return (data ?? []) as ContatoRow[];
    };

    const carregarAcordos = async (): Promise<AcordoLinha[]> => {
      const { data, error } = await comRetentativa(() =>
        supabase
          .from("acordos")
          .select(
            "id, status, valor_negociado, numero_parcelas, created_at, resolved_at, motivo_cancelamento, collector_id, created_by_id, encargos_reimputados, destino_pagamentos",
          )
          .eq("client_document", clientDocument)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true }),
      );
      if (error) throw new Error("acordos");
      return (data ?? []) as AcordoLinha[];
    };

    const carregarCarteira = async (): Promise<CarteiraRow[]> =>
      mostrarCarteira
        ? fetchAllRows<CarteiraRow>(
            (from, to) =>
              supabase
                .from("atribuicoes_historico")
                .select("*")
                .eq("documento", clientDocument)
                .order("assigned_at", { ascending: false })
                .order("id", { ascending: true })
                .range(from, to),
            () => cancelado,
          )
        : [];

    const carregarRecebimentos = async () => {
      const linhas = await fetchAllRows<RecebimentoRow>(
        (from, to) =>
          supabase
            .from("recebimentos_historico")
            .select("*")
            .eq("documento", clientDocument)
            .order("registrado_em", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        () => cancelado,
      );
      // Quem registrou cada pagamento do app (merito do cobrador).
      const idsPag = [
        ...new Set(
          linhas
            .map((r) => r.sale_payment_id)
            .filter((id): id is string => !!id),
        ),
      ];
      const mapa = new Map<string, PagamentoApp>();
      if (idsPag.length > 0) {
        const { data, error } = await supabase
          .from("sale_payments")
          .select("id, collector_name, payment_method, notes")
          .in("id", idsPag);
        if (error) console.error("Erro ao buscar pagamentos do app:", error);
        (data ?? []).forEach((p) => mapa.set(p.id, p as PagamentoApp));
      }
      return { linhas, mapa };
    };

    // Importados do Cedrus: nao passam por recebimentos_historico.
    const carregarCedrus = () =>
      fetchAllRows<PagamentoCedrus>(
        (from, to) =>
          supabase
            .from("sale_payments")
            .select(
              "id, payment_date, payment_amount, sale_number, collector_name, notes",
            )
            .eq("client_document", clientDocument)
            .eq("payment_method", "Cedrus")
            .order("payment_date", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        () => cancelado,
      );

    void (async () => {
      const [rc, ra, rcart, rrec, rced] = await Promise.allSettled([
        carregarContatos(),
        carregarAcordos(),
        carregarCarteira(),
        carregarRecebimentos(),
        carregarCedrus(),
      ]);
      if (cancelado) return;
      const erros: string[] = [];
      if (rc.status === "fulfilled") setContatos(rc.value);
      else erros.push("contatos");
      if (ra.status === "fulfilled") setAcordos(ra.value);
      else erros.push("acordos");
      if (rcart.status === "fulfilled") setCarteira(rcart.value);
      else erros.push("carteira");
      if (rrec.status === "fulfilled") {
        setRecebimentos(rrec.value.linhas);
        setPagamentos(rrec.value.mapa);
      } else erros.push("pagamentos");
      if (rced.status === "fulfilled") setCedrus(rced.value);
      else erros.push("pagamentos do Cedrus");
      [rc, ra, rcart, rrec, rced].forEach((r) => {
        if (r.status === "rejected") {
          console.error("Erro ao carregar o histórico do cliente:", r.reason);
        }
      });
      setFalhas(erros);
      setCarregando(false);
      // So guarda quando veio tudo (com falha, a proxima abertura tenta de novo).
      if (
        erros.length === 0 &&
        rc.status === "fulfilled" &&
        ra.status === "fulfilled" &&
        rcart.status === "fulfilled" &&
        rrec.status === "fulfilled" &&
        rced.status === "fulfilled"
      ) {
        setAtualizadoEm(
          guardarHistoricoCliente(clientDocument, chaveCache, {
            contatos: rc.value,
            acordos: ra.value,
            carteira: rcart.value,
            recebimentos: rrec.value.linhas,
            pagamentos: rrec.value.mapa,
            cedrus: rced.value,
          }),
        );
      } else {
        setAtualizadoEm(Date.now());
      }
    })();

    return () => {
      cancelado = true;
    };
  }, [clientDocument, mostrarCarteira, idsParcelas, versaoBusca]);

  const atualizarHistorico = () => {
    invalidarHistoricoCliente(clientDocument);
    setVersaoBusca((v) => v + 1);
  };

  const nome = useCallback(
    (id: string | null | undefined): string | null => {
      if (!id) return null;
      return (
        users?.find((u) => u.id === id)?.name ?? "usuário não identificado"
      );
    },
    [users],
  );

  const visitasDoCliente = useMemo(
    () => (scheduledVisits ?? []).filter((v) => v.clientDocument === clientDocument),
    [scheduledVisits, clientDocument],
  );

  // Proximo agendamento (contato ou visita) ainda sem desfecho.
  const proximo = useMemo(() => {
    const abertos = visitasDoCliente
      .filter((v) => v.status === "agendada")
      .sort(
        (a, b) =>
          a.scheduledDate.localeCompare(b.scheduledDate) ||
          (a.scheduledTime ?? "").localeCompare(b.scheduledTime ?? ""),
      );
    return abertos.length > 0
      ? { visita: abertos[0], outros: abertos.length - 1 }
      : null;
  }, [visitasDoCliente]);

  const reincidencia = useMemo(
    () => clientesReincidentes(visitasDoCliente, 2, reincidenciaResets)[0] ?? null,
    [visitasDoCliente, reincidenciaResets],
  );

  const eventos = useMemo<EventoLinha[]>(() => {
    const lista: EventoLinha[] = [];

    // --- Contatos: um contato grava uma linha por titulo em aberto
    // (registrar_contato); agrupa as gravadas juntas.
    const porContato = new Map<string, { row: ContatoRow; vendas: string[] }>();
    contatos.forEach((row) => {
      const chave = [row.created_at, row.type, row.result, row.notes ?? ""].join("|");
      const venda = vendaDaParcela.get(row.collection_id) ?? "Título";
      const atual = porContato.get(chave);
      if (atual) {
        if (!atual.vendas.includes(venda)) atual.vendas.push(venda);
      } else {
        porContato.set(chave, { row, vendas: [venda] });
      }
    });
    porContato.forEach(({ row, vendas }) => {
      const tipo =
        ATTEMPT_TYPE_LABELS[row.type as keyof typeof ATTEMPT_TYPE_LABELS] ??
        row.type;
      const resultado =
        ATTEMPT_RESULT_LABELS[row.result as keyof typeof ATTEMPT_RESULT_LABELS] ??
        row.result;
      const detalhes: React.ReactNode[] = [];
      if (row.notes) detalhes.push(`“${notaContatoExibicao(row.notes)}”`);
      if (row.next_action || row.next_action_date) {
        detalhes.push(
          `Próximo: ${row.next_action ?? "contato"}${
            row.next_action_date ? ` em ${parseAndFormatDate(row.next_action_date)}` : ""
          }`,
        );
      }
      lista.push({
        chave: `contato-${row.id}`,
        ordem: instante(row.created_at),
        quandoTexto: dataHoraTexto(row.created_at),
        categoria: "contato",
        icone:
          row.type === "whatsapp" ? (
            <MessageCircle className="h-4 w-4 text-indigo-600" />
          ) : (
            <Phone className="h-4 w-4 text-indigo-600" />
          ),
        titulo: (
          <>
            {tipo} · <span className="font-normal">{resultado}</span>
          </>
        ),
        autor: nome(row.collector_id),
        contexto: vendas.join(", "),
        detalhes,
      });
    });

    // --- Visitas presenciais com desfecho + agendamentos cancelados.
    visitasDoCliente.forEach((v) => {
      const canal = v.channel ?? "presencial";
      const autor = nome(v.collectorId);
      if (v.status === "cancelada") {
        const quando = v.cancellationApprovedAt || v.updatedAt || v.createdAt;
        lista.push({
          chave: `visita-${v.id}`,
          ordem: instante(quando),
          quandoTexto: dataHoraTexto(quando),
          categoria: canal === "presencial" ? "visita" : "contato",
          icone: <CalendarX className="h-4 w-4 text-gray-500" />,
          titulo: `${CANAL[canal] ?? "Agendamento"} agendada cancelada (era ${diaMes(v.scheduledDate)})`,
          autor,
          detalhes: v.cancellationRequestReason?.trim()
            ? [`Motivo: ${v.cancellationRequestReason.trim()}`]
            : undefined,
        });
        return;
      }
      // Contato agendado concluido ja aparece pelo registro do Atender.
      if (canal !== "presencial") return;
      if (v.status === "realizada" || v.status === "nao_encontrado") {
        const dia = v.dataVisitaRealizada || v.scheduledDate;
        lista.push({
          chave: `visita-${v.id}`,
          ordem: instante(dia),
          quandoTexto: parseAndFormatDate(dia).slice(0, 5),
          categoria: "visita",
          icone:
            v.status === "realizada" ? (
              <Car className="h-4 w-4 text-blue-600" />
            ) : (
              <UserX className="h-4 w-4 text-amber-600" />
            ),
          titulo:
            v.status === "realizada" ? "Visita realizada" : "Visita: cliente não encontrado",
          autor,
          detalhes: v.notes?.trim() ? [`“${v.notes.trim()}”`] : undefined,
        });
      } else if (v.status === "reagendada") {
        const quando = v.updatedAt || v.scheduledDate;
        lista.push({
          chave: `visita-${v.id}`,
          ordem: instante(quando),
          quandoTexto: v.updatedAt
            ? dataHoraTexto(v.updatedAt)
            : parseAndFormatDate(v.scheduledDate).slice(0, 5),
          categoria: "visita",
          icone: <RefreshCw className="h-4 w-4 text-amber-600" />,
          titulo: `Visita de ${diaMes(v.scheduledDate)} reagendada${
            v.rescheduledTo ? ` para ${diaMes(v.rescheduledTo)}` : ""
          }`,
          autor,
          detalhes: [
            v.rescheduleReason ? `Motivo: ${rescheduleReasonLabel(v.rescheduleReason)}` : null,
            v.notes?.trim() ? `“${v.notes.trim()}”` : null,
          ].filter(Boolean) as string[],
        });
      }
    });

    // --- Acordos
    acordos.forEach((a) => {
      const emNome =
        a.created_by_id && a.created_by_id !== a.collector_id
          ? ` (em nome de ${nome(a.collector_id)})`
          : "";
      lista.push({
        chave: `acordo-${a.id}`,
        ordem: instante(a.created_at),
        quandoTexto: dataHoraTexto(a.created_at),
        categoria: "acordo",
        icone: <Handshake className="h-4 w-4 text-amber-600" />,
        titulo: `Acordo criado: ${formatCurrency(a.valor_negociado)} em ${a.numero_parcelas}x`,
        autor: `${nome(a.created_by_id ?? a.collector_id)}${emNome}`,
      });
      if (a.status === "ativo" || !a.resolved_at) return;
      const titulo =
        a.status === "cancelado"
          ? "Acordo cancelado"
          : a.status === "quebrado"
            ? "Acordo quebrado (atraso)"
            : a.status === "cumprido"
              ? "Acordo cumprido"
              : `Acordo ${a.status}`;
      const cor =
        a.status === "cumprido"
          ? "text-emerald-600"
          : a.status === "cancelado"
            ? "text-gray-500"
            : "text-red-600";
      const detalhes: string[] = [];
      if (a.motivo_cancelamento?.trim()) {
        detalhes.push(`Motivo: ${a.motivo_cancelamento.trim()}`);
      }
      if (a.status === "cancelado" && a.destino_pagamentos === "estornar") {
        detalhes.push(
          "Valor pago no acordo estornado (a dívida voltou ao valor de antes).",
        );
      }
      if (a.status === "cancelado" && (a.encargos_reimputados ?? 0) > 0) {
        detalhes.push(
          `Juros já pagos no acordo (${formatCurrency(a.encargos_reimputados ?? 0)}) passaram a abater a dívida original.`,
        );
      }
      lista.push({
        chave: `acordo-fim-${a.id}`,
        ordem: instante(a.resolved_at),
        quandoTexto: dataHoraTexto(a.resolved_at),
        categoria: "acordo",
        icone: <Handshake className={`h-4 w-4 ${cor}`} />,
        titulo,
        detalhes,
      });
    });

    // --- Carteira (so gestor)
    carteira.forEach((row) => {
      const anterior = nome(row.cobrador_anterior_id);
      const novo = nome(row.cobrador_novo_id);
      const motivo = row.motivo ?? "";
      let icone = <ArrowRightLeft className="h-4 w-4 text-blue-600" />;
      let titulo: string;
      if (!row.cobrador_novo_id) {
        icone = <LogOut className="h-4 w-4 text-red-600" />;
        if (motivo.startsWith("liberacao: ")) {
          titulo = `Liberado da carteira de ${anterior ?? "—"} → ${motivo.slice("liberacao: ".length)}`;
        } else if (motivo === "remocao") {
          titulo = `Removido da carteira de ${anterior ?? "—"}`;
        } else {
          titulo = `Saiu da carteira de ${anterior ?? "—"}`;
        }
      } else if (!row.cobrador_anterior_id) {
        icone = <LogIn className="h-4 w-4 text-green-600" />;
        titulo =
          motivo === "importacao"
            ? `Entrou na carteira de ${novo} (importação da planilha)`
            : `Entrou na carteira de ${novo}`;
      } else if (row.cobrador_anterior_id === row.cobrador_novo_id) {
        titulo = `Reatribuído a ${novo}`;
      } else {
        titulo = `Transferido de ${anterior} para ${novo}`;
      }
      const quem = nome(row.gerente_id || null);
      // Movimentos que o proprio sistema faz (gatilhos/rotinas do banco).
      const automatico = MOTIVO_CARTEIRA_AUTOMATICO[motivo];
      if (automatico) titulo = `${titulo} (${automatico})`;
      // Correcoes feitas direto no banco, a pedido da gestao: nao sao regra
      // automatica nem tem usuario gravado.
      const correcao = MOTIVO_CARTEIRA_CORRECAO[motivo];
      if (correcao) titulo = `${titulo} (${correcao})`;
      lista.push({
        chave: `carteira-${row.id}`,
        ordem: instante(row.assigned_at),
        quandoTexto: dataHoraTexto(row.assigned_at),
        categoria: "carteira",
        icone,
        titulo,
        autor: automatico
          ? quem && motivo === "cobrador_inativado"
            ? `automático do sistema, quando ${quem} inativou o cobrador`
            : quem && motivo === "venda_cancelada"
              ? `automático do sistema, quando ${quem} cancelou a venda`
              : "automático do sistema"
          : correcao
            ? (quem ?? "correção feita direto no banco, a pedido da gestão")
          : (quem ??
            (motivo.endsWith("sem_registro")
              ? "sem registro de quem fez (caminho antigo)"
              : "sem registro de quem fez")),
      });
    });

    // --- Recebimentos: um pagamento do app, ou um mesmo instante de
    // gravacao (importacao/edicao, ou a foto inicial).
    const grupos = new Map<string, RecebimentoRow[]>();
    recebimentos.forEach((r) => {
      const chave = r.sale_payment_id
        ? `app|${r.sale_payment_id}`
        : `${r.origem}|${r.registrado_em}`;
      if (!grupos.has(chave)) grupos.set(chave, []);
      grupos.get(chave)!.push(r);
    });
    // Pagamentos do Cedrus: junto da baixa da loja; sem baixa, linha propria.
    const { porBaixa, soltos } = ligarCedrusAsBaixas(
      cedrus.filter((p) => !pagamentos.has(p.id)),
      recebimentos.filter((r) => !r.sale_payment_id),
    );
    const recebidoPor = (p: PagamentoCedrus) =>
      mostrarCarteira && p.collector_name
        ? ` · recebido por ${p.collector_name}`
        : "";
    soltos.forEach((p) => {
      lista.push({
        chave: `cedrus-${p.id}`,
        ordem: instante(p.payment_date),
        quandoTexto: diaMes(p.payment_date),
        categoria: "pagamento",
        icone: <Archive className="h-4 w-4 text-gray-500" />,
        titulo: "Pagamento no Cedrus (sistema antigo)",
        autor: mostrarCarteira ? p.collector_name : null,
        detalhes: [
          `Recebido ${formatCurrency(Number(p.payment_amount))}${
            p.sale_number ? ` · venda ${p.sale_number}` : ""
          }`,
          ...(p.notes?.trim()
            ? [
                <span key="nota" className="text-gray-500">
                  {p.notes.trim()}
                </span>,
              ]
            : []),
        ],
      });
    });
    grupos.forEach((linhas, chave) => {
      const primeira = linhas[0];
      const pagamento = primeira.sale_payment_id
        ? pagamentos.get(primeira.sale_payment_id)
        : undefined;
      const recebido = round2(
        linhas.reduce((s, r) => s + delta(r.recebido_antes, r.recebido_depois), 0),
      );
      const desconto = round2(
        linhas.reduce((s, r) => s + delta(r.desconto_antes, r.desconto_depois), 0),
      );
      const parcelas = new Set(linhas.map((r) => r.id_parcela)).size;
      // Baixa do ERP: o app grava "renegociado/agrupado/cancelado" como
      // recebido 0 e desconto = valor. Isso NAO e estorno de pagamento --
      // diz o motivo pela situacao atual das parcelas.
      let tituloErp = "Saldo da parcela alterado";
      let explicacao: string | null = null;
      // Quem fez: Ciclone, script, edicao no app (com o nome) ou no banco.
      let quemFez: string | null = null;
      if (ORIGENS_BAIXA.has(primeira.origem)) {
        if (primeira.origem === "ciclone") {
          quemFez = "Atualização automática do Ciclone";
        } else if (primeira.origem === "script") {
          quemFez = "Atualização automática (outro script)";
        } else if (primeira.origem === "edicao_app") {
          quemFez = `Edição manual no app${
            primeira.registrado_por_id
              ? ` por ${nome(primeira.registrado_por_id) ?? "usuário"}`
              : ""
          }`;
        } else if (primeira.origem === "edicao_banco") {
          quemFez = "Edição manual direto no banco";
        } else {
          const rodada = rodadaCiclone(primeira.registrado_em);
          quemFez = rodada
            ? `Atualização do Ciclone (rodada das ${rodada})`
            : "Sem identificação: edição manual ou atualização fora do horário";
        }
        const status = new Set(
          linhas.map((r) => parcelaPorId.get(r.id_parcela)?.status ?? ""),
        );
        const so = (st: string) => status.size === 1 && status.has(st);
        const virouAcordo = recebido < 0 && Math.abs(recebido + desconto) < 0.01;
        const voltou = recebido > 0 && Math.abs(recebido + desconto) < 0.01;
        // Item 139: cheque pré-datado ainda não compensado sai do recebido.
        const emCheque =
          desconto > 0 &&
          recebido <= 0 &&
          linhas.some(
            (r) => (parcelaPorId.get(r.id_parcela)?.valor_em_cheque ?? 0) > 0.01,
          );
        if (emCheque) {
          tituloErp = "Pago em cheque, a compensar";
          explicacao =
            "Não é estorno: o cheque é pré-datado e conta como recebido na data dele.";
        } else if (recebido > 0 && desconto === 0) {
          tituloErp = primeira.origem.startsWith("edicao_")
            ? "Recebimento lançado à mão"
            : "Pagamento baixado no sistema da loja";
        } else if (virouAcordo) {
          if (so("agrupado")) {
            tituloErp = "Título agrupado no sistema da loja";
            explicacao = "Não é estorno: o valor já conta em outro título (a fatura nova ou a parcela original).";
          } else if (so("cancelado")) {
            tituloErp = "Títulos cancelados no sistema da loja";
            explicacao = "Não é estorno: a venda foi cancelada na loja.";
          } else {
            tituloErp = "Renegociado no sistema da loja";
            explicacao =
              "Não é estorno: a baixa foi uma renegociação, o valor passou para os títulos do acordo.";
          }
        } else if (voltou) {
          tituloErp = "Voltou a contar como recebido";
          explicacao =
            "Um cheque que chegou na data dele, ou uma baixa que o sistema da loja passou a mostrar como pagamento.";
        } else if (recebido < 0 && desconto === 0) {
          tituloErp = "Pagamento estornado no sistema da loja";
        }
      }
      const config = {
        app: {
          icone: <Smartphone className="h-4 w-4 text-emerald-600" />,
          titulo: "Pagamento registrado no app",
        },
        erp_ou_manual: {
          icone: <FileSpreadsheet className="h-4 w-4 text-indigo-600" />,
          titulo: tituloErp,
        },
        ciclone: {
          icone: <FileSpreadsheet className="h-4 w-4 text-indigo-600" />,
          titulo: tituloErp,
        },
        script: {
          icone: <FileSpreadsheet className="h-4 w-4 text-indigo-600" />,
          titulo: tituloErp,
        },
        edicao_app: {
          icone: <FileSpreadsheet className="h-4 w-4 text-amber-600" />,
          titulo: tituloErp,
        },
        edicao_banco: {
          icone: <FileSpreadsheet className="h-4 w-4 text-amber-600" />,
          titulo: tituloErp,
        },
        ssotica: {
          icone: <FileSpreadsheet className="h-4 w-4 text-indigo-600" />,
          titulo: "Baixa pela SSÓtica (atualização automática)",
        },
        foto_inicial: {
          icone: <Camera className="h-4 w-4 text-gray-500" />,
          titulo: "Recebido até o início do histórico",
        },
        acordo: {
          icone: <Handshake className="h-4 w-4 text-amber-600" />,
          titulo: "Acordo: pagamento de parcela ou estorno",
        },
        acordo_cancelado: {
          icone: <Handshake className="h-4 w-4 text-gray-500" />,
          titulo: "Acordo cancelado: ajuste dos juros já pagos",
        },
        estorno: {
          icone: <Undo2 className="h-4 w-4 text-red-600" />,
          titulo:
            recebido > 0 || desconto > 0
              ? "Estorno desfeito"
              : "Estorno de pagamento",
        },
      }[primeira.origem] ?? {
        icone: <History className="h-4 w-4 text-gray-400" />,
        titulo: `Origem desconhecida (${primeira.origem})`,
      };
      const deErp = ORIGENS_BAIXA.has(primeira.origem);
      const valores =
        deErp && explicacao
          ? [formatCurrency(Math.abs(recebido) || Math.abs(desconto))]
          : [
              recebido !== 0 &&
                `${recebido > 0 ? "Recebido" : "Estornado"} ${formatCurrency(Math.abs(recebido))}`,
              desconto !== 0 &&
                `${desconto > 0 ? "Desconto" : "Desconto removido"} ${formatCurrency(Math.abs(desconto))}`,
            ].filter(Boolean);
      const detalhes: React.ReactNode[] = [
        `${valores.join(" · ") || "Sem mudança de valor"} — ${parcelas} parcela${
          parcelas !== 1 ? "s" : ""
        }${pagamento?.payment_method ? ` · ${pagamento.payment_method}` : ""}`,
      ];
      if (pagamento?.notes?.trim()) detalhes.push(`Obs.: ${pagamento.notes.trim()}`);
      linhas.forEach((r) => {
        const p = porBaixa.get(r.id);
        if (!p) return;
        detalhes.push(
          <span title={p.notes ?? undefined}>
            <strong>No Cedrus:</strong>{" "}
            {formatCurrency(Number(p.payment_amount))} em{" "}
            {parseAndFormatDate(p.payment_date)}
            {recebidoPor(p)}
          </span>,
        );
      });
      if (deErp && explicacao)
        detalhes.push(<span className="text-gray-500">{explicacao}</span>);
      if (deErp && quemFez)
        detalhes.push(<span className="text-gray-400">Feito por: {quemFez}</span>);
      if (deErp) {
        // Qual venda e quais titulos (numero do titulo do sistema da loja).
        const porTitulo = new Map<string, RecebimentoRow[]>();
        linhas.forEach((r) => {
          const c = parcelaPorId.get(r.id_parcela);
          const t = c?.numero_titulo ? String(c.numero_titulo) : "—";
          if (!porTitulo.has(t)) porTitulo.set(t, []);
          porTitulo.get(t)!.push(r);
        });
        const titulos = [...porTitulo.keys()].sort();
        detalhes.push(
          <details className="group">
            <summary className="cursor-pointer select-none text-indigo-600 hover:underline">
              {titulos.length === 1 ? `Título ${titulos[0]}` : `${titulos.length} títulos`} · ver
              parcelas
            </summary>
            <div className="mt-1 space-y-0.5 rounded-lg bg-white p-2 dark:bg-dark-bg">
              {titulos.map((t) =>
                porTitulo
                  .get(t)!
                  .slice()
                  .sort(
                    (a, b) =>
                      (parcelaPorId.get(a.id_parcela)?.parcela ?? 0) -
                      (parcelaPorId.get(b.id_parcela)?.parcela ?? 0),
                  )
                  .map((r) => {
                    const c = parcelaPorId.get(r.id_parcela);
                    const mudou = delta(r.recebido_antes, r.recebido_depois);
                    return (
                      <div key={r.id} className="flex flex-wrap items-center gap-x-2 tabular-nums">
                        <span className="font-medium text-gray-700 dark:text-dark-text">
                          {t}
                          {c?.parcela ? `/${c.parcela}` : ""}
                        </span>
                        {c?.data_vencimento && (
                          <span className="text-gray-400">venc. {parseAndFormatDate(c.data_vencimento)}</span>
                        )}
                        <span className="text-gray-600">{formatCurrency(Math.abs(mudou))}</span>
                        {c?.status && <span className="text-gray-400">hoje: {c.status}</span>}
                      </div>
                    );
                  }),
              )}
            </div>
          </details>,
        );
      }
      if (mostrarCarteira) {
        const donos = [
          ...new Set(linhas.map((r) => nome(r.cobrador_carteira_id))),
        ].map((n) => n ?? "sem cobrador");
        detalhes.push(
          <span className="text-gray-400">Carteira de: {donos.join(", ")}</span>,
        );
      }
      lista.push({
        chave: `receb-${chave}`,
        ordem: instante(primeira.registrado_em),
        quandoTexto: dataHoraTexto(primeira.registrado_em),
        categoria: "pagamento",
        icone: config.icone,
        titulo: config.titulo,
        autor: mostrarCarteira ? pagamento?.collector_name ?? null : null,
        detalhes,
      });
    });

    return lista.sort((a, b) => b.ordem - a.ordem);
  }, [
    contatos,
    visitasDoCliente,
    acordos,
    carteira,
    recebimentos,
    pagamentos,
    cedrus,
    vendaDaParcela,
    parcelaPorId,
    mostrarCarteira,
    nome,
  ]);

  const contagem = useMemo(() => {
    const c = new Map<Categoria, number>();
    eventos.forEach((e) => c.set(e.categoria, (c.get(e.categoria) ?? 0) + 1));
    return c;
  }, [eventos]);

  const filtrados =
    filtro === "todos" ? eventos : eventos.filter((e) => e.categoria === filtro);
  const visiveis = filtrados.slice(0, limite);

  // Separador por mes
  let mesAnterior = "";

  const hoje = todayLocalStr();

  return (
    <div className="space-y-4">
      {/* O que vem a seguir */}
      {proximo && (
        <div
          className={`flex items-start gap-2 px-3 py-2 rounded-xl border text-sm ${
            isVisitOverdue(proximo.visita, hoje)
              ? "bg-red-50 border-red-200 text-red-800"
              : "bg-indigo-50 border-indigo-100 text-indigo-900"
          }`}
        >
          <CalendarClock className="h-4 w-4 mt-0.5 shrink-0" />
          <span>
            <strong>Próximo:</strong>{" "}
            {CANAL[proximo.visita.channel ?? "presencial"] ?? "Agendamento"} em{" "}
            {parseAndFormatDate(proximo.visita.scheduledDate)}
            {proximo.visita.scheduledTime
              ? ` às ${proximo.visita.scheduledTime.slice(0, 5)}`
              : ""}{" "}
            — {nome(proximo.visita.collectorId)}
            {isVisitOverdue(proximo.visita, hoje) && " (atrasado)"}
            {proximo.outros > 0 && (
              <span className="text-xs opacity-75">
                {" "}
                · mais {proximo.outros} agendado{proximo.outros !== 1 ? "s" : ""}
              </span>
            )}
          </span>
        </div>
      )}

      {/* Reagendamentos: resumo fechado, cadeia ao clicar */}
      {reincidencia && (
        <div className="border border-amber-200 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setReagAberto((v) => !v)}
            className="w-full px-3 py-2 bg-amber-50 flex flex-wrap items-center gap-2 text-left"
            aria-expanded={reagAberto}
          >
            {reagAberto ? (
              <ChevronDown className="h-4 w-4 text-amber-600 shrink-0" />
            ) : (
              <ChevronRight className="h-4 w-4 text-amber-600 shrink-0" />
            )}
            <span className="text-sm font-semibold text-amber-900">
              Reagendado {reincidencia.totalRemarcacoes}x
            </span>
            {reincidencia.maiorCadeia >= 2 && (
              <span
                className="text-[10px] font-medium text-amber-700 bg-white border border-amber-200 rounded-md px-1.5 py-0.5"
                title="Maior sequência da MESMA cobrança sendo empurrada."
              >
                seq. {reincidencia.maiorCadeia}x
              </span>
            )}
            <span className="flex flex-wrap gap-1.5 sm:ml-auto">
              {reincidencia.motivos.map((m) => (
                <span
                  key={m.key}
                  className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-white text-amber-800 border border-amber-200"
                >
                  {m.label} ({m.count})
                </span>
              ))}
            </span>
          </button>
          {reagAberto && (
            <ol className="divide-y divide-amber-100 bg-white">
              {reincidencia.elos.map((step, i) => (
                <li
                  key={step.visitId}
                  className="px-3 py-1.5 text-xs text-gray-600 flex items-center gap-2"
                >
                  <span className="w-5 shrink-0 text-gray-400 tabular-nums">
                    {i + 1}.
                  </span>
                  <span className="font-semibold text-gray-800 tabular-nums">
                    {parseAndFormatDate(step.date)}
                  </span>
                  <span className="text-gray-400">—</span>
                  <span>{rescheduleReasonLabel(step.reasonKey)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {/* Filtros (so os que tem registro) numa linha so -- rola de lado se
          nao couber -- e Atualizar como icone no fim (24/11). */}
      {(contagem.size > 1 || (!carregando && atualizadoEm != null)) && (
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0 flex gap-1.5 overflow-x-auto text-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {contagem.size > 1 &&
              [
                { id: "todos" as const, rotulo: "Todos", total: eventos.length },
                ...CATEGORIAS.filter((c) => contagem.has(c.id)).map((c) => ({
                  ...c,
                  total: contagem.get(c.id) ?? 0,
                })),
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setFiltro(c.id);
                    setLimite(POR_PAGINA);
                  }}
                  className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full border font-medium transition-colors ${
                    filtro === c.id
                      ? "bg-gray-900 border-gray-900 text-white"
                      : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  {c.rotulo} ({c.total})
                </button>
              ))}
          </div>
          {!carregando && atualizadoEm != null && (
            <button
              type="button"
              onClick={atualizarHistorico}
              className="shrink-0 p-1.5 rounded-full text-gray-400 hover:text-indigo-600 hover:bg-gray-100"
              title={(() => {
                const min = Math.floor((Date.now() - atualizadoEm) / 60000);
                return `${min < 1 ? "Atualizado agora" : `Atualizado há ${min} min`} — clique para atualizar`;
              })()}
              aria-label="Atualizar histórico"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {falhas.length > 0 && (
        <p className="text-sm text-red-600">
          Não foi possível carregar: {falhas.join(", ")}. O histórico abaixo
          está incompleto — clique em Atualizar.
        </p>
      )}

      {carregando ? (
        <p className="text-sm text-gray-500 animate-pulse">
          Carregando histórico...
        </p>
      ) : filtrados.length === 0 ? (
        <p className="text-sm text-gray-500">Nenhum registro para este cliente.</p>
      ) : (
        <ol className="space-y-2">
          {visiveis.map((ev) => {
            const mes = mesAno(ev.ordem);
            const novoMes = mes !== mesAnterior;
            mesAnterior = mes;
            return (
              <React.Fragment key={ev.chave}>
                {novoMes && (
                  <li className="pt-2 first:pt-0 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                    {mes}
                  </li>
                )}
                {/* Sem coluna de data (24/11): cada registro num card cinza
                    claro, hora a direita do titulo, autor + venda numa
                    linha cinza. */}
                <li className="flex gap-3 rounded-xl bg-gray-50 px-3 py-2.5">
                  <span className="shrink-0 pt-0.5">{ev.icone}</span>
                  {/* Celular: hora ao lado do titulo, autor/venda embaixo.
                      Computador: hora e autor/venda numa coluna a direita. */}
                  <div className="min-w-0 flex-1 sm:flex sm:items-start sm:justify-between sm:gap-6">
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="min-w-0 text-sm font-medium text-gray-900">
                          {ev.titulo}
                        </p>
                        <span className="sm:hidden shrink-0 text-[11px] text-gray-400 tabular-nums">
                          {ev.quandoTexto.replace(",", "")}
                        </span>
                      </div>
                      {(ev.autor || ev.contexto) && (
                        <p className="sm:hidden text-xs text-gray-500 truncate">
                          {ev.autor && (
                            <span title={ev.autor}>{autorCurto(ev.autor)}</span>
                          )}
                          {ev.autor && ev.contexto && " · "}
                          {ev.contexto}
                        </p>
                      )}
                      {/* div, nao p: um detalhe pode trazer <details>
                          ("ver parcelas"), que nao pode ficar dentro de <p>. */}
                      {ev.detalhes?.map((d, i) => (
                        <div
                          key={i}
                          className="text-xs text-gray-700 mt-1 whitespace-pre-wrap break-words"
                        >
                          {d}
                        </div>
                      ))}
                    </div>
                    <div className="hidden sm:block shrink-0 text-right">
                      <div className="text-[11px] text-gray-400 tabular-nums">
                        {ev.quandoTexto.replace(",", "")}
                      </div>
                      {(ev.autor || ev.contexto) && (
                        <div className="text-xs text-gray-500 max-w-[18rem] truncate">
                          {ev.autor && (
                            <span title={ev.autor}>{autorCurto(ev.autor)}</span>
                          )}
                          {ev.autor && ev.contexto && " · "}
                          {ev.contexto}
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              </React.Fragment>
            );
          })}
        </ol>
      )}

      {filtrados.length > limite && (
        <button
          type="button"
          onClick={() => setLimite((l) => l + POR_PAGINA)}
          className="w-full py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 rounded-xl"
        >
          Ver mais antigos ({filtrados.length - limite})
        </button>
      )}

      <details className="text-xs text-gray-400">
        <summary className="cursor-pointer select-none">
          Desde quando há registro
        </summary>
        <p className="mt-1">
          {mostrarCarteira && "Carteira registrada desde 18/05/2026. "}
          Recebimentos desde 06/10/2026 (o que já estava recebido aparece como
          "Recebido até o início do histórico"). O mérito do cobrador é o
          pagamento registrado no app; a baixa do ERP confirma depois e pode
          repetir o mesmo valor.
        </p>
      </details>
    </div>
  );
};

export default LinhaDoTempoCliente;
