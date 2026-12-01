-- Item 102 / item 98 etapa 3 (2026-12-01): baixa como PERDA no CAIXA GERAL
-- do Ciclone conta como NAO PAGA na inadimplencia.
--
-- O sync grava a perda dentro de BANCO_DADOS.desconto e marca a parte em
-- valor_perda (migration 20261130000006). As contas da inadimplencia usam
-- "desconto - valor_perda": a perda fica em aberto para sempre (nunca entrou
-- dinheiro). Saldo em aberto da carteira (Vencido x A vencer) NAO muda: o
-- titulo saiu da cobranca no ERP.
--
-- Corpos copiados de producao (pg_get_functiondef, 01/12); unica mudanca e a
-- expressao do desconto. Mesma regra em src/filters/inadimplencia.ts.
--
-- Historico guardado (inadimplencia_retrato) e corrigido somando a perda de
-- cada titulo na linha da sua loja x cobrador (chaves conferidas: todas
-- existem). Quando a linha foi gravada:
--   * ate 30/11 (antes do sync das 19h30 de 30/11), a perda estava em
--     valor_recebido: so contava como paga a partir da data da baixa;
--   * de 01/12 em diante, ja estava no desconto: contava como paga sempre.
-- Recuperacao do mes cai onde a baixa por perda caiu dentro do mes (a perda
-- tinha contado como recuperada).

CREATE OR REPLACE FUNCTION public.inadimplencia_calculo(p_cortes date[], p_lojas text[] DEFAULT NULL::text[])
 RETURNS TABLE(dia date, nome_da_loja text, cobrador_id uuid, venceu numeric, nao_pago numeric, atraso_3_30 numeric, atraso_31_60 numeric, atraso_61_90 numeric, atraso_91_180 numeric, atraso_181_365 numeric, atraso_365_mais numeric, atraso_inicio_mes numeric, recuperado_mes numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  -- Regras (iguais a src/filters/inadimplencia.ts; ver 20261125000002):
  --   desconto = desconto - valor_perda (item 102: perda e NAO pago);
  --   aberto em D = original - desconto se ainda nao recebido em D,
  --                 original - recebido - desconto se recebido ate D;
  --   inadimplencia = vencimento entre D-365 e D-3; faixas = todo atraso;
  --   recuperacao = saldo em atraso no dia anterior ao inicio do mes (S)
  --   que baixou ate D. Fora da cobranca nao entra. Todos os titulos.
  WITH cortes AS (
    SELECT DISTINCT c AS d, (date_trunc('month', c)::date - 1) AS s
    FROM unnest(p_cortes) AS c
    WHERE c IS NOT NULL
  ),
  limite AS (
    SELECT MIN(s) AS s_min, MAX(d) AS d_max FROM cortes
  ),
  base AS (
    SELECT
      b.nome_da_loja AS loja,
      b.user_id AS cob,
      b.data_vencimento AS v,
      COALESCE(b.valor_original, 0) AS o,
      COALESCE(b.valor_original, 0) - (COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0)) AS cheio,
      GREATEST(COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0)
               - (COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0)), 0) AS resto,
      b.data_de_recebimento AS p
    FROM "BANCO_DADOS" b, limite l
    WHERE b.data_vencimento IS NOT NULL
      AND b.data_vencimento <= l.d_max - 3
      AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND (p_lojas IS NULL OR b.nome_da_loja = ANY (p_lojas))
      -- Pago antes do primeiro corte so importa para o "venceu" da janela
      -- -- a menos que ainda tenha saldo (pago parcial): ai entra no atraso
      -- do inicio do mes e na faixa "mais de 1 ano" (26/11, item 95).
      AND (b.data_de_recebimento IS NULL
           OR b.data_de_recebimento > l.s_min
           OR b.data_vencimento >= l.s_min - 366
           OR COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0)
              - (COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0)) > 0)
  ),
  em AS (
    SELECT
      c.d, c.s, x.loja, x.cob, x.v, x.o,
      CASE WHEN x.p IS NULL OR x.p <= c.d THEN x.resto ELSE x.cheio END AS aberto_d,
      CASE WHEN x.p IS NULL OR x.p <= c.s THEN x.resto ELSE x.cheio END AS aberto_s
    FROM cortes c
    CROSS JOIN base x
    WHERE x.v <= c.d - 3
  )
  SELECT
    e.d AS dia,
    e.loja AS nome_da_loja,
    e.cob AS cobrador_id,
    COALESCE(SUM(e.o) FILTER (WHERE e.v BETWEEN e.d - 365 AND e.d - 3), 0) AS venceu,
    COALESCE(SUM(e.aberto_d) FILTER (WHERE e.v BETWEEN e.d - 365 AND e.d - 3), 0) AS nao_pago,
    COALESCE(SUM(e.aberto_d) FILTER (WHERE e.v BETWEEN e.d - 30 AND e.d - 3), 0) AS atraso_3_30,
    COALESCE(SUM(e.aberto_d) FILTER (WHERE e.v BETWEEN e.d - 60 AND e.d - 31), 0) AS atraso_31_60,
    COALESCE(SUM(e.aberto_d) FILTER (WHERE e.v BETWEEN e.d - 90 AND e.d - 61), 0) AS atraso_61_90,
    COALESCE(SUM(e.aberto_d) FILTER (WHERE e.v BETWEEN e.d - 180 AND e.d - 91), 0) AS atraso_91_180,
    COALESCE(SUM(e.aberto_d) FILTER (WHERE e.v BETWEEN e.d - 365 AND e.d - 181), 0) AS atraso_181_365,
    COALESCE(SUM(e.aberto_d) FILTER (WHERE e.v < e.d - 365), 0) AS atraso_365_mais,
    COALESCE(SUM(e.aberto_s) FILTER (WHERE e.v <= e.s - 3), 0) AS atraso_inicio_mes,
    COALESCE(SUM(e.aberto_s - e.aberto_d) FILTER (WHERE e.v <= e.s - 3), 0) AS recuperado_mes
  FROM em e
  GROUP BY e.d, e.loja, e.cob;
$function$;

CREATE OR REPLACE FUNCTION public.inadimplencia_periodo(p_de date, p_ate date, p_lojas text[] DEFAULT NULL::text[])
 RETURNS TABLE(venceu numeric, nao_pago numeric, atraso_recente numeric, base_recuperacao numeric, recuperado numeric, ate_efetivo date, safra_venceu numeric, safra_sem_pagar numeric, no_prazo_venceu numeric, no_prazo_aberto numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_fim date;
  v_s date;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver a inadimplência da empresa.';
  END IF;
  IF p_de IS NULL OR p_ate IS NULL OR p_de > p_ate THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;

  v_fim := LEAST(p_ate, v_hoje);
  v_s := p_de - 1;

  RETURN QUERY
  WITH base AS (
    SELECT
      b.data_vencimento AS v,
      COALESCE(b.valor_original, 0) AS o,
      COALESCE(b.valor_original, 0) - (COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0)) AS cheio,
      GREATEST(COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0)
               - (COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0)), 0) AS resto,
      b.data_de_recebimento AS p
    FROM "BANCO_DADOS" b
    WHERE b.data_vencimento IS NOT NULL
      AND b.data_vencimento <= GREATEST(LEAST(p_ate, v_hoje - 1), v_s - 3)
      AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND (p_lojas IS NULL OR b.nome_da_loja = ANY (p_lojas))
  ),
  em AS (
    SELECT
      x.v, x.o, x.resto,
      CASE WHEN x.p IS NULL OR x.p <= v_s THEN x.resto ELSE x.cheio END AS aberto_s,
      CASE WHEN x.p IS NULL OR x.p <= v_fim THEN x.resto ELSE x.cheio END AS aberto_d,
      CASE WHEN x.p IS NULL OR x.p <= x.v + 30 THEN x.resto ELSE x.cheio END AS aberto_30
    FROM base x
  )
  SELECT
    ROUND(COALESCE(SUM(e.o) FILTER (
      WHERE e.v BETWEEN p_de AND p_ate AND e.v <= v_hoje - 3), 0), 2),
    ROUND(COALESCE(SUM(e.resto) FILTER (
      WHERE e.v BETWEEN p_de AND p_ate AND e.v <= v_hoje - 3 AND e.resto > 0.01), 0), 2),
    ROUND(COALESCE(SUM(e.resto) FILTER (
      WHERE e.v BETWEEN p_de AND p_ate AND e.v > v_hoje - 3 AND e.v < v_hoje
        AND e.resto > 0.01), 0), 2),
    CASE WHEN p_de <= v_fim THEN
      ROUND(COALESCE(SUM(e.aberto_s) FILTER (WHERE e.v <= v_s - 3), 0), 2)
    END,
    CASE WHEN p_de <= v_fim THEN
      ROUND(COALESCE(SUM(e.aberto_s - e.aberto_d) FILTER (WHERE e.v <= v_s - 3), 0), 2)
    END,
    v_fim,
    ROUND(COALESCE(SUM(e.o) FILTER (
      WHERE e.v BETWEEN p_de AND p_ate AND e.v <= v_hoje - 30), 0), 2),
    ROUND(COALESCE(SUM(e.aberto_30) FILTER (
      WHERE e.v BETWEEN p_de AND p_ate AND e.v <= v_hoje - 30 AND e.aberto_30 > 0.01), 0), 2),
    ROUND(COALESCE(SUM(e.o) FILTER (
      WHERE e.v BETWEEN p_de AND p_ate AND e.v > v_hoje - 30 AND e.v < v_hoje), 0), 2),
    ROUND(COALESCE(SUM(e.resto) FILTER (
      WHERE e.v BETWEEN p_de AND p_ate AND e.v > v_hoje - 30 AND e.v < v_hoje
        AND e.resto > 0.01), 0), 2)
  FROM em e;
END;
$function$;

-- Historico guardado: soma a perda (ver cabecalho).
WITH perda AS (
  SELECT b.nome_da_loja AS loja, b.user_id AS cob, b.data_vencimento AS v,
         b.data_de_recebimento AS p, b.valor_perda AS pe
  FROM "BANCO_DADOS" b
  WHERE b.valor_perda > 0
    AND b.data_vencimento IS NOT NULL
    AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
),
delta AS (
  SELECT r.dia, r.nome_da_loja, r.cobrador_id,
    -- perda que a linha contou como paga, no dia D e na vespera do mes (S)
    SUM(x.pe) FILTER (WHERE x.v BETWEEN r.dia - 365 AND r.dia - 3
                        AND (r.dia >= DATE '2026-12-01' OR x.p IS NULL OR x.p <= r.dia)) AS nao_pago,
    SUM(x.pe) FILTER (WHERE x.v BETWEEN r.dia - 30 AND r.dia - 3
                        AND (r.dia >= DATE '2026-12-01' OR x.p IS NULL OR x.p <= r.dia)) AS f3_30,
    SUM(x.pe) FILTER (WHERE x.v BETWEEN r.dia - 60 AND r.dia - 31
                        AND (r.dia >= DATE '2026-12-01' OR x.p IS NULL OR x.p <= r.dia)) AS f31_60,
    SUM(x.pe) FILTER (WHERE x.v BETWEEN r.dia - 90 AND r.dia - 61
                        AND (r.dia >= DATE '2026-12-01' OR x.p IS NULL OR x.p <= r.dia)) AS f61_90,
    SUM(x.pe) FILTER (WHERE x.v BETWEEN r.dia - 180 AND r.dia - 91
                        AND (r.dia >= DATE '2026-12-01' OR x.p IS NULL OR x.p <= r.dia)) AS f91_180,
    SUM(x.pe) FILTER (WHERE x.v BETWEEN r.dia - 365 AND r.dia - 181
                        AND (r.dia >= DATE '2026-12-01' OR x.p IS NULL OR x.p <= r.dia)) AS f181_365,
    SUM(x.pe) FILTER (WHERE x.v < r.dia - 365
                        AND (r.dia >= DATE '2026-12-01' OR x.p IS NULL OR x.p <= r.dia)) AS f365,
    SUM(x.pe) FILTER (WHERE x.v <= (date_trunc('month', r.dia)::date - 1) - 3
                        AND (r.dia >= DATE '2026-12-01' OR x.p IS NULL OR x.p <= (date_trunc('month', r.dia)::date - 1))) AS ini_mes,
    SUM(x.pe) FILTER (WHERE x.v <= (date_trunc('month', r.dia)::date - 1) - 3
                        AND (r.dia >= DATE '2026-12-01' OR x.p IS NULL OR x.p <= r.dia)) AS fim_mes
  FROM inadimplencia_retrato r
  JOIN perda x
    ON x.loja IS NOT DISTINCT FROM r.nome_da_loja
   AND x.cob IS NOT DISTINCT FROM r.cobrador_id
   AND x.v <= r.dia - 3
  GROUP BY 1, 2, 3
)
UPDATE inadimplencia_retrato r
SET nao_pago          = r.nao_pago          + COALESCE(d.nao_pago, 0),
    atraso_3_30       = r.atraso_3_30       + COALESCE(d.f3_30, 0),
    atraso_31_60      = r.atraso_31_60      + COALESCE(d.f31_60, 0),
    atraso_61_90      = r.atraso_61_90      + COALESCE(d.f61_90, 0),
    atraso_91_180     = r.atraso_91_180     + COALESCE(d.f91_180, 0),
    atraso_181_365    = r.atraso_181_365    + COALESCE(d.f181_365, 0),
    atraso_365_mais   = r.atraso_365_mais   + COALESCE(d.f365, 0),
    atraso_inicio_mes = r.atraso_inicio_mes + COALESCE(d.ini_mes, 0),
    -- recuperado = aberto em S - aberto em D: S ganhou ini_mes, D ganhou fim_mes
    recuperado_mes    = r.recuperado_mes    + COALESCE(d.ini_mes, 0) - COALESCE(d.fim_mes, 0)
FROM delta d
WHERE r.dia = d.dia
  AND r.nome_da_loja IS NOT DISTINCT FROM d.nome_da_loja
  AND r.cobrador_id IS NOT DISTINCT FROM d.cobrador_id;
