import { useEffect } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, X } from "lucide-react";

/**
 * Aviso de erro que desce do topo da tela (toast), por cima de modais e
 * janelas. Substitui a caixa vermelha no meio do formulario, que empurrava o
 * conteudo e mudava a altura do modal (03/12).
 * Some sozinho depois de alguns segundos ou no X; ao sumir chama onFechar
 * (limpe o erro ali, para o mesmo aviso poder aparecer de novo).
 */
export default function AvisoTopo({
  mensagem,
  onFechar,
  duracaoMs = 6000,
}: {
  mensagem: string | null | undefined;
  onFechar: () => void;
  duracaoMs?: number;
}) {
  useEffect(() => {
    if (!mensagem) return;
    const t = window.setTimeout(onFechar, duracaoMs);
    return () => window.clearTimeout(t);
    // onFechar costuma ser uma funcao nova a cada render: o tempo conta a
    // partir da mensagem, nao de cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mensagem, duracaoMs]);

  if (!mensagem) return null;

  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 top-4 z-[140] flex justify-center px-4">
      <div
        key={mensagem}
        role="alert"
        className="pointer-events-auto flex w-full max-w-md items-start gap-2.5 rounded-xl border border-red-200 bg-white px-4 py-3 text-sm text-red-700 shadow-xl animate-in fade-in slide-in-from-top-4 duration-200 dark:border-red-900/60 dark:bg-dark-bg-secondary dark:text-red-300"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="flex-1">{mensagem}</span>
        <button
          type="button"
          onClick={onFechar}
          aria-label="Fechar aviso"
          className="-m-1 rounded-lg p-1 text-red-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/30"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
