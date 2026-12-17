-- Financiado (17/12): lista das vendas por tras de uma linha das tabelas da
-- safra (mes da venda, loja ou quantidade de parcelas). Mesma regra de
-- safra_financiado(p_de, p_ate, p_lojas) (migration 20261217000005): mesmas
-- parcelas, mesma chave de venda, mesmas contas de pago / vencido / a vencer /
-- sem pagar -- a soma da lista completa bate com a linha da tabela.
--
-- p_dim/p_chave: 'mes' + 'YYYY-MM', 'loja' + nome (ou 'Sem loja'),
-- 'parcelas' + faixa ('1'..'6', '7' = 7 a 9x, '10' = 10 a 12x, '13' = 13x+),
-- 'total' (sem recorte). p_filtro: 'todos' | 'vencido' | 'pago' |
-- 'a_vencer'. p_busca: parte do nome ou documento. Paginada: p_limite
-- vendas a partir de p_offset (maior primeiro pelo filtro, desempate pela
-- chave da venda: ordem unica) e o total que passou (total_vendas).

CREATE OR REPLACE FUNCTION public.safra_financiado_vendas(
  p_de date,
  p_ate date,
  p_dim text,
  p_chave text DEFAULT NULL,
  p_lojas text[] DEFAULT NULL,
  p_filtro text DEFAULT 'todos',
  p_busca text DEFAULT NULL,
  p_limite integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE(
  venda text,
  documento text,
  cliente text,
  loja text,
  data_venda date,
  parcelas integer,
  financiado numeric,
  pago numeric,
  desconto numeric,
  vencido numeric,
  a_vencer numeric,
  renegociado numeric,
  dias_atraso integer,
  detalhe jsonb,
  total_vendas integer
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_fim date := LEAST(p_ate, (now() AT TIME ZONE 'America/Sao_Paulo')::date);
  v_busca text := NULLIF(trim(COALESCE(p_busca, '')), '');
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver a safra do financiado.';
  END IF;
  IF p_de IS NULL OR p_ate IS NULL OR p_de > p_ate THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;
  IF p_dim IS NULL OR p_dim NOT IN ('total', 'mes', 'loja', 'parcelas') THEN
    RAISE EXCEPTION 'Recorte inválido.';
  END IF;
  IF p_filtro IS NULL OR p_filtro NOT IN ('todos', 'vencido', 'pago', 'a_vencer') THEN
    RAISE EXCEPTION 'Filtro inválido.';
  END IF;
  IF p_limite IS NULL OR p_limite < 1 OR p_limite > 1000 THEN
    RAISE EXCEPTION 'Limite inválido (1 a 1000).';
  END IF;
  IF p_offset IS NULL OR p_offset < 0 THEN
    RAISE EXCEPTION 'Página inválida.';
  END IF;

  RETURN QUERY
  WITH parc AS (
    SELECT
      CASE WHEN b.tipo_titulo_erp IS NOT NULL
        THEN 'c|' || b.documento || '|' || b.numero_titulo::text
        ELSE 's|' || COALESCE(b.nome_da_loja, '') || '|' || b.documento || '|' || b.venda_n::text
      END AS venda,
      b.documento AS doc,
      b.cliente AS nome,
      COALESCE(NULLIF(trim(b.nome_da_loja), ''), 'Sem loja') AS loja,
      b.data_lancamento AS dia,
      to_char(b.data_lancamento, 'YYYY-MM') AS mes,
      b.data_vencimento AS venc,
      b.parcela AS num,
      lower(trim(COALESCE(b.status, ''))) = 'renegociado' AS reneg,
      COALESCE(b.valor_original, 0) AS o,
      COALESCE(b.valor_recebido, 0) AS r,
      COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0) AS d,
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
      q.n,
      CASE
        WHEN q.n <= 6 THEN q.n
        WHEN q.n <= 9 THEN 7
        WHEN q.n <= 12 THEN 10
        ELSE 13
      END AS faixa,
      GREATEST(p.o - p.r - p.d, 0) AS aberto,
      NOT p.reneg AND p.venc IS NOT NULL AND p.venc < v_hoje AS venc_passou
    FROM parc p
    JOIN qtd q ON q.venda = p.venda
  ),
  recorte AS (
    SELECT x.* FROM x
    WHERE CASE p_dim
            WHEN 'mes' THEN x.mes = p_chave
            WHEN 'loja' THEN x.loja = p_chave
            WHEN 'parcelas' THEN x.faixa::text = p_chave
            ELSE true
          END
  ),
  vendas AS (
    SELECT
      g.venda,
      max(g.doc) AS doc,
      max(g.nome) AS nome,
      max(g.loja) AS loja,
      min(g.dia) AS dia,
      max(g.n) AS n,
      sum(g.o) AS financiado,
      sum(g.r) AS pago,
      sum(GREATEST(g.d - g.ch, 0)) AS desconto,
      COALESCE(sum(g.aberto) FILTER (WHERE g.venc_passou), 0) AS vencido,
      COALESCE(sum(g.aberto) FILTER (WHERE NOT g.reneg AND NOT g.venc_passou), 0)
        + COALESCE(sum(g.ch), 0) AS a_vencer,
      COALESCE(sum(g.aberto) FILTER (WHERE g.reneg), 0) AS renegociado,
      (v_hoje - min(g.venc) FILTER (WHERE g.venc_passou AND g.aberto > 0.01))::integer AS atraso,
      jsonb_agg(jsonb_build_object(
        'parcela', g.num,
        'vencimento', g.venc,
        'valor', round(g.o, 2),
        'pago', round(g.r, 2),
        'aberto', round(g.aberto, 2),
        'reneg', g.reneg,
        'vencida', g.venc_passou
      ) ORDER BY g.venc NULLS LAST, g.num) AS detalhe
    FROM recorte g
    GROUP BY g.venda
  ),
  filtradas AS (
    SELECT v.*, count(*) OVER () AS total
    FROM vendas v
    WHERE CASE p_filtro
            WHEN 'vencido' THEN v.vencido > 0.5
            WHEN 'pago' THEN v.pago > 0.5
            WHEN 'a_vencer' THEN v.a_vencer > 0.5
            ELSE true
          END
      AND (v_busca IS NULL
           OR v.nome ILIKE '%' || v_busca || '%'
           OR v.doc ILIKE '%' || v_busca || '%')
  )
  SELECT f.venda, f.doc, f.nome, f.loja, f.dia, f.n,
         round(f.financiado, 2), round(f.pago, 2), round(f.desconto, 2),
         round(f.vencido, 2), round(f.a_vencer, 2), round(f.renegociado, 2),
         f.atraso, f.detalhe, f.total::integer
  FROM filtradas f
  ORDER BY
    CASE p_filtro
      WHEN 'vencido' THEN f.vencido
      WHEN 'pago' THEN f.pago
      WHEN 'a_vencer' THEN f.a_vencer
      ELSE f.financiado
    END DESC,
    f.venda
  LIMIT p_limite OFFSET p_offset;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.safra_financiado_vendas(date, date, text, text, text[], text, text, integer, integer) TO authenticated;
