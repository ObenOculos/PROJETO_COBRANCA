-- Contas a receber por período (2026-11-30, item 100): a tabela do Power BI
-- da Focco ("Acompanhamento Contas a Receber por Período") dentro do app,
-- pedido do gestor (Fábio) para ver no formato a que está acostumado.
--
-- Regras (as do BI, conferidas contra o print de 30/11):
--   - Vencimento no sábado ou domingo conta na segunda seguinte (vs).
--   - Colunas do TÍTULO (pela data vs):
--       titulo          = valor original das parcelas que vencem no dia
--       recebido_titulo = desses, o que já foi pago (qualquer data)
--       a_receber       = saldo em aberto (original - recebido - desconto)
--   - Colunas do DINHEIRO QUE ENTROU (pela data do pagamento, dr), comparando
--     dr com o vencimento vs do título pago:
--       pago_no_dia = dr = vs
--       ant_no_mes  = dr < vs, mesmo mês     | ant_fora = vs em mês seguinte
--       atr_no_mes  = dr > vs, mesmo mês     | atr_fora = vs em mês anterior
--     recebido = soma das cinco.
--   - Fora: cancelado, agrupado, renegociado (mesma regra da inadimplência).
-- Limite conhecido: o banco guarda UMA data de pagamento por parcela (a
-- última); pagamento parcial em datas diferentes cai todo na última.
--
-- p_agrupar:
--   'dia'      -> uma linha por dia (chave = YYYY-MM-DD); o mês soma no app.
--   'total'    -> uma linha (chave NULL) com clientes = clientes distintos
--                 com saldo a receber nos títulos do período.
--   'cobrador' -> uma linha por cobrador atual da parcela (chave = user_id,
--                 '' = sem cobrador), só as colunas do título.
-- p_cobradores: text[] de user_id ('' = sem cobrador); NULL = todos.

CREATE OR REPLACE FUNCTION public.contas_receber_periodo(
  p_de date,
  p_ate date,
  p_lojas text[] DEFAULT NULL,
  p_cobradores text[] DEFAULT NULL,
  p_agrupar text DEFAULT 'dia'
)
 RETURNS TABLE(
   chave text,
   titulo numeric,
   recebido_titulo numeric,
   a_receber numeric,
   clientes integer,
   recebido numeric,
   pago_no_dia numeric,
   ant_no_mes numeric,
   ant_fora numeric,
   atr_no_mes numeric,
   atr_fora numeric
 )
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
    COALESCE(t.clientes, 0),
    ROUND(COALESCE(p.no_dia + p.ant_mes + p.ant_fora + p.atr_mes + p.atr_fora, 0), 2),
    ROUND(COALESCE(p.no_dia, 0), 2),
    ROUND(COALESCE(p.ant_mes, 0), 2),
    ROUND(COALESCE(p.ant_fora, 0), 2),
    ROUND(COALESCE(p.atr_mes, 0), 2),
    ROUND(COALESCE(p.atr_fora, 0), 2)
  FROM (
    SELECT DISTINCT y.vs AS dia FROM titulos y
    UNION
    SELECT DISTINCT z.dr FROM pagos z
  ) d
  LEFT JOIN (
    SELECT y.vs AS dia, SUM(y.o) AS titulo, SUM(y.r) AS recebido_titulo,
           SUM(y.resto) AS a_receber,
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
    (SELECT COUNT(DISTINCT y.doc) FILTER (WHERE y.resto > 0.01) FROM titulos y)::integer,
    ROUND(COALESCE((SELECT SUM(z.r) FROM pagos z), 0), 2),
    NULL, NULL, NULL, NULL, NULL
  WHERE p_agrupar = 'total'

  UNION ALL

  -- Por cobrador atual da parcela
  SELECT
    y.cob,
    ROUND(SUM(y.o), 2),
    ROUND(SUM(y.r), 2),
    ROUND(SUM(y.resto), 2),
    (COUNT(DISTINCT y.doc) FILTER (WHERE y.resto > 0.01))::integer,
    NULL, NULL, NULL, NULL, NULL, NULL
  FROM titulos y
  WHERE p_agrupar = 'cobrador'
  GROUP BY y.cob;
END;
$function$;

REVOKE ALL ON FUNCTION public.contas_receber_periodo(date, date, text[], text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contas_receber_periodo(date, date, text[], text[], text) TO authenticated;
