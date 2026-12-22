// Contas do acordo de renegociacao -- fonte unica para o "Fazer acordo"
// (AcordoModal) e a "Simular acordo" (01/12). A simulacao tem que dar o
// MESMO valor do acordo real: o que o cliente ouve e o que vai valer.

import { encargosPorAtraso } from "../config/encargos";
import { hasInstallmentBalance } from "./clientStatus";
import { ClientGroup } from "../types";
import { rotuloDaVenda } from "./sales";

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface TituloComEncargo {
  multaValor: number;
  jurosValor: number;
  descontoValor: number;
  /** saldo + multa + juros - desconto */
  totalFinal: number;
}

/** Sobre o que incide o desconto do acordo: 'encargos' (so multa + juros)
 * para TODOS desde 07/12 (migration 20261207000005 recusa 'total' em acordo
 * novo). 'total' fica so para ler acordos antigos. 'fechado' (15/12): o
 * gestor digitou o valor do acordo e o desconto saiu da diferenca. */
export type DescontoBase = "total" | "encargos" | "fechado";

/** Descontos em botao do cobrador externo (so em multa e juros). */
export const DESCONTOS_EXTERNO = [0, 10, 20, 30, 40, 50];

/** Ate aqui o externo da o desconto sozinho; acima, pede ao gestor como os
 * demais perfis (22/12/2026). Espelho em SQL: criar_acordo e
 * pedir_desconto_acordo (migration 20261222000001). */
export const DESCONTO_LIVRE_EXTERNO = 50;

/** Maximo de desconto (%) de quem faz o acordo: configuracao, a liberdade do
 * externo ou o liberado pelo gestor para o cliente, o que for maior. */
export const descontoMaximoDoPerfil = (p: {
  gestor: boolean;
  externo: boolean;
  configuracao: number;
  liberado: number | null;
}): number =>
  p.gestor
    ? Number.POSITIVE_INFINITY
    : Math.max(
        p.externo ? DESCONTO_LIVRE_EXTERNO : 0,
        p.configuracao,
        p.liberado ?? 0,
      );

/** Botoes de desconto da simulacao (01/12, mesmo desenho para todos):
 * externo = DESCONTOS_EXTERNO + "outro"; gestor (sem limite) = 0..50 de 10 em 10 +
 * "outro"; demais = de 0 ate o maximo dele (configuracao ou liberacao do
 * gestor), no maximo 6 botoes, sempre terminando no proprio maximo. */
export const opcoesDeDesconto = (maximo: number): number[] => {
  if (!Number.isFinite(maximo)) return DESCONTOS_EXTERNO;
  if (maximo <= 0) return [0];
  const passo = Math.max(5, Math.ceil(maximo / 25) * 5);
  const lista = [0];
  for (let d = passo; d < maximo - 0.001; d += passo) lista.push(d);
  lista.push(Math.round(maximo * 100) / 100);
  return lista;
};

/** Percentual de desconto com 2 casas -- o criar_acordo arredonda assim
 * antes de conferir o desconto de cada titulo. Com 3+ casas (ex.: 35,1622%
 * para fechar num total redondo) a tela dava um desconto maior que o do
 * banco e o acordo era recusado ("O desconto dos titulos nao bate com o
 * percentual informado", 04/12). */
export const percentualDoAcordo = (p: number): number => r2(p || 0);

/** Campo de % digitado: no maximo 2 casas depois da virgula/ponto. */
export const limitarDuasCasas = (txt: string): string =>
  txt.replace(/^(\d*[.,]\d{0,2}).*$/, "$1");

/** Multa e juros pelo atraso do titulo, e o desconto (%) sobre o total
 * bruto ou so sobre os encargos -- regra congelada em acordo_titulos
 * (migration 20261104000003); o banco confere em criar_acordo. */
export const encargoDoTituloAcordo = (
  saldo: number,
  diasAtraso: number,
  multaPercentual: number,
  jurosPercentualAm: number,
  descontoPercentual: number,
  base: DescontoBase = "total",
): TituloComEncargo => {
  const { multa: multaValor, juros: jurosValor } = encargosPorAtraso(
    saldo,
    diasAtraso,
    multaPercentual,
    jurosPercentualAm,
  );
  const totalBruto = saldo + multaValor + jurosValor;
  const baseDesconto = base === "encargos" ? multaValor + jurosValor : totalBruto;
  const descontoValor = r2(
    baseDesconto * (percentualDoAcordo(descontoPercentual) / 100),
  );
  const totalFinal = r2(totalBruto - descontoValor);
  return { multaValor, jurosValor, descontoValor, totalFinal };
};

/** Intervalo entre as parcelas da simulacao (pedido 01/12). */
export type Periodicidade = "diaria" | "semanal" | "quinzenal" | "mensal";

export const PERIODICIDADES: { valor: Periodicidade; rotulo: string }[] = [
  { valor: "diaria", rotulo: "Diário" },
  { valor: "semanal", rotulo: "Semanal" },
  { valor: "quinzenal", rotulo: "Quinzenal" },
  { valor: "mensal", rotulo: "Mensal" },
];

/** "diarias", "semanais"... para o resumo ("5 parcelas mensais"). */
export const PERIODICIDADE_PLURAL: Record<Periodicidade, string> = {
  diaria: "diárias",
  semanal: "semanais",
  quinzenal: "quinzenais",
  mensal: "mensais",
};

/** Periodicidade mais proxima do "Dias entre parcelas" do padrao do gestor
 * (ponto de partida do Fazer acordo). */
export const periodicidadeDoIntervalo = (dias: number): Periodicidade =>
  dias <= 3 ? "diaria" : dias <= 10 ? "semanal" : dias <= 21 ? "quinzenal" : "mensal";

/** Valor digitado em reais: "1.200,50", "1200,5", "1200.50" ou "1.200"
 * (milhar) -> numero. Campo de texto: o numerico mudava o valor ao rolar a
 * tela com o cursor em cima. */
export const lerValorDigitado = (txt: string): number => {
  const limpo = (txt || "").replace(/[^\d.,]/g, "");
  const normal = limpo.includes(",")
    ? limpo.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(limpo)
      ? limpo.replace(/\./g, "")
      : limpo;
  return Math.max(0, Number(normal) || 0);
};

/** Soma dias a uma data YYYY-MM-DD no fuso local. */
export const somarDias = (dataStr: string, dias: number): string => {
  const [y, m, d] = dataStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d + dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
};

/** Mesmo dia nos meses seguintes; dia 31 em mes curto cai no ultimo dia. */
const somarMeses = (dataStr: string, meses: number): string => {
  const [y, m, d] = dataStr.split("-").map(Number);
  const ultimo = new Date(y, m - 1 + meses + 1, 0).getDate();
  const dt = new Date(y, m - 1 + meses, Math.min(d, ultimo));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
};

/** Data da parcela i (0 = a primeira) a partir da data da primeira. */
export const dataDaParcela = (
  primeira: string,
  i: number,
  periodicidade: Periodicidade,
): string =>
  periodicidade === "mensal"
    ? somarMeses(primeira, i)
    : somarDias(
        primeira,
        i * (periodicidade === "diaria" ? 1 : periodicidade === "semanal" ? 7 : 15),
      );

/** Prazo do acordo (21/12/2026): o limite do cobrador e a ultima parcela ate
 * hoje + N meses (configuracao do gestor), nao uma quantidade de parcelas --
 * a frequencia so muda as datas. Espelho em SQL: criar_acordo (migration
 * 20261221000005, `v_hoje + make_interval(months => N)`, que tambem cai no
 * ultimo dia em mes curto). */
export const dataLimitePrazo = (hoje: string, meses: number): string =>
  somarMeses(hoje, meses);

/** Menor prazo em meses que cobre a `ultima` parcela (o que se pede ao
 * gestor). */
export const mesesDoPrazo = (hoje: string, ultima: string): number => {
  let m = 1;
  while (somarMeses(hoje, m) < ultima && m < 120) m++;
  return m;
};

/** Pagamento de acordo (22/12): o dia em que o cliente pagou, ate 30 dias
 * atras e nunca no futuro -- a mesma regra do Receber pagamento. Espelho em
 * SQL: registrar_pagamento_acordo (migration 20261222000002). */
export const DIAS_RETROATIVOS_PAGAMENTO = 30;
export const primeiraDataDePagamento = (hoje: string): string =>
  somarDias(hoje, -DIAS_RETROATIVOS_PAGAMENTO);
export const dataDePagamentoValida = (data: string, hoje: string): boolean =>
  !!data && data <= hoje && data >= primeiraDataDePagamento(hoje);

/** Teto de parcelas da lista de planos (diario em 12 meses daria ~365). */
export const MAX_PARCELAS_LISTA = 120;

/** Quantas parcelas cabem ate `limite` a partir da 1a data, na frequencia. */
export const parcelasNoPrazo = (
  primeira: string,
  periodicidade: Periodicidade,
  limite: string,
): number => {
  let n = 0;
  while (
    n < MAX_PARCELAS_LISTA &&
    dataDaParcela(primeira, n, periodicidade) <= limite
  ) {
    n++;
  }
  return n;
};

/** Taxas pedidas pelo cobrador -> desconto equivalente na multa e juros
 * (22/12, usuario): so o gestor muda as taxas, entao o pedido segue na fila
 * do desconto. Taxa maior que a da regra = 0. Teto 99,99: o pedido de
 * desconto nao aceita 100. */
export const descontoDasTaxas = (
  titulos: { saldo: number; diasAtraso: number }[],
  regra: { multa: number; juros: number },
  pedida: { multa: number; juros: number },
): number => {
  const soma = (t: { multa: number; juros: number }) =>
    titulos.reduce((s, x) => {
      const e = encargosPorAtraso(x.saldo, x.diasAtraso, t.multa, t.juros);
      return s + e.multa + e.juros;
    }, 0);
  const cheio = soma(regra);
  if (cheio <= 0) return 0;
  const pct = (1 - soma(pedida) / cheio) * 100;
  return Math.min(99.99, Math.max(0, Math.round(pct * 100) / 100));
};

/** Quantidade ao trocar a frequencia (22/12, usuario): 50 diarias cabem no
 * prazo, 50 mensais iam ate 2031. Se nao cabe mais, cai para o maximo que
 * cabe; se cabe, fica como esta. */
export const quantidadeNaFrequencia = (
  n: number,
  primeira: string,
  periodicidade: Periodicidade,
  limite: string,
): number =>
  dataDaParcela(primeira, n - 1, periodicidade) <= limite
    ? n
    : Math.max(1, parcelasNoPrazo(primeira, periodicidade, limite));

/** Primeira data sugerida depois da entrada (hoje + 1 intervalo). */
export const primeiraDataSugerida = (
  hoje: string,
  periodicidade: Periodicidade,
): string => dataDaParcela(hoje, 1, periodicidade);

/** Divide o total em n parcelas iguais; a ultima absorve os centavos
 * (mesma conta do AcordoModal). */
export const dividirEmParcelas = (total: number, n: number): number[] => {
  if (n < 1 || total <= 0) return [];
  const base = Math.floor((total / n) * 100) / 100;
  const out: number[] = [];
  let acumulado = 0;
  for (let i = 0; i < n; i++) {
    const v = i === n - 1 ? r2(total - acumulado) : base;
    acumulado = r2(acumulado + v);
    out.push(v);
  }
  return out;
};

export interface ParcelaSimulada {
  numero: number;
  valor: number;
  data: string;
  entrada: boolean;
}

/** Cronograma: entrada hoje (parcela 1) + n parcelas na periodicidade.
 * Com `valorFixo` (21/12/2026), as parcelas tem esse valor e a ultima o que
 * sobra -- a quantidade sai da conta (parcelasDeValorFixo). */
export const montarCronograma = (args: {
  total: number;
  entrada: number;
  nParcelas: number;
  periodicidade: Periodicidade;
  primeiraData: string;
  hoje: string;
  valorFixo?: number;
}): ParcelaSimulada[] => {
  const { total, entrada, nParcelas, periodicidade, primeiraData, hoje, valorFixo } = args;
  const restante = r2(total - entrada);
  const valores =
    valorFixo && valorFixo > 0
      ? parcelasDeValorFixo(restante, valorFixo)
      : dividirEmParcelas(restante, nParcelas);
  const demais = valores.map((valor, i) => ({
    numero: i + 2,
    valor,
    data: dataDaParcela(primeiraData, i, periodicidade),
    entrada: false,
  }));
  return [{ numero: 1, valor: r2(entrada), data: hoje, entrada: true }, ...demais];
};

/** Titulo em aberto que pode entrar no acordo (mesma lista do "Fazer
 * acordo" e da simulacao). */
export interface TituloAberto {
  collectionId: number;
  saldo: number;
  vencimento: string | null;
  saleNumber: number;
  /** "Venda 1150" / "Título 4521" (rotuloDaVenda). */
  saleLabel: string;
  /** Tipo da venda no ERP ("Venda Crediário"), quando ajuda; senão null. */
  saleTipo: string | null;
  /** "3/6" (parcela da venda); null quando o ERP não traz o número. */
  parcela: string | null;
  vencido: boolean;
  diasAtraso: number;
  /** Loja do titulo: o acordo so junta titulos de uma loja (item 91). */
  loja: string | null;
}

export const titulosAbertosDoCliente = (
  client: ClientGroup,
  diasDeAtraso: (vencimento: string | null | undefined) => number,
): TituloAberto[] => {
  const list: TituloAberto[] = [];
  client.sales?.forEach((sale) => {
    const saleLabel = rotuloDaVenda(sale.saleNumber, sale.installments ?? []);
    const tipo = (sale.description || "").trim();
    // "Parcela X de N": N = maior parcela da venda (igual a ficha).
    const totalParcelas = Math.max(
      0,
      ...(sale.installments ?? []).map((i) => Number(i.parcela) || 0),
    );
    sale.installments?.forEach((inst) => {
      if (!hasInstallmentBalance(inst)) return;
      const diasAtraso = diasDeAtraso(inst.data_vencimento);
      list.push({
        collectionId: inst.id_parcela,
        saldo:
          (inst.valor_original || 0) -
          (inst.valor_recebido || 0) -
          (inst.desconto || 0),
        vencimento: inst.data_vencimento,
        saleNumber: sale.saleNumber,
        saleLabel,
        saleTipo:
          tipo && !tipo.startsWith("Ciclone:") && tipo !== saleLabel ? tipo : null,
        parcela: inst.parcela
          ? totalParcelas > 1
            ? `${inst.parcela}/${totalParcelas}`
            : String(inst.parcela)
          : null,
        vencido: diasAtraso > 0,
        diasAtraso,
        loja: inst.nome_da_loja ?? null,
      });
    });
  });
  return list;
};

/** Lojas do cliente com saldo, a de maior saldo primeiro. */
export const lojasDosTitulos = (
  titulos: TituloAberto[],
): { loja: string; saldo: number }[] => {
  const map = new Map<string, number>();
  titulos.forEach((t) => {
    const k = t.loja ?? "";
    map.set(k, (map.get(k) ?? 0) + t.saldo);
  });
  return Array.from(map.entries())
    .map(([loja, saldo]) => ({ loja, saldo }))
    .sort((a, b) => b.saldo - a.saldo);
};

/** Venda com os titulos em aberto dela (acordo por venda, 17/12). */
export interface VendaDoAcordo {
  saleNumber: number;
  saleLabel: string;
  saleTipo: string | null;
  titulos: TituloAberto[];
  /** Saldo vencido x a vencer da venda (nunca um "em aberto" unico). */
  vencido: number;
  aVencer: number;
}

/** Titulos agrupados por venda, cada venda com as parcelas por vencimento;
 * a venda com a parcela mais antiga primeiro. Fonte unica do "Fazer acordo"
 * e da "Simular acordo". */
export const vendasDosTitulos = (titulos: TituloAberto[]): VendaDoAcordo[] => {
  const map = new Map<number, VendaDoAcordo>();
  titulos.forEach((t) => {
    let v = map.get(t.saleNumber);
    if (!v) {
      v = {
        saleNumber: t.saleNumber,
        saleLabel: t.saleLabel,
        saleTipo: t.saleTipo,
        titulos: [],
        vencido: 0,
        aVencer: 0,
      };
      map.set(t.saleNumber, v);
    }
    v.titulos.push(t);
    if (t.vencido) v.vencido = r2(v.vencido + t.saldo);
    else v.aVencer = r2(v.aVencer + t.saldo);
  });
  const porVenc = (a: TituloAberto, b: TituloAberto) =>
    (a.vencimento ?? "9999").localeCompare(b.vencimento ?? "9999");
  const vendas = Array.from(map.values());
  vendas.forEach((v) => v.titulos.sort(porVenc));
  return vendas.sort((a, b) => porVenc(a.titulos[0], b.titulos[0]));
};

/** Acrescimo de parcelamento longo (07/12, migration 20261207000005).
 * Regra revista pelo usuario (07/12, migration 20261207000006): plano com
 * `aPartirParcela` parcelas ou mais (fora a entrada) paga a mais em TODAS as
 * parcelas, menos a entrada -- multa % sobre o valor dela + juros simples
 * % a.m. pelos dias desde a entrada. Plano menor: nada a mais. O gestor controla tudo na Configuracao padrao; o desconto do
 * acordo nao incide aqui. O criar_acordo refaz esta conta e recusa se nao
 * bater. */
export interface RegraAcrescimo {
  aPartirParcela: number;
  multaPercentual: number;
  jurosPercentualAm: number;
}

export const ACRESCIMO_A_PARTIR_PADRAO = 7;
/** Maximo de parcelas fora a entrada (07/12), se a configuracao faltar. */
export const MAX_PARCELAS_PADRAO = 24;

export const regraAcrescimoDoPadrao = (
  cfg:
    | {
        acrescimoAPartirParcela?: number | null;
        acrescimoMultaPercentual?: number | null;
        acrescimoJurosPercentualAm?: number | null;
      }
    | null
    | undefined,
): RegraAcrescimo => ({
  aPartirParcela: cfg?.acrescimoAPartirParcela || ACRESCIMO_A_PARTIR_PADRAO,
  multaPercentual: cfg?.acrescimoMultaPercentual || 0,
  jurosPercentualAm: cfg?.acrescimoJurosPercentualAm || 0,
});

export const temAcrescimo = (r: RegraAcrescimo): boolean =>
  r.multaPercentual > 0 || r.jurosPercentualAm > 0;

/** Dias corridos de `de` ate `ate` (YYYY-MM-DD), sem fuso. */
const diasEntre = (de: string, ate: string): number => {
  const [y1, m1, d1] = de.split("-").map(Number);
  const [y2, m2, d2] = ate.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
};

export interface ParcelaComAcrescimo {
  /** 1 = entrada; a "Na parcela" e numero N+1. */
  numero: number;
  data: string;
  /** Valor sem acrescimo (o que divide o total negociado). */
  base: number;
  multa: number;
  juros: number;
  /** Acrescimo do gestor (21/12/2026): parte do valor acima da divida. */
  gestor?: number;
  /** base + multa + juros (+ gestor): o que o cliente paga. */
  valor: number;
}

/** Acrescimo do gestor (21/12/2026): o gestor fecha o acordo ACIMA da
 * divida (ex.: divida 17.000, acordo 17.500). Os valores das parcelas ja
 * sao os finais (somam o valor fechado); aqui cada parcela depois da
 * entrada e separada em base + `gestor`, na proporcao do valor dela, e a
 * ultima absorve os centavos. A entrada nao leva acrescimo (e o "a vista" do
 * acordo). Gravado em acordo_parcelas.acrescimo_gestor; no pagamento conta
 * como encargo (tudo o que passa do saldo original). O criar_acordo confere
 * (migration 20261221000006). Retorna null se as parcelas depois da entrada
 * nao comportam o acrescimo (entrada maior que a divida). */
export const separarAcrescimoGestor = (
  ps: ParcelaComAcrescimo[],
  adicional: number,
): ParcelaComAcrescimo[] | null => {
  if (!(adicional > 0.004)) return ps;
  const demais = ps.filter((p) => p.numero > 1);
  const somaDemais = r2(demais.reduce((s, p) => s + p.valor, 0));
  if (demais.length === 0 || somaDemais <= adicional + 0.01 * demais.length) return null;
  const ultimoNumero = demais[demais.length - 1].numero;
  let acumulado = 0;
  return ps.map((p) => {
    if (p.numero <= 1) return { ...p, gestor: 0 };
    const g =
      p.numero === ultimoNumero
        ? r2(adicional - acumulado)
        : r2((p.valor / somaDemais) * adicional);
    acumulado = r2(acumulado + g);
    return { ...p, base: r2(p.valor - p.multa - p.juros - g), gestor: g };
  });
};

/** Taxa simples ao mes equivalente ao acrescimo do gestor, sobre o que fica
 * parcelado: acrescimo / soma(base x meses ate o vencimento). So informativo
 * (o gestor ve se o valor e razoavel). null sem prazo para medir. */
export const taxaMensalEquivalente = (
  ps: ParcelaComAcrescimo[],
  hoje: string,
): number | null => {
  const adicional = ps.reduce((s, p) => s + (p.gestor ?? 0), 0);
  const capitalMes = ps
    .filter((p) => p.numero > 1 && p.data)
    .reduce((s, p) => s + p.base * (Math.max(0, diasEntre(hoje, p.data)) / 30), 0);
  if (!(adicional > 0) || capitalMes <= 0) return null;
  return (adicional / capitalMes) * 100;
};

/** Aplica o acrescimo sobre o cronograma (valores = base). */
export const aplicarAcrescimo = (
  parcelas: { numero: number; valor: number; data: string }[],
  regra: RegraAcrescimo,
): ParcelaComAcrescimo[] => {
  // Plano com aPartirParcela parcelas ou mais (fora a entrada, numero 1):
  // juros contados da data da entrada.
  const nDemais = parcelas.filter((p) => p.numero > 1).length;
  const ref =
    nDemais >= regra.aPartirParcela
      ? parcelas.find((p) => p.numero === 1)?.data
      : undefined;
  return parcelas.map((p) => {
    const base = r2(p.valor);
    if (!ref || p.numero <= 1 || !p.data) {
      return { numero: p.numero, data: p.data, base, multa: 0, juros: 0, valor: base };
    }
    const dias = Math.max(0, diasEntre(ref, p.data));
    const multa = r2(base * ((regra.multaPercentual || 0) / 100));
    const juros = r2(base * ((regra.jurosPercentualAm || 0) / 100) * (dias / 30));
    return { numero: p.numero, data: p.data, base, multa, juros, valor: r2(base + multa + juros) };
  });
};

/** Soma do acrescimo (multa + juros) de um cronograma. */
export const totalAcrescimo = (ps: ParcelaComAcrescimo[]): number =>
  r2(ps.reduce((s, p) => s + p.multa + p.juros, 0));

/** Valor fechado pelo gestor (15/12): o gestor digita o total do acordo e a
 * diferenca para a divida (saldo + multa + juros) vira desconto -- pode
 * passar da multa e dos juros e tocar no saldo. O desconto e repartido entre
 * os titulos na proporcao do bruto de cada um; o ultimo absorve os centavos,
 * para a soma dar exatamente o valor fechado. Retorna null se o valor for
 * maior que a divida (nao e desconto) ou invalido. O criar_acordo aceita
 * desconto_base 'fechado' so do gestor (migration 20261215000001). */
export const repartirValorFechado = (
  brutos: number[],
  valorFechado: number,
): number[] | null => {
  const totalBruto = r2(brutos.reduce((s, b) => s + b, 0));
  if (!(valorFechado > 0) || totalBruto <= 0) return null;
  if (valorFechado > totalBruto + 0.005) return null;
  const desconto = r2(totalBruto - valorFechado);
  const out: number[] = [];
  let acumulado = 0;
  brutos.forEach((b, i) => {
    const d =
      i === brutos.length - 1
        ? r2(desconto - acumulado)
        : r2(Math.min(b, (b / totalBruto) * desconto));
    acumulado = r2(acumulado + d);
    out.push(d);
  });
  // Ultimo titulo pequeno demais para os centavos: devolve o excesso aos
  // anteriores (nunca desconto maior que o bruto do titulo).
  const ultimo = out.length - 1;
  let excesso = r2(out[ultimo] - brutos[ultimo]);
  if (excesso > 0) {
    out[ultimo] = r2(brutos[ultimo]);
    for (let i = 0; i < ultimo && excesso > 0; i++) {
      const folga = r2(brutos[i] - out[i]);
      const usa = Math.min(folga, excesso);
      out[i] = r2(out[i] + usa);
      excesso = r2(excesso - usa);
    }
  }
  return out;
};

/** Parcela de valor fixo (15/12, gestor): todas com `valor`, a ultima com o
 * que sobra. Ex.: 11.813 em parcelas de 500 = 23x 500 + 1x 313. */
export const parcelasDeValorFixo = (total: number, valor: number): number[] => {
  if (!(valor > 0) || total <= 0) return [];
  const n = Math.max(1, Math.ceil(r2(total / valor) - 1e-9));
  const out: number[] = [];
  for (let i = 0; i < n - 1; i++) out.push(r2(valor));
  out.push(r2(total - valor * (n - 1)));
  return out;
};

/** Teto de parcelas quando o gestor fixa o valor (evita 1.000 linhas por
 * engano de digitacao). */
export const MAX_PARCELAS_VALOR_FIXO = 120;

/** Menor parcela dos planos do cobrador externo (decisao 01/12: planos
 * como "16x R$ 8,51" nao fazem sentido para o cliente). */
export const PARCELA_MINIMA = 50;
