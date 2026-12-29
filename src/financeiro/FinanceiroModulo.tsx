import React from "react";
import { Landmark } from "lucide-react";
import RastreioCheques from "./cheques/RastreioCheques";

// Modulo Financeiro (docs/PLANO_FINANCEIRO.md). Nao usa o CollectionContext:
// abrir aqui nao pode carregar a carteira. Hoje so tem o rastreio de cheques;
// as proximas areas entram como abas.
const FinanceiroModulo: React.FC<{ gestor: boolean }> = ({ gestor }) => (
  <div className="space-y-4">
    <div className="rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary p-4 pr-16 shadow-sm lg:pr-4">
      <h2 className="flex items-center text-xl lg:text-2xl font-bold text-gray-900 dark:text-dark-text">
        <Landmark className="mr-2 h-5 w-5 lg:h-6 lg:w-6 flex-shrink-0 text-blue-600 dark:text-blue-400" />
        Financeiro
        <span className="ml-2 font-normal text-gray-500 dark:text-dark-text-secondary">
          Cheques
        </span>
      </h2>
    </div>
    <RastreioCheques gestor={gestor} />
  </div>
);

export default FinanceiroModulo;
