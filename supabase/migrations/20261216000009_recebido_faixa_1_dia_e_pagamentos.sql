-- Item 145 (16/12, pedido do usuario):
-- 1) Faixa de atraso desta tela a partir de 1 DIA de atraso (antes 3, o corte
--    da inadimplencia). So a tela "Origem do recebido" muda: as metas usam
--    atraso_clientes_em, que continua em 3 dias.
-- 2) Lista dos pagamentos que contam para o cobrador, um a um, com a faixa em
--    que cada um entrou -- o gestor confronta o cobrador ("estes clientes
--    nao estavam atrasados quando pagaram"). Caso real: R$ 11,5 mil de
--    credito de loja da Monalisa em nov/26, 85 clientes sem atraso.
--
-- recebido_pagamentos_faixa e a conta unica (pagamento a pagamento);
-- recebido_faixas_por_cobrador passa a so somar dela, entao total por faixa
-- e lista batem sempre. Corpos copiados da 0008 (aplicada hoje).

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
    -- 0009: a partir de 1 dia de atraso (antes 3).
    AND b.data_vencimento <= (p.dia - 1) - 1
    AND aberto_parcela_em(b.valor_original, b.valor_recebido, b.desconto,
                          b.valor_perda, b.data_de_recebimento, p.dia - 1) > 0.01
  GROUP BY p.documento, p.dia;
$function$;

COMMENT ON FUNCTION public.atraso_clientes_no_dia(text[], date[]) IS
  'Item 145: por (documento, dia), atraso mais antigo (1+ dia) e saldo em atraso do cliente no fim do dia anterior (antes do pagamento do dia). Uso interno das RPCs do gestor (sem GRANT).';

CREATE OR REPLACE FUNCTION public.faixa_parcela_no_dia(p_dia date, p_venc date)
RETURNS smallint
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  -- Mesma foto de atraso_clientes_no_dia: fim do dia anterior, 1+ dia (0009).
  SELECT CASE WHEN p_venc IS NOT NULL AND (p_dia - 1) - p_venc >= 1
              THEN faixa_do_atraso((p_dia - 1) - p_venc)
              ELSE 6::smallint END;
$function$;

-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.recebido_pagamentos_faixa(p_de date, p_ate date)
RETURNS TABLE (
  cobrador_id uuid,
  origem text,
  ref_id uuid,
  documento text,
  cliente text,
  loja text,
  dia date,
  valor numeric,
  faixa smallint,
  atraso integer,
  valor_faixa numeric,
  valor_alem numeric,
  vencimento date,
  aprovado_por_id uuid,
  aprovado_em timestamptz
)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  WITH pagamentos AS MATERIALIZED (
    SELECT s.id AS ref_id, s.collector_id AS cob, 'app'::text AS origem,
           s.client_document AS doc, s.client_name AS cliente, s.store_name AS loja,
           s.payment_date AS dia,
           s.payment_amount + COALESCE(s.juros_amount, 0) AS v,
           false AS acordo, NULL::date AS venc, NULL::uuid AS aprov,
           NULL::timestamptz AS aprov_em
    FROM sale_payments s
    WHERE s.payment_date BETWEEN p_de AND p_ate AND s.collector_id IS NOT NULL
    UNION ALL
    SELECT a.id, a.solicitado_por_id, 'loja_credito', a.documento, a.cliente,
           ba.nome_da_loja, a.data_pagamento::date,
           LEAST(a.valor_aprovado, COALESCE(ba.valor_recebido, 0)),
           false, ba.data_vencimento, a.decidido_por_id, a.decidido_em
    FROM atribuicoes_pagamento a
    LEFT JOIN "BANCO_DADOS" ba ON ba.id_parcela = a.id_parcela
    WHERE a.decisao = 'aprovado' AND a.desfeita_em IS NULL
      AND LEAST(a.valor_aprovado, COALESCE(ba.valor_recebido, 0)) > 0
      AND a.data_pagamento::date BETWEEN p_de AND p_ate
      AND a.solicitado_por_id IS NOT NULL
    UNION ALL
    SELECT ap.id, ap.collector_id, 'acordo', ac.client_document, ac.client_name,
           NULL, ap.data_pagamento, ap.valor_pago, true, apa.data_vencimento,
           NULL, NULL
    FROM acordo_pagamentos ap
    LEFT JOIN acordo_parcelas apa ON apa.id = ap.acordo_parcela_id
    LEFT JOIN acordos ac ON ac.id = apa.acordo_id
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
  x AS (
    SELECT p.*, nd.atraso AS atr, COALESCE(nd.atrasado, 0) AS atrasado,
           (CASE WHEN p.acordo THEN 5 ELSE faixa_do_atraso(nd.atraso) END)::smallint AS fx
    FROM pagamentos p
    LEFT JOIN no_dia nd ON nd.documento = p.doc AND nd.dia = p.dia AND NOT p.acordo
  ),
  y AS (
    -- Teto: o que o cliente pagou no dia (todos os cobradores) contra o
    -- saldo em atraso que ele tinha; acima disso vai para "nao estava
    -- atrasado", proporcional a cada pagamento.
    SELECT x.*, sum(x.v) OVER (PARTITION BY x.doc, x.dia, x.fx) AS tot FROM x
  )
  SELECT y.cob, y.origem, y.ref_id, y.doc, y.cliente, y.loja, y.dia, y.v, y.fx,
         y.atr,
         CASE WHEN y.fx NOT BETWEEN 1 AND 4 OR y.tot <= 0 THEN y.v
              ELSE y.v * LEAST(y.tot, y.atrasado) / y.tot END,
         CASE WHEN y.fx NOT BETWEEN 1 AND 4 OR y.tot <= 0 THEN 0
              ELSE y.v - y.v * LEAST(y.tot, y.atrasado) / y.tot END,
         y.venc, y.aprov, y.aprov_em
  FROM y;
$function$;

COMMENT ON FUNCTION public.recebido_pagamentos_faixa(date, date) IS
  'Item 145: pagamentos que contam para os cobradores no periodo (app com juros, credito de loja aprovado, acordo), cada um com a faixa de atraso do cliente no dia (1+ dia) e quanto passou do atraso (valor_alem, faixa 6). Conta unica da tela Origem do recebido. Uso interno (sem GRANT).';

REVOKE ALL ON FUNCTION public.recebido_pagamentos_faixa(date, date) FROM PUBLIC, anon, authenticated;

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
  SELECT r.cobrador_id, f.fx, round(sum(f.v), 2)
  FROM recebido_pagamentos_faixa(p_de, p_ate) r
  CROSS JOIN LATERAL (VALUES (r.faixa, r.valor_faixa), (6::smallint, r.valor_alem)) AS f(fx, v)
  GROUP BY r.cobrador_id, f.fx;
END;
$function$;

COMMENT ON FUNCTION public.recebido_faixas_por_cobrador(date, date) IS
  'Item 145: o que conta para cada cobrador no periodo por faixa de atraso do cliente no dia do pagamento (1+ dia), somado de recebido_pagamentos_faixa. 5 = acordo, 6 = nao estava atrasado/excedente. So gestor.';

-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.recebido_pagamentos_do_cobrador(
  p_cobrador uuid,
  p_de date,
  p_ate date
)
RETURNS TABLE (
  origem text,
  ref_id uuid,
  documento text,
  cliente text,
  loja text,
  dia date,
  valor numeric,
  faixa smallint,
  atraso integer,
  valor_faixa numeric,
  valor_alem numeric,
  vencimento date,
  aprovado_por text,
  aprovado_em timestamptz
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
  IF p_cobrador IS NULL OR p_de IS NULL OR p_ate IS NULL OR p_de > p_ate THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;
  IF p_ate - p_de > 400 THEN
    RAISE EXCEPTION 'Período longo demais (máximo de 400 dias).';
  END IF;

  RETURN QUERY
  SELECT r.origem, r.ref_id, r.documento, r.cliente, r.loja, r.dia,
         round(r.valor, 2), r.faixa, r.atraso,
         round(r.valor_faixa, 2), round(r.valor_alem, 2),
         r.vencimento, u.name, r.aprovado_em
  FROM recebido_pagamentos_faixa(p_de, p_ate) r
  LEFT JOIN users u ON u.id = r.aprovado_por_id
  WHERE r.cobrador_id = p_cobrador
  ORDER BY r.valor DESC, r.ref_id;
END;
$function$;

COMMENT ON FUNCTION public.recebido_pagamentos_do_cobrador(uuid, date, date) IS
  'Item 145: lista do que conta para um cobrador no periodo, pagamento a pagamento, com a faixa em que entrou (mesma conta de recebido_faixas_por_cobrador). So gestor.';

GRANT EXECUTE ON FUNCTION public.recebido_pagamentos_do_cobrador(uuid, date, date) TO authenticated;
