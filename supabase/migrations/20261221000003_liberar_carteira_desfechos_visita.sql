-- Cobrador externo: "Nao encontrei > Mudou de endereco / Endereco nao
-- existe" (situacao 'Aguardando Interno') e "Encontrei > Faleceu"
-- ('Falecido') nao tiravam o cliente da carteira (21/12/2026).
--
-- liberar_cliente_da_carteira so aceitava 'Aguardando Juridico' (SPC) vindo
-- de cobrador: a visita ficava 'nao_encontrado'/'faleceu', a RPC recusava, o
-- erro so ia para o console e o cliente continuava na carteira -- enquanto a
-- tela dizia "saiu da sua carteira". Agora aceita as tres situacoes que o
-- app preve (config/visitOutcomes: visitReleaseSituacao, releasesTo,
-- SITUACAO_SPC). As outras travas (so cliente da propria carteira) seguem.
--
-- Corpo copiado de PRODUCAO (pg_get_functiondef, 21/12); mudanca marcada.

CREATE OR REPLACE FUNCTION public.liberar_cliente_da_carteira(p_documento text, p_situacao text, p_usuario_id text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer;
  v_usuario_id uuid := (SELECT app_current_user_id());
  v_user_type text := (SELECT app_current_user_type());
BEGIN
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  IF v_user_type IS DISTINCT FROM 'manager' THEN
    -- Cobrador so encerra o caso do proprio cliente, e so pelos desfechos
    -- que o app preve (config/visitOutcomes.ts): contestacao/SPC, nao
    -- encontrado (Cobranca Interna) e falecido. 21/12: antes so SPC.
    IF p_situacao IS NULL
       OR p_situacao NOT IN ('Aguardando Jurídico', 'Aguardando Interno', 'Falecido') THEN
      RAISE EXCEPTION 'Cobrador só pode liberar cliente para "Aguardando Jurídico", "Aguardando Interno" ou "Falecido".';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public."BANCO_DADOS"
      WHERE documento = p_documento AND user_id = v_usuario_id
    ) OR EXISTS (
      SELECT 1 FROM public."BANCO_DADOS"
      WHERE documento = p_documento
        AND user_id IS NOT NULL AND user_id <> v_usuario_id
    ) THEN
      RAISE EXCEPTION 'Este cliente não está na sua carteira.';
    END IF;
  END IF;

  PERFORM set_config('cobranca.motivo', 'liberacao: ' || COALESCE(p_situacao, ''), true);
  PERFORM set_config('cobranca.usuario_id', v_usuario_id::text, true);
  -- Autoriza trg_protege_atribuicao a aceitar user_id -> NULL vindo daqui.
  PERFORM set_config('cobranca.liberacao_autorizada', 'true', true);

  UPDATE public."BANCO_DADOS" b
  SET situacao = p_situacao,
      user_id  = NULL
  WHERE b.documento = p_documento
    AND NOT public.cliente_tem_acordo_ativo(b.documento);

  GET DIAGNOSTICS v_count = ROW_COUNT;

  PERFORM set_config('cobranca.liberacao_autorizada', '', true);
  RETURN v_count;
END;
$function$;
