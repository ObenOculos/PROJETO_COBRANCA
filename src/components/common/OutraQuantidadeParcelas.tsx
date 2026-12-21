import React, { useState } from "react";

// 08/12 (anotacoes: calculadora do acordo): o gestor define a quantidade de
// parcelas a mao na Simulacao e no Acordo. Os planos prontos seguem o limite
// do padrao (Configuracoes > Acordos) e a parcela minima; esta escolha passa
// por cima dos dois -- so para o gestor (o criar_acordo confere no banco).
// 21/12/2026: o cobrador tambem escolhe (o limite dele e o prazo em meses,
// nao a quantidade), mas com a parcela minima; passou do prazo, o acordo
// pede os meses ao gestor.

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

  if (!aberto) {
    return (
      <button
        type="button"
        onClick={() => {
          setValor(String(atual));
          setAberto(true);
        }}
        className="text-xs font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
      >
        {gestor ? "Outra quantidade de parcelas (gestor)" : "Outra quantidade de parcelas"}
      </button>
    );
  }

  const usar = () => {
    if (!valido) return;
    onEscolher(n);
    setAberto(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/60 px-2.5 py-2 dark:border-indigo-800 dark:bg-indigo-900/20">
      <label className="text-xs text-gray-700 dark:text-dark-text" htmlFor="outra-qtd-parcelas">
        Parcelas (fora a entrada)
      </label>
      <input
        id="outra-qtd-parcelas"
        type="number"
        min={1}
        step={1}
        inputMode="numeric"
        autoFocus
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            usar();
          }
        }}
        className="w-20 rounded-lg border border-gray-200 bg-white px-2 py-1 text-sm tabular-nums text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text"
      />
      <button
        type="button"
        onClick={usar}
        disabled={!valido}
        className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
      >
        Usar
      </button>
      <button
        type="button"
        onClick={() => setAberto(false)}
        className="text-xs text-gray-600 hover:underline dark:text-dark-text-secondary"
      >
        Cancelar
      </button>
      <span className="w-full text-[11px] text-gray-500 dark:text-dark-text-secondary">
        {gestor
          ? `Só o gestor passa do limite de ${limitePadrao} parcelas e da parcela mínima.`
          : abaixoDoMinimo
            ? `Com ${n} parcelas cada uma fica abaixo de R$ ${parcelaMinima.toFixed(2).replace(".", ",")}. Máximo: ${Math.floor(restante / parcelaMinima)}.`
            : "Se a última parcela passar do prazo, o acordo pede os meses ao gestor."}
      </span>
    </div>
  );
};

export default OutraQuantidadeParcelas;
