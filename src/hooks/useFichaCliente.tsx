import { useEffect, useState } from "react";
import ClientDetailModal from "../components/dashboard/ClientDetailModal";
import { useCollection } from "../contexts/CollectionContext";
import { useAuth } from "../contexts/AuthContext";
import { ClientGroup } from "../types";

/**
 * Ficha do cliente a partir do documento. As abas de Correções nao carregam
 * os titulos: o clique pede a carteira (e os quitados, quando o cliente pode
 * ja ter pago tudo) e a Ficha abre quando chega. `ficha` e o modal pronto
 * para renderizar.
 */
export const useFichaCliente = (
  opcoes: { incluirQuitados?: boolean; onFechar?: () => void } = {},
) => {
  const { requestCollections, ensureSettledCollections, getClientGroups } =
    useCollection();
  const { user } = useAuth();
  const [grupo, setGrupo] = useState<ClientGroup | null>(null);
  const [pendente, setPendente] = useState<string | null>(null);
  const [pronta, setPronta] = useState(false);
  const [falhou, setFalhou] = useState<string | null>(null);

  const abrir = (documento: string) => {
    setFalhou(null);
    setPendente(documento);
    void requestCollections({ semTelaCheia: true })
      .then(() =>
        opcoes.incluirQuitados ? ensureSettledCollections() : undefined,
      )
      .then(() => setPronta(true));
  };

  useEffect(() => {
    if (!pendente || !pronta) return;
    const g = getClientGroups().find((c) => c.document === pendente);
    if (g) setGrupo(g);
    else setFalhou(pendente);
    setPendente(null);
  }, [pendente, pronta, getClientGroups]);

  const ficha = grupo ? (
    <ClientDetailModal
      clientGroup={grupo}
      userType={user?.type || "manager"}
      onClose={() => {
        setGrupo(null);
        opcoes.onFechar?.();
      }}
    />
  ) : null;

  return { abrir, pendente, falhou, ficha };
};
