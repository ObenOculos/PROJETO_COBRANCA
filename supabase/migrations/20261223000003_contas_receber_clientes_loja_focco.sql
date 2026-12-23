-- Contas a receber, lista de clientes (item 169): busca por razao social e
-- codigo do Ciclone, e a Focco separada em Loja 1 e Loja 2.
-- A empresa do titulo mora em ciclone_titulo_map (1 linha por titulo do
-- Ciclone, sem gatilho nem realtime), nao em BANCO_DADOS: preencher 36 mil
-- linhas la regravaria a carteira inteira. Quem preenche e o
-- sync_financeiro.py (`--so-empresas` faz so isso, para a primeira vez).
ALTER TABLE public.ciclone_titulo_map ADD COLUMN IF NOT EXISTS empresa smallint;
COMMENT ON COLUMN public.ciclone_titulo_map.empresa IS
  'Empresa do titulo no Ciclone (pgemp_codigo): 1 = Loja 1, 2 = Loja 2.';

-- Corpo de producao (20261223000002) + empresa, razao_social e codigo.
-- Valores e filtros iguais; mesma assinatura: as permissoes continuam valendo.
CREATE OR REPLACE FUNCTION public.contas_receber_clientes(p_coluna text, p_de date, p_ate date, p_lojas text[] DEFAULT NULL::text[], p_cobradores text[] DEFAULT NULL::text[])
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
    'entrou', 'no_dia', 'ant_mes', 'ant_fora', 'atr_mes', 'atr_fora', 'atrasados',
    'faixa_0', 'faixa_1', 'faixa_31', 'faixa_61', 'faixa_91', 'faixa_181', 'faixa_366'
  ) THEN
    RAISE EXCEPTION 'Coluna inválida.';
  END IF;

  RETURN (
    WITH base AS (
      SELECT
        COALESCE(b.documento, '') AS doc,
        b.cliente AS nome,
        COALESCE(b.nome_da_loja, '') AS loja,
        -- Empresa do Ciclone (1 = Loja 1, 2 = Loja 2); NULL fora da Focco.
        m.empresa,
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
      LEFT JOIN ciclone_titulo_map m ON m.id_parcela = b.id_parcela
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
      SELECT y.doc, y.nome, y.loja, y.empresa, y.cob, y.venc AS dia,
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
      SELECT x.doc, x.nome, x.loja, x.empresa, x.cob, ent.dia, NULL::boolean, ent.valor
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
          -- Faixa de atraso no dia do pagamento: pelo vencimento original, como
          -- em contas_receber_faixas (sem empurrar o fim de semana).
          ELSE p_coluna = 'faixa_' || CASE
            WHEN ent.dia - x.venc <= 0 THEN '0'
            WHEN ent.dia - x.venc <= 30 THEN '1'
            WHEN ent.dia - x.venc <= 60 THEN '31'
            WHEN ent.dia - x.venc <= 90 THEN '61'
            WHEN ent.dia - x.venc <= 180 THEN '91'
            WHEN ent.dia - x.venc <= 365 THEN '181'
            ELSE '366'
          END
        END
    ),
    linhas AS (
      SELECT z.doc, max(z.nome) AS nome, z.loja, z.empresa, z.cob, z.dia, z.vencida,
             sum(z.valor) AS valor
      FROM valores z
      WHERE z.valor <> 0
      GROUP BY z.doc, z.loja, z.empresa, z.cob, z.dia, z.vencida
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'documento', l.doc,
      'cliente', l.nome,
      'loja', l.loja,
      'empresa', l.empresa,
      'razao_social', c.razao_social,
      'codigo', c.codigo_cliente_erp,
      'cobrador', l.cob,
      'dia', l.dia,
      'vencida', l.vencida,
      'valor', l.valor
    )), '[]'::jsonb)
    FROM linhas l
    LEFT JOIN clientes c ON c.documento = l.doc
  );
END;
$function$;
