import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

/**
 * Menu em pílula para escolher UM item: mesmo botão e mesma lista do
 * FiltroMultiplo, que marca vários. Usar no lugar do <select> do navegador
 * quando os dois ficam lado a lado.
 */
const MenuEscolha: React.FC<{
  opcoes: { id: string; nome: string }[];
  /** Vazio = nada escolhido: o botão mostra `vazio`. */
  valor: string;
  onChange: (id: string) => void;
  vazio: string;
  pilula: { icone: React.ReactNode; classe: string };
}> = ({ opcoes, valor, onChange, vazio, pilula }) => {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  // Perto da borda (celular): o menu abre para a esquerda.
  const [paraEsquerda, setParaEsquerda] = useState(false);
  const alternarAberto = () => {
    const x = ref.current?.getBoundingClientRect().left ?? 0;
    setParaEsquerda(x + 256 + 8 > window.innerWidth);
    setAberto((v) => !v);
  };

  useEffect(() => {
    if (!aberto) return;
    const fechar = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setAberto(false);
      }
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAberto(false);
      botaoRef.current?.focus();
    };
    document.addEventListener("mousedown", fechar);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fechar);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  return (
    <div className="relative" ref={ref}>
      <button
        ref={botaoRef}
        type="button"
        onClick={alternarAberto}
        aria-expanded={aberto}
        className={`flex items-center gap-1.5 ${pilula.classe}`}
      >
        {pilula.icone}
        <span className="truncate">
          {opcoes.find((o) => o.id === valor)?.nome ?? vazio}
        </span>
        <ChevronDown className="h-3.5 w-3.5 flex-shrink-0" />
      </button>

      {aberto && (
        <div
          className={`absolute ${paraEsquerda ? "right-0" : "left-0"} z-20 mt-1 w-64 max-h-80 overflow-y-auto rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary shadow-lg p-2`}
        >
          {opcoes.map((o) => {
            const marcado = o.id === valor;
            return (
              <button
                key={o.id}
                type="button"
                aria-pressed={marcado}
                onClick={() => {
                  onChange(o.id);
                  setAberto(false);
                  botaoRef.current?.focus();
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-xs text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
              >
                <span
                  className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border ${
                    marcado
                      ? "bg-blue-600 border-blue-600"
                      : "border-gray-300 dark:border-dark-border"
                  }`}
                >
                  {marcado && <Check className="h-3 w-3 text-white" />}
                </span>
                <span className="flex-1">{o.nome}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default MenuEscolha;
