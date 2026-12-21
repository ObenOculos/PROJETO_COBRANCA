-- "Encontrei > Outro" com "Voltar em..." (21/12/2026): a mesma RPC da volta
-- combinada, com p_observacao (texto livre do cobrador) no lugar do desfecho
-- fixo "vai pagar na proxima visita". Sem p_observacao, igual a antes.
--
-- Parametro novo muda a assinatura: DROP da versao de 4 argumentos e CREATE
-- da de 5 (chamadas antigas, por nome, continuam valendo pelo DEFAULT).
-- Corpo copiado de PRODUCAO (pg_get_functiondef, 21/12); mudancas marcadas.

DROP FUNCTION IF EXISTS public.concluir_visita_e_agendar_volta(uuid, date, time without time zone, text);

CREATE OR REPLACE FUNCTION public.concluir_visita_e_agendar_volta(p_visita_id uuid, p_data_volta date, p_horario time without time zone DEFAULT NULL::time without time zone, p_notas text DEFAULT NULL::text, p_observacao text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- Texto de VISIT_OUTCOMES (key 'vai_pagar_visita', src/config/visitOutcomes):
  -- mudou la, mude aqui.
  c_desfecho constant text := 'Visitado, cliente vai pagar na próxima visita.';
  c_prazo_max_dias constant integer := 60;  -- mesmo prazo da remarcacao
  v_usuario uuid := (SELECT app_current_user_id());
  v_gestor boolean := (SELECT app_current_user_type()) IS NOT DISTINCT FROM 'manager';
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_visita public.scheduled_visits%ROWTYPE;
  v_nova_id uuid;
  -- 21/12: "Encontrei > Outro" com volta: o texto do cobrador no lugar do
  -- desfecho fixo.
  v_obs text := NULLIF(btrim(p_observacao), '');
BEGIN
  IF v_usuario IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  SELECT * INTO v_visita
  FROM public.scheduled_visits
  WHERE id = p_visita_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Visita não encontrada.';
  END IF;

  IF NOT v_gestor AND v_visita.collector_id IS DISTINCT FROM v_usuario::text THEN
    RAISE EXCEPTION 'Sem permissão para concluir esta visita.' USING ERRCODE = '42501';
  END IF;

  IF v_visita.status <> 'agendada' THEN
    RAISE EXCEPTION 'Esta visita não está mais agendada (status atual: %). Atualize a lista e tente novamente.',
      v_visita.status;
  END IF;

  IF v_visita.channel IS DISTINCT FROM 'presencial' THEN
    RAISE EXCEPTION 'Só uma visita presencial pode ser concluída assim.';
  END IF;

  IF p_data_volta IS NULL OR p_data_volta <= v_hoje THEN
    RAISE EXCEPTION 'A volta precisa ser a partir de amanhã.';
  END IF;

  IF p_data_volta > v_hoje + c_prazo_max_dias THEN
    RAISE EXCEPTION 'A volta pode ser marcada para no máximo % dias (até %).',
      c_prazo_max_dias, to_char(v_hoje + c_prazo_max_dias, 'DD/MM/YYYY')
      USING HINT = 'prazo_remarcacao';
  END IF;

  UPDATE public.scheduled_visits
  SET status = 'realizada',
      notes = COALESCE(v_obs, c_desfecho) || ' Volta em ' || to_char(p_data_volta, 'DD/MM/YYYY') || '.',
      data_visita_realizada = v_hoje,
      updated_at = now()
  WHERE id = v_visita.id;

  -- Agendamento novo (nao e remarcacao): contador zerado, endereco copiado
  -- para o trigger conferir as Datas Programadas e o agrupamento por cidade.
  INSERT INTO public.scheduled_visits (
    collector_id, client_document, client_name,
    scheduled_date, scheduled_time, status, notes,
    reschedule_count, channel, scheduled_by_manager_id,
    client_address, client_number, client_neighborhood, client_city
  ) VALUES (
    v_visita.collector_id, v_visita.client_document, v_visita.client_name,
    p_data_volta, COALESCE(p_horario, v_visita.scheduled_time), 'agendada',
    CASE WHEN v_obs IS NOT NULL
      THEN concat_ws(' — ', 'Volta combinada: ' || v_obs, NULLIF(btrim(p_notas), ''))
      ELSE concat_ws(' — ', 'Volta combinada: cliente vai pagar', NULLIF(btrim(p_notas), ''))
    END,
    0, 'presencial',
    CASE WHEN v_gestor THEN v_usuario END,
    v_visita.client_address, v_visita.client_number,
    v_visita.client_neighborhood, v_visita.client_city
  )
  RETURNING id INTO v_nova_id;

  RETURN jsonb_build_object('visita_id', v_visita.id, 'volta_id', v_nova_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.concluir_visita_e_agendar_volta(uuid, date, time without time zone, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.concluir_visita_e_agendar_volta(uuid, date, time without time zone, text, text) TO authenticated, service_role;
