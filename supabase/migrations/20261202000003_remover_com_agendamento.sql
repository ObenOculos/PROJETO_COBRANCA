-- "Remover cobrador atual" com agendamento em aberto (decisao do usuario
-- 02/12, item 105). Mesma trava silenciosa que a atribuicao tinha: cliente
-- com agendamento ficava com o cobrador e a tela dizia "sucesso".
--
-- p_agendamentos:
--   'cancelar' -> agendamento 'agendada' e cancelado (motivo "Troca de
--                 cobrador", fica no historico) e o cliente fica sem cobrador.
--   NULL       -> trava antiga.
-- Acordo ativo e 'cancelamento_solicitado' continuam travando. Retorno vira
-- jsonb (parcelas, cancelados, bloqueados) pra tela dizer quem ficou de fora.
--
-- Corpo copiado de producao (pg_get_functiondef, 02/12).

DROP FUNCTION IF EXISTS public.remover_cobrador_em_lote(text[], text[], text);

CREATE FUNCTION public.remover_cobrador_em_lote(
  p_documentos text[] DEFAULT '{}'::text[],
  p_clientes text[] DEFAULT '{}'::text[],
  p_usuario_id text DEFAULT NULL::text,
  p_agendamentos text DEFAULT NULL::text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer;
  v_docs text[];
  v_cancelados text[] := '{}';
  v_bloqueados text[];
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem executar esta ação.';
  END IF;

  IF p_agendamentos IS NOT NULL AND p_agendamentos <> 'cancelar' THEN
    RAISE EXCEPTION 'p_agendamentos invalido: %', p_agendamentos;
  END IF;

  PERFORM set_config('cobranca.motivo', 'remocao', true);
  PERFORM set_config('cobranca.usuario_id', COALESCE((SELECT app_current_user_id())::text, ''), true);

  IF p_agendamentos = 'cancelar' THEN
    SELECT COALESCE(array_agg(DISTINCT b.documento), '{}') INTO v_docs
    FROM public."BANCO_DADOS" b
    WHERE (b.documento = ANY (p_documentos) OR b.cliente = ANY (p_clientes))
      AND b.documento IS NOT NULL
      AND b.user_id IS NOT NULL
      AND NOT public.cliente_tem_acordo_ativo(b.documento)
      AND NOT EXISTS (
        SELECT 1 FROM public.scheduled_visits v
        WHERE v.client_document = b.documento
          AND v.status = 'cancelamento_solicitado'
      );

    WITH c AS (
      UPDATE public.scheduled_visits v
      SET status = 'cancelada',
          cancellation_request_date = now(),
          cancellation_request_reason = 'Troca de cobrador: cobrador removido pelo gestor',
          cancellation_approved_by = COALESCE((SELECT app_current_user_id())::text, p_usuario_id),
          cancellation_approved_at = now(),
          updated_at = now()
      WHERE v.client_document = ANY (v_docs)
        AND v.status = 'agendada'
      RETURNING v.client_document
    )
    SELECT COALESCE(array_agg(DISTINCT client_document), '{}') INTO v_cancelados FROM c;
  END IF;

  UPDATE public."BANCO_DADOS" b
  SET user_id = NULL
  WHERE (b.documento = ANY (p_documentos) OR b.cliente = ANY (p_clientes))
    AND b.user_id IS NOT NULL
    AND NOT public.cliente_tem_acordo_ativo(b.documento)
    AND NOT public.cliente_tem_visita_agendada_ativa(b.documento);

  GET DIAGNOSTICS v_count = ROW_COUNT;

  SELECT COALESCE(array_agg(DISTINCT b.documento), '{}') INTO v_bloqueados
  FROM public."BANCO_DADOS" b
  WHERE (b.documento = ANY (p_documentos) OR b.cliente = ANY (p_clientes))
    AND b.documento IS NOT NULL
    AND b.user_id IS NOT NULL;

  RETURN jsonb_build_object(
    'parcelas', v_count,
    'cancelados', to_jsonb(v_cancelados),
    'bloqueados', to_jsonb(v_bloqueados)
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.remover_cobrador_em_lote(text[], text[], text, text) TO authenticated, service_role;
