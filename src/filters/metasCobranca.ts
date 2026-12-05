// Metas contra a inadimplencia -- fonte unica (05/12, etapa 1).
//
// Os numeros brutos vem da RPC metas_cobranca_mes (migration
// 20261205000001): por cobrador e por mes, linhas de "faixa" com base e
// valor. Aqui ficam as contas que viram meta na tela -- cobrador (Minhas
// metas) e gestor (Por cobrador) usam estas funcoes, nunca a conta solta.
//
// As duas metas (a meta de recebido em R$ continua como esta):
//  1. Parcelas do mes: do que venceu no mes, quanto foi pago ate o fim do
//     mes. Meta sugerida = o % da equipe no mesmo mes.
//  2. Atrasados recuperados: quanto o cobrador recebeu de clientes que ja
//     estavam atrasados no inicio do mes. Meta sugerida = saldo dele em
//     cada faixa de atraso x taxa de recuperacao da equipe na faixa, mais
//     o desafio (padrao +20%). Carteira com atraso antigo (dificil) ganha
//     meta menor; atraso recente, maior.
// A REFERENCIA da equipe (taxas e % das parcelas do mes) vem do MES
// ANTERIOR, ja fechado: com o mes corrente a meta comecaria quase zero e
// cresceria ao longo do mes (achado 05/12). Use mesAnteriorDe().

/** Faixas da RPC. 1-4 = idade do atraso mais antigo do cliente no inicio
 * do mes. */
export const FAIXA_PARCELAS_DO_MES = 0;
export const FAIXAS_ATRASO = [1, 2, 3, 4] as const;
export const FAIXA_ACORDO = 5;
export const FAIXA_OUTROS = 6;

export type FaixaAtraso = (typeof FAIXAS_ATRASO)[number];

export const ROTULO_FAIXA_ATRASO: Record<FaixaAtraso, string> = {
  1: "3 a 30 dias",
  2: "31 a 90 dias",
  3: "91 dias a 1 ano",
  4: "mais de 1 ano",
};

/** Desafio padrao sobre o esperado (proposta de 05/12). */
export const DESAFIO_META_RECUPERACAO = 0.2;

/** Linha da RPC (collector_id null = equipe). */
export interface LinhaMetasCobranca {
  collector_id: string | null;
  faixa: number;
  base: number | string | null;
  valor: number | string | null;
}

export interface NumerosMetas {
  /** Meta 1: devido das parcelas que venceram no mes. */
  venceuNoMes: number;
  /** Meta 1: quanto delas foi pago ate o fim do mes (ou hoje). */
  pagoDoMes: number;
  /** Meta 2: saldo em atraso no inicio do mes, por faixa. */
  atrasadoPorFaixa: Record<FaixaAtraso, number>;
  /** Meta 2: recuperado no mes, por faixa. */
  recuperadoPorFaixa: Record<FaixaAtraso, number>;
  /** Parcelas de acordo pagas no mes (contam como recuperado). */
  acordoPago: number;
  /** Recebido que nao e recuperacao (cliente sem atraso, adiantado). */
  outrosRecebidos: number;
}

const zeroFaixas = (): Record<FaixaAtraso, number> => ({ 1: 0, 2: 0, 3: 0, 4: 0 });

const num = (v: number | string | null | undefined) => Number(v) || 0;

const ehFaixaAtraso = (f: number): f is FaixaAtraso =>
  (FAIXAS_ATRASO as readonly number[]).includes(f);

/** Mes anterior a `ym` (YYYY-MM), sem Date (sem fuso). */
export const mesAnteriorDe = (ym: string): string => {
  const [a, m] = ym.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
};

/** Junta as linhas de um cobrador (ou da equipe, com collectorId null). */
export const numerosDe = (
  linhas: LinhaMetasCobranca[],
  collectorId: string | null,
): NumerosMetas => {
  const n: NumerosMetas = {
    venceuNoMes: 0,
    pagoDoMes: 0,
    atrasadoPorFaixa: zeroFaixas(),
    recuperadoPorFaixa: zeroFaixas(),
    acordoPago: 0,
    outrosRecebidos: 0,
  };
  linhas
    .filter((l) => (l.collector_id ?? null) === collectorId)
    .forEach((l) => {
      const f = Number(l.faixa);
      if (f === FAIXA_PARCELAS_DO_MES) {
        n.venceuNoMes += num(l.base);
        n.pagoDoMes += num(l.valor);
      } else if (ehFaixaAtraso(f)) {
        n.atrasadoPorFaixa[f] += num(l.base);
        n.recuperadoPorFaixa[f] += num(l.valor);
      } else if (f === FAIXA_ACORDO) {
        n.acordoPago += num(l.valor);
      } else if (f === FAIXA_OUTROS) {
        n.outrosRecebidos += num(l.valor);
      }
    });
  return n;
};

/**
 * Quanto do mes `ym` ja passou em `hoje` (0-1): mes passado = 1, mes atual
 * = dia de hoje / dias do mes. A meta e do mes inteiro; a COR compara com o
 * esperado ate hoje (meta x fracao), como o ritmo da meta de recebido --
 * senao todo mundo fica vermelho no comeco do mes (usuario 05/12).
 */
export const fracaoDoMes = (ym: string, hoje: string): number => {
  const mesHoje = hoje.slice(0, 7);
  if (ym < mesHoje) return 1;
  if (ym > mesHoje) return 0;
  const [a, m] = ym.split("-").map(Number);
  const dias = new Date(a, m, 0).getDate();
  return Math.min(1, Number(hoje.slice(8, 10)) / dias);
};

/**
 * Inadimplencia (%) se o cobrador bater a meta de recuperacao: o que falta
 * recuperar sai do "nao pago". Aproximado (parte do atraso tem mais de 1
 * ano e nao esta na conta de 12 meses) -- por isso a tela mostra "≈".
 */
export const inadimplenciaSeBater = (
  naoPago: number,
  venceu: number,
  falta: number,
): number | null =>
  venceu > 0 ? (Math.max(0, naoPago - Math.max(0, falta)) / venceu) * 100 : null;

/** Tem algo para mostrar (carteira com atraso ou parcela no mes)? */
export const temMetasAtraso = (n: NumerosMetas): boolean =>
  n.venceuNoMes > 0.01 ||
  FAIXAS_ATRASO.some((f) => n.atrasadoPorFaixa[f] > 0.01);

/** % pago das parcelas do mes (null quando nada venceu). */
export const pctParcelasDoMes = (n: NumerosMetas): number | null =>
  n.venceuNoMes > 0.01 ? (n.pagoDoMes / n.venceuNoMes) * 100 : null;

/** Recuperado no mes: faixas de atraso + parcelas de acordo. */
export const recuperadoTotal = (n: NumerosMetas): number =>
  FAIXAS_ATRASO.reduce((s, f) => s + n.recuperadoPorFaixa[f], 0) + n.acordoPago;

/** Taxa de recuperacao da equipe por faixa (0-1). Acordo fica fora: nao
 * tem base por faixa. */
export const taxasDaEquipe = (equipe: NumerosMetas): Record<FaixaAtraso, number> => {
  const t = zeroFaixas();
  FAIXAS_ATRASO.forEach((f) => {
    const base = equipe.atrasadoPorFaixa[f];
    t[f] = base > 0.01 ? equipe.recuperadoPorFaixa[f] / base : 0;
  });
  return t;
};

/** Quanto se espera que o cobrador recupere, recuperando como a media da
 * equipe recupera, na carteira dele. */
export const recuperacaoEsperada = (
  cobrador: NumerosMetas,
  taxas: Record<FaixaAtraso, number>,
): number =>
  FAIXAS_ATRASO.reduce((s, f) => s + cobrador.atrasadoPorFaixa[f] * taxas[f], 0);

export interface MetasSugeridas {
  /** Meta 1 (%): o da equipe. null = equipe sem parcelas no mes. */
  parcelasDoMesPct: number | null;
  /** Meta 2 (R$): esperado x (1 + desafio), ou a media dele se maior. */
  recuperacao: number;
  /** Esperado sem desafio (referencia: 100% = media da equipe). */
  recuperacaoEsperada: number;
}

/**
 * Metas sugeridas de um cobrador. `equipe` = numeros da equipe no MES
 * ANTERIOR (referencia fixa); `cobrador` = o saldo dele no mes da meta.
 * `mediaPropria` (opcional) = o que ele
 * recuperou em media nos ultimos meses: quem ja recupera acima do esperado
 * nao recebe meta mais facil do que o proprio historico.
 */
export const metasSugeridas = (
  cobrador: NumerosMetas,
  equipe: NumerosMetas,
  desafio = DESAFIO_META_RECUPERACAO,
  mediaPropria?: number | null,
): MetasSugeridas => {
  const esperado = recuperacaoEsperada(cobrador, taxasDaEquipe(equipe));
  const comDesafio = esperado * (1 + desafio);
  return {
    parcelasDoMesPct: pctParcelasDoMes(equipe),
    recuperacao: Math.max(comDesafio, mediaPropria ?? 0),
    recuperacaoEsperada: esperado,
  };
};

export type SituacaoMeta = "bateu" | "perto" | "longe" | "sem_meta";

/** Bolinha da tela: bateu (>= 100%), perto (>= 70%), longe. Ajustar o corte
 * aqui se o gestor quiser outro. */
export const CORTE_META_PERTO = 0.7;

export const situacaoMeta = (
  realizado: number | null,
  meta: number | null,
): SituacaoMeta => {
  if (realizado == null || meta == null || meta <= 0) return "sem_meta";
  const r = realizado / meta;
  return r >= 1 ? "bateu" : r >= CORTE_META_PERTO ? "perto" : "longe";
};
