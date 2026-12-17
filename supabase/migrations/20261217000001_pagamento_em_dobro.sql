-- Item 145 / pagamento em dobro (17/12/2026).
-- Achado: a importacao unica do Cedrus (11/11) poe o pagamento do acordo em
-- sale_payments; depois disso cobradores lancaram o mesmo pagamento de novo
-- no app (mesmo cobrador ou outro). O ERP tem uma baixa so. 21 lancamentos
-- estornados em 17/12 (registrar_ajuste_recebimento, com motivo; sem mexer
-- na parcela, que segue o ERP).
--
-- 1) recebido_pagamentos_faixa: estorno leva os juros do original na
--    proporcao (antes o estorno de 105 + 2,57 de juros deixava 2,57 contando).
--    Corpo de producao (igual ao da 0011, conferido 17/12) + LEFT JOIN o.
-- 2) pagamentos_parecidos: o que ja existe para o cliente perto da data, de
--    valor parecido (app de qualquer cobrador, importado do Cedrus, baixa da
--    loja). A tela de pagamento avisa antes de gravar. So leitura.
-- 3) pagamentos_em_dobro_suspeitos: leitura do gestor (Conferencia de
--    recebimentos): pares de lancamentos do app parecidos em ate 15 dias
--    para o mesmo cliente quando o app tem mais lancado que a loja baixou na
--    janela (15 dias antes do primeiro a 15 depois do segundo).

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
           s.payment_amount + COALESCE(s.juros_amount, 0)
             -- 0012: estorno grava juros 0 (CHECK); aqui leva juros negativos
             -- na proporcao do valor estornado (mesma regra de
             -- filters/sales.ts jurosDosEstornos). Estorno total zera.
             + CASE WHEN o.id IS NOT NULL AND COALESCE(o.juros_amount, 0) > 0
                         AND o.payment_amount > 0
                    THEN sign(s.payment_amount)
                         * round(o.juros_amount
                                 * LEAST(1, abs(s.payment_amount) / o.payment_amount), 2)
                    ELSE 0 END AS v,
           -- 0010: so o principal entra no teto; juros de parcela atrasada
           -- e cobranca (antes caia em "alem do que devia").
           s.payment_amount AS vp,
           false AS acordo, NULL::date AS venc, NULL::uuid AS aprov,
           NULL::timestamptz AS aprov_em
    FROM sale_payments s
    LEFT JOIN sale_payments o ON o.id = s.estorno_de
    WHERE s.payment_date BETWEEN p_de AND p_ate AND s.collector_id IS NOT NULL
    UNION ALL
    SELECT a.id, a.solicitado_por_id, 'loja_credito', a.documento, a.cliente,
           ba.nome_da_loja, a.data_pagamento::date,
           LEAST(a.valor_aprovado, COALESCE(ba.valor_recebido, 0)),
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
           NULL, ap.data_pagamento, ap.valor_pago, ap.valor_pago, true, apa.data_vencimento,
           NULL, NULL
    FROM acordo_pagamentos ap
    LEFT JOIN acordo_parcelas apa ON apa.id = ap.acordo_parcela_id
    LEFT JOIN acordos ac ON ac.id = apa.acordo_id
    WHERE ap.data_pagamento BETWEEN p_de AND p_ate AND ap.collector_id IS NOT NULL
  ),
  pares AS MATERIALIZED (
    SELECT DISTINCT p.doc, p.dia FROM pagamentos p
    WHERE p.origem = 'app' AND p.doc IS NOT NULL
  ),
  no_dia AS MATERIALIZED (
    SELECT n.documento, n.dia, n.atraso, n.atrasado + n.encargo AS atrasado
    FROM atraso_clientes_no_dia(
      ARRAY(SELECT pr.doc FROM pares pr ORDER BY pr.doc, pr.dia),
      ARRAY(SELECT pr.dia FROM pares pr ORDER BY pr.doc, pr.dia)
    ) n
  ),
  venc_ap AS MATERIALIZED (
    -- Parcela mais antiga em aberto no fim do dia anterior (vencida ou nao).
    SELECT pr.doc, pr.dia,
           (SELECT min(b.data_vencimento)
            FROM "BANCO_DADOS" b
            WHERE b.documento = pr.doc
              AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
              AND b.data_vencimento IS NOT NULL
              AND aberto_parcela_em(b.valor_original, b.valor_recebido, b.desconto,
                                    b.valor_perda, b.data_de_recebimento, pr.dia - 1) > 0.01
           ) AS venc
    FROM pares pr
  ),
  sem_aberto AS MATERIALIZED (
    -- 0011: so os pares sem nenhuma parcela em aberto (poucos) -- filtrar
    -- antes evita procurar no ERP para todos os pagamentos.
    SELECT va.doc, va.dia,
           (SELECT sum(p.vp) FROM pagamentos p
            WHERE p.origem = 'app' AND p.doc = va.doc AND p.dia = va.dia) AS tot
    FROM venc_ap va
    WHERE va.venc IS NULL
  ),
  recente AS MATERIALIZED (
    -- 0011: cliente sem parcela em aberto no dia do lancamento, mas cujo ERP
    -- deu baixa numa parcela de mesmo valor ate 3 dias antes: o cobrador
    -- lancou com data depois da baixa da loja. Essa e a parcela paga.
    SELECT DISTINCT ON (t.doc, t.dia)
           t.doc, t.dia, b.data_vencimento AS venc, b.data_de_recebimento AS receb
    FROM sem_aberto t
    JOIN "BANCO_DADOS" b ON b.documento = t.doc
    WHERE lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND b.data_vencimento IS NOT NULL
      AND b.data_de_recebimento BETWEEN t.dia - 3 AND t.dia - 1
      AND (abs(COALESCE(b.valor_recebido, 0) - t.tot) <= 1
           OR abs(COALESCE(b.valor_original, 0) - t.tot) <= 1)
    ORDER BY t.doc, t.dia, b.data_de_recebimento DESC, b.data_vencimento
  ),
  x AS (
    -- 0010: credito de loja sabe a parcela paga -> faixa pela propria
    -- parcela no dia (como o "sem ele"); app pelo atraso do cliente no dia.
    SELECT p.ref_id, p.cob, p.origem, p.doc, p.cliente, p.loja, p.dia, p.v,
           p.vp, p.acordo, COALESCE(p.venc, va.venc, rc.venc) AS venc, p.aprov, p.aprov_em,
           CASE WHEN p.origem = 'loja_credito'
                THEN CASE WHEN p.venc IS NOT NULL AND p.dia - p.venc >= 1
                          THEN p.dia - p.venc END
                WHEN p.origem = 'app' AND rc.venc IS NOT NULL
                THEN CASE WHEN rc.receb - rc.venc >= 1 THEN rc.receb - rc.venc END
                WHEN p.origem = 'app' THEN nd.atraso END AS atr,
           -- 0011: parcela achada pela baixa do ERP cobre o valor todo.
           CASE WHEN rc.venc IS NOT NULL THEN p.vp
                ELSE COALESCE(nd.atrasado, 0) END AS atrasado,
           (CASE WHEN p.acordo THEN 5
                 WHEN p.origem = 'loja_credito' THEN faixa_parcela_no_dia(p.dia, p.venc)
                 WHEN rc.venc IS NOT NULL
                 THEN faixa_parcela_no_dia(rc.receb, rc.venc)
                 ELSE faixa_do_atraso(nd.atraso) END)::smallint AS fx
    FROM pagamentos p
    LEFT JOIN no_dia nd ON nd.documento = p.doc AND nd.dia = p.dia AND p.origem = 'app'
    LEFT JOIN venc_ap va ON va.doc = p.doc AND va.dia = p.dia AND p.origem = 'app'
    LEFT JOIN recente rc ON rc.doc = p.doc AND rc.dia = p.dia AND p.origem = 'app'
  ),
  y AS (
    -- Teto do app: o principal pago no dia (todos os cobradores) contra o
    -- saldo em atraso do cliente, descontado o que credito de loja ja
    -- quitou de parcela atrasada no mesmo dia; acima disso vai para "nao
    -- estava atrasado", proporcional a cada pagamento.
    SELECT x.*,
           sum(x.vp) FILTER (WHERE x.origem = 'app')
             OVER (PARTITION BY x.doc, x.dia) AS tot,
           GREATEST(
             max(x.atrasado) FILTER (WHERE x.origem = 'app') OVER (PARTITION BY x.doc, x.dia)
             - COALESCE(sum(x.v) FILTER (WHERE x.origem = 'loja_credito' AND x.fx BETWEEN 1 AND 4)
                          OVER (PARTITION BY x.doc, x.dia), 0),
             0) AS disp
    FROM x
  ),
  z AS (
    SELECT y.*,
           CASE WHEN y.origem = 'app' AND y.fx BETWEEN 1 AND 4 AND y.tot > 0
                THEN y.vp - y.vp * LEAST(y.tot, y.disp) / y.tot
                ELSE 0 END AS alem
    FROM y
  )
  SELECT z.cob, z.origem, z.ref_id, z.doc, z.cliente, z.loja, z.dia, z.v, z.fx,
         z.atr, z.v - z.alem, z.alem, z.venc, z.aprov, z.aprov_em
  FROM z;
$function$;


-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.pagamentos_parecidos(
  p_documento text,
  p_valor numeric,
  p_dia date
)
RETURNS TABLE (tipo text, dia date, valor numeric, quem text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT app_current_user_type()) IS NULL THEN
    RAISE EXCEPTION 'Entre no app para conferir o pagamento.';
  END IF;
  IF NULLIF(trim(p_documento), '') IS NULL OR COALESCE(p_valor, 0) < 0.01
     OR p_dia IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT 'app'::text, s.payment_date,
         round(s.payment_amount + COALESCE(s.juros_amount, 0), 2),
         CASE WHEN s.payment_method = 'Cedrus'
              THEN 'importado do Cedrus (' || COALESCE(s.collector_name, '') || ')'
              ELSE COALESCE(s.collector_name, '') END
  FROM sale_payments s
  WHERE s.client_document = p_documento
    AND s.payment_date BETWEEN p_dia - 15 AND p_dia + 15
    AND s.payment_amount > 0
    AND s.estorno_de IS NULL
    AND COALESCE(s.payment_method, '') !~* '^(ajuste|estorno)'
    AND NOT EXISTS (SELECT 1 FROM sale_payments e WHERE e.estorno_de = s.id)
    AND (abs(s.payment_amount - p_valor) <= 3
         OR abs(s.payment_amount + COALESCE(s.juros_amount, 0) - p_valor) <= 3)
  UNION ALL
  SELECT 'loja'::text, b.data_de_recebimento, round(b.valor_recebido, 2),
         COALESCE(b.nome_da_loja, '')
  FROM "BANCO_DADOS" b
  WHERE b.documento = p_documento
    AND b.data_de_recebimento BETWEEN p_dia - 15 AND p_dia
    AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
    AND abs(COALESCE(b.valor_recebido, 0) - p_valor) <= 3
  ORDER BY 2 DESC
  LIMIT 10;
END;
$function$;

COMMENT ON FUNCTION public.pagamentos_parecidos(text, numeric, date) IS
  'Pagamento em dobro (17/12): lancamentos do app (qualquer cobrador, inclui importado do Cedrus) e baixas da loja do mesmo cliente, valor ate R$ 3 de diferenca, perto da data. A tela de pagamento avisa antes de gravar. So leitura; qualquer usuario logado.';

GRANT EXECUTE ON FUNCTION public.pagamentos_parecidos(text, numeric, date) TO authenticated;

-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.pagamentos_em_dobro_suspeitos(p_de date, p_ate date)
RETURNS TABLE (
  documento text,
  cliente text,
  a_id uuid,
  a_dia date,
  a_valor numeric,
  a_quem text,
  a_cedrus boolean,
  b_id uuid,
  b_dia date,
  b_valor numeric,
  b_quem text,
  b_cedrus boolean,
  loja_janela numeric,
  app_janela numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver a conferência.';
  END IF;
  IF p_de IS NULL OR p_ate IS NULL OR p_de > p_ate THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;
  IF p_ate - p_de > 400 THEN
    RAISE EXCEPTION 'Período longo demais (máximo de 400 dias).';
  END IF;

  RETURN QUERY
  WITH s AS MATERIALIZED (
    SELECT sp.id, sp.client_document AS doc, sp.client_name AS nome,
           sp.payment_date AS dia, sp.payment_amount AS pa,
           sp.payment_amount + COALESCE(sp.juros_amount, 0) AS pt,
           COALESCE(sp.collector_name, '') AS quem,
           COALESCE(sp.payment_method, '') = 'Cedrus' AS cedrus
    FROM sale_payments sp
    WHERE sp.payment_date BETWEEN p_de - 30 AND p_ate + 15
      AND sp.payment_amount > 0
      AND sp.estorno_de IS NULL
      AND sp.client_document IS NOT NULL
      AND COALESCE(sp.payment_method, '') !~* '^(ajuste|estorno)'
      AND NOT EXISTS (SELECT 1 FROM sale_payments e WHERE e.estorno_de = sp.id)
  ),
  par AS (
    SELECT a.doc, b.nome, a.id AS aid, a.dia AS adia, a.pt AS av, a.quem AS aq,
           a.cedrus AS ac, b.id AS bid, b.dia AS bdia, b.pt AS bv, b.quem AS bq,
           b.cedrus AS bc
    FROM s a
    JOIN s b ON b.doc = a.doc
            AND (a.dia, a.id) < (b.dia, b.id)
            AND b.dia - a.dia <= 15
            AND b.dia BETWEEN p_de AND p_ate
            AND (abs(a.pa - b.pa) <= 3 OR abs(a.pt - b.pt) <= 3
                 OR abs(a.pa - b.pt) <= 3 OR abs(a.pt - b.pa) <= 3)
  ),
  -- Na janela do par (15 dias antes do primeiro a 15 depois do segundo,
  -- tempo de o dinheiro recebido pelo cobrador chegar a loja):
  -- quanto a loja baixou (principal) x quanto o app tem lancado (principal,
  -- sem estornados). Pagamento que quitou varias parcelas bate pela soma.
  com_janela AS (
    SELECT p.*,
           (SELECT COALESCE(sum(bd.valor_recebido), 0)
            FROM "BANCO_DADOS" bd
            WHERE bd.documento = p.doc
              AND bd.data_de_recebimento BETWEEN p.adia - 15 AND p.bdia + 15
              AND lower(trim(COALESCE(bd.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
           ) AS loja,
           (SELECT sum(x.pa) FROM s x
            WHERE x.doc = p.doc AND x.dia BETWEEN p.adia - 15 AND p.bdia + 15) AS app
    FROM par p
  )
  SELECT c.doc, c.nome, c.aid, c.adia, round(c.av, 2), c.aq, c.ac,
         c.bid, c.bdia, round(c.bv, 2), c.bq, c.bc,
         round(c.loja, 2), round(c.app, 2)
  FROM com_janela c
  WHERE c.app - c.loja > GREATEST(3, 0.05 * c.app)
  ORDER BY c.bdia DESC, c.doc, c.bid;
END;
$function$;

COMMENT ON FUNCTION public.pagamentos_em_dobro_suspeitos(date, date) IS
  'Pagamento em dobro (17/12): pares de lancamentos do app (inclui importado do Cedrus) do mesmo cliente, valor ate R$ 3 de diferenca, em ate 15 dias, com o segundo no periodo, quando o app tem mais lancado (principal) que a loja baixou na janela. Ignora estornados. So gestor.';

GRANT EXECUTE ON FUNCTION public.pagamentos_em_dobro_suspeitos(date, date) TO authenticated;
