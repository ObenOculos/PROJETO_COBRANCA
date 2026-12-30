import { MouseEvent, useState } from "react";

// Modo de selecao das listas de Correções (30/12): o menu "Selecionar" liga, a
// linha inteira marca e desmarca. So conta o que esta na lista filtrada: nada
// marcado fica escondido por um filtro.

/** `itens`: os que podem ser marcados, ja filtrados (todas as paginas). */
export const useSelecaoLista = <T>(itens: T[], idDe: (item: T) => string) => {
  const [ativa, setAtiva] = useState(false);
  const [ids, setIds] = useState<Set<string>>(new Set());

  const alternar = (id: string) =>
    setIds((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  return {
    ativa,
    marcados: ativa ? itens.filter((i) => ids.has(idDe(i))) : [],
    marcado: (id: string) => ids.has(id),
    alternar,
    iniciar: (todos: boolean) => {
      setIds(new Set(todos ? itens.map(idDe) : []));
      setAtiva(true);
    },
    sair: () => {
      setAtiva(false);
      setIds(new Set());
    },
    /** Deixa marcados so estes (ex.: os que falharam). */
    manter: (lista: string[]) => setIds(new Set(lista)),
    /** Clique em qualquer ponto da linha marca; os botoes de dentro nao
     * disparam (captura). `travada`: gravando, nada muda. */
    cliqueLinha: (id: string, travada = false) =>
      ativa
        ? (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (!travada) alternar(id);
          }
        : undefined,
    classeLinha: (id: string): string =>
      !ativa
        ? ""
        : ids.has(id)
          ? "cursor-pointer select-none bg-teal-50 dark:bg-teal-900/20"
          : "cursor-pointer select-none hover:bg-gray-50 dark:hover:bg-dark-bg",
  };
};
