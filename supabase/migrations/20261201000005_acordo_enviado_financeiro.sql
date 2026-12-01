-- Acordo enviado ao financeiro (01/12/2026).
--
-- Pedido do usuario: depois de criar o acordo, o cobrador precisa mandar ao
-- financeiro (que lanca a renegociacao no Ciclone). O app lembra, abre o
-- WhatsApp do financeiro com o resumo e registra quando foi enviado; o
-- gestor ve os acordos novos em Correcoes.
--
-- 1) acordo_configuracao_padrao.whatsapp_financeiro: numero cadastrado pelo
--    gestor (segue a vigencia da configuracao).
-- 2) definir_configuracao_padrao_acordo ganha p_whatsapp_financeiro (corpo
--    de PRODUCAO, 01/12; assinatura nova -> derruba a antiga).
-- 3) acordos.enviado_financeiro_em/_por: fato registrado uma vez (nao se
--    sobrescreve).
-- 4) marcar_acordo_enviado_financeiro: quem fez o acordo, o responsavel ou
--    o gestor.

ALTER TABLE public.acordo_configuracao_padrao
  ADD COLUMN IF NOT EXISTS whatsapp_financeiro text;

ALTER TABLE public.acordos
  ADD COLUMN IF NOT EXISTS enviado_financeiro_em timestamptz,
  ADD COLUMN IF NOT EXISTS enviado_financeiro_por uuid REFERENCES public.users(id);

DROP FUNCTION public.definir_configuracao_padrao_acordo(numeric, numeric, numeric, numeric, integer, text, text, text, text);

CREATE OR REPLACE FUNCTION public.definir_configuracao_padrao_acordo(p_multa_percentual numeric, p_juros_percentual_am numeric, p_desconto_padrao_percentual numeric, p_desconto_maximo_percentual numeric, p_dias_entre_parcelas integer, p_empresa_nome text, p_empresa_cnpj text, p_empresa_endereco text, p_empresa_chave_pix text, p_whatsapp_financeiro text DEFAULT NULL::text)
 RETURNS acordo_configuracao_padrao
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_nova public.acordo_configuracao_padrao;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem definir a configuração padrão de acordo.';
  END IF;

  UPDATE public.acordo_configuracao_padrao
  SET vigente_ate = v_hoje
  WHERE vigente_ate IS NULL;

  INSERT INTO public.acordo_configuracao_padrao (
    multa_percentual, juros_percentual_am, desconto_padrao_percentual,
    desconto_maximo_percentual, dias_entre_parcelas,
    empresa_nome, empresa_cnpj, empresa_endereco, empresa_chave_pix,
    whatsapp_financeiro, vigente_desde, created_by
  ) VALUES (
    p_multa_percentual, p_juros_percentual_am, p_desconto_padrao_percentual,
    p_desconto_maximo_percentual, p_dias_entre_parcelas,
    p_empresa_nome, p_empresa_cnpj, p_empresa_endereco, p_empresa_chave_pix,
    NULLIF(btrim(COALESCE(p_whatsapp_financeiro, '')), ''),
    v_hoje, (SELECT app_current_user_id())
  )
  RETURNING * INTO v_nova;

  RETURN v_nova;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.definir_configuracao_padrao_acordo(numeric, numeric, numeric, numeric, integer, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.definir_configuracao_padrao_acordo(numeric, numeric, numeric, numeric, integer, text, text, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.marcar_acordo_enviado_financeiro(p_acordo_id uuid)
 RETURNS public.acordos
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := (SELECT app_current_user_id());
  v_tipo text := (SELECT app_current_user_type());
  v_acordo public.acordos%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  SELECT * INTO v_acordo FROM public.acordos WHERE id = p_acordo_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Acordo não encontrado.';
  END IF;

  IF v_tipo IS DISTINCT FROM 'manager'
     AND v_acordo.collector_id IS DISTINCT FROM v_user
     AND v_acordo.created_by_id IS DISTINCT FROM v_user THEN
    RAISE EXCEPTION 'Sem permissão para este acordo.' USING ERRCODE = '42501';
  END IF;

  -- Fato registrado uma vez: um segundo envio nao muda a data.
  IF v_acordo.enviado_financeiro_em IS NULL THEN
    UPDATE public.acordos
    SET enviado_financeiro_em = now(), enviado_financeiro_por = v_user
    WHERE id = p_acordo_id
    RETURNING * INTO v_acordo;
  END IF;

  RETURN v_acordo;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.marcar_acordo_enviado_financeiro(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marcar_acordo_enviado_financeiro(uuid) TO authenticated, service_role;
