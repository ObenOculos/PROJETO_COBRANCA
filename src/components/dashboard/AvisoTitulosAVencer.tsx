import React from "react";
import { AlertCircle } from "lucide-react";
import JanelaSobreModal from "../common/JanelaSobreModal";
import { TituloAberto } from "../../filters/acordoCalculo";
import { formatCurrency, formatDate } from "../../utils/formatters";

/**
 * "Incluir parcelas que ainda não venceram?" -- no Continuar da etapa 1 do
 * acordo e da simulacao (22/12, usuario: ha cliente que so faz acordo do que
 * esta vencido; perguntar cedo evita simular o valor errado).
 */
const AvisoTitulosAVencer: React.FC<{
  aVencer: TituloAberto[];
  /** Sem nenhum vencido marcado, "Só os vencidos" deixaria o acordo vazio. */
  temVencido: boolean;
  onRevisar: () => void;
  onSoVencidos: () => void;
  onIncluir: () => void;
}> = ({ aVencer, temVencido, onRevisar, onSoVencidos, onIncluir }) => {
  const total = aVencer.reduce((s, t) => s + t.saldo, 0);
  const varias = aVencer.length > 1;
  return (
    <JanelaSobreModal tituloId="titulos-a-vencer-titulo">
      <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-2xl dark:bg-dark-bg-secondary">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
          <div>
            <h4
              id="titulos-a-vencer-titulo"
              className="font-bold text-gray-900 dark:text-dark-text"
            >
              Incluir {varias ? "parcelas" : "parcela"} que ainda não{" "}
              {varias ? "venceram" : "venceu"}?
            </h4>
            <p className="mt-1 text-sm text-gray-600 dark:text-dark-text-secondary">
              {aVencer.length} {varias ? "parcelas" : "parcela"} a vencer ·{" "}
              <strong className="tabular-nums text-gray-900 dark:text-dark-text">
                {formatCurrency(total)}
              </strong>
            </p>
          </div>
        </div>
        <ul className="minimal-scrollbar max-h-40 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200 text-sm dark:divide-dark-border dark:border-dark-border">
          {aVencer.map((t) => (
            <li
              key={t.collectionId}
              className="flex justify-between gap-3 px-3 py-2 text-gray-700 dark:text-dark-text"
            >
              <span>
                {t.parcela ? `Parcela ${t.parcela} · ` : ""}
                venc. {formatDate(t.vencimento)}
              </span>
              <span className="tabular-nums">{formatCurrency(t.saldo)}</span>
            </li>
          ))}
        </ul>
        <div className="flex gap-3">
          {temVencido && (
            <button
              type="button"
              onClick={onSoVencidos}
              className="flex-1 rounded-xl border border-indigo-600 px-3 py-3 font-bold text-indigo-600 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-dark-bg-tertiary"
            >
              Só os vencidos
            </button>
          )}
          <button
            type="button"
            onClick={onIncluir}
            className="flex-1 rounded-xl bg-indigo-600 px-3 py-3 font-bold text-white hover:bg-indigo-700"
          >
            Sim, incluir
          </button>
        </div>
        <button
          type="button"
          onClick={onRevisar}
          className="w-full text-center text-sm font-medium text-gray-600 hover:underline dark:text-dark-text-secondary"
        >
          Revisar seleção
        </button>
      </div>
    </JanelaSobreModal>
  );
};

export default AvisoTitulosAVencer;
