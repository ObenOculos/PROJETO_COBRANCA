import React from "react";

// Etapas de um modal (22/12, usuario: "mais minimalista e da mais espaco"):
// o nome da etapa vai no cabecalho, ao lado do fechar, e uma barra fina
// embaixo dele mostra o andamento. No lugar da linha de bolinhas numeradas.

const COR = {
  indigo: { barra: "bg-indigo-600", texto: "text-indigo-600 dark:text-indigo-300" },
  amber: { barra: "bg-amber-600", texto: "text-amber-700 dark:text-amber-300" },
};

interface Props {
  etapas: readonly string[];
  /** Etapa de agora, a partir de 1. */
  atual: number;
  cor: keyof typeof COR;
}

export const EtapaAtual: React.FC<Props> = ({ etapas, atual, cor }) => (
  <div aria-live="polite" className="whitespace-nowrap text-right text-xs">
    <span className={`font-bold ${COR[cor].texto}`}>{etapas[atual - 1]}</span>
    <span className="block text-gray-500 dark:text-dark-text-secondary sm:ml-1.5 sm:inline">
      {atual} de {etapas.length}
    </span>
  </div>
);

export const BarraEtapas: React.FC<Props> = ({ etapas, atual, cor }) => (
  <div aria-hidden className="flex shrink-0 gap-1">
    {etapas.map((nome, i) => (
      <span
        key={nome}
        title={`${i + 1}. ${nome}`}
        className={`h-1 flex-1 ${i < atual ? COR[cor].barra : "bg-gray-200 dark:bg-dark-border"}`}
      />
    ))}
  </div>
);
