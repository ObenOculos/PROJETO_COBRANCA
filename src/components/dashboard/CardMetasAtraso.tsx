import React from "react";
import { Target } from "lucide-react";
import { BarraReferencia, CardSimples, Pilula } from "./ResumoEmpresa";
import {
  FAIXAS_ATRASO,
  NumerosMetas,
  ROTULO_FAIXA_ATRASO,
  SituacaoMeta,
  metasSugeridas,
  pctParcelasDoMes,
  recuperadoTotal,
  situacaoMeta,
  taxasDaEquipe,
} from "../../filters/metasCobranca";
import { formatarPct } from "../../filters/inadimplenciaHistorico";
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
  /** Ex.: "dez/26". */
  mes: string;
}> = ({ cobrador, equipeRef, mes }) => {
  const meta = metasSugeridas(cobrador, equipeRef);
  const taxas = taxasDaEquipe(equipeRef);
  const recuperado = recuperadoTotal(cobrador);
  const pctMes = pctParcelasDoMes(cobrador);
  const sitRec = situacaoMeta(recuperado, meta.recuperacao);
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
          : "da meta de recuperação sugerida"
      }
      info={
        <>
          <strong>Sugestão</strong> de meta, só para o gestor (o cobrador não
          vê). <strong>Recuperação:</strong> o que ele recebeu de clientes que
          já estavam atrasados (3+ dias) no começo do mês. A meta é o que a
          equipe recuperou no mês passado de uma carteira com o atraso da dele,
          mais 20% — atraso antigo pesa menos que atraso recente.{" "}
          <strong>Parcelas do mês:</strong> das que venceram no mês, quanto foi
          pago; a meta é a média da equipe no mês passado.
        </>
      }
      extra={
        pctMeta !== null ? (
          <BarraReferencia
            pct={pctMeta}
            escala={escala}
            referencia={100}
            rotulo="meta"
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
