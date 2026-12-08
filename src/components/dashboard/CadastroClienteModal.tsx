import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Mail, MapPin, MessageCircle, Phone, StickyNote } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { Modal } from "../Modal";
import {
  adicionarContatoCliente,
  adicionarObservacaoCliente,
  DE_QUEM_ROTULO,
  DeQuem,
} from "../../services/clienteContatos";
import { mascaraTelefone } from "../../utils/whatsapp";

// ---------------------------------------------------------------------------
// Cadastro do cliente: UM modal para telefone, e-mail, endereço e observação (pedido do
// usuário 08/12: "como se fosse a mesma ficha e o mesmo modal"). Abre na aba
// de quem chamou (Adicionar contato -> Telefone; Alterar endereço ->
// Endereço). A Ficha fica minimizada enquanto ele está aberto.
// ---------------------------------------------------------------------------

export type AbaCadastro = "telefone" | "email" | "endereco" | "observacao";

interface Props {
  documento: string;
  nomeCliente: string;
  abaInicial: AbaCadastro;
  onClose: () => void;
  /** Depois de gravar: a Ficha recarrega contatos/endereço. */
  onSalvo: (aba: AbaCadastro) => void;
}

const ABAS: { id: AbaCadastro; rotulo: string; Icone: typeof Phone }[] = [
  { id: "telefone", rotulo: "Telefone", Icone: Phone },
  { id: "email", rotulo: "E-mail", Icone: Mail },
  { id: "endereco", rotulo: "Endereço", Icone: MapPin },
  { id: "observacao", rotulo: "Observação", Icone: StickyNote },
];

const MOTIVOS_ENDERECO = [
  "Mudou de endereço",
  "Estava errado ou incompleto",
  "Outro",
] as const;

type Endereco = {
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
  cep: string;
};

const ENDERECO_VAZIO: Endereco = {
  logradouro: "",
  numero: "",
  complemento: "",
  bairro: "",
  cidade: "",
  estado: "",
  cep: "",
};

const formatarCep = (v: string) => {
  const d = (v || "").replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

const chaveEndereco = (c: Endereco) =>
  JSON.stringify({
    ...Object.fromEntries(
      Object.entries(c).map(([k, v]) => [k, (v || "").trim().toUpperCase()]),
    ),
    cep: (c.cep || "").replace(/\D/g, ""),
  });

const inputClass =
  "w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-50";
const labelClass = "block text-xs font-medium text-gray-600 mb-1";
const chip = (ativo: boolean) =>
  `px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
    ativo
      ? "bg-blue-600 border-blue-600 text-white"
      : "bg-white border-gray-300 text-gray-700 hover:bg-gray-50"
  }`;

const CadastroClienteModal: React.FC<Props> = ({
  documento,
  nomeCliente,
  abaInicial,
  onClose,
  onSalvo,
}) => {
  const [aba, setAba] = useState<AbaCadastro>(abaInicial);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // --- telefone / e-mail
  const [telefone, setTelefone] = useState("");
  const [whatsapp, setWhatsapp] = useState(true);
  const [email, setEmail] = useState("");
  const [deQuem, setDeQuem] = useState<DeQuem>("cliente");
  const [observacao, setObservacao] = useState("");
  // --- observação sobre o cliente (aba Observação)
  const [nota, setNota] = useState("");

  // --- endereço (carregado ao abrir a aba pela 1a vez)
  const [endereco, setEndereco] = useState<Endereco>(ENDERECO_VAZIO);
  const [enderecoOriginal, setEnderecoOriginal] =
    useState<Endereco>(ENDERECO_VAZIO);
  const [enderecoCarregado, setEnderecoCarregado] = useState(false);
  const [carregandoEndereco, setCarregandoEndereco] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [motivoOutro, setMotivoOutro] = useState("");

  useEffect(() => {
    setErro(null);
  }, [aba]);

  useEffect(() => {
    if (aba !== "endereco" || enderecoCarregado) return;
    let vivo = true;
    (async () => {
      setCarregandoEndereco(true);
      // Atual do historico; sem historico, o das parcelas.
      const { data: h } = await supabase
        .from("enderecos_historico")
        .select("logradouro, numero, complemento, bairro, cidade, estado, cep")
        .eq("cliente_documento", documento)
        .eq("is_atual", true)
        .limit(1)
        .maybeSingle();
      let atual: Endereco | null = h
        ? {
            logradouro: h.logradouro || "",
            numero: h.numero || "",
            complemento: h.complemento || "",
            bairro: h.bairro || "",
            cidade: h.cidade || "",
            estado: h.estado || "",
            cep: formatarCep(h.cep || ""),
          }
        : null;
      if (!atual) {
        const { data: b } = await supabase
          .from("BANCO_DADOS")
          .select("endereco, numero, complemento, bairro, cidade, estado, cep")
          .eq("documento", documento)
          .not("endereco", "is", null)
          .order("data_lancamento", { ascending: false })
          .order("id_parcela", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (b)
          atual = {
            logradouro: b.endereco || "",
            numero: b.numero || "",
            complemento: b.complemento || "",
            bairro: b.bairro || "",
            cidade: b.cidade || "",
            estado: b.estado || "",
            cep: formatarCep(b.cep || ""),
          };
      }
      if (!vivo) return;
      setEndereco(atual ?? ENDERECO_VAZIO);
      setEnderecoOriginal(atual ?? ENDERECO_VAZIO);
      setEnderecoCarregado(true);
      setCarregandoEndereco(false);
    })();
    return () => {
      vivo = false;
    };
  }, [aba, documento, enderecoCarregado]);

  const mudarEndereco = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const v =
      name === "cep"
        ? formatarCep(value)
        : name === "estado"
          ? value.replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase()
          : value;
    setEndereco((p) => ({ ...p, [name]: v }));
  };

  // --- validação por aba
  const digitosTel = telefone.replace(/\D/g, "");
  const telefoneOk = digitosTel.length === 10 || digitosTel.length === 11;
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const motivoFinal = motivo === "Outro" ? motivoOutro.trim() : motivo;
  const enderecoMudou =
    chaveEndereco(endereco) !== chaveEndereco(enderecoOriginal);
  const enderecoOk =
    enderecoCarregado &&
    enderecoMudou &&
    !!endereco.logradouro.trim() &&
    !!endereco.cidade.trim() &&
    !!motivoFinal;

  const notaOk = nota.trim().length > 0 && nota.trim().length <= 1000;
  const podeSalvar =
    !salvando &&
    (aba === "telefone"
      ? telefoneOk
      : aba === "email"
        ? emailOk
        : aba === "observacao"
          ? notaOk
          : enderecoOk);

  const salvar = async () => {
    if (!podeSalvar) return;
    setSalvando(true);
    setErro(null);
    try {
      if (aba === "endereco") {
        const { error } = await supabase.rpc("update_client_address", {
          p_cliente_documento: documento,
          p_logradouro: endereco.logradouro,
          p_numero: endereco.numero,
          p_bairro: endereco.bairro,
          p_cidade: endereco.cidade,
          p_estado: endereco.estado,
          p_cep: endereco.cep,
          p_complemento: endereco.complemento,
          p_motivo: motivoFinal,
        });
        if (error) throw error;
      } else if (aba === "observacao") {
        await adicionarObservacaoCliente(documento, nota);
      } else {
        await adicionarContatoCliente({
          documento,
          tipo: aba,
          valor: aba === "telefone" ? telefone : email,
          whatsapp: aba === "telefone" && whatsapp,
          deQuem,
          observacao: observacao.trim() || undefined,
        });
      }
      onSalvo(aba);
      onClose();
    } catch (e) {
      setErro(
        (e as { message?: string })?.message || "Não foi possível salvar.",
      );
    } finally {
      setSalvando(false);
    }
  };

  const campoEndereco = (
    nome: keyof Endereco,
    rotulo: string,
    extra: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <div>
      <label htmlFor={`cad-${nome}`} className={labelClass}>
        {rotulo}
      </label>
      <input
        type="text"
        id={`cad-${nome}`}
        name={nome}
        value={endereco[nome]}
        onChange={mudarEndereco}
        className={inputClass}
        disabled={carregandoEndereco}
        {...extra}
      />
    </div>
  );

  const deQuemEObs = (
    <>
      <div>
        <p className={labelClass}>De quem é</p>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(DE_QUEM_ROTULO) as DeQuem[]).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDeQuem(d)}
              className={chip(deQuem === d)}
            >
              {DE_QUEM_ROTULO[d]}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label htmlFor="cad-obs" className={labelClass}>
          Observação (opcional)
        </label>
        <input
          id="cad-obs"
          type="text"
          value={observacao}
          onChange={(e) => setObservacao(e.target.value)}
          placeholder="ex.: irmã, ligar à noite"
          className={inputClass}
        />
      </div>
    </>
  );

  return createPortal(
    <Modal isOpen onClose={onClose} title="Cadastro do cliente" size="lg">
      <div className="space-y-4">
        <p className="-mt-2 text-xs text-gray-500 truncate">{nomeCliente}</p>

        {/* Abas: o que vai cadastrar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-xl bg-gray-100 p-1">
          {ABAS.map(({ id, rotulo, Icone }) => (
            <button
              key={id}
              type="button"
              onClick={() => setAba(id)}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                aba === id
                  ? "bg-white text-blue-700 shadow-sm"
                  : "text-gray-600 hover:text-gray-900"
              }`}
            >
              <Icone className="h-4 w-4" />
              {rotulo}
            </button>
          ))}
        </div>

        {aba === "telefone" && (
          <div className="space-y-3">
            <div>
              <label htmlFor="cad-tel" className={labelClass}>
                Número com DDD
              </label>
              <input
                id="cad-tel"
                type="tel"
                inputMode="tel"
                value={telefone}
                onChange={(e) => setTelefone(mascaraTelefone(e.target.value))}
                placeholder="(88) 9 9999-9999"
                className={inputClass}
                autoFocus
              />
            </div>
            <button
              type="button"
              onClick={() => setWhatsapp((w) => !w)}
              aria-pressed={whatsapp}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                whatsapp
                  ? "bg-green-600 border-green-600 text-white"
                  : "bg-white border-gray-300 text-gray-600"
              }`}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              {whatsapp ? "Tem WhatsApp" : "Sem WhatsApp"}
            </button>
            {deQuemEObs}
          </div>
        )}

        {aba === "email" && (
          <div className="space-y-3">
            <div>
              <label htmlFor="cad-email" className={labelClass}>
                E-mail
              </label>
              <input
                id="cad-email"
                type="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nome@email.com"
                className={inputClass}
                autoFocus
              />
            </div>
            {deQuemEObs}
          </div>
        )}

        {aba === "observacao" && (
          <div className="space-y-1">
            <label htmlFor="cad-nota" className={labelClass}>
              O que vale saber sobre este cliente?
            </label>
            <textarea
              id="cad-nota"
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              rows={4}
              maxLength={1000}
              placeholder="ex.: trabalha à noite, melhor ir depois das 18h; procurar a mãe no mercado"
              className={`${inputClass} resize-none`}
              autoFocus
            />
            <p className="text-right text-[11px] text-gray-400">
              {nota.length}/1000
            </p>
          </div>
        )}

        {aba === "endereco" && (
          <div className="space-y-4">
            {carregandoEndereco && (
              <p className="text-xs text-gray-500 animate-pulse">
                Carregando endereço atual...
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
              <div className="sm:col-span-4">
                {campoEndereco("logradouro", "Rua *", { autoComplete: "off" })}
              </div>
              <div className="sm:col-span-2">
                {campoEndereco("numero", "Número")}
              </div>
              <div className="sm:col-span-3">
                {campoEndereco("complemento", "Complemento / referência")}
              </div>
              <div className="sm:col-span-3">
                {campoEndereco("bairro", "Bairro")}
              </div>
              <div className="sm:col-span-3">
                {campoEndereco("cidade", "Cidade *")}
              </div>
              <div className="sm:col-span-1">
                {campoEndereco("estado", "UF", { maxLength: 2 })}
              </div>
              <div className="sm:col-span-2">
                {campoEndereco("cep", "CEP", { inputMode: "numeric" })}
              </div>
            </div>
            <div>
              <p className={labelClass}>Por que mudou? *</p>
              <div className="flex flex-wrap gap-1.5">
                {MOTIVOS_ENDERECO.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMotivo(m)}
                    className={chip(motivo === m)}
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
            {enderecoCarregado && !enderecoMudou && (
              <p className="text-xs text-gray-500">
                Altere algum campo para salvar um endereço novo. O anterior
                continua guardado no histórico.
              </p>
            )}
          </div>
        )}

        {erro && <p className="text-sm text-red-600">{erro}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={salvar}
            disabled={!podeSalvar}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {salvando
              ? "Salvando..."
              : aba === "endereco"
                ? "Salvar endereço"
                : aba === "email"
                  ? "Salvar e-mail"
                  : aba === "observacao"
                    ? "Salvar observação"
                    : "Salvar telefone"}
          </button>
        </div>
      </div>
    </Modal>,
    document.body,
  );
};

export default CadastroClienteModal;
