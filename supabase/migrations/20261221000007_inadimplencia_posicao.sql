-- Posicao da inadimplencia em dias quaisquer (pedido do gestor, 21/12/2026).
--
-- "Comparar a posicao em 20/10, 20/11 e 20/12": cada foto considera SO os
-- pagamentos feitos ate aquele dia (titulo atrasado em 20/10 e pago em
-- novembro continua atrasado na foto de 20/10). inadimplencia_historico so
-- monta fim de mes; inadimplencia_periodo mede o saldo de HOJE.
--
-- A conta e a de inadimplencia_calculo (mesma regra da aba Inadimplencia:
-- atraso a partir de 3 dias, janela de 12 meses, faixas por idade, perda
-- conta como nao paga; recuperacao = atraso no fim do mes anterior que baixou
-- ate o dia). Aqui so o acesso: guarda de gestor, teto de datas e agrupamento.
--
-- De proposito SEMPRE reconstruida pelas datas de pagamento, mesmo onde ha
-- foto gravada (inadimplencia_retrato, diaria desde 25/11/2026): comparar dias
-- pede o mesmo metodo em todos. Limite conhecido da reconstrucao: so a data do
-- ULTIMO pagamento fica guardada, entao parcela paga em parte antes do dia e
-- quitada depois conta como inteira em aberto (em 20/12: 19,3% reconstruido x
-- 19,4% da foto do dia). Por cobrador = cobrador ATUAL do titulo.

CREATE OR REPLACE FUNCTION public.inadimplencia_posicao(
  p_dias date[],
  p_lojas text[] DEFAULT NULL,
  p_agrupar text DEFAULT NULL
)
RETURNS TABLE(
  dia date,
  chave text,
  fonte text,
  venceu numeric,
  nao_pago numeric,
  atraso_3_30 numeric,
  atraso_31_60 numeric,
  atraso_61_90 numeric,
  atraso_91_180 numeric,
  atraso_181_365 numeric,
  atraso_365_mais numeric,
  atraso_inicio_mes numeric,
  recuperado_mes numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_dias date[];
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver a inadimplência da empresa.';
  END IF;
  IF p_agrupar IS NOT NULL AND p_agrupar NOT IN ('loja', 'cobrador') THEN
    RAISE EXCEPTION 'p_agrupar deve ser loja, cobrador ou vazio.';
  END IF;

  -- Dias distintos, sem nulos; futuro vira hoje (a foto de amanha nao existe).
  SELECT array_agg(DISTINCT LEAST(d, v_hoje))
  INTO v_dias
  FROM unnest(p_dias) AS d
  WHERE d IS NOT NULL;

  IF v_dias IS NULL THEN
    RAISE EXCEPTION 'Informe ao menos um dia.';
  END IF;
  -- Cada dia custa uma passada na base (~0,2 s): teto para o plano Micro.
  IF array_length(v_dias, 1) > 12 THEN
    RAISE EXCEPTION 'No máximo 12 dias por consulta.';
  END IF;

  RETURN QUERY
  SELECT
    c.dia,
    CASE p_agrupar
      WHEN 'loja' THEN c.nome_da_loja
      WHEN 'cobrador' THEN c.cobrador_id::text
    END AS chave,
    CASE WHEN c.dia = v_hoje THEN 'hoje' ELSE 'reconstrucao' END AS fonte,
    ROUND(SUM(c.venceu), 2),
    ROUND(SUM(c.nao_pago), 2),
    ROUND(SUM(c.atraso_3_30), 2),
    ROUND(SUM(c.atraso_31_60), 2),
    ROUND(SUM(c.atraso_61_90), 2),
    ROUND(SUM(c.atraso_91_180), 2),
    ROUND(SUM(c.atraso_181_365), 2),
    ROUND(SUM(c.atraso_365_mais), 2),
    ROUND(SUM(c.atraso_inicio_mes), 2),
    ROUND(SUM(c.recuperado_mes), 2)
  FROM inadimplencia_calculo(v_dias, p_lojas) c
  GROUP BY 1, 2, 3
  ORDER BY 1, 2 NULLS FIRST;
END;
$function$;

REVOKE ALL ON FUNCTION public.inadimplencia_posicao(date[], text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inadimplencia_posicao(date[], text[], text) TO authenticated;
