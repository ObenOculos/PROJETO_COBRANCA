import React, { useMemo } from "react";
import { formatCurrency } from "../../utils/formatters";
import { useChequesACair } from "../../hooks/useChequesACair";
import { fimDoMes, inicioDoMes } from "../../filters/periodo";
import type { SelecaoClientes } from "./ContasReceberClientesModal";
import { InfoDica } from "./ResumoEmpresa";

// Cheques a cair por mes (item 172, 23/12, pedido do gestor): todos, mesmo os
// que caem depois do periodo da tabela.

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloMes = (ym: string): string => {
  const [a, m] = ym.split("-");
  return `${MESES[Number(m) - 1]}/${a.slice(2)}`;
};

const ContasReceberCheques: React.FC<{
  lojas: string[] | null;
  cobradores: string[] | null;
  onClientes: (s: SelecaoClientes) => void;
}> = ({ lojas, cobradores, onClientes }) => {
  const { dados, erro } = useChequesACair(lojas, cobradores);
  const meses = useMemo(() => {
    const m = new Map<string, number>();
    (dados ?? []).forEach((l) => {
      const ym = l.dia.slice(0, 7);
      m.set(ym, (m.get(ym) ?? 0) + (Number(l.valor) || 0));
    });
    return [...m].sort(([a], [b]) => a.localeCompare(b));
  }, [dados]);

  if (erro) {
    return (
      <div className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
        Não foi possível carregar os cheques a cair.
      </div>
    );
  }
  if (meses.length === 0) return null;

  const total = meses.reduce((s, [, x]) => s + x, 0);
  const celula = (rotulo: string, valor: number, de: string, ate: string) => (
    <button
      key={rotulo}
      type="button"
      title={`Ver os clientes: ${formatCurrency(valor, false)}`}
      onClick={() =>
        onClientes({
          coluna: "cheque_mes",
          nome: "Cheques a cair",
          de,
          ate,
          periodo: rotulo === "Total" ? "todos os meses" : rotulo,
        })
      }
      className="group rounded-lg px-1 py-1 text-center hover:bg-gray-50 dark:hover:bg-dark-bg"
    >
      <span className="block text-[11px] text-gray-500 dark:text-dark-text-secondary">
        {rotulo}
      </span>
      <span
        className={`text-sm tabular-nums text-gray-900 underline decoration-dotted decoration-gray-300 underline-offset-4 group-hover:text-blue-600 dark:text-dark-text dark:decoration-gray-600 dark:group-hover:text-blue-400 ${
          rotulo === "Total" ? "font-bold" : "font-semibold"
        }`}
      >
        {Math.round(valor).toLocaleString("pt-BR")}
      </span>
    </button>
  );

  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-dark-text">
        Cheques a cair por mês
        <InfoDica>
          Pela data de cada cheque, de hoje em diante (não depende do período).
          A tabela mostra só os que caem no período escolhido.
        </InfoDica>
      </h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1 rounded-xl border border-gray-200 p-2 dark:border-dark-border">
        {meses.map(([ym, x]) =>
          celula(rotuloMes(ym), x, inicioDoMes(ym), fimDoMes(ym)),
        )}
        {celula(
          "Total",
          total,
          inicioDoMes(meses[0][0]),
          fimDoMes(meses[meses.length - 1][0]),
        )}
      </div>
    </section>
  );
};

export default ContasReceberCheques;
