-- Contas a receber: clicar num valor da tabela mostra os clientes (item 167).
-- Mesma base, mesmos filtros e mesma regra de data de contas_receber_periodo
-- (20261211000004): se uma mudar, mudar a outra.
-- p_coluna:
--   titulos que vencem no periodo -> titulo | pago | cheque | a_receber
--   dinheiro que entrou           -> entrou | no_dia | ant_mes | ant_fora
--                                    | atr_mes | atr_fora | atrasados
-- Devolve um jsonb unico (uma linha por cliente x loja x cobrador x dia) para
-- nao esbarrar no limite de 1000 linhas da API. `dia` = vencimento nas colunas
-- de titulo e pagamento nas de dinheiro.
CREATE OR REPLACE FUNCTION public.contas_receber_clientes(
  p_coluna text,
  p_de date,
  p_ate date,
  p_lojas text[] DEFAULT NULL::text[],
  p_cobradores text[] DEFAULT NULL::text[]
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver o contas a receber da empresa.';
  END IF;
  IF p_de IS NULL OR p_ate IS NULL OR p_de > p_ate THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;
  IF p_coluna IS NULL OR p_coluna NOT IN (
    'titulo', 'pago', 'cheque', 'a_receber',
    'entrou', 'no_dia', 'ant_mes', 'ant_fora', 'atr_mes', 'atr_fora', 'atrasados'
  ) THEN
    RAISE EXCEPTION 'Coluna inválida.';
  END IF;

  RETURN (
    WITH base AS (
      SELECT
        COALESCE(b.documento, '') AS doc,
        b.cliente AS nome,
        COALESCE(b.nome_da_loja, '') AS loja,
        COALESCE(b.user_id::text, '') AS cob,
        COALESCE(b.valor_original, 0) AS o,
        COALESCE(b.valor_recebido, 0) AS r,
        GREATEST(COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0)
                 - COALESCE(b.desconto, 0), 0) AS resto,
        COALESCE(b.valor_em_cheque, 0) AS cheque,
        b.data_vencimento AS venc,
        b.data_vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date AS vencida,
        b.data_de_recebimento AS dr,
        -- Entradas por data (item 140); só vale se fecha com o recebido atual.
        CASE WHEN b.recebido_partes IS NOT NULL
              AND abs((SELECT sum((e.item->>'v')::numeric)
                       FROM jsonb_array_elements(b.recebido_partes) AS e(item))
                      - COALESCE(b.valor_recebido, 0)) <= 0.01
             THEN b.recebido_partes END AS partes,
        -- Vencimento no sábado/domingo conta na segunda.
        CASE extract(isodow FROM b.data_vencimento)
          WHEN 6 THEN b.data_vencimento + 2
          WHEN 7 THEN b.data_vencimento + 1
          ELSE b.data_vencimento
        END AS vs
      FROM "BANCO_DADOS" b
      WHERE b.data_vencimento IS NOT NULL
        AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
        AND (p_lojas IS NULL OR b.nome_da_loja = ANY (p_lojas))
        AND (p_cobradores IS NULL OR COALESCE(b.user_id::text, '') = ANY (p_cobradores))
        AND (
          b.data_vencimento BETWEEN p_de - 2 AND p_ate
          OR b.data_de_recebimento BETWEEN p_de AND p_ate
          OR b.recebido_partes IS NOT NULL
        )
    ),
    valores AS (
      SELECT y.doc, y.nome, y.loja, y.cob, y.venc AS dia,
        CASE WHEN p_coluna = 'a_receber' THEN y.vencida END AS vencida,
        CASE p_coluna
          WHEN 'titulo' THEN y.o
          WHEN 'pago' THEN y.r
          WHEN 'cheque' THEN y.cheque
          ELSE y.resto
        END AS valor
      FROM base y
      WHERE p_coluna IN ('titulo', 'pago', 'cheque', 'a_receber')
        AND y.vs BETWEEN p_de AND p_ate
      UNION ALL
      SELECT x.doc, x.nome, x.loja, x.cob, ent.dia, NULL::boolean, ent.valor
      FROM base x
      CROSS JOIN LATERAL (
        SELECT x.dr AS dia, x.r AS valor WHERE x.partes IS NULL
        UNION ALL
        SELECT (e.item->>'d')::date, (e.item->>'v')::numeric
        FROM jsonb_array_elements(x.partes) AS e(item)
      ) ent
      WHERE ent.valor > 0 AND ent.dia BETWEEN p_de AND p_ate
        AND CASE p_coluna
          WHEN 'entrou' THEN true
          WHEN 'no_dia' THEN ent.dia = x.vs
          WHEN 'atrasados' THEN ent.dia > x.vs
          WHEN 'ant_mes' THEN ent.dia < x.vs
            AND date_trunc('month', x.vs) = date_trunc('month', ent.dia)
          WHEN 'ant_fora' THEN ent.dia < x.vs
            AND date_trunc('month', x.vs) <> date_trunc('month', ent.dia)
          WHEN 'atr_mes' THEN ent.dia > x.vs
            AND date_trunc('month', x.vs) = date_trunc('month', ent.dia)
          WHEN 'atr_fora' THEN ent.dia > x.vs
            AND date_trunc('month', x.vs) <> date_trunc('month', ent.dia)
          ELSE false
        END
    ),
    linhas AS (
      SELECT z.doc, max(z.nome) AS nome, z.loja, z.cob, z.dia, z.vencida,
             sum(z.valor) AS valor
      FROM valores z
      WHERE z.valor <> 0
      GROUP BY z.doc, z.loja, z.cob, z.dia, z.vencida
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'documento', l.doc,
      'cliente', l.nome,
      'loja', l.loja,
      'cobrador', l.cob,
      'dia', l.dia,
      'vencida', l.vencida,
      'valor', l.valor
    )), '[]'::jsonb)
    FROM linhas l
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.contas_receber_clientes(text, date, date, text[], text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contas_receber_clientes(text, date, date, text[], text[]) TO authenticated;
