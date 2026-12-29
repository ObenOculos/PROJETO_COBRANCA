import React, { useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { IdentificacaoCliente } from "../../utils/clienteNome";

// Cliente sempre com nome fantasia, nome/razao social, CPF/CNPJ e codigo no
// sistema da loja (29/12): o gestor confere no Ciclone/SSOtica por qualquer um.

const Copiavel: React.FC<{ rotulo: string; valor: string }> = ({ rotulo, valor }) => {
  const [copiado, setCopiado] = useState(false);
  return (
    <button
      type="button"
      title={`Copiar ${rotulo}`}
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard
          ?.writeText(valor)
          .then(() => {
            setCopiado(true);
            window.setTimeout(() => setCopiado(false), 1500);
          })
          .catch(() => undefined);
      }}
      className="inline-flex items-center gap-1 rounded text-gray-600 hover:text-gray-900 dark:text-dark-text-secondary dark:hover:text-dark-text"
    >
      <span>
        {rotulo} <span className="font-medium text-gray-900 dark:text-dark-text">{valor}</span>
      </span>
      {copiado ? (
        <Check className="h-3 w-3 text-green-600" />
      ) : (
        <Copy className="h-3 w-3 text-gray-400" />
      )}
    </button>
  );
};

const ClienteIdentificado: React.FC<{
  cliente: IdentificacaoCliente;
  documento: string;
  /** Com ele, o nome abre a ficha. */
  onAbrir?: () => void;
  abrindo?: boolean;
  /** Antes do nome (selo do tipo). */
  selo?: React.ReactNode;
}> = ({ cliente, documento, onAbrir, abrindo = false, selo }) => (
  <div className="min-w-0 space-y-0.5">
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
      {selo}
      {onAbrir ? (
        <button
          type="button"
          onClick={onAbrir}
          title="Abrir a ficha do cliente"
          className="text-left font-semibold text-blue-700 dark:text-blue-400 hover:underline"
        >
          {cliente.principal}
        </button>
      ) : (
        <span className="font-semibold text-gray-900 dark:text-dark-text">{cliente.principal}</span>
      )}
      {abrindo && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
    </div>
    {cliente.outros.map((n) => (
      <div key={n} className="text-xs text-gray-600 dark:text-dark-text-secondary">
        {n}
      </div>
    ))}
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
      {documento && (
        <Copiavel
          rotulo={documento.replace(/\D/g, "").length > 11 ? "CNPJ" : "CPF"}
          valor={documento}
        />
      )}
      {cliente.codigos.map((c) => (
        <Copiavel key={c.sistema} rotulo={`Cód. ${c.sistema}`} valor={c.codigo} />
      ))}
    </div>
  </div>
);

export default ClienteIdentificado;
