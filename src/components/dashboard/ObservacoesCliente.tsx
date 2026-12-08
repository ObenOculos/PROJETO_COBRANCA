import React, { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import { useAuth } from "../../contexts/AuthContext";
import {
  carregarObservacoesCliente,
  ObservacaoCliente,
  removerObservacaoCliente,
} from "../../services/clienteContatos";

interface Props {
  documento: string;
  /** Abre o modal unico de cadastro (CadastroClienteModal) na aba Observacao. */
  onAdicionar: () => void;
  /** Muda quando o modal grava: recarrega a lista. */
  versao: number;
}

const quando = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });

/**
 * Anotacoes do cobrador/gestor sobre o cliente, mais nova primeiro. A
 * lixeira tira da lista (quem escreveu ou o gestor); a anotacao continua
 * guardada no banco.
 */
const ObservacoesCliente: React.FC<Props> = ({
  documento,
  onAdicionar,
  versao,
}) => {
  const { users } = useCollection();
  const { user } = useAuth();
  const [lista, setLista] = useState<ObservacaoCliente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setLista(await carregarObservacoesCliente(documento));
      setErro(null);
    } catch (e) {
      console.error("Erro ao carregar observações:", e);
      setErro("Não foi possível carregar as observações.");
    } finally {
      setCarregando(false);
    }
  }, [documento]);

  useEffect(() => {
    carregar();
  }, [carregar, versao]);

  const nome = (id: string) =>
    users.find((u) => u.id === id)?.name?.split(" ")[0] || "alguém";

  const remover = async (id: string) => {
    setSalvando(true);
    try {
      await removerObservacaoCliente(id);
      setConfirmando(null);
      await carregar();
    } catch (e) {
      setErro(
        (e as { message?: string })?.message || "Não foi possível remover.",
      );
    } finally {
      setSalvando(false);
    }
  };

  const ativas = lista.filter((o) => !o.removida_em);
  const podeRemover = (o: ObservacaoCliente) =>
    user?.type === "manager" || o.criado_por === user?.id;

  return (
    <div className="space-y-2">
      {ativas.length === 0 && !carregando && (
        <p className="text-xs italic text-gray-400">Nenhuma observação.</p>
      )}
      <ul className="space-y-2">
        {ativas.map((o) => (
          <li
            key={o.id}
            className="rounded-lg bg-amber-50 border border-amber-100 px-3 py-2"
          >
            <div className="flex items-start gap-2">
              <p className="flex-1 min-w-0 text-sm text-gray-900 whitespace-pre-line break-words">
                {o.texto}
              </p>
              {podeRemover(o) && (
                <button
                  type="button"
                  onClick={() =>
                    setConfirmando(confirmando === o.id ? null : o.id)
                  }
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-1 transition-colors ${
                    confirmando === o.id
                      ? "bg-red-600 text-white ring-red-600"
                      : "bg-red-50 text-red-600 ring-red-200 hover:bg-red-100"
                  }`}
                  title="Tirar esta observação da lista"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="mt-1 text-[11px] text-gray-500">
              {nome(o.criado_por)} · {quando(o.criado_em)}
            </p>
            {confirmando === o.id && (
              <div className="mt-2 flex items-center justify-end gap-2">
                <span className="text-xs text-red-800">
                  Tirar da lista?
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmando(null)}
                  className="px-3 py-1 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  disabled={salvando}
                  onClick={() => remover(o.id)}
                  className="px-3 py-1 text-xs font-medium text-white bg-red-600 rounded-lg disabled:opacity-50"
                >
                  {salvando ? "..." : "Tirar"}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {erro && <p className="text-xs text-red-600">{erro}</p>}
      <button
        type="button"
        onClick={onAdicionar}
        className="flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700"
      >
        <Plus className="h-4 w-4" />
        Adicionar observação
      </button>
    </div>
  );
};

export default ObservacoesCliente;
