import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import JanelaSobreModal from "./JanelaSobreModal";
import { formatCurrency, formatDate } from "../../utils/formatters";

const SEGUNDOS = 10;

/**
 * "Tem certeza?" do pagamento de acordo com data diferente de hoje (22/12,
 * usuario): o botao de confirmar so libera depois de 10 segundos, para quem
 * registra reler a data. A data decide em que dia (e mes) o Recebido entra.
 */
const ConfirmarDataPagamento: React.FC<{
  /** "da entrada", "da parcela 3". */
  oQue: string;
  valor: number;
  data: string;
  hoje: string;
  onCorrigir: () => void;
  onConfirmar: () => void;
}> = ({ oQue, valor, data, hoje, onCorrigir, onConfirmar }) => {
  const [faltam, setFaltam] = useState(SEGUNDOS);
  const confirmado = useRef(false);
  useEffect(() => {
    // Pelo relogio: aba em segundo plano atrasa o intervalo.
    const fim = Date.now() + SEGUNDOS * 1000;
    const t = setInterval(() => {
      const s = Math.max(0, Math.ceil((fim - Date.now()) / 1000));
      setFaltam(s);
      if (s === 0) clearInterval(t);
    }, 250);
    return () => clearInterval(t);
  }, []);
  const outroMes = data.slice(0, 7) !== hoje.slice(0, 7);

  return (
    <JanelaSobreModal tituloId="confirmar-data-titulo">
      <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-2xl dark:bg-dark-bg-secondary">
        <h3
          id="confirmar-data-titulo"
          className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-dark-text"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
          Tem certeza da data?
        </h3>
        <dl className="space-y-1.5 rounded-xl bg-gray-50 p-3 text-sm dark:bg-dark-bg">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-gray-600 dark:text-dark-text-secondary">
              Cliente pagou em
            </dt>
            <dd className="text-lg font-bold tabular-nums text-gray-900 dark:text-dark-text">
              {formatDate(data)}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-gray-600 dark:text-dark-text-secondary">
              Valor {oQue}
            </dt>
            <dd className="font-semibold tabular-nums text-gray-900 dark:text-dark-text">
              {formatCurrency(valor)}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-gray-600 dark:text-dark-text-secondary">
              Registrado hoje
            </dt>
            <dd className="tabular-nums text-gray-900 dark:text-dark-text">
              {formatDate(hoje)}
            </dd>
          </div>
        </dl>
        <p
          className={`text-sm ${
            outroMes
              ? "font-medium text-amber-700 dark:text-amber-400"
              : "text-gray-600 dark:text-dark-text-secondary"
          }`}
        >
          {outroMes
            ? "Esta data é de outro mês: o pagamento entra no Recebido daquele mês."
            : "O pagamento entra no Recebido desse dia, não no de hoje."}
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            autoFocus
            onClick={onCorrigir}
            className="flex-1 rounded-xl border border-gray-200 px-4 py-3 font-bold text-gray-600 hover:bg-gray-50 dark:border-dark-border dark:text-dark-text-secondary dark:hover:bg-dark-bg-tertiary"
          >
            Corrigir a data
          </button>
          <button
            type="button"
            disabled={faltam > 0}
            onClick={() => {
              if (confirmado.current) return;
              confirmado.current = true;
              onConfirmar();
            }}
            className="flex-1 rounded-xl bg-indigo-600 px-4 py-3 font-bold tabular-nums text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-500 dark:disabled:bg-gray-700 dark:disabled:text-gray-400"
          >
            {faltam > 0 ? `Confirmar (${faltam})` : "Sim, confirmar"}
          </button>
        </div>
      </div>
    </JanelaSobreModal>
  );
};

export default ConfirmarDataPagamento;
