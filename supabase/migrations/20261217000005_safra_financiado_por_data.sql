-- Financiado (17/12): filtro por data da venda (De/Ate e os atalhos do
-- Resumo Geral), no lugar de "ultimos 12/24/36 meses". Mesmo corpo de
-- producao de safra_financiado(p_meses, p_lojas) (pg_get_functiondef em
-- 17/12), trocando so o recorte: data_lancamento entre p_de e p_ate (ate
-- hoje). O fluxo de caixa (a receber pelo vencimento) continua sendo a
-- carteira toda, sem depender da data da venda.
--
-- A versao antiga (p_meses) fica ate o front novo ser publicado: o app em
-- producao ainda a chama. Retirar numa migration depois do push.

CREATE OR REPLACE FUNCTION public.safra_financiado(p_de date, p_ate date, p_lojas text[] DEFAULT NULL::text[])
 RETURNS TABLE(dim text, chave text, vendas integer, financiado numeric, pago numeric, desconto numeric, vencido numeric, a_vencer numeric, venceu numeric, sem_pagar numeric, renegociado numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  -- Inadimplente a partir de 3 dias de atraso: vencimento <= hoje - 3.
  v_corte date := v_hoje - 3;
  -- Venda futura nao existe: o fim para em hoje.
  v_fim date := LEAST(p_ate, (now() AT TIME ZONE 'America/Sao_Paulo')::date);
  v_fim_fluxo date;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver a safra do financiado.';
  END IF;
  IF p_de IS NULL OR p_ate IS NULL OR p_de > p_ate THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;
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
    WHERE b.data_lancamento BETWEEN p_de AND v_fim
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

GRANT EXECUTE ON FUNCTION public.safra_financiado(date, date, text[]) TO authenticated;
