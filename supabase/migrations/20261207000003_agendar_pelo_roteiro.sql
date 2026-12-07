-- Agendar pelo Roteiro (07/12/2026, Datas Programadas).
--
-- O gestor reorganiza as visitas ATRASADAS do cobrador externo para os dias
-- do roteiro (allowed_visit_dates). Decisao do usuario 07/12: essa
-- reorganizacao NAO conta como remarcacao do cliente (foi do gestor, nao do
-- cliente) -- reschedule_count nao sobe e o motivo fica
-- 'reorganizacao_roteiro', que o front pula na contagem de reincidencia
-- (config/rescheduleReasons).
--
-- Mesmo desenho do reagendar_visita (historico preservado: a original vira
-- 'reagendada' e aponta para a nova; nada e apagado), em lote e numa
-- transacao. Item que nao puder ser feito (ja mexido por outra pessoa,
-- data repetida) e pulado e volta na lista "puladas", sem derrubar o resto.

CREATE OR REPLACE FUNCTION public.reorganizar_visitas_roteiro(p_itens jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_item jsonb;
  v_id uuid;
  v_data date;
  v_visita public.scheduled_visits%ROWTYPE;
  v_nova_id uuid;
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_gestor uuid := (SELECT app_current_user_id());
  v_feitas integer := 0;
  v_puladas jsonb := '[]'::jsonb;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Só o gestor reorganiza visitas pelo roteiro.';
  END IF;
  IF jsonb_typeof(p_itens) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Lista de visitas inválida.';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_itens) LOOP
    v_id := (v_item->>'visita_id')::uuid;
    v_data := (v_item->>'data')::date;

    SELECT * INTO v_visita
    FROM public.scheduled_visits
    WHERE id = v_id
    FOR UPDATE;

    IF NOT FOUND OR v_visita.status <> 'agendada' THEN
      v_puladas := v_puladas || jsonb_build_object('visita_id', v_id, 'motivo', 'ja_mexida');
      CONTINUE;
    END IF;
    IF v_data IS NULL OR v_data < v_hoje THEN
      v_puladas := v_puladas || jsonb_build_object('visita_id', v_id, 'motivo', 'data_invalida');
      CONTINUE;
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.scheduled_visits
      WHERE collector_id = v_visita.collector_id
        AND client_document = v_visita.client_document
        AND scheduled_date = v_data
        AND status = 'agendada'
        AND id <> v_id
    ) THEN
      v_puladas := v_puladas || jsonb_build_object('visita_id', v_id, 'motivo', 'data_repetida');
      CONTINUE;
    END IF;

    UPDATE public.scheduled_visits
    SET status = 'reagendada',
        rescheduled_to = v_data::text,
        reschedule_reason = 'reorganizacao_roteiro',
        notes = concat_ws(E'\n', NULLIF(notes, ''),
          'Reorganizada pelo gestor para ' || to_char(v_data, 'DD/MM/YYYY') || ' (roteiro).'),
        updated_at = now()
        -- reschedule_count NAO sobe: nao conta como remarcacao.
    WHERE id = v_id;

    INSERT INTO public.scheduled_visits (
      collector_id, client_document, client_name,
      scheduled_date, scheduled_time, status, notes,
      reschedule_count, rescheduled_from_id, scheduled_by_manager_id,
      client_address, client_number, client_neighborhood, client_city,
      total_pending_value, overdue_count, channel
    ) VALUES (
      v_visita.collector_id, v_visita.client_document, v_visita.client_name,
      v_data, v_visita.scheduled_time, 'agendada',
      'Reorganizada pelo gestor (roteiro), era ' || to_char(v_visita.scheduled_date, 'DD/MM/YYYY') || '.',
      COALESCE(v_visita.reschedule_count, 0), v_id, v_gestor,
      v_visita.client_address, v_visita.client_number, v_visita.client_neighborhood, v_visita.client_city,
      v_visita.total_pending_value, v_visita.overdue_count, v_visita.channel
    )
    RETURNING id INTO v_nova_id;

    UPDATE public.scheduled_visits
    SET rescheduled_to_id = v_nova_id
    WHERE id = v_id;

    v_feitas := v_feitas + 1;
  END LOOP;

  RETURN jsonb_build_object('feitas', v_feitas, 'puladas', v_puladas);
END;
$function$;

REVOKE ALL ON FUNCTION public.reorganizar_visitas_roteiro(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reorganizar_visitas_roteiro(jsonb) TO authenticated;

COMMENT ON FUNCTION public.reorganizar_visitas_roteiro(jsonb) IS
  'Agendar pelo Roteiro (07/12): gestor reorganiza visitas atrasadas para os dias do roteiro, em lote. Nao soma reschedule_count; motivo reorganizacao_roteiro.';
