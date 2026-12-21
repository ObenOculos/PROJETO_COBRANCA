-- Acordo: limite por PRAZO em meses + liberacao do gestor (21/12/2026).
--
-- Antes: o cobrador tinha limite de QUANTIDADE de parcelas
-- (acordo_configuracao_padrao.max_parcelas, hoje 12) e a frequencia
-- (diaria/semanal/quinzenal/mensal) so mudava as datas. Doze parcelas
-- diarias acabavam em 12 dias, doze mensais em um ano: trocar a frequencia
-- nao servia para nada.
--
-- Regra nova (decisao do usuario, 21/12/2026):
--   1. O limite e de prazo: a ultima parcela vai ate hoje + N meses, qualquer
--      que seja a frequencia. N = max_parcelas da configuracao (o nome da
--      coluna fica por compatibilidade; o gestor ve "Prazo maximo (meses)").
--   2. O cobrador pode fixar o valor da parcela (so na tela; o banco ja
--      aceitava parcelas de qualquer valor que somem o total).
--   3. Passou do prazo: o cobrador pede a liberacao ao gestor
--      (pedidos_prazo_acordo), no mesmo molde da liberacao de desconto
--      (20261124000007): o gestor aprova os meses pedidos ou menos, ou recusa
--      com motivo; aprovado vale 3 dias e um acordo. O criar_acordo confere e
--      liga o acordo ao pedido (acordos.pedido_prazo_id).
--   O gestor nao tem limite, inclusive em nome de.

COMMENT ON COLUMN public.acordo_configuracao_padrao.max_parcelas IS
  'Desde 21/12/2026: PRAZO maximo do acordo em MESES para os cobradores (ultima parcela ate hoje + N meses). Acima disso, liberacao do gestor (pedidos_prazo_acordo). O nome ficou por compatibilidade.';

-- ---------------------------------------------------------------------------
-- Tabela
-- ---------------------------------------------------------------------------
CREATE TABLE public.pedidos_prazo_acordo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  documento text NOT NULL,
  cliente text,
  -- Retrato do que o cobrador montou (contexto para o gestor).
  meses_pedido integer NOT NULL CHECK (meses_pedido BETWEEN 1 AND 120),
  ultima_parcela date NOT NULL,
  numero_parcelas integer NOT NULL CHECK (numero_parcelas > 0),
  valor_negociado numeric(12, 2) NOT NULL CHECK (valor_negociado > 0),
  motivo text NOT NULL CHECK (length(trim(motivo)) > 0),
  solicitado_por_id uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  decisao text CHECK (decisao IN ('aprovado', 'recusado')),
  meses_aprovado integer,
  valido_ate date,
  resposta text,
  decidido_por_id uuid REFERENCES public.users(id),
  decidido_em timestamptz,
  CHECK ((decisao IS NULL) = (decidido_em IS NULL)),
  CHECK ((decisao = 'aprovado') = (meses_aprovado IS NOT NULL)),
  CHECK ((decisao = 'aprovado') = (valido_ate IS NOT NULL)),
  CHECK (meses_aprovado IS NULL OR (meses_aprovado > 0 AND meses_aprovado <= meses_pedido)),
  CHECK (decisao IS DISTINCT FROM 'recusado' OR length(trim(COALESCE(resposta, ''))) > 0)
);

COMMENT ON TABLE public.pedidos_prazo_acordo IS
  'Pedido do cobrador ao gestor para um acordo passar do prazo maximo (meses) da configuracao. Aprovado vale 3 dias e um acordo (acordos.pedido_prazo_id).';

-- Um pedido em analise por cobrador e cliente.
CREATE UNIQUE INDEX pedidos_prazo_acordo_aberto_uidx
  ON public.pedidos_prazo_acordo (documento, solicitado_por_id)
  WHERE decisao IS NULL;
CREATE INDEX pedidos_prazo_acordo_decidido_em_idx
  ON public.pedidos_prazo_acordo (decidido_em);

ALTER TABLE public.pedidos_prazo_acordo ENABLE ROW LEVEL SECURITY;
-- Leitura: o gestor ve todos; o cobrador, os dele. Escrita so pelas RPCs.
CREATE POLICY select_gestor_ou_solicitante ON public.pedidos_prazo_acordo
  FOR SELECT TO authenticated
  USING (
    (SELECT app_current_user_type()) = 'manager'
    OR solicitado_por_id = (SELECT app_current_user_id())
  );
GRANT SELECT ON public.pedidos_prazo_acordo TO authenticated;

-- Acordo que usou a liberacao (so o criar_acordo preenche). Uma liberacao,
-- um acordo.
ALTER TABLE public.acordos
  ADD COLUMN pedido_prazo_id uuid REFERENCES public.pedidos_prazo_acordo(id);
CREATE UNIQUE INDEX acordos_pedido_prazo_uidx
  ON public.acordos (pedido_prazo_id)
  WHERE pedido_prazo_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Pedido do cobrador. Devolve o id.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pedir_prazo_acordo(
  p_documento text,
  p_meses integer,
  p_ultima_parcela date,
  p_numero_parcelas integer,
  p_valor_negociado numeric,
  p_motivo text
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_eu      uuid := (SELECT app_current_user_id());
  v_tipo_eu text := (SELECT app_current_user_type());
  v_hoje    date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_max     integer;
  v_id      uuid;
BEGIN
  IF v_eu IS NULL THEN
    RAISE EXCEPTION 'Usuário não identificado. Entre de novo no app.';
  END IF;
  IF v_tipo_eu IS NOT DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'O gestor não tem limite de prazo no acordo.';
  END IF;
  IF v_tipo_eu IS NULL
     OR v_tipo_eu NOT IN ('collector', 'internal_collector', 'third_party_collector', 'legal_collector') THEN
    RAISE EXCEPTION 'Perfil sem permissão para criar acordo.';
  END IF;
  IF NULLIF(trim(p_motivo), '') IS NULL THEN
    RAISE EXCEPTION 'Explique ao gestor por que o prazo maior.';
  END IF;
  IF p_meses IS NULL OR p_meses < 1 OR p_meses > 120 THEN
    RAISE EXCEPTION 'Prazo inválido.';
  END IF;
  IF p_ultima_parcela IS NULL
     OR p_ultima_parcela > (v_hoje + make_interval(months => p_meses))::date THEN
    RAISE EXCEPTION 'A última parcela não cabe no prazo pedido. Atualize a página e refaça.';
  END IF;
  IF p_numero_parcelas IS NULL OR p_numero_parcelas < 1
     OR p_valor_negociado IS NULL OR p_valor_negociado <= 0 THEN
    RAISE EXCEPTION 'Parcelas inválidas.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public."BANCO_DADOS" b WHERE b.documento = p_documento
  ) THEN
    RAISE EXCEPTION 'Cliente não encontrado.';
  END IF;

  SELECT COALESCE(max(c.max_parcelas), 12) INTO v_max
  FROM public.acordo_configuracao_padrao c
  WHERE c.vigente_ate IS NULL;
  IF p_ultima_parcela <= (v_hoje + make_interval(months => v_max))::date THEN
    RAISE EXCEPTION 'Este prazo já está dentro do limite: não precisa pedir.';
  END IF;

  INSERT INTO public.pedidos_prazo_acordo (
    documento, cliente, meses_pedido, ultima_parcela, numero_parcelas,
    valor_negociado, motivo, solicitado_por_id
  ) VALUES (
    p_documento,
    (SELECT b.cliente FROM public."BANCO_DADOS" b WHERE b.documento = p_documento LIMIT 1),
    p_meses,
    p_ultima_parcela,
    p_numero_parcelas,
    round(p_valor_negociado, 2),
    trim(p_motivo),
    v_eu
  )
  RETURNING id INTO v_id;

  RETURN v_id;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Você já tem um pedido de prazo em análise para este cliente.';
END;
$function$;

REVOKE ALL ON FUNCTION public.pedir_prazo_acordo(text, integer, date, integer, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pedir_prazo_acordo(text, integer, date, integer, numeric, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Situacao da liberacao para o AcordoModal: do usuario logado, para o
-- cliente. Prioriza a aprovada, valida e nao usada; senao a mais recente.
-- NULL = nunca pediu.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pedido_prazo_acordo_atual(p_documento text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH p AS (
    SELECT d.*,
           EXISTS (SELECT 1 FROM public.acordos a WHERE a.pedido_prazo_id = d.id) AS usado
    FROM public.pedidos_prazo_acordo d
    WHERE d.documento = p_documento
      AND d.solicitado_por_id = (SELECT app_current_user_id())
  )
  SELECT jsonb_build_object(
           'id', p.id,
           'decisao', p.decisao,
           'meses_pedido', p.meses_pedido,
           'meses_aprovado', p.meses_aprovado,
           'valido_ate', p.valido_ate,
           'resposta', p.resposta,
           'usado', p.usado,
           'created_at', p.created_at)
  FROM p
  ORDER BY (p.decisao = 'aprovado'
            AND p.valido_ate >= (now() AT TIME ZONE 'America/Sao_Paulo')::date
            AND NOT p.usado) DESC NULLS LAST,
           p.created_at DESC
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.pedido_prazo_acordo_atual(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pedido_prazo_acordo_atual(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Decisao do gestor: aprova os meses pedidos ou menos (vale 3 dias), ou
-- recusa com motivo.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.decidir_pedido_prazo_acordo(
  p_id uuid,
  p_aprovar boolean,
  p_meses_aprovado integer DEFAULT NULL,
  p_resposta text DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_eu    uuid := (SELECT app_current_user_id());
  v_hoje  date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_ped   public.pedidos_prazo_acordo%ROWTYPE;
  v_meses integer;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem executar esta ação.';
  END IF;

  SELECT * INTO v_ped FROM public.pedidos_prazo_acordo WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido não encontrado.';
  END IF;
  IF v_ped.decisao IS NOT NULL THEN
    RAISE EXCEPTION 'Este pedido já foi decidido.';
  END IF;

  IF NOT p_aprovar THEN
    IF NULLIF(trim(p_resposta), '') IS NULL THEN
      RAISE EXCEPTION 'Informe o motivo da recusa.';
    END IF;
    UPDATE public.pedidos_prazo_acordo
    SET decisao = 'recusado', resposta = trim(p_resposta),
        decidido_por_id = v_eu, decidido_em = now()
    WHERE id = p_id;
    RETURN jsonb_build_object('decisao', 'recusado');
  END IF;

  v_meses := COALESCE(p_meses_aprovado, v_ped.meses_pedido);
  IF v_meses < 1 THEN
    RAISE EXCEPTION 'O prazo aprovado precisa ser de pelo menos 1 mês.';
  END IF;
  IF v_meses > v_ped.meses_pedido THEN
    RAISE EXCEPTION 'O prazo aprovado não pode passar do pedido pelo cobrador.';
  END IF;

  UPDATE public.pedidos_prazo_acordo
  SET decisao = 'aprovado', meses_aprovado = v_meses,
      valido_ate = v_hoje + 3,
      resposta = NULLIF(trim(p_resposta), ''),
      decidido_por_id = v_eu, decidido_em = now()
  WHERE id = p_id;

  RETURN jsonb_build_object('decisao', 'aprovado', 'meses', v_meses,
                            'valido_ate', v_hoje + 3);
END;
$function$;

REVOKE ALL ON FUNCTION public.decidir_pedido_prazo_acordo(uuid, boolean, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decidir_pedido_prazo_acordo(uuid, boolean, integer, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- criar_acordo (13 args): corpo copiado de producao (pg_get_functiondef,
-- 21/12/2026). Muda so o limite (quantidade -> prazo em meses, com a
-- liberacao) e o pedido_prazo_id gravado no acordo.
-- ---------------------------------------------------------------------------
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
  -- Prazo em meses (21/12/2026): ultima parcela ate hoje + N meses; acima,
  -- liberacao do gestor (pedidos_prazo_acordo).
  v_ultima date;
  v_pedido_prazo_id uuid;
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

  -- Limite do acordo (21/12/2026): PRAZO, nao quantidade. max_parcelas da
  -- configuracao passou a ser o prazo maximo em MESES: a ultima parcela vai
  -- ate hoje + N meses, qualquer que seja a frequencia (diaria, semanal...).
  -- Acima disso o cobrador precisa de liberacao do gestor aprovada, valida e
  -- nao usada (pedidos_prazo_acordo), com prazo que cubra a ultima parcela.
  -- O gestor nao tem limite (08/12), inclusive em nome de.
  SELECT max((e->>'data_vencimento')::date) INTO v_ultima
  FROM jsonb_array_elements(p_parcelas) e;
  IF v_user_type IS DISTINCT FROM 'manager'
     AND v_ultima > (v_hoje + make_interval(months => v_max_parcelas))::date THEN
    SELECT d.id INTO v_pedido_prazo_id
    FROM public.pedidos_prazo_acordo d
    WHERE d.documento = p_client_document
      AND d.solicitado_por_id = v_autor
      AND d.decisao = 'aprovado'
      AND d.valido_ate >= v_hoje
      AND v_ultima <= (v_hoje + make_interval(months => d.meses_aprovado))::date
      AND NOT EXISTS (
        SELECT 1 FROM public.acordos a WHERE a.pedido_prazo_id = d.id
      )
    ORDER BY d.decidido_em DESC
    LIMIT 1
    FOR UPDATE OF d;

    IF v_pedido_prazo_id IS NULL THEN
      RAISE EXCEPTION '%', format(
        'A última parcela (%s) passa do prazo de %s meses e não há liberação do gestor válida para este cliente. Peça a liberação no acordo.',
        to_char(v_ultima, 'DD/MM/YYYY'), v_max_parcelas);
    END IF;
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
    acrescimo_juros_percentual_am_aplicado, pedido_prazo_id
  ) VALUES (
    p_client_document, v_client_name, v_collector_id, v_valor_negociado,
    jsonb_array_length(p_parcelas), v_autor,
    COALESCE(p_multa_percentual_aplicado, 0), COALESCE(p_juros_percentual_am_aplicado, 0),
    COALESCE(p_desconto_percentual_aplicado, 0),
    p_forma_pagamento_parcelas, p_testemunha1_nome, p_testemunha1_cpf, p_testemunha2_nome, p_testemunha2_cpf,
    v_pedido_id, v_base,
    v_corte, v_ac_multa, v_ac_juros, v_pedido_prazo_id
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
