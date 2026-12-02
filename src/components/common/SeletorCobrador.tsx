import { useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { agruparPorPerfil } from "../../config/profiles";
import { UserType } from "../../types";

export interface CobradorEscolhivel {
  id: string;
  name: string;
  type?: UserType | null;
}

/** Tamanho da carteira de cada cobrador (id -> clientes e vencido). */
export type CarteiraPorCobrador = Map<
  string,
  { clientes: number; vencido: number }
>;

const semAcento = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Valor resumido para a pilula: R$ 850 / R$ 52 mil / R$ 1,2 mi. */
const valorResumido = (v: number) => {
  if (v >= 1_000_000)
    return `R$ ${(v / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (v >= 1_000) return `R$ ${Math.round(v / 1_000).toLocaleString("pt-BR")} mil`;
  return `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
};

/**
 * Escolha de cobrador com busca (02/12): digita parte do nome e a lista,
 * separada por perfil, filtra na hora. Ao lado do nome, o tamanho da carteira
 * (clientes e vencido) para equilibrar a distribuicao. Lista embutida, sem
 * dropdown flutuante (nao corta dentro de modal com rolagem).
 * Quem chama decide quem entra (ex.: so ativos).
 */
export function SeletorCobrador({
  cobradores,
  value,
  onChange,
  carteira,
}: {
  cobradores: readonly CobradorEscolhivel[];
  value: string;
  onChange: (id: string) => void;
  carteira?: CarteiraPorCobrador;
}) {
  const [busca, setBusca] = useState("");
  const [destaque, setDestaque] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtrados = useMemo(() => {
    const q = semAcento(busca.trim());
    return q
      ? cobradores.filter((c) => semAcento(c.name).includes(q))
      : cobradores;
  }, [busca, cobradores]);
  const grupos = agruparPorPerfil(filtrados, (c) => c.type);
  const ordem = grupos.flatMap((g) => g.itens);

  const escolhido = cobradores.find((c) => c.id === value);

  // Clientes e vencido da carteira, em pilulas abaixo do nome.
  const pilulas = (id: string) => {
    if (!carteira) return null;
    const k = carteira.get(id);
    if (!k || k.clientes === 0) {
      return (
        <div className="mt-1 flex flex-wrap gap-1">
          <span className="rounded-full bg-gray-100 dark:bg-dark-bg px-2 py-0.5 text-[11px] text-gray-500 dark:text-dark-text-secondary">
            sem clientes
          </span>
        </div>
      );
    }
    return (
      <div className="mt-1 flex flex-wrap gap-1">
        <span className="rounded-full bg-gray-100 dark:bg-dark-bg px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:text-dark-text-secondary">
          {k.clientes.toLocaleString("pt-BR")} {k.clientes === 1 ? "cliente" : "clientes"}
        </span>
        {k.vencido > 0.01 && (
          <span
            className="rounded-full bg-red-50 dark:bg-red-900/20 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:text-red-300"
            title="Vencido na carteira"
          >
            {valorResumido(k.vencido)} vencido
          </span>
        )}
      </div>
    );
  };

  if (escolhido) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-300 bg-blue-50 dark:border-blue-700 dark:bg-blue-900/20 px-3 py-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-gray-900 dark:text-dark-text truncate">
            {escolhido.name}
          </div>
          {pilulas(escolhido.id)}
        </div>
        <button
          type="button"
          onClick={() => {
            onChange("");
            setBusca("");
            setTimeout(() => inputRef.current?.focus(), 0);
          }}
          className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40"
        >
          Trocar
        </button>
      </div>
    );
  }

  const escolher = (id: string) => {
    onChange(id);
    setBusca("");
    setDestaque(0);
  };

  return (
    <div className="rounded-lg border border-gray-200 dark:border-dark-border overflow-hidden">
      <div className="relative border-b border-gray-100 dark:border-dark-border">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={busca}
          autoFocus
          onChange={(e) => {
            setBusca(e.target.value);
            setDestaque(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setDestaque((d) => Math.min(d + 1, ordem.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setDestaque((d) => Math.max(d - 1, 0));
            } else if (e.key === "Enter" && ordem[destaque]) {
              e.preventDefault();
              escolher(ordem[destaque].id);
            }
          }}
          placeholder="Buscar cobrador pelo nome…"
          aria-label="Buscar cobrador"
          className="w-full bg-white dark:bg-dark-bg pl-9 pr-8 py-2 text-sm text-gray-900 dark:text-dark-text placeholder-gray-400 focus:outline-none"
        />
        {busca && (
          <button
            type="button"
            onClick={() => setBusca("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-gray-400 hover:text-gray-600"
            aria-label="Limpar busca"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {/* Sem padding no topo: o titulo fixo (sticky) e quem da o respiro,
          senao a faixa de padding acima dele deixa ver as caixas rolando. */}
      <div
        className={`max-h-72 overflow-y-auto px-2 pb-2 space-y-1 ${grupos.length > 1 ? "" : "pt-2"}`}
        role="listbox"
      >
        {ordem.length === 0 && (
          <div className="px-3 py-4 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
            Nenhum cobrador com &ldquo;{busca}&rdquo;
          </div>
        )}
        {grupos.map((g) => (
          <div key={g.label}>
            {grupos.length > 1 && (
              <div className="sticky top-0 z-10 flex items-center gap-2 bg-white dark:bg-dark-bg-secondary px-1 pt-2.5 pb-1.5">
                <span className="text-xs font-semibold text-gray-800 dark:text-dark-text">
                  {g.label}
                </span>
                <span className="rounded-full bg-gray-100 dark:bg-dark-bg px-1.5 text-[10px] font-semibold text-gray-500 dark:text-dark-text-secondary">
                  {g.itens.length}
                </span>
                <span className="h-px flex-1 bg-gray-200 dark:bg-dark-border" />
              </div>
            )}
            <div className="space-y-1.5">
            {g.itens.map((c) => {
              const i = ordem.indexOf(c);
              return (
                <button
                  key={c.id}
                  type="button"
                  role="option"
                  aria-selected={i === destaque}
                  onMouseEnter={() => setDestaque(i)}
                  onClick={() => escolher(c.id)}
                  className={`w-full rounded-lg border px-3 py-2 text-left transition-all ${
                    i === destaque
                      ? "border-blue-400 bg-blue-50 shadow-[0_2px_6px_rgba(37,99,235,0.12)] dark:border-blue-600 dark:bg-blue-900/20"
                      : "border-gray-200 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.05)] hover:border-gray-300 hover:shadow-[0_2px_6px_rgba(0,0,0,0.08)] dark:border-dark-border dark:bg-dark-bg-secondary dark:hover:border-gray-600"
                  }`}
                >
                  <span className="block text-sm font-medium text-gray-900 dark:text-dark-text truncate">
                    {c.name}
                  </span>
                  {pilulas(c.id)}
                </button>
              );
            })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
