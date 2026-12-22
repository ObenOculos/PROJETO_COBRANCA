import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

/**
 * <ul> com altura fixa e rolagem interna que avisa quando ha mais itens
 * embaixo: esmaecido leve no fim da lista + seta que pulsa devagar
 * (clicavel, desce um pouco).
 * O aviso some quando a lista chega ao fim ou nao precisa rolar.
 */
export default function ListaRolavel({
  className = "",
  preencher = false,
  children,
}: {
  /** Classes do <ul> (altura maxima, divisorias...). A rolagem ja vem. */
  className?: string;
  /** Dentro de coluna flex: encolhe para caber na altura que sobra. */
  preencher?: boolean;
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
    <div className={`relative ${preencher ? "flex min-h-0 flex-col" : ""}`}>
      <ul
        ref={ref}
        onScroll={medir}
        className={`overflow-y-auto overscroll-contain ${className}`}
      >
        {children}
      </ul>
      {temMais && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-8 items-end justify-center bg-gradient-to-t from-white/90 to-transparent dark:from-dark-bg-secondary">
          <button
            type="button"
            aria-label="Ver mais abaixo"
            onClick={() =>
              ref.current?.scrollBy({ top: 120, behavior: "smooth" })
            }
            className="pointer-events-auto flex h-5 w-8 items-center justify-center text-gray-400 hover:text-indigo-600 dark:text-dark-text-secondary"
          >
            <ChevronDown className="h-4 w-4 animate-[pulse_2.4s_ease-in-out_infinite]" />
          </button>
        </div>
      )}
    </div>
  );
}
