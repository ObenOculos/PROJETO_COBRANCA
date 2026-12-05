import React, { useMemo } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import InfoDica from "../common/InfoDica";
import { useMetasCobranca } from "../../hooks/useMetasCobranca";
import {
  numerosDe,
  recuperadoTotal,
  temMetasAtraso,
} from "../../filters/metasCobranca";
import { rotuloMes } from "../../filters/inadimplenciaHistorico";
import { formatValorCurto, formatCurrency } from "../../utils/formatters";

// "Atrasou x Recuperou" por cobrador no mes (item 117, etapa 3, 05/12): de
// onde vem o atraso novo e quem tira atraso da carteira. Mesmos numeros do
// card Metas contra o atraso (RPC metas_cobranca_mes):
//   atrasou   = parcelas que venceram no mes e nao foram pagas;
//   recuperou = recebido de clientes ja atrasados no inicio do mes.
// Recuperou > atrasou = o atraso da carteira dele diminuiu no mes.

const fmtValor = (n: number): string => formatCurrency(n, false);

interface Linha {
  id: string;
  nome: string;
  atrasou: number;
  recuperou: number;
}

const AtrasouRecuperou: React.FC<{
  /** Mes (YYYY-MM). */
  mes: string;
  nomeDe: (id: string) => string;
}> = ({ mes, nomeDe }) => {
  const { dados, erro } = useMetasCobranca(mes, null);

  const { linhas, equipe, maior } = useMemo(() => {
    if (!dados) return { linhas: null, equipe: null, maior: 1 };
    const ids = [
      ...new Set(
        dados.map((d) => d.collector_id).filter((x): x is string => !!x),
      ),
    ];
    const ls: Linha[] = ids
      .map((id) => ({ id, n: numerosDe(dados, id) }))
      .filter((x) => temMetasAtraso(x.n))
      .map(({ id, n }) => ({
        id,
        nome: nomeDe(id),
        atrasou: Math.max(0, n.venceuNoMes - n.pagoDoMes),
        recuperou: recuperadoTotal(n),
      }))
      // Sem movimento no mes (os dois zerados): nao entra.
      .filter((l) => l.atrasou >= 1 || l.recuperou >= 1)
      // Quem mais deixou o atraso crescer primeiro.
      .sort((a, b) => b.atrasou - b.recuperou - (a.atrasou - a.recuperou));
    const eq = numerosDe(dados, null);
    return {
      linhas: ls,
      equipe: {
        atrasou: Math.max(0, eq.venceuNoMes - eq.pagoDoMes),
        recuperou: recuperadoTotal(eq),
      },
      maior: Math.max(1, ...ls.map((l) => Math.max(l.atrasou, l.recuperou))),
    };
  }, [dados, nomeDe]);

  const saldo = (l: { atrasou: number; recuperou: number }) =>
    l.recuperou - l.atrasou;

  return (
    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-gray-200 dark:border-dark-border">
        <span className="text-sm font-semibold text-gray-900 dark:text-dark-text">
          Atrasou × Recuperou
        </span>
        <span className="text-xs text-gray-500 dark:text-dark-text-secondary">
          {rotuloMes(`${mes}-01`)} · por cobrador
        </span>
        <span className="ml-auto flex items-center gap-3 text-[11px] text-gray-500 dark:text-dark-text-secondary">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-red-500" /> atrasou
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-green-500" /> recuperou
          </span>
          <InfoDica>
            <strong>Atrasou:</strong> parcelas da carteira que venceram no mês
            e não foram pagas (no começo do mês entram as que venceram há
            poucos dias e ainda podem ser pagas). <strong>Recuperou:</strong> o que o cobrador
            recebeu de clientes que já estavam atrasados no começo do mês. Se
            recuperou mais do que atrasou, o atraso da carteira dele diminuiu.
            Todas as lojas (o filtro de loja não se aplica aqui).
          </InfoDica>
        </span>
      </div>
      {equipe && (
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-3 py-2 border-b border-gray-100 dark:border-dark-border text-sm">
          <span className="text-gray-500 dark:text-dark-text-secondary">
            Equipe
          </span>
          <span className="font-bold text-red-600 dark:text-red-400 tabular-nums">
            {formatValorCurto(equipe.atrasou)}{" "}
            <span className="text-[11px] font-normal text-gray-500">atrasou</span>
          </span>
          <span className="font-bold text-green-700 dark:text-green-400 tabular-nums">
            {formatValorCurto(equipe.recuperou)}{" "}
            <span className="text-[11px] font-normal text-gray-500">recuperou</span>
          </span>
          <Saldo v={saldo(equipe)} />
        </div>
      )}
      <div className="divide-y divide-gray-100 dark:divide-dark-border">
        {erro ? (
          <div className="px-3 py-6 text-center text-sm text-gray-400">
            Não foi possível carregar.
          </div>
        ) : !linhas ? (
          <div className="px-3 py-6 text-center text-sm text-gray-400 animate-pulse">
            Carregando…
          </div>
        ) : linhas.length === 0 ? (
          <div className="px-3 py-6 text-center text-sm text-gray-400">
            Nada no mês.
          </div>
        ) : (
          linhas.map((l) => (
            <div
              key={l.id}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_7rem] items-center gap-3 px-3 py-2"
              title={`${l.nome}: atrasou ${fmtValor(l.atrasou)} · recuperou ${fmtValor(l.recuperou)}`}
            >
              <span className="truncate text-sm text-gray-900 dark:text-dark-text">
                {l.nome}
              </span>
              <div className="min-w-0 space-y-1">
                {[
                  { v: l.atrasou, cor: "bg-red-500" },
                  { v: l.recuperou, cor: "bg-green-500" },
                ].map((b) => (
                  <div
                    key={b.cor}
                    className="h-2 rounded-full bg-gray-100 dark:bg-dark-bg overflow-hidden"
                  >
                    <div
                      className={`h-full rounded-full ${b.cor}`}
                      style={{ width: `${(b.v / maior) * 100}%` }}
                    />
                  </div>
                ))}
              </div>
              <Saldo v={saldo(l)} />
            </div>
          ))
        )}
      </div>
    </div>
  );
};

/** Saldo do mes: ▼ verde = atraso caiu; ▲ vermelho = subiu. */
const Saldo: React.FC<{ v: number }> = ({ v }) => {
  if (Math.abs(v) < 1)
    return (
      <span className="text-right text-sm text-gray-400 tabular-nums">—</span>
    );
  const caiu = v >= 0;
  const Icone = caiu ? ArrowDown : ArrowUp;
  return (
    <span
      className={`inline-flex items-center justify-end gap-0.5 text-sm font-semibold tabular-nums ${caiu ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
      title={
        caiu
          ? `O atraso diminuiu ${fmtValor(v)} no mês`
          : `O atraso aumentou ${fmtValor(-v)} no mês`
      }
    >
      <Icone className="h-3.5 w-3.5" />
      {formatValorCurto(Math.abs(v))}
    </span>
  );
};

export default AtrasouRecuperou;
