import React from "react";
import { LayoutGrid, LucideIcon, Table2 } from "lucide-react";

export type Modo = "table" | "cards";

/** Chave Tabela | Cards das listas do Resumo Geral (por cobrador e por loja).
 * O gestor escolhe como quer ver; a escolha vale para as duas abas. */
const ModoVisualizacao: React.FC<{
  modo: Modo;
  onChange: (m: Modo) => void;
  /** Terceira opcao so de uma aba (item 145: "Origem do recebido" no Por
   * cobrador). Ativa, Tabela e Cards ficam desmarcados. */
  extra?: {
    rotulo: string;
    icone: LucideIcon;
    ativo: boolean;
    onClick: () => void;
    title?: string;
  };
}> = ({ modo, onChange, extra }) => (
  <div
    className="flex bg-gray-100 dark:bg-dark-bg rounded-lg p-0.5"
    role="group"
    aria-label="Modo de visualização"
  >
    {(
      [
        ["table", "Tabela", Table2],
        ["cards", "Cards", LayoutGrid],
      ] as const
    ).map(([id, rotulo, Icone]) => (
      <button
        key={id}
        type="button"
        onClick={() => onChange(id)}
        aria-pressed={modo === id && !extra?.ativo}
        className={`flex items-center px-3 py-1.5 rounded-md text-sm font-medium transition-all touch-manipulation ${
          modo === id && !extra?.ativo
            ? "bg-white dark:bg-dark-bg-secondary text-blue-600 dark:text-blue-400 shadow-sm"
            : "text-gray-600 dark:text-dark-text-secondary hover:text-gray-900 dark:hover:text-dark-text"
        }`}
      >
        <Icone className="h-4 w-4 mr-1.5" />
        {rotulo}
      </button>
    ))}
    {extra && (
      <button
        type="button"
        onClick={extra.onClick}
        aria-pressed={extra.ativo}
        title={extra.title}
        className={`flex items-center px-3 py-1.5 rounded-md text-sm font-medium transition-all touch-manipulation whitespace-nowrap ${
          extra.ativo
            ? "bg-white dark:bg-dark-bg-secondary text-blue-600 dark:text-blue-400 shadow-sm"
            : "text-gray-600 dark:text-dark-text-secondary hover:text-gray-900 dark:hover:text-dark-text"
        }`}
      >
        <extra.icone className="h-4 w-4 mr-1.5" />
        {extra.rotulo}
      </button>
    )}
  </div>
);

export default ModoVisualizacao;
