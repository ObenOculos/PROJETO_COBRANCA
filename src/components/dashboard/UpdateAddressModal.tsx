import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { supabase } from "../../lib/supabase";
import { Modal } from "../Modal";

interface UpdateAddressModalProps {
  isOpen: boolean;
  onClose: () => void;
  clientDocumento: string;
  onSuccess: () => void; // To refetch data on the parent component
}

// Motivo da troca (vai para enderecos_historico.motivo). "Outro" pede texto.
const MOTIVOS = [
  "Mudou de endereço",
  "Estava errado ou incompleto",
  "Outro",
] as const;

type Campos = {
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
  cep: string;
};

const VAZIO: Campos = {
  logradouro: "",
  numero: "",
  complemento: "",
  bairro: "",
  cidade: "",
  estado: "",
  cep: "",
};

const normalizar = (c: Campos) =>
  JSON.stringify({
    ...Object.fromEntries(
      Object.entries(c).map(([k, v]) => [k, (v || "").trim().toUpperCase()]),
    ),
    cep: (c.cep || "").replace(/\D/g, ""),
  });

const formatarCep = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

const UpdateAddressModal: React.FC<UpdateAddressModalProps> = ({
  isOpen,
  onClose,
  clientDocumento,
  onSuccess,
}) => {
  const [formData, setFormData] = useState<Campos>(VAZIO);
  const [original, setOriginal] = useState<Campos>(VAZIO);
  const [motivo, setMotivo] = useState<string>("");
  const [motivoOutro, setMotivoOutro] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !clientDocumento) return;
    const fetchCurrentAddress = async () => {
      setIsLoading(true);
      // Endereco atual do historico; sem historico, o das parcelas.
      const { data: historyData, error: historyError } = await supabase
        .from("enderecos_historico")
        .select(
          "logradouro, numero, complemento, bairro, cidade, estado, cep",
        )
        .eq("cliente_documento", clientDocumento)
        .eq("is_atual", true)
        .limit(1)
        .maybeSingle();

      let atual: Campos | null = null;
      if (historyData) {
        atual = {
          logradouro: historyData.logradouro || "",
          numero: historyData.numero || "",
          complemento: historyData.complemento || "",
          bairro: historyData.bairro || "",
          cidade: historyData.cidade || "",
          estado: historyData.estado || "",
          cep: formatarCep(historyData.cep || ""),
        };
      } else {
        if (historyError) console.error("History fetch error:", historyError);
        const { data: originalData, error: originalError } = await supabase
          .from("BANCO_DADOS")
          .select("endereco, numero, complemento, bairro, cidade, estado, cep")
          .eq("documento", clientDocumento)
          .not("endereco", "is", null)
          .order("data_lancamento", { ascending: false })
          .order("id_parcela", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (originalData) {
          atual = {
            logradouro: originalData.endereco || "",
            numero: originalData.numero || "",
            complemento: originalData.complemento || "",
            bairro: originalData.bairro || "",
            cidade: originalData.cidade || "",
            estado: originalData.estado || "",
            cep: formatarCep(originalData.cep || ""),
          };
        } else if (originalError) {
          console.error("Original address fetch error:", originalError);
        }
      }
      setFormData(atual ?? VAZIO);
      setOriginal(atual ?? VAZIO);
      setIsLoading(false);
    };
    fetchCurrentAddress();
  }, [isOpen, clientDocumento]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const v =
      name === "cep"
        ? formatarCep(value)
        : name === "estado"
          ? value.replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase()
          : value;
    setFormData((prev) => ({ ...prev, [name]: v }));
  };

  const motivoFinal =
    motivo === "Outro" ? motivoOutro.trim() : motivo;
  const mudou = normalizar(formData) !== normalizar(original);
  const faltaObrigatorio =
    !formData.logradouro.trim() || !formData.cidade.trim();
  const podeSalvar =
    !isLoading && !isSaving && mudou && !faltaObrigatorio && !!motivoFinal;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!podeSalvar) return;
    setIsSaving(true);
    setError(null);

    const { error: rpcError } = await supabase.rpc("update_client_address", {
      p_cliente_documento: clientDocumento,
      p_logradouro: formData.logradouro,
      p_numero: formData.numero,
      p_bairro: formData.bairro,
      p_cidade: formData.cidade,
      p_estado: formData.estado,
      p_cep: formData.cep,
      p_complemento: formData.complemento,
      p_motivo: motivoFinal,
    });

    setIsSaving(false);

    if (rpcError) {
      setError(`Não foi possível salvar: ${rpcError.message}`);
      console.error("RPC Error:", rpcError);
    } else {
      onSuccess();
      onClose();
    }
  };

  const inputClass =
    "w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white";
  const labelClass =
    "block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1";

  const campo = (
    nome: keyof Campos,
    rotulo: string,
    extra: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <div>
      <label htmlFor={`end-${nome}`} className={labelClass}>
        {rotulo}
      </label>
      <input
        type="text"
        id={`end-${nome}`}
        name={nome}
        value={formData[nome]}
        onChange={handleChange}
        className={inputClass}
        disabled={isLoading}
        {...extra}
      />
    </div>
  );

  // Portal: a Ficha fica minimizada (escondida) enquanto este modal esta
  // aberto -- um modal por vez.
  return createPortal(
    <Modal isOpen={isOpen} onClose={onClose} title="Atualizar endereço" size="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {isLoading && (
          <p className="text-xs text-gray-500 animate-pulse">
            Carregando endereço atual...
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
          <div className="sm:col-span-4">
            {campo("logradouro", "Rua *", { autoComplete: "off" })}
          </div>
          <div className="sm:col-span-2">{campo("numero", "Número")}</div>
          <div className="sm:col-span-3">
            {campo("complemento", "Complemento / referência")}
          </div>
          <div className="sm:col-span-3">{campo("bairro", "Bairro")}</div>
          <div className="sm:col-span-3">{campo("cidade", "Cidade *")}</div>
          <div className="sm:col-span-1">
            {campo("estado", "UF", { maxLength: 2 })}
          </div>
          <div className="sm:col-span-2">
            {campo("cep", "CEP", { inputMode: "numeric" })}
          </div>
        </div>

        <div>
          <p className={labelClass}>Por que mudou? *</p>
          <div className="flex flex-wrap gap-2">
            {MOTIVOS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMotivo(m)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  motivo === m
                    ? "bg-blue-600 border-blue-600 text-white"
                    : "bg-white border-gray-300 text-gray-700 hover:bg-gray-50"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          {motivo === "Outro" && (
            <input
              type="text"
              value={motivoOutro}
              onChange={(e) => setMotivoOutro(e.target.value)}
              placeholder="Conte em poucas palavras"
              className={`${inputClass} mt-2`}
              autoFocus
            />
          )}
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {!isLoading && !mudou && (
          <p className="text-xs text-gray-500">
            Altere algum campo para salvar um endereço novo.
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!podeSalvar}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {isSaving ? "Salvando..." : "Salvar endereço"}
          </button>
        </div>
        <p className="text-[11px] text-gray-400">
          O endereço anterior continua guardado no histórico.
        </p>
      </form>
    </Modal>,
    document.body,
  );
};

export default UpdateAddressModal;
