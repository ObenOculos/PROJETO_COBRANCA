import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Hourglass,
  ListChecks,
  Loader2,
  PhoneOff,
  Search,
  ShieldAlert,
  Store,
  UserCheck,
} from "lucide-react";
import SummaryCard from "../common/SummaryCard";
import Pagination from "../common/Pagination";
import { SaldoAberto } from "../common/SaldoAberto";
import ClientDetailModal from "./ClientDetailModal";
import { useCollection } from "../../contexts/CollectionContext";
import { useAuth } from "../../contexts/AuthContext";
import { supabase } from "../../lib/supabase";
import { Database } from "../../types/database.types";
import { ClientGroup, Collection } from "../../types";
import { isCancelado } from "../../types/status";
import { MOTIVO_CASO_LABEL } from "../../config/reincidencia";
import { rescheduleReasonLabel } from "../../config/rescheduleReasons";
import { todayLocalStr } from "../../config/visitStatus";
import {
  ClientBalanceSplit,
  clientMaxOverdueDays,
  clientReferenceStore,
  collectionsBalanceSplit,
} from "../../filters/clientStatus";
import { documentoCombina } from "../../filters/documento";
import { fetchAllRows } from "../../utils/fetchAllRows";

// Item 83: clientes reincidentes levados ao gestor -- remarcacao depois da
// 3a vez seguida, ou 5+ tentativas sem retorno reportadas pelo cobrador.
// O gestor mantem (no limite de remarcacao, a remarcacao pedida e aplicada)
// ou manda para o SPC ('Aguardando Jurídico'). RPC decidir_caso_gestor.
//
// Redesenho 02/12 (137 casos parados, nenhum decidido): cada linha traz o que
// o gestor precisa para decidir (Vencido x A vencer, atraso, loja, ha quanto
// tempo espera), Ficha do cliente, filtros (busca, cobrador, motivo),
// ordenacao (padrao: maior vencido), paginacao, decisao em lote e os
// decididos por mes.

type Caso = Database["public"]["Tables"]["casos_gestor"]["Row"];

type Ordem = "vencido" | "atraso" | "espera" | "tentativas";
const ORDENS: { key: Ordem; label: string }[] = [
  { key: "vencido", label: "Maior vencido" },
  { key: "atraso", label: "Mais dias de atraso" },
  { key: "espera", label: "Esperando há mais tempo" },
  { key: "tentativas", label: "Mais tentativas" },
];

const POR_PAGINA = 20;
const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

/** Situacao do cliente para decidir: saldo, atraso e loja de referencia. */
interface InfoCliente {
  saldo: ClientBalanceSplit;
  atraso: number;
  loja: string | null;
}

const dataBR = (iso: string | null) =>
  iso ? iso.slice(0, 10).split("-").reverse().join("/") : "";

/** Dias inteiros desde um instante (timestamp do banco). */
const diasDesde = (iso: string) =>
  Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));

const pilula = (ativo: boolean) =>
  `inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
    ativo
      ? "border-blue-600 bg-blue-600 text-white"
      : "border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-600 dark:text-dark-text-secondary hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
  }`;

const CasosGestor: React.FC = () => {
  const {
    users,
    fetchScheduledVisits,
    refreshCollections,
    acordoAtivoOverdueMap,
    requestCollections,
    getClientGroups,
  } = useCollection();
  const { user } = useAuth();

  const [pendentes, setPendentes] = useState<Caso[] | null>(null);
  const [decididos, setDecididos] = useState<Caso[] | null>(null);
  const [info, setInfo] = useState<Map<string, InfoCliente>>(new Map());
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [secao, setSecao] = useState<"analise" | "decididos">("analise");

  // Filtros e ordem (valem para as duas listas; ordem so na analise).
  const [busca, setBusca] = useState("");
  const [cobrador, setCobrador] = useState("");
  const [motivo, setMotivo] = useState("");
  const [ordem, setOrdem] = useState<Ordem>("vencido");
  const [pagina, setPagina] = useState(1);
  const [mes, setMes] = useState(() => todayLocalStr().slice(0, 7));

  // Decisao: uma linha (id) ou o lote ("lote").
  const [aberto, setAberto] = useState<string | null>(null);
  const [acao, setAcao] = useState<"manter" | "spc">("manter");
  const [observacao, setObservacao] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());

  // Ficha: os titulos nao estao carregados nesta aba; o clique pede a base
  // ativa (todo reincidente tem saldo) e abre quando ela chega.
  const [ficha, setFicha] = useState<ClientGroup | null>(null);
  const [fichaPendente, setFichaPendente] = useState<string | null>(null);
  const [baseCarregada, setBaseCarregada] = useState(false);

  const nomePorId = useMemo(
    () => new Map(users.map((u) => [u.id, u.name])),
    [users],
  );

  const carregarPendentes = useCallback(async () => {
    setErro(null);
    const { data, error } = await supabase
      .from("casos_gestor")
      .select("*")
      .eq("status", "pendente")
      .order("criado_em", { ascending: false })
      .order("id");
    if (error) {
      console.error("Erro ao carregar casos de reincidência:", error);
      setErro(
        error.code === "42P01" || error.code === "PGRST205"
          ? "A tabela de casos ainda não existe no banco (falta aplicar a migration)."
          : error.message || "Falha ao carregar os casos.",
      );
      setPendentes([]);
      return;
    }
    setPendentes(data ?? []);
  }, []);

  const carregarDecididos = useCallback(async () => {
    const [y, m] = mes.split("-").map(Number);
    const de = new Date(y, m - 1, 1).toISOString();
    const ate = new Date(y, m, 1).toISOString();
    const { data, error } = await supabase
      .from("casos_gestor")
      .select("*")
      .neq("status", "pendente")
      .gte("decidido_em", de)
      .lt("decidido_em", ate)
      .order("decidido_em", { ascending: false })
      .order("id");
    if (error) {
      console.error("Erro ao carregar casos decididos:", error);
      setDecididos([]);
      return;
    }
    setDecididos(data ?? []);
  }, [mes]);

  useEffect(() => {
    void carregarPendentes();
  }, [carregarPendentes]);
  useEffect(() => {
    setDecididos(null);
    void carregarDecididos();
  }, [carregarDecididos]);

  // Saldo/atraso/loja dos clientes em analise: so as parcelas deles (nao a
  // base inteira -- egress).
  useEffect(() => {
    if (!pendentes || pendentes.length === 0) return;
    let cancelado = false;
    const docs = Array.from(new Set(pendentes.map((c) => c.documento)));
    (async () => {
      try {
        const linhas: Collection[] = [];
        for (let i = 0; i < docs.length; i += 150) {
          const bloco = docs.slice(i, i + 150);
          const parte = await fetchAllRows<Collection>(
            (from, to) =>
              supabase
                .from("BANCO_DADOS")
                .select(
                  "id_parcela, documento, nome_da_loja, valor_original, valor_recebido, desconto, data_vencimento, status",
                )
                .in("documento", bloco)
                .order("id_parcela")
                .range(from, to) as unknown as PromiseLike<{
                data: Collection[] | null;
                error: unknown;
              }>,
            () => cancelado,
          );
          linhas.push(...parte);
        }
        if (cancelado) return;
        const porDoc = new Map<string, Collection[]>();
        linhas
          .filter((l) => !isCancelado(l.status))
          .forEach((l) => {
            const k = l.documento ?? "";
            if (!porDoc.has(k)) porDoc.set(k, []);
            porDoc.get(k)!.push(l);
          });
        const m = new Map<string, InfoCliente>();
        docs.forEach((doc) => {
          const cols = porDoc.get(doc) ?? [];
          const grupo = { document: doc, sales: [{ installments: cols }] };
          m.set(doc, {
            saldo: collectionsBalanceSplit(doc, cols, acordoAtivoOverdueMap),
            atraso: clientMaxOverdueDays(
              grupo as unknown as Pick<ClientGroup, "sales" | "document">,
              acordoAtivoOverdueMap,
            ),
            loja: clientReferenceStore(grupo as unknown as Pick<ClientGroup, "sales">),
          });
        });
        setInfo(m);
      } catch (e) {
        console.error("Erro ao carregar saldo dos reincidentes:", e);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [pendentes, acordoAtivoOverdueMap]);

  const abrirFicha = (documento: string) => {
    setFichaPendente(documento);
    void requestCollections().then(() => setBaseCarregada(true));
  };
  useEffect(() => {
    if (!fichaPendente || !baseCarregada) return;
    const g = getClientGroups().find((c) => c.document === fichaPendente);
    if (g) setFicha(g);
    else setAviso("Não foi possível abrir a ficha: cliente sem títulos em aberto.");
    setFichaPendente(null);
  }, [fichaPendente, baseCarregada, getClientGroups]);

  // ---- filtros ----
  const casaFiltro = useCallback(
    (c: Caso) => {
      if (cobrador && c.collector_id !== cobrador) return false;
      if (motivo && c.motivo !== motivo) return false;
      const t = busca.trim().toLowerCase();
      if (
        t &&
        !(c.cliente_nome ?? "").toLowerCase().includes(t) &&
        !documentoCombina(c.documento, busca)
      ) {
        return false;
      }
      return true;
    },
    [cobrador, motivo, busca],
  );

  const listaBase = useMemo(
    () => (secao === "analise" ? pendentes ?? [] : decididos ?? []),
    [secao, pendentes, decididos],
  );

  // Contagem por cobrador respeita busca e motivo (nao o proprio cobrador).
  const porCobrador = useMemo(() => {
    const m = new Map<string, number>();
    listaBase.forEach((c) => {
      if (motivo && c.motivo !== motivo) return;
      const t = busca.trim().toLowerCase();
      if (
        t &&
        !(c.cliente_nome ?? "").toLowerCase().includes(t) &&
        !documentoCombina(c.documento, busca)
      ) {
        return;
      }
      m.set(c.collector_id, (m.get(c.collector_id) ?? 0) + 1);
    });
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [listaBase, motivo, busca]);

  const filtrados = useMemo(() => {
    const l = listaBase.filter(casaFiltro);
    if (secao === "decididos") return l;
    const v = (c: Caso) => info.get(c.documento);
    const chave: Record<Ordem, (c: Caso) => number> = {
      vencido: (c) => v(c)?.saldo.vencido ?? -1,
      atraso: (c) => v(c)?.atraso ?? -1,
      espera: (c) => diasDesde(c.criado_em),
      tentativas: (c) => c.quantidade,
    };
    return [...l].sort(
      (a, b) =>
        chave[ordem](b) - chave[ordem](a) || a.id.localeCompare(b.id),
    );
  }, [listaBase, casaFiltro, secao, info, ordem]);

  useEffect(() => setPagina(1), [busca, cobrador, motivo, ordem, secao, mes]);
  useEffect(() => setSelecionados(new Set()), [busca, cobrador, motivo, secao]);

  const paginaItens = filtrados.slice(
    (pagina - 1) * POR_PAGINA,
    pagina * POR_PAGINA,
  );

  // ---- decisao ----
  const decidirUm = async (c: Caso, decisao: "manter" | "spc", obs: string) => {
    const { data, error } = await supabase.rpc("decidir_caso_gestor", {
      p_caso_id: c.id,
      p_decisao: decisao,
      p_observacao: obs.trim() || undefined,
    });
    if (error) throw error;
    return !!(data as { remarcou?: boolean } | null)?.remarcou;
  };

  const depoisDeDecidir = async (algumSpc: boolean) => {
    setAberto(null);
    setSelecionados(new Set());
    await Promise.all([
      carregarPendentes(),
      carregarDecididos(),
      fetchScheduledVisits(false),
      algumSpc ? refreshCollections() : Promise.resolve(),
    ]);
  };

  const decidir = async (c: Caso) => {
    setSalvando(true);
    setErroAcao(null);
    try {
      const remarcou = await decidirUm(c, acao, observacao);
      const nome = c.cliente_nome ?? c.documento;
      setAviso(
        acao === "spc"
          ? `${nome} saiu da carteira e foi para o SPC (Aguardando Jurídico).`
          : remarcou
            ? `${nome} continua na carteira. Remarcado para ${dataBR(c.nova_data)}.`
            : `${nome} continua na carteira.`,
      );
      await depoisDeDecidir(acao === "spc");
    } catch (e) {
      const msg = (e as { message?: string } | null)?.message;
      setErroAcao(msg || "Falha ao registrar a decisão.");
    } finally {
      setSalvando(false);
    }
  };

  const decidirLote = async () => {
    const alvo = (pendentes ?? []).filter((c) => selecionados.has(c.id));
    if (alvo.length === 0) return;
    setSalvando(true);
    setErroAcao(null);
    let ok = 0;
    const falhas: string[] = [];
    for (const c of alvo) {
      setProgresso(`${ok + falhas.length + 1} de ${alvo.length}`);
      try {
        await decidirUm(c, acao, observacao);
        ok += 1;
      } catch (e) {
        const msg = (e as { message?: string } | null)?.message;
        falhas.push(`${c.cliente_nome ?? c.documento}: ${msg ?? "falha"}`);
      }
    }
    setProgresso(null);
    setAviso(
      `${ok} ${ok === 1 ? "caso decidido" : "casos decididos"} (${acao === "spc" ? "SPC" : "mantidos na carteira"}).` +
        (falhas.length ? ` ${falhas.length} com falha: ${falhas.join("; ")}` : ""),
    );
    await depoisDeDecidir(acao === "spc" && ok > 0);
    setSalvando(false);
  };

  const abrirDecisao = (id: string, tipo: "manter" | "spc") => {
    setAberto(id);
    setAcao(tipo);
    setObservacao("");
    setErroAcao(null);
  };

  const qtdRemarcacao = (pendentes ?? []).filter(
    (c) => c.motivo === "limite_remarcacao",
  ).length;
  const todosDaPagina =
    paginaItens.length > 0 && paginaItens.every((c) => selecionados.has(c.id));

  const mudarMes = (delta: number) => {
    const [y, m] = mes.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setMes(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  const mesAtual = todayLocalStr().slice(0, 7);
  const [anoMes, numMes] = mes.split("-").map(Number);

  const painelDecisao = (c: Caso | null) => (
    <div className="rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50/60 dark:bg-dark-bg p-3 space-y-2">
      <p className="text-xs text-gray-700 dark:text-dark-text">
        {c === null
          ? acao === "spc"
            ? `${selecionados.size} clientes saem da carteira e vão para Aguardando Jurídico. Os agendamentos deles são encerrados.`
            : `${selecionados.size} clientes continuam com o cobrador. Remarcações pedidas são aplicadas.`
          : acao === "spc"
            ? "O cliente sai da carteira do cobrador e vai para Aguardando Jurídico. O agendamento dele é encerrado."
            : c.motivo === "limite_remarcacao"
              ? `O cliente continua com o cobrador e o agendamento é remarcado para ${dataBR(c.nova_data)}.`
              : "O cliente continua com o cobrador, que segue tentando."}
      </p>
      <label className="block">
        <span className="text-[11px] font-semibold text-gray-600 dark:text-dark-text-secondary">
          Observação (opcional)
        </span>
        <input
          type="text"
          value={observacao}
          onChange={(e) => setObservacao(e.target.value)}
          className="mt-0.5 w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-2.5 py-1.5 text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-teal-500"
        />
      </label>
      {erroAcao && (
        <div className="text-xs text-red-600 dark:text-red-400">{erroAcao}</div>
      )}
      <div className="flex justify-end gap-2">
        <button
          onClick={() => setAberto(null)}
          disabled={salvando}
          className="rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-medium text-gray-700 dark:text-dark-text"
        >
          Cancelar
        </button>
        <button
          onClick={() => void (c === null ? decidirLote() : decidir(c))}
          disabled={salvando}
          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40 ${
            acao === "spc"
              ? "bg-red-600 hover:bg-red-700"
              : "bg-teal-600 hover:bg-teal-700"
          }`}
        >
          {salvando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {salvando
            ? progresso
              ? `Gravando ${progresso}…`
              : "Gravando…"
            : acao === "spc"
              ? "Confirmar SPC"
              : "Confirmar"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 lg:p-5 space-y-4">
      <div>
        <h2 className="text-xl lg:text-2xl font-bold text-gray-900 dark:text-dark-text flex items-center">
          <ShieldAlert className="h-5 w-5 lg:h-6 lg:w-6 mr-2 text-amber-600 flex-shrink-0" />
          Clientes reincidentes
        </h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-dark-text-secondary">
          Mais de 3 remarcações seguidas ou 5 tentativas sem retorno. Decida:
          continua na carteira ou vai para o SPC.
        </p>
      </div>

      {aviso && (
        <div className="flex items-start justify-between gap-3 rounded-lg bg-teal-50 dark:bg-teal-900/20 px-3 py-2 text-sm text-teal-800 dark:text-teal-300">
          <span>{aviso}</span>
          <button onClick={() => setAviso(null)} className="text-xs font-medium underline">
            ok
          </button>
        </div>
      )}
      {erro && (
        <div className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {erro}
        </div>
      )}

      {pendentes === null ? (
        <div className="py-10 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
          Carregando…
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <SummaryCard
              selecionado={secao === "analise"}
              icon={Hourglass}
              title="Em análise"
              value={String(pendentes.length)}
              valueTone={pendentes.length > 0 ? "red" : "neutral"}
              caption={pendentes.length === 1 ? "caso" : "casos"}
              rows={[
                { label: "Limite de remarcações", value: String(qtdRemarcacao) },
                {
                  label: "Tentativas sem retorno",
                  value: String(pendentes.length - qtdRemarcacao),
                },
              ]}
              compact
              onClick={() => setSecao("analise")}
              hint="Mostrar esta lista"
            />
            <SummaryCard
              selecionado={secao === "decididos"}
              icon={ListChecks}
              title={`Decididos em ${MESES[numMes - 1].toLowerCase()}`}
              value={decididos === null ? "…" : String(decididos.length)}
              valueTone="neutral"
              caption={decididos?.length === 1 ? "caso" : "casos"}
              rows={[
                {
                  label: "Mantidos na carteira",
                  value: String((decididos ?? []).filter((c) => c.status === "mantido").length),
                  tone: "green",
                },
                {
                  label: "Mandados para o SPC",
                  value: String((decididos ?? []).filter((c) => c.status === "spc").length),
                },
                // Fechados pelo sistema (2026-11-19): cliente trocou de
                // cobrador ou o atual ainda nao tinha 5 tentativas sem retorno.
                ...((decididos ?? []).some((c) => c.status === "encerrado")
                  ? [
                      {
                        label: "Encerrados automaticamente",
                        value: String(
                          (decididos ?? []).filter((c) => c.status === "encerrado").length,
                        ),
                      },
                    ]
                  : []),
              ]}
              compact
              onClick={() => setSecao("decididos")}
              hint="Mostrar esta lista"
            />
          </div>

          {/* Filtros */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[12rem]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar por nome ou CPF"
                  className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg py-1.5 pl-8 pr-3 text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              {secao === "analise" ? (
                <select
                  value={ordem}
                  onChange={(e) => setOrdem(e.target.value as Ordem)}
                  aria-label="Ordenar por"
                  className="rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-2.5 py-1.5 text-sm text-gray-700 dark:text-dark-text"
                >
                  {ORDENS.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-dark-border px-1 py-0.5">
                  <button
                    onClick={() => mudarMes(-1)}
                    className="rounded p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary"
                    aria-label="Mês anterior"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-[8.5rem] text-center text-sm font-medium text-gray-800 dark:text-dark-text">
                    {MESES[numMes - 1]} {anoMes}
                  </span>
                  <button
                    onClick={() => mudarMes(1)}
                    disabled={mes >= mesAtual}
                    className="rounded p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary disabled:opacity-30"
                    aria-label="Próximo mês"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button className={pilula(!motivo)} onClick={() => setMotivo("")}>
                Todos os motivos
              </button>
              <button
                className={pilula(motivo === "tentativas_sem_retorno")}
                onClick={() => setMotivo("tentativas_sem_retorno")}
              >
                <PhoneOff className="h-3 w-3" /> Sem retorno
              </button>
              <button
                className={pilula(motivo === "limite_remarcacao")}
                onClick={() => setMotivo("limite_remarcacao")}
              >
                <CalendarClock className="h-3 w-3" /> Remarcações
              </button>
              <span className="mx-1 h-5 w-px bg-gray-200 dark:bg-dark-border" />
              <button className={pilula(!cobrador)} onClick={() => setCobrador("")}>
                Todos os cobradores
              </button>
              {porCobrador.map(([id, n]) => (
                <button
                  key={id}
                  className={pilula(cobrador === id)}
                  onClick={() => setCobrador(cobrador === id ? "" : id)}
                >
                  {nomePorId.get(id) ?? "Cobrador"}
                  <span className="opacity-70">{n}</span>
                </button>
              ))}
            </div>
          </div>

          {secao === "analise" && (
            <section className="space-y-2">
              {/* Barra do lote */}
              {filtrados.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label className="inline-flex items-center gap-2 text-gray-600 dark:text-dark-text-secondary">
                    <input
                      type="checkbox"
                      checked={todosDaPagina}
                      onChange={() =>
                        setSelecionados((s) => {
                          const n = new Set(s);
                          paginaItens.forEach((c) =>
                            todosDaPagina ? n.delete(c.id) : n.add(c.id),
                          );
                          return n;
                        })
                      }
                      className="h-4 w-4 rounded border-gray-300"
                    />
                    Marcar a página
                  </label>
                  {selecionados.size > 0 && aberto !== "lote" && (
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-gray-800 dark:text-dark-text">
                        {selecionados.size} marcados
                      </span>
                      <button
                        onClick={() => abrirDecisao("lote", "manter")}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-700"
                      >
                        <UserCheck className="h-3.5 w-3.5" /> Manter
                      </button>
                      <button
                        onClick={() => abrirDecisao("lote", "spc")}
                        className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" /> SPC
                      </button>
                      <button
                        onClick={() => setSelecionados(new Set())}
                        className="text-gray-500 underline"
                      >
                        limpar
                      </button>
                    </div>
                  )}
                </div>
              )}
              {aberto === "lote" && painelDecisao(null)}

              {filtrados.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 dark:border-dark-border py-6 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
                  {pendentes.length === 0
                    ? "Nenhum caso esperando decisão."
                    : "Nenhum caso com estes filtros."}
                </div>
              ) : (
                <div className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border/40">
                  {paginaItens.map((c) => {
                    const i = info.get(c.documento);
                    const espera = diasDesde(c.criado_em);
                    const remarcacao = c.motivo === "limite_remarcacao";
                    return (
                      <div key={c.id} className="px-3 py-3 space-y-2">
                        <div className="flex gap-3">
                          <input
                            type="checkbox"
                            checked={selecionados.has(c.id)}
                            onChange={() =>
                              setSelecionados((s) => {
                                const n = new Set(s);
                                if (n.has(c.id)) n.delete(c.id);
                                else n.add(c.id);
                                return n;
                              })
                            }
                            className="mt-1 h-4 w-4 flex-shrink-0 rounded border-gray-300"
                            aria-label="Marcar caso"
                          />
                          <div className="min-w-0 flex-1 flex flex-col lg:flex-row lg:items-start gap-2 lg:gap-4">
                            <div className="min-w-0 flex-1 space-y-1">
                              <button
                                onClick={() => abrirFicha(c.documento)}
                                title="Abrir a ficha do cliente"
                                className="text-left text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                              >
                                {c.cliente_nome ?? "(sem nome)"}
                                {fichaPendente === c.documento && (
                                  <Loader2 className="ml-1 inline h-3.5 w-3.5 animate-spin" />
                                )}
                              </button>
                              <span className="ml-1.5 text-xs text-gray-400">{c.documento}</span>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600 dark:text-dark-text-secondary">
                                <span
                                  className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400"
                                  title={MOTIVO_CASO_LABEL[c.motivo] ?? c.motivo}
                                >
                                  {remarcacao ? (
                                    <CalendarClock className="h-3.5 w-3.5" />
                                  ) : (
                                    <PhoneOff className="h-3.5 w-3.5" />
                                  )}
                                  {remarcacao
                                    ? `${c.quantidade}x remarcado`
                                    : `${c.quantidade} sem retorno`}
                                </span>
                                <span>{nomePorId.get(c.collector_id) ?? "Cobrador"}</span>
                                {i?.loja && (
                                  <span className="inline-flex items-center gap-1">
                                    <Store className="h-3 w-3" />
                                    {i.loja}
                                  </span>
                                )}
                                <span title={`Último registro: ${dataBR(c.atualizado_em)}`}>
                                  {remarcacao ? "pedido" : "última tentativa"} {dataBR(c.atualizado_em)}
                                </span>
                              </div>
                              {remarcacao && (
                                <div className="text-xs text-gray-700 dark:text-dark-text">
                                  Pediu nova data: {dataBR(c.nova_data)}
                                  {c.motivo_reagendamento
                                    ? ` (${rescheduleReasonLabel(c.motivo_reagendamento)})`
                                    : ""}
                                </div>
                              )}
                              {c.observacao && (
                                <div className="text-xs text-gray-700 dark:text-dark-text italic">
                                  “{c.observacao}”
                                </div>
                              )}
                            </div>
                            <div className="flex lg:flex-col items-center lg:items-end gap-3 lg:gap-0.5 flex-shrink-0 lg:min-w-[9rem]">
                              {i ? (
                                <>
                                  <SaldoAberto saldo={i.saldo} variante="linhas" />
                                  {i.atraso > 0 && (
                                    <div className="text-xs text-gray-500 dark:text-dark-text-secondary whitespace-nowrap">
                                      {i.atraso} dias de atraso
                                    </div>
                                  )}
                                </>
                              ) : (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-300" />
                              )}
                              <div
                                className={`text-[11px] whitespace-nowrap ${
                                  espera >= 7
                                    ? "font-semibold text-red-600 dark:text-red-400"
                                    : "text-gray-400"
                                }`}
                                title={`Chegou em ${dataBR(c.criado_em)}`}
                              >
                                esperando há {espera} {espera === 1 ? "dia" : "dias"}
                              </div>
                            </div>
                            {aberto !== c.id && (
                              <div className="flex gap-2 flex-shrink-0">
                                <button
                                  onClick={() => abrirDecisao(c.id, "manter")}
                                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                                >
                                  <UserCheck className="h-3.5 w-3.5" />
                                  Manter
                                </button>
                                <button
                                  onClick={() => abrirDecisao(c.id, "spc")}
                                  className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                                >
                                  <ShieldAlert className="h-3.5 w-3.5" />
                                  SPC
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                        {aberto === c.id && painelDecisao(c)}
                      </div>
                    );
                  })}
                </div>
              )}
              <Pagination
                page={pagina}
                total={filtrados.length}
                perPage={POR_PAGINA}
                onChange={setPagina}
              />
            </section>
          )}

          {secao === "decididos" && (
            <section className="space-y-2">
              {decididos === null ? (
                <div className="py-6 text-center text-sm text-gray-500">Carregando…</div>
              ) : filtrados.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 dark:border-dark-border py-6 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
                  Nenhum caso decidido em {MESES[numMes - 1].toLowerCase()}
                  {busca || cobrador || motivo ? " com estes filtros" : ""}.
                </div>
              ) : (
                <ul className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border/40">
                  {paginaItens.map((c) => (
                    <li
                      key={c.id}
                      className="px-3 py-2 text-xs text-gray-600 dark:text-dark-text-secondary"
                    >
                      <span
                        className={`font-semibold ${
                          c.status === "spc"
                            ? "text-red-600 dark:text-red-400"
                            : c.status === "encerrado"
                              ? "text-gray-500 dark:text-dark-text-secondary"
                              : "text-teal-600 dark:text-teal-400"
                        }`}
                      >
                        {c.status === "spc"
                          ? "SPC"
                          : c.status === "encerrado"
                            ? "Encerrado"
                            : "Mantido"}
                      </span>{" "}
                      ·{" "}
                      <button
                        onClick={() => abrirFicha(c.documento)}
                        title="Abrir a ficha do cliente"
                        className="font-medium text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        {c.cliente_nome ?? c.documento}
                      </button>
                      {fichaPendente === c.documento && (
                        <Loader2 className="ml-1 inline h-3 w-3 animate-spin" />
                      )}{" "}
                      · {MOTIVO_CASO_LABEL[c.motivo] ?? c.motivo} ·{" "}
                      {nomePorId.get(c.collector_id) ?? "cobrador"} ·{" "}
                      {c.status === "encerrado"
                        ? "encerrado pelo sistema"
                        : `decidido por ${
                            c.decidido_por
                              ? (nomePorId.get(c.decidido_por) ?? "gestor")
                              : "gestor"
                          }`}{" "}
                      em {dataBR(c.decidido_em)}
                      {c.observacao_gestor && ` — ${c.observacao_gestor}`}
                    </li>
                  ))}
                </ul>
              )}
              <Pagination
                page={pagina}
                total={filtrados.length}
                perPage={POR_PAGINA}
                onChange={setPagina}
              />
            </section>
          )}
        </>
      )}

      {ficha && (
        <ClientDetailModal
          clientGroup={ficha}
          userType={user?.type || "manager"}
          onClose={() => setFicha(null)}
        />
      )}
    </div>
  );
};

export default CasosGestor;
