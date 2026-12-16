// Item 145: "De onde veio o recebido" por cobrador (Painel Geral > Por
// cobrador). Fonte unica do "a loja recebeu sem ele": o que o ERP baixou no
// periodo de clientes que eram da carteira do cobrador no inicio do dia do
// pagamento, e que ninguem registrou no app nem foi atribuido a ele.
//
// Os dados vem da RPC recebido_loja_por_cobrador (migration
// 20261216000005), uma linha por cobrador x cliente. A comparacao e por
// cliente e valor, na mesma regra da Conferencia de recebimentos
// (classificarConferencia): diferenca ate R$ 1 confere; se na janela de 45
// dias antes/depois base e registro batem, e so data (registro num mes, baixa
// no outro) e nao conta.

import { classificarConferencia } from "./conferenciaRecebimentos";
import {
  FAIXA_ACORDO,
  FAIXA_OUTROS,
  FAIXAS_ATRASO,
  ROTULO_FAIXA_ATRASO,
} from "./metasCobranca";

const round2 = (v: number) => Math.round(v * 100) / 100;

export interface LojaSemCobradorLinha {
  cobradorId: string;
  documento: string;
  cliente: string;
  lojas: string;
  /** Baixado no ERP no periodo (parcelas do tempo em que era dele). */
  baseValor: number;
  baseParcelas: number;
  /** Desse, parcelas que ainda nao tinham vencido no dia do pagamento. */
  baseEmDia: number;
  ultimaBaixa: string;
  /** Registrado no app no periodo, por qualquer cobrador (pagamentos +
   * parcelas de acordo), so o principal. */
  appValor: number;
  /** Pago na loja atribuido (vigente) no periodo, a qualquer cobrador. */
  atribuidoValor: number;
  /** Totais da janela de 45 dias (para o "so data"). */
  baseJanela: number;
  appJanela: number;
  /** Faixa de atraso do cliente no inicio do periodo (1-4; 6 = sem
   * atraso) e o saldo em atraso que ele tinha -- regra das metas
   * (atraso_clientes_em, migration 20261216000007). */
  faixaInicio: number;
  atrasadoInicio: number;
}

// ---------------------------------------------------------------------------
// Faixas de recebimento (expansao da tabela, 16/12). Mesmas faixas e regra
// das Metas contra o atraso: atraso do cliente no INICIO do periodo; acordo
// a parte; o que passa do saldo em atraso conta como "sem atraso no inicio".

/** Faixas na ordem da tela: atraso do mais novo ao mais antigo, acordo e,
 * por ultimo, em dia (fica fora do "Passou por ele"). */
export const FAIXAS_RECEBIMENTO: readonly number[] = [
  ...FAIXAS_ATRASO,
  FAIXA_ACORDO,
  FAIXA_OUTROS,
];

export const ROTULO_FAIXA_RECEBIMENTO: Record<number, string> = {
  ...ROTULO_FAIXA_ATRASO,
  [FAIXA_ACORDO]: "Acordo",
  [FAIXA_OUTROS]: "Sem atraso no início do período",
};

/** Valor por faixa (chave = numero da faixa). */
export type PorFaixa = Record<number, number>;

/** Dinheiro de cliente atrasado (faixas 1-4 e acordo): a base do "Passou
 * por ele" (decisao do usuario, 16/12 -- em dia nao e trabalho de cobranca). */
export const somaAtrasado = (f: PorFaixa | undefined): number =>
  f ? [...FAIXAS_ATRASO, FAIXA_ACORDO].reduce((s, k) => s + (f[k] ?? 0), 0) : 0;

const somarFaixa = (f: PorFaixa, faixa: number, v: number) => {
  if (v <= 0) return;
  f[faixa] = round2((f[faixa] ?? 0) + v);
};

/** Quanto deste cliente a loja recebeu sem o cobrador (0 se o registro no app
 * ou a atribuicao cobrem a baixa). */
export const semEleDoCliente = (l: LojaSemCobradorLinha): number => {
  const registrado = l.appValor + l.atribuidoValor;
  const situacao = classificarConferencia(l.baseValor, registrado, {
    baseJanela: l.baseJanela,
    appJanela: l.appJanela,
  });
  if (situacao !== "sem_registro_app" && situacao !== "base_maior") return 0;
  return round2(Math.max(l.baseValor - registrado, 0));
};

/** Divide o "sem ele" do cliente pela faixa: o saldo em atraso que ele
 * tinha no inicio do periodo, descontado o que foi registrado no app ou
 * atribuido (que abate o atraso primeiro), fica na faixa dele; o resto e em
 * dia/adiantado. Mesma ideia do teto das metas. */
export const semEleFaixas = (
  l: LojaSemCobradorLinha,
  semEle: number,
): PorFaixa => {
  const f: PorFaixa = {};
  const ehAtraso = (FAIXAS_ATRASO as readonly number[]).includes(l.faixaInicio);
  const restoAtraso = ehAtraso
    ? Math.max(l.atrasadoInicio - l.appValor - l.atribuidoValor, 0)
    : 0;
  const atrasado = Math.min(semEle, restoAtraso);
  somarFaixa(f, l.faixaInicio, atrasado);
  somarFaixa(f, FAIXA_OUTROS, semEle - atrasado);
  return f;
};

export interface SemEleCobrador {
  valor: number;
  clientes: number;
  porFaixa: PorFaixa;
  /** Clientes com o valor sem ele, maior primeiro (lista da etapa 3). */
  linhas: (LojaSemCobradorLinha & { semEle: number })[];
}

export const semElePorCobrador = (
  linhas: LojaSemCobradorLinha[],
): Map<string, SemEleCobrador> => {
  const mapa = new Map<string, SemEleCobrador>();
  linhas.forEach((l) => {
    const semEle = semEleDoCliente(l);
    if (semEle <= 0) return;
    const atual = mapa.get(l.cobradorId) ?? {
      valor: 0,
      clientes: 0,
      porFaixa: {},
      linhas: [],
    };
    atual.valor = round2(atual.valor + semEle);
    Object.entries(semEleFaixas(l, semEle)).forEach(([k, v]) =>
      somarFaixa(atual.porFaixa, Number(k), v),
    );
    atual.clientes++;
    atual.linhas.push({ ...l, semEle });
    mapa.set(l.cobradorId, atual);
  });
  mapa.forEach((c) => c.linhas.sort((a, b) => b.semEle - a.semEle));
  return mapa;
};

/** Linhas da RPC recebido_faixas_por_cobrador -> faixas por cobrador. */
export const contaPorFaixa = (
  linhas: { cobradorId: string; faixa: number; valor: number }[],
): Map<string, PorFaixa> => {
  const mapa = new Map<string, PorFaixa>();
  linhas.forEach((l) => {
    const f = mapa.get(l.cobradorId) ?? {};
    f[l.faixa] = round2((f[l.faixa] ?? 0) + l.valor);
    mapa.set(l.cobradorId, f);
  });
  return mapa;
};
