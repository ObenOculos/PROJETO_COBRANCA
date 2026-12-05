import React from "react";
import { Target } from "lucide-react";
import { BarraReferencia, CardSimples, Pilula } from "./ResumoEmpresa";
import {
  FAIXAS_ATRASO,
  NumerosMetas,
  ROTULO_FAIXA_ATRASO,
  SituacaoMeta,
  fracaoDoMes,
  inadimplenciaSeBater,
  metasSugeridas,
  pctParcelasDoMes,
  recuperadoTotal,
  situacaoMeta,
  taxasDaEquipe,
} from "../../filters/metasCobranca";
import { formatarPct } from "../../filters/inadimplenciaHistorico";
import { Inadimplencia } from "../../filters/inadimplencia";
import {
  formatCurrency,
  formatValorCurto as fmtValorCurto,
} from "../../utils/formatters";

// Metas contra o atraso de UM cobrador (item 117, etapa 3, 05/12): so o
// gestor ve (o cobrador nao -- pedido do usuario 05/12). As contas ficam em
// filters/metasCobranca; aqui so a tela.

const fmtValor = (n: number): string => formatCurrency(n, false);

const TOM: Record<SituacaoMeta, Pilula["tom"]> = {
  bateu: "green",
  perto: "amber",
  longe: "red",
  sem_meta: "gray",
};

const COR_BARRA: Record<SituacaoMeta, string> = {
  bateu: "bg-green-500",
  perto: "bg-amber-400",
  longe: "bg-red-500",
  sem_meta: "bg-gray-400",
};

const CardMetasAtraso: React.FC<{
  /** Numeros do cobrador no mes da meta. */
  cobrador: NumerosMetas;
  /** Numeros da equipe no mes ANTERIOR (referencia fixa). */
  equipeRef: NumerosMetas;
  /** Rotulo do mes, ex.: "dez/26". */
  mes: string;
  /** Mes da meta (YYYY-MM) e hoje: ritmo esperado ate hoje. */
  mesMeta: string;
  hoje: string;
  /** Inadimplencia atual do cobrador (12 meses): "quanto valeria". */
  inad?: Inadimplencia;
}> = ({ cobrador, equipeRef, mes, mesMeta, hoje, inad }) => {
  const meta = metasSugeridas(cobrador, equipeRef);
  const taxas = taxasDaEquipe(equipeRef);
  const recuperado = recuperadoTotal(cobrador);
  const pctMes = pctParcelasDoMes(cobrador);
  // Cor pelo ritmo: compara com o esperado ate hoje, nao com o mes todo.
  const fracao = fracaoDoMes(mesMeta, hoje);
  const esperadoHoje = meta.recuperacao * fracao;
  const sitRec = situacaoMeta(recuperado, esperadoHoje);
  const inadSeBater =
    inad && inad.venceu > 0
      ? inadimplenciaSeBater(
          inad.naoPago,
          inad.venceu,
          meta.recuperacao - recuperado,
        )
      : null;
  const sitMes = situacaoMeta(pctMes, meta.parcelasDoMesPct);
  const pctMeta =
    meta.recuperacao > 0.5 ? (recuperado / meta.recuperacao) * 100 : null;
  const escala = Math.max(100, Math.ceil((pctMeta ?? 0) / 10) * 10);

  return (
    <CardSimples
      icon={Target}
      titulo="Metas contra o atraso"
      tema="green"
      etiqueta={mes}
      numero={pctMeta === null ? "—" : formatarPct(pctMeta)}
      frase={
        pctMeta === null
          ? "sem atraso no começo do mês"
          : sitRec === "bateu"
            ? "da meta de recuperação · no ritmo"
            : "da meta de recuperação · abaixo do ritmo"
      }
      info={
        <>
          <strong>Sugestão</strong> de meta, só para o gestor (o cobrador não
          vê). <strong>Recuperação:</strong> o que ele recebeu de clientes que
          já estavam atrasados (3+ dias) no começo do mês. A meta é o que a
          equipe recuperou no mês passado de uma carteira com o atraso da dele,
          mais 20% — atraso antigo pesa menos que atraso recente. A{" "}
          <strong>cor</strong> compara com o esperado até hoje (o tracinho):
          no dia 5, um sexto da meta já está no ritmo.{" "}
          <strong>Parcelas do mês:</strong> das que venceram no mês, quanto foi
          pago; a meta é a média da equipe no mês passado.
        </>
      }
      extra={
        pctMeta !== null ? (
          <BarraReferencia
            pct={pctMeta}
            escala={escala}
            referencia={fracao < 1 ? fracao * 100 : 100}
            rotulo={fracao < 1 ? "esperado hoje" : "meta"}
            cor={COR_BARRA[sitRec]}
          />
        ) : undefined
      }
      colunas={4}
      pilulas={[
        {
          valor: fmtValorCurto(recuperado),
          rotulo: "recuperado",
          tom: TOM[sitRec],
          hint: fmtValor(recuperado),
        },
        {
          valor: fmtValorCurto(meta.recuperacao),
          rotulo: "meta de recuperação",
          tom: "gray",
          hint: `${fmtValor(meta.recuperacao)} (média da equipe na carteira dele: ${fmtValor(meta.recuperacaoEsperada)}, mais 20%)`,
        },
        {
          valor: pctMes === null ? "—" : formatarPct(pctMes),
          rotulo: "parcelas do mês pagas",
          tom: TOM[sitMes],
          hint: `${fmtValor(cobrador.pagoDoMes)} de ${fmtValor(cobrador.venceuNoMes)} que venceram no mês (até hoje)`,
        },
        {
          valor:
            meta.parcelasDoMesPct === null
              ? "—"
              : formatarPct(meta.parcelasDoMesPct),
          rotulo: "meta das parcelas do mês",
          tom: "gray",
          hint: "Média da equipe no mês passado",
        },
      ]}
      detalhes={[
        ...(fracao < 1
          ? [
              {
                label: "Esperado até hoje",
                value: fmtValor(esperadoHoje),
                hint: "Meta do mês proporcional aos dias que já passaram",
              },
            ]
          : []),
        ...(inad && inadSeBater !== null
          ? [
              {
                label: "Se bater a meta, inadimplência",
                value: `${formatarPct(inad.pct)} → ≈ ${formatarPct(inadSeBater)}`,
                hint: "Quanto a inadimplência dele (12 meses) cairia recuperando o que falta para a meta. Aproximado: atraso de mais de 1 ano não entra na conta dos 12 meses.",
              },
            ]
          : []),
        ...FAIXAS_ATRASO.map((f) => ({
          label: `Atraso de ${ROTULO_FAIXA_ATRASO[f]}`,
          value: `${fmtValor(cobrador.recuperadoPorFaixa[f])} de ${fmtValor(cobrador.atrasadoPorFaixa[f])}`,
          hint: `Recuperado de ${ROTULO_FAIXA_ATRASO[f]} de atraso no começo do mês. A equipe recuperou ${formatarPct(taxas[f] * 100)} dessa faixa no mês passado.`,
        })),
        ...(cobrador.acordoPago > 0.01
          ? [
              {
                label: "Parcelas de acordo pagas",
                value: fmtValor(cobrador.acordoPago),
                hint: "Contam como recuperado",
              },
            ]
          : []),
        {
          label: "Média da equipe (sem os 20%)",
          value: fmtValor(meta.recuperacaoEsperada),
          hint: "Quanto ele recuperaria recuperando como a média da equipe, na carteira dele",
        },
      ]}
    />
  );
};

export default CardMetasAtraso;
