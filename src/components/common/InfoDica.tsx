import React, { useEffect, useRef, useState } from "react";
import { Info } from "lucide-react";

/** (i) que abre uma explicacao curta (clique; fecha ao clicar fora). Usado
 * nos cards do gestor (ResumoEmpresa) e do cobrador (SummaryCard). */
const InfoDica: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [aberta, setAberta] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!aberta) return;
    const fechar = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setAberta(false);
      }
    };
    document.addEventListener("mousedown", fechar);
    return () => document.removeEventListener("mousedown", fechar);
  }, [aberta]);
  return (
    <span className="relative inline-flex" ref={ref}>
      <button
        type="button"
        onClick={() => setAberta((v) => !v)}
        aria-label="O que significa"
        className="text-gray-400 hover:text-blue-600 dark:text-dark-text-secondary dark:hover:text-blue-400"
      >
        <Info className="h-4 w-4" />
      </button>
      {aberta && (
        <span className="absolute right-0 top-6 z-20 w-64 max-w-[80vw] whitespace-normal break-words text-left rounded-xl border border-blue-100 dark:border-blue-800/40 bg-blue-50 dark:bg-blue-900/30 px-3 py-2 text-xs font-normal leading-snug text-blue-800 dark:text-blue-200 shadow-lg">
          {children}
        </span>
      )}
    </span>
  );
};

export default InfoDica;
