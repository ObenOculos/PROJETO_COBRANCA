import React, { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, CalendarClock, UserCog, X } from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import { useAuth } from "../../contexts/AuthContext";
import {
  AgendamentosNaAtribuicao,
  ClientGroup,
  ScheduledVisit,
  User,
  isCollectorType,
} from "../../types";
import { todayLocalStr } from "../../config/visitStatus";
import { isWalletCollectorType, USER_TYPE_LABELS } from "../../config/profiles";
import { CobradorOptions } from "../common/CobradorOptions";

// Encaminhar cliente (Maiores devedores, etapa 2 -- decisoes do usuario 02/12):
//  - "Pedir prioridade": agendamento do gestor para o cobrador ATUAL, com
//    recado. Cobrador de carteira: contato (ligacao) -- entra em "Marcados
//    para hoje", no topo da Fila, e sai no 1o registro, como todo agendamento.
//    Externo: visita agendada (selo "Agend. Gerente" nas Visitas). Mesmo
//    scheduleVisit/scheduled_visits do agendamento de contato -- sem tabela nova.
//  - "Trocar cobrador": assignCollectorToClients (RPC atribuir_clientes_em_lote,
//    mesma regra da Atribuicao: acordo ativo trava), com "Tem certeza?" antes.

type Modo = "prioridade" | "trocar";

interface Props {
  cliente: ClientGroup;
  cobradorAtual: User | null;
  onClose: () => void;
  /** Depois de gravar (a lista relê o que mudou). */
  onFeito: (mensagem: string) => void;
}

const EncaminharClienteModal: React.FC<Props> = ({ cliente, cobradorAtual, onClose, onFeito }) => {
  const { users, scheduledVisits, scheduleVisit, assignCollectorToClients, getClientDataForVisit } =
    useCollection();
  const { user } = useAuth();
  const [modo, setModo] = useState<Modo>(cobradorAtual ? "prioridade" : "trocar");
  const [data, setData] = useState(todayLocalStr());
  const [recado, setRecado] = useState("");
  const [novoId, setNovoId] = useState("");
  const [agendamentos, setAgendamentos] = useState<Exclude<AgendamentosNaAtribuicao, "travar">>("transferir");
  const [confirmando, setConfirmando] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const cobradores = useMemo(
    () =>
      users.filter(
        (u) => isCollectorType(u.type) && u.active !== false && u.id !== cobradorAtual?.id,
      ),
    [users, cobradorAtual?.id],
  );
  const novo = users.find((u) => u.id === novoId) ?? null;
  const externo = cobradorAtual?.type === "collector";

  // Agendamento em aberto do cliente (o banco aceita um so por cliente).
  const emAberto: ScheduledVisit | undefined = scheduledVisits.find(
    (v) => v.clientDocument === cliente.document && v.status === "agendada",
  );

  const pedirPrioridade = async () => {
    if (!cobradorAtual || !data) return;
    setGravando(true);
    setErro(null);
    try {
      // Visita do externo leva endereco e valor congelado, como no
      // agendamento pela tela de Visitas.
      const dados = externo ? await getClientDataForVisit(cliente.document) : null;
      await scheduleVisit({
        ...(dados
          ? {
              clientAddress: dados.address,
              clientNeighborhood: dados.neighborhood,
              clientCity: dados.city,
              totalPendingValue: dados.totalPendingValue,
              overdueCount: dados.overdueCount,
            }
          : {}),
        collectorId: cobradorAtual.id,
        clientDocument: cliente.document,
        clientName: cliente.client,
        scheduledDate: data,
        status: "agendada",
        notes: recado.trim() ? `Pedido do gestor: ${recado.trim()}` : "Pedido do gestor",
        channel: externo ? "presencial" : "ligacao",
        scheduled_by_manager_id: user?.id,
      } as Omit<ScheduledVisit, "id" | "createdAt">);
      if (externo) {
        // Aviso ao cobrador (mesmo evento do agendamento pelas Visitas).
        window.dispatchEvent(
          new CustomEvent("visitScheduledByManager", {
            detail: { collectorId: cobradorAtual.id, clientName: cliente.client },
          }),
        );
      }
      onFeito(
        externo
          ? `Visita agendada para ${cobradorAtual.name} em ${data.split("-").reverse().join("/")}.`
          : `${cliente.client} está no topo da Fila de ${cobradorAtual.name}.`,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErro(
        msg.includes("duplicate") || msg.includes("unique")
          ? "Este cliente já tem um agendamento em aberto."
          : `Não foi possível agendar: ${msg}`,
      );
    } finally {
      setGravando(false);
    }
  };

  const trocar = async () => {
    if (!novo) return;
    setGravando(true);
    setErro(null);
    try {
      const r = await assignCollectorToClients(
        novo.id,
        [{ document: cliente.document, clientName: cliente.client }],
        false,
        undefined,
        agendamentos,
      );
      if (r.bloqueados.includes(cliente.document) || r.parcelas === 0) {
        setErro(
          "O cliente não mudou de cobrador: tem acordo ativo ou um pedido de cancelamento de agendamento em aberto.",
        );
        setConfirmando(false);
        return;
      }
      onFeito(`${cliente.client} agora está com ${novo.name}.`);
    } catch (e) {
      setErro(`Não foi possível trocar: ${e instanceof Error ? e.message : String(e)}`);
      setConfirmando(false);
    } finally {
      setGravando(false);
    }
  };

  const aba = (m: Modo, rotulo: string, Icon: React.ElementType, desabilitado = false) => (
    <button
      type="button"
      disabled={desabilitado}
      onClick={() => {
        setModo(m);
        setConfirmando(false);
        setErro(null);
      }}
      className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium disabled:opacity-40 ${
        modo === m ? "bg-white text-indigo-700 shadow-sm" : "text-gray-600 hover:text-gray-900"
      }`}
    >
      <Icon className="h-4 w-4" />
      {rotulo}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl bg-white shadow-xl dark:bg-dark-bg-secondary"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-gray-100 p-4">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-gray-900 dark:text-dark-text">Encaminhar</h3>
            <p className="truncate text-sm text-gray-500">
              {cliente.client} ·{" "}
              {cobradorAtual ? `com ${cobradorAtual.name}` : "sem cobrador"}
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <div className="flex rounded-lg bg-gray-100 p-0.5">
            {aba("prioridade", "Pedir prioridade", CalendarClock, !cobradorAtual)}
            {aba("trocar", cobradorAtual ? "Trocar cobrador" : "Dar cobrador", UserCog)}
          </div>

          {modo === "prioridade" && cobradorAtual && (
            <>
              <p className="text-sm text-gray-600">
                {externo
                  ? `Vira uma visita agendada para ${cobradorAtual.name}, com o seu recado.`
                  : `O cliente vai para o topo da Fila de ${cobradorAtual.name} no dia escolhido, com o seu recado. Sai da Fila quando ${cobradorAtual.name} registrar o atendimento.`}
              </p>
              {emAberto ? (
                <div className="flex gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                  <AlertTriangle className="h-4 w-4 flex-shrink-0" />
                  <span>
                    Já tem agendamento em aberto para{" "}
                    {emAberto.scheduledDate.split("-").reverse().join("/")}
                    {emAberto.scheduled_by_manager_id ? " (pedido do gestor)" : ""}. Não dá para
                    agendar outro.
                  </span>
                </div>
              ) : (
                <>
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium text-gray-700">
                      {externo ? "Dia da visita" : "Dia"}
                    </span>
                    <input
                      type="date"
                      value={data}
                      min={todayLocalStr()}
                      onChange={(e) => setData(e.target.value)}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium text-gray-700">Recado</span>
                    <textarea
                      value={recado}
                      onChange={(e) => setRecado(e.target.value)}
                      rows={3}
                      maxLength={300}
                      placeholder="Ex.: cliente grande, tentar acordo hoje"
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                    />
                  </label>
                </>
              )}
            </>
          )}

          {modo === "trocar" && !confirmando && (
            <>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-gray-700">Novo cobrador</span>
                <select
                  value={novoId}
                  onChange={(e) => setNovoId(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                >
                  <option value="">Escolha…</option>
                  <CobradorOptions cobradores={cobradores} />
                </select>
              </label>
              {emAberto && (
                <fieldset className="space-y-1.5 text-sm">
                  <legend className="mb-1 font-medium text-gray-700">
                    Agendamento em aberto ({emAberto.scheduledDate.split("-").reverse().join("/")})
                  </legend>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={agendamentos === "transferir"}
                      onChange={() => setAgendamentos("transferir")}
                    />
                    Passar para o novo cobrador
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={agendamentos === "cancelar"}
                      onChange={() => setAgendamentos("cancelar")}
                    />
                    Cancelar
                  </label>
                </fieldset>
              )}
            </>
          )}

          {modo === "trocar" && confirmando && novo && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="mb-2 font-semibold">Tem certeza?</p>
              <p className="flex flex-wrap items-center gap-1.5">
                <span>{cobradorAtual?.name ?? "Sem cobrador"}</span>
                <ArrowRight className="h-4 w-4" />
                <span className="font-semibold">
                  {novo.name} ({USER_TYPE_LABELS[novo.type] ?? ""})
                </span>
              </p>
              <p className="mt-2 text-xs">
                O cliente sai da carteira de quem está hoje
                {cobradorAtual && isWalletCollectorType(cobradorAtual.type) ? " (e da Fila)" : ""}.
                {emAberto
                  ? agendamentos === "transferir"
                    ? " O agendamento em aberto vai junto."
                    : " O agendamento em aberto será cancelado."
                  : ""}
              </p>
            </div>
          )}

          {erro && <p className="text-sm text-red-600">{erro}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-gray-100 p-4">
          <button
            onClick={confirmando ? () => setConfirmando(false) : onClose}
            className="rounded-lg px-3 py-2 text-sm text-gray-600 hover:bg-gray-100"
            disabled={gravando}
          >
            {confirmando ? "Voltar" : "Cancelar"}
          </button>
          {modo === "prioridade" ? (
            <button
              onClick={() => void pedirPrioridade()}
              disabled={gravando || !!emAberto || !data || !cobradorAtual}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {gravando ? "Agendando…" : externo ? "Agendar visita" : "Mandar para a Fila"}
            </button>
          ) : confirmando ? (
            <button
              onClick={() => void trocar()}
              disabled={gravando}
              className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {gravando ? "Trocando…" : "Sim, trocar"}
            </button>
          ) : (
            <button
              onClick={() => setConfirmando(true)}
              disabled={!novo}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Continuar
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default EncaminharClienteModal;
