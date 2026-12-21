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

const VERSAO = '0.3.0';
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
      pct: safraVenceu > 0 ? pct((safraSemPagar / safraVenceu) * 100) : 0,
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
