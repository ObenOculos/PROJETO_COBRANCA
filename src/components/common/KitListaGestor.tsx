import React from "react";
import { Check, ChevronLeft, ChevronRight, Minus, Search } from "lucide-react";
import { MESES, mesAtualStr, pilulaFiltro } from "../../utils/listaGestor";

// Kit das listas de decisao do gestor (Correções, 02/12): mesmo visual e
// comportamento em todas as subabas -- busca, botoes de filtro, mes do
// historico e filtro por cobrador. Funcoes em utils/listaGestor, Ficha em
// hooks/useFichaCliente, paginacao em common/Pagination.

export const CampoBusca: React.FC<{
  valor: string;
  onChange: (v: string) => void;
  placeholder?: string;
}> = ({ valor, onChange, placeholder = "Buscar por nome ou CPF" }) => (
  <div className="relative flex-1 min-w-[12rem]">
    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
    <input
      type="text"
      value={valor}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg py-1.5 pl-8 pr-3 text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-blue-500"
    />
  </div>
);

/** ‹ Dezembro 2026 › -- nao passa do mes atual. */
export const SeletorMes: React.FC<{
  mes: string;
  onChange: (mes: string) => void;
}> = ({ mes, onChange }) => {
  const [y, m] = mes.split("-").map(Number);
  const mudar = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    onChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  return (
    <div className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-dark-border px-1 py-0.5">
      <button
        onClick={() => mudar(-1)}
        className="rounded p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary"
        aria-label="Mês anterior"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span className="min-w-[8.5rem] text-center text-sm font-medium text-gray-800 dark:text-dark-text">
        {MESES[m - 1]} {y}
      </span>
      <button
        onClick={() => mudar(1)}
        disabled={mes >= mesAtualStr()}
        className="rounded p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary disabled:opacity-30"
        aria-label="Próximo mês"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
};

/** Botoes por cobrador com a quantidade de cada um (maior primeiro). */
export const FiltroCobradores: React.FC<{
  contagem: [string, number][];
  selecionado: string;
  onChange: (id: string) => void;
  nomePorId: Map<string, string>;
}> = ({ contagem, selecionado, onChange, nomePorId }) => (
  <>
    <button className={pilulaFiltro(!selecionado)} onClick={() => onChange("")}>
      Todos os cobradores
    </button>
    {contagem.map(([id, n]) => (
      <button
        key={id}
        className={pilulaFiltro(selecionado === id)}
        onClick={() => onChange(selecionado === id ? "" : id)}
      >
        {nomePorId.get(id) ?? "Cobrador"}
        <span className="opacity-70">{n}</span>
      </button>
    ))}
  </>
);

/** Circulo de selecao (02/12): substitui o checkbox quadrado do navegador.
 * Vazio e discreto; marcado, verde com o check. `parcial` mostra "-" (parte
 * da pagina marcada). Com `rotulo`, vira o "Marcar a página". */
export const MarcaSelecao: React.FC<{
  marcado: boolean;
  parcial?: boolean;
  onChange: () => void;
  rotulo?: string;
  titulo?: string;
  className?: string;
}> = ({ marcado, parcial = false, onChange, rotulo, titulo, className = "" }) => {
  const cheio = marcado || parcial;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={parcial && !marcado ? "mixed" : marcado}
      aria-label={rotulo ? undefined : "Marcar"}
      title={titulo}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      className={`group inline-flex flex-shrink-0 items-center gap-2 ${className}`}
    >
      <span
        className={`flex h-5 w-5 items-center justify-center rounded-full border-2 transition-all ${
          cheio
            ? "scale-105 border-teal-600 bg-teal-600 text-white shadow-sm"
            : "border-gray-300 bg-white text-transparent group-hover:border-teal-500 group-hover:text-teal-400 dark:border-dark-border dark:bg-dark-bg"
        }`}
      >
        {parcial && !marcado ? (
          <Minus className="h-3 w-3" strokeWidth={3} />
        ) : (
          <Check className="h-3 w-3" strokeWidth={3} />
        )}
      </span>
      {rotulo && (
        <span className="text-xs font-medium text-gray-600 dark:text-dark-text-secondary">
          {rotulo}
        </span>
      )}
    </button>
  );
};
