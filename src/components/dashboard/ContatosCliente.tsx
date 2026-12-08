import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  ChevronDown,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Trash2,
} from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import type { ClienteCadastro } from "../../services/clientesRegistry";
import {
  carregarContatosCliente,
  ContatoCliente,
  definirApelidoCliente,
  DE_QUEM_ROTULO,
  invalidarContatoCliente,
  LinhaContato,
  montarContatos,
  MOTIVOS_NAO_USAR,
} from "../../services/clienteContatos";
import { abrirWhatsApp } from "../../utils/whatsapp";

interface Props {
  documento: string;
  cadastro: ClienteCadastro | undefined;
  /** Abre o modal unico de cadastro (CadastroClienteModal) na aba Telefone. */
  onAdicionar: () => void;
  /** Muda quando o modal grava: recarrega a lista. */
  versao: number;
}

const dataBr = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("pt-BR") : "";

// Botao de acao: circulo pequeno com fundo da cor da acao e anel delicado.
const BOTAO =
  "flex h-8 w-8 items-center justify-center rounded-full ring-1 transition-colors";

const chip = (ativo: boolean) =>
  `px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
    ativo
      ? "bg-blue-600 border-blue-600 text-white"
      : "bg-white border-gray-300 text-gray-700 hover:bg-gray-50"
  }`;

const ContatosCliente: React.FC<Props> = ({
  documento,
  cadastro,
  onAdicionar,
  versao,
}) => {
  const { users } = useCollection();
  const [linhas, setLinhas] = useState<LinhaContato[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState(false);

  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // "Nao usar": qual contato esta com o painel aberto.
  const [marcando, setMarcando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState<string>("");
  const [verInvalidos, setVerInvalidos] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setLinhas(await carregarContatosCliente(documento));
      setErroCarga(false);
    } catch (e) {
      // Tabela ainda nao existe (front antes da migration) ou sem rede:
      // mostra so o cadastro da loja.
      console.error("Erro ao carregar contatos:", e);
      setErroCarga(true);
    } finally {
      setCarregando(false);
    }
  }, [documento]);

  useEffect(() => {
    carregar();
  }, [carregar, versao]);

  const contatos = useMemo(
    () => montarContatos(cadastro, linhas),
    [cadastro, linhas],
  );
  const ativos = contatos.filter((c) => !c.invalido);
  const invalidos = contatos.filter((c) => c.invalido);

  const nome = (id: string | null) =>
    (id && users.find((u) => u.id === id)?.name?.split(" ")[0]) || "alguém";

  const confirmarNaoUsar = async (c: ContatoCliente) => {
    if (!motivo || salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      await invalidarContatoCliente({
        documento,
        tipo: c.tipo,
        valor: c.valor,
        motivo,
      });
      setMarcando(null);
      setMotivo("");
      await carregar();
    } catch (e) {
      setErro((e as { message?: string })?.message || "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  };

  const Icone = ({ c }: { c: ContatoCliente }) => (
    <span
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
        c.whatsapp ? "bg-green-50 text-green-600" : "bg-gray-100 text-gray-500"
      }`}
    >
      {c.tipo === "email" ? (
        <Mail className="h-4 w-4" />
      ) : c.whatsapp ? (
        <MessageCircle className="h-4 w-4" />
      ) : (
        <Phone className="h-4 w-4" />
      )}
    </span>
  );

  const legenda = (c: ContatoCliente) =>
    c.origem === "app"
      ? `Por ${nome(c.criadoPor)} em ${dataBr(c.criadoEm)}`
      : "Cadastro da loja";

  return (
    <div className="space-y-2">
      {ativos.length === 0 && !carregando && (
        <p className="text-xs text-gray-500">Nenhum contato cadastrado.</p>
      )}

      <ul className="divide-y divide-gray-100">
        {ativos.map((c) => (
          <li key={c.chave} className="py-2">
            <div className="flex items-center gap-2">
              <Icone c={c} />
              <div className="min-w-0 flex-1">
                <p
                  className={`text-sm font-semibold text-gray-900 ${c.tipo === "email" ? "truncate" : ""}`}
                  title={c.observacao || undefined}
                >
                  {c.exibicao}
                </p>
                <p className="text-[11px] text-gray-500 truncate">
                  {[
                    c.rotulo ??
                      (c.deQuem && c.deQuem !== "cliente"
                        ? DE_QUEM_ROTULO[c.deQuem]
                        : null),
                    c.observacao,
                    legenda(c),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {/* Acoes juntas, cada uma num circulo na cor dela. */}
              <div className="flex shrink-0 items-center gap-1">
                {c.tipo === "telefone" ? (
                  <>
                    <a
                      href={`tel:${c.valor.replace(/\D/g, "")}`}
                      className={`${BOTAO} bg-blue-100 text-blue-700 ring-blue-200 hover:bg-blue-200`}
                      title="Ligar"
                    >
                      <Phone className="h-4 w-4" />
                    </a>
                    {c.celular && (
                      <button
                        type="button"
                        onClick={() => abrirWhatsApp(c.valor)}
                        className={`${BOTAO} bg-green-100 text-green-700 ring-green-200 hover:bg-green-200`}
                        title="Abrir no WhatsApp"
                      >
                        <MessageCircle className="h-4 w-4" />
                      </button>
                    )}
                  </>
                ) : (
                  <a
                    href={`mailto:${c.valor}`}
                    className={`${BOTAO} bg-blue-100 text-blue-700 ring-blue-200 hover:bg-blue-200`}
                    title="Enviar e-mail"
                  >
                    <Mail className="h-4 w-4" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMarcando(marcando === c.chave ? null : c.chave);
                    setMotivo("");
                    setErro(null);
                  }}
                  className={`${BOTAO} ${
                    marcando === c.chave
                      ? "bg-red-600 text-white ring-red-600"
                      : "bg-red-50 text-red-600 ring-red-200 hover:bg-red-100"
                  }`}
                  title="Tirar este contato da lista"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {marcando === c.chave && (
              <div className="mt-2 ml-10 rounded-xl border border-red-100 bg-red-50/60 p-3 space-y-2">
                <p className="text-xs font-medium text-red-800">
                  Tirar este contato da lista? Por quê?
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {MOTIVOS_NAO_USAR.map((m) => (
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
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMarcando(null)}
                    className="px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg"
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    disabled={!motivo || salvando}
                    onClick={() => confirmarNaoUsar(c)}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 rounded-lg disabled:opacity-50"
                  >
                    {salvando ? "Salvando..." : "Tirar da lista"}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>

      {erro && <p className="text-xs text-red-600">{erro}</p>}
      {erroCarga && (
        <p className="text-[11px] text-amber-700">
          Não foi possível carregar os contatos do app; mostrando só os da loja.
        </p>
      )}

      <button
        type="button"
        onClick={() => {
          setMarcando(null);
          onAdicionar();
        }}
        className="flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700"
      >
        <Plus className="h-4 w-4" />
        Adicionar telefone ou e-mail
      </button>

      {invalidos.length > 0 && (
        <div className="pt-2 border-t border-gray-100">
          <button
            type="button"
            onClick={() => setVerInvalidos((v) => !v)}
            className="flex items-center gap-1 text-[11px] font-medium text-gray-500"
          >
            <Ban className="h-3.5 w-3.5" />
            Tirados da lista ({invalidos.length})
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${verInvalidos ? "rotate-180" : ""}`}
            />
          </button>
          {verInvalidos && (
            <ul className="mt-1 space-y-1">
              {invalidos.map((c) => (
                <li key={c.chave} className="text-[11px] text-gray-500">
                  <span className="line-through">{c.exibicao}</span>
                  {" · "}
                  {c.invalidadoMotivo} · {nome(c.invalidadoPor)} em{" "}
                  {dataBr(c.invalidadoEm)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

export default ContatosCliente;

/**
 * Apelido com edição na própria linha (lápis -> campo -> salvar). Cada troca
 * fica registrada em `clientes_cadastro_alteracoes`.
 */
export const ApelidoEditavel: React.FC<{
  documento: string;
  apelido: string | null | undefined;
}> = ({ documento, apelido }) => {
  const { atualizarCadastroLocal } = useCollection();
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(apelido || "");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!editando) setTexto(apelido || "");
  }, [apelido, editando]);

  const salvar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      await definirApelidoCliente(documento, texto);
      atualizarCadastroLocal(documento, { apelido: texto.trim() || null });
      setEditando(false);
    } catch (e) {
      setErro((e as { message?: string })?.message || "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  };

  if (!editando) {
    return (
      <button
        type="button"
        onClick={() => setEditando(true)}
        className="group flex items-center gap-1 text-xs text-gray-600 hover:text-blue-700"
        title="Alterar apelido"
      >
        {apelido ? (
          <span>
            Conhecido como <span className="font-semibold">{apelido}</span>
          </span>
        ) : (
          <span className="text-blue-600">+ Apelido</span>
        )}
        <Pencil className="h-3 w-3 opacity-50 group-hover:opacity-100" />
      </button>
    );
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") salvar();
            if (e.key === "Escape") setEditando(false);
          }}
          placeholder="Como o cliente é conhecido"
          maxLength={60}
          className="flex-1 min-w-0 px-2 py-1 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
          autoFocus
        />
        <button
          type="button"
          onClick={salvar}
          disabled={salvando}
          className="px-2.5 py-1 text-xs font-medium text-white bg-blue-600 rounded-lg disabled:opacity-50"
        >
          {salvando ? "..." : "Salvar"}
        </button>
        <button
          type="button"
          onClick={() => setEditando(false)}
          className="px-2 py-1 text-xs text-gray-600"
        >
          Cancelar
        </button>
      </div>
      {erro && <p className="text-[11px] text-red-600">{erro}</p>}
    </div>
  );
};
