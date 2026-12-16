import React, { useEffect, useMemo, useRef, useState } from "react";
import SeletorData from "../common/SeletorData";
import Pagination from "../common/Pagination";
import { MarcaSelecao } from "../common/KitListaGestor";
import {
  Search,
  Clock,
  Save,
  X,
  AlertCircle,
  CheckCircle,
  Users,
} from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useCollection } from "../../contexts/CollectionContext";
import { todayLocalStr } from "../../config/visitStatus";
import { documentoCombina } from "../../filters/documento";
import { hasOpenBalance } from "../../filters/clientStatus";
import { ScheduledVisit, ScheduledVisitChannel } from "../../types";

interface ContactSchedulerProps {
  /** Cobrador para quem os contatos serão agendados. */
  collectorId: string;
  /**
   * Presente quando aberto como modal (gestor, a partir do Resumo por
   * Cobrador). Ausente = página própria do menu lateral do cobrador.
   */
  onClose?: () => void;
}

const CLIENTS_PER_PAGE = 25;

// Agendamento em MASSA de contato (ligação/WhatsApp) para o cobrador de
// carteira (interno/terceirizado/jurídico) -- equivalente funcional ao
// VisitScheduler do externo (mesma scheduleVisit/scheduled_visits por
// baixo, mesmos indicadores do gestor), mas sem herdar a complexidade de
// rota/mapa/endereço: so filtra por nome/documento/cidade e agenda a mesma
// data/hora para todos os selecionados. Ver docs/plans (plano salvo desta
// feature) e LogContactModal ("Atender", etapa 2: agendamento individual
// de um contato pontual).
const ContactScheduler: React.FC<ContactSchedulerProps> = ({
  collectorId,
  onClose,
}) => {
  const { user } = useAuth();
  const { getClientGroups, scheduleVisit, scheduledVisits, users } =
    useCollection();

  const collectorName = useMemo(
    () => users.find((u) => u.id === collectorId)?.name,
    [users, collectorId],
  );

  // So quem ainda deve: os quitados do cobrador de carteira tambem vem
  // carregados (Carteira completa, selo "Quitado"), mas nao se agenda
  // cobranca para eles (2026-11-13).
  const allClients = useMemo(
    () =>
      getClientGroups(collectorId).filter((g) => hasOpenBalance(g.pendingValue)),
    [getClientGroups, collectorId],
  );

  // Mesma regra do índice único do banco (uniq_active_visit_per_client):
  // cliente com contato ativo (qualquer canal) não pode ser selecionado de
  // novo -- primeiro precisa concluir ou reagendar o que já existe.
  const scheduledDocuments = useMemo(() => {
    const set = new Set<string>();
    scheduledVisits.forEach((v) => {
      if (v.collectorId === collectorId && v.status === "agendada") {
        set.add(v.clientDocument);
      }
    });
    return set;
  }, [scheduledVisits, collectorId]);

  const selectableClients = useMemo(
    () => allClients.filter((c) => !scheduledDocuments.has(c.document)),
    [allClients, scheduledDocuments],
  );

  const [search, setSearch] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [page, setPage] = useState(1);

  const cities = useMemo(
    () =>
      Array.from(
        new Set(selectableClients.map((c) => c.city).filter(Boolean)),
      ).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [selectableClients],
  );

  const filteredClients = useMemo(() => {
    const term = search.trim().toLowerCase();
    return selectableClients.filter((c) => {
      if (cityFilter && c.city !== cityFilter) return false;
      if (!term) return true;
      return (
        c.client.toLowerCase().includes(term) ||
        Boolean(c.razaoSocial?.toLowerCase().includes(term)) ||
        documentoCombina(c.document, term) ||
        Boolean(c.codigoErp?.includes(term))
      );
    });
  }, [selectableClients, search, cityFilter]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredClients.length / CLIENTS_PER_PAGE),
  );
  // Pagina que passou do fim (a lista encolheu depois de agendar): volta
  // para a ultima que existe.
  const pageAtual = Math.min(page, totalPages);
  const paginatedClients = filteredClients.slice(
    (pageAtual - 1) * CLIENTS_PER_PAGE,
    pageAtual * CLIENTS_PER_PAGE,
  );

  // Trocar de pagina volta a lista para o topo.
  const listaRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    listaRef.current?.scrollTo({ top: 0 });
  }, [pageAtual]);

  const [selected, setSelected] = useState<Set<string>>(new Set());

  const toggleOne = (doc: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(doc)) next.delete(doc);
      else next.add(doc);
      return next;
    });
  };

  const allFilteredSelected =
    filteredClients.length > 0 &&
    filteredClients.every((c) => selected.has(c.document));

  const toggleAllFiltered = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredClients.forEach((c) => next.delete(c.document));
      } else {
        filteredClients.forEach((c) => next.add(c.document));
      }
      return next;
    });
  };

  const [channel, setChannel] = useState<ScheduledVisitChannel>("ligacao");
  const [date, setDate] = useState(todayLocalStr());
  const [time, setTime] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    success: number;
    errors: string[];
  } | null>(null);

  const handleSubmit = async () => {
    if (selected.size === 0 || !date || submitting) return;
    setSubmitting(true);
    setResult(null);

    let success = 0;
    const errors: string[] = [];
    const clientsByDoc = new Map(allClients.map((c) => [c.document, c]));

    // Sequencial (nao Promise.all): mesmo padrao do VisitScheduler -- evita
    // corrida excessiva contra o indice unico do banco e mantem a contagem
    // de sucesso/erro simples de acompanhar.
    for (const doc of selected) {
      const client = clientsByDoc.get(doc);
      if (!client) continue;
      try {
        await scheduleVisit({
          collectorId,
          clientDocument: client.document,
          clientName: client.client,
          scheduledDate: date,
          scheduledTime: time || undefined,
          status: "agendada",
          notes: notes.trim() || undefined,
          channel,
          scheduled_by_manager_id:
            user?.type === "manager" ? user.id : undefined,
        } as Omit<ScheduledVisit, "id" | "createdAt">);
        success++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        errors.push(
          `${client.client}: ${
            message.includes("duplicate key") || message.includes("unique")
              ? "já tem um contato agendado em aberto"
              : message
          }`,
        );
      }
    }

    setSubmitting(false);
    setSelected(new Set());
    setResult({ success, errors });
  };


  const nFiltradosMarcados = filteredClients.filter((c) =>
    selected.has(c.document),
  ).length;

  const content = (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex shrink-0 items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-dark-text flex items-center gap-2">
            <Users className="w-5 h-5 text-indigo-600" />
            Agendamento em Massa
          </h2>
          {collectorName && (
            <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
              Cobrador: {collectorName}
            </p>
          )}
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary rounded-full transition-colors"
          >
            <X className="w-5 h-5 text-gray-500" />
          </button>
        )}
      </div>

      {result && (
        <div
          className={`shrink-0 p-3 rounded-xl text-sm flex items-start gap-2 max-h-32 overflow-y-auto ${
            result.errors.length === 0
              ? "bg-green-50 border border-green-100 text-green-700"
              : "bg-amber-50 border border-amber-100 text-amber-700"
          }`}
        >
          {result.errors.length === 0 ? (
            <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          )}
          <div>
            <p className="font-bold">
              {result.success}{" "}
              {result.success === 1 ? "contato agendado" : "contatos agendados"}
              {result.errors.length > 0 && `, ${result.errors.length} com erro`}
            </p>
            {result.errors.length > 0 && (
              <ul className="list-disc pl-4 mt-1 space-y-0.5">
                {result.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Duas colunas no computador: a lista (so ela rola) e, ao lado, canal,
          data e o botao sempre a vista. No celular, uma embaixo da outra. */}
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[minmax(0,1fr)]">
        <div className="flex min-h-0 flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-dark-border dark:bg-dark-bg">
          <div className="grid shrink-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Buscar por nome, razão social, CPF/CNPJ ou código..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-200 outline-none transition-all dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
              />
            </div>
            <select
              value={cityFilter}
              onChange={(e) => {
                setCityFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-200 outline-none transition-all dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
            >
              <option value="">Todas as cidades</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-gray-200 dark:border-dark-border">
            {filteredClients.length > 0 && (
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-200 bg-gray-50 px-3 py-2 dark:border-dark-border dark:bg-dark-bg-secondary">
                <MarcaSelecao
                  marcado={allFilteredSelected}
                  parcial={nFiltradosMarcados > 0}
                  onChange={toggleAllFiltered}
                  rotulo={
                    allFilteredSelected
                      ? "Desmarcar todos"
                      : `Marcar todos (${filteredClients.length})`
                  }
                />
                <span className="text-xs font-semibold text-gray-500 dark:text-dark-text-secondary">
                  {selected.size} marcado{selected.size === 1 ? "" : "s"}
                </span>
              </div>
            )}

            <ul
              ref={listaRef}
              className="max-h-96 divide-y divide-gray-100 overflow-y-auto dark:divide-dark-border lg:max-h-none lg:min-h-0 lg:flex-1"
            >
              {paginatedClients.length === 0 ? (
                <li className="p-6 text-center text-sm text-gray-400">
                  Nenhum cliente disponível para agendar (todos já têm contato
                  agendado, ou nenhum resultado para o filtro).
                </li>
              ) : (
                paginatedClients.map((c) => {
                  const marcado = selected.has(c.document);
                  return (
                    <li
                      key={c.document}
                      onClick={() => toggleOne(c.document)}
                      className={`flex cursor-pointer items-center gap-3 border-l-4 px-3 py-2.5 transition-colors ${
                        marcado
                          ? "border-l-teal-500 bg-teal-50/70 dark:bg-teal-900/10"
                          : "border-l-transparent hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
                      }`}
                    >
                      <MarcaSelecao
                        marcado={marcado}
                        onChange={() => toggleOne(c.document)}
                        titulo={`Marcar ${c.client}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-gray-800 dark:text-dark-text">
                          {c.client}
                        </p>
                        {c.razaoSocial && (
                          <p
                            className="truncate text-[11px] text-gray-500 dark:text-dark-text-secondary"
                            title={`Razão social: ${c.razaoSocial}`}
                          >
                            {c.razaoSocial}
                          </p>
                        )}
                        <p className="truncate text-xs text-gray-400">
                          {c.document}
                          {c.codigoErp ? ` • Cód. ${c.codigoErp}` : ""}
                          {c.city ? ` • ${c.city}` : ""}
                        </p>
                      </div>
                    </li>
                  );
                })
              )}
            </ul>
          </div>

          <Pagination
            page={pageAtual}
            total={filteredClients.length}
            perPage={CLIENTS_PER_PAGE}
            onChange={setPage}
            className="shrink-0"
          />
        </div>

        <div className="space-y-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-dark-border dark:bg-dark-bg lg:self-start">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-gray-400">Canal</label>
            <div className="flex gap-2">
              {(["ligacao", "whatsapp"] as ScheduledVisitChannel[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setChannel(c)}
                  className={`flex-1 px-4 py-2.5 rounded-xl border font-bold text-sm transition-all ${
                    channel === c
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-gray-50 text-gray-500 border-gray-200 dark:bg-dark-bg-secondary dark:border-dark-border"
                  }`}
                >
                  {c === "ligacao" ? "Ligação" : "WhatsApp"}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-400">
                Data (pra todos selecionados)
              </label>
              <SeletorData
                campo
                valor={date}
                onChange={setDate}
                min={todayLocalStr()}
                titulo="Data do contato"
                ariaLabel="Data do contato"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-400">
                Horário (opcional)
              </label>
              <div className="relative">
                <Clock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-200 outline-none transition-all dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-gray-400">
              Observação (opcional, igual pra todos)
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-200 outline-none transition-all resize-none dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
            />
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={selected.size === 0 || !date || submitting}
            className="w-full px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-200 dark:shadow-none transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {submitting ? (
              <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <>
                <Save className="w-4 h-4" />
                Agendar {selected.size > 0 ? `(${selected.size})` : ""}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  // Modal (gestor, via Resumo por Cobrador): o chamador ja envolve em
  // overlay fixo, aqui so o cartao de conteudo -- altura da tela no
  // computador (so a lista rola); no celular o cartao rola inteiro. Pagina
  // propria (cobrador): sem moldura extra, o layout da aba ja cuida disso.
  if (!onClose) return <div className="p-4 sm:p-6">{content}</div>;
  return (
    <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl dark:bg-dark-bg lg:h-[90vh] lg:overflow-hidden">
      {content}
    </div>
  );
};

export default ContactScheduler;
