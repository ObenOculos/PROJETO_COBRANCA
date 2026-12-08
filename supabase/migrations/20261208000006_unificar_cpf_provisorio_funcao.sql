-- ============================================================================
-- Unificação de cadastro com CPF provisório (000.000..., controle interno)
-- no cadastro com o CPF real -- agora como função, para os próximos casos.
-- Mesma regra da migration 20261208000005 (um caso, feito à mão):
--  * parcelas do provisório passam para o CPF real (gatilho de saldo
--    recalcula os dois lados; recebimentos_historico não ganha linha);
--  * Cliente ID da SSÓtica: fica no real; se só o provisório tinha, passa;
--  * campos vazios do real são completados com os do provisório;
--  * nada é apagado; histórico fica como foi registrado;
--  * registro em clientes_unificacoes.
-- Trava: nomes iguais, origem provisória e destino real, nenhuma cobrança em
-- andamento no provisório (acordo, visita, pagamento pelo app, pedido,
-- parcela em aberto ou com cobrador). Só migration chama (sem EXECUTE para
-- anon/authenticated): a decisão de que é a mesma pessoa é do usuário.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.unificar_cliente_cpf_provisorio(
  p_id_origem  bigint,
  p_id_destino bigint,
  p_motivo     text,
  p_evidencia  text
) RETURNS integer
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  o public.clientes;
  d public.clientes;
  v_parcelas integer;
  v_campos text[] := '{}';
  v_outros integer;
  v_codigo text;
BEGIN
  SELECT * INTO o FROM public.clientes WHERE id = p_id_origem;
  SELECT * INTO d FROM public.clientes WHERE id = p_id_destino;
  IF o.id IS NULL OR d.id IS NULL THEN
    RAISE EXCEPTION 'Cadastro % ou % não encontrado.', p_id_origem, p_id_destino;
  END IF;
  IF o.documento NOT LIKE '000.000%' OR d.documento LIKE '000.000%' THEN
    RAISE EXCEPTION 'Origem (%) precisa ser CPF provisório e destino (%), CPF real.', o.id, d.id;
  END IF;
  IF EXISTS (SELECT 1 FROM public.clientes_unificacoes
             WHERE documento_origem = o.documento AND documento_destino = d.documento) THEN
    RAISE NOTICE 'Cliente % já unificado em %.', o.id, d.id;
    RETURN 0;
  END IF;
  IF upper(btrim(o.nome)) IS DISTINCT FROM upper(btrim(d.nome)) THEN
    RAISE EXCEPTION 'Nomes diferentes entre % e %: conferir antes.', o.id, d.id;
  END IF;
  IF o.codigo_cliente_ssotica IS NOT NULL AND d.codigo_cliente_ssotica IS NOT NULL
     AND o.codigo_cliente_ssotica <> d.codigo_cliente_ssotica THEN
    RAISE EXCEPTION 'Os dois cadastros (% e %) apontam para clientes diferentes da SSÓtica.', o.id, d.id;
  END IF;

  SELECT (SELECT count(*) FROM public.acordos WHERE client_document = o.documento)
       + (SELECT count(*) FROM public.scheduled_visits WHERE client_document = o.documento)
       + (SELECT count(*) FROM public.sale_payments WHERE client_document = o.documento)
       + (SELECT count(*) FROM public.authorization_history WHERE client_document = o.documento)
       + (SELECT count(*) FROM public.pedidos_desconto WHERE documento = o.documento)
       + (SELECT count(*) FROM public.atribuicoes_pagamento WHERE documento = o.documento)
       + (SELECT count(*) FROM public."BANCO_DADOS" WHERE documento = o.documento
            AND (user_id IS NOT NULL
                 OR lower(trim(COALESCE(status, ''))) NOT IN ('pago', 'cancelado', 'renegociado')))
    INTO v_outros;
  IF v_outros > 0 THEN
    RAISE EXCEPTION 'Cadastro provisório % tem cobrança em andamento (% registros): conferir antes.', o.id, v_outros;
  END IF;

  UPDATE public."BANCO_DADOS" SET documento = d.documento WHERE documento = o.documento;
  GET DIAGNOSTICS v_parcelas = ROW_COUNT;

  v_codigo := COALESCE(d.codigo_cliente_ssotica, o.codigo_cliente_ssotica);
  IF o.codigo_cliente_ssotica IS NOT NULL THEN
    -- Índice único: tira do provisório antes de pôr no real.
    UPDATE public.clientes SET codigo_cliente_ssotica = NULL WHERE id = o.id;
  END IF;

  IF d.data_nascimento IS NULL AND o.data_nascimento IS NOT NULL THEN v_campos := array_append(v_campos, 'data_nascimento'); END IF;
  IF COALESCE(d.apelido, '') = '' AND COALESCE(o.apelido, '') <> '' THEN v_campos := array_append(v_campos, 'apelido'); END IF;
  IF COALESCE(d.telefone, '') = '' AND COALESCE(o.telefone, '') <> '' THEN v_campos := array_append(v_campos, 'telefone'); END IF;
  IF COALESCE(d.celular, '') = '' AND COALESCE(o.celular, '') <> '' THEN v_campos := array_append(v_campos, 'celular'); END IF;
  IF COALESCE(d.celular1, '') = '' AND COALESCE(o.celular1, '') <> '' THEN v_campos := array_append(v_campos, 'celular1'); END IF;
  IF COALESCE(d.celular2, '') = '' AND COALESCE(o.celular2, '') <> '' THEN v_campos := array_append(v_campos, 'celular2'); END IF;
  IF COALESCE(d.email, '') = '' AND COALESCE(o.email, '') <> '' THEN v_campos := array_append(v_campos, 'email'); END IF;
  IF COALESCE(d.loja_cadastro_ssotica, '') = '' AND COALESCE(o.loja_cadastro_ssotica, '') <> '' THEN v_campos := array_append(v_campos, 'loja_cadastro_ssotica'); END IF;
  IF COALESCE(d.observacao_ssotica, '') = '' AND COALESCE(o.observacao_ssotica, '') <> '' THEN v_campos := array_append(v_campos, 'observacao_ssotica'); END IF;
  IF d.codigo_cliente_ssotica IS NULL AND o.codigo_cliente_ssotica IS NOT NULL THEN v_campos := array_append(v_campos, 'codigo_cliente_ssotica'); END IF;

  UPDATE public.clientes SET
    codigo_cliente_ssotica = v_codigo,
    data_nascimento       = COALESCE(d.data_nascimento, o.data_nascimento),
    apelido               = COALESCE(NULLIF(d.apelido, ''), NULLIF(o.apelido, '')),
    telefone              = COALESCE(NULLIF(d.telefone, ''), NULLIF(o.telefone, '')),
    celular               = COALESCE(NULLIF(d.celular, ''), NULLIF(o.celular, '')),
    celular1              = COALESCE(NULLIF(d.celular1, ''), NULLIF(o.celular1, '')),
    celular2              = COALESCE(NULLIF(d.celular2, ''), NULLIF(o.celular2, '')),
    email                 = COALESCE(NULLIF(d.email, ''), NULLIF(o.email, '')),
    loja_cadastro_ssotica = COALESCE(NULLIF(d.loja_cadastro_ssotica, ''), NULLIF(o.loja_cadastro_ssotica, '')),
    observacao_ssotica    = COALESCE(NULLIF(d.observacao_ssotica, ''), NULLIF(o.observacao_ssotica, ''))
  WHERE id = d.id;

  INSERT INTO public.clientes_unificacoes
    (documento_origem, documento_destino, motivo, evidencia, parcelas_movidas,
     campos_completados, codigo_ssotica, feito_por)
  VALUES (o.documento, d.documento, p_motivo, p_evidencia, v_parcelas, v_campos, v_codigo,
          public.app_current_user_id());

  RAISE NOTICE 'Cliente % unificado em %: % parcelas; campos: %', o.id, d.id, v_parcelas, v_campos;
  RETURN v_parcelas;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.unificar_cliente_cpf_provisorio(bigint, bigint, text, text)
  FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------- casos conferidos em 08/12
-- O usuário conferiu na SSÓtica: só existe um cliente com esse nome, e as
-- vendas dos dois cadastros do app são dele.
-- (O 2º caso conferido, cadastros 12622 -> 14833, ficou de fora: o provisório
-- tem 3 pagamentos em sale_payments, importados do Cedrus, e a trava barra.)
SELECT public.unificar_cliente_cpf_provisorio(
  6543, 20625,
  'CPF provisório (controle interno) e CPF real são o mesmo cliente; conferido pelo usuário em 08/12/2026',
  'SSÓtica: um único cliente com o nome; vendas 2309, 713 (provisório), 2420 e renegociação (real)');
