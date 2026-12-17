// Consultas do "Origem do recebido" (Painel Geral > Por cobrador).
//
// As tres RPCs recusam mais de 400 dias (ORIGEM_MAX_DIAS). Para o "Tudo"
// (pedido do usuario, 17/12) o historico e consultado ANO A ANO, um pedaco
// de cada vez, e as partes sao juntadas no fim -- as tres contas sao somas
// de pagamentos, entao somar os anos da o mesmo que pedir tudo de uma vez.
// Cada pedaco usa a mesma chave do cache de tela do filtro normal: um ano ja
// consultado volta na hora.

import { supabase } from "../lib/supabase";
import { buscarComCacheTela, lerCacheTela } from "../utils/cacheTela";
import {
  juntarNaFaixa,
  juntarSemEle,
  LojaSemCobradorLinha,
  ModoFaixa,
  RecebidoNaFaixa,
  recebidoNaFaixaDaLinha,
  SemEleCobrador,
  semElePorCobrador,
} from "../filters/origemRecebido";
import { todayLocalStr } from "../config/visitStatus";

export type LinhaFaixa = { cobradorId: string; faixa: number; valor: number };

export const chaveSemEle = (de: string, ate: string) =>
  `recebidoLojaPorCobrador|${de}|${ate}`;
export const chaveFaixas = (de: string, ate: string) =>
  `recebidoFaixasPorCobrador|${de}|${ate}`;
export const chaveNaFaixa = (de: string, ate: string, modo: ModoFaixa) =>
  `recebidoNaFaixa|${modo}|${de}|${ate}`;

/** Ja guardado (fresco ou nao): no historico, ano passado nao muda a ponto
 * de valer consultar de novo dentro dos 30 min do cache. */
const doCacheOuBusca = <T>(chave: string, buscar: () => Promise<T>) => {
  const guardado = lerCacheTela<T>(chave);
  return guardado
    ? Promise.resolve(guardado.valor)
    : buscarComCacheTela(chave, buscar);
};

/** "Pagou na loja sem ele": uma linha por cobrador x cliente. */
export const buscarSemEle = (de: string, ate: string) =>
  buscarComCacheTela(chaveSemEle(de, ate), () => rpcSemEle(de, ate));

const rpcSemEle = async (
  de: string,
  ate: string,
): Promise<LojaSemCobradorLinha[]> => {
  const { data, error } = await supabase.rpc("recebido_loja_por_cobrador", {
    p_de: de,
    p_ate: ate,
  });
  if (error) throw error;
  return (data || []).map(
    (r): LojaSemCobradorLinha => ({
      cobradorId: r.cobrador_id,
      documento: r.documento ?? "",
      cliente: r.cliente ?? "",
      lojas: r.lojas ?? "",
      baseValor: Number(r.base_valor) || 0,
      baseParcelas: Number(r.base_parcelas) || 0,
      baseEmDia: Number(r.base_em_dia) || 0,
      ultimaBaixa: String(r.ultima_baixa ?? "").slice(0, 10),
      appValor: Number(r.app_valor) || 0,
      atribuidoValor: Number(r.atribuido_valor) || 0,
      baseJanela: Number(r.base_janela) || 0,
      appJanela: Number(r.app_janela) || 0,
      baseFaixas: {
        1: Number(r.base_f1) || 0,
        2: Number(r.base_f2) || 0,
        3: Number(r.base_f3) || 0,
        4: Number(r.base_f4) || 0,
      },
    }),
  );
};

/** O que conta para cada cobrador, por faixa de atraso no dia do pagamento. */
export const buscarFaixas = (de: string, ate: string) =>
  buscarComCacheTela(chaveFaixas(de, ate), () => rpcFaixas(de, ate));

const rpcFaixas = async (de: string, ate: string): Promise<LinhaFaixa[]> => {
  const { data, error } = await supabase.rpc("recebido_faixas_por_cobrador", {
    p_de: de,
    p_ate: ate,
  });
  if (error) throw error;
  return (data || []).map(
    (r): LinhaFaixa => ({
      cobradorId: r.cobrador_id,
      faixa: Number(r.faixa),
      valor: Number(r.valor) || 0,
    }),
  );
};

/** "Recebido na faixa dele" (pares id -> valor, para caber no cache). */
export const buscarNaFaixa = (de: string, ate: string, modo: ModoFaixa) =>
  buscarComCacheTela(chaveNaFaixa(de, ate, modo), () =>
    rpcNaFaixa(de, ate, modo),
  );

const rpcNaFaixa = async (
  de: string,
  ate: string,
  modo: ModoFaixa,
): Promise<[string, RecebidoNaFaixa][]> => {
  const { data, error } = await supabase.rpc("recebido_na_faixa_por_cobrador", {
    p_de: de,
    p_ate: ate,
    p_modo: modo,
  });
  if (error) throw error;
  return (data || []).map((r): [string, RecebidoNaFaixa] => [
    r.cobrador_id,
    recebidoNaFaixaDaLinha(r),
  ]);
};

/** Dia da primeira baixa com valor no ERP: comeco real do "Tudo". */
export const buscarPrimeiraBaixa = () =>
  doCacheOuBusca("origemPrimeiraBaixa", async (): Promise<string | null> => {
    const { data, error } = await supabase
      .from("BANCO_DADOS")
      .select("data_de_recebimento")
      .gt("valor_recebido", 0)
      .not("data_de_recebimento", "is", null)
      .order("data_de_recebimento", { ascending: true })
      .limit(1);
    if (error) throw error;
    const d = data?.[0]?.data_de_recebimento;
    return d ? String(d).slice(0, 10) : null;
  });

export interface PedacoAno {
  ano: number;
  de: string;
  ate: string;
}

/** O periodo [de, ate] cortado em anos de calendario. */
export const pedacosPorAno = (de: string, ate: string): PedacoAno[] => {
  const lista: PedacoAno[] = [];
  for (
    let ano = Number(de.slice(0, 4));
    ano <= Number(ate.slice(0, 4));
    ano++
  ) {
    const ini = `${ano}-01-01`;
    const fim = `${ano}-12-31`;
    lista.push({ ano, de: de > ini ? de : ini, ate: ate < fim ? ate : fim });
  }
  return lista;
};

/** Periodo real do historico: da primeira baixa (ou do "De", se depois) ate
 * hoje (ou o "Ate", se antes). null = nada no ERP. */
export const periodoDoHistorico = async (
  de: string,
  ate: string,
): Promise<{ de: string; ate: string } | null> => {
  const primeira = await buscarPrimeiraBaixa();
  if (!primeira) return null;
  const hoje = todayLocalStr();
  const ini = de > primeira ? de : primeira;
  const fim = ate < hoje ? ate : hoje;
  return ini <= fim ? { de: ini, ate: fim } : null;
};

export interface HistoricoOrigem {
  semEle: Map<string, SemEleCobrador>;
  faixas: LinhaFaixa[];
  naFaixa: Map<string, RecebidoNaFaixa>;
}

/** Consulta o historico ano a ano (as tres contas de cada ano juntas) e
 * junta no fim. `cancelado()` e lido entre um ano e outro. Erro em qualquer
 * ano interrompe: nunca devolve um total parcial como se fosse completo
 * (os anos que deram certo ficam no cache para a nova tentativa). */
export const buscarHistoricoPorAno = async (
  pedacos: PedacoAno[],
  modo: ModoFaixa,
  onAno: (feitos: number, atual: PedacoAno | null) => void,
  cancelado: () => boolean,
): Promise<HistoricoOrigem | null> => {
  const semEle: Map<string, SemEleCobrador>[] = [];
  const faixas: LinhaFaixa[] = [];
  const naFaixa: Map<string, RecebidoNaFaixa>[] = [];
  for (let i = 0; i < pedacos.length; i++) {
    if (cancelado()) return null;
    const p = pedacos[i];
    onAno(i, p);
    const [s, f, n] = await Promise.all([
      doCacheOuBusca(chaveSemEle(p.de, p.ate), () => rpcSemEle(p.de, p.ate)),
      doCacheOuBusca(chaveFaixas(p.de, p.ate), () => rpcFaixas(p.de, p.ate)),
      doCacheOuBusca(chaveNaFaixa(p.de, p.ate, modo), () =>
        rpcNaFaixa(p.de, p.ate, modo),
      ),
    ]);
    semEle.push(semElePorCobrador(s));
    faixas.push(...f);
    naFaixa.push(new Map(n));
  }
  if (cancelado()) return null;
  onAno(pedacos.length, null);
  return {
    semEle: juntarSemEle(semEle),
    faixas,
    naFaixa: juntarNaFaixa(naFaixa),
  };
};
