-- Visita do externo mais simples (21/12/2026): "Encontrei o cliente" /
-- "Nao encontrei". Duas funcoes novas; nenhuma existente muda.
--
-- 1. concluir_visita_e_agendar_volta: o cliente foi encontrado e disse que
--    paga na proxima visita. A visita aconteceu (fica REALIZADA, fato nao se
--    sobrescreve) e nasce a volta, presencial, na data combinada -- antes o
--    "Agendou pagamento" so empurrava a visita (reagendada), como se o
--    cobrador nao tivesse ido. A volta segue as Datas Programadas (o trigger
--    agendamento_dia_programado confere no INSERT).
--
-- 2. remarcar_como_ligacao: antes da visita o cliente pediu outra data e
--    "me liga". Mesmo desenho do reagendar_visita (original 'reagendada',
--    aponta para a nova; contador +1; 3 remarcacoes -> gestor), mas a nova e
--    channel = 'ligacao': ate 30 dias e sem Datas Programadas. Cobrador so
--    com o motivo "Cliente pediu outra data" (o cobrador nao troca visita por
--    telefonema por conta propria).

CREATE OR REPLACE FUNCTION public.concluir_visita_e_agendar_volta(
  p_visita_id uuid,
  p_data_volta date,
  p_horario time without time zone DEFAULT NULL,
  p_notas text DEFAULT NULL
)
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
      notes = c_desfecho || ' Volta em ' || to_char(p_data_volta, 'DD/MM/YYYY') || '.',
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
    concat_ws(' — ', 'Volta combinada: cliente vai pagar', NULLIF(btrim(p_notas), '')),
    0, 'presencial',
    CASE WHEN v_gestor THEN v_usuario END,
    v_visita.client_address, v_visita.client_number,
    v_visita.client_neighborhood, v_visita.client_city
  )
  RETURNING id INTO v_nova_id;

  RETURN jsonb_build_object('visita_id', v_visita.id, 'volta_id', v_nova_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.remarcar_como_ligacao(
  p_visit_id uuid,
  p_nova_data date,
  p_novo_horario time without time zone DEFAULT NULL,
  p_motivo_chave text DEFAULT NULL,
  p_notas_original text DEFAULT NULL,
  p_notas_nova text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  c_prazo_max_dias constant integer := 30;  -- mesmo teto do "Pediu para ligar"
  v_usuario uuid := (SELECT app_current_user_id());
  v_gestor boolean := (SELECT app_current_user_type()) IS NOT DISTINCT FROM 'manager';
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_visita public.scheduled_visits%ROWTYPE;
  v_nova_id uuid;
  v_novo_count integer;
BEGIN
  IF v_usuario IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  SELECT * INTO v_visita
  FROM public.scheduled_visits
  WHERE id = p_visit_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Visita não encontrada.';
  END IF;

  IF NOT v_gestor AND v_visita.collector_id IS DISTINCT FROM v_usuario::text THEN
    RAISE EXCEPTION 'Sem permissão para reagendar esta visita.';
  END IF;

  IF v_visita.status <> 'agendada' THEN
    RAISE EXCEPTION
      'Esta visita não pode ser reagendada (status atual: %). Atualize a lista e tente novamente.',
      v_visita.status;
  END IF;

  IF v_visita.channel IS DISTINCT FROM 'presencial' THEN
    RAISE EXCEPTION 'Só uma visita presencial pode virar ligação.';
  END IF;

  IF p_nova_data IS NULL OR p_nova_data < v_hoje THEN
    RAISE EXCEPTION 'A ligação não pode ser em data passada.';
  END IF;

  IF p_nova_data > v_hoje + c_prazo_max_dias THEN
    RAISE EXCEPTION 'A ligação pode ser marcada para no máximo % dias (até %).',
      c_prazo_max_dias, to_char(v_hoje + c_prazo_max_dias, 'DD/MM/YYYY')
      USING HINT = 'prazo_ligacao';
  END IF;

  IF NOT v_gestor THEN
    IF p_motivo_chave IS DISTINCT FROM 'pediu_outra_data' THEN
      RAISE EXCEPTION 'Só dá para trocar a visita por ligação quando o cliente pediu.';
    END IF;
    -- item 83: 3 remarcacoes seguidas -> gestor ("Liberar ate uma data" solta).
    IF COALESCE(v_visita.reschedule_count, 0) >= 3
       AND NOT public.travas_agendamento_liberadas(p_nova_data) THEN
      RAISE EXCEPTION 'Este agendamento já foi remarcado % vezes. A próxima remarcação precisa de autorização do gestor.',
        v_visita.reschedule_count
        USING HINT = 'limite_remarcacao';
    END IF;
  END IF;

  v_novo_count := COALESCE(v_visita.reschedule_count, 0) + 1;

  UPDATE public.scheduled_visits
  SET status = 'reagendada',
      rescheduled_to = p_nova_data::text,
      notes = COALESCE(p_notas_original, notes),
      reschedule_count = v_novo_count,
      reschedule_reason = p_motivo_chave,
      updated_at = now()
  WHERE id = p_visit_id;

  INSERT INTO public.scheduled_visits (
    collector_id, client_document, client_name,
    scheduled_date, scheduled_time, status, notes,
    reschedule_count, rescheduled_from_id, scheduled_by_manager_id,
    client_address, client_number, client_neighborhood, client_city,
    total_pending_value, overdue_count, channel
  ) VALUES (
    v_visita.collector_id, v_visita.client_document, v_visita.client_name,
    p_nova_data, p_novo_horario, 'agendada', p_notas_nova,
    v_novo_count, p_visit_id, v_visita.scheduled_by_manager_id,
    v_visita.client_address, v_visita.client_number, v_visita.client_neighborhood, v_visita.client_city,
    v_visita.total_pending_value, v_visita.overdue_count, 'ligacao'
  )
  RETURNING id INTO v_nova_id;

  UPDATE public.scheduled_visits
  SET rescheduled_to_id = v_nova_id
  WHERE id = p_visit_id;

  -- Mesmo do reagendar_visita: pedido ao gestor sobre esta visita perde o
  -- objeto quando o proprio cobrador remarca.
  IF NOT v_gestor THEN
    UPDATE public.casos_gestor
    SET status = 'encerrado',
        decidido_em = now(),
        observacao_gestor = 'Encerrado automaticamente: o cobrador remarcou como ligação.',
        atualizado_em = now()
    WHERE visita_id = p_visit_id
      AND motivo IN ('limite_remarcacao', 'fora_dia_programado')
      AND status = 'pendente';
  END IF;

  RETURN jsonb_build_object('visita_id', p_visit_id, 'ligacao_id', v_nova_id);
END;
$function$;

-- Default privileges (20261106000003) ja tiram o EXECUTE de PUBLIC/anon.
GRANT EXECUTE ON FUNCTION public.concluir_visita_e_agendar_volta(uuid, date, time without time zone, text)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.remarcar_como_ligacao(uuid, date, time without time zone, text, text, text)
  TO authenticated, service_role;
