-- Recuperacao de um periodo qualquer, por loja, cobrador da epoca ou faixa
-- (pedido do gestor, 21/12/2026, item 4).
--
-- Mesma regra da recuperacao de inadimplencia_periodo / _calculo:
--   S = dia anterior ao inicio; base = saldo em atraso (3+ dias) em S, so
--   com pagamentos ate S; recuperado = o que desse saldo baixou ate o fim
--   do periodo (limitado a hoje). Fora da cobranca nao entra; perda conta
--   como nao paga.
-- Por cobrador = QUEM ESTAVA COM O CLIENTE EM S (pedido: "tratar as
-- transferencias de carteira"), pelo atribuicoes_historico:
--   ultimo registro ate S -> cobrador_novo_id; sem registro ate S, o
--   primeiro registro depois de S -> cobrador_anterior_id; sem nenhum
--   registro -> cobrador atual do titulo (origem 'atual'). O historico
--   existe desde 18/05/2026: antes disso a epoca e aproximada.
-- Por faixa = idade do atraso em S.
-- Totais apenas (sem cliente). So gestor.

CREATE OR REPLACE FUNCTION public.recuperacao_periodo(
  p_de date,
  p_ate date,
  p_lojas text[] DEFAULT NULL,
  p_agrupar text DEFAULT NULL
)
RETURNS TABLE(
  chave text,
  origem text,
  base_atraso numeric,
  recuperado numeric,
  ate_efetivo date
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_s date;
  v_d date;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver a recuperação da empresa.';
  END IF;
  IF p_de IS NULL OR p_ate IS NULL OR p_de > p_ate THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;
  IF p_agrupar IS NOT NULL AND p_agrupar NOT IN ('loja', 'cobrador', 'faixa') THEN
    RAISE EXCEPTION 'p_agrupar deve ser loja, cobrador, faixa ou vazio.';
  END IF;
  IF p_de > v_hoje THEN
    RAISE EXCEPTION 'O período ainda não começou.';
  END IF;

  v_s := p_de - 1;
  v_d := LEAST(p_ate, v_hoje);

  RETURN QUERY
  WITH base AS (
    SELECT
      b.documento,
      b.nome_da_loja,
      b.user_id,
      b.data_vencimento AS v,
      COALESCE(b.valor_original, 0) - (COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0)) AS cheio,
      GREATEST(COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0)
               - (COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0)), 0) AS resto,
      b.data_de_recebimento AS p
    FROM "BANCO_DADOS" b
    WHERE b.data_vencimento IS NOT NULL
      AND b.data_vencimento <= v_s - 3
      AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND (p_lojas IS NULL OR b.nome_da_loja = ANY (p_lojas))
      AND (b.data_de_recebimento IS NULL OR b.data_de_recebimento > v_s
           OR GREATEST(COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0)
               - (COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0)), 0) > 0)
  ),
  em AS (
    SELECT
      x.*,
      CASE WHEN x.p IS NULL OR x.p <= v_s THEN x.resto ELSE x.cheio END AS aberto_s,
      CASE WHEN x.p IS NULL OR x.p <= v_d THEN x.resto ELSE x.cheio END AS aberto_d
    FROM base x
  ),
  atrasados AS (
    SELECT e.* FROM em e WHERE e.aberto_s > 0.01
  ),
  epoca AS (
    -- Cobrador de cada cliente em S (so quando agrupa por cobrador).
    SELECT DISTINCT ON (a.documento)
      a.documento,
      COALESCE(
        (SELECT h.cobrador_novo_id FROM atribuicoes_historico h
          WHERE h.documento = a.documento
            AND (h.assigned_at AT TIME ZONE 'America/Sao_Paulo')::date <= v_s
          ORDER BY h.assigned_at DESC LIMIT 1),
        (SELECT h.cobrador_anterior_id FROM atribuicoes_historico h
          WHERE h.documento = a.documento
            AND (h.assigned_at AT TIME ZONE 'America/Sao_Paulo')::date > v_s
          ORDER BY h.assigned_at ASC LIMIT 1)
      ) AS cob_hist,
      EXISTS (SELECT 1 FROM atribuicoes_historico h WHERE h.documento = a.documento) AS tem_hist
    FROM atrasados a
    WHERE p_agrupar = 'cobrador'
  )
  SELECT
    CASE p_agrupar
      WHEN 'loja' THEN a.nome_da_loja
      WHEN 'cobrador' THEN
        CASE WHEN ep.tem_hist THEN NULLIF(ep.cob_hist, '') ELSE a.user_id::text END
      WHEN 'faixa' THEN
        CASE
          WHEN v_s - a.v <= 30 THEN '3-30'
          WHEN v_s - a.v <= 60 THEN '31-60'
          WHEN v_s - a.v <= 90 THEN '61-90'
          WHEN v_s - a.v <= 180 THEN '91-180'
          WHEN v_s - a.v <= 365 THEN '181-365'
          ELSE '365+'
        END
    END AS chave,
    CASE WHEN p_agrupar = 'cobrador'
         THEN CASE WHEN ep.tem_hist THEN 'historico' ELSE 'atual' END
    END AS origem,
    ROUND(SUM(a.aberto_s), 2),
    ROUND(SUM(a.aberto_s - a.aberto_d), 2),
    v_d
  FROM atrasados a
  LEFT JOIN epoca ep ON ep.documento = a.documento
  GROUP BY 1, 2
  ORDER BY 3 DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.recuperacao_periodo(date, date, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recuperacao_periodo(date, date, text[], text) TO authenticated;
