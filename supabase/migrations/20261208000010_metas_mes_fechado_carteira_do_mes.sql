-- ============================================================================
-- metas_cobranca_mes (Resumo > Por cobrador do gestor): mês fechado deixa de
-- mudar quando a carteira muda (08/12/2026, mesma correção do Meu desempenho
-- na 20261208000009).
--
-- Corpo copiado de PRODUÇÃO (pg_get_functiondef, 08/12). Mudanças:
--  1. Dono da carteira = o do FIM do período (último dia do mês, ou hoje no
--     mês corrente) pelo atribuicoes_historico, não BANCO_DADOS.user_id de
--     hoje. Antes, cliente que saía da carteira levava a base e o pago do mês
--     junto. Período que termina antes do início do histórico (18/05/2026)
--     segue com o dono de hoje, como antes.
--  2. "Pago na loja" lido de atribuicoes_pagamento + BANCO_DADOS (como a view
--     atribuicoes_pagamento_vigentes calcula), não da view: desde a
--     20261208000008 a view só devolve o valor ao gestor ou a quem solicitou,
--     e a linha da equipe (collector_id NULL) ficaria incompleta se um
--     cobrador chamasse esta função.
-- Resto igual (faixas, regras de saldo, permissões).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.metas_cobranca_mes(p_mes date, p_collector uuid DEFAULT NULL::uuid)
 RETURNS TABLE(collector_id uuid, faixa smallint, base numeric, valor numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '30s'
AS $function$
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
  WITH dono AS (
    -- Dono de cada cliente no fim do periodo (v_d), pelo historico.
    SELECT DISTINCT ON (h.documento) h.documento,
           NULLIF(h.cobrador_novo_id, '')::uuid AS cob
    FROM atribuicoes_historico h
    WHERE h.assigned_at < ((v_d + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')
    ORDER BY h.documento, h.assigned_at DESC, h.id DESC
  ),
  bd AS (
    SELECT CASE WHEN v_d < DATE '2026-05-18' THEN b.user_id ELSE dn.cob END AS user_id,
           b.data_vencimento AS dv, b.data_de_recebimento AS dr,
           regexp_replace(COALESCE(b.documento, ''), '\D', '', 'g') AS doc,
           COALESCE(b.valor_original, 0) AS vo,
           COALESCE(b.valor_recebido, 0) AS vr,
           COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0) AS de
    FROM "BANCO_DADOS" b
    LEFT JOIN dono dn ON dn.documento = b.documento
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
           LEAST(a.valor_aprovado, COALESCE(ba.valor_recebido, 0)), false
    FROM atribuicoes_pagamento a
    LEFT JOIN "BANCO_DADOS" ba ON ba.id_parcela = a.id_parcela
    WHERE a.decisao = 'aprovado' AND a.desfeita_em IS NULL
      AND LEAST(a.valor_aprovado, COALESCE(ba.valor_recebido, 0)) > 0
      AND a.data_pagamento::date BETWEEN v_inicio AND v_fim AND a.solicitado_por_id IS NOT NULL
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
$function$;
