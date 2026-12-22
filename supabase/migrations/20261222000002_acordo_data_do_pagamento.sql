-- Data do pagamento do acordo (22/12/2026, pedido do usuario): a entrada passa
-- a aceitar o dia em que o cliente pagou, e o banco confere a data de qualquer
-- parcela: ate 30 dias atras, nunca no futuro (antes nao havia limite).
-- Corpo copiado de PRODUCAO em 22/12/2026 (pg_get_functiondef); muda so a
-- conferencia da data. Mesma assinatura: os GRANTs ficam como estao.

CREATE OR REPLACE FUNCTION public.registrar_pagamento_acordo(p_acordo_parcela_id uuid, p_valor_pago numeric, p_data_pagamento date, p_notes text DEFAULT NULL::text, p_credito_para uuid DEFAULT NULL::uuid)
 RETURNS acordo_pagamentos
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_collector_id uuid := (SELECT app_current_user_id());
  v_user_type text := (SELECT app_current_user_type());
  v_acordo_collector uuid;
  v_credito uuid;
  v_acordo_id uuid;
  v_titulo text;
  v_pago_em date;
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF v_collector_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  SELECT a.collector_id, a.id INTO v_acordo_collector, v_acordo_id
  FROM public.acordos a
  JOIN public.acordo_parcelas ap ON ap.acordo_id = a.id
  WHERE ap.id = p_acordo_parcela_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parcela de acordo não encontrada.';
  END IF;

  IF v_user_type IS DISTINCT FROM 'manager' AND v_acordo_collector IS DISTINCT FROM v_collector_id THEN
    RAISE EXCEPTION 'Sem permissão para registrar pagamento neste acordo.';
  END IF;

  -- 22/12/2026: a data em que o cliente PAGOU, mesma regra do process_payment
  -- (ate 30 dias atras, nunca no futuro). O registro fica em created_at.
  IF p_data_pagamento IS NULL THEN
    RAISE EXCEPTION 'Informe a data do pagamento.';
  END IF;
  IF p_data_pagamento > v_hoje THEN
    RAISE EXCEPTION 'A data do pagamento não pode ser no futuro.';
  END IF;
  IF p_data_pagamento < v_hoje - 30 THEN
    RAISE EXCEPTION 'A data do pagamento não pode ser anterior a 30 dias.';
  END IF;

  -- 2026-12-16: parcela ja quitada no titulo do Ciclone nao se paga de novo.
  SELECT e.numero_titulo_erp, e.data_recebimento_titulo INTO v_titulo, v_pago_em
  FROM public.acordo_parcelas_erp(v_acordo_id) e
  WHERE e.acordo_parcela_id = p_acordo_parcela_id AND e.quitada_titulo;
  IF FOUND THEN
    RAISE EXCEPTION 'Esta parcela já foi paga no título % (%). Não registre de novo pelo acordo.',
      v_titulo, COALESCE(to_char(v_pago_em, 'DD/MM/YYYY'), 'sem data');
  END IF;

  -- Para quem conta o crédito: sem escolha, quem registrou (como antes).
  v_credito := COALESCE(p_credito_para, v_collector_id);
  IF v_credito IS DISTINCT FROM v_collector_id THEN
    IF v_user_type IS DISTINCT FROM 'manager' THEN
      RAISE EXCEPTION 'Só o gestor escolhe para quem conta o pagamento.';
    END IF;
    IF v_credito IS DISTINCT FROM v_acordo_collector THEN
      RAISE EXCEPTION 'O pagamento só pode contar para o responsável do acordo ou para quem registra.';
    END IF;
  END IF;

  RETURN public.registrar_pagamento_acordo_interno(
    p_acordo_parcela_id, p_valor_pago, p_data_pagamento, p_notes, v_credito, v_collector_id
  );
END;
$function$;
