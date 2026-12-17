-- Saidas sem acao: quem o gestor ja devolveu ao cobrador sai da conta
-- (pedido 17/12: "devolvi, mas continua na listagem"). O registro da saida
-- continua em atribuicoes_historico e no modal (filtro "Ja voltaram").
-- Corpo copiado de producao (pg_get_functiondef em 17/12).

CREATE OR REPLACE FUNCTION public.carteira_movimentacao_periodo(p_inicio date, p_fim date)
 RETURNS TABLE(cobrador_id uuid, entraram integer, sairam integer, saidas_sem_acao integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem ver a movimentação de carteira.';
  END IF;
  RETURN QUERY
  WITH periodo AS (
    SELECT h.documento, h.cobrador_novo_id, h.cobrador_anterior_id, h.motivo
    FROM public.atribuicoes_historico h
    -- Mesmo ajuste de fuso que o front fazia (Brasilia, sem horario de
    -- verao): o dia local comeca as 03:00 UTC.
    WHERE h.assigned_at >= (p_inicio::text || 'T00:00:00-03:00')::timestamptz
      AND h.assigned_at <= (p_fim::text || 'T23:59:59.999-03:00')::timestamptz
      AND h.cobrador_novo_id IS DISTINCT FROM h.cobrador_anterior_id
  ),
  entradas AS (
    SELECT cobrador_novo_id::uuid AS id, count(DISTINCT documento) AS n
    FROM periodo
    WHERE cobrador_novo_id IS NOT NULL
    GROUP BY cobrador_novo_id
  ),
  saidas AS (
    SELECT cobrador_anterior_id::uuid AS id, count(DISTINCT documento) AS n
    FROM periodo
    WHERE cobrador_anterior_id IS NOT NULL
    GROUP BY cobrador_anterior_id
  ),
  saidas_sa AS (
    SELECT cobrador_anterior_id::uuid AS id, count(DISTINCT documento) AS n
    FROM periodo
    WHERE cobrador_anterior_id IS NOT NULL
      AND motivo = 'fora_da_faixa_sem_acao'
      -- 17/12: cliente que ja voltou para este cobrador (o gestor devolveu)
      -- sai da conta; o fato continua no historico e no modal, em
      -- "Ja voltaram".
      AND NOT EXISTS (
        SELECT 1 FROM public."BANCO_DADOS" b
        WHERE b.documento = periodo.documento
          AND b.user_id::text = periodo.cobrador_anterior_id::text
      )
    GROUP BY cobrador_anterior_id
  )
  SELECT
    coalesce(e.id, s.id, sa.id),
    coalesce(e.n, 0)::integer,
    coalesce(s.n, 0)::integer,
    coalesce(sa.n, 0)::integer
  FROM entradas e
  FULL OUTER JOIN saidas s ON s.id = e.id
  FULL OUTER JOIN saidas_sa sa ON sa.id = coalesce(e.id, s.id);
END;
$function$;
