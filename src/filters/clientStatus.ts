// Fonte unica de verdade da classificacao de status do cliente na cobranca.
// Antes essa regra vivia inline no getFilteredCollections (CollectionContext) e
// corria o risco de divergir do ClientAssignment e do CollectorDashboard. Estes
// helpers devem ser reutilizados por todas as telas que classificam clientes.
import { Collection, ClientGroup, SaleGroup } from "../types";
import { calculateOverdueDays } from "../utils/formatters";
import { toYYYYMMDD } from "./dates";
import { isCancelado, isForaDaCobranca } from "../types/status";

export type ClientPaymentStatus = "pago" | "parcial" | "pendente";

/** Arredonda para 2 casas, evitando ruido de ponto flutuante em somas de valores. */
export const round2 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Chave de agrupamento de cliente. Identica ao agrupamento da tabela
 * (CollectionTable) e da atribuicao (ClientAssignment): documento, com fallback
 * no nome. Mantida aqui para que toda contagem por cliente bata entre as telas.
 */
export const clientKey = (
  c: Pick<Collection, "documento" | "cliente">,
): string => (c.documento || c.cliente || "").trim();

/**
 * Status de pagamento AGREGADO do cliente, somando TODAS as vendas ativas dele:
 * - nada recebido            -> "pendente"
 * - recebeu algo, ainda deve -> "parcial"
 * - quitou tudo              -> "pago"
 * O desconto entra como valor quitado (mesma regra de calculateSaleBalance), por
 * isso a venda/cliente quita quando recebido + desconto cobrem o valor original.
 * Cada cliente cai em uma unica categoria, entao Pendente + Parcial + Pago = total
 * de clientes ativos (sem duplicidade entre categorias).
 */
export const getClientPaymentStatus = (
  collections: Collection[],
): ClientPaymentStatus => {
  const totalValue = round2(
    collections.reduce((sum, c) => sum + (c.valor_original || 0), 0),
  );
  const totalReceived = round2(
    collections.reduce((sum, c) => sum + (c.valor_recebido || 0), 0),
  );
  const totalDiscount = round2(
    collections.reduce((sum, c) => sum + (c.desconto || 0), 0),
  );
  const effectivePaid = round2(totalReceived + totalDiscount);
  const pendingValue = round2(totalValue - effectivePaid);

  if (effectivePaid === 0) return "pendente";
  if (pendingValue > 0.01) return "parcial";
  return "pago";
};

/**
 * Valor em aberto (saldo devedor) do cliente: total - recebido - desconto,
 * somando todas as vendas. Mesma regra do status (desconto quita), por isso um
 * cliente "pago" tem pendente ~0. Nunca negativo. Use sempre que precisar do
 * "valor em aberto" para nao divergir da classificacao de status.
 */
export const getClientPending = (collections: Collection[]): number => {
  const totalValue = round2(
    collections.reduce((sum, c) => sum + (c.valor_original || 0), 0),
  );
  const totalReceived = round2(
    collections.reduce((sum, c) => sum + (c.valor_recebido || 0), 0),
  );
  const totalDiscount = round2(
    collections.reduce((sum, c) => sum + (c.desconto || 0), 0),
  );
  return Math.max(0, round2(totalValue - totalReceived - totalDiscount));
};

/**
 * O cliente ainda deve? Regra unica de "carteira ativa": o cobrador so trabalha
 * (lista, rota, agendamento) quem tem saldo acima de 1 centavo. O cliente
 * quitado sai da lista de trabalho na hora e continua atribuido (user_id) por
 * N dias (users.dias_quitado_na_carteira, padrao 7); depois a rotina das 7h
 * (liberar_quitados_da_carteira, migration 20261201000006) o deixa sem
 * cobrador e com situacao vazia.
 * Espelho no banco: cliente_tem_saldo_aberto (migration 20261005000001), que
 * cancela as visitas em aberto de quem quita.
 */
export const hasOpenBalance = (pendingValue: number): boolean =>
  round2(pendingValue) > 0.01;

/**
 * A PARCELA ainda tem saldo (original - recebido - desconto)? Mesma regra e
 * tolerancia de hasOpenBalance, aplicada a uma parcela so. Nao use a coluna
 * `status` para isso: ela diverge dos valores (ver docs/PROGRESSO.md, 1c).
 * Excecao (16/12/2026): parcela fora da cobranca (cancelada, agrupada,
 * renegociada -- isForaDaCobranca) nunca tem saldo. O cancelamento da
 * SSOtica grava "Cancelado" sem zerar o valor (desconto 0), e a Ficha, que
 * monta as vendas com as canceladas para mostrar o selo, cobrava a venda
 * cancelada inteira no topo (vencido, a vencer, atraso, multa e juros).
 */
export const hasInstallmentBalance = (
  c: Pick<Collection, "valor_original" | "valor_recebido" | "desconto"> &
    Partial<Pick<Collection, "status">>,
): boolean =>
  !isForaDaCobranca(c.status) &&
  hasOpenBalance(
    (c.valor_original || 0) - (c.valor_recebido || 0) - (c.desconto || 0),
  );

/**
 * Item 102: parte do `desconto` que foi baixada como PERDA no Caixa Geral do
 * Ciclone (gravada pelo sync em `valor_perda`). Nao e dinheiro nem desconto
 * negociado: a tela mostra "Baixado como perda" separado do desconto.
 */
export const valorPerda = (c: Pick<Collection, "valor_perda">): number =>
  Number(c.valor_perda) || 0;

/**
 * Parcelas fora da cobranca do cliente (16/12/2026). O sync do Ciclone grava
 * titulo cancelado/agrupado/renegociado com `desconto` = valor, so para o
 * saldo zerar -- nao e desconto dado. `desconto`: quanto sair do chip
 * "Desconto já dado". `cancelado`: valor das vendas canceladas (original -
 * recebido), para o chip cinza "Cancelado". Agrupado/renegociado nao ganham
 * chip: a divida mudou para outros titulos, que ja aparecem.
 */
export const foraDaCobrancaCliente = (
  group: Pick<ClientGroup, "sales">,
): { desconto: number; cancelado: number } => {
  let desconto = 0;
  let cancelado = 0;
  group.sales?.forEach((sale) =>
    sale.installments?.forEach((inst) => {
      if (!isForaDaCobranca(inst.status)) return;
      desconto += inst.desconto || 0;
      if (isCancelado(inst.status)) {
        cancelado += (inst.valor_original || 0) - (inst.valor_recebido || 0);
      }
    }),
  );
  return { desconto: round2(desconto), cancelado: round2(Math.max(cancelado, 0)) };
};

/**
 * Item 139: parte do `desconto` que e CHEQUE pre-datado ainda nao compensado
 * (gravada pelo sync em `valor_em_cheque`). Nao e recebido, nem desconto, nem
 * divida a cobrar: a tela mostra "Em cheque, a compensar". Na data do cheque
 * o sync passa o valor para recebido.
 */
export const valorEmCheque = (c: Pick<Collection, "valor_em_cheque">): number =>
  Number(c.valor_em_cheque) || 0;

/**
 * Quanto da parcela ENTROU entre `de` e `ate` (YYYY-MM-DD). Fonte unica do
 * "recebido no periodo" (mesma regra de contas_receber_periodo). Parcela paga
 * em mais de uma data usa `recebido_partes` (item 140), se a soma fecha com o
 * recebido atual; as demais, a data unica.
 */
export const recebidoNoPeriodo = (
  c: Pick<
    Collection,
    "valor_recebido" | "data_de_recebimento" | "recebido_partes"
  >,
  de: string,
  ate: string,
): number => {
  const total = c.valor_recebido || 0;
  if (total <= 0) return 0;
  const partes = c.recebido_partes;
  if (
    partes?.length &&
    Math.abs(partes.reduce((s, p) => s + p.v, 0) - total) <= 0.011
  ) {
    return round2(
      partes.reduce((s, p) => s + (p.d >= de && p.d <= ate ? p.v : 0), 0),
    );
  }
  const dia = toYYYYMMDD(c.data_de_recebimento);
  return dia && dia >= de && dia <= ate ? total : 0;
};

/**
 * Datas em que a parcela foi paga (15/12, Ficha do cliente), na mesma regra
 * de `recebidoNoPeriodo`: as partes quando a soma fecha com o recebido; senao
 * a data unica. Vazio se nada foi pago ou a origem nao trouxe a data.
 */
export const pagamentosDaParcela = (
  c: Pick<
    Collection,
    "valor_recebido" | "data_de_recebimento" | "recebido_partes"
  >,
): { data: string; valor: number }[] => {
  const total = c.valor_recebido || 0;
  if (total <= 0) return [];
  const partes = c.recebido_partes;
  if (
    partes?.length &&
    Math.abs(partes.reduce((s, p) => s + p.v, 0) - total) <= 0.011
  ) {
    return partes
      .map((p) => ({ data: p.d, valor: p.v }))
      .sort((a, b) => a.data.localeCompare(b.data));
  }
  const dia = toYYYYMMDD(c.data_de_recebimento);
  return dia ? [{ data: dia, valor: total }] : [];
};

/** Cheque a compensar do cliente inteiro (todas as vendas). */
export const totalEmCheque = (group: Pick<ClientGroup, "sales">): number =>
  round2(
    group.sales.reduce(
      (soma, s) => soma + s.installments.reduce((t, c) => t + valorEmCheque(c), 0),
      0,
    ),
  );

/** Desconto de verdade para mostrar na tela: sem a perda e sem o cheque. */
export const descontoNegociado = (
  c: Pick<Collection, "desconto" | "valor_perda" | "valor_em_cheque">,
): number => (Number(c.desconto) || 0) - valorPerda(c) - valorEmCheque(c);

/**
 * Parcela com saldo, recortada por vencimento (de..ate, YYYY-MM-DD; vazio =
 * sem limite daquele lado). Fonte unica do Resumo por Cobrador e do card
 * Valores da Atribuicao de Cobradores com filtro de vencimento -- antes cada
 * tela recortava de um jeito e os numeros do mesmo mes nao batiam
 * (2026-11-19). null = parcela sem saldo (nao entra em nenhum total).
 *
 * data_vencimento vem de BANCO_DADOS (coluna text, DD/MM/YYYY misturado com
 * YYYY-MM-DD): passa por toYYYYMMDD, nunca compara a string crua.
 * "Vencida" e a mesma regra de toda a carteira (calculateOverdueDays > 0).
 */
export const parcelaNoPeriodo = (
  c: Pick<
    Collection,
    "valor_original" | "valor_recebido" | "desconto" | "data_vencimento"
  >,
  de: string,
  ate: string,
): { saldo: number; noPeriodo: boolean; vencida: boolean } | null => {
  if (!hasInstallmentBalance(c)) return null;
  const saldo =
    (c.valor_original || 0) - (c.valor_recebido || 0) - (c.desconto || 0);
  const venc = toYYYYMMDD(c.data_vencimento);
  const noPeriodo = !!venc && (!de || venc >= de) && (!ate || venc <= ate);
  return {
    saldo,
    noPeriodo,
    vencida: calculateOverdueDays(c.data_vencimento) > 0,
  };
};

/**
 * Quantos dias o cliente que quitou continua visivel na Carteira completa do
 * cobrador de carteira, com o selo "Quitado" (decisao de 2026-11-13). Regra
 * so de VISIBILIDADE e igual para todos: nao importa se o pagamento foi
 * registrado pelo cobrador ou veio do ERP. Ele nao volta para a Fila, nao
 * conta em "Sem atendimento" nem no valor da carteira. A busca acha qualquer
 * quitado do cobrador, de qualquer data.
 */
/** Padrao; vale o prazo do cobrador (users.dias_quitado_na_carteira). */
export const QUITADO_VISIVEL_DIAS = 7;

/**
 * Dia (YYYY-MM-DD) em que o cliente quitou: o recebimento mais recente das
 * parcelas dele. So faz sentido para quem esta quitado (!hasOpenBalance).
 */
export const dataQuitacao = (group: ClientGroup): string | null => {
  let ultima: string | null = null;
  group.sales.forEach((s) =>
    s.installments.forEach((c) => {
      const d = c.data_de_recebimento?.slice(0, 10);
      if (d && (!ultima || d > ultima)) ultima = d;
    }),
  );
  return ultima;
};

/**
 * Normaliza o vocabulario de status para o valor canonico. O dropdown envia
 * "Em atraso"/"Pago"/"Pago Parcial" e os botoes enviam "pendente"/"pago"/"parcial".
 * O caso "cancelado" e tratado a parte (base de titulos cancelados), nao aqui.
 */
export const normalizePaymentStatus = (raw: string): ClientPaymentStatus => {
  const value = (raw || "").toLowerCase().trim();
  if (["pago", "recebido", "paid", "quitado", "finalizado"].includes(value)) {
    return "pago";
  }
  if (
    [
      "parcial",
      "pago parcial",
      "parcialmente pago",
      "parcialmente_pago",
      "partial",
    ].includes(value)
  ) {
    return "parcial";
  }
  return "pendente";
};

/** Indica se o filtro de status selecionado se refere a titulos cancelados. */
export const isCanceladoFilter = (status: string | undefined | null): boolean =>
  (status || "").trim().toLowerCase() === "cancelado";

/** Parcela de acordo em aberto, para fins de calculo de atraso. */
export interface AcordoParcelaAberta {
  dataVencimento: string;
  saldo: number;
}

/**
 * documento -> parcelas em aberto do acordo ATIVO do cliente. Uma entrada
 * (mesmo vazia) significa "este cliente tem acordo ativo" -- e o que
 * diferencia de "sem acordo ativo, usar titulo original" em
 * clientMaxOverdueDays. Montado em lote em CollectionContext a partir dos
 * acordos ativos (fetchAcordos), nao por cliente, pra nao autorizar N+1
 * fetch por linha da tabela.
 */
export type AcordoAtivoOverdueMap = Map<string, AcordoParcelaAberta[]> & {
  /**
   * Acordo por venda (17/12, migration 20261217000007): id_parcela -> id do
   * acordo ATIVO a que o titulo pertence (origem, gerado no Ciclone ou
   * parcela SSOtica; RPC titulos_cobertos_por_acordo). Cliente com acordo
   * ativo: o titulo FORA deste mapa segue cobrado como titulo normal, junto
   * com as parcelas do(s) acordo(s). Ausente (carga falhou): conta antiga,
   * so as parcelas do acordo.
   */
  titulosEmAcordo?: ReadonlyMap<number, string>;
};

/**
 * Titulo de cliente com acordo ativo que NAO pertence a nenhum acordo (ex.:
 * acordo feito so de outra venda): entra no saldo/atraso como titulo normal.
 * Sem o mapa de titulos (carga falhou), false: fica a conta antiga.
 */
export const tituloForaDeAcordo = (
  acordoAtivoParcelas: AcordoAtivoOverdueMap | undefined,
  inst: Pick<Collection, "id_parcela">,
): boolean => {
  const cobertos = acordoAtivoParcelas?.titulosEmAcordo;
  return !!cobertos && !cobertos.has(inst.id_parcela);
};

/** Parcela que entra na conta do cliente como TITULO: sem acordo ativo,
 * todas; com acordo ativo, so as de fora dele (as do acordo contam pelas
 * parcelas do acordo). */
const contaComoTitulo = (
  temAcordo: boolean,
  acordoAtivoParcelas: AcordoAtivoOverdueMap | undefined,
  inst: Pick<Collection, "id_parcela">,
): boolean => !temAcordo || tituloForaDeAcordo(acordoAtivoParcelas, inst);

/**
 * Maior atraso (em dias) entre as parcelas do cliente que ainda tem saldo.
 *
 * Se o cliente tem acordo ATIVO (presente em acordoAtivoParcelas), usa o
 * cronograma NOVO (parcelas do acordo) em vez do titulo original -- o
 * titulo e fato historico imutavel e fica com a data de vencimento
 * pre-acordo para sempre, mesmo com o acordo em dia (achado 2026-11-04,
 * ver migration 20261104000001_atraso_considera_acordo_ativo) -- e os
 * titulos que ficaram fora do acordo (17/12, acordo por venda). Sem acordo
 * ativo, mesma regra de sempre: maior atraso entre as parcelas do titulo
 * que ainda tem saldo, ignorando quitada/cancelada (hasInstallmentBalance)
 * e vencimento futuro (calculateOverdueDays <= 0).
 *
 * Espelho exato em SQL: cliente_max_atraso_dias.
 */
export const clientMaxOverdueDays = (
  group: Pick<ClientGroup, "sales" | "document">,
  acordoAtivoParcelas?: AcordoAtivoOverdueMap,
): number => {
  const parcelasAcordo = acordoAtivoParcelas?.get(group.document);
  let maxAtraso = 0;
  parcelasAcordo?.forEach((parcela) => {
    if (round2(parcela.saldo) <= 0.01) return;
    const atraso = calculateOverdueDays(parcela.dataVencimento);
    if (atraso > maxAtraso) maxAtraso = atraso;
  });

  // Sem acordo: todos os titulos; com acordo: os de fora dele (17/12).
  group.sales?.forEach((sale) => {
    sale.installments?.forEach((inst) => {
      if (!contaComoTitulo(!!parcelasAcordo, acordoAtivoParcelas, inst)) return;
      if (!hasInstallmentBalance(inst)) return;
      const atraso = calculateOverdueDays(inst.data_vencimento);
      if (atraso > maxAtraso) maxAtraso = atraso;
    });
  });
  return maxAtraso;
};

/**
 * "1a parcela nao paga" (pedido do usuario 07/12, aba Atraso recente): o
 * cliente tem alguma venda cuja parcela 1 ja venceu sem NADA recebido --
 * sinal classico de quem nao pretende pagar. Pagamento parcial conta como
 * pago (o cliente comecou a pagar). Cliente com acordo ativo nao entra: as
 * parcelas originais foram renegociadas.
 */
export const primeiraParcelaNaoPaga = (
  group: Pick<ClientGroup, "sales" | "document">,
  acordoAtivoParcelas?: AcordoAtivoOverdueMap,
): boolean => {
  const temAcordo = !!acordoAtivoParcelas?.has(group.document);
  return (group.sales ?? []).some((sale) =>
    (sale.installments ?? []).some(
      (inst) =>
        contaComoTitulo(temAcordo, acordoAtivoParcelas, inst) &&
        inst.parcela === 1 &&
        hasInstallmentBalance(inst) &&
        (inst.valor_recebido || 0) <= 0.01 &&
        calculateOverdueDays(inst.data_vencimento) > 0,
    ),
  );
};

/**
 * Filtro de status de pagamento das pills/dropdown (Cobranca e Atribuicao),
 * fonte unica (02/12). "Em atraso" (valor "pendente") quer dizer TEM PARCELA
 * VENCIDA com saldo (clientMaxOverdueDays > 0, ja segue o acordo ativo) -- e
 * nao "nada pago", como era: "Em atraso" sozinho trazia cliente sem pagamento
 * que so tinha parcela a vencer. Pago/Parcial sao o status agregado
 * (getClientPaymentStatus) e somam entre si (OU); "Em atraso" CRUZA com eles
 * (E): "Em atraso" + "Parcial" = pagou parte E tem vencido.
 * "cancelado" fica de fora (base separada; cada tela trata a parte).
 */
export const clientMatchesPaymentStatus = (
  documento: string,
  collections: Collection[],
  statuses: string[],
  acordoAtivoParcelas?: AcordoAtivoOverdueMap,
): boolean => {
  const ativos = statuses
    .filter((s) => s && !isCanceladoFilter(s))
    .map(normalizePaymentStatus);
  if (ativos.length === 0) return true;
  const querAtraso = ativos.includes("pendente");
  const situacoes: ClientPaymentStatus[] = ativos.filter(
    (s) => s !== "pendente",
  );
  if (
    situacoes.length > 0 &&
    !situacoes.includes(getClientPaymentStatus(collections))
  ) {
    return false;
  }
  if (!querAtraso) return true;
  return (
    clientMaxOverdueDays(
      {
        document: documento,
        sales: [{ installments: collections } as SaleGroup],
      },
      acordoAtivoParcelas,
    ) > 0
  );
};

/** Saldo do cliente dividido entre o que ja venceu e o que ainda vai vencer. */
export interface ClientBalanceSplit {
  /** Parcelas com vencimento passado: o que precisa ser cobrado hoje. */
  vencido: number;
  /** Parcelas dentro do prazo: so negociavel, nao atrasado. */
  aVencer: number;
}

/**
 * Divide o saldo do cliente em VENCIDO e A VENCER -- fonte unica do valor que
 * a carteira cobra (item 34: a carteira mostrava vencido + a vencer como se
 * fosse tudo pendencia). Mesmo recorte de clientMaxOverdueDays: com acordo
 * ATIVO usa as parcelas do acordo (nao o titulo original) + os titulos que
 * ficaram fora dele (17/12, acordo por venda); sem acordo, as parcelas do
 * titulo com saldo (hasInstallmentBalance).
 */
export const clientBalanceSplit = (
  group: Pick<ClientGroup, "sales" | "document">,
  acordoAtivoParcelas?: AcordoAtivoOverdueMap,
  /** Dias de atraso de um vencimento. Padrao: calculateOverdueDays; quem soma
   * a base inteira passa criarCalculoAtraso() (cache, mesma regra). */
  atrasoDias: (vencimento: string | null | undefined) => number = calculateOverdueDays,
): ClientBalanceSplit => {
  let vencido = 0;
  let aVencer = 0;
  const parcelasAcordo = acordoAtivoParcelas?.get(group.document);
  parcelasAcordo?.forEach((parcela) => {
    if (round2(parcela.saldo) <= 0.01) return;
    if (atrasoDias(parcela.dataVencimento) > 0) {
      vencido += parcela.saldo;
    } else {
      aVencer += parcela.saldo;
    }
  });

  group.sales?.forEach((sale) => {
    sale.installments?.forEach((inst) => {
      if (!contaComoTitulo(!!parcelasAcordo, acordoAtivoParcelas, inst)) return;
      if (!hasInstallmentBalance(inst)) return;
      const saldo =
        (inst.valor_original || 0) -
        (inst.valor_recebido || 0) -
        (inst.desconto || 0);
      if (atrasoDias(inst.data_vencimento) > 0) {
        vencido += saldo;
      } else {
        aVencer += saldo;
      }
    });
  });
  return { vencido: round2(vencido), aVencer: round2(aVencer) };
};

/**
 * Quantas parcelas formam o "vencido" de clientBalanceSplit: mesmo recorte
 * (com acordo ativo, as parcelas dele; sem cancelada, quitada ou fechada por
 * desconto).
 */
export const clientOverdueInstallmentCount = (
  group: Pick<ClientGroup, "sales" | "document">,
  acordoAtivoParcelas?: AcordoAtivoOverdueMap,
): number => {
  const parcelasAcordo = acordoAtivoParcelas?.get(group.document);
  const doAcordo = (parcelasAcordo ?? []).filter(
    (p) =>
      round2(p.saldo) > 0.01 && calculateOverdueDays(p.dataVencimento) > 0,
  ).length;
  return doAcordo + (group.sales ?? [])
    .flatMap((sale) => sale.installments ?? [])
    .filter(
      (inst) =>
        contaComoTitulo(!!parcelasAcordo, acordoAtivoParcelas, inst) &&
        hasInstallmentBalance(inst) &&
        calculateOverdueDays(inst.data_vencimento) > 0,
    ).length;
};

/**
 * clientBalanceSplit para telas que tem a lista de titulos do cliente em vez
 * do ClientGroup (ex.: Atribuicao de Cobradores). Mesma regra, sem copia.
 */
export const collectionsBalanceSplit = (
  documento: string,
  collections: Collection[],
  acordoAtivoParcelas?: AcordoAtivoOverdueMap,
  atrasoDias?: (vencimento: string | null | undefined) => number,
): ClientBalanceSplit =>
  clientBalanceSplit(
    { document: documento, sales: [{ installments: collections } as SaleGroup] },
    acordoAtivoParcelas,
    atrasoDias,
  );

/**
 * Valor EM ATRASO do cliente: so o que ja venceu (ver clientBalanceSplit).
 * Usado na mensagem do WhatsApp e na carteira.
 */
export const clientOverdueAmount = (
  group: Pick<ClientGroup, "sales" | "document">,
  acordoAtivoParcelas?: AcordoAtivoOverdueMap,
): number => clientBalanceSplit(group, acordoAtivoParcelas).vencido;

/**
 * Loja de referencia do cliente para as regras da carteira: a da parcela em
 * aberto mais antiga (menor vencimento) -- a mesma parcela que define o
 * atraso. Empate pelo nome da loja. Espelho em SQL:
 * cliente_loja_referencia (migration 20261106000008).
 */
export const clientReferenceStore = (
  group: Pick<ClientGroup, "sales">,
): string | null => {
  let best: { venc: string; loja: string } | null = null;
  group.sales?.forEach((sale) => {
    sale.installments?.forEach((inst) => {
      if (!hasInstallmentBalance(inst) || !inst.nome_da_loja) return;
      const venc = inst.data_vencimento ?? "9999-12-31";
      if (
        !best ||
        venc < best.venc ||
        (venc === best.venc && inst.nome_da_loja < best.loja)
      ) {
        best = { venc, loja: inst.nome_da_loja };
      }
    });
  });
  return (best as { venc: string; loja: string } | null)?.loja ?? null;
};

/**
 * Lojas em que o cliente tem saldo em aberto, para o cobrador saber de qual
 * loja esta cobrando (cobrador com mais de uma loja na carteira). Ordem: a
 * parcela em aberto mais antiga de cada loja -- a primeira e sempre a
 * clientReferenceStore (a que vale para as regras da carteira).
 */
export const clientOpenStores = (group: Pick<ClientGroup, "sales">): string[] => {
  const maisAntiga = new Map<string, string>();
  group.sales?.forEach((sale) => {
    sale.installments?.forEach((inst) => {
      if (!hasInstallmentBalance(inst) || !inst.nome_da_loja) return;
      const venc = inst.data_vencimento ?? "9999-12-31";
      const atual = maisAntiga.get(inst.nome_da_loja);
      if (!atual || venc < atual) maisAntiga.set(inst.nome_da_loja, venc);
    });
  });
  return Array.from(maisAntiga.entries())
    .sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]))
    .map(([loja]) => loja);
};

/**
 * Lojas para exibir no cliente: as com saldo em aberto (clientOpenStores);
 * cliente sem saldo (ex.: quitado nos ultimos dias) mostra as lojas das
 * vendas dele.
 */
export const clientStoresForDisplay = (
  group: Pick<ClientGroup, "sales">,
): string[] => {
  const abertas = clientOpenStores(group);
  if (abertas.length > 0) return abertas;
  const todas = new Set<string>();
  group.sales?.forEach((sale) =>
    sale.installments?.forEach((inst) => {
      if (inst.nome_da_loja) todas.add(inst.nome_da_loja);
    }),
  );
  return Array.from(todas).sort();
};
