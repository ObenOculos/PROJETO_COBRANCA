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
import { FAIXA_ACORDO, FAIXA_OUTROS, FAIXAS_ATRASO } from "./metasCobranca";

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
  /** Do baixado, quanto por faixa de atraso da PARCELA no dia do pagamento
   * (1-4; o resto do baseValor nao estava atrasado) -- faixa_parcela_no_dia,
   * migration 20261216000008. */
  baseFaixas: PorFaixa;
}

// ---------------------------------------------------------------------------
// Faixas de recebimento (expansao da tabela, 16/12). Mesmas faixas das Metas
// contra o atraso, mas o atraso e o do DIA DO PAGAMENTO (correcao 16/12: com
// o inicio do periodo, cliente que atrasou durante o mes e pagou depois da
// cobranca contava como "sem atraso" -- R$ 10,4 mil da Monalisa em nov/26).
// Atraso a partir de 1 dia (pedido do usuario, 16/12; a inadimplencia
// segue com 3); acordo a parte; o que passa do saldo em atraso
// do cliente conta como "nao estava atrasado".

/** Faixas na ordem da tela: atraso do mais novo ao mais antigo, acordo e,
 * por ultimo, "nao estava atrasado" (fica fora do "Passou por ele"). */
export const FAIXAS_RECEBIMENTO: readonly number[] = [
  ...FAIXAS_ATRASO,
  FAIXA_ACORDO,
  FAIXA_OUTROS,
];

/** Nomes da tela (16/12: o usuario pediu nomes faceis para o gestor). */
export const ROTULO_FAIXA_RECEBIMENTO: Record<number, string> = {
  1: "Atrasado de 1 a 30 dias",
  2: "Atrasado de 31 a 90 dias",
  3: "Atrasado de 91 dias a 1 ano",
  4: "Atrasado há mais de 1 ano",
  [FAIXA_ACORDO]: "Parcela de acordo",
  [FAIXA_OUTROS]: "Não estava atrasado quando pagou",
};

/** Nome curto para os botoes de filtro. */
export const ROTULO_CURTO_FAIXA: Record<number, string> = {
  1: "1 a 30 dias",
  2: "31 a 90 dias",
  3: "91 dias a 1 ano",
  4: "Mais de 1 ano",
  [FAIXA_ACORDO]: "Acordo",
  [FAIXA_OUTROS]: "Não estava atrasado",
};

/** Cor de cada faixa: "nao estava atrasado" neutro; atraso numa rampa de um
 * tom so, do mais novo (claro) ao mais antigo (escuro); acordo a parte. */
export const COR_FAIXA_RECEBIMENTO: Record<number, string> = {
  1: "bg-sky-300 dark:bg-sky-700",
  2: "bg-sky-500",
  3: "bg-sky-700 dark:bg-sky-400",
  4: "bg-sky-900 dark:bg-sky-200",
  [FAIXA_ACORDO]: "bg-violet-400",
  [FAIXA_OUTROS]: "bg-gray-300 dark:bg-gray-600",
};

/** Explicacao de cada faixa (passar o mouse). */
export const DICA_FAIXA_RECEBIMENTO: Record<number, string> = {
  1: "Quando pagou, o cliente tinha parcela vencida havia 1 a 30 dias. Atraso recente.",
  2: "Quando pagou, o cliente tinha parcela vencida havia 31 a 90 dias.",
  3: "Quando pagou, o cliente tinha parcela vencida havia 91 dias a 1 ano.",
  4: "Quando pagou, o cliente tinha parcela vencida havia mais de 1 ano. Dívida antiga, a mais difícil de recuperar.",
  [FAIXA_ACORDO]:
    "Parcela de um acordo de renegociação. Conta como cobrança de atraso.",
  [FAIXA_OUTROS]:
    "Quando pagou, o cliente não tinha nenhuma parcela atrasada (pagou em dia ou adiantado), ou pagou além do que devia em atraso. Ele pagaria de qualquer jeito, então não é cobrança: fica fora do %.",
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

/** Divide o "sem ele" do cliente pela faixa. O baixado ja vem por faixa da
 * parcela no dia do pagamento; o que foi registrado no app ou atribuido abate
 * primeiro o atraso mais antigo (a ordem em que o app aplica o pagamento), e
 * o que sobra em cada faixa e o "sem ele". */
export const semEleFaixas = (
  l: LojaSemCobradorLinha,
  semEle: number,
): PorFaixa => {
  const f: PorFaixa = {};
  if (semEle <= 0) return f;
  const atrasadoBase = FAIXAS_ATRASO.reduce(
    (s, k) => s + (l.baseFaixas[k] ?? 0),
    0,
  );
  const partes: [number, number][] = [
    ...[...FAIXAS_ATRASO]
      .reverse()
      .map((k): [number, number] => [k, l.baseFaixas[k] ?? 0]),
    [FAIXA_OUTROS, Math.max(l.baseValor - atrasadoBase, 0)],
  ];
  let abater = Math.max(l.appValor + l.atribuidoValor, 0);
  let falta = semEle;
  partes.forEach(([faixa, valor]) => {
    const abatido = Math.min(valor, abater);
    abater -= abatido;
    const resto = Math.min(valor - abatido, falta);
    falta -= resto;
    somarFaixa(f, faixa, resto);
  });
  // Arredondamento: o que faltar fica em "nao estava atrasado".
  somarFaixa(f, FAIXA_OUTROS, falta);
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
