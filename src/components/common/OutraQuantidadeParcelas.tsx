import React, { useState } from "react";
import JanelaSobreModal from "./JanelaSobreModal";
import { formatCurrency } from "../../utils/formatters";

// 08/12 (anotacoes: calculadora do acordo): o gestor define a quantidade de
// parcelas a mao na Simulacao e no Acordo. Os planos prontos seguem o limite
// do padrao (Configuracoes > Acordos) e a parcela minima; esta escolha passa
// por cima dos dois -- so para o gestor (o criar_acordo confere no banco).
// 21/12/2026: o cobrador tambem escolhe (o limite dele e o prazo em meses,
// nao a quantidade), mas com a parcela minima; passou do prazo, o acordo
// pede os meses ao gestor.
// 22/12 (usuario): abre numa janela, em vez de empurrar a tela.

interface Props {
  /** Quantidade marcada hoje (fora a entrada). */
  atual: number;
  /** Limite do padrao, so para o texto. */
  limitePadrao: number;
  onEscolher: (n: number) => void;
  /** Gestor passa por cima de tudo; os demais respeitam a parcela minima. */
  gestor?: boolean;
  /** Valor a dividir (fora a entrada), para conferir a parcela minima. */
  restante?: number;
  parcelaMinima?: number;
}

const OutraQuantidadeParcelas: React.FC<Props> = ({
  atual,
  limitePadrao,
  onEscolher,
  gestor = true,
  restante = 0,
  parcelaMinima = 0,
}) => {
  const [aberto, setAberto] = useState(false);
  const [valor, setValor] = useState("");
  const n = Number(valor);
  const inteiro = Number.isInteger(n) && n >= 1;
  const abaixoDoMinimo =
    !gestor && inteiro && parcelaMinima > 0 && restante / n < parcelaMinima;
  const valido = inteiro && !abaixoDoMinimo;

  const usar = () => {
    if (!valido) return;
    onEscolher(n);
    setAberto(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setValor(String(atual));
          setAberto(true);
        }}
        className="text-xs font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
      >
        {gestor
          ? "Outra quantidade de parcelas (gestor)"
          : "Outra quantidade de parcelas"}
      </button>
      {aberto && (
        <JanelaSobreModal tituloId="outra-qtd-titulo">
          <div
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              setAberto(false);
            }}
            className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-5 shadow-2xl dark:bg-dark-bg-secondary"
          >
            <h4
              id="outra-qtd-titulo"
              className="font-bold text-gray-900 dark:text-dark-text"
            >
              Outra quantidade de parcelas
            </h4>
            <div>
              <label
                htmlFor="outra-qtd-parcelas"
                className="text-xs font-medium text-gray-500 dark:text-dark-text-secondary"
              >
                Parcelas (fora a entrada)
              </label>
              <div className="mt-1 flex items-center gap-3">
                <input
                  id="outra-qtd-parcelas"
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  value={valor}
                  onChange={(e) => setValor(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      usar();
                    }
                  }}
                  className="h-12 w-28 rounded-xl border border-gray-200 bg-white px-3 text-lg font-semibold tabular-nums text-gray-900 outline-none focus:ring-2 focus:ring-indigo-200 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text"
                />
                {valido && restante > 0 && (
                  <span className="text-sm text-gray-600 dark:text-dark-text-secondary">
                    cerca de{" "}
                    <strong className="tabular-nums text-gray-900 dark:text-dark-text">
                      {formatCurrency(restante / n)}
                    </strong>{" "}
                    cada
                  </span>
                )}
              </div>
              <p
                className={`mt-2 text-xs ${abaixoDoMinimo ? "text-red-600 dark:text-red-400" : "text-gray-500 dark:text-dark-text-secondary"}`}
              >
                {gestor
                  ? `Só o gestor passa do limite de ${limitePadrao} parcelas e da parcela mínima.`
                  : abaixoDoMinimo
                    ? `Com ${n} parcelas cada uma fica abaixo de ${formatCurrency(parcelaMinima)}. Máximo: ${Math.floor(restante / parcelaMinima)}.`
                    : "Se a última parcela passar do prazo, o acordo pede os meses ao gestor."}
              </p>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setAberto(false)}
                className="flex-1 rounded-xl border border-gray-200 px-3 py-3 font-bold text-gray-600 hover:bg-gray-50 dark:border-dark-border dark:text-dark-text-secondary dark:hover:bg-dark-bg-tertiary"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={usar}
                disabled={!valido}
                className="flex-1 rounded-xl bg-indigo-600 px-3 py-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                Usar
              </button>
            </div>
          </div>
        </JanelaSobreModal>
      )}
    </>
  );
};

export default OutraQuantidadeParcelas;
