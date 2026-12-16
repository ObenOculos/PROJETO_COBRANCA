-- Item 145, etapa 1: "De onde veio o recebido" por cobrador (Painel Geral >
-- Por cobrador). Para cada cobrador: o que ele recebeu pelo app, o pago na
-- loja atribuido a ele pelo gestor e o que a loja recebeu SEM ele.
--
-- Esta funcao entrega so a terceira parte, por cliente: o que o ERP baixou
-- no periodo de clientes que eram da carteira do cobrador NO INICIO DO DIA do
-- pagamento, ao lado do que foi registrado no app (qualquer cobrador:
-- pagamentos + parcelas de acordo) e do pago na loja atribuido, do mesmo
-- cliente. O front decide o "sem ele" (filters/origemRecebido.ts), na mesma
-- regra da Conferencia (tolerancia de R$ 1 e janela de 45 dias = "so data").
--
-- Por que nao reaproveitar o que existe:
-- * O card Desempenho olhava a carteira de HOJE: quem quitou na loja sai da
--   carteira (motivo 'quitado') e sumia da conta -- em nov/2026, 244 dos 267
--   clientes que quitaram ja estavam sem cobrador.
-- * cobrador_na_data_em_lote (20261030000002) usa o evento do proprio dia
--   (assigned_at::date <= data): a remocao por quitacao, que o sync grava
--   depois da baixa, apagava o dono. E quando o ultimo evento e uma remocao
--   (cobrador_novo_id NULL) caia no dono atual. Fica como esta (usada pelo
--   ranking); aqui o dono e o do INICIO do dia (evento antes de 00:00 de
--   Brasilia), e remocao = sem dono.
-- * A comparacao e por cliente e valor, nao por parcela: sale_payments.
--   distribution_details esta vazio em todos os pagamentos e o
--   recebimentos_historico so liga 271 de 414 pagamentos de nov/2026.
--
-- Recebido no periodo: mesma regra de contas_receber_periodo (item 140) --
-- as entradas de recebido_partes quando a soma fecha com o recebido, senao a
-- data unica; parcela cancelada/agrupada/renegociada fica fora.
--
-- So leitura. Gestor apenas (guard IS DISTINCT FROM, ver CLAUDE.md).

CREATE OR REPLACE FUNCTION public.recebido_loja_por_cobrador(p_de date, p_ate date)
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
  app_janela numeric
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
           max(e.dia) AS ultima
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
  atr AS (
    SELECT regexp_replace(v.documento, '\D', '', 'g') AS docn,
           v.data_pagamento AS dia, v.valor_vigente AS valor
    FROM atribuicoes_pagamento_vigentes v
    WHERE v.data_pagamento BETWEEN p_de - 45 AND p_ate + 45
  ),
  docs AS (SELECT DISTINCT bc.docn FROM base_cob bc),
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
    round(COALESCE(ad.janela, 0) + COALESCE(td.janela, 0), 2)
  FROM base_cob bc
  LEFT JOIN app_doc ad ON ad.docn = bc.docn
  LEFT JOIN atr_doc td ON td.docn = bc.docn
  LEFT JOIN base_jan bj ON bj.docn = bc.docn
  -- user_id/cobrador_*_id sao text com uuid; ignora valor fora do formato.
  WHERE bc.dono ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
END;
$function$;

COMMENT ON FUNCTION public.recebido_loja_por_cobrador(date, date) IS
  'Item 145: por cobrador (dono da carteira no inicio do dia do pagamento) e cliente, o que o ERP baixou no periodo, o registrado no app (qualquer cobrador, pagamentos + acordo) e o pago na loja atribuido do mesmo cliente, mais os totais da janela de 45 dias. O "sem ele" e decidido no front (filters/origemRecebido). So gestor.';

GRANT EXECUTE ON FUNCTION public.recebido_loja_por_cobrador(date, date) TO authenticated;
