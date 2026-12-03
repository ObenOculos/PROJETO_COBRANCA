-- agenda_periodo: "sem registro" so conta agendamento com data ate HOJE
-- (2026-12-03). No gestor, com "Mes atual" o periodo vai ate 31/12 e os
-- agendamentos de amanha em diante apareciam como "sem registro" (674 de
-- 789 em 03/12) -- eles ainda nao chegaram e ja estao em "proximos".
-- Corpo copiado de producao (pg_get_functiondef); so a linha do
-- periodo_sem_registro muda. Permissoes e comentario seguem os da 0001.

CREATE OR REPLACE FUNCTION public.agenda_periodo(p_inicio date, p_fim date, p_collector text DEFAULT NULL::text)
 RETURNS TABLE(collector_id text, em_aberto integer, atrasados integer, faltam_hoje integer, proximos integer, periodo_total integer, periodo_feitos integer, periodo_remarcados integer, periodo_sem_registro integer, periodo_novos integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager'
     AND (p_collector IS NULL
          OR p_collector IS DISTINCT FROM (SELECT app_current_user_id())::text) THEN
    RAISE EXCEPTION 'Sem permissão para ver a agenda de outro cobrador.';
  END IF;

  RETURN QUERY
  WITH vis AS (
    SELECT
      v.collector_id::text AS cobrador,
      v.status,
      v.scheduled_date AS dia,
      (v.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS criado,
      v.rescheduled_from_id IS NULL AS novo
    FROM scheduled_visits v
    WHERE v.collector_id IS NOT NULL
      AND v.status <> 'cancelada'
      AND (p_collector IS NULL OR v.collector_id::text = p_collector)
      AND (
        v.status = 'agendada'
        OR v.scheduled_date BETWEEN p_inicio AND p_fim
        OR v.created_at >= (p_inicio::timestamp AT TIME ZONE 'America/Sao_Paulo')
      )
  )
  SELECT
    x.cobrador,
    (count(*) FILTER (WHERE x.status = 'agendada'))::integer,
    (count(*) FILTER (WHERE x.status = 'agendada' AND x.dia < v_hoje))::integer,
    (count(*) FILTER (WHERE x.status = 'agendada' AND x.dia = v_hoje))::integer,
    (count(*) FILTER (WHERE x.status = 'agendada' AND x.dia > v_hoje))::integer,
    (count(*) FILTER (WHERE x.dia BETWEEN p_inicio AND p_fim))::integer,
    (count(*) FILTER (WHERE x.dia BETWEEN p_inicio AND p_fim
                        AND x.status IN ('realizada', 'nao_encontrado')))::integer,
    (count(*) FILTER (WHERE x.dia BETWEEN p_inicio AND p_fim
                        AND x.status = 'reagendada'))::integer,
    -- 03/12 (2a versao): so ate hoje. Com o periodo indo ate o fim do mes,
    -- os agendamentos futuros entravam como "sem registro".
    (count(*) FILTER (WHERE x.dia BETWEEN p_inicio AND least(p_fim, v_hoje)
                        AND x.status = 'agendada'))::integer,
    (count(*) FILTER (WHERE x.criado BETWEEN p_inicio AND p_fim AND x.novo))::integer
  FROM vis x
  GROUP BY x.cobrador
  -- Ordem unica (padrao das RPCs que o front pode paginar).
  ORDER BY x.cobrador;
END;
$function$;
