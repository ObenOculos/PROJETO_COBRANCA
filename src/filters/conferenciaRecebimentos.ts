// Fonte unica da regra de conferencia mensal (item 50): o que a base do app
// (BANCO_DADOS, atualizada todo dia pelo Ciclone e pelas lojas) baixou como
// recebido x o que o cobrador registrou no app, por cliente.
//
// A base guarda so o PRINCIPAL em valor_recebido (nem o Ciclone nem as lojas
// preenchem juros_pago); o app registra o que o cliente pagou, as vezes com juros
// dentro do valor (ex.: importacao do Cedrus). Por isso "app maior" pequeno
// costuma ser juros, e nao erro.

/** Diferenca ate este valor (R$) conta como "confere" (arredondamento). */
export const CONFERENCIA_TOLERANCIA = 1;

export type ConferenciaSituacao =
  | "confere"
  | "sem_registro_app"
  | "sem_baixa_base"
  | "app_maior"
  | "base_maior"
  | "so_data"
  | "pago_direto";

/** Dias antes/depois do mes da janela de "so data" -- igual a da RPC
 * conferencia_recebimentos (migration 20261113000009) e a do detalhe. */
export const CONFERENCIA_JANELA_DIAS = 45;

export const CONFERENCIA_SITUACAO_LABEL: Record<ConferenciaSituacao, string> = {
  confere: "Confere",
  sem_registro_app: "Sem nenhum registro no app",
  sem_baixa_base: "Registrado, sem baixa na base",
  app_maior: "App maior que a base",
  base_maior: "Registro a menor que a base",
  so_data: "Diferença só de data",
  pago_direto: "Pago direto (sem cobrador)",
};

export const CONFERENCIA_SITUACAO_DICA: Record<ConferenciaSituacao, string> = {
  confere: "Valor do app igual ao baixado na base.",
  sem_registro_app:
    "A base baixou pagamento e o app não tem NENHUM registro deste cliente no mês (ex.: pagou na loja sem avisar o cobrador).",
  sem_baixa_base:
    "O cobrador registrou e a base ainda não baixou neste período (baixa atrasada ou em outro mês).",
  app_maior:
    "O app tem mais que a base. Diferença pequena costuma ser juros (a base só guarda o principal).",
  base_maior:
    "O cobrador registrou algo, mas MENOS do que a base baixou (ex.: registrou uma parcela e o cliente pagou duas).",
  so_data:
    "O mês não bate, mas de 45 dias antes a 45 dias depois base e app batem: a baixa ou o registro caiu no mês vizinho.",
  pago_direto:
    "A base baixou e o cliente não está na carteira de nenhum cobrador: pagou direto (loja, boleto, Pix). Não há registro de cobrador a conferir.",
};

/**
 * Situacao da linha. `extra` (opcional):
 * - semCobrador: a linha nao tem cobrador (cliente fora de qualquer carteira
 *   e ninguem registrou) -> baixa sem registro e "pago_direto";
 * - baseJanela/appJanela: totais de +-CONFERENCIA_JANELA_DIAS em volta do mes;
 *   se batem e o mes nao, a diferenca e "so_data".
 */
export const classificarConferencia = (
  baseValor: number,
  appValor: number,
  extra?: { semCobrador?: boolean; baseJanela?: number; appJanela?: number },
): ConferenciaSituacao => {
  const temBase = baseValor > CONFERENCIA_TOLERANCIA;
  const temApp = Math.abs(appValor) > CONFERENCIA_TOLERANCIA;
  if (Math.abs(appValor - baseValor) <= CONFERENCIA_TOLERANCIA)
    return "confere";
  if (extra?.semCobrador && temBase && !temApp) return "pago_direto";
  if (
    extra?.baseJanela != null &&
    extra?.appJanela != null &&
    Math.abs(extra.appJanela - extra.baseJanela) <= CONFERENCIA_TOLERANCIA
  )
    return "so_data";
  if (temBase && !temApp) return "sem_registro_app";
  if (!temBase && temApp) return "sem_baixa_base";
  return appValor > baseValor ? "app_maior" : "base_maior";
};

/**
 * Agrupamento por urgencia, para a tela: "acao" = o gestor precisa olhar
 * (dinheiro baixado sem registro, registro sem baixa ou registro a menor);
 * "juros" = app maior que a base, quase sempre juros (a base so guarda o
 * principal); "confere" = sem diferenca.
 */
export type ConferenciaGrupo = "acao" | "juros" | "data" | "direto" | "confere";

export const CONFERENCIA_GRUPO: Record<ConferenciaSituacao, ConferenciaGrupo> =
  {
    sem_registro_app: "acao",
    base_maior: "acao",
    sem_baixa_base: "acao",
    app_maior: "juros",
    so_data: "data",
    pago_direto: "direto",
    confere: "confere",
  };

export const CONFERENCIA_GRUPO_LABEL: Record<ConferenciaGrupo, string> = {
  acao: "Precisa conferir",
  juros: "App maior (provável juros)",
  data: "Só data (mês vizinho)",
  direto: "Pago direto (sem cobrador)",
  confere: "Confere",
};

export const CONFERENCIA_GRUPO_DICA: Record<ConferenciaGrupo, string> = {
  acao: "Sem nenhum registro no app, registro a menor que a base ou registrado sem baixa na base.",
  juros:
    "O app tem mais que a base. Diferença pequena costuma ser juros (a base só guarda o principal).",
  data: "O mês não bate, mas na janela de 45 dias antes e depois base e app batem: baixa ou registro no mês vizinho.",
  direto:
    "Baixa de cliente fora de qualquer carteira, sem registro no app: pagou direto. Nada a conferir com cobrador.",
  confere: "Valor do app igual ao baixado na base (até R$ 1 de diferença).",
};

/**
 * Marcacao do gestor (tabela conferencia_marcacoes, item 61 etapa D). Historico:
 * vale a ultima do cliente no mes; reabrir e uma marcacao nova.
 */
export interface ConferenciaMarcacao {
  id: string;
  mes: string;
  documento: string;
  acao: "conferido" | "reaberto";
  observacao: string | null;
  visao: "todos" | "carteira";
  base_valor: number;
  app_valor: number;
  registrado_por_id: string;
  created_at: string;
}

export type ConferenciaEstadoMarcacao = "conferido" | "mudou" | null;

/**
 * Estado da linha pela ultima marcacao: "conferido" se marcada e os valores
 * nao mudaram desde entao (mesma visao, ate a tolerancia); "mudou" se marcada
 * e entrou baixa/registro novo depois -- volta a pedir conferencia. Marcacao
 * feita na outra visao vale sem comparar valores (os totais das visoes diferem).
 */
export const estadoMarcacao = (
  ultima: ConferenciaMarcacao | undefined,
  visao: "todos" | "carteira",
  baseValor: number,
  appValor: number,
): ConferenciaEstadoMarcacao => {
  if (!ultima || ultima.acao !== "conferido") return null;
  if (ultima.visao !== visao) return "conferido";
  const igual =
    Math.abs(Number(ultima.base_valor) - baseValor) <= CONFERENCIA_TOLERANCIA &&
    Math.abs(Number(ultima.app_valor) - appValor) <= CONFERENCIA_TOLERANCIA;
  return igual ? "conferido" : "mudou";
};

/** Conferir com diferenca acima da tolerancia exige observacao (igual ao CHECK da tabela). */
export const marcacaoPedeObservacao = (
  acao: "conferido" | "reaberto",
  baseValor: number,
  appValor: number,
): boolean =>
  acao === "reaberto" ||
  Math.abs(appValor - baseValor) > CONFERENCIA_TOLERANCIA;
