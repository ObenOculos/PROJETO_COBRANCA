-- Item 145 (16/12): correcao da lista de pagamentos, achada pelo usuario no
-- modal (filtro "Nao estava atrasado" mostrava cliente atrasado):
-- 1) Juros de parcela atrasada caia em "alem do que devia" (o teto comparava
--    principal + juros com o saldo em atraso, que nao tem juros). Agora so o
--    principal entra no teto; o juros fica na faixa do atraso.
-- 2) Credito de loja (atribuicao) e classificado pela PROPRIA parcela no dia
--    do pagamento (sabemos qual foi), nao rateado pelo atraso do cliente:
--    duas parcelas no mesmo dia, uma vencida e outra a vencer, saiam metade
--    cobranca e metade "alem". O que ele quitou de parcela atrasada desconta
--    do saldo em atraso disponivel para o app no mesmo dia.
-- 3) O app cobra multa e juros DENTRO do valor (parcela de R$ 130 com 3 dias
--    = R$ 132,76), e o saldo em atraso nao tinha encargo: a diferenca caia em
--    "alem do que devia". atraso_clientes_no_dia passa a devolver tambem o
--    encargo do dia (mesma regra de filters/encargos.ts encargoParcela: multa
--    % + juros % ao dia do ERP, so Ciclone/SSOtica, Ciclone com juros/dia > 1
--    e cadastro errado). Parcela sem encargo no ERP usa o padrao do gestor
--    (acordo_configuracao_padrao: multa % + juros % a.m. pro rata, como
--    config/encargos.ts encargosPorAtraso) -- 2/3 das parcelas nao trazem
--    multa/juros do ERP e o app cobrou 2% + juros delas. Teto = atraso +
--    encargo.
-- 4) Pagamento do app passa a trazer o vencimento da parcela mais antiga em
--    aberto do cliente no dia (a que o app abate primeiro): com cliente em
--    dia, mostra quantos dias antes de vencer ele pagou (pedido do usuario:
--    cobrador interno so deveria receber atrasado).
-- 5) Atraso = dia do pagamento - vencimento, a partir de 1 dia (pagar no dia
--    seguinte ao vencimento e atraso; no proprio dia, nao). Antes a foto do
--    fim do dia anterior so contava atraso a partir do 2o dia -- caso real:
--    parcela de 20/11 paga em 21/11 saia "nao estava atrasado". O saldo
--    continua o do fim do dia anterior (o pagamento do dia nao baixou).
-- Total recebido nao muda; recebido_faixas_por_cobrador e a lista seguem a
-- mesma conta (trocadas atraso_clientes_no_dia e recebido_pagamentos_faixa).
-- Corpos copiados da 0009.

CREATE OR REPLACE FUNCTION public.faixa_parcela_no_dia(p_dia date, p_venc date)
RETURNS smallint
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  -- 0010: atraso = dia do pagamento - vencimento, a partir de 1 dia.
  SELECT CASE WHEN p_venc IS NOT NULL AND p_dia - p_venc >= 1
              THEN faixa_do_atraso(p_dia - p_venc)
              ELSE 6::smallint END;
$function$;

DROP FUNCTION IF EXISTS public.atraso_clientes_no_dia(text[], date[]);

CREATE FUNCTION public.atraso_clientes_no_dia(p_docs text[], p_dias date[])
RETURNS TABLE (documento text, dia date, atraso integer, atrasado numeric, encargo numeric)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  SELECT e.documento, e.dia, max(e.atr)::integer, sum(e.aberto),
         sum(CASE
               -- Encargo do ERP: regra de filters/encargos.ts (encargoParcela).
               WHEN (e.ciclone OR COALESCE(e.origem, '') = '')
                    AND (e.pm > 0 OR e.pj > 0)
                    AND NOT (e.ciclone AND e.pj > 1)
               THEN round(e.aberto * e.pm / 100, 2)
                    + CASE WHEN e.ciclone
                           THEN round(e.aberto * e.pj * e.dias / 100, 2)
                           ELSE round(round(e.aberto * e.pj / 100, 2) * e.dias, 2) END
               -- Sem encargo no ERP: padrao do gestor (config/encargos.ts).
               ELSE round(e.aberto * COALESCE(cfg.multa, 0) / 100, 2)
                    + round(e.aberto * COALESCE(cfg.juros_am, 0) / 100 * e.dias / 30, 2)
             END)
  FROM (
    SELECT p.documento, p.dia,
           p.dia - b.data_vencimento AS atr,
           p.dia - b.data_vencimento AS dias,
           trim(COALESCE(b.nome_da_loja, '')) = 'Focco Brasil' AS ciclone,
           b.origem,
           COALESCE(b.multa, 0) AS pm,
           COALESCE(b.juros_por_dia, 0) AS pj,
           aberto_parcela_em(b.valor_original, b.valor_recebido, b.desconto,
                             b.valor_perda, b.data_de_recebimento, p.dia - 1) AS aberto
    FROM (SELECT DISTINCT u.documento, u.dia
          FROM unnest(p_docs, p_dias) AS u(documento, dia)) p
    JOIN "BANCO_DADOS" b ON b.documento = p.documento
    WHERE lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND b.data_vencimento IS NOT NULL
      AND b.data_vencimento <= p.dia - 1
  ) e
  LEFT JOIN LATERAL (
    SELECT c.multa_percentual AS multa, c.juros_percentual_am AS juros_am
    FROM acordo_configuracao_padrao c
    ORDER BY c.created_at DESC
    LIMIT 1
  ) cfg ON true
  WHERE e.aberto > 0.01
  GROUP BY e.documento, e.dia;
$function$;

COMMENT ON FUNCTION public.atraso_clientes_no_dia(text[], date[]) IS
  'Item 145: por (documento, dia), atraso mais antigo no dia do pagamento (1+ dia), saldo em atraso no fim do dia anterior e encargo (multa + juros, regra de filters/encargos.ts). Uso interno das RPCs do gestor (sem GRANT).';

REVOKE ALL ON FUNCTION public.atraso_clientes_no_dia(text[], date[]) FROM PUBLIC, anon, authenticated;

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
  x AS (
    -- 0010: credito de loja sabe a parcela paga -> faixa pela propria
    -- parcela no dia (como o "sem ele"); app pelo atraso do cliente no dia.
    SELECT p.ref_id, p.cob, p.origem, p.doc, p.cliente, p.loja, p.dia, p.v,
           p.vp, p.acordo, COALESCE(p.venc, va.venc) AS venc, p.aprov, p.aprov_em,
           CASE WHEN p.origem = 'loja_credito'
                THEN CASE WHEN p.venc IS NOT NULL AND p.dia - p.venc >= 1
                          THEN p.dia - p.venc END
                WHEN p.origem = 'app' THEN nd.atraso END AS atr,
           COALESCE(nd.atrasado, 0) AS atrasado,
           (CASE WHEN p.acordo THEN 5
                 WHEN p.origem = 'loja_credito' THEN faixa_parcela_no_dia(p.dia, p.venc)
                 ELSE faixa_do_atraso(nd.atraso) END)::smallint AS fx
    FROM pagamentos p
    LEFT JOIN no_dia nd ON nd.documento = p.doc AND nd.dia = p.dia AND p.origem = 'app'
    LEFT JOIN venc_ap va ON va.doc = p.doc AND va.dia = p.dia AND p.origem = 'app'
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

