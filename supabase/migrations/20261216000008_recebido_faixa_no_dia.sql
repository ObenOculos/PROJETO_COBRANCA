-- Item 145, correcao das faixas (16/12, decisao do usuario): a faixa de
-- atraso passa a ser a do DIA DO PAGAMENTO, nao a do inicio do periodo.
-- Caso real (nov/26): R$ 10,4 mil da Monalisa eram de clientes que atrasaram
-- DURANTE o mes e pagaram depois da cobranca (9 dias de atraso em media), e
-- caiam em "sem atraso no inicio" -- quem trabalha atraso recente saia
-- prejudicado. As metas continuam no inicio do mes (la a base precisa ser
-- fixa); esta tela responde "o cliente estava atrasado quando pagou?".
--
-- Regra unica de "aberto numa data" (aberto_parcela_em), usada por
-- atraso_clientes_em (inicio do periodo, para a troca das metas depois) e
-- pela versao por (cliente, dia). "No dia do pagamento" = foto no fim do dia
-- anterior (o pagamento do proprio dia ainda nao baixou), atraso a partir de
-- 3 dias, como na inadimplencia.
--
-- 1) aberto_parcela_em: saldo da parcela numa data.
-- 2) atraso_clientes_em: mesmo resultado, agora usando (1).
-- 3) atraso_clientes_no_dia(docs[], dias[]): por (documento, dia), atraso
--    mais antigo e saldo em atraso no fim do dia anterior. Busca pelo indice
--    de documento (formato igual em sale_payments, atribuicoes e BANCO_DADOS:
--    conferido 16/12, zero sem correspondencia).
-- 4) faixa_parcela_no_dia(dia, venc): faixa de uma parcela paga num dia.
-- 5) recebido_faixas_por_cobrador: cada pagamento na faixa do cliente no dia;
--    teto = saldo em atraso naquele dia (pagamentos do mesmo dia dividem); o
--    que passar vai para 6.
-- 6) recebido_loja_por_cobrador: troca faixa_inicio/atrasado_inicio por
--    base_f1..f4 (baixa por faixa da parcela no dia). DROP + CREATE com o
--    corpo da 0007 (aplicada hoje).

CREATE OR REPLACE FUNCTION public.aberto_parcela_em(
  p_valor_original numeric,
  p_valor_recebido numeric,
  p_desconto numeric,
  p_valor_perda numeric,
  p_data_recebimento date,
  p_data date
)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  -- Regra de metas_cobranca_mes: pago depois da data conta como aberto.
  SELECT CASE WHEN p_data_recebimento IS NULL OR p_data_recebimento <= p_data
              THEN GREATEST(COALESCE(p_valor_original, 0) - COALESCE(p_valor_recebido, 0)
                            - (COALESCE(p_desconto, 0) - COALESCE(p_valor_perda, 0)), 0)
              ELSE COALESCE(p_valor_original, 0)
                   - (COALESCE(p_desconto, 0) - COALESCE(p_valor_perda, 0))
         END;
$function$;

REVOKE ALL ON FUNCTION public.aberto_parcela_em(numeric, numeric, numeric, numeric, date, date)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.atraso_clientes_em(p_data date, p_docs text[] DEFAULT NULL)
RETURNS TABLE (doc text, atraso integer, atrasado numeric)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  SELECT e.doc, max(e.atraso)::integer, sum(e.aberto)
  FROM (
    SELECT regexp_replace(COALESCE(b.documento, ''), '\D', '', 'g') AS doc,
           p_data - b.data_vencimento AS atraso,
           aberto_parcela_em(b.valor_original, b.valor_recebido, b.desconto,
                             b.valor_perda, b.data_de_recebimento, p_data) AS aberto
    FROM "BANCO_DADOS" b
    WHERE lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND b.data_vencimento IS NOT NULL
      AND b.data_vencimento <= p_data - 3
  ) e
  WHERE e.aberto > 0.01
    AND e.doc <> ''
    -- IN (unnest): vira hash; "= ANY(array)" comparava cada parcela com a
    -- lista inteira (1,5 s com ~600 clientes).
    AND (p_docs IS NULL OR e.doc IN (SELECT unnest(p_docs)))
  GROUP BY e.doc;
$function$;

CREATE OR REPLACE FUNCTION public.atraso_clientes_no_dia(p_docs text[], p_dias date[])
RETURNS TABLE (documento text, dia date, atraso integer, atrasado numeric)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  SELECT p.documento, p.dia,
         max((p.dia - 1) - b.data_vencimento)::integer,
         sum(aberto_parcela_em(b.valor_original, b.valor_recebido, b.desconto,
                               b.valor_perda, b.data_de_recebimento, p.dia - 1))
  FROM (SELECT DISTINCT u.documento, u.dia
        FROM unnest(p_docs, p_dias) AS u(documento, dia)) p
  JOIN "BANCO_DADOS" b ON b.documento = p.documento
  WHERE lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
    AND b.data_vencimento IS NOT NULL
    AND b.data_vencimento <= (p.dia - 1) - 3
    AND aberto_parcela_em(b.valor_original, b.valor_recebido, b.desconto,
                          b.valor_perda, b.data_de_recebimento, p.dia - 1) > 0.01
  GROUP BY p.documento, p.dia;
$function$;

COMMENT ON FUNCTION public.atraso_clientes_no_dia(text[], date[]) IS
  'Item 145: por (documento, dia), atraso mais antigo e saldo em atraso do cliente no fim do dia anterior (antes do pagamento do dia). Uso interno das RPCs do gestor (sem GRANT).';

REVOKE ALL ON FUNCTION public.atraso_clientes_no_dia(text[], date[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.faixa_parcela_no_dia(p_dia date, p_venc date)
RETURNS smallint
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  -- Mesma foto de atraso_clientes_no_dia: fim do dia anterior, 3+ dias.
  SELECT CASE WHEN p_venc IS NOT NULL AND (p_dia - 1) - p_venc >= 3
              THEN faixa_do_atraso((p_dia - 1) - p_venc)
              ELSE 6::smallint END;
$function$;

GRANT EXECUTE ON FUNCTION public.faixa_parcela_no_dia(date, date) TO authenticated;

-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.recebido_faixas_por_cobrador(p_de date, p_ate date)
RETURNS TABLE (cobrador_id uuid, faixa smallint, valor numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver o recebido por cobrador.';
  END IF;
  IF p_de IS NULL OR p_ate IS NULL OR p_de > p_ate THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;
  IF p_ate - p_de > 400 THEN
    RAISE EXCEPTION 'Período longo demais (máximo de 400 dias).';
  END IF;

  RETURN QUERY
  WITH pagamentos AS MATERIALIZED (
    SELECT s.collector_id AS cob, s.client_document AS doc, s.payment_date AS dia,
           s.payment_amount + COALESCE(s.juros_amount, 0) AS v,
           false AS acordo
    FROM sale_payments s
    WHERE s.payment_date BETWEEN p_de AND p_ate AND s.collector_id IS NOT NULL
    UNION ALL
    SELECT a.solicitado_por_id, a.documento, a.data_pagamento::date,
           LEAST(a.valor_aprovado, COALESCE(ba.valor_recebido, 0)), false
    FROM atribuicoes_pagamento a
    LEFT JOIN "BANCO_DADOS" ba ON ba.id_parcela = a.id_parcela
    WHERE a.decisao = 'aprovado' AND a.desfeita_em IS NULL
      AND LEAST(a.valor_aprovado, COALESCE(ba.valor_recebido, 0)) > 0
      AND a.data_pagamento::date BETWEEN p_de AND p_ate
      AND a.solicitado_por_id IS NOT NULL
    UNION ALL
    SELECT ap.collector_id, NULL, ap.data_pagamento, ap.valor_pago, true
    FROM acordo_pagamentos ap
    WHERE ap.data_pagamento BETWEEN p_de AND p_ate AND ap.collector_id IS NOT NULL
  ),
  pares AS MATERIALIZED (
    SELECT DISTINCT p.doc, p.dia FROM pagamentos p
    WHERE NOT p.acordo AND p.doc IS NOT NULL
  ),
  no_dia AS MATERIALIZED (
    SELECT n.documento, n.dia, n.atraso, n.atrasado
    FROM atraso_clientes_no_dia(
      ARRAY(SELECT pr.doc FROM pares pr ORDER BY pr.doc, pr.dia),
      ARRAY(SELECT pr.dia FROM pares pr ORDER BY pr.doc, pr.dia)
    ) n
  ),
  pag_cli AS (
    SELECT x.cob, x.fx, x.v, x.atrasado,
           sum(x.v) OVER (PARTITION BY x.doc, x.dia, x.fx) AS tot
    FROM (
      SELECT p.cob, p.doc, p.dia, COALESCE(nd.atrasado, 0) AS atrasado,
             (CASE WHEN p.acordo THEN 5
                   ELSE faixa_do_atraso(nd.atraso) END)::smallint AS fx,
             sum(p.v) AS v
      FROM pagamentos p
      LEFT JOIN no_dia nd ON nd.documento = p.doc AND nd.dia = p.dia AND NOT p.acordo
      GROUP BY 1, 2, 3, 4, 5
    ) x
  ),
  linhas AS (
    SELECT pc.cob, pc.fx,
           CASE WHEN pc.fx NOT BETWEEN 1 AND 4 OR pc.tot <= 0 THEN pc.v
                ELSE pc.v * LEAST(pc.tot, pc.atrasado) / pc.tot END AS v
    FROM pag_cli pc
    UNION ALL
    SELECT pc.cob, 6::smallint,
           pc.v - pc.v * LEAST(pc.tot, pc.atrasado) / pc.tot
    FROM pag_cli pc
    WHERE pc.fx BETWEEN 1 AND 4 AND pc.tot > 0 AND pc.tot > pc.atrasado
  )
  SELECT l.cob, l.fx, round(sum(l.v), 2)
  FROM linhas l
  GROUP BY l.cob, l.fx;
END;
$function$;

COMMENT ON FUNCTION public.recebido_faixas_por_cobrador(date, date) IS
  'Item 145: o que conta para cada cobrador no periodo (app com juros, pago na loja atribuido, acordo) por faixa de atraso do cliente NO DIA DO PAGAMENTO (atraso_clientes_no_dia; teto = saldo em atraso no dia). 5 = acordo, 6 = nao estava atrasado/excedente. So gestor.';

-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.recebido_loja_por_cobrador(date, date);

CREATE FUNCTION public.recebido_loja_por_cobrador(p_de date, p_ate date)
RETURNS TABLE (
  cobrador_id uuid,
  documento text,
  cliente text,
  lojas text,
  base_valor numeric,
  base_parcelas integer,
  base_em_dia numeric,
  ultima_baixa date,
  app_valor numeric,
  atribuido_valor numeric,
  base_janela numeric,
  app_janela numeric,
  base_f1 numeric,
  base_f2 numeric,
  base_f3 numeric,
  base_f4 numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver o recebido por cobrador.';
  END IF;
  IF p_de IS NULL OR p_ate IS NULL OR p_de > p_ate THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;
  IF p_ate - p_de > 400 THEN
    RAISE EXCEPTION 'Período longo demais (máximo de 400 dias).';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      b.id_parcela,
      b.documento AS doc,
      regexp_replace(b.documento, '\D', '', 'g') AS docn,
      b.cliente AS nome,
      b.nome_da_loja AS loja,
      b.data_vencimento AS venc,
      COALESCE(b.valor_recebido, 0) AS r,
      b.data_de_recebimento AS dr,
      CASE WHEN b.recebido_partes IS NOT NULL
            AND abs((SELECT sum((e.item->>'v')::numeric)
                     FROM jsonb_array_elements(b.recebido_partes) AS e(item))
                    - COALESCE(b.valor_recebido, 0)) <= 0.01
           THEN b.recebido_partes END AS partes
    FROM "BANCO_DADOS" b
    WHERE b.documento IS NOT NULL
      AND COALESCE(b.valor_recebido, 0) > 0
      AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND (b.data_de_recebimento BETWEEN p_de - 45 AND p_ate + 45
           OR b.recebido_partes IS NOT NULL)
  ),
  -- Cada entrada de dinheiro (dia, valor), na janela de +-45 dias.
  entradas AS (
    SELECT x.id_parcela, x.doc, x.docn, x.nome, x.loja, x.venc,
           ent.dia, ent.valor
    FROM base x
    CROSS JOIN LATERAL (
      SELECT x.dr AS dia, x.r AS valor WHERE x.partes IS NULL
      UNION ALL
      SELECT (e.item->>'d')::date, (e.item->>'v')::numeric
      FROM jsonb_array_elements(x.partes) AS e(item)
    ) ent
    WHERE ent.valor > 0 AND ent.dia BETWEEN p_de - 45 AND p_ate + 45
  ),
  -- Dono da carteira no inicio do dia, por (cliente, dia) distintos do periodo.
  pares AS (
    SELECT DISTINCT e.doc, e.dia FROM entradas e
    WHERE e.dia BETWEEN p_de AND p_ate
  ),
  donos AS (
    SELECT pr.doc, pr.dia,
           CASE
             WHEN ult.achou THEN ult.cobrador_novo_id
             WHEN prim.achou THEN prim.cobrador_anterior_id
             ELSE atual.user_id::text
           END AS dono
    FROM pares pr
    LEFT JOIN LATERAL (
      SELECT true AS achou, h.cobrador_novo_id
      FROM atribuicoes_historico h
      WHERE h.documento = pr.doc
        AND h.assigned_at < (pr.dia::timestamp AT TIME ZONE 'America/Sao_Paulo')
      ORDER BY h.assigned_at DESC, h.id DESC
      LIMIT 1
    ) ult ON true
    LEFT JOIN LATERAL (
      SELECT true AS achou, h.cobrador_anterior_id
      FROM atribuicoes_historico h
      WHERE h.documento = pr.doc
        AND h.assigned_at >= (pr.dia::timestamp AT TIME ZONE 'America/Sao_Paulo')
      ORDER BY h.assigned_at ASC, h.id ASC
      LIMIT 1
    ) prim ON ult.achou IS NULL
    LEFT JOIN LATERAL (
      SELECT b.user_id FROM "BANCO_DADOS" b
      WHERE b.documento = pr.doc AND b.user_id IS NOT NULL
      LIMIT 1
    ) atual ON ult.achou IS NULL AND prim.achou IS NULL
  ),
  base_cob AS (
    SELECT d.dono, e.docn,
           max(e.doc) AS doc, max(e.nome) AS nome,
           string_agg(DISTINCT e.loja, ', ') AS lojas,
           sum(e.valor) AS valor,
           count(DISTINCT e.id_parcela)::integer AS parcelas,
           COALESCE(sum(e.valor) FILTER (WHERE e.venc IS NULL OR e.venc >= e.dia), 0) AS em_dia,
           max(e.dia) AS ultima,
           -- 0008: baixa por faixa de atraso da PARCELA no dia do pagamento.
           COALESCE(sum(e.valor) FILTER (WHERE faixa_parcela_no_dia(e.dia, e.venc) = 1), 0) AS f1,
           COALESCE(sum(e.valor) FILTER (WHERE faixa_parcela_no_dia(e.dia, e.venc) = 2), 0) AS f2,
           COALESCE(sum(e.valor) FILTER (WHERE faixa_parcela_no_dia(e.dia, e.venc) = 3), 0) AS f3,
           COALESCE(sum(e.valor) FILTER (WHERE faixa_parcela_no_dia(e.dia, e.venc) = 4), 0) AS f4
    FROM entradas e
    JOIN donos d ON d.doc = e.doc AND d.dia = e.dia
    WHERE e.dia BETWEEN p_de AND p_ate
      AND d.dono IS NOT NULL
    GROUP BY 1, 2
  ),
  -- Registrado no app, por cliente (qualquer cobrador), na janela.
  app AS (
    SELECT regexp_replace(s.client_document, '\D', '', 'g') AS docn,
           s.payment_date AS dia, s.payment_amount AS valor
    FROM sale_payments s
    WHERE s.payment_date BETWEEN p_de - 45 AND p_ate + 45
      AND COALESCE(s.payment_method, '') !~* '^ajuste'
    UNION ALL
    SELECT regexp_replace(a.client_document, '\D', '', 'g'),
           ap.data_pagamento, ap.valor_pago
    FROM acordo_pagamentos ap
    JOIN acordo_parcelas p ON p.id = ap.acordo_parcela_id
    JOIN acordos a ON a.id = p.acordo_id
    WHERE ap.data_pagamento BETWEEN p_de - 45 AND p_ate + 45
  ),
  -- MATERIALIZED (migration 0006): a view calcula o valor vigente chamando
  -- valor_recebido_parcela_atribuida, que confere o gestor linha a linha;
  -- inline, o planner a reexecutava por cliente (574 x 272 chamadas, 17 s
  -- como gestor e statement timeout no app). Assim roda uma vez.
  atr AS MATERIALIZED (
    SELECT regexp_replace(v.documento, '\D', '', 'g') AS docn,
           v.data_pagamento AS dia, v.valor_vigente AS valor
    FROM atribuicoes_pagamento_vigentes v
    WHERE v.data_pagamento BETWEEN p_de - 45 AND p_ate + 45
  ),
  docs AS MATERIALIZED (SELECT DISTINCT bc.docn FROM base_cob bc),
  app_doc AS (
    SELECT a.docn,
           COALESCE(sum(a.valor) FILTER (WHERE a.dia BETWEEN p_de AND p_ate), 0) AS periodo,
           sum(a.valor) AS janela
    FROM app a JOIN docs USING (docn) GROUP BY 1
  ),
  atr_doc AS (
    SELECT t.docn,
           COALESCE(sum(t.valor) FILTER (WHERE t.dia BETWEEN p_de AND p_ate), 0) AS periodo,
           sum(t.valor) AS janela
    FROM atr t JOIN docs USING (docn) GROUP BY 1
  ),
  base_jan AS (
    SELECT e.docn, sum(e.valor) AS janela
    FROM entradas e JOIN docs USING (docn) GROUP BY 1
  )
  SELECT
    bc.dono::uuid,
    bc.doc,
    bc.nome,
    bc.lojas,
    round(bc.valor, 2),
    bc.parcelas,
    round(bc.em_dia, 2),
    bc.ultima,
    round(COALESCE(ad.periodo, 0), 2),
    round(COALESCE(td.periodo, 0), 2),
    round(COALESCE(bj.janela, 0), 2),
    round(COALESCE(ad.janela, 0) + COALESCE(td.janela, 0), 2),
    round(bc.f1, 2),
    round(bc.f2, 2),
    round(bc.f3, 2),
    round(bc.f4, 2)
  FROM base_cob bc
  LEFT JOIN app_doc ad ON ad.docn = bc.docn
  LEFT JOIN atr_doc td ON td.docn = bc.docn
  LEFT JOIN base_jan bj ON bj.docn = bc.docn
  -- user_id/cobrador_*_id sao text com uuid; ignora valor fora do formato.
  WHERE bc.dono ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
END;
$function$;

COMMENT ON FUNCTION public.recebido_loja_por_cobrador(date, date) IS
  'Item 145: por cobrador (dono da carteira no inicio do dia do pagamento) e cliente, o que o ERP baixou no periodo, o registrado no app (qualquer cobrador, pagamentos + acordo) e o pago na loja atribuido do mesmo cliente, os totais da janela de 45 dias e a baixa por faixa de atraso da parcela no dia do pagamento (faixa_parcela_no_dia). O "sem ele" e decidido no front (filters/origemRecebido). So gestor.';

GRANT EXECUTE ON FUNCTION public.recebido_loja_por_cobrador(date, date) TO authenticated;
