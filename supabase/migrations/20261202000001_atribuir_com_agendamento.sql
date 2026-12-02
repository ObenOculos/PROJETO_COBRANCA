-- Atribuicao de cliente com agendamento em aberto (decisao do usuario 02/12).
--
-- Desde o item 14 (20261104000005) a RPC nao move cliente com agendamento
-- ativo -- nem quando o gestor responde "Sim, transferir agendamentos" no
-- BulkAssignmentModal. O cliente ficava com o cobrador atual, sem aviso.
--
-- Agora o chamador diz o que fazer com o agendamento (p_agendamentos):
--   'transferir' -> agendamento 'agendada' vai junto pro novo cobrador quando
--                   o canal serve pro perfil dele (presencial = Externo;
--                   ligacao/whatsapp = carteira). Canal que nao serve e
--                   cancelado (motivo "troca de cobrador").
--   'cancelar'   -> agendamento 'agendada' e cancelado (fica no historico)
--                   e o cliente vai sem ele.
--   NULL         -> comportamento antigo: trava (Saidas sem acao usa assim).
-- Tudo na mesma transacao: nenhum agendamento fica apontando pra quem nao tem
-- mais o cliente. 'cancelamento_solicitado' (aguardando o gestor) continua
-- travando, assim como acordo ativo.
--
-- Retorno vira jsonb pra tela dizer quem foi barrado (antes: so contagem de
-- parcelas, e "sucesso" mesmo com 0).
--
-- Corpo copiado de producao (pg_get_functiondef, 02/12).

DROP FUNCTION IF EXISTS public.atribuir_clientes_em_lote(text, text[], text[], text, text, text[]);

CREATE FUNCTION public.atribuir_clientes_em_lote(
  p_user_id text,
  p_documentos text[] DEFAULT '{}'::text[],
  p_clientes text[] DEFAULT '{}'::text[],
  p_situacao text DEFAULT NULL::text,
  p_gerente_id text DEFAULT NULL::text,
  p_manter_situacoes text[] DEFAULT '{}'::text[],
  p_agendamentos text DEFAULT NULL::text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer;
  v_tipo text;
  v_canais text[];
  v_docs text[];
  v_transferidos text[] := '{}';
  v_cancelados text[] := '{}';
  v_bloqueados text[];
  v_motivo text;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem executar esta ação.';
  END IF;

  IF p_agendamentos IS NOT NULL AND p_agendamentos NOT IN ('transferir', 'cancelar') THEN
    RAISE EXCEPTION 'p_agendamentos invalido: %', p_agendamentos;
  END IF;

  PERFORM set_config('cobranca.motivo', 'atribuicao', true);
  PERFORM set_config('cobranca.usuario_id', COALESCE((SELECT app_current_user_id())::text, ''), true);

  IF p_agendamentos IS NOT NULL THEN
    -- Mesma regra de config/profiles.ts (CHANNELS_BY_PROFILE).
    SELECT u.type INTO v_tipo FROM public.users u WHERE u.id = p_user_id::uuid;
    v_canais := CASE
      WHEN v_tipo = 'collector' THEN ARRAY['presencial']
      WHEN v_tipo IN ('internal_collector', 'third_party_collector', 'legal_collector')
        THEN ARRAY['ligacao', 'whatsapp']
      ELSE '{}'::text[]
    END;

    -- Clientes que de fato vao mudar: sem acordo ativo e sem pedido de
    -- cancelamento aguardando o gestor.
    SELECT COALESCE(array_agg(DISTINCT b.documento), '{}') INTO v_docs
    FROM public."BANCO_DADOS" b
    WHERE (b.documento = ANY (p_documentos) OR b.cliente = ANY (p_clientes))
      AND b.documento IS NOT NULL
      AND NOT public.cliente_tem_acordo_ativo(b.documento)
      AND NOT EXISTS (
        SELECT 1 FROM public.scheduled_visits v
        WHERE v.client_document = b.documento
          AND v.status = 'cancelamento_solicitado'
      );

    IF p_agendamentos = 'transferir' THEN
      WITH t AS (
        UPDATE public.scheduled_visits v
        SET collector_id = p_user_id,
            updated_at = now()
        WHERE v.client_document = ANY (v_docs)
          AND v.status = 'agendada'
          AND COALESCE(v.channel, 'presencial') = ANY (v_canais)
        RETURNING v.client_document
      )
      SELECT COALESCE(array_agg(DISTINCT client_document), '{}') INTO v_transferidos FROM t;
      v_motivo := 'Troca de cobrador: canal não serve para o novo cobrador';
    ELSE
      v_motivo := 'Troca de cobrador: cancelado pelo gestor na atribuição';
    END IF;

    -- O que sobrou em aberto (opcao 'cancelar', ou canal incompativel) e
    -- cancelado: status muda, linha fica como historico.
    WITH c AS (
      UPDATE public.scheduled_visits v
      SET status = 'cancelada',
          cancellation_request_date = now(),
          cancellation_request_reason = v_motivo,
          cancellation_approved_by = COALESCE((SELECT app_current_user_id())::text, p_gerente_id),
          cancellation_approved_at = now(),
          updated_at = now()
      WHERE v.client_document = ANY (v_docs)
        AND v.status = 'agendada'
      RETURNING v.client_document
    )
    SELECT COALESCE(array_agg(DISTINCT client_document), '{}') INTO v_cancelados FROM c;
  END IF;

  UPDATE public."BANCO_DADOS" b
  SET user_id  = p_user_id::uuid,
      situacao = CASE
        WHEN p_situacao IS NULL THEN b.situacao
        WHEN b.situacao = ANY (COALESCE(p_manter_situacoes, '{}')) THEN b.situacao
        ELSE p_situacao
      END
  WHERE (b.documento = ANY (p_documentos) OR b.cliente = ANY (p_clientes))
    AND NOT public.cliente_tem_acordo_ativo(b.documento)
    AND NOT public.cliente_tem_visita_agendada_ativa(b.documento);

  GET DIAGNOSTICS v_count = ROW_COUNT;

  -- Quem ficou com outro cobrador (acordo ativo ou agendamento travado).
  SELECT COALESCE(array_agg(DISTINCT b.documento), '{}') INTO v_bloqueados
  FROM public."BANCO_DADOS" b
  WHERE (b.documento = ANY (p_documentos) OR b.cliente = ANY (p_clientes))
    AND b.documento IS NOT NULL
    AND b.user_id IS DISTINCT FROM p_user_id::uuid;

  RETURN jsonb_build_object(
    'parcelas', v_count,
    'transferidos', to_jsonb(v_transferidos),
    'cancelados', to_jsonb(v_cancelados),
    'bloqueados', to_jsonb(v_bloqueados)
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.atribuir_clientes_em_lote(text, text[], text[], text, text, text[], text) TO authenticated, service_role;
