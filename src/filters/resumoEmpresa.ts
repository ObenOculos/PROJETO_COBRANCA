// Resumo da Empresa (reuniao com o gestor, 25/11): a base INTEIRA de clientes,
// nao so a dos cobradores -- inclusive quem esta sem cobrador e quem ja
// quitou. Fonte unica dos numeros do painel "Empresa" do Resumo.
//
// Cada cliente cai em UMA situacao (somam o total):
//   em atraso  -> tem saldo vencido (vencido x a vencer de clientBalanceSplit,
//                 que ja segue o acordo ativo)
//   em dia     -> tem saldo, nada vencido (so a vencer)
//   quitado    -> sem saldo
// e o em atraso se divide em: sem cobrador / com cobrador e com agendamento /
// com cobrador e sem agendamento (este e o que pede acao urgente).
//
// Previsao = o que DEVERIA entrar no periodo (reuniao 30/11, refeito 01/12):
// as parcelas da base recortada (no cobrador, a carteira dele -- a faixa ja
// decide quais titulos sao dele) com VENCIMENTO dentro do filtro, passado ou
// futuro. Divide em ja pago x falta (vencido x a vencer). Cliente com acordo
// ativo entra pelas parcelas do acordo em aberto, nunca pelo titulo original.
// Antes era "de hoje ate o fim do periodo" e somava o vencido de quem tinha
// agendamento -- com periodo passado o card ficava vazio.
//
// Recebido no periodo tem DUAS fontes (reuniao 25/11, "deixar claro"):
//   baixa no ERP  -> valor_recebido pela data de cada entrada (recebidoNoPeriodo) no
//                    periodo (mesma regra da Conferencia de recebimentos)
//   cobrador      -> o que ele registrou no app (sale_payments)
// Nao se somam: o pagamento registrado pelo cobrador tambem baixa no ERP. Por
// isso o painel mostra a baixa do ERP SEM registro do cobrador a parte
// (cliente que pagou direto na loja/banco).

import { ScheduledVisit, Collection, SaleGroup } from "../types";
import {
  AcordoAtivoOverdueMap,
  clientBalanceSplit,
  hasInstallmentBalance,
  pagamentosDaParcela,
  parcelaNoPeriodo,
  recebidoNoPeriodo,
  tituloForaDeAcordo,
  valorEmCheque,
  valorPerda,
} from "./clientStatus";
import {
  inadimplenciaFotoEm,
  Inadimplencia,
  safraDe,
  Safra,
  periodoAnterior,
  recuperacaoDe,
  Recuperacao,
} from "./inadimplencia";
import { toYYYYMMDD } from "./dates";
import { addDiasStr } from "./periodo";
import { criarCalculoAtraso } from "../utils/formatters";
import { isVisitOpen } from "../config/visitStatus";

export interface ResumoEmpresa {
  /** Dia de referencia da conta (YYYY-MM-DD), para os rotulos de periodo. */
  hoje: string;
  clientes: {
    total: number;
    emDia: number;
    quitados: number;
    emAtraso: number;
    semCobrador: number;
    comAgendamento: number;
    /** Dos com agendamento (03/12): todos os agendamentos abertos ja
     * passaram da data -- "agendado", mas atrasado. Esta DENTRO de
     * comAgendamento. */
    comAgendamentoAtrasado: number;
    semAgendamento: number;
    /** Dos sem agendamento, quantos foram acionados no periodo (ligacao,
     * WhatsApp, visita). null = acionamentos ainda carregando/indisponiveis. */
    semAgendamentoAcionados: number | null;
    /** Clientes da base acionados no periodo (qualquer situacao); null =
     * carregando. */
    acionados: number | null;
    /** Clientes que pagaram no periodo (registro do cobrador OU baixa no
     * ERP) e, deles, os que so tem baixa no ERP. */
    pagaram: number;
    pagaramSoErp: number;
  };
  carteira: {
    vencido: number;
    aVencer: number;
    /** Saldo (vencido + a vencer) de clientes sem cobrador. */
    foraDaCobranca: number;
    /** Recorte do periodo (vencimento dentro dele), por parcela. */
    vencidoPeriodo: number;
    aVencerPeriodo: number;
  };
  recebido: {
    /** Baixado no ERP no periodo (todas as parcelas da base recortada). */
    erp: number;
    /** Desse, de clientes sem registro do cobrador no periodo. */
    soErp: number;
    /** Registrado pelos cobradores no app (pagamentos, atribuicoes, acordo)
     * de clientes desta base. Nao somar com o erp: o mesmo dinheiro tambem
     * baixa no ERP. */
    cobrador: number;
  };
  /** NUMERO OFICIAL (26/11, etapa 1): foto de 12 meses no ultimo dia do
   * periodo (o "Ate", no maximo hoje) -- inadimplenciaFotoEm. */
  inadimplencia: Inadimplencia;
  /** Dia da foto (YYYY-MM-DD). */
  inadimplenciaDia: string;
  /** % da foto no fim do mes anterior ao dia (referencia na barra). */
  inadimplenciaAnteriorPct: number | null;
  /** Safra de 30 dias do periodo (etapa 2): compara periodos. */
  safra: Safra;
  /** Recuperacao do periodo (filters/inadimplencia, recuperacaoDe); null =
   * periodo ainda nao comecou. */
  recuperacao: Recuperacao | null;
  /** % do periodo anterior de mesmo tamanho (referencia na barra). */
  recuperacaoAnteriorPct: number | null;
  previsao: {
    /** Janela = o filtro (vencimento entre de e ate). */
    de: string;
    ate: string;
    /** Deveria entrar: valor das parcelas que vencem na janela (sem o
     * desconto negociado) + parcelas de acordo em aberto. */
    total: number;
    /** Dessas parcelas, quanto ja foi pago (qualquer origem). */
    pago: number;
    /** Ainda em aberto, ja vencido / ainda a vencer. */
    faltaVencido: number;
    faltaAVencer: number;
    /** Baixado como perda no Caixa Geral (nao e dinheiro; item 102). */
    perda: number;
    /** Cheque pre-datado a compensar (item 139): pago em cheque, o dinheiro
     * entra na data dele. */
    emCheque: number;
    clientes: number;
    /** Parte do total que vem de parcelas de acordo (em aberto). */
    acordo: number;
    acordoClientes: number;
  };
}

const saldoParcela = (c: Collection) =>
  (c.valor_original || 0) - (c.valor_recebido || 0) - (c.desconto || 0);

/** Titulos do recorte de lojas e os mesmos titulos agrupados por cliente. */
export const recorteDaBase = (
  collections: Collection[],
  lojasExcluidas: Set<string>,
) => {
  const titulos =
    lojasExcluidas.size > 0
      ? collections.filter((c) => !lojasExcluidas.has(c.nome_da_loja ?? ""))
      : collections;
  const porCliente = new Map<string, Collection[]>();
  titulos.forEach((c) => {
    if (!c.documento) return;
    const lista = porCliente.get(c.documento);
    if (lista) lista.push(c);
    else porCliente.set(c.documento, [c]);
  });
  return { titulos, porCliente };
};

/**
 * "Vencido em aberto" de hoje: o mesmo r.carteira.vencido do painel Empresa
 * (clientBalanceSplit por cliente, ja seguindo o acordo ativo). A aba
 * Inadimplencia usa este numero no card (16/12) -- antes somava as faixas de
 * atraso dos titulos originais a partir de 3 dias e dava outro valor com o
 * mesmo nome.
 */
export const vencidoEmAbertoHoje = ({
  collections,
  acordoAtivoParcelas,
  lojasExcluidas = new Set<string>(),
}: {
  collections: Collection[];
  acordoAtivoParcelas: AcordoAtivoOverdueMap;
  lojasExcluidas?: Set<string>;
}): number => {
  const atrasoDias = criarCalculoAtraso();
  const { porCliente } = recorteDaBase(collections, lojasExcluidas);
  let vencido = 0;
  porCliente.forEach((lista, documento) => {
    const split = clientBalanceSplit(
      { document: documento, sales: [{ installments: lista } as SaleGroup] },
      acordoAtivoParcelas,
      atrasoDias,
    );
    if (split.vencido > 0.01) vencido += split.vencido;
  });
  return vencido;
};

export const resumoEmpresa = ({
  collections,
  scheduledVisits,
  acordoAtivoParcelas,
  dateFrom,
  dateTo,
  today,
  lojasExcluidas = new Set<string>(),
  acionados = null,
  registradosCobrador = new Set<string>(),
  registradoPorCliente = new Map<string, number>(),
}: {
  collections: Collection[];
  scheduledVisits: ScheduledVisit[];
  acordoAtivoParcelas: AcordoAtivoOverdueMap;
  dateFrom: string;
  dateTo: string;
  today: string;
  /** Lojas fora do recorte (nome_da_loja da parcela); vazio = todas. */
  lojasExcluidas?: Set<string>;
  /** Clientes acionados no periodo; null = carregando. */
  acionados?: Set<string> | null;
  /** Clientes com pagamento registrado pelo cobrador no periodo. */
  registradosCobrador?: Set<string>;
  /** Valor registrado pelos cobradores no periodo, por cliente (documento):
   * assim o "pelos cobradores" segue o recorte de loja. */
  registradoPorCliente?: Map<string, number>;
}): ResumoEmpresa => {
  const atrasoDias = criarCalculoAtraso();
  const { titulos, porCliente } = recorteDaBase(collections, lojasExcluidas);

  // Agendamento aberto (inclui o que ja passou da data sem registro: o
  // cliente esta agendado, so que atrasado -- isso aparece por cobrador).
  const agendadoAberto = new Set<string>();
  // Data do proximo agendamento aberto de cada cliente (para a previsao).
  const proximoAgendamento = new Map<string, string>();
  scheduledVisits.forEach((v) => {
    if (!v.clientDocument || !isVisitOpen(v)) return;
    agendadoAberto.add(v.clientDocument);
    const d = v.scheduledDate;
    if (!d || d < today) return;
    const atual = proximoAgendamento.get(v.clientDocument);
    if (!atual || d < atual) proximoAgendamento.set(v.clientDocument, d);
  });

  // Inadimplencia (26/11, etapa 1): a foto de 12 meses no ultimo dia do
  // periodo -- o mesmo numero do grafico da aba Inadimplencia; referencia =
  // foto do fim do mes anterior. Recuperacao: a do periodo; referencia =
  // periodo anterior de mesmo tamanho.
  const diaFoto = dateTo && dateTo < today ? dateTo : today;
  const inadFoto = inadimplenciaFotoEm(titulos, diaFoto);
  const inadAnterior = inadimplenciaFotoEm(
    titulos,
    addDiasStr(`${diaFoto.slice(0, 7)}-01`, -1),
  );
  const recuperacao = recuperacaoDe(titulos, dateFrom, dateTo, today);
  let recuperacaoAnteriorPct: number | null = null;
  if (recuperacao) {
    const ant = periodoAnterior(recuperacao.de, recuperacao.ate);
    const r0 = recuperacaoDe(titulos, ant.de, ant.ate, today);
    recuperacaoAnteriorPct = r0 && r0.base > 0.01 ? r0.pct : null;
  }

  const prevDe = dateFrom || "0000-01-01";
  const prevAte = dateTo || "9999-12-31";
  const naJanela = (d: string | null | undefined) =>
    !!d && d >= prevDe && d <= prevAte;

  const r: ResumoEmpresa = {
    hoje: today,
    clientes: {
      total: 0,
      emDia: 0,
      quitados: 0,
      emAtraso: 0,
      semCobrador: 0,
      comAgendamento: 0,
      comAgendamentoAtrasado: 0,
      semAgendamento: 0,
      semAgendamentoAcionados: acionados ? 0 : null,
      acionados: acionados ? 0 : null,
      pagaram: 0,
      pagaramSoErp: 0,
    },
    carteira: {
      vencido: 0,
      aVencer: 0,
      foraDaCobranca: 0,
      vencidoPeriodo: 0,
      aVencerPeriodo: 0,
    },
    recebido: { erp: 0, soErp: 0, cobrador: 0 },
    inadimplencia: inadFoto,
    inadimplenciaDia: diaFoto,
    inadimplenciaAnteriorPct:
      inadAnterior.venceu > 0 ? inadAnterior.pct : null,
    safra: safraDe(titulos, dateFrom, dateTo, today),
    recuperacao,
    recuperacaoAnteriorPct,
    previsao: {
      de: prevDe,
      ate: prevAte,
      total: 0,
      pago: 0,
      faltaVencido: 0,
      faltaAVencer: 0,
      perda: 0,
      emCheque: 0,
      clientes: 0,
      acordo: 0,
      acordoClientes: 0,
    },
  };

  porCliente.forEach((lista, documento) => {
    const split = clientBalanceSplit(
      { document: documento, sales: [{ installments: lista } as SaleGroup] },
      acordoAtivoParcelas,
      atrasoDias,
    );
    const vencido = split.vencido > 0.01 ? split.vencido : 0;
    const aVencer = split.aVencer > 0.01 ? split.aVencer : 0;
    const comCobrador = lista.some(
      (c) => !!c.user_id && hasInstallmentBalance(c),
    );

    r.clientes.total++;
    if (acionados?.has(documento)) {
      r.clientes.acionados = (r.clientes.acionados ?? 0) + 1;
    }
    r.recebido.cobrador += registradoPorCliente.get(documento) ?? 0;
    if (vencido > 0) {
      r.clientes.emAtraso++;
      if (!comCobrador) r.clientes.semCobrador++;
      else if (agendadoAberto.has(documento)) {
        r.clientes.comAgendamento++;
        if (!proximoAgendamento.has(documento))
          r.clientes.comAgendamentoAtrasado++;
      }
      else {
        r.clientes.semAgendamento++;
        if (acionados?.has(documento)) {
          r.clientes.semAgendamentoAcionados =
            (r.clientes.semAgendamentoAcionados ?? 0) + 1;
        }
      }
    } else if (aVencer > 0) {
      r.clientes.emDia++;
    } else {
      r.clientes.quitados++;
    }

    r.carteira.vencido += vencido;
    r.carteira.aVencer += aVencer;
    if (!comCobrador) r.carteira.foraDaCobranca += vencido + aVencer;

    // Recorte do periodo (mesma regra do card Valores da Atribuicao) e
    // recebido no periodo pela baixa do ERP.
    let baixaErp = 0;
    lista.forEach((c) => {
      const parcela = parcelaNoPeriodo(c, dateFrom, dateTo);
      if (parcela?.noPeriodo) {
        if (parcela.vencida) r.carteira.vencidoPeriodo += parcela.saldo;
        else r.carteira.aVencerPeriodo += parcela.saldo;
      }
      baixaErp += recebidoNoPeriodo(c, dateFrom, dateTo);
    });
    const registrou = registradosCobrador.has(documento);
    if (baixaErp > 0) {
      r.recebido.erp += baixaErp;
      if (!registrou) {
        r.recebido.soErp += baixaErp;
        r.clientes.pagaramSoErp++;
      }
    }
    if (baixaErp > 0 || registrou) r.clientes.pagaram++;

    const p = r.previsao;
    const acordo = acordoAtivoParcelas.get(documento);
    let contouAcordo = false;
    if (acordo) {
      let soma = 0;
      acordo.forEach((pa) => {
        const venc = toYYYYMMDD(pa.dataVencimento);
        if (pa.saldo > 0.01 && naJanela(venc)) {
          soma += pa.saldo;
          if (venc && venc < today) p.faltaVencido += pa.saldo;
          else p.faltaAVencer += pa.saldo;
        }
      });
      if (soma > 0) {
        p.total += soma;
        p.acordo += soma;
        p.acordoClientes++;
        p.clientes++;
        contouAcordo = true;
      }
    }
    // Com acordo ativo seguem so os titulos fora dele (17/12, acordo por
    // venda); os do acordo ja entraram pelas parcelas acima.
    let tem = false;
    lista.forEach((c) => {
      if (acordo && !tituloForaDeAcordo(acordoAtivoParcelas, c)) return;
      const venc = toYYYYMMDD(c.data_vencimento);
      if (!naJanela(venc)) return;
      const perda = valorPerda(c);
      const emCheque = valorEmCheque(c);
      // Desconto negociado sai do devido; a perda (dentro do desconto) nao:
      // era para receber e nao entrou. Cheque a compensar tambem fica.
      const devido =
        (c.valor_original || 0) - (c.desconto || 0) + perda + emCheque;
      if (devido <= 0.01) return;
      tem = true;
      p.total += devido;
      p.pago += Math.max(c.valor_recebido || 0, 0);
      p.perda += perda;
      p.emCheque += emCheque;
      const saldo = hasInstallmentBalance(c) ? saldoParcela(c) : 0;
      if (saldo > 0) {
        if (venc && venc < today) p.faltaVencido += saldo;
        else p.faltaAVencer += saldo;
      }
    });
    if (tem && !contouAcordo) p.clientes++;
  });

  return r;
};

/** Resumo de cada loja (aba Por loja do Resumo Geral): a MESMA conta da
 * empresa, so com os titulos da loja. Agrupa a base numa passada so (sem
 * filtrar a base inteira uma vez por loja). Valores das lojas somam o da
 * empresa; contagem de clientes nao: quem comprou em mais de uma loja conta
 * em cada uma (~3% da base em 25/11). */
export const resumoPorLoja = (
  args: Omit<Parameters<typeof resumoEmpresa>[0], "lojasExcluidas">,
): Map<string, ResumoEmpresa> => {
  const porLoja = new Map<string, Collection[]>();
  args.collections.forEach((c) => {
    const loja = c.nome_da_loja;
    if (!loja || !loja.trim()) return;
    const lista = porLoja.get(loja);
    if (lista) lista.push(c);
    else porLoja.set(loja, [c]);
  });
  const out = new Map<string, ResumoEmpresa>();
  porLoja.forEach((titulos, loja) =>
    out.set(loja, resumoEmpresa({ ...args, collections: titulos })),
  );
  return out;
};

/** Lojas presentes na base (para o filtro do painel), em ordem alfabetica. */
export const lojasDaBase = (collections: Collection[]): string[] =>
  Array.from(
    new Set(
      collections
        .map((c) => c.nome_da_loja)
        .filter((l): l is string => !!l && !!l.trim()),
    ),
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));

/** De onde veio o recebido do cobrador (01/12): o que ele mesmo lancou no
 * app, o pago na loja atribuido a ele e as parcelas de acordo dele. Somam o
 * "recebido" do card. `qtd` = pagamentos (estorno nao conta). */
export interface RecebidoOrigem {
  direto: number;
  naLoja: number;
  acordo: number;
  qtd: number;
}

export const origemVazia = (): RecebidoOrigem => ({
  direto: 0,
  naLoja: 0,
  acordo: 0,
  qtd: 0,
});

/** Uma linha da lista de clientes do card Recebido (22/12). */
export interface ClienteRecebido {
  documento: string;
  cliente: string;
  /** Busca da lista; vazios quando a origem nao traz (usa o cadastro). */
  razaoSocial?: string;
  codigo?: string;
  lojas: string[];
  /** user_id das parcelas do cliente (carteira de hoje). */
  cobradores: string[];
  /** Entrou no periodo (mesma conta do numero do card). */
  recebido: number;
  /** Juros e multa pagos, fora do `recebido` (so no Contas a receber). */
  juros?: number;
  /** Dias (YYYY-MM-DD) em que entrou algo no periodo, em ordem. */
  dias: string[];
  pagou: boolean;
  acionado: boolean;
  /** De onde veio (so na lista do cobrador): "ele mesmo", "acordo"... */
  origens?: OrigemLancamento[];
  /** Cada pagamento que soma o `recebido`: filtrar por loja, origem ou
   * cobrador conta so a parte escolhida. Vazio = sem baixa no periodo. */
  partes: ParteRecebida[];
  /** Algum cobrador registrou recebimento no app no periodo (so na lista da
   * empresa/loja; a do cobrador usa `origens`). */
  registrado?: boolean;
}

export type OrigemLancamento =
  | "ele mesmo"
  | "acordo"
  | "pago na loja"
  // Contas a receber, coluna "A Receber" (item 167).
  | "vencido"
  | "a vencer";

export interface ParteRecebida {
  dia: string;
  valor: number;
  juros?: number;
  loja: string;
  /** So na lista do cobrador. */
  origem?: OrigemLancamento;
  collectorId?: string;
}

/** Recorte da lista de clientes do recebido (vazio = todos). */
export interface FiltroClientesRecebido {
  lojasFora: Set<string>;
  /** Na lista da empresa vale o cobrador da carteira; "" = sem cobrador. */
  cobradoresFora: Set<string>;
  origem: OrigemLancamento | null;
  registrado: boolean | null;
}

/** Aplica o filtro na lista INTEIRA (antes de paginar) e refaz valor, dias,
 * lojas e origens de cada cliente so com os pagamentos que passaram. */
export const filtrarClientesRecebido = (
  linhas: ClienteRecebido[],
  { lojasFora, cobradoresFora, origem, registrado }: FiltroClientesRecebido,
): ClienteRecebido[] => {
  const unicos = <T>(l: T[]): T[] => [...new Set(l)];
  const cobradorPassa = (ids: string[]) =>
    cobradoresFora.size === 0 ||
    (ids.length > 0 ? ids : [""]).some((id) => !cobradoresFora.has(id));
  return linhas.flatMap((c) => {
    if (registrado !== null && !!c.registrado !== registrado) return [];
    // Sem pagamento no periodo (acionado ou "sem baixa"): vale o cliente.
    if (c.partes.length === 0) {
      const passa =
        !origem &&
        (lojasFora.size === 0 || c.lojas.some((l) => !lojasFora.has(l))) &&
        cobradorPassa(c.cobradores);
      return passa ? [c] : [];
    }
    const porParte = c.partes.some((p) => p.collectorId);
    if (!porParte && !cobradorPassa(c.cobradores)) return [];
    const partes = c.partes.filter(
      (p) =>
        !lojasFora.has(p.loja) &&
        (!origem || p.origem === origem) &&
        (!porParte || cobradorPassa(p.collectorId ? [p.collectorId] : [])),
    );
    if (partes.length === c.partes.length) return [c];
    const recebido = partes.reduce((t, p) => t + p.valor, 0);
    const juros = partes.reduce((t, p) => t + (p.juros ?? 0), 0);
    if (Math.abs(recebido) <= 0.005 && juros <= 0.005) return [];
    return [
      {
        ...c,
        partes,
        recebido,
        juros: c.juros === undefined ? undefined : juros,
        dias: unicos(partes.map((p) => p.dia)).sort(),
        lojas: unicos(partes.map((p) => p.loja)).filter((l) => !!l),
        cobradores: porParte
          ? unicos(partes.flatMap((p) => p.collectorId ?? []))
          : c.cobradores,
        origens: c.origens
          ? unicos(partes.flatMap((p) => p.origem ?? []))
          : undefined,
      },
    ];
  });
};

/** Um lancamento que conta no recebido do cobrador. */
export interface LancamentoCobrador {
  documento: string;
  collectorId: string;
  dia: string;
  valor: number;
  /** Juros e multa, fora do `valor` (item 171). */
  juros?: number;
  loja: string;
  /** Vazio = lista sem a coluna de origem (Contas a receber). */
  origem?: OrigemLancamento;
  nome?: string;
  razaoSocial?: string;
  codigo?: string;
}

/** Clientes do recebido de cobrador(es): agrupa os MESMOS lancamentos que
 * somam o "Recebido" do card dele (estorno entra negativo). */
export const clientesDosLancamentos = (
  lancamentos: LancamentoCobrador[],
  nomePorDocumento: Map<string, string>,
): ClienteRecebido[] => {
  const mapa = new Map<string, LancamentoCobrador[]>();
  lancamentos.forEach((l) => {
    const lista = mapa.get(l.documento);
    if (lista) lista.push(l);
    else mapa.set(l.documento, [l]);
  });
  const unicos = <T>(l: T[]): T[] => [...new Set(l)];
  return [...mapa]
    .map(([documento, ls]) => ({
      documento,
      cliente:
        nomePorDocumento.get(documento) ??
        ls.find((l) => l.nome)?.nome ??
        (documento || "Cliente não identificado"),
      razaoSocial: ls.find((l) => l.razaoSocial)?.razaoSocial,
      codigo: ls.find((l) => l.codigo)?.codigo,
      lojas: unicos(ls.map((l) => l.loja)),
      cobradores: unicos(ls.map((l) => l.collectorId)),
      recebido: ls.reduce((s, l) => s + l.valor, 0),
      juros: ls.some((l) => l.juros !== undefined)
        ? ls.reduce((s, l) => s + (l.juros ?? 0), 0)
        : undefined,
      dias: unicos(ls.map((l) => l.dia)).sort(),
      pagou: true,
      acionado: false,
      origens: ls.some((l) => l.origem)
        ? unicos(ls.flatMap((l) => l.origem ?? []))
        : undefined,
      partes: ls.map(({ dia, valor, juros, loja, origem, collectorId }) => ({
        dia,
        valor,
        juros,
        loja,
        origem,
        collectorId,
      })),
    }))
    .filter((c) => Math.abs(c.recebido) > 0.005 || (c.juros ?? 0) > 0.005)
    .sort(
      (a, b) =>
        b.recebido - a.recebido || a.cliente.localeCompare(b.cliente, "pt-BR"),
    );
};

/** Quem pagou e quem foi acionado no periodo: as MESMAS regras de
 * `clientes.pagaram` e `clientes.acionados`, para a lista bater com o card. */
export const clientesDoRecebido = ({
  collections,
  lojasExcluidas,
  dateFrom,
  dateTo,
  acionados,
  registradosCobrador,
}: {
  collections: Collection[];
  lojasExcluidas: Set<string>;
  dateFrom: string;
  dateTo: string;
  acionados: Set<string> | null;
  registradosCobrador: Set<string>;
}): ClienteRecebido[] => {
  const linhas: ClienteRecebido[] = [];
  recorteDaBase(collections, lojasExcluidas).porCliente.forEach(
    (lista, documento) => {
      let recebido = 0;
      const lojasPagas = new Set<string>();
      const dias = new Set<string>();
      const partes: ParteRecebida[] = [];
      lista.forEach((c) => {
        const v = recebidoNoPeriodo(c, dateFrom, dateTo);
        if (v <= 0) return;
        recebido += v;
        pagamentosDaParcela(c).forEach((p) => {
          if (p.data < dateFrom || p.data > dateTo) return;
          dias.add(p.data);
          partes.push({
            dia: p.data,
            valor: p.valor,
            loja: c.nome_da_loja ?? "",
          });
        });
        if (c.nome_da_loja) lojasPagas.add(c.nome_da_loja);
      });
      const pagou = recebido > 0 || registradosCobrador.has(documento);
      const acionado = !!acionados?.has(documento);
      if (!pagou && !acionado) return;
      const todasLojas = new Set(
        lista.map((c) => c.nome_da_loja).filter((l): l is string => !!l),
      );
      linhas.push({
        documento,
        cliente: lista.find((c) => c.cliente)?.cliente ?? documento,
        lojas: [...(lojasPagas.size > 0 ? lojasPagas : todasLojas)],
        cobradores: [
          ...new Set(
            lista.map((c) => c.user_id).filter((u): u is string => !!u),
          ),
        ],
        recebido,
        dias: [...dias].sort(),
        pagou,
        acionado,
        partes,
        registrado: registradosCobrador.has(documento),
      });
    },
  );
  return linhas.sort(
    (a, b) =>
      b.recebido - a.recebido || a.cliente.localeCompare(b.cliente, "pt-BR"),
  );
};
