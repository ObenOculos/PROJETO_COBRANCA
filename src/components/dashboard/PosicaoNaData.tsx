import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import InfoDica from "../common/InfoDica";
import { usePosicaoNaData } from "../../hooks/useInadimplenciaHistorico";
import {
  atrasoPorIdade,
  datasMesmoDia,
  formatarPct,
  formatarPp,
  pctInadimplencia,
  rotuloMes,
  TENDENCIA_LIMIAR_PP,
} from "../../filters/inadimplenciaHistorico";
import { formatCurrency, formatValorCurto } from "../../utils/formatters";

// "Mesmo dia nos ultimos meses" (21/12, pedido do gestor): a posicao da
// inadimplencia no dia X de cada mes, contando SO os pagamentos feitos ate
// aquele dia (RPC inadimplencia_posicao). Responde "estavamos melhor ou pior
// no dia 20 do que no dia 20 do mes passado?" -- no mesmo corte, o que os
// cards de cima (saldo de hoje) e o mes a mes (fim de mes) nao fazem.

const MESES = 3;
const fmtValor = (n: number): string => formatCurrency(n, false);
const CHAVE_DIA = "inadimplenciaPosicaoDia";

/** "20/out/26" a partir de YYYY-MM-DD. */
const rotuloData = (d: string): string =>
  `${d.slice(8)}/${rotuloMes(d)}`;

const PosicaoNaData: React.FC<{
  today: string;
  /** null = todas as lojas (mesmo recorte do resto da aba). */
  lojas: string[] | null;
}> = ({ today, lojas }) => {
  const [dia, setDia] = useState<number>(() => {
    const salvo = Number(localStorage.getItem(CHAVE_DIA));
    return salvo >= 1 && salvo <= 31 ? salvo : Number(today.slice(8));
  });
  const datas = useMemo(
    () => datasMesmoDia(dia, today, MESES),
    [dia, today],
  );
  const { dados, erro } = usePosicaoNaData(datas, lojas);

  const linhas = useMemo(
    () =>
      dados
        ? [...dados]
            .filter((p) => p.chave == null)
            .sort((a, b) => a.dia.localeCompare(b.dia))
        : null,
    [dados],
  );
  const maiorPct = Math.max(
    1,
    ...(linhas ?? []).map((p) => pctInadimplencia(p)),
  );

  const escolherDia = (v: number) => {
    setDia(v);
    try {
      localStorage.setItem(CHAVE_DIA, String(v));
    } catch {
      // sem storage: vale so nesta visita
    }
  };

  return (
    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-gray-200 dark:border-dark-border">
        <span className="text-sm font-semibold text-gray-900 dark:text-dark-text">
          Mesmo dia nos últimos meses
        </span>
        <label className="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-dark-text-secondary">
          dia
          <select
            value={dia}
            onChange={(e) => escolherDia(Number(e.target.value))}
            className="rounded-md border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg px-1.5 py-0.5 text-xs font-semibold text-gray-900 dark:text-dark-text"
            aria-label="Dia do mês da comparação"
          >
            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          de cada mês
        </label>
        <span className="ml-auto">
          <InfoDica>
            A foto de cada dia conta <strong>só os pagamentos feitos até
            aquele dia</strong>: quem estava atrasado no dia 20 e pagou depois
            continua atrasado na foto do dia 20. Mesmo critério do número
            oficial (atraso a partir de 3 dias, 12 meses). Dias passados são
            refeitos pelas datas de pagamento e podem ficar um pouco acima da
            foto gravada no dia (parcela paga em parte antes e quitada depois
            conta inteira em aberto).
          </InfoDica>
        </span>
      </div>

      <div className="divide-y divide-gray-100 dark:divide-dark-border">
        {erro ? (
          <div className="px-3 py-6 text-center text-sm text-gray-400">
            Não foi possível carregar.
          </div>
        ) : !linhas ? (
          <div className="px-3 py-6 text-center text-sm text-gray-400 animate-pulse">
            Carregando…
          </div>
        ) : (
          linhas.map((p, i) => {
            const pctP = pctInadimplencia(p);
            const ant = i > 0 ? pctInadimplencia(linhas[i - 1]) : null;
            const idade = atrasoPorIdade(p);
            return (
              <div
                key={p.dia}
                className="grid grid-cols-[4.5rem_minmax(0,1fr)] sm:grid-cols-[5.5rem_minmax(0,12rem)_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 px-3 py-2.5"
              >
                <span className="text-sm font-semibold text-gray-900 dark:text-dark-text">
                  {rotuloData(p.dia)}
                </span>
                {/* Nivel 1/2: o % e a barra. */}
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="text-xl font-extrabold tracking-tight text-gray-900 dark:text-dark-text tabular-nums">
                      {formatarPct(pctP)}
                    </span>
                    <Variacao atual={pctP} anterior={ant} />
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-gray-100 dark:bg-dark-bg overflow-hidden">
                    <div
                      className="h-full rounded-full bg-red-400"
                      style={{ width: `${(pctP / maiorPct) * 100}%` }}
                    />
                  </div>
                </div>
                {/* Nivel 3: metricas em texto, sem caixa. */}
                <div className="col-span-2 sm:col-span-1 grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1">
                  <Metrica
                    valor={p.naoPago}
                    rotulo="sem pagar no dia"
                    dica={`De ${fmtValor(p.venceu)} que venceram nos 12 meses antes do dia`}
                    cor="text-red-600 dark:text-red-400"
                  />
                  <Metrica
                    valor={idade.ate90 + idade.ate365}
                    rotulo="atraso até 1 ano"
                    dica={`Até 90 dias: ${fmtValor(idade.ate90)} · 91 a 365: ${fmtValor(idade.ate365)}`}
                  />
                  <Metrica
                    valor={idade.maisDeAno}
                    rotulo="mais de 1 ano"
                    dica="Fora do % oficial (só os 12 meses entram)"
                  />
                  <Metrica
                    valor={p.recuperadoMes}
                    rotulo={`recuperado 1º a ${p.dia.slice(8)}`}
                    dica={`Do atraso de ${fmtValor(p.atrasoInicioMes)} no fim do mês anterior`}
                    cor="text-green-700 dark:text-green-400"
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

/** ▲ vermelho = inadimplencia subiu vs. o mes anterior; ▼ verde = caiu. */
const Variacao: React.FC<{ atual: number; anterior: number | null }> = ({
  atual,
  anterior,
}) => {
  if (anterior == null) return null;
  const v = atual - anterior;
  if (Math.abs(v) < TENDENCIA_LIMIAR_PP)
    return (
      <span className="text-xs text-gray-400" title="Estável vs. mês anterior">
        estável
      </span>
    );
  const subiu = v > 0;
  const Icone = subiu ? ArrowUp : ArrowDown;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${subiu ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400"}`}
      title="vs. o mesmo dia do mês anterior"
    >
      <Icone className="h-3 w-3" />
      {formatarPp(v)}
    </span>
  );
};

const Metrica: React.FC<{
  valor: number;
  rotulo: string;
  dica: string;
  cor?: string;
}> = ({ valor, rotulo, dica, cor }) => (
  <div className="min-w-0" title={dica}>
    <div
      className={`text-base font-bold tabular-nums ${cor ?? "text-gray-800 dark:text-dark-text"}`}
    >
      {formatValorCurto(valor)}
    </div>
    <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary truncate">
      {rotulo}
    </div>
  </div>
);

export default PosicaoNaData;
