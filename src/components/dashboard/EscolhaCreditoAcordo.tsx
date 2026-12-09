import React from "react";
import { MarcaSelecao } from "../common/KitListaGestor";

// Item 129 (09/12/2026): o gestor escolhe para quem conta um pagamento de
// acordo -- o responsável do acordo (cobrador da carteira) ou ele mesmo.
// Usado na entrada (AcordoModal), ao registrar parcela e ao trocar o crédito
// (AcordoDetailModal). Nada vem marcado: escolha consciente.

export interface OpcaoCredito {
  id: string;
  nome: string;
  dica: string;
}

const EscolhaCreditoAcordo: React.FC<{
  titulo: string;
  opcoes: OpcaoCredito[];
  escolhido: string | null;
  onEscolher: (id: string) => void;
}> = ({ titulo, opcoes, escolhido, onEscolher }) => (
  <div
    role="radiogroup"
    aria-label={titulo}
    className="p-3 rounded-xl border border-indigo-100 bg-indigo-50/60 dark:bg-dark-bg-tertiary dark:border-dark-border space-y-2"
  >
    <p className="text-sm font-semibold text-gray-800 dark:text-dark-text">
      {titulo}
    </p>
    {opcoes.map((o) => (
      <div
        key={o.id}
        onClick={() => onEscolher(o.id)}
        className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer border transition-colors ${
          escolhido === o.id
            ? "border-teal-500 bg-white dark:bg-dark-bg-secondary"
            : "border-transparent hover:bg-white/70 dark:hover:bg-dark-bg-secondary"
        }`}
      >
        <MarcaSelecao
          marcado={escolhido === o.id}
          onChange={() => onEscolher(o.id)}
          titulo={o.nome}
        />
        <span className="min-w-0">
          <span className="block text-sm text-gray-800 dark:text-dark-text">
            {o.nome}
          </span>
          <span className="block text-xs text-gray-500 dark:text-dark-text-secondary">
            {o.dica}
          </span>
        </span>
      </div>
    ))}
  </div>
);

export default EscolhaCreditoAcordo;
