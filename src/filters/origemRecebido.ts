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
}

const round2 = (v: number) => Math.round(v * 100) / 100;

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

export interface SemEleCobrador {
  valor: number;
  clientes: number;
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
      linhas: [],
    };
    atual.valor = round2(atual.valor + semEle);
    atual.clientes++;
    atual.linhas.push({ ...l, semEle });
    mapa.set(l.cobradorId, atual);
  });
  mapa.forEach((c) => c.linhas.sort((a, b) => b.semEle - a.semEle));
  return mapa;
};
