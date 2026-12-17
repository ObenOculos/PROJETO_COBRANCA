import { useCallback, useState } from "react";

// Resumo > Por cobrador: quais cards estao com "Mais detalhes" aberto.
const CHAVE = "resumoCobradores.detalhesAbertos";

const ler = (): Set<string> => {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) ?? "[]");
    return new Set(
      Array.isArray(v) ? v.filter((x) => typeof x === "string") : [],
    );
  } catch {
    return new Set();
  }
};

/** Quais cobradores estao com os detalhes abertos; o navegador lembra. */
export const useDetalhesAbertos = () => {
  const [abertos, setAbertos] = useState<Set<string>>(ler);
  const gravar = useCallback((s: Set<string>) => {
    setAbertos(s);
    try {
      localStorage.setItem(CHAVE, JSON.stringify([...s]));
    } catch {
      // navegador sem armazenamento: so nao lembra
    }
  }, []);
  const alternar = useCallback(
    (id: string) => {
      const s = new Set(abertos);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      gravar(s);
    },
    [abertos, gravar],
  );
  const definirTodos = useCallback(
    (ids: string[], abrir: boolean) => gravar(abrir ? new Set(ids) : new Set()),
    [gravar],
  );
  return { abertos, alternar, definirTodos };
};
