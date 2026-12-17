import { AlertTriangle } from "lucide-react";

/** Aviso de segundo acordo (17/12, acordo por venda): ver
 * hooks/useAcordosAtivosDoCliente. */
export default function AvisoOutroAcordo({
  quantidade,
  vendas,
}: {
  quantidade: number;
  vendas: string[];
}) {
  if (quantidade === 0) return null;
  return (
    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        Este cliente já tem{" "}
        <strong>
          {quantidade === 1 ? "um acordo ativo" : `${quantidade} acordos ativos`}
        </strong>
        {vendas.length > 0 && <> ({vendas.join(", ")})</>}. Este será{" "}
        <strong>mais um acordo</strong>, só com as vendas abaixo.
      </p>
    </div>
  );
}
