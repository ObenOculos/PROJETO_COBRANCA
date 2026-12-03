-- Agendados por cobrador no periodo do filtro (2026-12-03).
--
-- Queixa do gestor e dos cobradores: nao fica claro "quantos agendados eu
-- tenho", "quantos tive ontem/hoje". O card Clientes so mostrava "atraso
-- com/sem agendamento", contando agendamento vencido como se estivesse em
-- dia. Esta funcao devolve, numa ida e volta so:
--  * a FOTO DE AGORA (nao depende do periodo): total em aberto =
--    atrasados + faltam hoje + proximos dias;
--  * o PERIODO do filtro (Hoje, Ontem, 7 dias, Mes...): agendamentos com
--    data no periodo e o que aconteceu com eles, e os novos marcados nele.
-- "Clientes acionados" NAO esta aqui: ja e atendimentos_periodo.
--
-- Regras:
--  * Dia = calendario de Sao Paulo (mesmo fuso das outras funcoes).
--  * Agendamento cancelado nao conta em nada.
--  * em aberto = status 'agendada'. feitos = 'realizada' ou
--    'nao_encontrado'. remarcados = 'reagendada' (o agendamento novo conta
--    na data dele). sem_registro = ainda 'agendada' com data no periodo.
--  * novos = criados no periodo que nao sao remarcacao
--    (rescheduled_from_id nulo).
--
-- Permissao (igual a atendimentos_periodo): gestor ve todos (p_collector
-- nulo) ou um; os demais so os proprios numeros.

CREATE OR REPLACE FUNCTION public.agenda_periodo(
  p_inicio date,
  p_fim date,
  p_collector text DEFAULT NULL
)
RETURNS TABLE (
  collector_id text,
  em_aberto integer,
  atrasados integer,
  faltam_hoje integer,
  proximos integer,
  periodo_total integer,
  periodo_feitos integer,
  periodo_remarcados integer,
  periodo_sem_registro integer,
  periodo_novos integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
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
    (count(*) FILTER (WHERE x.dia BETWEEN p_inicio AND p_fim
                        AND x.status = 'agendada'))::integer,
    (count(*) FILTER (WHERE x.criado BETWEEN p_inicio AND p_fim AND x.novo))::integer
  FROM vis x
  GROUP BY x.cobrador
  -- Ordem unica (padrao das RPCs que o front pode paginar).
  ORDER BY x.cobrador;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.agenda_periodo(date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agenda_periodo(date, date, text) TO authenticated;

COMMENT ON FUNCTION public.agenda_periodo(date, date, text) IS
  'Agendados por cobrador: foto de agora (em aberto = atrasados + faltam hoje + proximos) e o periodo (com data no periodo: feitos, remarcados, sem registro; novos marcados). Gestor ve todos; cobrador so a propria linha.';
