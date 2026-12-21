import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createMcpHandler, McpServer } from 'npm:@modelcontextprotocol/server@2.6.0';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { z } from 'zod';
import {
  atrasoPorIdade,
  FAIXAS_ATRASO,
  INADIMPLENCIA_MES_INICIAL,
  pctInadimplencia,
  pctRecuperacao,
  pontoDaRpc,
  type PontoInadimplencia,
} from '../../../src/filters/inadimplenciaHistorico.ts';
import { addDiasStr, diasEntreStr } from '../../../src/filters/periodo';

/**
 * Edge Function: conector MCP da Cobranca. O ChatGPT do gestor consulta o app por aqui.
 *
 * Plano em `docs/PLANO_CONECTOR_MCP.md` (receita do OPTISTOCK, no ar desde 18/12/2026).
 * A conversa acontece no ChatGPT dele (sem custo de API) e o ChatGPT chama as consultas
 * daqui. Tudo e SOMENTE LEITURA e devolve totais ja calculados, para a IA repetir o numero
 * e nao somar sozinha. Nada de dado de cliente (nome, CPF, telefone): decisao de 08/12,
 * LGPD -- os dados vao para a OpenAI.
 *
 * LEVE DE PROPOSITO (21/12, usuario: "nada muito pesado"): so consultas que o banco ja
 * entrega prontas e pequenas, como a aba Inadimplencia. Nada que carregue a base inteira
 * (166 mil parcelas): o plano do Supabase e o Micro e ja teve problema de egress e disco.
 *
 * Quem entra: so gestor (`users.type = 'manager'`, ligado ao login por `auth_user_id`).
 * O token e o de um login comum (o servidor OAuth do Supabase emite JWT de usuario). As
 * RPCs rodam com o token DELE: os guardas de gestor e a RLS valem como na tela. A chave do
 * projeto virou ES256 em 21/12 (o ChatGPT pede `openid`); a HS256 ficou como anterior e
 * NAO pode ser revogada: a anon key do app e JWT HS256.
 *
 * Por que o `deno.json` desvia modulos: as contas vem de `src/filters` (as MESMAS da tela).
 * So arquivos SEM dependencias do app (inadimplenciaHistorico -> periodo): o runtime nao
 * aceita import sem extensao (o Vite aceita), entao `periodo` tem a sua linha no
 * `deno.json`. Arquivo novo puxado -> linha nova, e conferir que nenhuma chave e comeco
 * de outra (o CLI troca por prefixo). Puxar algo que importe `../types` exige desviar o
 * cliente do navegador para `so-tipos.ts`, como no OPTISTOCK.
 */

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

/** Endereco publico (o que o ChatGPT enxerga). `MCP_BASE_URL` so para teste local. */
const BASE_PUBLICA = (Deno.env.get('MCP_BASE_URL') || SUPABASE_URL).replace(/\/$/, '');
const URL_MCP = `${BASE_PUBLICA}/functions/v1/mcp-cobranca`;
const URL_METADADOS = `${URL_MCP}/oauth-protected-resource`;

const VERSAO = '0.4.0';
/** Teto de linhas de cobranca_titulos_na_data (a RPC corta em 200). */
const MAX_TITULOS = 200;
/** Teto de dias de inadimplencia_posicao (a RPC recusa mais). */
const MAX_DIAS_POSICAO = 12;
/** Dias para uma parcela vencida "assentar" (o mesmo prazo da safra da tela). */
const DIAS_ASSENTAR = 30;
/** Teto do periodo e do historico: respostas pequenas e o banco leve. */
const MAX_DIAS = 400;
const MAX_MESES = 36;

function json(corpo: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json', ...extra },
  });
}

/** 401 com `WWW-Authenticate`: e o que faz o ChatGPT abrir o login (RFC 9728). */
function naoAutenticado(motivo: string): Response {
  return json({ error: motivo }, 401, {
    'WWW-Authenticate': `Bearer resource_metadata="${URL_METADADOS}"`,
  });
}

/** Metadados do recurso protegido: o login e o do Supabase Auth deste projeto. */
function metadadosOAuth(): Response {
  return json(
    {
      resource: URL_MCP,
      authorization_servers: [`${BASE_PUBLICA}/auth/v1`],
      bearer_methods_supported: ['header'],
      resource_name: 'Cobrança Focco',
    },
    200,
    { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' }
  );
}

// ── Utilitarios ─────────────────────────────────────────────────────────────

/** Periodo anterior de mesmo tamanho. COPIA de `periodoAnterior` em
 * src/filters/inadimplencia.ts (mudou la, muda aqui): importar aquele arquivo
 * puxaria a cadeia de tipos do app, e o deploy do CLI do Supabase troca os
 * nomes do import map por prefixo (`inadimplencia` casou com
 * `inadimplenciaHistorico`, 21/12). Por isso tambem os imports com `.ts`. */
const periodoAnterior = (de: string, ateEfetivo: string): { de: string; ate: string } => {
  const dias = diasEntreStr(de, ateEfetivo) + 1;
  return { de: addDiasStr(de, -dias), ate: addDiasStr(de, -1) };
};

/** Erro de pedido (parametro invalido): a mensagem vai inteira para a IA. */
class ErroPedido extends Error {}
/** Erro do banco: a IA diz que nao conseguiu o dado, sem estimar. */
class ErroFonte extends Error {}

const hojeSP = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const agoraSP = () => new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const reais = (n: number) => Math.round(n * 100) / 100;
const pct = (n: number) => Math.round(n * 10) / 10;

/** Meses entre dois AAAA-MM (inclusive). */
const mesesEntre = (de: string, ate: string): number => {
  const [y1, m1] = de.split('-').map(Number);
  const [y2, m2] = ate.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) + 1;
};

async function responderTool(fazer: () => Promise<unknown>) {
  try {
    return { content: [{ type: 'text' as const, text: JSON.stringify(await fazer()) }] };
  } catch (e) {
    console.error('mcp-cobranca:', String(e));
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text:
            e instanceof ErroPedido
              ? (e as Error).message
              : e instanceof ErroFonte
                ? `O banco não respondeu agora (${(e as Error).message}). Diga ao usuário que não conseguiu o dado; não estime.`
                : `Erro inesperado: ${String(e)}. Diga que não conseguiu o dado.`,
        },
      ],
    };
  }
}

/** Uma RPC com o token do gestor; erro vira ErroFonte. */
async function rpc<T>(db: SupabaseClient, nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(nome, args);
  if (error) throw new ErroFonte(`${nome}: ${error.message}`);
  return data as T;
}

const num = (v: unknown): number => Number(v ?? 0) || 0;

// ── Inadimplencia (mesmas RPCs e contas da aba Inadimplencia) ───────────────

interface PeriodoRpc {
  venceu: number | string | null;
  nao_pago: number | string | null;
  atraso_recente: number | string | null;
  base_recuperacao: number | string | null;
  recuperado: number | string | null;
  ate_efetivo: string;
  safra_venceu: number | string | null;
  safra_sem_pagar: number | string | null;
  no_prazo_venceu: number | string | null;
  no_prazo_aberto: number | string | null;
}

async function periodoDoBanco(db: SupabaseClient, de: string, ate: string, lojas?: string[]) {
  const linhas = await rpc<PeriodoRpc[]>(db, 'inadimplencia_periodo', {
    p_de: de,
    p_ate: ate,
    ...(lojas?.length ? { p_lojas: lojas } : {}),
  });
  const l = linhas?.[0];
  const venceu = num(l?.venceu);
  const naoPago = num(l?.nao_pago);
  const base = l?.base_recuperacao == null ? null : num(l.base_recuperacao);
  const recuperado = l?.recuperado == null ? null : num(l.recuperado);
  const safraVenceu = num(l?.safra_venceu);
  const safraSemPagar = num(l?.safra_sem_pagar);
  return {
    de,
    ate: String(l?.ate_efetivo ?? ate),
    venceu_no_periodo: reais(venceu),
    segue_sem_pagar: reais(naoPago),
    inadimplencia_do_periodo_pct: venceu > 0 ? pct((naoPago / venceu) * 100) : 0,
    atraso_recente_ate_2_dias: reais(num(l?.atraso_recente)),
    recuperacao: base == null
      ? null
      : {
          atraso_no_inicio: reais(base),
          recuperado: reais(recuperado ?? 0),
          pct: base > 0 ? pct(((recuperado ?? 0) / base) * 100) : 0,
        },
    safra_30_dias: {
      venceu_ha_30_dias_ou_mais: reais(safraVenceu),
      sem_pagar_30_dias_depois: reais(safraSemPagar),
      // Item 6 (gestor, 21/12): sem parcela com 30 dias de vencida, a safra
      // ainda nao tem tempo de avaliacao -- null, nunca "0% de inadimplencia".
      pct: safraVenceu > 0 ? pct((safraSemPagar / safraVenceu) * 100) : null,
      ...(safraVenceu > 0
        ? {}
        : {
            avaliacao:
              'Ainda sem tempo para avaliar: nenhuma parcela do período venceu há 30 dias ou mais. Não é inadimplência zero.',
          }),
      ainda_no_prazo_venceu: reais(num(l?.no_prazo_venceu)),
      ainda_no_prazo_em_aberto: reais(num(l?.no_prazo_aberto)),
    },
  };
}

async function historicoDoBanco(
  db: SupabaseClient,
  inicio: string,
  fim: string,
  lojas: string[] | undefined,
  agrupar: 'loja' | 'cobrador' | undefined
): Promise<PontoInadimplencia[]> {
  const linhas = await rpc<Parameters<typeof pontoDaRpc>[0][]>(db, 'inadimplencia_historico', {
    p_inicio: `${inicio}-01`,
    p_fim: `${fim}-01`,
    ...(lojas?.length ? { p_lojas: lojas } : {}),
    ...(agrupar ? { p_agrupar: agrupar } : {}),
  });
  return (linhas ?? []).map(pontoDaRpc);
}

/** Ponto do historico no formato da resposta (percentuais ja feitos). */
const pontoResposta = (p: PontoInadimplencia) => {
  const idade = atrasoPorIdade(p);
  return {
    dia_da_foto: p.dia,
    venceu_em_12_meses: reais(p.venceu),
    nao_pago: reais(p.naoPago),
    inadimplencia_pct: pct(pctInadimplencia(p)),
    em_atraso_por_idade: {
      ate_90_dias: reais(idade.ate90),
      de_91_a_365_dias: reais(idade.ate365),
      mais_de_1_ano: reais(idade.maisDeAno),
    },
    recuperacao_do_mes: {
      atraso_no_inicio_do_mes: reais(p.atrasoInicioMes),
      recuperado: reais(p.recuperadoMes),
      pct: pct(pctRecuperacao(p)),
    },
  };
};

async function nomesCobradores(db: SupabaseClient): Promise<Map<string, string>> {
  const { data, error } = await db.from('users').select('id, name');
  if (error) throw new ErroFonte(`users: ${error.message}`);
  return new Map((data ?? []).map((u: { id: string; name: string }) => [u.id, u.name]));
}

function validarPeriodo(de: string, ate: string) {
  const hoje = hojeSP();
  const fim = ate > hoje ? hoje : ate;
  if (de > fim) throw new ErroPedido('Período invertido: "de" depois de "até" (ou no futuro).');
  if (diasEntreStr(de, fim) > MAX_DIAS)
    throw new ErroPedido(`Período longo demais (máximo ${MAX_DIAS} dias). Use inadimplencia_mes_a_mes para séries longas.`);
  return { de, ate: fim, hoje };
}

async function inadimplenciaPeriodo(db: SupabaseClient, de: string, ate: string, lojas?: string[]) {
  const p = validarPeriodo(de, ate);
  const ant = periodoAnterior(p.de, p.ate);
  const mes = p.ate.slice(0, 7);
  const [atual, anterior, foto] = await Promise.all([
    periodoDoBanco(db, p.de, p.ate, lojas),
    periodoDoBanco(db, ant.de, ant.ate, lojas),
    historicoDoBanco(db, mes, mes, lojas, undefined),
  ]);
  const oficial = foto.filter((x) => x.chave == null).at(-1) ?? foto.at(-1) ?? null;
  return {
    fonte: 'Cobrança Focco › Resumo Geral › Inadimplência (mesmas funções do banco da tela)',
    consultado_em: agoraSP(),
    lojas: lojas?.length ? lojas : 'todas',
    numero_oficial: oficial
      ? {
          explicacao:
            'Foto de 12 meses: do que venceu nos últimos 12 meses (atraso a partir de 3 dias), quanto não foi pago. É o número oficial da tela.',
          ...pontoResposta(oficial),
        }
      : null,
    periodo: {
      explicacao:
        'Das parcelas que venceram no período, quanto segue sem pagar; recuperação = do atraso no início do período, quanto foi pago.',
      ...atual,
    },
    periodo_anterior_mesmo_tamanho: anterior,
    // 21/12: o ChatGPT comparou dez/26 (vencido ha dias) com 10-30/nov e
    // concluiu que o atraso recente piorou. Aviso so de texto, sem conta nova.
    ...(diasEntreStr(p.ate, p.hoje) < DIAS_ASSENTAR
      ? {
          aviso_comparacao:
            `O período termina há menos de ${DIAS_ASSENTAR} dias: muitas parcelas venceram agora e ainda vão ser pagas. ` +
            'Por isso "segue sem pagar" deste período tende a ficar ACIMA do período anterior, que já teve mais tempo para receber. ' +
            'NÃO conclua que o atraso piorou comparando os dois. Para comparar de forma justa use o número oficial (foto de 12 meses), ' +
            `a safra de ${DIAS_ASSENTAR} dias ou inadimplencia_mes_a_mes. Se citar a comparação, avise que o período atual ainda não assentou.`,
        }
      : {}),
  };
}

async function inadimplenciaMesAMes(
  db: SupabaseClient,
  inicio: string,
  fim: string,
  agrupar: 'loja' | 'cobrador' | undefined,
  lojas?: string[]
) {
  const mesHoje = hojeSP().slice(0, 7);
  const ini = inicio < INADIMPLENCIA_MES_INICIAL ? INADIMPLENCIA_MES_INICIAL : inicio;
  const f = fim > mesHoje ? mesHoje : fim;
  if (ini > f) throw new ErroPedido('Meses invertidos: "inicio" depois de "fim".');
  if (mesesEntre(ini, f) > MAX_MESES)
    throw new ErroPedido(`No máximo ${MAX_MESES} meses por consulta.`);
  const pontos = await historicoDoBanco(db, ini, f, lojas, agrupar);
  const nomes = agrupar === 'cobrador' ? await nomesCobradores(db) : null;
  const chaveLegivel = (c: string | null) =>
    agrupar === 'cobrador'
      ? c == null
        ? 'Sem cobrador'
        : (nomes?.get(c) ?? 'Cobrador desconhecido')
      : (c ?? 'Sem loja');
  return {
    fonte: 'Cobrança Focco › Resumo Geral › Inadimplência (histórico mês a mês)',
    consultado_em: agoraSP(),
    explicacao:
      'Um ponto por mês: foto no último dia do mês (no mês atual, hoje). Inadimplência = do que venceu em 12 meses, quanto não foi pago. Recuperação = do atraso no início do mês, quanto foi pago no mês.',
    agrupado_por: agrupar ?? 'empresa',
    lojas: lojas?.length ? lojas : 'todas',
    meses: pontos.map((p) => ({
      ...(agrupar ? { [agrupar]: chaveLegivel(p.chave) } : {}),
      ...pontoResposta(p),
    })),
  };
}

// ── Posicao em dias quaisquer (RPC inadimplencia_posicao, 21/12) ────────────

async function inadimplenciaNaData(
  db: SupabaseClient,
  dias: string[],
  agrupar: 'loja' | 'cobrador' | undefined,
  lojas?: string[]
) {
  const hoje = hojeSP();
  const pedidos = [...new Set(dias)];
  if (pedidos.length === 0) throw new ErroPedido('Informe ao menos um dia.');
  if (pedidos.length > MAX_DIAS_POSICAO)
    throw new ErroPedido(`No máximo ${MAX_DIAS_POSICAO} dias por consulta.`);
  const linhas = await rpc<Parameters<typeof pontoDaRpc>[0][]>(db, 'inadimplencia_posicao', {
    p_dias: pedidos,
    ...(lojas?.length ? { p_lojas: lojas } : {}),
    ...(agrupar ? { p_agrupar: agrupar } : {}),
  });
  const nomes = agrupar === 'cobrador' ? await nomesCobradores(db) : null;
  const chaveLegivel = (c: string | null) =>
    agrupar === 'cobrador'
      ? c == null
        ? 'Sem cobrador'
        : (nomes?.get(c) ?? 'Cobrador desconhecido')
      : (c ?? 'Sem loja');
  const posicoes = (linhas ?? []).map(pontoDaRpc).map((p) => {
    const idade = atrasoPorIdade(p);
    return {
      data_efetiva: p.dia,
      ...(agrupar ? { [agrupar]: chaveLegivel(p.chave) } : {}),
      origem: p.fonte === 'hoje' ? 'calculada hoje' : 'reconstruída pelas datas de pagamento',
      venceu_nos_12_meses: reais(p.venceu),
      sem_pagamento_na_data: reais(p.naoPago),
      inadimplencia_pct: pct(pctInadimplencia(p)),
      atraso_por_faixa: Object.fromEntries(
        FAIXAS_ATRASO.map((f) => [f.rotulo, reais(p.faixas[f.chave])])
      ),
      atraso_por_idade: {
        ate_90_dias: reais(idade.ate90),
        de_91_a_365_dias: reais(idade.ate365),
        mais_de_1_ano: reais(idade.maisDeAno),
      },
      recuperacao_do_dia_1_ate_a_data: {
        atraso_no_fim_do_mes_anterior: reais(p.atrasoInicioMes),
        recuperado: reais(p.recuperadoMes),
        pct: pct(pctRecuperacao(p)),
      },
    };
  });
  const futuros = pedidos.filter((d) => d > hoje);
  return {
    fonte: 'Cobrança Focco › Inadimplência › Posição na data (função inadimplencia_posicao)',
    consultado_em: agoraSP(),
    explicacao:
      'Fotografia de cada dia pedido considerando SÓ os pagamentos feitos até aquele dia: um título atrasado ' +
      'na data e pago depois continua atrasado na foto. Inadimplência = do que venceu entre 365 e 3 dias antes ' +
      'da data, quanto estava sem pagamento na data (atraso a partir de 3 dias). Faixas = todo o atraso por ' +
      'idade (mais de 1 ano fica fora do % oficial). Recuperação = do atraso que existia no fim do mês ' +
      'anterior, quanto foi pago do dia 1 até a data. Todas as datas pelo MESMO método, comparáveis entre si.',
    limite:
      'Dias passados são reconstruídos pelas datas de pagamento. Parcela paga em parte antes da data e quitada ' +
      'depois conta como inteira em aberto, então a reconstrução pode ficar um pouco acima da foto real do dia ' +
      '(em 20/12/2026: 19,3% reconstruído contra 19,4% gravado). Por cobrador = cobrador atual do título.',
    ...(futuros.length
      ? { aviso: `Dias no futuro viraram hoje (${hoje}): ${futuros.join(', ')}.` }
      : {}),
    agrupado_por: agrupar ?? 'empresa',
    lojas: lojas?.length ? lojas : 'todas',
    posicoes,
  };
}

// ── Titulos um a um (RPC cobranca_titulos_na_data, 21/12, item 2) ──────────

const FAIXAS = ['3-30', '31-60', '61-90', '91-180', '181-365', '365+'] as const;

interface TituloRpc {
  dia: string;
  codigo_cliente: number | null;
  loja: string | null;
  id_parcela: number;
  numero_titulo: number | null;
  parcela: number | null;
  venda: number | null;
  emissao: string | null;
  vencimento: string;
  valor_original: number | string;
  desconto: number | string;
  recebido_ate_dia: number | string;
  saldo_no_dia: number | string;
  dias_atraso: number;
  faixa: string;
  ultimo_pagamento_ate_dia: string | null;
  quitado_depois_em: string | null;
  cobrador_id: string | null;
  situacao: string | null;
  total_titulos: number;
  total_saldo: number | string;
}

/** Id do cobrador pelo nome (o ChatGPT fala o nome). */
function cobradorPorNome(nomes: Map<string, string>, nome: string): string {
  const alvo = nome.trim().toLowerCase();
  if (alvo === 'sem cobrador' || alvo === 'sem') return 'sem';
  const achados = [...nomes].filter(([, n]) => n.toLowerCase().includes(alvo));
  if (achados.length === 1) return achados[0][0];
  if (achados.length === 0) throw new ErroPedido(`Nenhum cobrador com o nome "${nome}".`);
  throw new ErroPedido(
    `Mais de um cobrador com "${nome}": ${achados.map(([, n]) => n).join(', ')}. Use o nome completo.`
  );
}

async function titulosNaData(
  db: SupabaseClient,
  a: {
    dia?: string;
    escopo?: 'oficial' | 'todo';
    lojas?: string[];
    cobrador?: string;
    faixa?: (typeof FAIXAS)[number];
    codigo_cliente?: number;
    limite?: number;
  }
) {
  const nomes = await nomesCobradores(db);
  const linhas = await rpc<TituloRpc[]>(db, 'cobranca_titulos_na_data', {
    p_dia: a.dia ?? hojeSP(),
    p_escopo: a.escopo ?? 'oficial',
    ...(a.lojas?.length ? { p_lojas: a.lojas } : {}),
    ...(a.cobrador ? { p_cobrador: cobradorPorNome(nomes, a.cobrador) } : {}),
    ...(a.faixa ? { p_faixa: a.faixa } : {}),
    ...(a.codigo_cliente ? { p_codigo_cliente: a.codigo_cliente } : {}),
    p_limite: Math.min(a.limite ?? 50, MAX_TITULOS),
  });
  const l0 = linhas?.[0];
  const listado = (linhas ?? []).reduce((s, l) => s + num(l.saldo_no_dia), 0);
  return {
    fonte: 'Cobrança Focco › títulos em atraso na data (função cobranca_titulos_na_data)',
    consultado_em: agoraSP(),
    data_efetiva: l0?.dia ?? (a.dia && a.dia < hojeSP() ? a.dia : hojeSP()),
    escopo:
      (a.escopo ?? 'oficial') === 'oficial'
        ? 'oficial: vencidos entre 365 e 3 dias antes da data (o % oficial)'
        : 'todo o atraso (inclui mais de 1 ano)',
    filtros: {
      lojas: a.lojas?.length ? a.lojas : 'todas',
      cobrador: a.cobrador ?? 'todos',
      faixa: a.faixa ?? 'todas',
      ...(a.codigo_cliente ? { codigo_cliente: `#${a.codigo_cliente}` } : {}),
    },
    explicacao:
      'Títulos em aberto NA DATA, contando só os pagamentos feitos até ela (pago depois continua aberto; ' +
      '"quitado_depois_em" mostra quando). Saldo = original − desconto − recebido até a data. ' +
      'Sem filtro, a soma de TODOS os títulos (total_do_filtro) é o "sem pagamento na data" de ' +
      'inadimplencia_na_data no mesmo dia. Os títulos listados são os de maior saldo.',
    privacidade:
      'O cliente aparece só pelo código (#número): não há nome, CPF/CNPJ, endereço nem telefone. ' +
      'Para ver quem é, o gestor busca "#número" no app. Não tente descobrir a identidade.',
    total_do_filtro: {
      titulos: Number(l0?.total_titulos ?? 0),
      saldo: reais(num(l0?.total_saldo)),
    },
    listados: { titulos: linhas?.length ?? 0, saldo: reais(listado) },
    titulos: (linhas ?? []).map((l) => ({
      cliente: l.codigo_cliente != null ? `#${l.codigo_cliente}` : 'sem cadastro',
      loja: l.loja,
      id_parcela: l.id_parcela,
      titulo: l.numero_titulo,
      parcela: l.parcela,
      venda: l.venda,
      emissao: l.emissao,
      vencimento: l.vencimento,
      valor_original: reais(num(l.valor_original)),
      desconto: reais(num(l.desconto)),
      recebido_ate_a_data: reais(num(l.recebido_ate_dia)),
      saldo_na_data: reais(num(l.saldo_no_dia)),
      dias_de_atraso: l.dias_atraso,
      faixa: l.faixa,
      ultimo_pagamento_ate_a_data: l.ultimo_pagamento_ate_dia,
      quitado_depois_em: l.quitado_depois_em,
      cobrador: l.cobrador_id ? (nomes.get(l.cobrador_id) ?? 'Cobrador desconhecido') : 'Sem cobrador',
      situacao: l.situacao,
    })),
  };
}

// ── Recuperacao por periodo (RPC recuperacao_periodo, 21/12, item 4) ───────

interface RecuperacaoRpc {
  chave: string | null;
  origem: string | null;
  base_atraso: number | string;
  recuperado: number | string;
  ate_efetivo: string;
}

async function recuperacaoPeriodo(
  db: SupabaseClient,
  de: string,
  ate: string,
  agrupar: 'loja' | 'cobrador' | 'faixa' | undefined,
  lojas?: string[]
) {
  const p = validarPeriodo(de, ate);
  const linhas = await rpc<RecuperacaoRpc[]>(db, 'recuperacao_periodo', {
    p_de: p.de,
    p_ate: p.ate,
    ...(lojas?.length ? { p_lojas: lojas } : {}),
    ...(agrupar ? { p_agrupar: agrupar } : {}),
  });
  const nomes = agrupar === 'cobrador' ? await nomesCobradores(db) : null;
  // Por cobrador a RPC separa "pelo historico" e "cobrador atual": junta aqui.
  const grupos = new Map<string, { base: number; rec: number; baseAtual: number }>();
  for (const l of linhas ?? []) {
    const nome =
      agrupar === 'cobrador'
        ? l.chave == null
          ? 'Sem cobrador'
          : (nomes?.get(l.chave) ?? 'Cobrador desconhecido')
        : (l.chave ?? 'empresa');
    const g = grupos.get(nome) ?? { base: 0, rec: 0, baseAtual: 0 };
    g.base += num(l.base_atraso);
    g.rec += num(l.recuperado);
    if (l.origem === 'atual') g.baseAtual += num(l.base_atraso);
    grupos.set(nome, g);
  }
  const ordem: readonly string[] | null = agrupar === 'faixa' ? FAIXAS : null;
  const itens = [...grupos]
    .sort(([na, ga], [nb, gb]) =>
      ordem
        ? ordem.indexOf(na) - ordem.indexOf(nb)
        : gb.base - ga.base
    )
    .map(([nome, g]) => ({
      [agrupar ?? 'grupo']: nome,
      atraso_no_inicio: reais(g.base),
      recuperado: reais(g.rec),
      recuperacao_pct: g.base > 0 ? pct((g.rec / g.base) * 100) : 0,
      ...(agrupar === 'cobrador' && g.baseAtual > 0.005
        ? { parte_pelo_cobrador_atual: reais(g.baseAtual) }
        : {}),
    }));
  const base = [...grupos.values()].reduce((s, g) => s + g.base, 0);
  const rec = [...grupos.values()].reduce((s, g) => s + g.rec, 0);
  return {
    fonte: 'Cobrança Focco › recuperação do período (função recuperacao_periodo)',
    consultado_em: agoraSP(),
    periodo: { de: p.de, ate: linhas?.[0]?.ate_efetivo ?? p.ate },
    lojas: lojas?.length ? lojas : 'todas',
    explicacao:
      'Atraso no início = saldo em atraso (3+ dias) no dia anterior ao início, só com pagamentos até ' +
      'aquele dia. Recuperado = quanto desse saldo foi pago até o fim do período. ' +
      (agrupar === 'faixa' ? 'Faixa = idade do atraso no início do período. ' : '') +
      (agrupar === 'cobrador'
        ? 'Cobrador = quem estava com o cliente no início do período (histórico de atribuições, ' +
          'desde 18/05/2026); "parte_pelo_cobrador_atual" = clientes sem histórico, contados pelo ' +
          'cobrador de hoje. Recuperado é de quem tinha a carteira, não de quem registrou o pagamento. '
        : '') +
      'Os grupos somam o total da empresa.',
    total: {
      atraso_no_inicio: reais(base),
      recuperado: reais(rec),
      recuperacao_pct: base > 0 ? pct((rec / base) * 100) : 0,
    },
    ...(agrupar ? { por: itens } : {}),
  };
}

// ── Servidor MCP ─────────────────────────────────────────────────────────────

function montarServidor(db: SupabaseClient) {
  const server = new McpServer({ name: 'cobranca-focco', version: VERSAO });
  const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'AAAA-MM-DD');
  const mes = z.string().regex(/^\d{4}-\d{2}$/, 'AAAA-MM');
  const lojas = z
    .array(z.string())
    .optional()
    .describe('Nomes das lojas, como aparecem na Cobrança. Vazio = todas.');

  server.registerTool(
    'inadimplencia',
    {
      title: 'Inadimplência e recuperação de um período',
      description:
        'Inadimplência da cobrança da Focco num período, igual à aba Inadimplência do Resumo ' +
        'Geral: (1) número oficial = foto de 12 meses no fim do período (do que venceu em 12 ' +
        'meses, quanto não foi pago, em R$ e %, com o atraso por idade); (2) do que venceu no ' +
        'período, quanto segue sem pagar; (3) recuperação = do atraso no início do período, ' +
        'quanto foi pago; (4) safra de 30 dias; e o período anterior de mesmo tamanho para ' +
        'comparar. Use para "como está a inadimplência", "melhorou ou piorou", "quanto ' +
        'recuperamos". Mês atual: de = dia 1, ate = hoje. "Segue sem pagar" é o saldo de HOJE: ' +
        'para a posição histórica de um dia (só pagamentos até ele) use inadimplencia_na_data. ' +
        'Os números já vêm calculados: ' +
        'repita e cite o período e a fonte; não some nem estime. Se vier aviso_comparacao, siga-o. ' +
        'Use só os números desta consulta: não acrescente fatos de fora (licenças, férias, motivos, histórico de pessoas) e, se quiser levantar uma hipótese, diga que é hipótese ' +
        'a confirmar no app. Máximo de 400 dias.',
      inputSchema: z.object({
        de: data.describe('Primeiro dia, AAAA-MM-DD.'),
        ate: data.describe('Último dia, AAAA-MM-DD (até hoje).'),
        lojas,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ de, ate, lojas }) => responderTool(() => inadimplenciaPeriodo(db, de, ate, lojas))
  );

  server.registerTool(
    'inadimplencia_mes_a_mes',
    {
      title: 'Inadimplência mês a mês (empresa, por loja ou por cobrador)',
      description:
        'Série mensal da inadimplência (foto de 12 meses no fim de cada mês) e da recuperação ' +
        'do mês, igual ao gráfico e à tabela da aba Inadimplência. Pode vir da empresa inteira, ' +
        'por loja ou por cobrador. Use para tendência ("como evoluiu este ano"), ranking ' +
        '("qual loja/cobrador está pior") e comparação entre meses. Os percentuais já vêm ' +
        `calculados: repita, não some nem estime. Histórico desde ${INADIMPLENCIA_MES_INICIAL}, ` +
        `no máximo ${MAX_MESES} meses por consulta. O mês atual vale até hoje (parcial). ` +
        'Use só os números desta consulta: não acrescente fatos de fora (licenças, férias, motivos, histórico de pessoas) e, se quiser levantar uma hipótese, diga que é hipótese ' +
        'a confirmar no app.',
      inputSchema: z.object({
        inicio: mes.describe('Primeiro mês, AAAA-MM.'),
        fim: mes.describe('Último mês, AAAA-MM (o mês atual vale até hoje).'),
        agrupar: z
          .enum(['loja', 'cobrador'])
          .optional()
          .describe('Quebra por loja ou por cobrador. Vazio = empresa inteira.'),
        lojas,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ inicio, fim, agrupar, lojas }) =>
      responderTool(() => inadimplenciaMesAMes(db, inicio, fim, agrupar, lojas))
  );

  server.registerTool(
    'inadimplencia_na_data',
    {
      title: 'Posição da inadimplência em dias escolhidos',
      description:
        'Fotografia histórica da inadimplência em dias exatos (ex.: 20/10, 20/11 e 20/12), contando SÓ ' +
        'os pagamentos feitos até cada dia. Para cada dia: valor vencido nos 12 meses anteriores, quanto ' +
        'estava sem pagamento naquela data, % de inadimplência (atraso a partir de 3 dias), atraso por ' +
        'faixa de idade (mais de 1 ano separado), recuperação do dia 1 até a data e a data efetiva. Use ' +
        'para comparar meses no MESMO corte ("como estávamos no dia 20 de cada mês"), em vez de ' +
        'inadimplencia (que mede o saldo de hoje) ou inadimplencia_mes_a_mes (fim de mês). Pode vir da ' +
        'empresa, por loja ou por cobrador. Os números já vêm calculados: repita, cite a data efetiva e o ' +
        'limite da reconstrução; não some nem estime. ' +
        `No máximo ${MAX_DIAS_POSICAO} dias por consulta. ` +
        'Use só os números desta consulta: não acrescente fatos de fora (licenças, férias, motivos, histórico de pessoas) e, se quiser levantar uma hipótese, diga que é hipótese a confirmar no app.',
      inputSchema: z.object({
        dias: z
          .array(data)
          .min(1)
          .max(MAX_DIAS_POSICAO)
          .describe('Dias da fotografia, AAAA-MM-DD (ex.: ["2026-10-20","2026-11-20","2026-12-20"]).'),
        agrupar: z
          .enum(['loja', 'cobrador'])
          .optional()
          .describe('Quebra por loja ou por cobrador. Vazio = empresa inteira.'),
        lojas,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ dias, agrupar, lojas }) =>
      responderTool(() => inadimplenciaNaData(db, dias, agrupar, lojas))
  );

  server.registerTool(
    'titulos_em_atraso_na_data',
    {
      title: 'Títulos em atraso numa data, um a um',
      description:
        'Lista os títulos/parcelas em aberto numa data (contando só os pagamentos até ela), um a um: ' +
        'código do cliente (#número), loja, título, parcela, venda, emissão, vencimento, valor original, ' +
        'desconto, recebido até a data, saldo, dias de atraso, faixa, último pagamento até a data, quando ' +
        'foi quitado depois e cobrador. Traz o total do filtro inteiro, que confere com ' +
        'inadimplencia_na_data. Filtra por loja, cobrador (nome), faixa e código do cliente. Use para ' +
        '"quais títulos compõem esse atraso", "maiores devedores", "títulos do cobrador X acima de 1 ano". ' +
        'O cliente vem SÓ pelo código: não há nome nem CPF/CNPJ (LGPD); diga ao gestor para buscar ' +
        '"#número" no app. Lista os de maior saldo, no máximo ' + MAX_TITULOS + ' por chamada. ' +
        'Use só os números desta consulta: não acrescente fatos de fora (licenças, férias, motivos, histórico de pessoas) e, se quiser levantar uma hipótese, diga que é hipótese a confirmar no app.',
      inputSchema: z.object({
        dia: data.optional().describe('Data da posição, AAAA-MM-DD. Vazio = hoje.'),
        escopo: z
          .enum(['oficial', 'todo'])
          .optional()
          .describe('oficial = só os 12 meses do % oficial (padrão); todo = inclui atraso de mais de 1 ano.'),
        lojas,
        cobrador: z.string().optional().describe('Nome do cobrador, ou "sem cobrador".'),
        faixa: z.enum(FAIXAS).optional().describe('Faixa de dias de atraso na data.'),
        codigo_cliente: z.number().int().positive().optional().describe('Código do cliente, sem o #.'),
        limite: z.number().int().min(1).max(MAX_TITULOS).optional().describe('Quantos títulos listar (padrão 50).'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (a) => responderTool(() => titulosNaData(db, a))
  );

  server.registerTool(
    'recuperacao_periodo',
    {
      title: 'Recuperação de um período (por loja, cobrador da época ou faixa)',
      description:
        'Para qualquer período: atraso que existia no início, quanto dele foi recuperado até o fim e o %. ' +
        'Pode separar por loja, por cobrador (quem estava com o cliente no início do período, tratando ' +
        'transferências de carteira) ou por faixa de atraso. Os grupos somam o total da empresa, que é a ' +
        'recuperação da consulta inadimplencia. Use para "quanto cada cobrador recuperou da carteira ' +
        'dele", "recuperamos mais dívida nova ou antiga". Máximo de 400 dias. ' +
        'Use só os números desta consulta: não acrescente fatos de fora (licenças, férias, motivos, histórico de pessoas) e, se quiser levantar uma hipótese, diga que é hipótese a confirmar no app.',
      inputSchema: z.object({
        de: data.describe('Primeiro dia, AAAA-MM-DD.'),
        ate: data.describe('Último dia, AAAA-MM-DD (até hoje).'),
        agrupar: z.enum(['loja', 'cobrador', 'faixa']).optional().describe('Vazio = só o total.'),
        lojas,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ de, ate, agrupar, lojas }) =>
      responderTool(() => recuperacaoPeriodo(db, de, ate, agrupar, lojas))
  );

  return server;
}

Deno.serve(async (req) => {
  // Publico: e o que o ChatGPT le ANTES de ter token.
  const caminho = new URL(req.url).pathname;
  if (caminho.endsWith('/oauth-protected-resource')) {
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
      });
    }
    return metadadosOAuth();
  }

  const auth = req.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return naoAutenticado('Token não fornecido.');
  const token = auth.slice('Bearer '.length);

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
    error,
  } = await admin.auth.getUser(token);
  if (error || !user) return naoAutenticado('Token inválido ou vencido.');

  // Mesma regra das telas do gestor: so `manager` ativo.
  const { data: perfil } = await admin
    .from('users')
    .select('type, active')
    .eq('auth_user_id', user.id)
    .maybeSingle();
  if (perfil?.type !== 'manager' || perfil?.active === false) {
    return json({ error: 'Acesso negado. Só o gestor usa o conector.' }, 403);
  }

  // Cliente com o token do gestor: as RPCs passam pelos mesmos guardas da tela.
  const db = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Servidor novo por requisicao: a Edge Function nao guarda estado entre chamadas.
  const handler = createMcpHandler(() => montarServidor(db));
  return handler.fetch(req);
});
