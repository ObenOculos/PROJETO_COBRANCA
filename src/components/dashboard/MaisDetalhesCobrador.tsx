import React from "react";
import { ChevronDown } from "lucide-react";

// Card de cada cobrador no Resumo (17/12): 4 cards sempre a vista (Carteira,
// Recebido, Metas, Clientes) e o resto atras desta barra. Fechada, a barra
// mostra so os avisos dos cards escondidos, para nada urgente sumir.

export interface AvisoDetalhe {
  texto: string;
  tom: "red" | "amber";
}

const BOLINHA: Record<AvisoDetalhe["tom"], string> = {
  red: "bg-red-500",
  amber: "bg-amber-400",
};

const TEXTO: Record<AvisoDetalhe["tom"], string> = {
  red: "text-red-700 dark:text-red-400",
  amber: "text-amber-700 dark:text-amber-400",
};

export const MaisDetalhesCobrador: React.FC<{
  aberto: boolean;
  onAlternar: () => void;
  avisos: AvisoDetalhe[];
}> = ({ aberto, onAlternar, avisos }) => (
  <button
    type="button"
    onClick={onAlternar}
    aria-expanded={aberto}
    title={
      aberto
        ? "Esconder Metas contra o atraso, Recuperação, Previsão, Capacidade e Carteira automática"
        : "Ver Metas contra o atraso, Recuperação, Previsão, Capacidade e Carteira automática"
    }
    className="flex w-full items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2 text-left text-xs hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-dark-border dark:bg-dark-bg-secondary dark:hover:bg-dark-bg"
  >
    <span className="shrink-0 font-semibold text-gray-600 dark:text-dark-text-secondary">
      {aberto ? "Menos detalhes" : "Mais detalhes"}
    </span>
    {!aberto && (
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
        {avisos.length === 0 ? (
          <span className="truncate text-gray-400 dark:text-dark-text-secondary">
            Recuperação, Previsão, Capacidade, Carteira automática
          </span>
        ) : (
          avisos.map((a) => (
            <span
              key={a.texto}
              className={`inline-flex items-center gap-1.5 font-semibold ${TEXTO[a.tom]}`}
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${BOLINHA[a.tom]}`}
              />
              {a.texto}
            </span>
          ))
        )}
      </span>
    )}
    <ChevronDown
      className={`ml-auto h-4 w-4 shrink-0 text-gray-500 transition-transform ${aberto ? "rotate-180" : ""}`}
    />
  </button>
);
