import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Minus } from "lucide-react";
import { agruparPorPerfil } from "../../config/profiles";
import { UserType } from "../../types";

export interface OpcaoFiltro {
  id: string;
  nome: string;
  /** Cobrador: perfil dele. Com ele a lista sai separada por categoria. */
  tipo?: UserType | null;
  /** Quantos itens da lista (aparece a direita). */
  qtd?: number;
}

const Marca: React.FC<{ marcado: boolean; parcial?: boolean }> = ({
  marcado,
  parcial = false,
}) => (
  <span
    className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border ${
      marcado || parcial
        ? "bg-blue-600 border-blue-600"
        : "border-gray-300 dark:border-dark-border"
    }`}
  >
    {marcado ? (
      <Check className="h-3 w-3 text-white" />
    ) : (
      parcial && <Minus className="h-3 w-3 text-white" />
    )}
  </span>
);

/**
 * Filtro de varios itens com caixas de marcar e "Selecionar todos" -- o
 * mesmo para Loja e Cobrador no Resumo (25/11: "deixar a logica do dropdown
 * igual; a do cobrador e melhor").
 *
 * Guarda os EXCLUIDOS, nao os selecionados: vazio = todos; cheio = nenhum.
 * Assim os 3 estados (todos/parcial/nenhum) nao ficam ambiguos.
 *
 * Com `tipo` nas opcoes (cobradores), separa por categoria na ordem de
 * GRUPOS_COBRADOR; tocar na categoria marca ou desmarca todos dela (10/12).
 */
const FiltroMultiplo: React.FC<{
  opcoes: OpcaoFiltro[];
  excluidos: Set<string>;
  onChange: (excluidos: Set<string>) => void;
  /** Ex.: { todos: "Todas as lojas", nenhum: "Nenhuma loja", plural: "lojas" } */
  textos: { todos: string; nenhum: string; plural: string };
  /** Botao em pilula com icone (linha de atalhos), em vez do campo. */
  pilula?: { icone: React.ReactNode; classe: string };
}> = ({ opcoes, excluidos, onChange, textos, pilula }) => {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Pilula perto da borda (celular): o menu abre para a esquerda.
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
    document.addEventListener("mousedown", fechar);
    return () => document.removeEventListener("mousedown", fechar);
  }, [aberto]);

  const marcadas = opcoes.filter((o) => !excluidos.has(o.id));
  const marcados = marcadas.length;
  const rotulo =
    excluidos.size === 0
      ? textos.todos
      : marcados === 0
        ? textos.nenhum
        : marcados === 1
          ? marcadas[0].nome
          : `${marcados} de ${opcoes.length} ${textos.plural}`;

  const alternar = (id: string) => {
    const novo = new Set(excluidos);
    if (novo.has(id)) novo.delete(id);
    else novo.add(id);
    onChange(novo);
  };

  const alternarGrupo = (ids: string[]) => {
    const novo = new Set(excluidos);
    const todosMarcados = ids.every((id) => !novo.has(id));
    ids.forEach((id) => (todosMarcados ? novo.add(id) : novo.delete(id)));
    onChange(novo);
  };

  // Sem `tipo` (lojas) ou com um perfil so, fica a lista corrida.
  const grupos = opcoes.some((o) => o.tipo)
    ? agruparPorPerfil(
        opcoes.map((o) => ({ ...o, name: o.nome })),
        (o) => o.tipo,
      )
    : [];

  const linha = (o: OpcaoFiltro) => {
    const marcado = !excluidos.has(o.id);
    return (
      <label
        key={o.id}
        className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg cursor-pointer"
      >
        <Marca marcado={marcado} />
        <input
          type="checkbox"
          className="hidden"
          checked={marcado}
          onChange={() => alternar(o.id)}
        />
        <span className="flex-1">{o.nome}</span>
        {o.qtd !== undefined && (
          <span className="text-gray-500 dark:text-dark-text-secondary">{o.qtd}</span>
        )}
      </label>
    );
  };

  // De qualquer estado parcial cai num dos extremos: todos ou nenhum.
  const alternarTodos = () =>
    onChange(
      excluidos.size === 0 ? new Set(opcoes.map((o) => o.id)) : new Set(),
    );

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={alternarAberto}
        aria-expanded={aberto}
        className={
          pilula
            ? `flex items-center gap-1.5 ${pilula.classe}`
            : "w-56 flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-sm text-gray-900 dark:text-dark-text touch-manipulation"
        }
      >
        {pilula?.icone}
        <span className="truncate">{rotulo}</span>
        <ChevronDown className="h-3.5 w-3.5 flex-shrink-0" />
      </button>

      {aberto && (
        <div
          className={`absolute ${pilula && !paraEsquerda ? "left-0" : "right-0"} z-20 mt-1 w-64 max-h-80 overflow-y-auto rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary shadow-lg p-2`}
        >
          <button
            type="button"
            onClick={alternarTodos}
            className="w-full text-left px-2 py-1.5 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20"
          >
            {excluidos.size === 0 ? "Desmarcar todos" : "Selecionar todos"}
          </button>
          <div className="my-1 border-t border-gray-100 dark:border-dark-border/40" />
          {grupos.length > 1
            ? grupos.map((g) => {
                const ids = g.itens.map((o) => o.id);
                const qtd = ids.filter((id) => !excluidos.has(id)).length;
                return (
                  <div key={g.label} className="mb-1 last:mb-0">
                    <button
                      type="button"
                      onClick={() => alternarGrupo(ids)}
                      title={
                        qtd === ids.length
                          ? `Desmarcar ${g.label}`
                          : `Marcar ${g.label}`
                      }
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-xs font-semibold text-gray-900 dark:text-dark-text bg-gray-50 dark:bg-dark-bg hover:bg-gray-100 dark:hover:bg-dark-border"
                    >
                      <Marca marcado={qtd === ids.length} parcial={qtd > 0} />
                      <span className="flex-1">{g.label}</span>
                      <span className="font-normal text-gray-500 dark:text-dark-text-secondary">
                        {qtd} de {ids.length}
                      </span>
                    </button>
                    <div className="pl-3">{g.itens.map((o) => linha(o))}</div>
                  </div>
                );
              })
            : opcoes.map((o) => linha(o))}
        </div>
      )}
    </div>
  );
};

export default FiltroMultiplo;
