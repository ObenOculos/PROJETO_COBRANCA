-- Informar venda cancelada (cobrador): mensagem clara quando a venda ja foi
-- cancelada (16/12/2026, pedido do usuario). Caso real: venda cancelada na
-- SSOtica com a tela da cobradora desatualizada; ela tentou informar e viu
-- "Essas vendas nao tem parcela em aberto". Corpo copiado de producao
-- (pg_get_functiondef em 16/12); muda so a mensagem desse caso.

CREATE OR REPLACE FUNCTION public.informar_venda_cancelada(p_documento text, p_chaves bigint[], p_observacao text, p_tipo_contato text DEFAULT 'call'::text, p_em_nome_de uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_autor uuid := (SELECT app_current_user_id());
  v_tipo text := (SELECT app_current_user_type());
  v_resp uuid;
  v_hoje text := to_char((now() AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD');
  v_count integer;
BEGIN
  IF v_autor IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;
  IF v_tipo IS NULL
     OR v_tipo NOT IN ('manager', 'internal_collector', 'third_party_collector', 'legal_collector', 'collector') THEN
    RAISE EXCEPTION 'Perfil sem permissão.' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(trim(p_observacao), '') IS NULL THEN
    RAISE EXCEPTION 'Descreva o que o cliente informou sobre o cancelamento.';
  END IF;
  IF p_chaves IS NULL OR cardinality(p_chaves) = 0 THEN
    RAISE EXCEPTION 'Marque a venda que o cliente informou como cancelada.';
  END IF;
  IF p_tipo_contato NOT IN ('call', 'whatsapp', 'visit', 'email') THEN
    RAISE EXCEPTION 'Canal de contato inválido.';
  END IF;

  -- Responsavel do atendimento: quem registra, ou (so gestor) o cobrador
  -- escolhido -- mesma regra do registrar_contato.
  v_resp := v_autor;
  IF p_em_nome_de IS NOT NULL AND p_em_nome_de IS DISTINCT FROM v_autor THEN
    IF v_tipo IS DISTINCT FROM 'manager' THEN
      RAISE EXCEPTION 'Só o gestor pode registrar em nome de outro usuário.'
        USING ERRCODE = '42501';
    END IF;
    v_resp := p_em_nome_de;
  END IF;

  CREATE TEMP TABLE _alvo ON COMMIT DROP AS
  SELECT b.id_parcela,
         COALESCE(b.numero_titulo, b.venda_n, 0) AS chave,
         b.user_id,
         COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0) - COALESCE(b.desconto, 0) AS saldo
  FROM public."BANCO_DADOS" b
  WHERE b.documento = p_documento
    AND COALESCE(b.numero_titulo, b.venda_n, 0) = ANY (p_chaves)
    AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
    AND COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0) - COALESCE(b.desconto, 0) > 0.009;

  IF NOT EXISTS (SELECT 1 FROM _alvo) THEN
    -- 16/12: venda ja cancelada (na SSOtica, pelo gestor ou no Ciclone) com a
    -- tela do cobrador desatualizada -- diz o que houve em vez de 'sem
    -- parcela em aberto'.
    IF EXISTS (
      SELECT 1 FROM public."BANCO_DADOS" b
      WHERE b.documento = p_documento
        AND COALESCE(b.numero_titulo, b.venda_n, 0) = ANY (p_chaves)
    ) AND NOT EXISTS (
      SELECT 1 FROM public."BANCO_DADOS" b
      WHERE b.documento = p_documento
        AND COALESCE(b.numero_titulo, b.venda_n, 0) = ANY (p_chaves)
        AND lower(trim(COALESCE(b.status, ''))) <> 'cancelado'
    ) THEN
      RAISE EXCEPTION 'Esta venda já foi cancelada: não há nada a informar. Atualize a página.';
    END IF;
    RAISE EXCEPTION 'Essas vendas não têm parcela em aberto.';
  END IF;

  -- Cobrador so informa venda da propria carteira (todas as parcelas dele).
  IF v_tipo IS DISTINCT FROM 'manager'
     AND EXISTS (SELECT 1 FROM _alvo WHERE user_id IS DISTINCT FROM v_autor) THEN
    RAISE EXCEPTION 'Essa venda não está (inteira) na sua carteira.';
  END IF;
  IF v_resp IS DISTINCT FROM v_autor
     AND EXISTS (SELECT 1 FROM _alvo WHERE user_id IS DISTINCT FROM v_resp) THEN
    RAISE EXCEPTION 'Essa venda não está na carteira do cobrador escolhido.';
  END IF;

  IF EXISTS (SELECT 1 FROM _alvo a WHERE public.titulo_em_acordo_ativo(a.id_parcela)) THEN
    RAISE EXCEPTION 'Essa venda está em um acordo ativo: cancele o acordo antes de informar o cancelamento da venda.';
  END IF;

  -- 1. Atendimento registrado nas parcelas dessas vendas.
  INSERT INTO public.collection_attempts (
    collection_id, date, type, result, notes, collector_id, registrado_por_id
  )
  SELECT a.id_parcela::text, v_hoje, p_tipo_contato, 'sale_cancel_reported',
         trim(p_observacao), v_resp, v_autor
  FROM _alvo a;

  -- 2. Registro da informacao, uma linha por venda.
  INSERT INTO public.vendas_conferencia (
    documento, chave_venda, parcelas, valor_em_aberto, cobrador_id,
    informado_por, observacao
  )
  SELECT p_documento, a.chave, array_agg(a.id_parcela ORDER BY a.id_parcela),
         round(sum(a.saldo), 2), max(a.user_id::text)::uuid, v_autor, trim(p_observacao)
  FROM _alvo a
  GROUP BY a.chave;

  -- 3. Parcelas em aberto saem da carteira ate a conferencia.
  PERFORM set_config('cobranca.motivo', 'venda informada como cancelada (aguardando conferência)', true);
  PERFORM set_config('cobranca.usuario_id', v_autor::text, true);
  PERFORM set_config('cobranca.liberacao_autorizada', 'true', true);

  UPDATE public."BANCO_DADOS" b
  SET situacao = 'Aguardando conferência',
      user_id = NULL
  FROM _alvo a
  WHERE b.id_parcela = a.id_parcela;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  PERFORM set_config('cobranca.liberacao_autorizada', '', true);
  RETURN v_count;
END;
$function$;
