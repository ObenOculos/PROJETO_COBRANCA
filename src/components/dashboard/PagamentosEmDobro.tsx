import React, { useEffect, useState } from "react";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { formatCurrency, formatDate } from "../../utils/formatters";

// Pagamento em dobro (17/12/2026). Leitura do gestor na Conferencia de
// recebimentos: dois lancamentos do app parecidos (ate R$ 3 de diferenca, em
// ate 15 dias) para o mesmo cliente, quando o app tem mais lancado que a loja
// baixou naquela janela (RPC pagamentos_em_dobro_suspeitos). Casos reais: o
// mesmo pagamento importado do Cedrus e lancado de novo pelo cobrador; dois
// cobradores com credito do mesmo pagamento. So aparece quando ha suspeita.
// Para corrigir: Corrigir pagamento > estornar, com o motivo.

interface Par {
  documento: string;
  cliente: string;
  aDia: string;
  aValor: number;
  aQuem: string;
  aCedrus: boolean;
  bDia: string;
  bValor: number;
  bQuem: string;
  bCedrus: boolean;
  loja: number;
  app: number;
}

const primeiroNome = (s: string) => s.split(" ")[0] || s;

const Lancamento: React.FC<{
  dia: string;
  valor: number;
  quem: string;
  cedrus: boolean;
}> = ({ dia, valor, quem, cedrus }) => (
  <div>
    <div className="font-semibold tabular-nums text-gray-900 dark:text-dark-text">
      {formatCurrency(valor)}
    </div>
    <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
      {formatDate(dia)} · {primeiroNome(quem)}
      {cedrus && " · Cedrus"}
    </div>
  </div>
);

const PagamentosEmDobro: React.FC<{ inicio: string; fim: string }> = ({
  inicio,
  fim,
}) => {
  const [pares, setPares] = useState<Par[]>([]);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    let cancelado = false;
    setPares([]);
    supabase
      .rpc("pagamentos_em_dobro_suspeitos", { p_de: inicio, p_ate: fim })
      .then(({ data, error }) => {
        if (cancelado) return;
        if (error) {
          // Sem a migration aplicada a tela segue como antes.
          console.error("Erro ao buscar pagamentos em dobro:", error);
          return;
        }
        setPares(
          (data || []).map((r) => ({
            documento: r.documento,
            cliente: r.cliente?.trim() || "Cliente sem nome",
            aDia: r.a_dia,
            aValor: Number(r.a_valor) || 0,
            aQuem: r.a_quem,
            aCedrus: r.a_cedrus,
            bDia: r.b_dia,
            bValor: Number(r.b_valor) || 0,
            bQuem: r.b_quem,
            bCedrus: r.b_cedrus,
            loja: Number(r.loja_janela) || 0,
            app: Number(r.app_janela) || 0,
          })),
        );
      });
    return () => {
      cancelado = true;
    };
  }, [inicio, fim]);

  if (pares.length === 0) return null;
  const aMais = pares.reduce((t, p) => t + p.bValor, 0);

  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-900/20">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-amber-900 dark:text-amber-200"
        title="Dois lançamentos do app parecidos para o mesmo cliente, e a loja recebeu menos do que o app tem lançado nesses dias. Confira e, se for o mesmo pagamento, estorne um deles em Corrigir pagamento."
      >
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span className="font-semibold">
          {pares.length}{" "}
          {pares.length === 1
            ? "possível pagamento em dobro"
            : "possíveis pagamentos em dobro"}
        </span>
        <span className="tabular-nums text-xs">
          (até {formatCurrency(aMais)} a mais)
        </span>
        <ChevronDown
          className={`ml-auto h-4 w-4 transition-transform ${aberto ? "rotate-180" : ""}`}
        />
      </button>
      {aberto && (
        <div className="overflow-x-auto border-t border-amber-200 bg-white dark:border-amber-800 dark:bg-dark-bg-secondary rounded-b-xl">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-[11px] text-gray-500 dark:text-dark-text-secondary">
                <th className="px-3 py-2 font-semibold">Cliente</th>
                <th className="px-3 py-2 font-semibold">Primeiro lançamento</th>
                <th className="px-3 py-2 font-semibold">Segundo lançamento</th>
                <th
                  className="px-3 py-2 text-right font-semibold"
                  title="Nesses dias (15 antes do primeiro a 15 depois do segundo): quanto o app tem lançado x quanto a loja baixou."
                >
                  App × loja nos dias
                </th>
              </tr>
            </thead>
            <tbody>
              {pares.map((p, i) => (
                <tr
                  key={`${p.documento}-${p.bDia}-${i}`}
                  className="border-t border-gray-100 dark:border-dark-border align-top"
                >
                  <td className="px-3 py-2">
                    <div className="font-medium text-gray-900 dark:text-dark-text">
                      {p.cliente}
                    </div>
                    <div className="text-[11px] text-gray-400">
                      {p.documento}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <Lancamento
                      dia={p.aDia}
                      valor={p.aValor}
                      quem={p.aQuem}
                      cedrus={p.aCedrus}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Lancamento
                      dia={p.bDia}
                      valor={p.bValor}
                      quem={p.bQuem}
                      cedrus={p.bCedrus}
                    />
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-xs">
                    <div className="text-gray-900 dark:text-dark-text">
                      app {formatCurrency(p.app)}
                    </div>
                    <div className="text-red-600 dark:text-red-400">
                      loja {formatCurrency(p.loja)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 py-2 text-[11px] text-gray-500 dark:text-dark-text-secondary border-t border-gray-100 dark:border-dark-border">
            Se for o mesmo pagamento, estorne o lançamento a mais em Corrigir
            pagamento, com o motivo. Estornado, ele sai desta lista.
          </p>
        </div>
      )}
    </div>
  );
};

export default PagamentosEmDobro;
