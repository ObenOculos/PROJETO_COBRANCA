import React from "react";
import { createPortal } from "react-dom";
import { Phone, X } from "lucide-react";
import { ScheduledVisit } from "../../types";
import { visitOverdueDays } from "../../config/visitStatus";

/**
 * Lembrete das ligacoes do cobrador Externo ("Pediu para ligar", 21/12/2026).
 * Abre ao entrar no app enquanto houver ligacao de hoje ou atrasada; "Ver
 * depois" adia (LEMBRETE_LIGACOES_ADIAR_MS, em CollectorDashboard). O objetivo
 * e o cobrador nao esquecer de ligar -- por isso nao e "uma vez por dia".
 */
interface LembreteLigacoesModalProps {
  ligacoes: ScheduledVisit[];
  /** Telefone do cliente (so digitos), se houver. */
  telefoneDe: (documento: string) => string | undefined;
  onRegistrar: (visit: ScheduledVisit) => void;
  onVerDepois: () => void;
  onIrAgenda: () => void;
}

const LembreteLigacoesModal: React.FC<LembreteLigacoesModalProps> = ({
  ligacoes,
  telefoneDe,
  onRegistrar,
  onVerDepois,
  onIrAgenda,
}) =>
  createPortal(
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
      <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-xl max-w-md w-full max-h-[85vh] flex flex-col">
        <div className="px-4 py-4 border-b border-gray-200 dark:border-dark-border flex items-start gap-3">
          <div className="p-2 rounded-full bg-indigo-100 text-indigo-700">
            <Phone className="h-5 w-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-dark-text flex items-center gap-2">
              Ligações para hoje
              <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-xs">
                {ligacoes.length}
              </span>
            </h3>
            <p className="text-sm text-gray-500 dark:text-dark-text-secondary">
              Clientes que pediram para você ligar
            </p>
          </div>
          <button
            type="button"
            onClick={onVerDepois}
            className="p-1.5 text-gray-400 hover:text-gray-700 rounded-full"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ul className="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-dark-border">
          {ligacoes.map((lig) => {
            const atraso = visitOverdueDays(lig);
            const telefone = telefoneDe(lig.clientDocument);
            return (
              <li key={lig.id} className="px-4 py-3 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-gray-900 dark:text-dark-text truncate">
                    {lig.clientName}
                  </p>
                  <p
                    className={`text-xs ${atraso > 0 ? "text-red-600 font-semibold" : "text-gray-500"}`}
                  >
                    {atraso > 0
                      ? `Atrasada ${atraso} ${atraso === 1 ? "dia" : "dias"}`
                      : "Hoje"}
                    {lig.scheduledTime ? ` · ${lig.scheduledTime.slice(0, 5)}` : ""}
                    {lig.notes ? ` · ${lig.notes}` : ""}
                  </p>
                </div>
                {telefone && (
                  <a
                    href={`tel:${telefone}`}
                    className="flex-shrink-0 p-2 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    aria-label={`Ligar para ${lig.clientName}`}
                    title="Ligar"
                  >
                    <Phone className="h-4 w-4" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => onRegistrar(lig)}
                  className="flex-shrink-0 px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                >
                  Registrar
                </button>
              </li>
            );
          })}
        </ul>

        <div className="px-4 py-3 border-t border-gray-200 dark:border-dark-border flex gap-3">
          <button
            type="button"
            onClick={onVerDepois}
            className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 dark:text-dark-text rounded-2xl hover:bg-gray-50"
          >
            Ver depois
          </button>
          <button
            type="button"
            onClick={onIrAgenda}
            className="flex-1 px-4 py-2 bg-indigo-600 text-white rounded-2xl hover:bg-indigo-700"
          >
            Ir para a agenda
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );

export default LembreteLigacoesModal;
