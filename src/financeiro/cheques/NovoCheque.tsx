import React, { useEffect, useRef, useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import { formatCurrency } from "../../utils/formatters";
import {
  BaixaCheque,
  ClienteBusca,
  buscarClientes,
  cadastrarCheque,
  mensagemErro,
} from "./chequesApi";
import CamposCheque from "./CamposCheque";
import { CAMPOS_VAZIOS, Campos, lerCampos, valorParaCampo } from "./campos";
import { dataBR, numeroDaBaixa } from "./situacao";
import { APOIO, CAMPO, ERRO, PAINEL, PRIMARIO, ROTULO, SECUNDARIO, TINTA } from "./estilo";

const camposDaBaixa = (b: BaixaCheque) => ({
  valor: valorParaCampo(b.valor),
  vencimento: b.data_cheque,
  numero: numeroDaBaixa(b.observacao),
});

const Foto: React.FC<{
  rotulo: string;
  arquivo: File | null;
  onEscolher: (f: File) => void;
}> = ({ rotulo, arquivo, onEscolher }) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!arquivo) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(arquivo);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [arquivo]);
  return (
    <label className="relative flex min-h-[130px] cursor-pointer flex-col items-center justify-center gap-1.5 overflow-hidden rounded-xl border-2 border-dashed border-gray-300 dark:border-dark-border p-2 text-center text-sm font-medium text-gray-700 dark:text-dark-text focus-within:border-blue-500 hover:border-blue-500">
      {url ? (
        <>
          <img src={url} alt={rotulo} className="max-h-40 w-full object-contain" />
          <span className={`text-xs ${APOIO}`}>Tocar para trocar</span>
        </>
      ) : (
        <>
          <Camera className="h-7 w-7 text-blue-600 dark:text-blue-400" />
          {rotulo}
        </>
      )}
      <input
        type="file"
        accept="image/*"
        capture="environment"
        aria-label={rotulo}
        className="absolute inset-0 cursor-pointer opacity-0"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onEscolher(f);
        }}
      />
    </label>
  );
};

const NovoCheque: React.FC<{
  /** Baixas em cheque do Ciclone ainda sem cadastro. */
  baixas: BaixaCheque[];
  /** Veio de "Falta cadastrar": abre preenchido. */
  baixaInicial: BaixaCheque | null;
  onCancelar: () => void;
  onSalvo: (id: string) => void;
}> = ({ baixas, baixaInicial, onCancelar, onSalvo }) => {
  const [baixa, setBaixa] = useState(baixaInicial);
  const [campos, setCampos] = useState<Campos>(() => ({
    ...CAMPOS_VAZIOS,
    ...(baixaInicial ? camposDaBaixa(baixaInicial) : {}),
  }));
  const [frente, setFrente] = useState<File | null>(null);
  const [verso, setVerso] = useState<File | null>(null);
  const [busca, setBusca] = useState("");
  const [cliente, setCliente] = useState<ClienteBusca | null>(
    baixaInicial && {
      documento: baixaInicial.documento,
      nome: baixaInicial.cliente,
      razao_social: null,
      codigo: baixaInicial.codigo,
    },
  );
  const [achados, setAchados] = useState<ClienteBusca[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const erroRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (cliente || busca.trim().length < 3) {
      setAchados(null);
      return;
    }
    let ativo = true;
    const timer = setTimeout(() => {
      buscarClientes(busca)
        .then((r) => ativo && setAchados(r))
        .catch((e) => ativo && setErro(mensagemErro(e)));
    }, 350);
    return () => {
      ativo = false;
      clearTimeout(timer);
    };
  }, [busca, cliente]);

  useEffect(() => {
    if (erro) erroRef.current?.scrollIntoView({ block: "center" });
  }, [erro]);

  // Baixas em cheque deste cliente ainda sem cadastro: escolher uma preenche
  // os campos e ja liga o cheque ao Ciclone.
  const doCliente = cliente ? baixas.filter((b) => b.documento === cliente.documento) : [];
  const escolherBaixa = (b: BaixaCheque) => {
    if (baixa?.baixa === b.baixa) {
      setBaixa(null);
      return;
    }
    setBaixa(b);
    setCampos((c) => ({ ...c, ...camposDaBaixa(b) }));
  };

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (salvando) return;
    const lidos = lerCampos(campos);
    const falta = [
      !frente && "a foto da frente",
      !cliente && "o cliente (escolha na lista)",
      ...lidos.falta,
    ].filter(Boolean);
    // null antes: mesma mensagem de novo tambem rola ate o erro.
    setErro(null);
    if (falta.length > 0 || !frente || !cliente) {
      setTimeout(() => setErro(`Falta informar: ${falta.join(", ")}.`), 0);
      return;
    }
    setSalvando(true);
    try {
      onSalvo(
        await cadastrarCheque({
          ...lidos.dados,
          documento: cliente.documento,
          frente,
          verso,
          baixa: baixa?.baixa ?? null,
        }),
      );
    } catch (err) {
      setErro(mensagemErro(err));
      setSalvando(false);
    }
  };

  return (
    <form onSubmit={salvar} noValidate className={`${PAINEL} space-y-5 p-4 sm:p-6`}>
      <h3 className={`text-lg font-bold ${TINTA}`}>Novo cheque</h3>
      <div className="grid max-w-xl grid-cols-2 gap-3">
        <Foto rotulo="Foto da frente" arquivo={frente} onEscolher={setFrente} />
        <Foto rotulo="Foto do verso (opcional)" arquivo={verso} onEscolher={setVerso} />
      </div>

      <div>
        <label htmlFor="chq-cliente" className={ROTULO}>
          Cliente
        </label>
        {cliente ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 px-3 py-2">
            <div className="min-w-0">
              <p className={`break-words text-sm font-semibold ${TINTA}`}>{cliente.nome}</p>
              <p className={`text-xs ${APOIO}`}>{cliente.documento}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCliente(null);
                setBaixa(null);
                setBusca("");
              }}
              className="min-h-[44px] px-2 text-sm font-semibold text-blue-700 dark:text-blue-400"
            >
              Trocar
            </button>
          </div>
        ) : (
          <>
            <input
              id="chq-cliente"
              className={CAMPO}
              autoComplete="off"
              placeholder="Nome, código ou CPF/CNPJ"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
            {achados && (
              <div className="mt-1 max-h-64 divide-y divide-gray-100 dark:divide-dark-border overflow-y-auto rounded-lg border border-gray-200 dark:border-dark-border">
                {achados.length === 0 && (
                  <p className={`px-3 py-3 text-sm ${APOIO}`}>Nenhum cliente encontrado.</p>
                )}
                {achados.map((c) => (
                  <button
                    key={c.documento}
                    type="button"
                    onClick={() => setCliente(c)}
                    className="block min-h-[44px] w-full px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
                  >
                    <span className={`block text-sm font-medium ${TINTA}`}>{c.nome}</span>
                    <span className={`block text-xs ${APOIO}`}>
                      {[c.codigo && `Cód. ${c.codigo}`, c.documento].filter(Boolean).join(" · ")}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {doCliente.length > 0 && (
        <div>
          <p className={ROTULO}>É um destes cheques do Ciclone?</p>
          <div className="flex flex-wrap gap-2">
            {doCliente.map((b) => (
              <button
                key={b.baixa}
                type="button"
                aria-pressed={baixa?.baixa === b.baixa}
                onClick={() => escolherBaixa(b)}
                className={`min-h-[44px] rounded-lg border-2 px-3 py-1.5 text-left text-sm font-semibold ${TINTA} ${
                  baixa?.baixa === b.baixa
                    ? "border-blue-600 bg-blue-50 dark:bg-blue-900/20"
                    : "border-gray-200 dark:border-dark-border"
                }`}
              >
                {dataBR(b.data_cheque)} · {formatCurrency(b.valor)}
                {numeroDaBaixa(b.observacao) && (
                  <span className={`block text-xs font-normal ${APOIO}`}>
                    Nº {numeroDaBaixa(b.observacao)}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      <CamposCheque campos={campos} onChange={setCampos} />

      {erro && (
        <p ref={erroRef} role="alert" className={ERRO}>
          {erro}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancelar} disabled={salvando} className={SECUNDARIO}>
          Cancelar
        </button>
        <button type="submit" disabled={salvando} className={PRIMARIO}>
          {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
          {salvando ? "Salvando…" : "Salvar cheque"}
        </button>
      </div>
    </form>
  );
};

export default NovoCheque;
