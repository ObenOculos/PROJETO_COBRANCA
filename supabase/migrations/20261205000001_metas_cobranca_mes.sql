-- Metas contra a inadimplencia, por cobrador e por mes (05/12, etapa 1).
--
-- Duas metas (proposta aprovada em 05/12; a meta de recebido continua):
--  1. Parcelas do mes: do que venceu no mes na carteira do cobrador, quanto
--     foi pago ate o fim do mes (ou ate hoje, no mes corrente).
--  2. Atrasados recuperados: quanto o cobrador recebeu, no mes, de clientes
--     que ja estavam atrasados (3+ dias) no inicio do mes.
-- A meta sugerida (taxa da equipe por faixa x saldo do cobrador) e calculada
-- no front (src/filters/metasCobranca.ts) a partir destas linhas.
--
-- Linhas devolvidas (collector_id NULL = equipe inteira):
--   faixa 0   base = devido das parcelas que venceram no mes (original -
--             desconto; perda conta como nao paga, como na inadimplencia)
--             valor = quanto delas foi pago ate o fim do mes / hoje
--   faixa 1-4 base = saldo em atraso no inicio do mes (vespera do dia 1),
--             por CLIENTE, na faixa do atraso mais antigo dele:
--             1 = 3-30 dias, 2 = 31-90, 3 = 91-365, 4 = mais de 1 ano
--             valor = recuperado no mes pelo cobrador desses clientes
--   faixa 5   valor = parcelas de acordo pagas no mes (sem base)
--   faixa 6   valor = recebido de cliente sem atraso no inicio do mes, ou o
--             que passou do saldo em atraso (parcela do mes, adiantado)
--
-- Regras:
--  * Pagamentos = sale_payments (app, Cedrus, estornos; com juros) +
--    atribuicoes_pagamento_vigentes (pago na loja) + acordo_pagamentos --
--    as mesmas fontes do "recebido" do card Minha meta. Estorno entra
--    negativo.
--  * Pagamento liga ao cliente pelo DOCUMENTO (so digitos), nunca pelo
--    numero da venda: o mesmo venda_n aparece em clientes diferentes
--    (3.691 vendas em 05/12).
--  * Recuperado de um cliente <= saldo em atraso dele no inicio do mes; o
--    resto vai para a faixa 6. Varios cobradores no mesmo cliente:
--    proporcional ao que cada um recebeu.
--  * Saldo numa data X (mesma regra de inadimplencia_calculo):
--    original - desconto se a baixa foi depois de X; senao
--    original - recebido - desconto. Pagamento parcial conta pela data da
--    ultima baixa (limite conhecido de BANCO_DADOS).
--  * Dono da carteira = BANCO_DADOS.user_id de HOJE (nao ha historico de
--    dono por mes).
--  * Cancelado/agrupado/renegociado fora (isForaDaCobranca).
--
-- Permissao: gestor ve todos (p_collector nulo) ou um; os demais so os
-- proprios numeros + a linha da equipe (agregada, para a meta sugerida).

CREATE OR REPLACE FUNCTION public.metas_cobranca_mes(
  p_mes date,
  p_collector uuid DEFAULT NULL
)
RETURNS TABLE (
  collector_id uuid,
  faixa smallint,
  base numeric,
  valor numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '30s'
AS $$
DECLARE
  v_inicio date := date_trunc('month', p_mes)::date;
  v_fim date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
  v_s date := date_trunc('month', p_mes)::date - 1;
  v_d date := LEAST((date_trunc('month', p_mes) + interval '1 month - 1 day')::date, current_date);
  v_eu uuid := (SELECT app_current_user_id());
  v_alvo uuid;
BEGIN
  IF p_mes IS NULL THEN
    RAISE EXCEPTION 'Informe o mês.';
  END IF;

  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    IF v_eu IS NULL
       OR (p_collector IS NOT NULL AND p_collector IS DISTINCT FROM v_eu) THEN
      RAISE EXCEPTION 'Sem permissão para ver as metas de outro cobrador.';
    END IF;
    v_alvo := v_eu;
  ELSE
    v_alvo := p_collector;
  END IF;

  RETURN QUERY
  WITH bd AS (
    SELECT b.user_id, b.data_vencimento AS dv, b.data_de_recebimento AS dr,
           regexp_replace(COALESCE(b.documento, ''), '\D', '', 'g') AS doc,
           COALESCE(b.valor_original, 0) AS vo,
           COALESCE(b.valor_recebido, 0) AS vr,
           COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0) AS de
    FROM "BANCO_DADOS" b
    WHERE lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND b.data_vencimento IS NOT NULL
  ),
  em_s AS (
    SELECT bd.user_id, bd.doc, v_s - bd.dv AS atraso,
           CASE WHEN bd.dr IS NULL OR bd.dr <= v_s
                THEN GREATEST(bd.vo - bd.vr - bd.de, 0)
                ELSE bd.vo - bd.de END AS aberto
    FROM bd
    WHERE bd.dv <= v_s - 3
  ),
  cliente_faixa AS (
    SELECT e.doc, max(e.atraso) AS atraso, sum(e.aberto) AS atrasado
    FROM em_s e
    WHERE e.aberto > 0.01 AND e.doc <> ''
    GROUP BY e.doc
  ),
  pagamentos AS (
    SELECT s.collector_id AS cob,
           regexp_replace(COALESCE(s.client_document, ''), '\D', '', 'g') AS doc,
           s.payment_amount + COALESCE(s.juros_amount, 0) AS v,
           false AS acordo
    FROM sale_payments s
    WHERE s.payment_date BETWEEN v_inicio AND v_fim AND s.collector_id IS NOT NULL
    UNION ALL
    SELECT a.solicitado_por_id,
           regexp_replace(COALESCE(a.documento, ''), '\D', '', 'g'),
           a.valor_vigente, false
    FROM atribuicoes_pagamento_vigentes a
    WHERE a.data_pagamento::date BETWEEN v_inicio AND v_fim AND a.solicitado_por_id IS NOT NULL
    UNION ALL
    SELECT ap.collector_id, '', ap.valor_pago, true
    FROM acordo_pagamentos ap
    WHERE ap.data_pagamento BETWEEN v_inicio AND v_fim AND ap.collector_id IS NOT NULL
  ),
  pag_cli AS (
    SELECT x.cob, x.fx, x.v, x.atrasado,
           sum(x.v) OVER (PARTITION BY x.doc, x.fx) AS tot
    FROM (
      SELECT p.cob, p.doc, COALESCE(cf.atrasado, 0) AS atrasado,
             (CASE WHEN p.acordo THEN 5 WHEN cf.doc IS NULL THEN 6
                   WHEN cf.atraso <= 30 THEN 1 WHEN cf.atraso <= 90 THEN 2
                   WHEN cf.atraso <= 365 THEN 3 ELSE 4 END)::smallint AS fx,
             sum(p.v) AS v
      FROM pagamentos p
      LEFT JOIN cliente_faixa cf ON cf.doc = p.doc AND p.doc <> '' AND NOT p.acordo
      GROUP BY 1, 2, 3, 4
    ) x
  ),
  linhas AS (
    SELECT bd.user_id AS cob, 0::smallint AS fx,
           bd.vo - bd.de AS b,
           (bd.vo - bd.de) - CASE WHEN bd.dr IS NULL OR bd.dr <= v_d
                                  THEN GREATEST(bd.vo - bd.vr - bd.de, 0)
                                  ELSE bd.vo - bd.de END AS v
    FROM bd
    WHERE bd.user_id IS NOT NULL AND bd.dv BETWEEN v_inicio AND v_d
    UNION ALL
    SELECT e.user_id,
           (CASE WHEN COALESCE(cf.atraso, e.atraso) <= 30 THEN 1
                 WHEN COALESCE(cf.atraso, e.atraso) <= 90 THEN 2
                 WHEN COALESCE(cf.atraso, e.atraso) <= 365 THEN 3
                 ELSE 4 END)::smallint,
           e.aberto, 0
    FROM em_s e
    LEFT JOIN cliente_faixa cf ON cf.doc = e.doc AND e.doc <> ''
    WHERE e.user_id IS NOT NULL AND e.aberto > 0.01
    UNION ALL
    -- Pagamento de cliente atrasado: recupera ate o saldo em atraso que ele
    -- tinha no inicio do mes; o que passar disso (parcela do mes, adiantado)
    -- vai para a faixa 6. Varios cobradores no mesmo cliente: proporcional.
    SELECT pc.cob, pc.fx, 0,
           CASE WHEN pc.fx NOT BETWEEN 1 AND 4 OR pc.tot <= 0 THEN pc.v
                ELSE pc.v * LEAST(pc.tot, pc.atrasado) / pc.tot END
    FROM pag_cli pc
    UNION ALL
    SELECT pc.cob, 6::smallint, 0,
           pc.v - pc.v * LEAST(pc.tot, pc.atrasado) / pc.tot
    FROM pag_cli pc
    WHERE pc.fx BETWEEN 1 AND 4 AND pc.tot > 0 AND pc.tot > pc.atrasado
  )
  SELECT l.cob, l.fx, sum(l.b)::numeric, sum(l.v)::numeric
  FROM linhas l
  WHERE v_alvo IS NULL OR l.cob = v_alvo
  GROUP BY l.cob, l.fx
  UNION ALL
  SELECT NULL::uuid, l.fx, sum(l.b)::numeric, sum(l.v)::numeric
  FROM linhas l
  GROUP BY l.fx;
END;
$$;

COMMENT ON FUNCTION public.metas_cobranca_mes(date, uuid) IS
  'Metas contra a inadimplencia por cobrador no mes: parcelas do mes (faixa 0) e atrasados recuperados por faixa de atraso (1-4), mais acordo (5) e demais recebimentos (6). collector_id NULL = equipe. Ver src/filters/metasCobranca.ts.';

GRANT EXECUTE ON FUNCTION public.metas_cobranca_mes(date, uuid) TO authenticated;
