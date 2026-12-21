-- Ligacao agendada pelo cobrador externo (21/12/2026, Etapa 1 do
-- docs/PLANO_LIGACAO_COBRADOR_EXTERNO.md).
--
-- O cliente diz na visita "me ligue daqui a X dias": a visita fica
-- REALIZADA (fato nao se sobrescreve) e nasce um agendamento novo
-- channel = 'ligacao' para o mesmo cobrador, na mesma transacao. A ligacao
-- nao segue as Datas Programadas; a visita que nascer dela segue.
--
-- Corpos de trg_agendamento_dia_programado, reagendar_visita,
-- reorganizar_visitas_roteiro e registrar_contato copiados de PRODUCAO
-- (pg_get_functiondef, 21/12). Mudancas marcadas com "21/12".

-- 1. Trava das Datas Programadas: so visita presencial. Antes a ligacao so
-- escapava por nascer sem cidade.
CREATE OR REPLACE FUNCTION public.trg_agendamento_dia_programado()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_dias integer[];
BEGIN
  IF NEW.status = 'agendada'
     AND NEW.rescheduled_from_id IS NULL
     AND NEW.channel = 'presencial'  -- 21/12: ligacao/whatsapp nao seguem o roteiro
     AND COALESCE((SELECT app_current_user_type()), '') = 'collector'
     AND public.visita_fora_dia_programado(
       NEW.collector_id, NEW.client_city, NEW.client_neighborhood, NEW.scheduled_date
     )
  THEN
    v_dias := public.dias_programados_visita(
      NEW.collector_id, NEW.client_city, NEW.client_neighborhood
    );
    RAISE EXCEPTION '% fica fora das datas programadas de %: dia(s) % de cada mês.',
      to_char(NEW.scheduled_date, 'DD/MM/YYYY'),
      NEW.client_city || COALESCE(' — ' || NULLIF(NEW.client_neighborhood, ''), ''),
      array_to_string(v_dias, ', ')
      USING HINT = 'fora_dia_programado';
  END IF;
  RETURN NEW;
END;
$function$;

-- 2. Remarcacao: a trava das datas so vale para presencial. Prazo de 60
-- dias e limite de 3 remarcacoes continuam valendo para a ligacao (mesma
-- regra do interno: "nao atendeu" remarca e, na 4a, vai para o gestor).
CREATE OR REPLACE FUNCTION public.reagendar_visita(p_visit_id uuid, p_nova_data date, p_novo_horario time without time zone DEFAULT NULL::time without time zone, p_motivo_chave text DEFAULT NULL::text, p_notas_original text DEFAULT NULL::text, p_notas_nova text DEFAULT NULL::text)
 RETURNS SETOF scheduled_visits
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_visita public.scheduled_visits%ROWTYPE;
  v_nova_id uuid;
  v_novo_count integer;
  v_limite date;
BEGIN
  SELECT * INTO v_visita
  FROM public.scheduled_visits
  WHERE id = p_visit_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Visita não encontrada.';
  END IF;

  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager'
     AND v_visita.collector_id IS DISTINCT FROM (SELECT app_current_user_id())::text THEN
    RAISE EXCEPTION 'Sem permissão para reagendar esta visita.';
  END IF;

  IF v_visita.status <> 'agendada' THEN
    RAISE EXCEPTION
      'Esta visita não pode ser reagendada (status atual: %). Atualize a lista e tente novamente.',
      v_visita.status;
  END IF;

  -- item 83: limites do cobrador (gestor isento).
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    v_limite := GREATEST(
      v_visita.scheduled_date,
      (now() AT TIME ZONE 'America/Sao_Paulo')::date
    ) + 60;
    IF p_nova_data > v_limite THEN
      RAISE EXCEPTION 'A nova data passa do limite de 60 dias a partir do agendamento (até %).',
        to_char(v_limite, 'DD/MM/YYYY')
        USING HINT = 'prazo_remarcacao';
    END IF;
    -- 10/12: "Liberar até uma data" solta o limite de 3 (o contador segue).
    IF COALESCE(v_visita.reschedule_count, 0) >= 3
       AND NOT public.travas_agendamento_liberadas(p_nova_data) THEN
      RAISE EXCEPTION 'Este agendamento já foi remarcado % vezes. A próxima remarcação precisa de autorização do gestor.',
        v_visita.reschedule_count
        USING HINT = 'limite_remarcacao';
    END IF;
    -- 07/12: Datas Programadas (trava ligada em Configuracoes).
    -- 21/12: so visita presencial.
    IF v_visita.channel = 'presencial'
       AND public.visita_fora_dia_programado(
         v_visita.collector_id, v_visita.client_city,
         v_visita.client_neighborhood, p_nova_data
       ) THEN
      RAISE EXCEPTION 'A nova data fica fora das datas programadas de %. A remarcação precisa de autorização do gestor.',
        v_visita.client_city
        USING HINT = 'fora_dia_programado';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.scheduled_visits
    WHERE collector_id = v_visita.collector_id
      AND client_document = v_visita.client_document
      AND scheduled_date = p_nova_data
      AND status = 'agendada'
      AND id <> p_visit_id
  ) THEN
    RAISE EXCEPTION 'Este cliente já possui uma visita agendada nessa data. Escolha outra data.';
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
    -- item 83: a visita nova herda o contador (antes 0 fixo).
    v_novo_count, p_visit_id, v_visita.scheduled_by_manager_id,
    v_visita.client_address, v_visita.client_number, v_visita.client_neighborhood, v_visita.client_city,
    v_visita.total_pending_value, v_visita.overdue_count, v_visita.channel
  )
  RETURNING id INTO v_nova_id;

  UPDATE public.scheduled_visits
  SET rescheduled_to_id = v_nova_id
  WHERE id = p_visit_id;

  -- 10/12: com a liberacao o cobrador remarca sozinho uma visita que tinha
  -- pedido esperando o gestor; o pedido perde o objeto. (Gestor autorizando:
  -- quem fecha o caso e decidir_caso_gestor.)
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    UPDATE public.casos_gestor
    SET status = 'encerrado',
        decidido_em = now(),
        observacao_gestor = 'Encerrado automaticamente: o cobrador remarcou a visita.',
        atualizado_em = now()
    WHERE visita_id = p_visit_id
      AND motivo IN ('limite_remarcacao', 'fora_dia_programado')
      AND status = 'pendente';
  END IF;

  RETURN QUERY SELECT * FROM public.scheduled_visits WHERE id = v_nova_id;
END;
$function$;

-- 3. Agendar pelo Roteiro: so visita presencial (ligacao volta em "puladas").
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
    -- 21/12: ligacao/whatsapp nao seguem o roteiro.
    IF v_visita.channel IS DISTINCT FROM 'presencial' THEN
      v_puladas := v_puladas || jsonb_build_object('visita_id', v_id, 'motivo', 'nao_presencial');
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

-- 4. registrar_contato: o proximo agendamento leva o endereco do agendamento
-- que fecha. Sem isso, a visita pedida durante a ligacao do externo nasceria
-- sem cidade: sumiria do agrupamento Cidade > Bairro da tela dele e pularia
-- a trava das Datas Programadas (decisao 5 do plano). Para o interno nada
-- muda: a ligacao dele ja nao tem endereco.
CREATE OR REPLACE FUNCTION public.registrar_contato(p_documento text, p_nome_cliente text, p_titulos text[], p_data text, p_tipo text, p_resultado text, p_notas text, p_proxima_acao text DEFAULT NULL::text, p_data_promessa text DEFAULT NULL::text, p_visita_id uuid DEFAULT NULL::uuid, p_rotulo_resultado text DEFAULT NULL::text, p_reagendar boolean DEFAULT false, p_motivo_reagendamento text DEFAULT NULL::text, p_notas_reagendamento_original text DEFAULT NULL::text, p_notas_reagendamento_nova text DEFAULT NULL::text, p_proxima_data date DEFAULT NULL::date, p_proximo_horario time without time zone DEFAULT NULL::time without time zone, p_proximo_canal text DEFAULT NULL::text, p_notas_proximo text DEFAULT NULL::text, p_situacao_liberacao text DEFAULT NULL::text, p_em_nome_de uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  -- Quem registrou (autor) e em nome de quem fica (responsavel). So o
  -- gestor escolhe outro responsavel: o cobrador da carteira do cliente.
  v_autor uuid := (SELECT app_current_user_id());
  v_usuario_id uuid := v_autor;
  v_visita public.scheduled_visits%ROWTYPE;
  v_achou boolean;
  v_minha boolean := false;
  v_desfecho text := NULL;
  v_nova_id uuid := NULL;
  v_caso_id uuid := NULL;
BEGIN
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  IF p_em_nome_de IS NOT NULL AND p_em_nome_de IS DISTINCT FROM v_autor THEN
    IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
      RAISE EXCEPTION 'Só o gestor pode registrar em nome de outro usuário.'
        USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public."BANCO_DADOS" b
      WHERE b.documento = p_documento AND b.user_id = p_em_nome_de
    ) THEN
      RAISE EXCEPTION 'Este cliente não está na carteira do cobrador escolhido.';
    END IF;
    v_usuario_id := p_em_nome_de;
  END IF;

  IF p_titulos IS NULL OR cardinality(p_titulos) = 0 THEN
    RAISE EXCEPTION 'Este cliente não tem título em aberto para registrar o contato.';
  END IF;

  IF p_proxima_data IS NOT NULL AND p_proxima_data < p_data::date THEN
    RAISE EXCEPTION 'O próximo contato não pode ser em data passada.';
  END IF;

  -- No maximo um agendamento ativo por cliente (uniq_active_visit_per_client).
  SELECT * INTO v_visita
  FROM public.scheduled_visits
  WHERE client_document = p_documento
    AND status = 'agendada'
  FOR UPDATE;
  v_achou := FOUND;

  v_minha := v_achou
    AND v_visita.collector_id = v_usuario_id::text
    AND v_visita.channel <> 'presencial';

  IF (v_minha AND p_visita_id IS DISTINCT FROM v_visita.id)
     OR (NOT v_minha AND p_visita_id IS NOT NULL) THEN
    RAISE EXCEPTION 'O agendamento deste cliente mudou desde que a tela foi aberta. Atualize a lista e tente novamente.';
  END IF;

  -- 1. Tentativa: uma linha por titulo em aberto (mesma convencao de antes).
  INSERT INTO public.collection_attempts (
    collection_id, date, type, result, notes,
    next_action, next_action_date, collector_id, registrado_por_id
  )
  SELECT t, p_data, p_tipo, p_resultado, p_notas,
         p_proxima_acao, p_data_promessa, v_usuario_id, v_autor
  FROM unnest(p_titulos) AS t;

  -- 2. Desfecho do agendamento ativo do proprio cobrador.
  IF v_minha THEN
    IF p_reagendar AND p_proxima_data IS NOT NULL AND p_situacao_liberacao IS NULL THEN
      IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager'
         AND COALESCE(v_visita.reschedule_count, 0) >= 3
         AND NOT public.travas_agendamento_liberadas(p_proxima_data) THEN
        -- item 83: agendamento ja remarcado 3 vezes -- fica como esta e a
        -- nova data vai para o gestor decidir.
        v_caso_id := public.pedir_autorizacao_remarcacao(
          v_visita.id, p_proxima_data, p_proximo_horario,
          p_motivo_reagendamento,
          p_notas_reagendamento_original, p_notas_reagendamento_nova, NULL
        );
        v_desfecho := 'aguardando_gestor';
      ELSE
        -- 21/12: remarcar uma ligacao do externo trocando para presencial.
        -- reagendar_visita olha o canal ANTIGO (ligacao) e pularia a trava.
        IF p_proximo_canal = 'presencial'
           AND v_visita.channel <> 'presencial'
           AND (SELECT app_current_user_type()) IS NOT DISTINCT FROM 'collector'
           AND public.visita_fora_dia_programado(
             v_visita.collector_id, v_visita.client_city,
             v_visita.client_neighborhood, p_proxima_data
           ) THEN
          RAISE EXCEPTION '% fica fora das datas programadas de %: dia(s) % de cada mês.',
            to_char(p_proxima_data, 'DD/MM/YYYY'),
            v_visita.client_city || COALESCE(' — ' || NULLIF(v_visita.client_neighborhood, ''), ''),
            array_to_string(public.dias_programados_visita(
              v_visita.collector_id, v_visita.client_city, v_visita.client_neighborhood
            ), ', ')
            USING HINT = 'fora_dia_programado';
        END IF;
        SELECT id INTO v_nova_id
        FROM public.reagendar_visita(
          v_visita.id, p_proxima_data, p_proximo_horario,
          p_motivo_reagendamento,
          p_notas_reagendamento_original, p_notas_reagendamento_nova
        );
        IF p_proximo_canal IS NOT NULL THEN
          UPDATE public.scheduled_visits
          SET channel = p_proximo_canal
          WHERE id = v_nova_id;
        END IF;
        v_desfecho := 'reagendada';
      END IF;
    ELSE
      UPDATE public.scheduled_visits
      SET status = 'realizada',
          notes = COALESCE(p_rotulo_resultado, notes),
          data_visita_realizada = p_data::date,
          updated_at = now()
      WHERE id = v_visita.id;
      v_desfecho := 'realizada';
    END IF;
  END IF;

  -- 3. Proximo contato como acompanhamento (nao e remarcacao).
  IF v_nova_id IS NULL AND p_proxima_data IS NOT NULL AND p_situacao_liberacao IS NULL
     AND v_desfecho IS DISTINCT FROM 'aguardando_gestor' THEN
    IF v_achou AND NOT v_minha THEN
      RAISE EXCEPTION 'Este cliente já tem um agendamento ativo (de outro cobrador ou visita presencial). O contato não foi registrado.';
    END IF;

    -- Agendamento de OUTRO cobrador nao aparece no SELECT acima (RLS de
    -- scheduled_visits); quem barra e o indice unico -- traduz a mensagem.
    BEGIN
      INSERT INTO public.scheduled_visits (
        collector_id, client_document, client_name,
        scheduled_date, scheduled_time, status, notes,
        reschedule_count, channel, scheduled_by_manager_id,
        -- 21/12: endereco do agendamento que fechou (NULL se nao havia).
        client_address, client_number, client_neighborhood, client_city
      ) VALUES (
        v_usuario_id::text, p_documento, p_nome_cliente,
        p_proxima_data, p_proximo_horario, 'agendada', p_notas_proximo,
        0, COALESCE(p_proximo_canal, 'ligacao'),
        CASE WHEN v_autor IS DISTINCT FROM v_usuario_id THEN v_autor END,
        CASE WHEN v_minha THEN v_visita.client_address END,
        CASE WHEN v_minha THEN v_visita.client_number END,
        CASE WHEN v_minha THEN v_visita.client_neighborhood END,
        CASE WHEN v_minha THEN v_visita.client_city END
      )
      RETURNING id INTO v_nova_id;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'Este cliente já tem um agendamento ativo (de outro cobrador ou visita presencial). O contato não foi registrado.';
    END;
  END IF;

  -- 4. Desfecho que encerra o caso (hoje: contestacao -> SPC).
  IF p_situacao_liberacao IS NOT NULL THEN
    PERFORM public.liberar_cliente_da_carteira(p_documento, p_situacao_liberacao, NULL);
  END IF;

  RETURN jsonb_build_object(
    'visita_id', CASE WHEN v_minha THEN v_visita.id END,
    'desfecho', v_desfecho,
    'nova_visita_id', v_nova_id,
    'caso_id', v_caso_id
  );
END;
$function$;

-- 4b. Agenda (cards "Minha agenda" do externo e agenda por cobrador do
-- gestor): para o Externo so visita presencial -- a ligacao dele nao e
-- visita (decisao 3) e aparece em "Ligacoes de hoje". Carteira: sem mudanca.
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
      -- 21/12: ligacao do Externo fica fora da agenda de visitas dele.
      AND (v.channel = 'presencial'
           OR NOT EXISTS (
             SELECT 1 FROM public.users u
             WHERE u.id::text = v.collector_id AND u.type = 'collector'
           ))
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

-- 5. Concluir a visita com pedido de ligacao: fecha a visita (realizada,
-- desfecho "pediu para ligar") e cria a ligacao, numa transacao. A visita
-- fecha antes do INSERT, entao o indice "um agendamento ativo por cliente"
-- nao bloqueia. O texto do desfecho e o de VISIT_OUTCOMES (key
-- 'pediu_ligar', src/config/visitOutcomes.ts): mudou la, mude aqui.
CREATE OR REPLACE FUNCTION public.concluir_visita_pedindo_ligacao(
  p_visita_id uuid,
  p_data_ligacao date,
  p_horario time without time zone DEFAULT NULL,
  p_notas_ligacao text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  c_desfecho constant text := 'Visitado, cliente pediu para ligar.';
  c_prazo_max_dias constant integer := 30;  -- decisao 1 do plano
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
    RAISE EXCEPTION 'Só uma visita presencial pode ser concluída com pedido de ligação.';
  END IF;

  IF p_data_ligacao IS NULL OR p_data_ligacao <= v_hoje THEN
    RAISE EXCEPTION 'A ligação precisa ser a partir de amanhã.';
  END IF;

  IF p_data_ligacao > v_hoje + c_prazo_max_dias THEN
    RAISE EXCEPTION 'A ligação pode ser marcada para no máximo % dias (até %).',
      c_prazo_max_dias, to_char(v_hoje + c_prazo_max_dias, 'DD/MM/YYYY')
      USING HINT = 'prazo_ligacao';
  END IF;

  -- A visita aconteceu: fica realizada (conta como visita do externo).
  UPDATE public.scheduled_visits
  SET status = 'realizada',
      notes = c_desfecho,
      data_visita_realizada = v_hoje,
      updated_at = now()
  WHERE id = v_visita.id;

  -- Agendamento novo (nao e remarcacao: contador zerado, sem
  -- rescheduled_from_id). Leva o endereco para, se a ligacao virar visita,
  -- ela voltar ao agrupamento por cidade e as Datas Programadas.
  INSERT INTO public.scheduled_visits (
    collector_id, client_document, client_name,
    scheduled_date, scheduled_time, status, notes,
    reschedule_count, channel, scheduled_by_manager_id,
    client_address, client_number, client_neighborhood, client_city
  ) VALUES (
    v_visita.collector_id, v_visita.client_document, v_visita.client_name,
    p_data_ligacao, p_horario, 'agendada', NULLIF(btrim(p_notas_ligacao), ''),
    0, 'ligacao',
    CASE WHEN v_gestor THEN v_usuario END,
    v_visita.client_address, v_visita.client_number,
    v_visita.client_neighborhood, v_visita.client_city
  )
  RETURNING id INTO v_nova_id;

  RETURN jsonb_build_object('visita_id', v_visita.id, 'ligacao_id', v_nova_id);
END;
$function$;

-- Default privileges (20261106000003) ja tiram o EXECUTE de PUBLIC/anon.
GRANT EXECUTE ON FUNCTION public.concluir_visita_pedindo_ligacao(uuid, date, time without time zone, text)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.concluir_visita_pedindo_ligacao(uuid, date, time without time zone, text) IS
  'Externo conclui a visita com "pediu para ligar": visita realizada + agendamento channel=ligacao em ate 30 dias, numa transacao (21/12/2026).';
