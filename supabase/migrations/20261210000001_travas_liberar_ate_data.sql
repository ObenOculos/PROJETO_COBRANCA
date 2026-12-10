-- Travas do agendamento: "Liberar até uma data" (10/12/2026).
--
-- Decisoes do usuario (10/12):
--   * a liberacao solta as DUAS travas que mandam o cobrador ao gestor: as
--     Datas Programadas (20261207000001) e o limite de 3 remarcacoes
--     (20261118000003). O limite de 60 dias continua;
--   * vale a data da VISITA: com liberacao ate 31/12, visita ate 31/12 e
--     livre; de janeiro em diante segue as travas normais;
--   * passado o prazo, tudo volta sozinho (a regra compara com hoje; nao
--     depende de rotina agendada). O contador de remarcacoes continua subindo
--     durante a liberacao.
-- Vale para todos os cobradores. Nasce SEM liberacao: nada muda ate o gestor
-- escolher a data em Configuracoes > Agendamento.
--
-- Corpos de definir_configuracao_sistema, visita_fora_dia_programado,
-- reagendar_visita e registrar_contato copiados de PRODUCAO
-- (pg_get_functiondef, 10/12).

-- ---------------------------------------------------------------------------
-- 1. Configuracao nova: 'travas_liberadas_ate' = "YYYY-MM-DD" ou null.
-- ---------------------------------------------------------------------------
INSERT INTO public.configuracoes_sistema (chave, valor)
VALUES ('travas_liberadas_ate', 'null'::jsonb)
ON CONFLICT (chave) DO NOTHING;

CREATE OR REPLACE FUNCTION public.definir_configuracao_sistema(p_chave text, p_valor jsonb)
 RETURNS configuracoes_sistema
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT app_current_user_id());
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_valor jsonb := p_valor;
  v_data date;
  v_anterior jsonb;
  v_linha public.configuracoes_sistema%ROWTYPE;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem alterar as configurações.';
  END IF;

  IF p_chave = 'trava_datas_programadas' THEN
    IF v_valor IS NULL OR jsonb_typeof(v_valor) <> 'boolean' THEN
      RAISE EXCEPTION 'Valor inválido para %: use verdadeiro ou falso.', p_chave;
    END IF;
  ELSIF p_chave = 'travas_liberadas_ate' THEN
    -- null (SQL ou JSON) = encerrar a liberacao.
    v_valor := COALESCE(v_valor, 'null'::jsonb);
    IF jsonb_typeof(v_valor) <> 'null' THEN
      IF jsonb_typeof(v_valor) <> 'string'
         OR (v_valor #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        RAISE EXCEPTION 'Data inválida para a liberação.';
      END IF;
      v_data := (v_valor #>> '{}')::date;
      IF v_data < v_hoje THEN
        RAISE EXCEPTION 'Escolha uma data a partir de hoje.';
      END IF;
      IF v_data > v_hoje + 180 THEN
        RAISE EXCEPTION 'A liberação pode ir até %.', to_char(v_hoje + 180, 'DD/MM/YYYY');
      END IF;
    END IF;
  ELSE
    RAISE EXCEPTION 'Configuração desconhecida: %.', p_chave;
  END IF;

  SELECT valor INTO v_anterior
  FROM public.configuracoes_sistema WHERE chave = p_chave FOR UPDATE;

  INSERT INTO public.configuracoes_sistema AS c (chave, valor, atualizado_em, atualizado_por)
  VALUES (p_chave, v_valor, now(), v_uid)
  ON CONFLICT (chave) DO UPDATE
    SET valor = EXCLUDED.valor,
        atualizado_em = EXCLUDED.atualizado_em,
        atualizado_por = EXCLUDED.atualizado_por
  RETURNING * INTO v_linha;

  IF v_anterior IS DISTINCT FROM v_valor THEN
    INSERT INTO public.configuracoes_sistema_historico
      (chave, valor_anterior, valor_novo, alterado_por)
    VALUES (p_chave, v_anterior, v_valor, v_uid);
  END IF;

  RETURN v_linha;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 2. Regra unica: a visita nesta data esta liberada das travas?
--    Espelho no front: travasLiberadasPara (src/config/travasAgendamento.ts).
--    GRANT a authenticated porque registrar_contato roda como o usuario.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.travas_agendamento_liberadas(p_data date)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT p_data <= (valor #>> '{}')::date
       AND (now() AT TIME ZONE 'America/Sao_Paulo')::date <= (valor #>> '{}')::date
    FROM public.configuracoes_sistema
    WHERE chave = 'travas_liberadas_ate'
  ), false);
$function$;

REVOKE EXECUTE ON FUNCTION public.travas_agendamento_liberadas(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.travas_agendamento_liberadas(date) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Datas Programadas: visita liberada nunca esta "fora do dia".
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.visita_fora_dia_programado(p_collector_id text, p_city text, p_neighborhood text, p_data date)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_dias integer[];
BEGIN
  IF NOT COALESCE(
    (SELECT (valor)::text = 'true' FROM public.configuracoes_sistema
     WHERE chave = 'trava_datas_programadas'),
    false
  ) THEN
    RETURN false;
  END IF;
  IF p_data IS NULL OR COALESCE(p_city, '') = '' OR p_collector_id IS NULL THEN
    RETURN false;
  END IF;
  -- 10/12: "Liberar até uma data".
  IF public.travas_agendamento_liberadas(p_data) THEN
    RETURN false;
  END IF;
  v_dias := public.dias_programados_visita(p_collector_id, p_city, p_neighborhood);
  IF v_dias IS NULL OR cardinality(v_dias) = 0 THEN
    RETURN false;
  END IF;
  RETURN NOT (extract(day FROM p_data)::integer = ANY (v_dias));
END;
$function$;

-- ---------------------------------------------------------------------------
-- 4. reagendar_visita: limite de 3 solto na liberacao; fecha o pedido pendente.
-- ---------------------------------------------------------------------------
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
    IF public.visita_fora_dia_programado(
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
$function$
;

-- ---------------------------------------------------------------------------
-- 5. registrar_contato: mesmo limite, pelo "Atender".
-- ---------------------------------------------------------------------------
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
        reschedule_count, channel, scheduled_by_manager_id
      ) VALUES (
        v_usuario_id::text, p_documento, p_nome_cliente,
        p_proxima_data, p_proximo_horario, 'agendada', p_notas_proximo,
        0, COALESCE(p_proximo_canal, 'ligacao'),
        CASE WHEN v_autor IS DISTINCT FROM v_usuario_id THEN v_autor END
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
$function$
;
