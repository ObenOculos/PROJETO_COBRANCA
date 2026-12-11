-- Item 139: cheque pre-datado so conta como recebido depois de compensado.
--
-- O financeiro baixa no Ciclone um cheque por vez, na data de vencimento do
-- cheque (forma 2). O Ciclone nao registra a compensacao, entao vale a data:
-- ate ela, a parte do titulo fica em valor_em_cheque -- ja esta dentro de
-- `desconto` (mesmo modelo de valor_perda, 20261130000006): o saldo fica zero
-- (ninguem cobra, nao e atraso) e nao entra em valor_recebido. Quando a data
-- chega, a proxima rodada do sync_financeiro.py passa o valor para recebido.
--
-- Funcoes e views: corpo de producao de 11/12/2026.

ALTER TABLE public."BANCO_DADOS"
  ADD COLUMN IF NOT EXISTS valor_em_cheque numeric,
  ADD COLUMN IF NOT EXISTS cheque_proximo_em date;

COMMENT ON COLUMN public."BANCO_DADOS".valor_em_cheque IS
  'Parte do desconto que e cheque pre-datado a compensar (item 139). Gravada pelo sync do Ciclone; NULL = nenhuma.';
COMMENT ON COLUMN public."BANCO_DADOS".cheque_proximo_em IS
  'Data do proximo cheque a compensar deste titulo (item 139). Gravada pelo sync do Ciclone.';

CREATE OR REPLACE VIEW public.banco_dados_clientes_ativos
WITH (security_invoker = on) AS
 SELECT b.nome_da_loja,
    b.data_lancamento,
    b.data_vencimento,
    b.valor_original,
    b.valor_reajustado,
    b.multa,
    b.juros_por_dia,
    b.multa_aplicada,
    b.juros_aplicado,
    b.valor_recebido,
    b.data_de_recebimento,
    b.dias_em_atraso,
    b.dias_carencia,
    b.desconto,
    b.acrescimo,
    b.multa_paga,
    b.juros_pago,
    b.tipo_de_cobranca,
    b.numero_titulo,
    b.parcela,
    b.id_parcela,
    b.status,
    b.cliente,
    b.documento,
    b.endereco,
    b.numero,
    b.bairro,
    b.complemento,
    b.cep,
    b.cidade,
    b.estado,
    b.obs,
    b.codigo_externo,
    b.descricao,
    b.venda_n,
    b.convenio,
    b.user_id,
    b.situacao,
    b.origem,
    b.valor_perda,
    b.valor_em_cheque,
    b.cheque_proximo_em
   FROM ("BANCO_DADOS" b
     LEFT JOIN saldo_por_documento s ON ((s.documento = b.documento)))
  WHERE COALESCE((s.saldo > 0.01), true);

CREATE OR REPLACE VIEW public.banco_dados_clientes_quitados
WITH (security_invoker = on) AS
 SELECT b.nome_da_loja,
    b.data_lancamento,
    b.data_vencimento,
    b.valor_original,
    b.valor_reajustado,
    b.multa,
    b.juros_por_dia,
    b.multa_aplicada,
    b.juros_aplicado,
    b.valor_recebido,
    b.data_de_recebimento,
    b.dias_em_atraso,
    b.dias_carencia,
    b.desconto,
    b.acrescimo,
    b.multa_paga,
    b.juros_pago,
    b.tipo_de_cobranca,
    b.numero_titulo,
    b.parcela,
    b.id_parcela,
    b.status,
    b.cliente,
    b.documento,
    b.endereco,
    b.numero,
    b.bairro,
    b.complemento,
    b.cep,
    b.cidade,
    b.estado,
    b.obs,
    b.codigo_externo,
    b.descricao,
    b.venda_n,
    b.convenio,
    b.user_id,
    b.situacao,
    b.origem,
    b.valor_perda,
    b.valor_em_cheque,
    b.cheque_proximo_em
   FROM ("BANCO_DADOS" b
     JOIN saldo_por_documento s ON ((s.documento = b.documento)))
  WHERE (s.saldo <= 0.01);

CREATE OR REPLACE FUNCTION public.carteira_mudancas_desde(p_dia date, p_collector uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_eu  uuid := public.app_current_user_id();
  v_cob uuid := COALESCE(p_collector, v_eu);
  v_fim timestamptz := ((p_dia + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo');
  v_res jsonb;
BEGIN
  IF v_eu IS NULL THEN
    RAISE EXCEPTION 'Sessão sem usuário.';
  END IF;
  IF v_cob IS DISTINCT FROM v_eu
     AND public.app_current_user_type() IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Só o gestor vê a carteira de outro cobrador.';
  END IF;
  IF p_dia IS NULL OR p_dia >= (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RAISE EXCEPTION 'Informe um dia já passado.';
  END IF;

  WITH dono_dia AS (
    SELECT DISTINCT ON (documento) documento, cobrador_novo_id AS dono
    FROM public.atribuicoes_historico
    WHERE assigned_at < v_fim
    ORDER BY documento, assigned_at DESC, id DESC
  ),
  meus_dia AS (
    SELECT documento FROM dono_dia WHERE dono::text = v_cob::text
  ),
  meus_hoje AS (
    SELECT DISTINCT documento FROM public."BANCO_DADOS" WHERE user_id = v_cob
  )
  SELECT jsonb_build_object(
    'entraram', COALESCE((
      SELECT jsonb_agg(h.documento ORDER BY h.documento)
      FROM meus_hoje h
      WHERE NOT EXISTS (SELECT 1 FROM meus_dia d WHERE d.documento = h.documento)
    ), '[]'::jsonb),
    'sairam', COALESCE((
      -- Só as colunas que as contas usam (sem endereço, obs etc.): ~1/3 do
      -- tamanho da linha inteira.
      SELECT jsonb_agg(jsonb_build_object(
               'id_parcela', b.id_parcela, 'documento', b.documento,
               'cliente', b.cliente, 'nome_da_loja', b.nome_da_loja,
               'data_lancamento', b.data_lancamento, 'data_vencimento', b.data_vencimento,
               'data_de_recebimento', b.data_de_recebimento,
               'valor_original', b.valor_original, 'valor_recebido', b.valor_recebido,
               'desconto', b.desconto, 'valor_perda', b.valor_perda,
               'valor_em_cheque', b.valor_em_cheque,
               'status', b.status, 'situacao', b.situacao,
               'numero_titulo', b.numero_titulo, 'parcela', b.parcela,
               'venda_n', b.venda_n, 'descricao', b.descricao,
               'tipo_de_cobranca', b.tipo_de_cobranca, 'origem', b.origem)
             ORDER BY b.id_parcela)
      FROM public."BANCO_DADOS" b
      -- Só o que as contas do mês fechado usam: vencimento nos 12 meses até
      -- p_dia (janela da inadimplência, que contém o mês da Previsão).
      WHERE b.data_vencimento::date BETWEEN p_dia - 366 AND p_dia
        AND b.documento IN (
        SELECT d.documento FROM meus_dia d
        WHERE NOT EXISTS (SELECT 1 FROM meus_hoje h WHERE h.documento = d.documento)
      )
    ), '[]'::jsonb)
  ) INTO v_res;

  RETURN v_res;
END;
$function$;

CREATE OR REPLACE FUNCTION public.safra_financiado(p_meses integer DEFAULT 24, p_lojas text[] DEFAULT NULL::text[])
 RETURNS TABLE(dim text, chave text, vendas integer, financiado numeric, pago numeric, desconto numeric, vencido numeric, a_vencer numeric, venceu numeric, sem_pagar numeric, renegociado numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  -- Inadimplente a partir de 3 dias de atraso: vencimento <= hoje - 3.
  v_corte date := v_hoje - 3;
  v_inicio date;
  v_fim_fluxo date;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver a safra do financiado.';
  END IF;
  IF p_meses IS NULL OR p_meses < 1 OR p_meses > 120 THEN
    RAISE EXCEPTION 'Período inválido (1 a 120 meses).';
  END IF;

  v_inicio := (date_trunc('month', v_hoje) - make_interval(months => p_meses - 1))::date;
  v_fim_fluxo := (date_trunc('month', v_hoje) + interval '6 months')::date;

  RETURN QUERY
  WITH parc AS (
    SELECT
      CASE WHEN b.tipo_titulo_erp IS NOT NULL
        THEN 'c|' || b.documento || '|' || b.numero_titulo::text
        ELSE 's|' || COALESCE(b.nome_da_loja, '') || '|' || b.documento || '|' || b.venda_n::text
      END AS venda,
      COALESCE(NULLIF(trim(b.nome_da_loja), ''), 'Sem loja') AS loja,
      to_char(b.data_lancamento, 'YYYY-MM') AS mes,
      b.data_vencimento AS venc,
      lower(trim(COALESCE(b.status, ''))) = 'renegociado' AS reneg,
      COALESCE(b.valor_original, 0) AS o,
      COALESCE(b.valor_recebido, 0) AS r,
      COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0) AS d,
      -- Cheque pré-datado a compensar (dentro do desconto): dinheiro a entrar.
      COALESCE(b.valor_em_cheque, 0) AS ch
    FROM "BANCO_DADOS" b
    WHERE b.data_lancamento BETWEEN v_inicio AND v_hoje
      AND b.documento IS NOT NULL
      AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado')
      AND (
        (b.tipo_titulo_erp IN (1, 2, 3, 4, 5) AND b.numero_titulo IS NOT NULL)
        OR (b.tipo_titulo_erp IS NULL AND b.descricao = 'Venda Crediário' AND b.venda_n IS NOT NULL)
      )
      AND (p_lojas IS NULL OR b.nome_da_loja = ANY (p_lojas))
  ),
  qtd AS (
    SELECT p.venda, count(*)::integer AS n FROM parc p GROUP BY p.venda
  ),
  x AS (
    SELECT
      p.*,
      CASE
        WHEN q.n <= 6 THEN q.n
        WHEN q.n <= 9 THEN 7
        WHEN q.n <= 12 THEN 10
        ELSE 13
      END AS faixa,
      GREATEST(p.o - p.r - p.d, 0) AS aberto,
      NOT p.reneg AND p.venc IS NOT NULL AND p.venc <= v_corte AS maturada,
      NOT p.reneg AND p.venc IS NOT NULL AND p.venc < v_hoje AS venc_passou
    FROM parc p
    JOIN qtd q ON q.venda = p.venda
  ),
  agg AS (
    SELECT
      g.dim, g.chave,
      count(DISTINCT g.venda)::integer AS vendas,
      sum(g.o) AS financiado,
      sum(g.r) AS pago,
      sum(GREATEST(g.d - g.ch, 0)) AS desconto,
      COALESCE(sum(g.aberto) FILTER (WHERE g.venc_passou), 0) AS vencido,
      COALESCE(sum(g.aberto) FILTER (WHERE NOT g.reneg AND NOT g.venc_passou), 0)
        + COALESCE(sum(g.ch), 0) AS a_vencer,
      COALESCE(sum(g.o) FILTER (WHERE g.maturada), 0) AS venceu,
      COALESCE(sum(g.aberto) FILTER (WHERE g.maturada), 0) AS sem_pagar,
      COALESCE(sum(g.aberto) FILTER (WHERE g.reneg), 0) AS renegociado
    FROM (
      SELECT 'total'::text AS dim, NULL::text AS chave, x.* FROM x
      UNION ALL SELECT 'mes', x.mes, x.* FROM x
      UNION ALL SELECT 'parcelas', x.faixa::text, x.* FROM x
      UNION ALL SELECT 'loja', x.loja, x.* FROM x
    ) g
    GROUP BY g.dim, g.chave
  ),
  -- Fluxo de caixa: a receber da carteira toda pelo vencimento.
  fluxo AS (
    SELECT
      CASE WHEN b.data_vencimento < v_hoje THEN 'vencido'
           ELSE to_char(b.data_vencimento, 'YYYY-MM') END AS chave,
      GREATEST(COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0)
               - (COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0)), 0) AS aberto,
      b.data_vencimento < v_hoje AS passou
    FROM "BANCO_DADOS" b
    WHERE b.data_vencimento IS NOT NULL
      AND b.data_vencimento < v_fim_fluxo
      AND b.documento IS NOT NULL
      AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND (p_lojas IS NULL OR b.nome_da_loja = ANY (p_lojas))
  )
  SELECT a.dim, a.chave, a.vendas,
    round(a.financiado, 2), round(a.pago, 2), round(a.desconto, 2),
    round(a.vencido, 2), round(a.a_vencer, 2), round(a.venceu, 2),
    round(a.sem_pagar, 2), round(a.renegociado, 2)
  FROM agg a
  UNION ALL
  SELECT 'fluxo', f.chave, NULL::integer,
    NULL::numeric, NULL::numeric, NULL::numeric,
    round(COALESCE(sum(f.aberto) FILTER (WHERE f.passou), 0), 2),
    round(COALESCE(sum(f.aberto) FILTER (WHERE NOT f.passou), 0), 2),
    NULL::numeric, NULL::numeric, NULL::numeric
  FROM fluxo f
  WHERE f.aberto > 0.01
  GROUP BY f.chave;
END;
$function$;

-- Coluna nova no retorno (em_cheque): precisa recriar e devolver o acesso.
DROP FUNCTION public.contas_receber_periodo(date, date, text[], text[], text);

CREATE OR REPLACE FUNCTION public.contas_receber_periodo(p_de date, p_ate date, p_lojas text[] DEFAULT NULL::text[], p_cobradores text[] DEFAULT NULL::text[], p_agrupar text DEFAULT 'dia'::text)
 RETURNS TABLE(chave text, titulo numeric, recebido_titulo numeric, a_receber numeric, a_receber_vencido numeric, clientes integer, recebido numeric, pago_no_dia numeric, ant_no_mes numeric, ant_fora numeric, atr_no_mes numeric, atr_fora numeric, em_cheque numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver o contas a receber da empresa.';
  END IF;
  IF p_de IS NULL OR p_ate IS NULL OR p_de > p_ate THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;
  IF p_agrupar NOT IN ('dia', 'total', 'cobrador') THEN
    RAISE EXCEPTION 'Agrupamento inválido.';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      b.documento AS doc,
      COALESCE(b.user_id::text, '') AS cob,
      COALESCE(b.valor_original, 0) AS o,
      COALESCE(b.valor_recebido, 0) AS r,
      GREATEST(COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0)
               - COALESCE(b.desconto, 0), 0) AS resto,
      -- Cheque pré-datado a compensar (dentro do desconto): nem pago nem a cobrar.
      COALESCE(b.valor_em_cheque, 0) AS cheque,
      -- Vencido = mesma regra da carteira (vencimento original < hoje).
      b.data_vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date AS vencida,
      b.data_de_recebimento AS dr,
      CASE extract(isodow FROM b.data_vencimento)
        WHEN 6 THEN b.data_vencimento + 2
        WHEN 7 THEN b.data_vencimento + 1
        ELSE b.data_vencimento
      END AS vs
    FROM "BANCO_DADOS" b
    WHERE b.data_vencimento IS NOT NULL
      AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND (p_lojas IS NULL OR b.nome_da_loja = ANY (p_lojas))
      AND (p_cobradores IS NULL OR COALESCE(b.user_id::text, '') = ANY (p_cobradores))
      -- Só o que pode cair no período: título vencendo nele ou pago nele.
      AND (
        b.data_vencimento BETWEEN p_de - 2 AND p_ate
        OR b.data_de_recebimento BETWEEN p_de AND p_ate
      )
  ),
  titulos AS (
    SELECT x.* FROM base x WHERE x.vs BETWEEN p_de AND p_ate
  ),
  pagos AS (
    SELECT
      x.*,
      date_trunc('month', x.vs) = date_trunc('month', x.dr) AS mesmo_mes
    FROM base x
    WHERE x.r > 0 AND x.dr BETWEEN p_de AND p_ate
  )
  -- Por dia
  SELECT
    d.dia::text,
    ROUND(COALESCE(t.titulo, 0), 2),
    ROUND(COALESCE(t.recebido_titulo, 0), 2),
    ROUND(COALESCE(t.a_receber, 0), 2),
    ROUND(COALESCE(t.a_receber_vencido, 0), 2),
    COALESCE(t.clientes, 0),
    ROUND(COALESCE(p.no_dia + p.ant_mes + p.ant_fora + p.atr_mes + p.atr_fora, 0), 2),
    ROUND(COALESCE(p.no_dia, 0), 2),
    ROUND(COALESCE(p.ant_mes, 0), 2),
    ROUND(COALESCE(p.ant_fora, 0), 2),
    ROUND(COALESCE(p.atr_mes, 0), 2),
    ROUND(COALESCE(p.atr_fora, 0), 2),
    ROUND(COALESCE(t.cheque, 0), 2)
  FROM (
    SELECT DISTINCT y.vs AS dia FROM titulos y
    UNION
    SELECT DISTINCT z.dr FROM pagos z
  ) d
  LEFT JOIN (
    SELECT y.vs AS dia, SUM(y.o) AS titulo, SUM(y.r) AS recebido_titulo,
           SUM(y.resto) AS a_receber,
           SUM(y.cheque) AS cheque,
           COALESCE(SUM(y.resto) FILTER (WHERE y.vencida), 0) AS a_receber_vencido,
           COUNT(DISTINCT y.doc) FILTER (WHERE y.resto > 0.01)::integer AS clientes
    FROM titulos y GROUP BY y.vs
  ) t ON t.dia = d.dia
  LEFT JOIN (
    SELECT z.dr AS dia,
      COALESCE(SUM(z.r) FILTER (WHERE z.dr = z.vs), 0) AS no_dia,
      COALESCE(SUM(z.r) FILTER (WHERE z.dr < z.vs AND z.mesmo_mes), 0) AS ant_mes,
      COALESCE(SUM(z.r) FILTER (WHERE z.dr < z.vs AND NOT z.mesmo_mes), 0) AS ant_fora,
      COALESCE(SUM(z.r) FILTER (WHERE z.dr > z.vs AND z.mesmo_mes), 0) AS atr_mes,
      COALESCE(SUM(z.r) FILTER (WHERE z.dr > z.vs AND NOT z.mesmo_mes), 0) AS atr_fora
    FROM pagos z GROUP BY z.dr
  ) p ON p.dia = d.dia
  WHERE p_agrupar = 'dia'

  UNION ALL

  -- Total do período (clientes distintos não se somam por dia)
  SELECT
    NULL::text,
    ROUND(COALESCE((SELECT SUM(y.o) FROM titulos y), 0), 2),
    ROUND(COALESCE((SELECT SUM(y.r) FROM titulos y), 0), 2),
    ROUND(COALESCE((SELECT SUM(y.resto) FROM titulos y), 0), 2),
    ROUND(COALESCE((SELECT SUM(y.resto) FROM titulos y WHERE y.vencida), 0), 2),
    (SELECT COUNT(DISTINCT y.doc) FILTER (WHERE y.resto > 0.01) FROM titulos y)::integer,
    ROUND(COALESCE((SELECT SUM(z.r) FROM pagos z), 0), 2),
    NULL, NULL, NULL, NULL, NULL,
    ROUND(COALESCE((SELECT SUM(y.cheque) FROM titulos y), 0), 2)
  WHERE p_agrupar = 'total'

  UNION ALL

  -- Por cobrador atual da parcela
  SELECT
    y.cob,
    ROUND(SUM(y.o), 2),
    ROUND(SUM(y.r), 2),
    ROUND(SUM(y.resto), 2),
    ROUND(COALESCE(SUM(y.resto) FILTER (WHERE y.vencida), 0), 2),
    (COUNT(DISTINCT y.doc) FILTER (WHERE y.resto > 0.01))::integer,
    NULL, NULL, NULL, NULL, NULL, NULL,
    ROUND(COALESCE(SUM(y.cheque), 0), 2)
  FROM titulos y
  WHERE p_agrupar = 'cobrador'
  GROUP BY y.cob;
END;
$function$;

REVOKE ALL ON FUNCTION public.contas_receber_periodo(date, date, text[], text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contas_receber_periodo(date, date, text[], text[], text) TO authenticated, service_role;
