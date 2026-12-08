import React, { useState, useEffect, useCallback } from "react";
import { supabase } from "../../lib/supabase";
import UpdateAddressModal from "./UpdateAddressModal";
import { MapPin, AlertTriangle } from "lucide-react";
import { ClientGroup } from "../../types";
import { useCollection } from "../../contexts/CollectionContext";
import { useAuth } from "../../contexts/AuthContext";

interface AddressHistoryViewerProps {
  clientDocument: string;
  initialData?: ClientGroup;
  /** Avisa a Ficha para se minimizar enquanto o modal de edicao esta aberto. */
  onEditandoChange?: (editando: boolean) => void;
}

interface LinhaEndereco {
  id: string;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  estado: string | null;
  cep: string | null;
  is_atual: boolean;
  created_at: string;
  origem: string;
  alterado_por: string | null;
  motivo: string | null;
}

const dataBr = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

const cepBr = (cep: string | null) => {
  const d = (cep || "").replace(/\D/g, "");
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : cep || "";
};

// Compara so rua e numero, sem acento/caixa/espacos: e o que muda a visita.
const chaveEndereco = (rua?: string | null, numero?: string | null) =>
  `${rua || ""}|${numero || ""}`
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

const AddressHistoryViewer: React.FC<AddressHistoryViewerProps> = ({
  clientDocument,
  initialData,
  onEditandoChange,
}) => {
  const { users, recarregarEnderecosAtuais } = useCollection();
  const { user } = useAuth();
  const [addressHistory, setAddressHistory] = useState<LinhaEndereco[]>([]);
  const [addressLoading, setAddressLoading] = useState(true);
  const [isUpdateAddressModalOpen, setIsUpdateAddressModalOpen] =
    useState(false);

  useEffect(() => {
    onEditandoChange?.(isUpdateAddressModalOpen);
  }, [isUpdateAddressModalOpen, onEditandoChange]);

  const fetchAddress = useCallback(async () => {
    if (!clientDocument) return;
    setAddressLoading(true);
    try {
      const { data, error } = await supabase
        .from("enderecos_historico")
        .select(
          "id, logradouro, numero, complemento, bairro, cidade, estado, cep, is_atual, created_at, origem, alterado_por, motivo",
        )
        .eq("cliente_documento", clientDocument)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false });

      if (error) throw error;

      setAddressHistory((data as LinhaEndereco[]) || []);
    } catch (error) {
      console.error("Failed to fetch client address history:", error);
      setAddressHistory([]);
    } finally {
      setAddressLoading(false);
    }
  }, [clientDocument]);

  useEffect(() => {
    fetchAddress();
  }, [fetchAddress]);

  const nomeUsuario = (id: string | null) =>
    (id && users.find((u) => u.id === id)?.name) || null;

  // Atual = a linha marcada como atual (o banco garante uma so); sem
  // historico, o endereco das parcelas.
  const atual =
    addressHistory.find((h) => h.is_atual) ?? addressHistory[0] ?? null;
  const anteriores = atual
    ? addressHistory.filter((h) => h.id !== atual.id)
    : addressHistory;

  const displayAddress = atual
    ? {
        logradouro: atual.logradouro,
        numero: atual.numero,
        complemento: atual.complemento,
        bairro: atual.bairro,
        cidade: atual.cidade,
        estado: atual.estado,
        cep: atual.cep,
      }
    : initialData
      ? {
          logradouro: initialData.address,
          numero: initialData.number,
          complemento: initialData.complemento,
          bairro: initialData.neighborhood,
          cidade: initialData.city,
          estado: initialData.state,
          cep: initialData.cep,
        }
      : null;

  const origemTexto = (h: LinhaEndereco | null) => {
    if (!h) return "Endereço do cadastro da loja";
    if (h.origem === "app") {
      const quem = nomeUsuario(h.alterado_por);
      return `Informado${quem ? ` por ${quem}` : " no app"} em ${dataBr(h.created_at)}`;
    }
    if (h.origem === "erp")
      return `Atualizado pelo sistema da loja em ${dataBr(h.created_at)}`;
    return `Do cadastro da loja (${dataBr(h.created_at)})`;
  };

  // Etapa 3: endereco informado no app vale mais que o do sistema da loja.
  // Quando os dois discordam, o gestor ve o da loja para corrigir la.
  const enderecoLoja = initialData
    ? chaveEndereco(
        // `address` das parcelas vem como "Rua, numero" em algumas telas.
        (initialData.address || "").split(",")[0],
        initialData.number,
      )
    : "";
  const divergeDaLoja =
    user?.type === "manager" &&
    atual?.origem === "app" &&
    !!initialData?.address &&
    enderecoLoja !== chaveEndereco(atual.logradouro, atual.numero);

  return (
    <>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-gray-900 flex items-center">
            <MapPin className="h-5 w-5 mr-2 text-blue-600" />
            Endereço
          </h3>
          <button
            onClick={() => setIsUpdateAddressModalOpen(true)}
            className="px-3 py-1 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
          >
            Atualizar endereço
          </button>
        </div>
        <div className="bg-gray-50 p-4 rounded-2xl space-y-4 text-sm border border-gray-200">
          <div className="flex items-start">
            <MapPin className="h-4 w-4 text-gray-400 mr-2 mt-1 flex-shrink-0" />
            {addressLoading && !displayAddress ? (
              <div className="text-gray-800 animate-pulse">
                Carregando endereço...
              </div>
            ) : displayAddress ? (
              <div className="text-gray-800">
                <p className="font-semibold">
                  {displayAddress.logradouro || "Rua não informada"},{" "}
                  {displayAddress.numero || "s/n"}
                </p>
                {displayAddress.complemento && (
                  <p className="text-xs">{displayAddress.complemento}</p>
                )}
                <p className="text-xs">
                  {displayAddress.bairro || "Bairro não informado"} -{" "}
                  {displayAddress.cidade || "Cidade não informada"}
                  {displayAddress.estado ? `/${displayAddress.estado}` : ""}
                </p>
                {displayAddress.cep && (
                  <p className="text-xs">{cepBr(displayAddress.cep)}</p>
                )}
                <p className="text-xs text-gray-400 mt-1">
                  {origemTexto(atual)}
                  {atual?.motivo ? ` · ${atual.motivo}` : ""}
                </p>
              </div>
            ) : (
              <div className="text-gray-800">
                <p>Nenhum endereço cadastrado.</p>
                <p className="text-xs text-gray-500">
                  Toque em "Atualizar endereço" para adicionar.
                </p>
              </div>
            )}
          </div>

          {divergeDaLoja && (
            <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 p-2 text-xs text-amber-800">
              <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              <p>
                No sistema da loja ainda está:{" "}
                <span className="font-semibold">
                  {initialData?.address}
                  {initialData?.number &&
                  !(initialData.address || "").includes(",")
                    ? `, ${initialData.number}`
                    : ""}
                </span>
                . Corrija lá para os dois ficarem iguais.
              </p>
            </div>
          )}

          {anteriores.length > 0 && (
            <div className="pt-4 mt-4 border-t border-gray-200">
              <h4 className="text-sm font-semibold text-gray-700 mb-2">
                Endereços anteriores
              </h4>
              <div className="space-y-3 max-h-32 overflow-y-auto pr-2">
                {anteriores.map((addr) => (
                  <div
                    key={addr.id}
                    className="text-xs text-gray-500 border-l-2 pl-2 border-gray-300"
                  >
                    <p>
                      {addr.logradouro}, {addr.numero || "s/n"}
                    </p>
                    {addr.complemento && <p>{addr.complemento}</p>}
                    <p>
                      {addr.bairro} - {addr.cidade}
                      {addr.estado ? `/${addr.estado}` : ""}
                    </p>
                    <p className="text-gray-400">
                      {origemTexto(addr)}
                      {addr.motivo ? ` · ${addr.motivo}` : ""}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {isUpdateAddressModalOpen && (
        <UpdateAddressModal
          isOpen={isUpdateAddressModalOpen}
          onClose={() => setIsUpdateAddressModalOpen(false)}
          clientDocumento={clientDocument}
          onSuccess={() => {
            fetchAddress();
            // Agenda, rota e tabelas usam o mapa do contexto.
            recarregarEnderecosAtuais();
            setIsUpdateAddressModalOpen(false);
          }}
        />
      )}
    </>
  );
};

export default AddressHistoryViewer;
