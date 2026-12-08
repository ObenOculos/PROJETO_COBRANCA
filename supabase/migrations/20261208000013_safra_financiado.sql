-- Safra do financiado (08/12, pedido do Fábio; urgentes 1 e 2 das anotações).
--
-- Respostas do Fábio: financiado = toda venda a prazo em carnê / boleto /
-- promissória; ele acompanha por SAFRA (o que vendeu no mês e como está
-- pagando), por quantidade de parcelas (1x, 2x, 3x...) e pelo vencimento
-- (o que tem a receber no fluxo de caixa).
--
-- Toda parcela do app já é venda a prazo. Uma VENDA é:
--   * Ciclone: o título (documento + numero_titulo), tipo 1 (contas a
--     receber) e cheques 2/3/4/5 (carteira, custódia, devolvido, depósito):
--     cheque pré-datado conta como financiado (Fábio, 08/12; cartão conta
--     como à vista -- não está no app). Fica de fora: renegociação (tipo 20 --
--     não é venda nova) e os demais tipos avulsos; status "agrupado" (o título
--     foi juntado num novo, que já entra) e "cancelado".
--   * SSÓtica: loja + documento + venda_n, só descricao 'Venda Crediário'
--     (renegociação da SSÓtica não é venda nova). Cancelado fora.
-- Mês da safra = data_lancamento (data da venda).
--
-- Contas por parcela (mesma regra da inadimplência, filters/inadimplencia e
-- item 98): saldo = original - recebido - desconto concedido (desconto sem a
-- parte baixada como PERDA -- perda segue em aberto); inadimplente = atraso
-- de 3+ dias. Parcela com status "renegociado" sai das contas de atraso e
-- aparece à parte (o saldo foi para a renegociação).
--
-- Devolve linhas por dimensão (dim):
--   'total'    -- uma linha (chave NULL)
--   'mes'      -- chave YYYY-MM do mês da venda
--   'parcelas' -- chave = quantidade de parcelas da venda (1..6, 7, 10, 13 =
--                 faixas 7–9, 10–12, 13+)
--   'loja'     -- chave = loja
--   'fluxo'    -- a receber da carteira toda (qualquer venda, inclusive
--                 renegociação), pelo vencimento: chave 'vencido' ou YYYY-MM
--                 dos próximos 6 meses; valor em a_vencer / vencido.

CREATE OR REPLACE FUNCTION public.safra_financiado(
  p_meses integer DEFAULT 24,
  p_lojas text[] DEFAULT NULL
)
RETURNS TABLE(
  dim text,
  chave text,
  vendas integer,
  financiado numeric,
  pago numeric,
  desconto numeric,
  vencido numeric,
  a_vencer numeric,
  venceu numeric,
  sem_pagar numeric,
  renegociado numeric
)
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
      COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0) AS d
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
      sum(GREATEST(g.d, 0)) AS desconto,
      COALESCE(sum(g.aberto) FILTER (WHERE g.venc_passou), 0) AS vencido,
      COALESCE(sum(g.aberto) FILTER (WHERE NOT g.reneg AND NOT g.venc_passou), 0) AS a_vencer,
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

REVOKE ALL ON FUNCTION public.safra_financiado(integer, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.safra_financiado(integer, text[]) TO authenticated;
