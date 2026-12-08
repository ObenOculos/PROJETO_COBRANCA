-- ============================================================================
-- Caso conferido pelo usuário em 08/12/2026 (cadastros 12622 -> 14833) que a
-- trava da 20261208000006 barrou: o cadastro com CPF provisório tem 3
-- pagamentos em sale_payments (importação do desempenho do Cedrus, abril/2026).
--
-- Decisão do usuário (08/12): mover também a REFERÊNCIA ao cliente desses
-- pagamentos para o CPF real. Valor, data, cobrador, venda e motivo não
-- mudam (o desempenho do cobrador fica igual); só o CPF provisório, que era
-- controle interno, vira o real. Sem isso os pagamentos ficariam presos no
-- cadastro provisório, separados das parcelas da mesma venda.
-- A mudança fica registrada em clientes_unificacoes (evidência).
-- ============================================================================

DO $$
DECLARE
  v_origem  text;
  v_destino text;
  v_pagamentos integer;
BEGIN
  SELECT documento INTO v_origem  FROM public.clientes WHERE id = 12622;
  SELECT documento INTO v_destino FROM public.clientes WHERE id = 14833;
  IF v_origem IS NULL OR v_destino IS NULL THEN
    RAISE EXCEPTION 'Cadastro 12622 ou 14833 não encontrado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.clientes_unificacoes
             WHERE documento_origem = v_origem AND documento_destino = v_destino) THEN
    RAISE NOTICE 'Já unificado.';
    RETURN;
  END IF;

  -- Só os pagamentos lidos em 08/12: importados do Cedrus, sem estorno,
  -- vendas 1272/1273. Qualquer outro pagamento no provisório barra tudo.
  IF EXISTS (SELECT 1 FROM public.sale_payments
             WHERE client_document = v_origem
               AND NOT (sale_number IN (1272, 1273)
                        AND motivo ILIKE 'Importa%Cedrus%'
                        AND estorno_de IS NULL)) THEN
    RAISE EXCEPTION 'Pagamento diferente do conferido no cadastro provisório: conferir antes.';
  END IF;

  UPDATE public.sale_payments SET client_document = v_destino
  WHERE client_document = v_origem;
  GET DIAGNOSTICS v_pagamentos = ROW_COUNT;
  IF v_pagamentos <> 3 THEN
    RAISE EXCEPTION 'Esperava 3 pagamentos, achei %: conferir antes.', v_pagamentos;
  END IF;

  PERFORM public.unificar_cliente_cpf_provisorio(
    12622, 14833,
    'CPF provisório (controle interno) e CPF real são o mesmo cliente; conferido pelo usuário em 08/12/2026',
    'SSÓtica: um único cliente com o nome; vendas 1272, 1273 (provisório) e 1967 (real), mesma loja. '
      || 'Também movidos para o CPF real ' || v_pagamentos
      || ' pagamentos de sale_payments (importação do Cedrus, vendas 1272/1273), só a referência ao cliente.');
END;
$$;
