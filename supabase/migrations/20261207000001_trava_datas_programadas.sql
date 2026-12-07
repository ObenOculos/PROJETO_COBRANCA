-- Trava das Datas Programadas (07/12/2026).
--
-- Antes: as Datas Programadas (allowed_visit_dates: cobrador + cidade +
-- bairro opcional + dia do mes) so SUGERIAM a data no agendamento do
-- cobrador externo. Ele podia agendar/remarcar para qualquer dia.
--
-- Decisao do usuario (07/12): com a trava LIGADA, quando a cidade/bairro do
-- cliente tem dias cadastrados para o cobrador:
--   * agendar fora desses dias: bloqueado;
--   * remarcar fora desses dias: vira pedido de autorizacao ao gestor
--     (casos_gestor, motivo 'fora_dia_programado'), mesmo fluxo da
--     reincidencia (item 83).
-- Cidade/bairro SEM dia cadastrado continua livre. Gestor e livre sempre.
-- A trava liga/desliga em Configuracoes (configuracoes_sistema); nasce
-- DESLIGADA, para nada mudar ate o gestor ligar.
--
-- Precedencia bairro -> cidade igual a resolveAllowedConfigs
-- (src/utils/visitScheduling.ts): se o bairro do cliente tem regra propria,
-- vale ela; senao vale a regra da cidade inteira (bairro vazio); regra de
-- OUTRO bairro nao se aplica.
--
-- Corpos de reagendar_visita, pedir_autorizacao_remarcacao e
-- decidir_caso_gestor copiados de PRODUCAO (pg_get_functiondef, 07/12).

-- ---------------------------------------------------------------------------
-- 1. Configuracoes do sistema (chave -> valor), com historico.
-- ---------------------------------------------------------------------------
CREATE TABLE public.configuracoes_sistema (
  chave text PRIMARY KEY,
  valor jsonb NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.users(id)
);

COMMENT ON TABLE public.configuracoes_sistema IS
  'Liga/desliga e parametros gerais do sistema, definidos pelo gestor em Configuracoes. Escrita so pela RPC definir_configuracao_sistema (que tambem grava o historico).';

CREATE TABLE public.configuracoes_sistema_historico (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chave text NOT NULL,
  valor_anterior jsonb,
  valor_novo jsonb NOT NULL,
  alterado_por uuid REFERENCES public.users(id),
  alterado_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.configuracoes_sistema ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracoes_sistema_historico ENABLE ROW LEVEL SECURITY;

-- Todo autenticado le (o cobrador precisa saber se a trava esta ligada).
CREATE POLICY "select_todos" ON public.configuracoes_sistema
  FOR SELECT TO authenticated
  USING (true);
CREATE POLICY "select_gestor" ON public.configuracoes_sistema_historico
  FOR SELECT TO authenticated
  USING ((SELECT app_current_user_type()) = 'manager');
-- Sem policy de INSERT/UPDATE/DELETE: escrita so pela RPC abaixo.

INSERT INTO public.configuracoes_sistema (chave, valor)
VALUES ('trava_datas_programadas', 'false'::jsonb);

CREATE OR REPLACE FUNCTION public.definir_configuracao_sistema(
  p_chave text,
  p_valor jsonb
)
RETURNS public.configuracoes_sistema
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT app_current_user_id());
  v_anterior jsonb;
  v_linha public.configuracoes_sistema%ROWTYPE;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem alterar as configurações.';
  END IF;
  IF p_chave IS DISTINCT FROM 'trava_datas_programadas' THEN
    RAISE EXCEPTION 'Configuração desconhecida: %.', p_chave;
  END IF;
  IF p_valor IS NULL OR jsonb_typeof(p_valor) <> 'boolean' THEN
    RAISE EXCEPTION 'Valor inválido para %: use verdadeiro ou falso.', p_chave;
  END IF;

  SELECT valor INTO v_anterior
  FROM public.configuracoes_sistema WHERE chave = p_chave FOR UPDATE;

  INSERT INTO public.configuracoes_sistema AS c (chave, valor, atualizado_em, atualizado_por)
  VALUES (p_chave, p_valor, now(), v_uid)
  ON CONFLICT (chave) DO UPDATE
    SET valor = EXCLUDED.valor,
        atualizado_em = EXCLUDED.atualizado_em,
        atualizado_por = EXCLUDED.atualizado_por
  RETURNING * INTO v_linha;

  IF v_anterior IS DISTINCT FROM p_valor THEN
    INSERT INTO public.configuracoes_sistema_historico
      (chave, valor_anterior, valor_novo, alterado_por)
    VALUES (p_chave, v_anterior, p_valor, v_uid);
  END IF;

  RETURN v_linha;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.definir_configuracao_sistema(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.definir_configuracao_sistema(text, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Regras: dias aplicaveis e "fora do dia programado".
--    Chamadas so de dentro de outras funcoes SECURITY DEFINER / trigger (o
--    front calcula o mesmo com resolveAllowedConfigs), por isso sem GRANT.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dias_programados_visita(
  p_collector_id text,
  p_city text,
  p_neighborhood text
)
RETURNS integer[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH base AS (
    SELECT a.allowed_date, a.neighborhood
    FROM public.allowed_visit_dates a
    JOIN public.users u ON u.id = a.collector_id AND u.type = 'collector'
    WHERE a.collector_id::text = p_collector_id
      AND a.city = p_city
      AND a.allowed_date IS NOT NULL
  ),
  especifico AS (
    SELECT allowed_date FROM base
    WHERE COALESCE(p_neighborhood, '') <> ''
      AND base.neighborhood = p_neighborhood
  )
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM especifico) THEN
      (SELECT array_agg(DISTINCT allowed_date ORDER BY allowed_date) FROM especifico)
    ELSE
      (SELECT array_agg(DISTINCT allowed_date ORDER BY allowed_date)
       FROM base WHERE COALESCE(base.neighborhood, '') = '')
  END;
$function$;

-- true = trava ligada E a cidade/bairro tem dia cadastrado para o cobrador
-- E a data cai fora desses dias. Sem regra (ou trava desligada) = false.
CREATE OR REPLACE FUNCTION public.visita_fora_dia_programado(
  p_collector_id text,
  p_city text,
  p_neighborhood text,
  p_data date
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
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
  v_dias := public.dias_programados_visita(p_collector_id, p_city, p_neighborhood);
  IF v_dias IS NULL OR cardinality(v_dias) = 0 THEN
    RETURN false;
  END IF;
  RETURN NOT (extract(day FROM p_data)::integer = ANY (v_dias));
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.dias_programados_visita(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.visita_fora_dia_programado(text, text, text, date) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Agendamento novo do externo fora do dia: bloqueado.
--    So quando quem grava e o proprio cobrador externo ('collector'):
--    gestor, rotinas do sistema (sem login) e remarcacao (rescheduled_from_id,
--    tratada em reagendar_visita) nao passam por aqui.
-- ---------------------------------------------------------------------------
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

REVOKE EXECUTE ON FUNCTION public.trg_agendamento_dia_programado() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER agendamento_dia_programado
  BEFORE INSERT ON public.scheduled_visits
  FOR EACH ROW EXECUTE FUNCTION public.trg_agendamento_dia_programado();

-- ---------------------------------------------------------------------------
-- 4. Motivo novo nos casos do gestor.
-- ---------------------------------------------------------------------------
ALTER TABLE public.casos_gestor DROP CONSTRAINT casos_gestor_motivo_check;
ALTER TABLE public.casos_gestor ADD CONSTRAINT casos_gestor_motivo_check
  CHECK (motivo = ANY (ARRAY[
    'limite_remarcacao'::text,
    'tentativas_sem_retorno'::text,
    'fora_dia_programado'::text
  ]));

-- Status novo: pedido de remarcacao recusado pelo gestor (a visita fica como
-- esta). 'encerrado' continua sendo so o encerramento automatico do sistema.
ALTER TABLE public.casos_gestor DROP CONSTRAINT casos_gestor_status_check;
ALTER TABLE public.casos_gestor ADD CONSTRAINT casos_gestor_status_check
  CHECK (status = ANY (ARRAY[
    'pendente'::text, 'mantido'::text, 'spc'::text, 'encerrado'::text,
    'recusado'::text
  ]));

-- ---------------------------------------------------------------------------
-- 5. reagendar_visita: remarcar fora do dia programado precisa do gestor.
--    (corpo de producao + bloco "fora_dia_programado")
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
    IF COALESCE(v_visita.reschedule_count, 0) >= 3 THEN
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

  RETURN QUERY SELECT * FROM public.scheduled_visits WHERE id = v_nova_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. pedir_autorizacao_remarcacao: aceita tambem o pedido "fora do dia".
--    3+ remarcacoes continua como 'limite_remarcacao' (prioridade).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pedir_autorizacao_remarcacao(p_visit_id uuid, p_nova_data date, p_novo_horario time without time zone DEFAULT NULL::time without time zone, p_motivo_chave text DEFAULT NULL::text, p_notas_original text DEFAULT NULL::text, p_notas_nova text DEFAULT NULL::text, p_observacao text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT app_current_user_id());
  v_visita public.scheduled_visits%ROWTYPE;
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_limite date;
  v_id uuid;
  v_motivo text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  SELECT * INTO v_visita
  FROM public.scheduled_visits
  WHERE id = p_visit_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Visita não encontrada.';
  END IF;

  IF v_visita.collector_id IS DISTINCT FROM v_uid::text THEN
    RAISE EXCEPTION 'Sem permissão para este agendamento.';
  END IF;
  IF v_visita.status <> 'agendada' THEN
    RAISE EXCEPTION 'Este agendamento não está mais em aberto. Atualize a lista.';
  END IF;
  IF COALESCE(v_visita.reschedule_count, 0) >= 3 THEN
    v_motivo := 'limite_remarcacao';
  ELSIF public.visita_fora_dia_programado(
          v_visita.collector_id, v_visita.client_city,
          v_visita.client_neighborhood, p_nova_data
        ) THEN
    v_motivo := 'fora_dia_programado';
  ELSE
    RAISE EXCEPTION 'Este agendamento ainda pode ser remarcado sem autorização.';
  END IF;
  IF p_nova_data IS NULL OR p_nova_data < v_hoje THEN
    RAISE EXCEPTION 'Escolha uma data a partir de hoje.';
  END IF;
  v_limite := GREATEST(v_visita.scheduled_date, v_hoje) + 60;
  IF p_nova_data > v_limite THEN
    RAISE EXCEPTION 'A nova data passa do limite de 60 dias a partir do agendamento (até %).',
      to_char(v_limite, 'DD/MM/YYYY')
      USING HINT = 'prazo_remarcacao';
  END IF;

  INSERT INTO public.casos_gestor AS c (
    documento, cliente_nome, collector_id, motivo, quantidade,
    visita_id, nova_data, novo_horario, motivo_reagendamento,
    notas_original, notas_nova, observacao
  ) VALUES (
    v_visita.client_document, v_visita.client_name, v_uid,
    v_motivo, COALESCE(v_visita.reschedule_count, 0),
    v_visita.id, p_nova_data, p_novo_horario, p_motivo_chave,
    p_notas_original, p_notas_nova, p_observacao
  )
  ON CONFLICT (documento, motivo) WHERE status = 'pendente'
  DO UPDATE SET
    quantidade = EXCLUDED.quantidade,
    visita_id = EXCLUDED.visita_id,
    nova_data = EXCLUDED.nova_data,
    novo_horario = EXCLUDED.novo_horario,
    motivo_reagendamento = EXCLUDED.motivo_reagendamento,
    notas_original = EXCLUDED.notas_original,
    notas_nova = EXCLUDED.notas_nova,
    observacao = COALESCE(EXCLUDED.observacao, c.observacao),
    atualizado_em = now()
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 7. decidir_caso_gestor: aprovar ("manter") tambem remarca o pedido
--    'fora_dia_programado'; decisao nova 'recusar' (so para pedidos de
--    remarcacao) fecha o pedido como 'recusado' e mantem a visita como esta.
--    Pedido "fora do dia" nao vai para o SPC (nao e reincidencia).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.decidir_caso_gestor(p_caso_id uuid, p_decisao text, p_observacao text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT app_current_user_id());
  v_caso public.casos_gestor%ROWTYPE;
  v_visita_status text;
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_remarcou boolean := false;
  v_liberadas integer;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem decidir estes casos.';
  END IF;
  IF p_decisao NOT IN ('manter', 'spc', 'recusar') THEN
    RAISE EXCEPTION 'Decisão inválida.';
  END IF;

  SELECT * INTO v_caso FROM public.casos_gestor WHERE id = p_caso_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Caso não encontrado.';
  END IF;
  IF v_caso.status <> 'pendente' THEN
    RAISE EXCEPTION 'Este caso já foi decidido.';
  END IF;

  IF p_decisao = 'recusar' THEN
    IF v_caso.motivo NOT IN ('limite_remarcacao', 'fora_dia_programado') THEN
      RAISE EXCEPTION 'Só pedidos de remarcação podem ser recusados.';
    END IF;
    UPDATE public.casos_gestor
    SET status = 'recusado', decidido_por = v_uid, decidido_em = now(),
        observacao_gestor = p_observacao, atualizado_em = now()
    WHERE id = v_caso.id;
  ELSIF p_decisao = 'spc' THEN
    IF v_caso.motivo = 'fora_dia_programado' THEN
      RAISE EXCEPTION 'Pedido fora das datas programadas não vai para o SPC: autorize ou recuse.';
    END IF;
    v_liberadas := public.liberar_cliente_da_carteira(
      v_caso.documento, 'Aguardando Jurídico', NULL
    );
    IF COALESCE(v_liberadas, 0) = 0 THEN
      RAISE EXCEPTION 'Não foi possível mandar para o SPC: o cliente tem acordo ativo ou já saiu da carteira.';
    END IF;
    UPDATE public.casos_gestor
    SET status = 'spc', decidido_por = v_uid, decidido_em = now(),
        observacao_gestor = p_observacao, atualizado_em = now()
    WHERE documento = v_caso.documento AND status = 'pendente';
  ELSE
    IF v_caso.motivo IN ('limite_remarcacao', 'fora_dia_programado')
       AND v_caso.visita_id IS NOT NULL
       AND v_caso.nova_data IS NOT NULL AND v_caso.nova_data >= v_hoje THEN
      SELECT status INTO v_visita_status
      FROM public.scheduled_visits WHERE id = v_caso.visita_id;
      IF v_visita_status = 'agendada' THEN
        PERFORM public.reagendar_visita(
          v_caso.visita_id, v_caso.nova_data, v_caso.novo_horario,
          v_caso.motivo_reagendamento, v_caso.notas_original, v_caso.notas_nova
        );
        v_remarcou := true;
      END IF;
    END IF;
    UPDATE public.casos_gestor
    SET status = 'mantido', decidido_por = v_uid, decidido_em = now(),
        observacao_gestor = p_observacao, atualizado_em = now()
    WHERE id = v_caso.id;
  END IF;

  RETURN jsonb_build_object('decisao', p_decisao, 'remarcou', v_remarcou);
END;
$function$;
