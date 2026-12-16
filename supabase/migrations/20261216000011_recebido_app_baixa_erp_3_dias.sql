-- Item 145 (16/12): pagamento do app lancado depois da baixa da loja.
-- Caso real: parcela de 05/11 baixada no ERP em 09/11; o cobrador lancou no
-- app em 10/11 -> no dia do lancamento nao havia parcela em aberto e saia
-- "nao estava atrasado". Regra (aprovada pelo usuario): sem parcela em
-- aberto, vale a parcela de mesmo valor (R$ 1 de folga) que o ERP baixou
-- ate 3 dias antes do lancamento; atraso = baixa - vencimento.
-- Corpo de producao (igual ao da 0010, conferido) com o CTE "recente".
-- recebido_faixas_por_cobrador soma desta funcao, entao o painel acompanha.
-- Permissoes nao mudam (CREATE OR REPLACE mantem o REVOKE da 0009).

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
           -- 0010: so o principal entra no teto; juros de parcela atrasada
           -- e cobranca (antes caia em "alem do que devia").
           s.payment_amount AS vp,
           false AS acordo, NULL::date AS venc, NULL::uuid AS aprov,
           NULL::timestamptz AS aprov_em
    FROM sale_payments s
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
