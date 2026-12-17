-- Acordo por venda (17/12): o cliente pode ter mais de um acordo ativo,
-- desde que nenhum titulo esteja em dois. Antes o acordo valia para o
-- CLIENTE inteiro: indice unico por cliente, todos os titulos dele em
-- 'Em acordo' e atraso so pelas parcelas do acordo -- titulo deixado de fora
-- (acordo de uma venda so) ficava congelado e sumia do atraso.
--
-- "Titulo do acordo" (titulo_coberto_por_acordo_ativo):
--   (1) titulo de origem (acordo_titulos);
--   (2) parcela gerada pela renegociacao do Ciclone a partir de um titulo de
--       origem do acordo (mesma regra de atribuicao_bloqueio_parcela);
--   (3) parcela da renegociacao da SSOtica ligada ao acordo
--       (ssotica_acordo_parcelas).
-- Corpos de criar_acordo, pedir_desconto_acordo e trg_protege_situacao_acordo
-- copiados de producao (pg_get_functiondef, 17/12) com trocas pontuais.
-- Regras de carteira (distribuicao, atribuir, liberar) seguem por cliente:
-- quem tem qualquer acordo ativo fica com o cobrador.

-- 1) Cobertura por titulo ------------------------------------------------
CREATE OR REPLACE FUNCTION public.titulos_cobertos_por_acordo(p_acordo_ids uuid[])
RETURNS TABLE (acordo_id uuid, id_parcela bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT at.acordo_id, at.collection_id
  FROM public.acordo_titulos at
  WHERE at.acordo_id = ANY (p_acordo_ids)
  UNION
  SELECT a.id, g.id_parcela
  FROM public.acordos a
  JOIN public.acordo_titulos at ON at.acordo_id = a.id
  JOIN public.ciclone_renegociacao_titulos o
    ON o.id_parcela = at.collection_id AND o.papel = 'origem'
  JOIN public.ciclone_renegociacoes r ON r.baixa_uuid = o.baixa_uuid
  JOIN public.ciclone_renegociacao_titulos g
    ON g.baixa_uuid = o.baixa_uuid AND g.papel = 'gerado'
  WHERE a.id = ANY (p_acordo_ids)
    AND r.data_baixa >= (a.created_at AT TIME ZONE 'America/Sao_Paulo')::date
  UNION
  -- Ligacao do item 143 (inclui o titulo-ponte do financeiro).
  SELECT x.id, g.id_parcela
  FROM unnest(p_acordo_ids) AS x(id)
  CROSS JOIN LATERAL public.acordo_renegociacao_ciclone(x.id) rc
  JOIN public.ciclone_renegociacao_titulos g
    ON g.baixa_uuid = rc.baixa_uuid AND g.papel = 'gerado'
  UNION
  SELECT s.acordo_id, s.id_parcela
  FROM public.ssotica_acordo_parcelas s
  WHERE s.acordo_id = ANY (p_acordo_ids);
$$;

COMMENT ON FUNCTION public.titulos_cobertos_por_acordo(uuid[]) IS
  'Titulos (id_parcela) de cada acordo: origem + gerados pela renegociacao do Ciclone + parcelas SSOtica ligadas. O que nao esta aqui segue cobrado como titulo normal, mesmo com o cliente em acordo (17/12).';

CREATE OR REPLACE FUNCTION public.titulo_coberto_por_acordo_ativo(p_id_parcela bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    EXISTS (
      SELECT 1
      FROM public.acordo_titulos at
      JOIN public.acordos a ON a.id = at.acordo_id
      WHERE at.collection_id = p_id_parcela AND a.status = 'ativo'
    )
    OR EXISTS (
      SELECT 1
      FROM public.ciclone_renegociacao_titulos g
      JOIN public.ciclone_renegociacoes r ON r.baixa_uuid = g.baixa_uuid
      JOIN public.ciclone_renegociacao_titulos o
        ON o.baixa_uuid = g.baixa_uuid AND o.papel = 'origem'
      JOIN public.acordo_titulos at ON at.collection_id = o.id_parcela
      JOIN public.acordos a ON a.id = at.acordo_id AND a.status = 'ativo'
      WHERE g.id_parcela = p_id_parcela
        AND g.papel = 'gerado'
        AND r.data_baixa >= (a.created_at AT TIME ZONE 'America/Sao_Paulo')::date
    )
    OR EXISTS (
      -- Ligacao do item 143 (inclui o titulo-ponte do financeiro).
      SELECT 1
      FROM public.ciclone_renegociacao_titulos g
      JOIN public."BANCO_DADOS" b ON b.id_parcela = g.id_parcela
      JOIN public.acordos a
        ON a.client_document = b.documento AND a.status = 'ativo'
      CROSS JOIN LATERAL public.acordo_renegociacao_ciclone(a.id) rc
      WHERE g.id_parcela = p_id_parcela
        AND g.papel = 'gerado'
        AND rc.baixa_uuid = g.baixa_uuid
    )
    OR EXISTS (
      SELECT 1
      FROM public.ssotica_acordo_parcelas s
      JOIN public.acordos a ON a.id = s.acordo_id AND a.status = 'ativo'
      WHERE s.id_parcela = p_id_parcela
    );
$$;

COMMENT ON FUNCTION public.titulo_coberto_por_acordo_ativo(bigint) IS
  'Titulo pertence a algum acordo ATIVO (origem, gerado no Ciclone ou parcela SSOtica). Base da situacao Em acordo por titulo (17/12).';

GRANT EXECUTE ON FUNCTION public.titulos_cobertos_por_acordo(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.titulo_coberto_por_acordo_ativo(bigint) TO authenticated;

-- 2) Situacao 'Em acordo' so nos titulos do acordo -----------------------
CREATE OR REPLACE FUNCTION public.trg_protege_situacao_acordo()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.situacao IS DISTINCT FROM OLD.situacao
     AND public.cliente_tem_acordo_ativo(NEW.documento)
     -- 17/12: so o titulo do acordo (o de fora segue a cobranca normal).
     AND public.titulo_coberto_por_acordo_ativo(NEW.id_parcela)
  THEN
    NEW.situacao := 'Em acordo';
  END IF;
  RETURN NEW;
END;
$function$;

-- 3) Criar acordo / pedir desconto: trava por titulo ---------------------
CREATE OR REPLACE FUNCTION public.criar_acordo(p_client_document text, p_titulos jsonb, p_parcelas jsonb, p_multa_percentual_aplicado numeric DEFAULT 0, p_juros_percentual_am_aplicado numeric DEFAULT 0, p_desconto_percentual_aplicado numeric DEFAULT 0, p_forma_pagamento_parcelas text DEFAULT NULL::text, p_testemunha1_nome text DEFAULT NULL::text, p_testemunha1_cpf text DEFAULT NULL::text, p_testemunha2_nome text DEFAULT NULL::text, p_testemunha2_cpf text DEFAULT NULL::text, p_em_nome_de uuid DEFAULT NULL::uuid, p_desconto_base text DEFAULT 'total'::text)
 RETURNS acordos
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- Quem fez (autor -> created_by_id) e em nome de quem fica (responsavel
  -- -> collector_id: acompanha e recebe o credito). So o gestor escolhe.
  v_autor uuid := (SELECT app_current_user_id());
  v_collector_id uuid := v_autor;
  v_user_type text := (SELECT app_current_user_type());
  v_client_name text;
  v_valor_negociado numeric;
  v_acordo public.acordos%ROWTYPE;
  v_elem jsonb;
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_pct numeric := round(COALESCE(p_desconto_percentual_aplicado, 0), 2);
  v_max numeric;
  v_pedido_id uuid;
  -- Desconto so sobre multa e juros (01/12): o externo escolhe 10..50% em
  -- botoes, sem pedir liberacao. 'total' = regra de sempre.
  v_base text := COALESCE(p_desconto_base, 'encargos');
  -- Acrescimo de parcelamento longo e limite de parcelas (07/12): lidos da
  -- configuracao vigente do gestor e congelados no acordo e em cada parcela.
  v_cfg public.acordo_configuracao_padrao%ROWTYPE;
  v_corte integer;
  v_ac_multa numeric;
  v_ac_juros numeric;
  v_max_parcelas integer;
  v_ref date;
  v_base_parc numeric;
  v_dias integer;
  v_multa_parc numeric;
  v_juros_parc numeric;
  -- Gestor define o valor (15/12): parcelas sem acrescimo de parcelamento.
  v_sem_acrescimo boolean;
BEGIN
  -- Desconto so em multa e juros para TODOS os perfis (decisao 07/12).
  -- 'total' deixou de ser aceito em acordo novo; os antigos ficam como estao.
  -- 'fechado' (15/12): o gestor digita o valor do acordo e a diferenca
  -- para a divida vira desconto, podendo passar da multa e dos juros.
  IF v_base IS DISTINCT FROM 'encargos' AND v_base IS DISTINCT FROM 'fechado' THEN
    RAISE EXCEPTION 'O desconto do acordo vale só sobre multa e juros. Atualize a página e refaça o acordo.';
  END IF;
  IF v_base = 'fechado' AND v_user_type IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Só o gestor pode fechar o acordo em um valor.'
      USING ERRCODE = '42501';
  END IF;

  IF v_collector_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  IF v_user_type NOT IN ('collector', 'internal_collector', 'third_party_collector', 'legal_collector', 'manager') THEN
    RAISE EXCEPTION 'Perfil sem permissão para criar acordo.';
  END IF;

  IF p_em_nome_de IS NOT NULL AND p_em_nome_de IS DISTINCT FROM v_autor THEN
    IF v_user_type IS DISTINCT FROM 'manager' THEN
      RAISE EXCEPTION 'Só o gestor pode fazer acordo em nome de outro usuário.'
        USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public."BANCO_DADOS" b
      WHERE b.documento = p_client_document AND b.user_id = p_em_nome_de
    ) THEN
      RAISE EXCEPTION 'Este cliente não está na carteira do cobrador escolhido.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = p_em_nome_de
        AND u.type IN ('collector', 'internal_collector', 'third_party_collector', 'legal_collector')
    ) THEN
      RAISE EXCEPTION 'O usuário escolhido não é cobrador.';
    END IF;
    v_collector_id := p_em_nome_de;
  END IF;

  IF p_client_document IS NULL OR btrim(p_client_document) = '' THEN
    RAISE EXCEPTION 'Cliente não informado.';
  END IF;

  IF p_titulos IS NULL OR jsonb_array_length(p_titulos) = 0 THEN
    RAISE EXCEPTION 'Informe ao menos um título.';
  END IF;

  IF p_parcelas IS NULL OR jsonb_array_length(p_parcelas) = 0 THEN
    RAISE EXCEPTION 'Informe ao menos uma parcela.';
  END IF;

  -- 17/12 (acordo por venda): o cliente pode ter mais de um acordo ativo;
  -- o que nao pode e o MESMO titulo em dois. A trava por cliente serializa
  -- dois acordos do mesmo cliente criados ao mesmo tempo (o indice unico
  -- por cliente saiu).
  PERFORM pg_advisory_xact_lock(hashtext('criar_acordo:' || p_client_document));
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_titulos) t
    WHERE public.titulo_coberto_por_acordo_ativo((t->>'collection_id')::bigint)
  ) THEN
    RAISE EXCEPTION 'Um ou mais títulos escolhidos já estão em outro acordo ativo deste cliente.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_titulos) t
    WHERE NOT EXISTS (
      SELECT 1 FROM public."BANCO_DADOS" b
      WHERE b.id_parcela = (t->>'collection_id')::bigint
        AND b.documento = p_client_document
    )
  ) THEN
    RAISE EXCEPTION 'Um ou mais títulos informados não pertencem a este cliente.';
  END IF;

  -- Desconto do acordo (2026-11-24). Antes so a tela conferia o maximo;
  -- agora o banco confere: o desconto de cada titulo bate com o percentual,
  -- as parcelas cobrem o total negociado e o percentual respeita o maximo
  -- da configuracao -- ou uma liberacao do gestor aprovada, dentro da
  -- validade e ainda nao usada (pedidos_desconto tipo 'acordo'). O gestor
  -- nao tem limite (decisao do usuario, 2026-11-24), inclusive em nome de.
  IF v_pct < 0 OR v_pct > 100 THEN
    RAISE EXCEPTION 'Percentual de desconto inválido.';
  END IF;

  -- Valor fechado: o desconto de cada titulo vai de 0 ate o bruto dele
  -- (saldo + multa + juros); o percentual gravado e so informativo.
  IF v_base = 'fechado' AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_titulos) t
    WHERE COALESCE((t->>'desconto_valor')::numeric, 0) < 0
       OR COALESCE((t->>'multa_valor')::numeric, 0) < 0
       OR COALESCE((t->>'juros_valor')::numeric, 0) < 0
       OR COALESCE((t->>'desconto_valor')::numeric, 0) >
          COALESCE((t->>'saldo_no_momento')::numeric, 0)
          + COALESCE((t->>'multa_valor')::numeric, 0)
          + COALESCE((t->>'juros_valor')::numeric, 0) + 0.01
  ) THEN
    RAISE EXCEPTION 'O desconto de um título passa do valor dele.';
  END IF;

  IF v_base IS DISTINCT FROM 'fechado' AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_titulos) t
    WHERE COALESCE((t->>'desconto_valor')::numeric, 0) < 0
       OR COALESCE((t->>'multa_valor')::numeric, 0) < 0
       OR COALESCE((t->>'juros_valor')::numeric, 0) < 0
       OR COALESCE((t->>'desconto_valor')::numeric, 0) >
          round((CASE WHEN v_base = 'encargos' THEN 0
                      ELSE COALESCE((t->>'saldo_no_momento')::numeric, 0) END
                 + COALESCE((t->>'multa_valor')::numeric, 0)
                 + COALESCE((t->>'juros_valor')::numeric, 0)) * v_pct / 100, 2) + 0.01
  ) THEN
    RAISE EXCEPTION 'O desconto dos títulos não bate com o percentual informado.';
  END IF;

  SELECT * INTO v_cfg FROM public.acordo_configuracao_padrao c
  WHERE c.vigente_ate IS NULL
  ORDER BY c.created_at DESC LIMIT 1;
  v_corte := COALESCE(v_cfg.acrescimo_a_partir_parcela, 7);
  v_ac_multa := COALESCE(v_cfg.acrescimo_multa_percentual, 0);
  v_ac_juros := COALESCE(v_cfg.acrescimo_juros_percentual_am, 0);
  v_max_parcelas := COALESCE(v_cfg.max_parcelas, 24);

  -- Gestor que define o valor (valor fechado ou parcela fixa, 15/12): o
  -- valor que ele manda e o que o cliente paga. Sinal: toda parcela com
  -- valor_parcela = valor_base. So vale para o gestor; cobrador segue com o
  -- acrescimo conferido abaixo. Acordo grava os percentuais zerados.
  v_sem_acrescimo := v_user_type = 'manager' AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_parcelas) e
    WHERE (e->>'valor_base') IS NOT NULL
      AND abs((e->>'valor_parcela')::numeric - (e->>'valor_base')::numeric) > 0.005
  );
  IF v_sem_acrescimo THEN
    v_ac_multa := 0;
    v_ac_juros := 0;
  END IF;

  -- Entrada (numero 1) + no maximo v_max_parcelas parcelas.
  -- 08/12: o gestor define a quantidade a mao (Simulacao/Acordo) -- o limite
  -- do padrao vale so para os cobradores.
  IF jsonb_array_length(p_parcelas) - 1 > v_max_parcelas
     AND v_user_type IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION '%', format(
      'O acordo vai até %s parcelas, fora a entrada.', v_max_parcelas);
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_parcelas) e
    WHERE (e->>'numero') IS NULL
       OR COALESCE((e->>'valor_base')::numeric, (e->>'valor_parcela')::numeric) <= 0
  ) THEN
    RAISE EXCEPTION 'Toda parcela precisa de número e valor positivo.';
  END IF;

  -- Acrescimo (regra revista 07/12): plano com v_corte parcelas ou mais
  -- (fora a entrada) paga a mais em TODAS as parcelas, menos a entrada:
  -- multa % sobre o valor dela + juros simples % a.m. pelos dias desde a
  -- entrada (numero 1). Plano menor: nada a mais. O banco refaz a conta e
  -- recusa se o valor_parcela nao bater (tolerancia de centavos).
  IF jsonb_array_length(p_parcelas) - 1 >= v_corte THEN
    SELECT (e->>'data_vencimento')::date INTO v_ref
    FROM jsonb_array_elements(p_parcelas) e
    WHERE (e->>'numero')::integer = 1;
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_parcelas) LOOP
    v_base_parc := COALESCE((v_elem->>'valor_base')::numeric, (v_elem->>'valor_parcela')::numeric);
    IF (v_elem->>'numero')::integer > 1 AND v_ref IS NOT NULL THEN
      v_dias := GREATEST(0, (v_elem->>'data_vencimento')::date - v_ref);
      v_multa_parc := round(v_base_parc * v_ac_multa / 100, 2);
      v_juros_parc := round(v_base_parc * v_ac_juros / 100 * v_dias / 30.0, 2);
    ELSE
      v_multa_parc := 0;
      v_juros_parc := 0;
    END IF;
    IF abs((v_elem->>'valor_parcela')::numeric - (v_base_parc + v_multa_parc + v_juros_parc)) > 0.02 THEN
      RAISE EXCEPTION '%', format(
        'O valor da parcela %s não bate com o acréscimo de parcelamento (esperado %s). Atualize a página e refaça o acordo.',
        (v_elem->>'numero')::integer - 1, v_base_parc + v_multa_parc + v_juros_parc);
    END IF;
    -- Negociado = soma do que sera gravado (com o acrescimo recalculado aqui).
    v_valor_negociado := COALESCE(v_valor_negociado, 0) + v_base_parc + v_multa_parc + v_juros_parc;
  END LOOP;

  -- A soma das parcelas SEM o acrescimo cobre o total negociado.
  IF (SELECT COALESCE(sum(COALESCE((e->>'valor_base')::numeric, (e->>'valor_parcela')::numeric)), 0)
      FROM jsonb_array_elements(p_parcelas) e)
     < (SELECT COALESCE(sum(COALESCE((t->>'saldo_no_momento')::numeric, 0)
                            + COALESCE((t->>'multa_valor')::numeric, 0)
                            + COALESCE((t->>'juros_valor')::numeric, 0)
                            - COALESCE((t->>'desconto_valor')::numeric, 0)), 0)
        FROM jsonb_array_elements(p_titulos) t) - 0.05 THEN
    RAISE EXCEPTION 'A soma das parcelas é menor que o total negociado.';
  END IF;

  -- Externo, desconto so nos encargos: ate 50% e liberdade dele (gestor,
  -- 01/12). Acima disso (ou outro perfil), a regra de sempre.
  IF v_user_type = 'collector' AND v_base = 'encargos' AND v_pct > 50 THEN
    RAISE EXCEPTION 'Desconto em multa e juros vai até 50%%.';
  END IF;

  IF v_user_type IS DISTINCT FROM 'manager' AND v_pct > 0
     AND NOT (v_user_type = 'collector' AND v_base = 'encargos') THEN
    SELECT COALESCE(max(c.desconto_maximo_percentual), 0) INTO v_max
    FROM public.acordo_configuracao_padrao c
    WHERE c.vigente_ate IS NULL;

    IF v_pct > v_max + 0.001 THEN
      SELECT d.id INTO v_pedido_id
      FROM public.pedidos_desconto d
      WHERE d.tipo = 'acordo'
        AND d.documento = p_client_document
        AND d.solicitado_por_id = v_autor
        AND d.decisao = 'aprovado'
        AND d.valido_ate >= v_hoje
        AND d.desconto_percentual_aprovado >= v_pct - 0.001
        AND NOT EXISTS (
          SELECT 1 FROM public.acordos a WHERE a.pedido_desconto_id = d.id
        )
      ORDER BY d.decidido_em DESC
      LIMIT 1
      FOR UPDATE OF d;

      IF v_pedido_id IS NULL THEN
        RAISE EXCEPTION '%', format(
          'O desconto (%s%%) passa do máximo permitido (%s%%) e não há liberação do gestor válida para este cliente. Peça a liberação no acordo.',
          v_pct, v_max);
      END IF;
    END IF;
  END IF;

  SELECT cliente INTO v_client_name
  FROM public."BANCO_DADOS"
  WHERE id_parcela = (p_titulos->0->>'collection_id')::bigint;


  INSERT INTO public.acordos (
    client_document, client_name, collector_id, valor_negociado, numero_parcelas, created_by_id,
    multa_percentual_aplicado, juros_percentual_am_aplicado, desconto_percentual_aplicado,
    forma_pagamento_parcelas, testemunha1_nome, testemunha1_cpf, testemunha2_nome, testemunha2_cpf,
    pedido_desconto_id, desconto_base,
    acrescimo_a_partir_parcela_aplicado, acrescimo_multa_percentual_aplicado,
    acrescimo_juros_percentual_am_aplicado
  ) VALUES (
    p_client_document, v_client_name, v_collector_id, v_valor_negociado,
    jsonb_array_length(p_parcelas), v_autor,
    COALESCE(p_multa_percentual_aplicado, 0), COALESCE(p_juros_percentual_am_aplicado, 0),
    COALESCE(p_desconto_percentual_aplicado, 0),
    p_forma_pagamento_parcelas, p_testemunha1_nome, p_testemunha1_cpf, p_testemunha2_nome, p_testemunha2_cpf,
    v_pedido_id, v_base,
    v_corte, v_ac_multa, v_ac_juros
  )
  RETURNING * INTO v_acordo;

  INSERT INTO public.acordo_titulos (
    acordo_id, collection_id, saldo_no_momento,
    dias_atraso_no_momento, multa_valor, juros_valor, desconto_valor
  )
  SELECT
    v_acordo.id,
    (t->>'collection_id')::bigint,
    (t->>'saldo_no_momento')::numeric,
    COALESCE((t->>'dias_atraso_no_momento')::integer, 0),
    COALESCE((t->>'multa_valor')::numeric, 0),
    COALESCE((t->>'juros_valor')::numeric, 0),
    COALESCE((t->>'desconto_valor')::numeric, 0)
  FROM jsonb_array_elements(p_titulos) t;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_parcelas) LOOP
    v_base_parc := COALESCE((v_elem->>'valor_base')::numeric, (v_elem->>'valor_parcela')::numeric);
    IF (v_elem->>'numero')::integer > 1 AND v_ref IS NOT NULL THEN
      v_dias := GREATEST(0, (v_elem->>'data_vencimento')::date - v_ref);
      v_multa_parc := round(v_base_parc * v_ac_multa / 100, 2);
      v_juros_parc := round(v_base_parc * v_ac_juros / 100 * v_dias / 30.0, 2);
    ELSE
      v_multa_parc := 0;
      v_juros_parc := 0;
    END IF;
    INSERT INTO public.acordo_parcelas (
      acordo_id, numero, valor_parcela, data_vencimento,
      valor_base, acrescimo_multa, acrescimo_juros
    )
    VALUES (
      v_acordo.id,
      (v_elem->>'numero')::integer,
      v_base_parc + v_multa_parc + v_juros_parc,
      (v_elem->>'data_vencimento')::date,
      v_base_parc, v_multa_parc, v_juros_parc
    );
  END LOOP;

  -- O trigger acima ja forcaria 'Em acordo' de qualquer forma (o acordo foi
  -- inserido 'ativo' logo acima), mas deixamos explicito por clareza.
  -- 17/12: so os titulos deste acordo (antes: todos os do cliente).
  UPDATE public."BANCO_DADOS"
  SET situacao = 'Em acordo'
  WHERE id_parcela IN (
    SELECT (t->>'collection_id')::bigint FROM jsonb_array_elements(p_titulos) t
  );

  RETURN v_acordo;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pedir_desconto_acordo(p_documento text, p_titulos bigint[], p_desconto_percentual numeric, p_valor_bruto numeric, p_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_eu      uuid := (SELECT app_current_user_id());
  v_tipo_eu text := (SELECT app_current_user_type());
  v_pct     numeric := round(p_desconto_percentual, 2);
  v_bruto   numeric := round(p_valor_bruto, 2);
  v_saldo   numeric;
  v_max     numeric;
  v_qtd     integer;
  v_id      uuid;
  v_desc    numeric;
BEGIN
  IF v_eu IS NULL THEN
    RAISE EXCEPTION 'Usuário não identificado. Entre de novo no app.';
  END IF;
  IF v_tipo_eu IS NOT DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'O gestor não tem limite de desconto no acordo.';
  END IF;
  IF v_tipo_eu IS NULL
     OR v_tipo_eu NOT IN ('internal_collector', 'third_party_collector', 'legal_collector') THEN
    RAISE EXCEPTION 'Perfil sem permissão para criar acordo.';
  END IF;
  IF NULLIF(trim(p_motivo), '') IS NULL THEN
    RAISE EXCEPTION 'Explique ao gestor por que o desconto.';
  END IF;
  IF v_pct IS NULL OR v_pct <= 0 OR v_pct > 100 THEN
    RAISE EXCEPTION 'Percentual de desconto inválido.';
  END IF;
  IF p_titulos IS NULL OR cardinality(p_titulos) = 0 THEN
    RAISE EXCEPTION 'Selecione os títulos do acordo.';
  END IF;
  -- 17/12 (acordo por venda): barra so titulo que ja esta em acordo ativo.
  IF EXISTS (
    SELECT 1 FROM unnest(p_titulos) t(id)
    WHERE public.titulo_coberto_por_acordo_ativo(t.id)
  ) THEN
    RAISE EXCEPTION 'Um ou mais títulos escolhidos já estão em outro acordo ativo deste cliente.';
  END IF;

  SELECT COALESCE(max(c.desconto_maximo_percentual), 0) INTO v_max
  FROM public.acordo_configuracao_padrao c
  WHERE c.vigente_ate IS NULL;
  IF v_pct <= v_max + 0.001 THEN
    RAISE EXCEPTION 'Este desconto já está dentro do máximo: não precisa pedir.';
  END IF;

  -- Todos os titulos do cliente e em aberto.
  SELECT count(*) INTO v_qtd
  FROM public."BANCO_DADOS" b
  WHERE b.documento = p_documento
    AND b.id_parcela = ANY (p_titulos)
    AND (COALESCE(b.valor_recebido, 0) + COALESCE(b.desconto, 0)) < COALESCE(b.valor_original, 0)
    AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado');
  IF v_qtd <> (SELECT count(DISTINCT x) FROM unnest(p_titulos) x) THEN
    RAISE EXCEPTION 'Algum título selecionado não está mais em aberto. Atualize a ficha.';
  END IF;

  v_saldo := public._saldo_para_desconto(p_documento, p_titulos);
  IF v_bruto IS NULL OR v_bruto < v_saldo - 0.01 THEN
    RAISE EXCEPTION 'Total dos títulos inválido.';
  END IF;

  -- Desconto so sobre multa e juros (07/12): bruto - saldo = encargos.
  v_desc := round(GREATEST(v_bruto - v_saldo, 0) * v_pct / 100, 2);

  INSERT INTO public.pedidos_desconto (
    documento, cliente, tipo, parcelas, valor_devido, valor_pago,
    desconto_pedido, desconto_percentual_pedido, motivo, solicitado_por_id
  ) VALUES (
    p_documento,
    (SELECT b.cliente FROM public."BANCO_DADOS" b WHERE b.documento = p_documento LIMIT 1),
    'acordo',
    p_titulos,
    v_bruto,
    v_bruto - v_desc,
    v_desc,
    v_pct,
    trim(p_motivo),
    v_eu
  )
  RETURNING id INTO v_id;

  RETURN v_id;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Você já tem um pedido de desconto de acordo em análise para este cliente.';
END;
$function$;

-- 4) Atraso: parcelas de TODOS os acordos ativos + titulos de fora --------
CREATE OR REPLACE FUNCTION public.cliente_max_atraso_dias(p_documento text)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH ativos AS (
    SELECT a.id
    FROM public.acordos a
    WHERE a.client_document = p_documento AND a.status = 'ativo'
  ), cobertos AS (
    SELECT c.id_parcela
    FROM public.titulos_cobertos_por_acordo(
      ARRAY(SELECT id FROM ativos)
    ) c
    WHERE EXISTS (SELECT 1 FROM ativos)
  )
  SELECT GREATEST(
    COALESCE((
      SELECT MAX(
        GREATEST(0, ((now() AT TIME ZONE 'America/Sao_Paulo')::date - ap.data_vencimento))
      )
      FROM ativos a
      JOIN public.acordo_parcelas ap ON ap.acordo_id = a.id
      WHERE ap.data_vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date
        AND public.saldo_acordo_parcela(ap.id) > 0.01
        -- 2026-12-16: quitada no titulo do Ciclone nao e atraso.
        AND NOT EXISTS (
          SELECT 1 FROM public.acordo_parcelas_erp(a.id) e
          WHERE e.acordo_parcela_id = ap.id AND e.quitada_titulo
        )
    ), 0),
    -- Titulos fora de acordo ativo (sem acordo: todos, como antes).
    COALESCE((
      SELECT MAX(
        GREATEST(0, ((now() AT TIME ZONE 'America/Sao_Paulo')::date - bd.data_vencimento))
      )
      FROM public."BANCO_DADOS" bd
      WHERE bd.documento = p_documento
        AND bd.data_vencimento IS NOT NULL
        AND lower(trim(COALESCE(bd.status, ''))) <> 'cancelado'
        AND (COALESCE(bd.valor_original, 0) - COALESCE(bd.valor_recebido, 0) - COALESCE(bd.desconto, 0)) > 0.01
        AND NOT EXISTS (SELECT 1 FROM cobertos c WHERE c.id_parcela = bd.id_parcela)
    ), 0)
  )::integer
$function$;

-- 5) Fim da trava "um acordo ativo por cliente" ----------------------------
DROP INDEX IF EXISTS public.uniq_acordo_ativo_por_cliente;

-- 6) Titulos deixados de fora de acordos que ja existem: saem de
-- 'Em acordo' e voltam para a situacao do cobrador do acordo (a mesma que o
-- cancelar_acordo poria). O trigger acima ja deixa passar (nao cobertos).
UPDATE public."BANCO_DADOS" b
SET situacao = public.situacao_primaria_do_tipo(u.type)
FROM public.acordos a
JOIN public.users u ON u.id = a.collector_id
WHERE a.status = 'ativo'
  AND b.documento = a.client_document
  AND b.situacao = 'Em acordo'
  AND NOT public.titulo_coberto_por_acordo_ativo(b.id_parcela);
