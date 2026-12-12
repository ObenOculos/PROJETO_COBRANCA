import React from "react";
import { Gauge } from "lucide-react";
import { CardSimples, BarraReferencia } from "./ResumoEmpresa";
import CampoData from "../common/CampoData";
import {
  capacidadeAtendimento,
  JANELAS_CAPACIDADE,
  JanelaCapacidade,
} from "../../filters/capacidade";

const fmtNum = (n: number): string => n.toLocaleString("pt-BR");

const COR_BARRA: Record<string, string> = {
  green: "bg-green-500",
  amber: "bg-amber-400",
  red: "bg-red-500",
  gray: "bg-gray-400",
};

/** Capacidade de atendimento de um cobrador (filters/capacidade): carteira
 * sugerida (clientes/mes no ritmo dele) x carteira atual. */
export const CardCapacidade: React.FC<{
  /** Clientes diferentes atendidos na janela; null = carregando. */
  atendidos: number | null;
  erro?: boolean;
  dias: number;
  /** Rotulo da janela (ex.: "30 dias", "01/12 a 10/12"). */
  rotuloJanela: string;
  /** Clientes que ainda devem (mesmo "Numero de clientes" do cobrador). */
  carteira: number;
  /** Cobrador externo: trabalha por visita. */
  visita?: boolean;
}> = ({ atendidos, erro, dias, rotuloJanela, carteira, visita }) => {
  const carregando = atendidos === null && !erro;
  const c = capacidadeAtendimento(atendidos ?? 0, dias, carteira);
  const pct = c.cobertura === null ? 0 : Math.min(100, c.cobertura * 100);
  const verbo = visita ? "visitados" : "atendidos";
  const status =
    c.cobertura === null
      ? "Sem clientes na carteira"
      : c.tom === "green"
        ? "A carteira cabe no ritmo dele"
        : `Carteira ${fmtNum(Math.round((carteira / Math.max(1, c.porMes)) * 10) / 10)}× maior que o ritmo`;
  return (
    <CardSimples
      icon={Gauge}
      titulo="Capacidade de atendimento"
      tema="slate"
      etiqueta={rotuloJanela}
      info={
        <>
          Carteira sugerida = clientes diferentes {verbo} em {rotuloJanela},
          no ritmo de 30 dias. A carteira atual conta só quem ainda deve.
          Férias, atestado ou cobrador novo baixam o ritmo: escolha outra
          janela acima.
        </>
      }
      numero={erro ? "erro" : carregando ? "…" : fmtNum(c.porMes)}
      numeroLoading={carregando}
      frase="clientes/mês · carteira sugerida"
      colunas={4}
      extra={
        !carregando && !erro && c.cobertura !== null ? (
          <div>
            <BarraReferencia
              pct={pct}
              escala={100}
              referencia={null}
              rotulo=""
              cor={COR_BARRA[c.tom] ?? COR_BARRA.gray}
            />
            <div className="-mt-2 text-xs text-gray-600 dark:text-dark-text-secondary">
              {status}
            </div>
          </div>
        ) : undefined
      }
      pilulas={[
        {
          valor: fmtNum(carteira),
          rotulo: "carteira atual",
          tom: "gray",
        },
        {
          valor: erro ? "erro" : carregando ? "…" : fmtNum(atendidos ?? 0),
          rotulo: `${verbo} em ${rotuloJanela}`,
          tom: "gray",
          loading: carregando,
        },
        {
          valor:
            carregando || erro || c.cobertura === null
              ? "—"
              : `${Math.round(c.cobertura * 100)}%`,
          rotulo: "da carteira por mês",
          tom: carregando || erro ? "gray" : c.tom,
          loading: carregando,
        },
        {
          valor: carregando || erro ? "—" : fmtNum(c.foraDoAlcance),
          rotulo: "ficam sem atendimento/mês",
          tom:
            carregando || erro || c.foraDoAlcance === 0 ? "gray" : c.tom,
          loading: carregando,
        },
      ]}
    />
  );
};

const CLASSE_DATA =
  "px-2 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg text-xs text-gray-700 dark:text-dark-text";

/** Janela da capacidade: atalhos no mesmo estilo do filtro de periodo +
 * De/Ate quando "Intervalo específico". */
export const FiltroJanelaCapacidade: React.FC<{
  janela: JanelaCapacidade;
  onJanela: (j: JanelaCapacidade) => void;
  intervalo: { de: string; ate: string };
  onIntervalo: (i: { de: string; ate: string }) => void;
  hoje: string;
}> = ({ janela, onJanela, intervalo, onIntervalo, hoje }) => {
  const botao = (ativo: boolean) =>
    `px-3 py-1.5 rounded-full text-xs font-medium transition-colors touch-manipulation ${
      ativo
        ? "bg-blue-600 text-white"
        : "bg-gray-100 dark:bg-dark-bg text-gray-600 dark:text-dark-text-secondary hover:bg-gray-200 dark:hover:bg-dark-border"
    }`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
        <Gauge className="h-3.5 w-3.5" />
        Capacidade medida em
      </span>
      {JANELAS_CAPACIDADE.map((j) => (
        <button
          key={j.key}
          type="button"
          onClick={() => onJanela(j.key)}
          className={botao(janela === j.key)}
        >
          {j.label}
        </button>
      ))}
      <button
        type="button"
        onClick={() => onJanela("intervalo")}
        className={botao(janela === "intervalo")}
      >
        Intervalo específico
      </button>
      {janela === "intervalo" && (
        <>
          <label className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-dark-text-secondary">
            De
            <CampoData
              valor={intervalo.de}
              onAplicar={(v) =>
                onIntervalo({
                  de: v,
                  ate: intervalo.ate < v ? v : intervalo.ate,
                })
              }
              className={CLASSE_DATA}
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-dark-text-secondary">
            Até
            <CampoData
              valor={intervalo.ate}
              min={intervalo.de}
              onAplicar={(v) =>
                onIntervalo({ de: intervalo.de, ate: v > hoje ? hoje : v })
              }
              className={CLASSE_DATA}
            />
          </label>
        </>
      )}
    </div>
  );
};
