import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  CarteiraPorCobrador,
  SeletorCobrador,
} from "./common/SeletorCobrador";
import {
  Users,
  UserPlus,
  UserMinus,
  CheckCircle2,
  Loader2,
  CalendarClock,
  AlertTriangle,
  X,
  Tag,
} from "lucide-react";
import { useCollection } from "../contexts/CollectionContext";
import { supabase } from "../lib/supabase";
import {
  ALL_SITUACOES,
  SITUACAO_BY_PROFILE,
  channelsForCollectorType,
} from "../config/profiles";
import {
  AgendamentosNaAtribuicao,
  AtribuicaoResultado,
  UserType,
} from "../types";

interface ClientWithCollections {
  uniqueKey: string;
  documento: string;
  cliente: string;
  collections: { id_parcela: number; situacao?: string | null }[];
  collectorId?: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  selectedClients: Set<string>;
  clientsData: ClientWithCollections[];
  collectors: { id: string; name: string; type?: UserType; active?: boolean }[];
  /** Clientes e vencido por cobrador, mostrados ao lado do nome. */
  carteira?: CarteiraPorCobrador;
  onComplete?: () => void;
}

type CollectorAction = "assign" | "remove" | "skip";

// Situações da fonte única (config/profiles), entre os dois valores de controle.
// `situacoes` recebe o dominio do perfil de destino quando ha um cobrador
// escolhido (SITUACAO_BY_PROFILE), ou ALL_SITUACOES caso contrario — evita
// deixar escolher, por exemplo, "Cobrança Interna" numa atribuicao pro
// Terceirizado.
const buildStatusOptions = (situacoes: readonly string[]) => [
  { value: "skip", label: "Não alterar" },
  ...situacoes.map((s) => ({ value: s, label: s })),
  { value: "empty", label: "Vazio (limpar)" },
];

const ACOES: {
  value: CollectorAction;
  label: string;
  icon: typeof Users;
}[] = [
  { value: "assign", label: "Atribuir", icon: UserPlus },
  { value: "remove", label: "Remover", icon: UserMinus },
  { value: "skip", label: "Não alterar", icon: Users },
];

/** O que aconteceu, para a tela final (no lugar do antigo log em "terminal"). */
interface Resumo {
  movidos: number;
  /** Ja estavam com o cobrador escolhido (ou sem cobrador, na remocao). */
  jaEstavam: number;
  transferidos: number;
  cancelados: number;
  barrados: string[];
  parcelasSituacao: number | null;
  erro: string | null;
}

const plural = (n: number, um: string, varios: string) =>
  `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

/**
 * Atribuicao em massa (aba Atribuicao › Manual). Uma tela so, no padrao dos
 * modais do projeto (cabecalho com titulo/subtitulo, corpo, rodape com acoes);
 * a escolha do que fazer com agendamento em aberto fica no proprio formulario,
 * sem janela por cima (02/12).
 */
const BulkAssignmentModal: React.FC<Props> = ({
  isOpen,
  onClose,
  selectedClients,
  clientsData,
  collectors,
  carteira,
  onComplete,
}) => {
  const {
    assignCollectorToClients,
    removeCollectorFromClients,
    applyLocalAssignment,
    applyLocalRemoval,
    applyLocalStatus,
    scheduledVisits,
    users,
  } = useCollection();

  const [fase, setFase] = useState<"form" | "rodando" | "fim">("form");
  const [collectorAction, setCollectorAction] =
    useState<CollectorAction>("assign");
  const [selectedCollector, setSelectedCollector] = useState("");
  const [statusAction, setStatusAction] = useState("skip");
  const [agendamentos, setAgendamentos] = useState<"transferir" | "cancelar">(
    "transferir",
  );
  const [progressCompleted, setProgressCompleted] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [resumo, setResumo] = useState<Resumo | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFase("form");
      setCollectorAction("assign");
      setSelectedCollector("");
      setStatusAction("skip");
      setAgendamentos("transferir");
      setProgressCompleted(0);
      setProgressTotal(0);
      setResumo(null);
    }
  }, [isOpen]);

  const targetCollectorType =
    collectorAction === "assign" && selectedCollector
      ? (users.find((u) => u.id === selectedCollector)?.type as
          | UserType
          | undefined)
      : undefined;

  // Dominio de situacao do cobrador escolhido — so restringe quando a acao e
  // "atribuir" e ha um cobrador selecionado; "remover"/"nao alterar" cobrador
  // nao tem um unico perfil de destino, entao mantem a lista completa.
  const targetSituacoes =
    !targetCollectorType ||
    targetCollectorType === "manager" ||
    targetCollectorType === "financeiro"
      ? ALL_SITUACOES
      : SITUACAO_BY_PROFILE[targetCollectorType];
  const statusOptions = buildStatusOptions(targetSituacoes);

  // Se o status escolhido deixou de pertencer ao dominio (ex.: trocou o
  // cobrador de destino depois de escolher o status), volta pra "nao alterar"
  // em vez de deixar selecionado um valor que nao aparece mais na lista.
  useEffect(() => {
    if (
      statusAction !== "skip" &&
      statusAction !== "empty" &&
      !targetSituacoes.includes(statusAction)
    ) {
      setStatusAction("skip");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetSituacoes]);

  if (!isOpen) return null;

  const clientsList = Array.from(selectedClients)
    .map((key) => clientsData.find((c) => c.uniqueKey === key))
    .filter(Boolean) as ClientWithCollections[];
  const totalParcelas = clientsList.reduce(
    (s, c) => s + c.collections.length,
    0,
  );

  // Agendamentos em aberto (status agendada) dos clientes selecionados. Na
  // troca de cobrador o servidor leva junto so o canal que o perfil novo usa
  // (presencial = Externo; ligacao/whatsapp = carteira) e cancela o resto --
  // nenhum agendamento fica com quem nao tem mais o cliente (02/12).
  const selectedDocs = new Set(
    clientsList.map((c) => c.documento).filter(Boolean),
  );
  const transferableChannels = channelsForCollectorType(targetCollectorType);
  const pendingVisits = scheduledVisits.filter(
    (v) =>
      v.clientDocument &&
      selectedDocs.has(v.clientDocument) &&
      v.status === "agendada" &&
      // Ja esta com o cobrador escolhido: nao ha o que perguntar.
      !(collectorAction === "assign" && v.collectorId === selectedCollector),
  );
  const pendingVisitsCount = pendingVisits.length;
  const incompatibleVisitsCount = pendingVisits.filter(
    (v) => !transferableChannels.includes(v.channel ?? "presencial"),
  ).length;
  const selectedCollectorName =
    collectors.find((c) => c.id === selectedCollector)?.name ??
    selectedCollector;

  const mexeNoCobrador =
    (collectorAction === "assign" && !!selectedCollector) ||
    collectorAction === "remove";
  const mostrarAgendamentos = mexeNoCobrador && pendingVisitsCount > 0;

  const podeConfirmar =
    (collectorAction === "assign" && selectedCollector !== "") ||
    collectorAction === "remove" ||
    (collectorAction === "skip" && statusAction !== "skip");

  const totalBatches =
    // Lotes iguais aos do contexto: 500 na atribuicao, 200 na remocao.
    (collectorAction === "assign"
      ? Math.ceil(clientsList.length / 500)
      : collectorAction === "remove"
        ? Math.ceil(clientsList.length / 200)
        : 0) +
    (statusAction !== "skip" ? 1 : 0);

  const fechar = fase === "rodando" ? () => {} : onClose;

  const execute = async () => {
    // Sem pergunta, "Atribuir" usa a regra nova mesmo assim (agendamento
    // acompanha o cliente): a trava antiga segurava cliente cujo agendamento
    // ja era do cobrador escolhido. Remover sem pergunta = nao ha agendamento.
    const modo: AgendamentosNaAtribuicao = mostrarAgendamentos
      ? collectorAction === "remove"
        ? "cancelar"
        : agendamentos
      : collectorAction === "assign"
        ? "transferir"
        : "travar";
    setFase("rodando");
    setProgressTotal(Math.max(totalBatches, 1));
    let completed = 0;
    const avancar = () => {
      completed++;
      setProgressCompleted(completed);
    };
    const r: Resumo = {
      movidos: 0,
      jaEstavam: 0,
      transferidos: 0,
      cancelados: 0,
      barrados: [],
      parcelasSituacao: null,
      erro: null,
    };
    let barradosDocs = new Set<string>();

    const identifiers = clientsList.map((c) => ({
      document: c.documento || undefined,
      clientName: !c.documento ? c.cliente : undefined,
    }));

    const registrar = (resultado: AtribuicaoResultado) => {
      barradosDocs = new Set(resultado.bloqueados);
      r.transferidos = resultado.transferidos.length;
      r.cancelados = resultado.cancelados.length;
      r.barrados = resultado.bloqueados.map(
        (doc) => clientsList.find((c) => c.documento === doc)?.cliente ?? doc,
      );
      const ja = clientsList.filter((c) =>
        collectorAction === "assign"
          ? c.collectorId === selectedCollector
          : !c.collectorId,
      ).length;
      r.jaEstavam = ja;
      r.movidos = Math.max(
        clientsList.length - resultado.bloqueados.length - ja,
        0,
      );
    };

    try {
      if (collectorAction === "assign" && selectedCollector) {
        const resultado = await assignCollectorToClients(
          selectedCollector,
          identifiers,
          true,
          avancar,
          modo,
        );
        // Atualizacao otimista: reflete no estado local (sem refetch) so o
        // que o servidor confirmou -- cliente barrado fica como estava.
        applyLocalAssignment(selectedCollector, identifiers, resultado);
        registrar(resultado);
      } else if (collectorAction === "remove") {
        const resultado = await removeCollectorFromClients(
          identifiers,
          true,
          avancar,
          modo === "cancelar" ? "cancelar" : "travar",
        );
        applyLocalRemoval(identifiers, resultado);
        registrar(resultado);
      }

      if (statusAction !== "skip") {
        const statusValue = statusAction === "empty" ? null : statusAction;
        // Cliente que ficou com o cobrador atual (barrado) mantem a situacao:
        // senao ficaria, por exemplo, "Cobrança Interna" com o Externo.
        const allIds = clientsList
          .filter((c) => !barradosDocs.has(c.documento))
          .flatMap((c) => c.collections.map((col) => col.id_parcela));
        const chunkSize = 500;
        for (let i = 0; i < allIds.length; i += chunkSize) {
          const chunk = allIds.slice(i, i + chunkSize);
          const { error } = await supabase
            .from("BANCO_DADOS")
            .update({ situacao: statusValue })
            .in("id_parcela", chunk);
          if (error) throw new Error(error.message);
        }
        applyLocalStatus(allIds, statusValue);
        r.parcelasSituacao = allIds.length;
        avancar();
      }
      onComplete?.();
    } catch (err) {
      // Erro do Supabase (PostgrestError) e objeto comum, nao Error: sem ler
      // `message` a causa real (tempo limite, regra do banco) se perdia.
      r.erro =
        err instanceof Error
          ? err.message
          : ((err as { message?: string })?.message ?? "Erro desconhecido");
    }
    setResumo(r);
    setFase("fim");
  };

  const pct =
    progressTotal > 0
      ? Math.round((progressCompleted / progressTotal) * 100)
      : 0;

  const labelCls =
    "block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1.5";
  const selectCls =
    "w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-3 py-2 text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-blue-500";

  const LinhaResumo = ({
    ok = true,
    children,
  }: {
    ok?: boolean;
    children: React.ReactNode;
  }) => (
    <li className="flex items-start gap-2 text-sm text-gray-700 dark:text-dark-text">
      {ok ? (
        <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-green-600" />
      ) : (
        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
      )}
      <span>{children}</span>
    </li>
  );

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={fechar} />
      <div className="relative bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">
        {/* Cabeçalho */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100 dark:border-dark-border">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-dark-text flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-blue-600" />
              Atribuir cobrador
            </h2>
            <p className="text-xs text-gray-500 dark:text-dark-text-secondary mt-0.5">
              {plural(clientsList.length, "cliente selecionado", "clientes selecionados")}{" "}
              · {plural(totalParcelas, "parcela", "parcelas")}
            </p>
          </div>
          {fase !== "rodando" && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-dark-bg"
              aria-label="Fechar"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Formulário */}
        {fase === "form" && (
          <>
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <div>
                <span className={labelCls}>Cobrador</span>
                <div className="grid grid-cols-3 gap-2">
                  {ACOES.map(({ value, label, icon: Icon }) => {
                    const ativo = collectorAction === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setCollectorAction(value)}
                        aria-pressed={ativo}
                        className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-semibold transition-colors ${
                          ativo
                            ? value === "remove"
                              ? "border-red-400 bg-red-50 text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300"
                              : "border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-600 dark:bg-blue-900/20 dark:text-blue-300"
                            : "border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-dark-border dark:text-dark-text-secondary dark:hover:bg-dark-bg"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        {label}
                      </button>
                    );
                  })}
                </div>

                {collectorAction === "assign" && (
                  <div className="mt-2">
                    {/* So ativos: inativo nao recebe cliente (02/12). */}
                    <SeletorCobrador
                      cobradores={collectors.filter((c) => c.active !== false)}
                      value={selectedCollector}
                      onChange={setSelectedCollector}
                      carteira={carteira}
                    />
                  </div>
                )}
                {collectorAction === "remove" && (
                  <p className="mt-2 text-xs text-gray-500 dark:text-dark-text-secondary">
                    Os clientes ficam sem cobrador.
                  </p>
                )}
              </div>

              {mostrarAgendamentos && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-900/20 p-3 space-y-2.5">
                  <div className="flex items-start gap-2 text-sm text-amber-900 dark:text-amber-200">
                    <CalendarClock className="h-4 w-4 mt-0.5 shrink-0" />
                    <span>
                      <strong>
                        {plural(pendingVisitsCount, "agendamento", "agendamentos")}
                      </strong>{" "}
                      em aberto com o cobrador atual.
                    </span>
                  </div>
                  {collectorAction === "remove" ? (
                    <p className="text-xs text-amber-800 dark:text-amber-300 pl-6">
                      {pendingVisitsCount === 1 ? "Será cancelado" : "Serão cancelados"}{" "}
                      (motivo &ldquo;Troca de cobrador&rdquo;, fica no histórico).
                    </p>
                  ) : (
                    <div className="pl-6 space-y-1.5">
                      {(
                        [
                          {
                            v: "transferir",
                            t: `Transferir para ${selectedCollectorName}`,
                          },
                          {
                            v: "cancelar",
                            t: "Cancelar (motivo “Troca de cobrador”)",
                          },
                        ] as const
                      ).map((o) => (
                        <label
                          key={o.v}
                          className="flex items-center gap-2 text-sm text-gray-800 dark:text-dark-text cursor-pointer"
                        >
                          <input
                            type="radio"
                            name="bulkAgendamentos"
                            checked={agendamentos === o.v}
                            onChange={() => setAgendamentos(o.v)}
                            className="h-4 w-4 accent-blue-600"
                          />
                          {o.t}
                        </label>
                      ))}
                      {agendamentos === "transferir" &&
                        incompatibleVisitsCount > 0 && (
                          <p className="text-xs text-amber-800 dark:text-amber-300">
                            {incompatibleVisitsCount === pendingVisitsCount
                              ? "O canal não serve para esse cobrador: será cancelado de qualquer forma."
                              : `${incompatibleVisitsCount} com canal que não serve para esse cobrador ${incompatibleVisitsCount === 1 ? "será cancelado" : "serão cancelados"}.`}
                          </p>
                        )}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="bulk-status" className={labelCls}>
                  <Tag className="inline h-3.5 w-3.5 mr-1 -mt-0.5 text-gray-400" />
                  Situação das parcelas
                </label>
                <select
                  id="bulk-status"
                  name="bulkStatus"
                  value={statusAction}
                  onChange={(e) => setStatusAction(e.target.value)}
                  className={selectCls}
                >
                  {statusOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 px-5 py-3 border-t border-gray-100 dark:border-dark-border">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-gray-200 dark:border-dark-border px-4 py-2 text-sm font-medium text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={execute}
                disabled={!podeConfirmar}
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-40 disabled:cursor-not-allowed ${
                  collectorAction === "remove"
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-blue-600 hover:bg-blue-700"
                }`}
              >
                {collectorAction === "remove" ? (
                  <UserMinus className="h-4 w-4" />
                ) : (
                  <UserPlus className="h-4 w-4" />
                )}
                {collectorAction === "remove"
                  ? "Remover cobrador"
                  : collectorAction === "assign"
                    ? "Atribuir"
                    : "Alterar situação"}
              </button>
            </div>
          </>
        )}

        {/* Processando */}
        {fase === "rodando" && (
          <div className="p-6 space-y-3">
            <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-dark-text">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
              Salvando…
            </div>
            <div className="h-2 w-full rounded-full bg-gray-100 dark:bg-dark-bg overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-500"
                style={{ width: `${Math.max(pct, 5)}%` }}
              />
            </div>
          </div>
        )}

        {/* Resultado */}
        {fase === "fim" && resumo && (
          <>
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {resumo.erro ? (
                <div className="flex items-start gap-2 rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>Não foi possível concluir: {resumo.erro}</span>
                </div>
              ) : (
                <ul className="space-y-2">
                  {collectorAction !== "skip" && resumo.movidos > 0 && (
                    <LinhaResumo>
                      {collectorAction === "assign" ? (
                        <>
                          {plural(resumo.movidos, "cliente passou", "clientes passaram")}{" "}
                          para <strong>{selectedCollectorName}</strong>
                        </>
                      ) : (
                        <>
                          {plural(resumo.movidos, "cliente ficou", "clientes ficaram")}{" "}
                          sem cobrador
                        </>
                      )}
                    </LinhaResumo>
                  )}
                  {collectorAction !== "skip" && resumo.jaEstavam > 0 && (
                    <LinhaResumo>
                      {collectorAction === "assign" ? (
                        <>
                          {plural(resumo.jaEstavam, "cliente já estava", "clientes já estavam")}{" "}
                          com <strong>{selectedCollectorName}</strong>
                        </>
                      ) : (
                        <>
                          {plural(resumo.jaEstavam, "cliente já estava", "clientes já estavam")}{" "}
                          sem cobrador
                        </>
                      )}
                    </LinhaResumo>
                  )}
                  {resumo.transferidos > 0 && (
                    <LinhaResumo>
                      Agendamento transferido junto em{" "}
                      {plural(resumo.transferidos, "cliente", "clientes")}
                    </LinhaResumo>
                  )}
                  {resumo.cancelados > 0 && (
                    <LinhaResumo>
                      Agendamento cancelado em{" "}
                      {plural(resumo.cancelados, "cliente", "clientes")}
                    </LinhaResumo>
                  )}
                  {resumo.parcelasSituacao !== null && (
                    <LinhaResumo>
                      Situação alterada em{" "}
                      {plural(resumo.parcelasSituacao, "parcela", "parcelas")}
                    </LinhaResumo>
                  )}
                  {resumo.barrados.length > 0 && (
                    <LinhaResumo ok={false}>
                      {plural(
                        resumo.barrados.length,
                        "cliente não mudou",
                        "clientes não mudaram",
                      )}{" "}
                      de cobrador (acordo ativo ou cancelamento de visita
                      aguardando aprovação):
                      <span className="block mt-1 text-xs text-gray-500 dark:text-dark-text-secondary">
                        {resumo.barrados.join(", ")}
                      </span>
                    </LinhaResumo>
                  )}
                </ul>
              )}
            </div>
            <div className="flex justify-end px-5 py-3 border-t border-gray-100 dark:border-dark-border">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-gray-900 dark:bg-white px-4 py-2 text-sm font-semibold text-white dark:text-gray-900"
              >
                Fechar
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};

export default BulkAssignmentModal;
