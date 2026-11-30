-- Desfazer "pago na loja" atribuído (2026-11-30).
--
-- Caso real: o gestor atribuiu por engano uma baixa do ERP a um cobrador
-- (exceção do gestor, motivo com o modelo "[data]" sem preencher). Depois de
-- aprovada, a atribuição não tinha como voltar: decidir_atribuicao_pagamento
-- só age em pedido aberto e o estorno da Ficha só desfaz pagamento do app.
--
-- Regra (arquiteto-cobranca): a atribuição aprovada é fato e não se apaga nem
-- troca de decisão. Desfazer é um registro novo na mesma linha, gravado uma
-- vez: quem, quando e por quê. Desfeita, ela:
--   - sai da view atribuicoes_pagamento_vigentes (Caixa Diário, Meu
--     desempenho, Resumo por Cobrador, metas);
--   - libera a parcela para um novo pedido/atribuição (índice único e as
--     funções que mostram "já atribuído" passam a ignorá-la).
-- Só o gestor desfaz, com motivo obrigatório.
--
-- Funções recriadas a partir do corpo de PRODUÇÃO (pg_get_functiondef em
-- 30/11), mudando só o filtro `AND ap.desfeita_em IS NULL`.

ALTER TABLE public.atribuicoes_pagamento
  ADD COLUMN desfeita_em timestamptz,
  ADD COLUMN desfeita_por_id uuid REFERENCES public.users(id),
  ADD COLUMN desfeita_motivo text;

ALTER TABLE public.atribuicoes_pagamento
  ADD CONSTRAINT atribuicoes_pagamento_desfeita_completa
  CHECK (
    (desfeita_em IS NULL AND desfeita_por_id IS NULL AND desfeita_motivo IS NULL)
    OR (desfeita_em IS NOT NULL AND desfeita_por_id IS NOT NULL
        AND length(trim(coalesce(desfeita_motivo, ''))) > 0
        AND decisao = 'aprovado')
  );

COMMENT ON COLUMN public.atribuicoes_pagamento.desfeita_em IS
  'Gestor desfez a atribuição aprovada (registro, não apaga). Desfeita não conta em lugar nenhum e libera a parcela. Migration 20261130000001.';

-- Desfeita libera a parcela para outro pedido/atribuição.
DROP INDEX public.atribuicoes_pagamento_parcela_uidx;
CREATE UNIQUE INDEX atribuicoes_pagamento_parcela_uidx
  ON public.atribuicoes_pagamento (id_parcela)
  WHERE desfeita_em IS NULL AND (decisao IS NULL OR decisao = 'aprovado');

-- ---------------------------------------------------------------------------
-- View: mesmas colunas, sem as desfeitas.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.atribuicoes_pagamento_vigentes
WITH (security_invoker = true) AS
 SELECT id,
    lote,
    id_parcela,
    documento,
    cliente,
    venda,
    parcela,
    valor,
    data_pagamento,
    observacao,
    ultimo_contato_em,
    solicitado_por_id,
    created_at,
    decisao,
    valor_aprovado,
    resposta,
    decidido_por_id,
    decidido_em,
    excecao,
    valor_vigente
   FROM ( SELECT ap.id,
            ap.lote,
            ap.id_parcela,
            ap.documento,
            ap.cliente,
            ap.venda,
            ap.parcela,
            ap.valor,
            ap.data_pagamento,
            ap.observacao,
            ap.ultimo_contato_em,
            ap.solicitado_por_id,
            ap.created_at,
            ap.decisao,
            ap.valor_aprovado,
            ap.resposta,
            ap.decidido_por_id,
            ap.decidido_em,
            ap.excecao,
            LEAST(ap.valor_aprovado, COALESCE(b.valor_recebido, (0)::numeric)) AS valor_vigente
           FROM (atribuicoes_pagamento ap
             LEFT JOIN "BANCO_DADOS" b ON ((b.id_parcela = ap.id_parcela)))
          WHERE ((ap.decisao = 'aprovado'::text) AND (ap.desfeita_em IS NULL))) x
  WHERE (valor_vigente > (0)::numeric);

-- ---------------------------------------------------------------------------
-- atribuicoes_painel_gestor: ignora atribuição desfeita.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.atribuicoes_painel_gestor()
 RETURNS TABLE(id_parcela bigint, documento text, cliente text, venda bigint, parcela bigint, valor numeric, data_pagamento date, loja text, cobrador_id uuid, contatos integer, ultimo_contato_em timestamp with time zone, ultimo_resultado text, pedido_lote uuid, pedido_decisao text, pedido_cobrador_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem executar esta aÃ§Ã£o.';
  END IF;

  RETURN QUERY
  WITH parc AS MATERIALIZED (
    SELECT b.id_parcela, b.documento, b.cliente,
           COALESCE(b.numero_titulo, b.venda_n) AS venda, b.parcela,
           round(b.valor_recebido, 2) AS valor,
           b.data_de_recebimento AS d, b.nome_da_loja AS loja
    FROM public."BANCO_DADOS" b
    WHERE COALESCE(b.valor_recebido, 0) > 0
      AND b.documento IS NOT NULL
      AND (b.data_de_recebimento
             >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - 30
           OR EXISTS (SELECT 1 FROM public.atribuicoes_pagamento ap
                      WHERE ap.id_parcela = b.id_parcela AND ap.decisao IS NULL))
  ), validas AS MATERIALIZED (
    SELECT p.* FROM parc p
    WHERE public.atribuicao_bloqueio_parcela(p.id_parcela) IS NULL
  ), docs AS (
    SELECT v.documento, min(v.d) - 30 AS desde, max(v.d) AS ate
    FROM validas v
    GROUP BY v.documento
  ), att AS MATERIALIZED (
    -- Contatos de cada cliente uma vez so (antes: cada parcela paga x cada
    -- parcela do cliente x contatos -- 34 mil pares). Mesmo resultado
    -- (conferido por md5 em 26/11).
    SELECT DISTINCT x.documento, a.collector_id, a.created_at, a.result,
           (a.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM docs x
    JOIN public."BANCO_DADOS" b2 ON b2.documento = x.documento
    JOIN public.collection_attempts a ON a.collection_id = b2.id_parcela::text
    WHERE a.collector_id IS NOT NULL
      AND public.atribuicao_contato_conta(a.result)
      AND (a.created_at AT TIME ZONE 'America/Sao_Paulo')::date
          BETWEEN x.desde AND x.ate
  ), cont AS (
    SELECT v.id_parcela, t.collector_id,
           count(DISTINCT t.created_at)::integer AS n,
           max(t.created_at) AS ultimo,
           (array_agg(t.result ORDER BY t.created_at DESC))[1] AS ultimo_res
    FROM validas v
    JOIN att t ON t.documento = v.documento
              AND t.dia BETWEEN v.d - 30 AND v.d
    GROUP BY v.id_parcela, t.collector_id
  )
  SELECT v.id_parcela, v.documento, v.cliente, v.venda, v.parcela, v.valor,
         v.d, v.loja, c.collector_id, c.n, c.ultimo, c.ultimo_res,
         ped.lote,
         CASE WHEN ped.lote IS NULL THEN NULL
              WHEN ped.decisao IS NULL THEN 'aberto' ELSE ped.decisao END,
         ped.solicitado_por_id
  FROM validas v
  JOIN cont c ON c.id_parcela = v.id_parcela
  LEFT JOIN LATERAL (
    SELECT ap.lote, ap.decisao, ap.solicitado_por_id
    FROM public.atribuicoes_pagamento ap
    WHERE ap.id_parcela = v.id_parcela
      AND (ap.decisao IS NULL OR ap.decisao = 'aprovado')
      AND ap.desfeita_em IS NULL
    LIMIT 1
  ) ped ON true
  ORDER BY v.d DESC, v.documento, v.id_parcela, c.collector_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- pagos_na_loja_pediveis: ignora atribuição desfeita.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pagos_na_loja_pediveis()
 RETURNS TABLE(documento text, cliente text, loja text, id_parcela bigint, venda bigint, parcela bigint, valor numeric, data_pagamento date, prazo date, ultimo_contato_em timestamp with time zone, ultimo_resultado text, na_carteira boolean, em_analise boolean, descricao text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH eu AS (
    SELECT (SELECT app_current_user_id()) AS id,
           (SELECT app_current_user_type()) AS tipo,
           (now() AT TIME ZONE 'America/Sao_Paulo')::date AS hoje
  ), pagas AS MATERIALIZED (
    SELECT b.id_parcela, b.documento, b.cliente, b.nome_da_loja AS loja,
           COALESCE(b.numero_titulo, b.venda_n) AS venda, b.parcela,
           round(b.valor_recebido, 2) AS valor,
           b.data_de_recebimento AS d, b.descricao
    FROM public."BANCO_DADOS" b, eu
    WHERE eu.id IS NOT NULL
      AND eu.tipo IS DISTINCT FROM 'manager'
      AND COALESCE(b.valor_recebido, 0) > 0
      AND b.documento IS NOT NULL
      AND b.data_de_recebimento
          >= (date_trunc('month', eu.hoje) - interval '1 month')::date
      AND b.data_de_recebimento <= eu.hoje
      AND eu.hoje <= public.atribuicao_prazo_pedido(b.data_de_recebimento)
  ), conv AS (
    SELECT p.id_parcela,
           max(a.created_at) AS ultimo,
           (array_agg(a.result ORDER BY a.created_at DESC))[1] AS res
    FROM pagas p
    JOIN public."BANCO_DADOS" b2 ON b2.documento = p.documento
    JOIN public.collection_attempts a ON a.collection_id = b2.id_parcela::text
    WHERE a.collector_id = (SELECT id FROM eu)
      AND public.atribuicao_contato_conta(a.result)
      AND (a.created_at AT TIME ZONE 'America/Sao_Paulo')::date
          BETWEEN p.d - 30 AND p.d
    GROUP BY p.id_parcela
  )
  SELECT p.documento, p.cliente, p.loja, p.id_parcela, p.venda, p.parcela,
         p.valor, p.d, public.atribuicao_prazo_pedido(p.d),
         c.ultimo, c.res,
         EXISTS (
           SELECT 1 FROM public."BANCO_DADOS" bc
           WHERE bc.documento = p.documento AND bc.user_id = (SELECT id FROM eu)
         ),
         ped.solicitado_por_id IS NOT NULL,
         p.descricao
  FROM pagas p
  JOIN conv c ON c.id_parcela = p.id_parcela
  LEFT JOIN LATERAL (
    SELECT ap.decisao, ap.solicitado_por_id
    FROM public.atribuicoes_pagamento ap
    WHERE ap.id_parcela = p.id_parcela
      AND (ap.decisao IS NULL OR ap.decisao = 'aprovado')
      AND ap.desfeita_em IS NULL
    LIMIT 1
  ) ped ON true
  WHERE public.atribuicao_bloqueio_parcela(p.id_parcela) IS NULL
    AND ped.decisao IS NULL
    AND (ped.solicitado_por_id IS NULL
         OR ped.solicitado_por_id = (SELECT id FROM eu))
  ORDER BY 9, 8, p.documento, p.id_parcela;
$function$;

-- ---------------------------------------------------------------------------
-- parcelas_para_atribuicao: ignora atribuição desfeita.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.parcelas_para_atribuicao(p_documento text)
 RETURNS TABLE(id_parcela bigint, venda bigint, parcela bigint, data_vencimento date, valor numeric, data_pagamento date, loja text, ultimo_contato_em timestamp with time zone, pedido_decisao text, pedido_meu boolean, bloqueio text, descricao text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH eu AS (
    SELECT (SELECT app_current_user_id()) AS id,
           (SELECT app_current_user_type()) AS tipo
  ), contatos AS (
    SELECT a.created_at,
           (a.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.collection_attempts a
    JOIN public."BANCO_DADOS" b2 ON a.collection_id = b2.id_parcela::text
    WHERE b2.documento = p_documento
      AND a.collector_id = (SELECT id FROM eu)
      AND public.atribuicao_contato_conta(a.result)
  ), tentativas AS (
    -- Todos os contatos do cobrador com o cliente (inclusive os que nao
    -- contam), so para explicar o motivo quando nao ha conversa efetiva.
    SELECT DISTINCT a.result,
           (a.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.collection_attempts a
    JOIN public."BANCO_DADOS" b2 ON a.collection_id = b2.id_parcela::text
    WHERE b2.documento = p_documento
      AND a.collector_id = (SELECT id FROM eu)
  ), parcelas AS (
    SELECT b.id_parcela,
           COALESCE(b.numero_titulo, b.venda_n) AS venda,
           b.parcela,
           b.data_vencimento,
           round(b.valor_recebido, 2) AS valor,
           b.data_de_recebimento AS data_pagamento,
           b.nome_da_loja AS loja,
           b.descricao
    FROM public."BANCO_DADOS" b
    WHERE b.documento = p_documento
      AND COALESCE(b.valor_recebido, 0) > 0
      -- Prazo do pedido (2026-11-23): mes do pagamento + ate o dia 5 do
      -- mes seguinte (atribuicao_prazo_pedido). Antes: 30 dias corridos.
      AND (now() AT TIME ZONE 'America/Sao_Paulo')::date
          <= public.atribuicao_prazo_pedido(b.data_de_recebimento)
  )
  SELECT p.id_parcela, p.venda, p.parcela, p.data_vencimento, p.valor,
         p.data_pagamento, p.loja,
         c.ultimo,
         ped.decisao_txt,
         ped.meu,
         CASE
           WHEN (SELECT id FROM eu) IS NULL THEN 'Entre de novo no app.'
           WHEN (SELECT tipo FROM eu) = 'manager' THEN 'Gestor não pede atribuição.'
           WHEN ped.decisao_txt = 'aberto' THEN 'Já tem pedido em análise.'
           WHEN ped.decisao_txt = 'aprovado' THEN
             CASE WHEN ped.meu THEN 'Já atribuído a você.'
                  ELSE 'Já atribuído a outro cobrador.' END
           ELSE COALESCE(
             public.atribuicao_bloqueio_parcela(p.id_parcela),
             CASE WHEN c.ultimo IS NULL THEN
               'Sem conversa efetiva sua com o cliente nos 30 dias antes do pagamento'
               || COALESCE(' (seus contatos nesse período: ' || t.resultados || ').', '.')
             END)
         END,
         p.descricao
  FROM parcelas p
  LEFT JOIN LATERAL (
    SELECT max(ct.created_at) AS ultimo
    FROM contatos ct
    WHERE ct.dia BETWEEN p.data_pagamento - 30 AND p.data_pagamento
  ) c ON true
  LEFT JOIN LATERAL (
    SELECT string_agg(DISTINCT CASE tt.result
             WHEN 'no_answer' THEN 'não atendeu'
             WHEN 'busy' THEN 'ocupado'
             WHEN 'not_found' THEN 'não encontrado'
             WHEN 'message_sent' THEN 'mensagem enviada'
             WHEN 'claims_paid' THEN 'cliente diz que já pagou'
             WHEN 'sale_cancel_reported' THEN 'informou venda cancelada'
             WHEN 'contact_no_result' THEN 'contato sem resultado'
             ELSE tt.result END, ', ') AS resultados
    FROM tentativas tt
    WHERE tt.dia BETWEEN p.data_pagamento - 30 AND p.data_pagamento
      AND NOT public.atribuicao_contato_conta(tt.result)
  ) t ON true
  LEFT JOIN LATERAL (
    SELECT CASE WHEN ap.decisao IS NULL THEN 'aberto' ELSE ap.decisao END AS decisao_txt,
           ap.solicitado_por_id = (SELECT id FROM eu) AS meu
    FROM public.atribuicoes_pagamento ap
    WHERE ap.id_parcela = p.id_parcela
      AND (ap.decisao IS NULL OR ap.decisao = 'aprovado')
      AND ap.desfeita_em IS NULL
    LIMIT 1
  ) ped ON true
  WHERE (SELECT tipo FROM eu) = 'manager'
     OR EXISTS (SELECT 1 FROM contatos)
     -- 17/11: cliente da carteira dele aparece mesmo sem conversa efetiva,
     -- com o motivo (antes a lista sumia e parecia defeito).
     OR EXISTS (
       SELECT 1 FROM public."BANCO_DADOS" bc
       WHERE bc.documento = p_documento AND bc.user_id = (SELECT id FROM eu)
     )
     OR EXISTS (SELECT 1 FROM tentativas)
  ORDER BY p.data_pagamento DESC, p.venda, p.parcela, p.id_parcela;
$function$;

-- ---------------------------------------------------------------------------
-- parcelas_para_excecao: ignora atribuição desfeita.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.parcelas_para_excecao(p_documento text, p_cobrador_id uuid)
 RETURNS TABLE(id_parcela bigint, venda bigint, parcela bigint, data_vencimento date, valor numeric, data_pagamento date, loja text, ultimo_contato_em timestamp with time zone, pedido_decisao text, pedido_meu boolean, bloqueio text, descricao text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem executar esta ação.';
  END IF;

  RETURN QUERY
  WITH contatos AS (
    SELECT a.created_at,
           (a.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.collection_attempts a
    JOIN public."BANCO_DADOS" b2 ON a.collection_id = b2.id_parcela::text
    WHERE b2.documento = p_documento
      AND a.collector_id = p_cobrador_id
      AND public.atribuicao_contato_conta(a.result)
  ), parcelas AS (
    SELECT b.id_parcela,
           COALESCE(b.numero_titulo, b.venda_n) AS venda,
           b.parcela,
           b.data_vencimento,
           round(b.valor_recebido, 2) AS valor,
           b.data_de_recebimento AS data_pagamento,
           b.nome_da_loja AS loja,
           b.descricao
    FROM public."BANCO_DADOS" b
    WHERE b.documento = p_documento
      AND COALESCE(b.valor_recebido, 0) > 0
      -- Mesmo prazo do pedido: até 30 dias depois do pagamento.
      AND b.data_de_recebimento
          >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - 30
  )
  SELECT p.id_parcela, p.venda, p.parcela, p.data_vencimento, p.valor,
         p.data_pagamento, p.loja,
         c.ultimo,
         ped.decisao_txt,
         ped.meu,
         CASE
           WHEN ped.decisao_txt = 'aberto' THEN
             'Já tem pedido do cobrador em análise (decida em Correções).'
           WHEN ped.decisao_txt = 'aprovado' THEN
             CASE WHEN ped.meu THEN 'Já atribuído a este cobrador.'
                  ELSE 'Já atribuído a outro cobrador.' END
           ELSE public.atribuicao_bloqueio_parcela(p.id_parcela)
         END,
         p.descricao
  FROM parcelas p
  LEFT JOIN LATERAL (
    SELECT max(ct.created_at) AS ultimo
    FROM contatos ct
    WHERE ct.dia BETWEEN p.data_pagamento - 30 AND p.data_pagamento
  ) c ON true
  LEFT JOIN LATERAL (
    SELECT CASE WHEN ap.decisao IS NULL THEN 'aberto' ELSE ap.decisao END AS decisao_txt,
           ap.solicitado_por_id = p_cobrador_id AS meu
    FROM public.atribuicoes_pagamento ap
    WHERE ap.id_parcela = p.id_parcela
      AND (ap.decisao IS NULL OR ap.decisao = 'aprovado')
      AND ap.desfeita_em IS NULL
    LIMIT 1
  ) ped ON true
  ORDER BY p.data_pagamento DESC, p.venda, p.parcela, p.id_parcela;
END;
$function$;

-- ---------------------------------------------------------------------------
-- conferencia_conversas: desfeita não aparece como aprovada; parcela volta a
-- poder ser pedida.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.conferencia_conversas(p_inicio date, p_fim date)
 RETURNS TABLE(id_parcela bigint, documento text, valor numeric, data_pagamento date, cobrador_id uuid, contatos integer, ultimo_contato_em timestamp with time zone, ultimo_resultado text, pode_pedir boolean, pedido_lote uuid, pedido_decisao text, pedido_cobrador_id uuid, valor_aprovado numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem executar esta ação.';
  END IF;

  RETURN QUERY
  WITH parc AS MATERIALIZED (
    SELECT b.id_parcela, b.documento,
           round(b.valor_recebido, 2) AS valor,
           b.data_de_recebimento AS d
    FROM public."BANCO_DADOS" b
    WHERE b.data_de_recebimento BETWEEN p_inicio AND p_fim
      AND COALESCE(b.valor_recebido, 0) > 0
      AND b.documento IS NOT NULL
      AND lower(trim(COALESCE(b.status, ''))) <> 'cancelado'
  ), cont AS (
    SELECT p.id_parcela, a.collector_id,
           count(DISTINCT a.created_at)::integer AS n,
           max(a.created_at) AS ultimo,
           (array_agg(a.result ORDER BY a.created_at DESC))[1] AS ultimo_res
    FROM parc p
    JOIN public."BANCO_DADOS" b2 ON b2.documento = p.documento
    JOIN public.collection_attempts a ON a.collection_id = b2.id_parcela::text
    WHERE a.collector_id IS NOT NULL
      AND public.atribuicao_contato_conta(a.result)
      AND (a.created_at AT TIME ZONE 'America/Sao_Paulo')::date
          BETWEEN p.d - 30 AND p.d
    GROUP BY p.id_parcela, a.collector_id
  ), ped AS (
    SELECT DISTINCT ON (ap.id_parcela)
           ap.id_parcela, ap.lote, ap.decisao, ap.solicitado_por_id,
           ap.valor_aprovado, ap.valor
    FROM public.atribuicoes_pagamento ap
    JOIN parc p ON p.id_parcela = ap.id_parcela
    WHERE ap.desfeita_em IS NULL
    ORDER BY ap.id_parcela,
             (ap.decisao IS NULL) DESC,
             (ap.decisao = 'aprovado') DESC,
             ap.created_at DESC
  )
  SELECT p.id_parcela, p.documento, p.valor, p.d,
         c.collector_id, COALESCE(c.n, 0), c.ultimo, c.ultimo_res,
         COALESCE(ped.lote IS NULL OR ped.decisao = 'recusado', false)
           AND v_hoje <= public.atribuicao_prazo_pedido(p.d)
           AND public.atribuicao_bloqueio_parcela(p.id_parcela) IS NULL,
         ped.lote,
         CASE WHEN ped.lote IS NULL THEN NULL
              WHEN ped.decisao IS NULL THEN 'aberto' ELSE ped.decisao END,
         ped.solicitado_por_id,
         CASE WHEN ped.decisao = 'aprovado'
              THEN COALESCE(ped.valor_aprovado, ped.valor) END
  FROM parc p
  LEFT JOIN cont c ON c.id_parcela = p.id_parcela
  LEFT JOIN ped ON ped.id_parcela = p.id_parcela
  WHERE c.id_parcela IS NOT NULL OR ped.lote IS NOT NULL
  ORDER BY p.id_parcela, c.collector_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- desfazer_atribuicao_pagamento: gestor desfaz uma atribuição aprovada
-- inteira (o lote: parcelas pagas juntas, aprovadas juntas).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.desfazer_atribuicao_pagamento(
  p_lote uuid,
  p_motivo text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_eu    uuid := (SELECT app_current_user_id());
  v_qtd   integer;
  v_total numeric;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem executar esta ação.';
  END IF;
  IF NULLIF(trim(p_motivo), '') IS NULL THEN
    RAISE EXCEPTION 'Escreva o motivo para desfazer.';
  END IF;

  -- Trava o lote contra duas pessoas desfazendo ao mesmo tempo.
  PERFORM 1 FROM public.atribuicoes_pagamento
  WHERE lote = p_lote
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Atribuição não encontrada.';
  END IF;

  UPDATE public.atribuicoes_pagamento
  SET desfeita_em = now(),
      desfeita_por_id = v_eu,
      desfeita_motivo = trim(p_motivo)
  WHERE lote = p_lote
    AND decisao = 'aprovado'
    AND desfeita_em IS NULL;
  GET DIAGNOSTICS v_qtd = ROW_COUNT;

  IF v_qtd = 0 THEN
    RAISE EXCEPTION 'Nada para desfazer: a atribuição não está aprovada ou já foi desfeita.';
  END IF;

  SELECT COALESCE(sum(valor_aprovado), 0) INTO v_total
  FROM public.atribuicoes_pagamento
  WHERE lote = p_lote AND desfeita_por_id = v_eu
    AND desfeita_em = now();

  RETURN jsonb_build_object('parcelas', v_qtd, 'valor', v_total);
END;
$function$;

REVOKE ALL ON FUNCTION public.desfazer_atribuicao_pagamento(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.desfazer_atribuicao_pagamento(uuid, text) TO authenticated, service_role;
