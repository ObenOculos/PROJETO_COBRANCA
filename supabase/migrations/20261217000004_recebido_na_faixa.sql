-- Origem do recebido (17/12): "Recebido na faixa dele".
--
-- Pergunta do gestor: na faixa que o cobrador cobra (atraso X a Y, nas lojas
-- dele), quanto entrou de dinheiro no periodo -- de QUALQUER cliente, esteja
-- com ele, com outro cobrador ou sem cobrador.
--
-- Regras (decididas com o usuario em 17/12):
--  * Dinheiro = baixa do ERP, pela data de cada entrada (recebido_partes
--    quando a soma fecha com o valor_recebido; senao a data unica). E a
--    mesma regra do "Recebido" da empresa (filters/clientStatus
--    recebidoNoPeriodo) e das entradas de recebido_loja_por_cobrador. O que
--    o cobrador lanca no app tambem baixa no ERP: somar os dois duplicaria.
--  * Atraso = dias entre o vencimento da PARCELA e o dia da entrada (como
--    faixa_parcela_no_dia do "sem ele"). So atraso >= 1.
--  * Faixa: p_modo 'hoje' = faixas vigentes e ativas agora; 'dia' = a faixa
--    que valia no dia do pagamento ([vigente_desde, vigente_ate); versoes
--    criadas e trocadas no mesmo dia nao valem dia nenhum).
--  * Cobrador com varias faixas: a entrada conta uma vez para ele.
--  * Faixas de cobradores diferentes que se sobrepoem (so no historico): a
--    entrada conta para cada um; dividida_com diz com quem. A leitura e por
--    linha -- a soma das linhas nao e o total da empresa.
--  * com_ele / com_outro / sem_cobrador: dono da carteira no inicio do dia
--    (mesma regra de recebido_loja_por_cobrador).

CREATE OR REPLACE FUNCTION public.recebido_na_faixa_por_cobrador(
  p_de date,
  p_ate date,
  p_modo text DEFAULT 'hoje'
)
RETURNS TABLE(
  cobrador_id uuid,
  valor numeric,
  com_ele numeric,
  com_outro numeric,
  sem_cobrador numeric,
  clientes integer,
  faixas jsonb,
  dividida_com uuid[]
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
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
  IF p_modo IS NULL OR p_modo NOT IN ('hoje', 'dia') THEN
    RAISE EXCEPTION 'Modo inválido (use hoje ou dia).';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      b.id_parcela,
      b.documento AS doc,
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
      AND b.data_vencimento IS NOT NULL
      AND COALESCE(b.valor_recebido, 0) > 0
      AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND (b.data_de_recebimento BETWEEN p_de AND p_ate
           OR b.recebido_partes IS NOT NULL)
  ),
  entradas AS MATERIALIZED (
    -- chave = parcela + posicao da parte: identifica cada entrada (duas
    -- parcelas iguais pagas no mesmo dia continuam sendo duas).
    SELECT x.id_parcela::text || ':' || ent.n AS chave,
           x.doc, x.loja, ent.dia, ent.valor, (ent.dia - x.venc) AS atraso
    FROM base x
    CROSS JOIN LATERAL (
      SELECT x.dr AS dia, x.r AS valor, 0::bigint AS n WHERE x.partes IS NULL
      UNION ALL
      SELECT (e.item->>'d')::date, (e.item->>'v')::numeric, e.n
      FROM jsonb_array_elements(x.partes) WITH ORDINALITY AS e(item, n)
    ) ent
    WHERE ent.valor > 0
      AND ent.dia BETWEEN p_de AND p_ate
      AND ent.dia - x.venc >= 1
  ),
  faixas_validas AS MATERIALIZED (
    SELECT r.collector_id, r.min_dias, r.max_dias, r.lojas,
           r.vigente_desde, r.vigente_ate
    FROM collector_overdue_ranges r
    WHERE r.ativa
      AND CASE WHEN p_modo = 'hoje'
               THEN r.vigente_ate IS NULL
               ELSE r.vigente_ate IS NULL OR r.vigente_ate > r.vigente_desde
          END
      -- 'dia': so faixas que tocaram o periodo.
      AND (p_modo = 'hoje'
           OR (r.vigente_desde <= p_ate
               AND (r.vigente_ate IS NULL OR r.vigente_ate > p_de)))
  ),
  -- Entrada x cobrador cuja faixa a cobre (uma vez por cobrador).
  casou AS MATERIALIZED (
    SELECT DISTINCT e.chave, e.doc, e.dia, e.valor, f.collector_id AS cob
    FROM entradas e
    JOIN faixas_validas f
      ON e.atraso >= f.min_dias
     AND (f.max_dias IS NULL OR e.atraso <= f.max_dias)
     AND (f.lojas IS NULL OR e.loja = ANY (f.lojas))
     AND (p_modo = 'hoje'
          OR (f.vigente_desde <= e.dia
              AND (f.vigente_ate IS NULL OR f.vigente_ate > e.dia)))
  ),
  pares AS (
    SELECT DISTINCT c.doc, c.dia FROM casou c
  ),
  donos AS MATERIALIZED (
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
  por_cob AS (
    SELECT c.cob,
           sum(c.valor) AS v,
           COALESCE(sum(c.valor) FILTER (WHERE d.dono = c.cob::text), 0) AS ele,
           COALESCE(sum(c.valor) FILTER (WHERE d.dono IS NOT NULL AND d.dono <> c.cob::text), 0) AS outro,
           COALESCE(sum(c.valor) FILTER (WHERE d.dono IS NULL), 0) AS sem,
           count(DISTINCT c.doc)::integer AS n
    FROM casou c
    LEFT JOIN donos d ON d.doc = c.doc AND d.dia = c.dia
    GROUP BY c.cob
  ),
  divididas AS (
    SELECT a.cob, array_agg(DISTINCT b.cob) AS com
    FROM casou a
    JOIN casou b ON b.chave = a.chave AND b.cob <> a.cob
    GROUP BY a.cob
  ),
  -- Faixas do cobrador no periodo, para a tela resumir (atraso, lojas e,
  -- no modo 'dia', de quando a quando valeram dentro do periodo).
  txt AS (
    SELECT f.collector_id AS cob,
           jsonb_agg(jsonb_build_object(
             'min', f.min_dias,
             'max', f.max_dias,
             'lojas', to_jsonb(f.lojas),
             'de', CASE WHEN p_modo = 'dia' THEN GREATEST(f.vigente_desde, p_de) END,
             'ate', CASE WHEN p_modo = 'dia'
                         THEN LEAST(COALESCE(f.vigente_ate - 1, p_ate), p_ate) END
           ) ORDER BY f.min_dias, f.vigente_desde) AS t
    FROM faixas_validas f
    GROUP BY f.collector_id
  )
  SELECT t.cob,
         round(COALESCE(p.v, 0), 2),
         round(COALESCE(p.ele, 0), 2),
         round(COALESCE(p.outro, 0), 2),
         round(COALESCE(p.sem, 0), 2),
         COALESCE(p.n, 0),
         t.t,
         dv.com
  FROM txt t
  LEFT JOIN por_cob p ON p.cob = t.cob
  LEFT JOIN divididas dv ON dv.cob = t.cob;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.recebido_na_faixa_por_cobrador(date, date, text) TO authenticated;
