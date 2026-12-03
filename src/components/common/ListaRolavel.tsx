import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

/**
 * <ul> com altura fixa e rolagem interna que avisa quando ha mais itens
 * embaixo: esmaecido no fim da lista + seta (clicavel, desce um pouco).
 * O aviso some quando a lista chega ao fim ou nao precisa rolar.
 */
export default function ListaRolavel({
  className = "",
  children,
}: {
  /** Classes do <ul> (altura maxima, divisorias...). A rolagem ja vem. */
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLUListElement>(null);
  const [temMais, setTemMais] = useState(false);

  const medir = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setTemMais(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    medir();
    // Itens entram/saem (ex.: "Adiantar parcelas a vencer") e a tela muda.
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    const mo = new MutationObserver(medir);
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [medir]);

  return (
    <div className="relative">
      <ul
        ref={ref}
        onScroll={medir}
        className={`overflow-y-auto overscroll-contain ${className}`}
      >
        {children}
      </ul>
      {temMais && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-12 items-end justify-center bg-gradient-to-t from-white via-white/80 to-transparent pb-1 dark:from-dark-bg-secondary dark:via-dark-bg-secondary/80">
          <button
            type="button"
            aria-label="Ver mais abaixo"
            onClick={() =>
              ref.current?.scrollBy({ top: 120, behavior: "smooth" })
            }
            className="pointer-events-auto flex h-6 w-6 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-sm hover:text-indigo-700 dark:border-dark-border dark:bg-dark-bg-tertiary"
          >
            <ChevronDown className="h-4 w-4 animate-bounce" />
          </button>
        </div>
      )}
    </div>
  );
}
