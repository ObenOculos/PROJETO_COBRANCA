import React, { useState } from "react";

// 08/12 (anotacoes: calculadora do acordo): o gestor define a quantidade de
// parcelas a mao na Simulacao e no Acordo. Os planos prontos seguem o limite
// do padrao (Configuracoes > Acordos) e a parcela minima; esta escolha passa
// por cima dos dois -- so para o gestor (o criar_acordo confere no banco).

interface Props {
  /** Quantidade marcada hoje (fora a entrada). */
  atual: number;
  /** Limite do padrao, so para o texto. */
  limitePadrao: number;
  onEscolher: (n: number) => void;
}

const OutraQuantidadeParcelas: React.FC<Props> = ({ atual, limitePadrao, onEscolher }) => {
  const [aberto, setAberto] = useState(false);
  const [valor, setValor] = useState("");
  const n = Number(valor);
  const valido = Number.isInteger(n) && n >= 1;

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
        Outra quantidade de parcelas (gestor)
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
        Só o gestor passa do limite de {limitePadrao} parcelas e da parcela mínima.
      </span>
    </div>
  );
};

export default OutraQuantidadeParcelas;
