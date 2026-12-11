-- Desfazer estorno feito por engano (2026-12-11).
--
-- Dois casos reais (01/12 e 11/12): o gestor estornou o pagamento errado e a
-- tela nao tinha volta; o acerto foi um "Ajuste Administrativo" avulso, sem
-- ligacao com o estorno, entao o pagamento seguia como estornado.
--
-- Regra: nada e apagado. Desfazer e um registro novo, positivo, ligado ao
-- pagamento original (estorno_de) e ao estorno que desfaz (desfaz_estorno).
-- Como todo mundo soma os registros ligados por estorno_de (saldo a
-- estornar, trava do "pago na loja", divergencias), o pagamento volta a valer
-- sem mexer nessas funcoes. Entra na data em que e feito, como o estorno.

ALTER TABLE public.sale_payments
  ADD COLUMN desfaz_estorno uuid REFERENCES public.sale_payments(id);

ALTER TABLE public.sale_payments
  ADD CONSTRAINT sale_payments_desfaz_estorno_completo
  CHECK (desfaz_estorno IS NULL
         OR (estorno_de IS NOT NULL AND payment_amount > 0));

-- Um estorno so se desfaz uma vez.
CREATE UNIQUE INDEX sale_payments_desfaz_estorno_uidx
  ON public.sale_payments (desfaz_estorno)
  WHERE desfaz_estorno IS NOT NULL;

COMMENT ON COLUMN public.sale_payments.desfaz_estorno IS
  'Este registro desfaz o estorno apontado (RPC desfazer_estorno). Valor positivo, com estorno_de = pagamento original. Migration 20261211000002.';

CREATE OR REPLACE FUNCTION public.desfazer_estorno(p_estorno uuid, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_eu         uuid := (SELECT app_current_user_id());
  v_nome       text;
  v_hoje       date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_estorno    public.sale_payments%ROWTYPE;
  v_original   public.sale_payments%ROWTYPE;
  v_novo_id    uuid;
  v_reaplicado numeric := 0;
  v_retirado   numeric := 0;
  v_parcelas   integer := 0;
  r            record;
  t            record;
  v_val        numeric;
  v_desc       numeric;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem executar esta ação.';
  END IF;
  IF NULLIF(trim(p_motivo), '') IS NULL THEN
    RAISE EXCEPTION 'Escreva o motivo para desfazer o estorno.';
  END IF;

  SELECT * INTO v_estorno FROM public.sale_payments WHERE id = p_estorno;
  IF NOT FOUND OR v_estorno.estorno_de IS NULL OR v_estorno.payment_amount >= 0 THEN
    RAISE EXCEPTION 'Estorno não encontrado.';
  END IF;

  -- Mesma trava do estornar_pagamento (linha do pagamento original).
  SELECT * INTO v_original
  FROM public.sale_payments
  WHERE id = v_estorno.estorno_de
  FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.sale_payments WHERE desfaz_estorno = p_estorno) THEN
    RAISE EXCEPTION 'Este estorno já foi desfeito.';
  END IF;

  SELECT name INTO v_nome FROM public.users WHERE id = v_eu;

  INSERT INTO public.sale_payments (
    sale_number, client_document, client_name, payment_amount, payment_date,
    payment_method, notes, collector_id, collector_name, estorno_de,
    desfaz_estorno, motivo, registrado_por_id, discount_amount
  ) VALUES (
    v_estorno.sale_number, v_estorno.client_document, v_estorno.client_name,
    -v_estorno.payment_amount, v_hoje, 'Estorno desfeito',
    'Desfaz o estorno de ' || to_char(v_estorno.payment_date, 'DD/MM/YYYY')
      || ' (pagamento de ' || to_char(v_original.payment_date, 'DD/MM/YYYY') || ')'
      || COALESCE(', por ' || v_nome, ''),
    v_estorno.collector_id, v_estorno.collector_name, v_original.id,
    v_estorno.id, trim(p_motivo), v_eu, -COALESCE(v_estorno.discount_amount, 0)
  )
  RETURNING id INTO v_novo_id;

  PERFORM set_config('cobranca.origem', 'estorno', true);
  PERFORM set_config('cobranca.sale_payment_id', v_novo_id::text, true);

  -- Devolve a cada parcela o que o estorno tirou dela, sem passar do que esta
  -- em aberto hoje (a parcela pode ter sido paga de novo nesse meio-tempo).
  FOR r IN
    SELECT h.id_parcela,
           -sum(COALESCE(h.recebido_depois, 0) - COALESCE(h.recebido_antes, 0)) AS recebido,
           -sum(COALESCE(h.desconto_depois, 0) - COALESCE(h.desconto_antes, 0)) AS desconto
    FROM public.recebimentos_historico h
    WHERE h.sale_payment_id = v_estorno.id
    GROUP BY h.id_parcela
    ORDER BY min(h.id) DESC
  LOOP
    v_retirado := v_retirado + GREATEST(r.recebido, 0);
    CONTINUE WHEN public.titulo_em_acordo_ativo(r.id_parcela);
    SELECT COALESCE(b.valor_original, 0) AS original,
           COALESCE(b.valor_recebido, 0) AS recebido,
           COALESCE(b.desconto, 0) AS desconto,
           lower(trim(COALESCE(b.status, ''))) AS st
      INTO t
    FROM public."BANCO_DADOS" b
    WHERE b.id_parcela = r.id_parcela
    FOR UPDATE;
    CONTINUE WHEN NOT FOUND;
    CONTINUE WHEN t.st IN ('cancelado', 'agrupado', 'renegociado');

    v_val := round(LEAST(GREATEST(r.recebido, 0),
                         GREATEST(t.original - t.recebido - t.desconto, 0)), 2);
    v_desc := round(LEAST(GREATEST(r.desconto, 0),
                          GREATEST(t.original - t.recebido - t.desconto - v_val, 0)), 2);
    CONTINUE WHEN v_val < 0.01 AND v_desc < 0.01;

    UPDATE public."BANCO_DADOS"
    SET valor_recebido = t.recebido + v_val,
        desconto = CASE WHEN v_desc >= 0.01 THEN t.desconto + v_desc ELSE desconto END,
        data_de_recebimento = COALESCE(data_de_recebimento, v_original.payment_date),
        status = CASE
          WHEN t.original - t.recebido - v_val - t.desconto - v_desc <= 0.01
            THEN 'Pago'
          ELSE 'Pago Parcial'
        END
    WHERE id_parcela = r.id_parcela;

    v_reaplicado := v_reaplicado + v_val;
    v_parcelas := v_parcelas + 1;
  END LOOP;

  PERFORM set_config('cobranca.origem', '', true);
  PERFORM set_config('cobranca.sale_payment_id', '', true);

  RETURN jsonb_build_object(
    'id', v_novo_id,
    'valor', -v_estorno.payment_amount,
    'parcelas', v_parcelas,
    'reaplicado', round(v_reaplicado, 2),
    'nao_reaplicado', round(v_retirado - v_reaplicado, 2)
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.desfazer_estorno(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.desfazer_estorno(uuid, text) TO authenticated;

-- Liga os dois acertos ja gravados ao estorno que desfizeram. Valor, data,
-- cobrador e motivo nao mudam.
DO $$
DECLARE
  v_qtd integer;
BEGIN
  UPDATE public.sale_payments a
  SET estorno_de = e.estorno_de,
      desfaz_estorno = e.id,
      payment_method = 'Estorno desfeito'
  FROM public.sale_payments e
  WHERE a.payment_method = 'Ajuste Administrativo'
    AND a.estorno_de IS NULL
    AND a.notes LIKE 'Desfaz o estorno de %'
    AND e.client_document = a.client_document
    AND e.collector_id = a.collector_id
    AND e.sale_number IS NOT DISTINCT FROM a.sale_number
    AND e.estorno_de IS NOT NULL
    AND e.payment_amount = -a.payment_amount
    AND e.payment_date = a.payment_date;
  GET DIAGNOSTICS v_qtd = ROW_COUNT;
  IF v_qtd <> 2 THEN
    RAISE EXCEPTION 'Esperava ligar 2 ajustes, achei %', v_qtd;
  END IF;
END;
$$;
