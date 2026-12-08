-- Contas a receber por faixa de atraso (08/12, anotações: "contas a receber
-- -- incluir rec por faixa histórico"; urgente).
--
-- Duas perguntas, mesma base e mesmos filtros da aba Contas a receber
-- (contas_receber_periodo: status cancelado/agrupado/renegociado fora; loja;
-- cobrador atual da parcela):
--   tipo 'recebido' -- dinheiro que entrou no período (pela data do
--       pagamento, como a tabela do BI), por mês e pela faixa de atraso NO
--       DIA DO PAGAMENTO (data_de_recebimento - vencimento original):
--       0 = em dia ou antecipado; 1 = 1-30; 31 = 31-60; 61 = 61-90;
--       91 = 91-180; 181 = 181-365; 366 = mais de 1 ano.
--   tipo 'aberto'   -- foto de HOJE (não depende do período): saldo em
--       aberto por faixa de atraso; faixa -1 = a vencer (vencimento >= hoje).
--       Saldo = original - recebido - desconto: o saldo da carteira, igual
--       ao "A Receber" da aba (a perda, que fica dentro do desconto, já saiu
--       da cobrança).
-- Limite conhecido (mesmo do BI e da tabela da aba): data_de_recebimento é a
-- data da ÚLTIMA baixa da parcela; parcela paga em partes entra inteira na
-- data da última.

CREATE OR REPLACE FUNCTION public.contas_receber_faixas(
  p_de date,
  p_ate date,
  p_lojas text[] DEFAULT NULL,
  p_cobradores text[] DEFAULT NULL
)
RETURNS TABLE(tipo text, mes text, faixa integer, valor numeric, parcelas integer)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver o contas a receber da empresa.';
  END IF;
  IF p_de IS NULL OR p_ate IS NULL OR p_de > p_ate THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      b.data_vencimento AS venc,
      b.data_de_recebimento AS dr,
      COALESCE(b.valor_recebido, 0) AS r,
      GREATEST(COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0)
               - COALESCE(b.desconto, 0), 0) AS resto
    FROM "BANCO_DADOS" b
    WHERE b.data_vencimento IS NOT NULL
      AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND (p_lojas IS NULL OR b.nome_da_loja = ANY (p_lojas))
      AND (p_cobradores IS NULL OR COALESCE(b.user_id::text, '') = ANY (p_cobradores))
  ),
  classif AS (
    SELECT x.*,
      CASE
        WHEN d <= 0 THEN 0
        WHEN d <= 30 THEN 1
        WHEN d <= 60 THEN 31
        WHEN d <= 90 THEN 61
        WHEN d <= 180 THEN 91
        WHEN d <= 365 THEN 181
        ELSE 366
      END AS faixa_pg
    FROM (SELECT b2.*, (b2.dr - b2.venc) AS d FROM base b2
          WHERE b2.r > 0 AND b2.dr BETWEEN p_de AND p_ate) x
  ),
  aberto AS (
    SELECT b3.resto,
      CASE
        WHEN b3.venc >= v_hoje THEN -1
        WHEN v_hoje - b3.venc <= 30 THEN 1
        WHEN v_hoje - b3.venc <= 60 THEN 31
        WHEN v_hoje - b3.venc <= 90 THEN 61
        WHEN v_hoje - b3.venc <= 180 THEN 91
        WHEN v_hoje - b3.venc <= 365 THEN 181
        ELSE 366
      END AS faixa_ab
    FROM base b3
    WHERE b3.resto > 0.01
  )
  SELECT 'recebido'::text, to_char(c.dr, 'YYYY-MM'), c.faixa_pg,
         round(sum(c.r), 2), count(*)::integer
  FROM classif c
  GROUP BY to_char(c.dr, 'YYYY-MM'), c.faixa_pg
  UNION ALL
  SELECT 'aberto'::text, NULL::text, a.faixa_ab,
         round(sum(a.resto), 2), count(*)::integer
  FROM aberto a
  GROUP BY a.faixa_ab;
END;
$function$;

REVOKE ALL ON FUNCTION public.contas_receber_faixas(date, date, text[], text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contas_receber_faixas(date, date, text[], text[]) TO authenticated;
