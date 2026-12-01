import React, { useEffect } from "react";
import { Building2, X } from "lucide-react";
import { formatCurrency } from "../../utils/formatters";
import type { RecebidoOrigem } from "../../filters/resumoEmpresa";

/** Recebido do cobrador (ou dos cobradores) por loja (01/12): uma barra por
 * loja, da maior para a menor, dividida em "ele mesmo" (verde) e "pago na
 * loja" (cinza) -- as mesmas cores da barra do card Recebido. */
const RecebidoPorLojaModal: React.FC<{
  titulo: string;
  porLoja: Map<string, RecebidoOrigem>;
  onClose: () => void;
}> = ({ titulo, porLoja, onClose }) => {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const linhas = Array.from(porLoja.entries())
    .map(([loja, o]) => ({
      loja,
      eleMesmo: o.direto + o.acordo,
      naLoja: o.naLoja,
      total: o.direto + o.acordo + o.naLoja,
      qtd: o.qtd,
    }))
    .filter((l) => Math.abs(l.total) > 0.01)
    .sort((a, b) => b.total - a.total);
  const maior = Math.max(...linhas.map((l) => l.total), 0);
  const total = linhas.reduce((s, l) => s + l.total, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto minimal-scrollbar rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-gray-600 dark:text-dark-text-secondary">
              <Building2 className="h-4 w-4 text-green-600 dark:text-green-400" />
              Recebido por loja
            </div>
            <div className="truncate text-xs text-gray-500 dark:text-dark-text-secondary">
              {titulo}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="text-gray-400 hover:text-gray-700 dark:hover:text-dark-text"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-2 text-3xl font-extrabold tracking-tight text-gray-900 dark:text-dark-text">
          {formatCurrency(total, false)}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-4 text-xs text-gray-500 dark:text-dark-text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-green-500" /> ele mesmo
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-gray-300 dark:bg-gray-600" />{" "}
            pago na loja
          </span>
        </div>

        {linhas.length === 0 ? (
          <div className="mt-4 text-sm text-gray-500 dark:text-dark-text-secondary">
            Nada recebido no período.
          </div>
        ) : (
          <div className="mt-4 space-y-3 border-t border-gray-200 dark:border-dark-border/60 pt-3">
            {linhas.map((l) => (
              <div
                key={l.loja}
                title={`Ele mesmo: ${formatCurrency(l.eleMesmo, false)} · Pago na loja: ${formatCurrency(l.naLoja, false)}`}
              >
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate text-gray-700 dark:text-dark-text">
                    {l.loja}
                  </span>
                  <span className="whitespace-nowrap font-bold tabular-nums text-gray-900 dark:text-dark-text">
                    {formatCurrency(l.total, false)}
                    <span className="ml-1.5 text-[11px] font-normal text-gray-500 dark:text-dark-text-secondary">
                      {l.qtd} {l.qtd === 1 ? "pagamento" : "pagamentos"}
                    </span>
                  </span>
                </div>
                <div className="mt-1 flex h-2 gap-0.5 overflow-hidden rounded-full">
                  {l.eleMesmo > 0 && maior > 0 && (
                    <div
                      className="h-full bg-green-500"
                      style={{ width: `${(l.eleMesmo / maior) * 100}%` }}
                    />
                  )}
                  {l.naLoja > 0 && maior > 0 && (
                    <div
                      className="h-full bg-gray-300 dark:bg-gray-600"
                      style={{ width: `${(l.naLoja / maior) * 100}%` }}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="mt-4 text-[11px] leading-snug text-gray-500 dark:text-dark-text-secondary">
          A loja vem da venda paga; sem venda, da loja onde o cliente comprou.
        </div>
      </div>
    </div>
  );
};

export default RecebidoPorLojaModal;
