import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CalendarX,
  Hourglass,
  ListChecks,
  Loader2,
  PhoneOff,
  ShieldAlert,
  Store,
  Tag,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import SummaryCard from "../common/SummaryCard";
import Pagination from "../common/Pagination";
import { SaldoAberto } from "../common/SaldoAberto";
import {
  CampoBusca,
  MarcaSelecao,
  SeletorMes,
} from "../common/KitListaGestor";
import FiltroMultiplo from "../common/FiltroMultiplo";
import {
  BotaoExcel,
  BotaoLimparFiltros,
  BotaoSairSelecao,
  MenuSelecionar,
} from "../common/AcoesLista";
import { useSelecaoLista } from "../../hooks/useSelecaoLista";
import { excelReincidentes } from "../../utils/correcoesExcel";
import {
  contarPorCobrador,
  diasDesde,
  limitesDoMes,
  mesAtualStr,
  nomeDoMes,
  pilulaMenu,
  POR_PAGINA_CORRECOES as POR_PAGINA,
} from "../../utils/listaGestor";
import { useFichaCliente } from "../../hooks/useFichaCliente";
import { useCollection } from "../../contexts/CollectionContext";
import { supabase } from "../../lib/supabase";
import { Database } from "../../types/database.types";
import { ClientGroup, Collection } from "../../types";
import { isCancelado } from "../../types/status";
import { MOTIVO_CASO_LABEL } from "../../config/reincidencia";
import { rescheduleReasonLabel } from "../../config/rescheduleReasons";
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
/** "recusar": so pedido de remarcacao (decidir_caso_gestor, 07/12). */
type Decisao = "manter" | "spc" | "recusar";
const ORDENS: { key: Ordem; label: string }[] = [
  { key: "vencido", label: "Maior vencido" },
  { key: "atraso", label: "Mais dias de atraso" },
  { key: "espera", label: "Esperando há mais tempo" },
  { key: "tentativas", label: "Mais tentativas" },
];

const MOTIVOS = ["tentativas_sem_retorno", "limite_remarcacao", "fora_dia_programado"];

/** Situacao do cliente para decidir: saldo, atraso e loja de referencia. */
interface InfoCliente {
  saldo: ClientBalanceSplit;
  atraso: number;
  loja: string | null;
}

const dataBR = (iso: string | null) =>
  iso ? iso.slice(0, 10).split("-").reverse().join("/") : "";

const CasosGestor: React.FC = () => {
  const {
    users,
    fetchScheduledVisits,
    refreshCollections,
    acordoAtivoOverdueMap,
  } = useCollection();

  const [pendentes, setPendentes] = useState<Caso[] | null>(null);
  const [decididos, setDecididos] = useState<Caso[] | null>(null);
  const [info, setInfo] = useState<Map<string, InfoCliente>>(new Map());
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [secao, setSecao] = useState<"analise" | "decididos">("analise");

  // Filtros e ordem (valem para as duas listas; ordem so na analise).
  const [busca, setBusca] = useState("");
  // Filtros de marcar varios: guardam o que foi DESMARCADO (vazio = todos).
  const [semCobradores, setSemCobradores] = useState<Set<string>>(new Set());
  const [semMotivos, setSemMotivos] = useState<Set<string>>(new Set());
  const [ordem, setOrdem] = useState<Ordem>("vencido");
  const [pagina, setPagina] = useState(1);
  const [mes, setMes] = useState(mesAtualStr);

  // Decisao: uma linha (id) ou o lote ("lote").
  const [aberto, setAberto] = useState<string | null>(null);
  const [acao, setAcao] = useState<Decisao>("manter");
  const [observacao, setObservacao] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);

  // Ficha: todo reincidente tem saldo, basta a carteira.
  const fichaCliente = useFichaCliente();
  const abrirFicha = fichaCliente.abrir;
  const fichaPendente = fichaCliente.pendente;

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
    const { de, ate } = limitesDoMes(mes);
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

  // ---- filtros ----
  const casaBusca = useCallback(
    (c: Caso) => {
      const t = busca.trim().toLowerCase();
      return (
        !t ||
        (c.cliente_nome ?? "").toLowerCase().includes(t) ||
        documentoCombina(c.documento, busca)
      );
    },
    [busca],
  );

  const listaBase = useMemo(
    () => (secao === "analise" ? pendentes ?? [] : decididos ?? []),
    [secao, pendentes, decididos],
  );

  // A quantidade de cada opcao segue a busca e o outro filtro.
  const opcoesMotivo = useMemo(() => {
    const base = listaBase.filter((c) => casaBusca(c) && !semCobradores.has(c.collector_id));
    return MOTIVOS.map((m) => ({
      id: m,
      nome: MOTIVO_CASO_LABEL[m],
      qtd: base.filter((c) => c.motivo === m).length,
    }));
  }, [listaBase, casaBusca, semCobradores]);
  const opcoesCobrador = useMemo(() => {
    const qtd = new Map(
      contarPorCobrador(
        listaBase.filter((c) => casaBusca(c) && !semMotivos.has(c.motivo)),
        (c) => c.collector_id,
      ),
    );
    const todos = [...(pendentes ?? []), ...(decididos ?? [])].map((c) => c.collector_id);
    return Array.from(new Set(todos))
      .map((id) => ({ id, nome: nomePorId.get(id) ?? "Cobrador", qtd: qtd.get(id) ?? 0 }))
      .sort((a, b) => b.qtd - a.qtd || a.nome.localeCompare(b.nome, "pt-BR"));
  }, [listaBase, casaBusca, semMotivos, pendentes, decididos, nomePorId]);

  const filtrados = useMemo(() => {
    const l = listaBase.filter(
      (c) =>
        casaBusca(c) && !semMotivos.has(c.motivo) && !semCobradores.has(c.collector_id),
    );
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
  }, [listaBase, casaBusca, semMotivos, semCobradores, secao, info, ordem]);

  useEffect(() => setPagina(1), [busca, semCobradores, semMotivos, ordem, secao, mes]);
  const temFiltro = !!busca.trim() || semCobradores.size > 0 || semMotivos.size > 0;
  const limparFiltros = () => {
    setBusca("");
    setSemCobradores(new Set());
    setSemMotivos(new Set());
  };
  const selecao = useSelecaoLista(filtrados, (c) => c.id);
  const sairDaSelecao = () => {
    selecao.sair();
    setAberto(null);
  };
  const iniciarSelecao = (todos: boolean) => {
    setAberto(null);
    selecao.iniciar(todos);
  };
  const trocarSecao = (s: "analise" | "decididos") => {
    if (s === secao) return;
    sairDaSelecao();
    setSecao(s);
  };
  const itensExcel = selecao.ativa ? selecao.marcados : filtrados;
  const baixarExcel = () =>
    excelReincidentes(itensExcel, secao, (id) => (id && nomePorId.get(id)) || "", info);

  const paginaItens = filtrados.slice(
    (pagina - 1) * POR_PAGINA,
    pagina * POR_PAGINA,
  );

  // ---- decisao ----
  const decidirUm = async (c: Caso, decisao: Decisao, obs: string) => {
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
    selecao.sair();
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
          : acao === "recusar"
            ? `Pedido de ${nome} recusado. A visita continua na data atual.`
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
    const alvo = selecao.marcados;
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

  const abrirDecisao = (id: string, tipo: Decisao) => {
    setAberto(id);
    setAcao(tipo);
    setObservacao("");
    setErroAcao(null);
  };

  const qtdRemarcacao = (pendentes ?? []).filter(
    (c) => c.motivo === "limite_remarcacao",
  ).length;

  const painelDecisao = (c: Caso | null) => (
    <div className="rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50/60 dark:bg-dark-bg p-3 space-y-2">
      <p className="text-xs text-gray-700 dark:text-dark-text">
        {c === null
          ? acao === "spc"
            ? `${selecao.marcados.length} clientes saem da carteira e vão para Aguardando Jurídico. Os agendamentos deles são encerrados.`
            : `${selecao.marcados.length} clientes continuam com o cobrador. Remarcações pedidas são aplicadas.`
          : acao === "spc"
            ? "O cliente sai da carteira do cobrador e vai para Aguardando Jurídico. O agendamento dele é encerrado."
            : acao === "recusar"
              ? "O pedido é recusado e a visita continua na data atual."
              : c.motivo === "fora_dia_programado"
                ? `A visita é remarcada para ${dataBR(c.nova_data)}, fora das datas programadas.`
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
          disabled={salvando || (c === null && selecao.marcados.length === 0)}
          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40 ${
            acao === "spc"
              ? "bg-red-600 hover:bg-red-700"
              : acao === "recusar"
                ? "bg-gray-600 hover:bg-gray-700"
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
              : acao === "recusar"
                ? "Confirmar recusa"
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
          continua na carteira ou vai para o SPC. Remarcação fora das datas
          programadas: autorize ou recuse.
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
              onClick={() => trocarSecao("analise")}
              hint="Mostrar esta lista"
            />
            <SummaryCard
              selecionado={secao === "decididos"}
              icon={ListChecks}
              title={`Decididos em ${nomeDoMes(mes)}`}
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
              onClick={() => trocarSecao("decididos")}
              hint="Mostrar esta lista"
            />
          </div>

          {/* Filtros */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <CampoBusca valor={busca} onChange={setBusca} />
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
                <SeletorMes mes={mes} onChange={setMes} />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <FiltroMultiplo
                opcoes={opcoesMotivo}
                excluidos={semMotivos}
                onChange={setSemMotivos}
                textos={{ todos: "Todos os motivos", nenhum: "Nenhum motivo", plural: "motivos" }}
                pilula={{
                  icone: <Tag className="h-3 w-3" />,
                  classe: pilulaMenu(semMotivos.size > 0),
                }}
              />
              <FiltroMultiplo
                opcoes={opcoesCobrador}
                excluidos={semCobradores}
                onChange={setSemCobradores}
                textos={{ todos: "Todos os cobradores", nenhum: "Nenhum cobrador", plural: "cobradores" }}
                pilula={{
                  icone: <Users className="h-3 w-3" />,
                  classe: pilulaMenu(semCobradores.size > 0),
                }}
              />
              {temFiltro && <BotaoLimparFiltros onClick={limparFiltros} />}
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                {selecao.ativa && secao === "analise" && (
                  <>
                    <button
                      type="button"
                      onClick={() => abrirDecisao("lote", "manter")}
                      disabled={salvando || selecao.marcados.length === 0}
                      className="inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold disabled:opacity-50 bg-teal-600 text-white hover:bg-teal-700"
                    >
                      <UserCheck className="h-4 w-4" /> Manter ({selecao.marcados.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => abrirDecisao("lote", "spc")}
                      disabled={salvando || selecao.marcados.length === 0}
                      className="inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold disabled:opacity-50 bg-red-600 text-white hover:bg-red-700"
                    >
                      <ShieldAlert className="h-4 w-4" /> SPC ({selecao.marcados.length})
                    </button>
                  </>
                )}
                {!selecao.ativa && (
                  <MenuSelecionar total={filtrados.length} onIniciar={iniciarSelecao} />
                )}
                <BotaoExcel
                  total={itensExcel.length}
                  selecionando={selecao.ativa}
                  onClick={baixarExcel}
                />
                {selecao.ativa && <BotaoSairSelecao onClick={sairDaSelecao} disabled={salvando} />}
              </div>
            </div>
          </div>

          {secao === "analise" && (
            <section className="space-y-2">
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
                    const foraDoDia = c.motivo === "fora_dia_programado";
                    const remarcacao =
                      c.motivo === "limite_remarcacao" || foraDoDia;
                    return (
                      <div
                        key={c.id}
                        onClickCapture={selecao.cliqueLinha(c.id, salvando)}
                        className={`px-3 py-3 space-y-2 transition-colors ${selecao.classeLinha(c.id)}`}
                      >
                        <div className="flex gap-3">
                          {selecao.ativa && (
                            <MarcaSelecao
                              className="mt-0.5"
                              marcado={selecao.marcado(c.id)}
                              onChange={() => selecao.alternar(c.id)}
                            />
                          )}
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
                                  {foraDoDia ? (
                                    <CalendarX className="h-3.5 w-3.5" />
                                  ) : remarcacao ? (
                                    <CalendarClock className="h-3.5 w-3.5" />
                                  ) : (
                                    <PhoneOff className="h-3.5 w-3.5" />
                                  )}
                                  {foraDoDia
                                    ? "Fora do dia programado"
                                    : remarcacao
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
                            {aberto !== c.id && foraDoDia && (
                              <div className="flex gap-2 flex-shrink-0">
                                <button
                                  onClick={() => abrirDecisao(c.id, "manter")}
                                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                                >
                                  <UserCheck className="h-3.5 w-3.5" />
                                  Autorizar
                                </button>
                                <button
                                  onClick={() => abrirDecisao(c.id, "recusar")}
                                  className="inline-flex items-center gap-1 rounded-lg bg-gray-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-gray-700"
                                >
                                  <X className="h-3.5 w-3.5" />
                                  Recusar
                                </button>
                              </div>
                            )}
                            {aberto !== c.id && !foraDoDia && (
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
                  Nenhum caso decidido em {nomeDoMes(mes)}
                  {temFiltro ? " com estes filtros" : ""}.
                </div>
              ) : (
                <ul className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border/40">
                  {paginaItens.map((c) => (
                    <li
                      key={c.id}
                      onClickCapture={selecao.cliqueLinha(c.id)}
                      className={`flex items-start gap-2.5 px-3 py-2 text-xs text-gray-600 dark:text-dark-text-secondary ${selecao.classeLinha(c.id)}`}
                    >
                      {selecao.ativa && (
                        <MarcaSelecao
                          marcado={selecao.marcado(c.id)}
                          onChange={() => selecao.alternar(c.id)}
                        />
                      )}
                      <div className="min-w-0 flex-1">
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
                            : c.status === "recusado"
                              ? "Recusado"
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
                      </div>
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

      {fichaCliente.ficha}
    </div>
  );
};

export default CasosGestor;
