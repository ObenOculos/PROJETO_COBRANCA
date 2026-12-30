import React, { useEffect, useRef, useState } from "react";
import {
  CheckCheck,
  ChevronDown,
  FileSpreadsheet,
  FilterX,
  ListChecks,
  MousePointerClick,
  X,
} from "lucide-react";

// Botoes padrao das listas de Correções (30/12): menu de selecao, Excel,
// cancelar selecao e limpar filtros, todos com h-8. A selecao em si e useSelecaoLista.

const BOTAO =
  "inline-flex h-8 items-center gap-1 rounded-lg border border-gray-200 dark:border-dark-border px-3 text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg disabled:opacity-50";
const ITEM =
  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary";

/** Botao que abre "Selecionar" e "Selecionar todos (n)". */
export const MenuSelecionar: React.FC<{
  total: number;
  onIniciar: (todos: boolean) => void;
  rotulo?: string;
  icone?: React.ReactNode;
  titulo?: string;
  disabled?: boolean;
}> = ({ total, onIniciar, rotulo = "Selecionar", icone, titulo, disabled }) => {
  const [aberto, setAberto] = useState(false);
  const [paraDireita, setParaDireita] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);
  const escolher = (todos: boolean) => {
    setAberto(false);
    onIniciar(todos);
  };
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => {
          // Perto da borda esquerda (celular) o menu abre para a direita.
          setParaDireita((ref.current?.getBoundingClientRect().right ?? 999) < 216);
          setAberto((a) => !a);
        }}
        disabled={disabled || total === 0}
        aria-haspopup="menu"
        aria-expanded={aberto}
        title={titulo}
        className={BOTAO}
      >
        {icone ?? <ListChecks className="h-4 w-4 text-blue-600 dark:text-blue-400" />}
        {rotulo}
        <ChevronDown className={`h-3 w-3 transition-transform ${aberto ? "rotate-180" : ""}`} />
      </button>
      {aberto && (
        <div
          role="menu"
          className={`absolute ${paraDireita ? "left-0" : "right-0"} z-30 mt-1 w-52 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary py-1 shadow-lg`}
        >
          <button type="button" role="menuitem" onClick={() => escolher(false)} className={ITEM}>
            <MousePointerClick className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            Selecionar
          </button>
          <button type="button" role="menuitem" onClick={() => escolher(true)} className={ITEM}>
            <CheckCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            Selecionar todos ({total})
          </button>
        </div>
      )}
    </div>
  );
};

/** Na selecao leva os marcados; fora dela, a lista filtrada inteira. */
export const BotaoExcel: React.FC<{
  total: number;
  selecionando: boolean;
  onClick: () => void;
}> = ({ total, selecionando, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={total === 0}
    title={
      selecionando
        ? "Baixa em Excel os selecionados"
        : "Baixa em Excel todos os itens desta lista, com os filtros aplicados"
    }
    className={BOTAO}
  >
    <FileSpreadsheet className="h-4 w-4 text-green-600 dark:text-green-400" />
    Excel ({total})
  </button>
);

export const BotaoSairSelecao: React.FC<{ onClick: () => void; disabled?: boolean }> = ({
  onClick,
  disabled,
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title="Cancelar a seleção"
    aria-label="Cancelar a seleção"
    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-text-secondary hover:bg-gray-50 dark:hover:bg-dark-bg disabled:opacity-50"
  >
    <X className="h-4 w-4" />
  </button>
);

export const BotaoLimparFiltros: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex h-8 items-center gap-1 px-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
  >
    <FilterX className="h-3.5 w-3.5" />
    Limpar filtros
  </button>
);
