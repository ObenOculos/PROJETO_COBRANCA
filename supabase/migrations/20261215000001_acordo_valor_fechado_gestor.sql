-- Acordo: valor fechado e parcela fixa pelo gestor (15/12).
--
-- Pedido do usuario (15/12): o gestor fechou um acordo de R$ 6.500 e nao
-- conseguia chegar nesse valor com o desconto em % so sobre multa e juros.
-- Decisoes: "se for o gestor, o valor e o que ele define; se for menor, fica
-- como desconto" (pode passar da multa e dos juros) e ele pode fixar o valor
-- das parcelas (todas iguais, a ultima com o resto).
--
-- 1. acordos.desconto_base aceita 'fechado' (so gestor): desconto por
--    titulo de 0 ate o bruto dele, sem conferir contra o percentual.
-- 2. Gestor sem acrescimo de parcelamento quando manda toda parcela com
--    valor_parcela = valor_base (valor que ele define e o final). Cobradores
--    seguem com a regra de 07/12.
--
-- Corpo de criar_acordo copiado de PRODUCAO (pg_get_functiondef,
-- 2026-12-15); so os trechos acima mudam. Assinatura igual: os grants ficam.

ALTER TABLE public.acordos DROP CONSTRAINT acordos_desconto_base_check;
ALTER TABLE public.acordos ADD CONSTRAINT acordos_desconto_base_check
  CHECK (desconto_base IN ('total', 'encargos', 'fechado'));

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

  IF public.cliente_tem_acordo_ativo(p_client_document) THEN
    RAISE EXCEPTION 'Este cliente já tem um acordo ativo. Resolva (cumprido/cancelado) antes de criar outro.';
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
  UPDATE public."BANCO_DADOS"
  SET situacao = 'Em acordo'
  WHERE documento = p_client_document;

  RETURN v_acordo;
END;
$function$;
