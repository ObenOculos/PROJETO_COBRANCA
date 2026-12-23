-- Juros e multa que o cliente pagou, so para informar (item 171): coluna
-- "Juros" do Contas a receber e da lista de clientes. Nao entra em
-- valor_recebido nem em nenhum total: valor_recebido e so o principal.

-- Espelho do que o Ciclone e a SSOtica registraram; cada carga regrava o seu.
CREATE TABLE IF NOT EXISTS public.juros_pagos (
  id_parcela bigint NOT NULL,
  dia date NOT NULL,
  origem text NOT NULL CHECK (origem IN ('ciclone', 'ssotica')),
  valor numeric NOT NULL CHECK (valor > 0),
  PRIMARY KEY (id_parcela, dia, origem)
);
CREATE INDEX IF NOT EXISTS juros_pagos_dia_idx ON public.juros_pagos (dia);
-- Sem policy: o app le pela RPC abaixo; as cargas gravam com service_role.
ALTER TABLE public.juros_pagos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.juros_pagos FROM anon, authenticated;

-- p_ids = parcelas conferidas neste envio: as que nao estao em p_itens perdem
-- o juro antigo (baixa cancelada no ERP). So grava o que mudou.
CREATE OR REPLACE FUNCTION public.gravar_juros_pagos(p_origem text, p_ids bigint[], p_itens jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_n integer;
BEGIN
  DELETE FROM juros_pagos j
  WHERE j.origem = p_origem AND j.id_parcela = ANY (p_ids)
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_itens) e
      WHERE (e->>'id')::bigint = j.id_parcela AND (e->>'d')::date = j.dia);

  INSERT INTO juros_pagos AS j (id_parcela, dia, origem, valor)
  SELECT (e->>'id')::bigint, (e->>'d')::date, p_origem, round(sum((e->>'v')::numeric), 2)
  FROM jsonb_array_elements(p_itens) e
  WHERE (e->>'id')::bigint = ANY (p_ids)
  GROUP BY 1, 2
  HAVING round(sum((e->>'v')::numeric), 2) > 0
  ON CONFLICT (id_parcela, dia, origem) DO UPDATE SET valor = EXCLUDED.valor
  WHERE j.valor IS DISTINCT FROM EXCLUDED.valor;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION public.gravar_juros_pagos(text, bigint[], jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gravar_juros_pagos(text, bigint[], jsonb) TO service_role;

-- Juros pagos no periodo, por cliente e dia, no recorte da coluna clicada
-- (mesmas regras de contas_receber_clientes).
CREATE OR REPLACE FUNCTION public.contas_receber_juros(
  p_de date, p_ate date, p_coluna text DEFAULT 'entrou',
  p_lojas text[] DEFAULT NULL, p_cobradores text[] DEFAULT NULL
) RETURNS jsonb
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

  RETURN (
    WITH app AS (
      -- Pagamento comum: o juro fica no pagamento. Estorno tira a parte dele.
      SELECT s.id AS sale_id, NULL::uuid AS acordo_id, s.payment_date::date AS dia,
        s.juros_amount * GREATEST(1 + COALESCE((
          SELECT sum(e.payment_amount) FROM sale_payments e WHERE e.estorno_de = s.id), 0)
          / NULLIF(s.payment_amount, 0), 0) AS juros
      FROM sale_payments s
      WHERE s.juros_amount > 0 AND s.estorno_de IS NULL
        AND s.payment_date::date BETWEEN p_de AND p_ate
      UNION ALL
      SELECT NULL, a.id, a.data_pagamento,
        a.valor_encargos + COALESCE((
          SELECT sum(e.valor_encargos) FROM acordo_pagamentos e WHERE e.estorno_de = a.id), 0)
      FROM acordo_pagamentos a
      WHERE a.valor_encargos > 0 AND a.estorno_de IS NULL
        AND a.data_pagamento BETWEEN p_de AND p_ate
    ),
    -- Reparte pelas parcelas que o pagamento abateu.
    app_parcela AS (
      SELECT a.sale_id, a.acordo_id, a.dia, h.id_parcela,
        a.juros * h.delta / sum(h.delta) OVER (PARTITION BY a.sale_id, a.acordo_id) AS juros
      FROM app a
      JOIN LATERAL (
        SELECT y.id_parcela, sum(y.recebido_depois - COALESCE(y.recebido_antes, 0)) AS delta
        FROM recebimentos_historico y
        WHERE (y.sale_payment_id = a.sale_id OR y.acordo_pagamento_id = a.acordo_id)
          AND y.recebido_depois > COALESCE(y.recebido_antes, 0)
        GROUP BY y.id_parcela
      ) h ON true
      WHERE a.juros > 0.004
    ),
    -- A loja da baixa depois do cobrador: o mesmo juro viria duas vezes. Se o
    -- ERP ja tem juro em parcela desse pagamento, vale o do ERP.
    repetido AS (
      SELECT DISTINCT p.sale_id, p.acordo_id
      FROM app_parcela p
      JOIN juros_pagos j ON j.id_parcela = p.id_parcela AND j.dia >= p.dia - 7
    ),
    juros AS (
      SELECT j.id_parcela, j.dia, j.valor FROM juros_pagos j
      WHERE j.dia BETWEEN p_de AND p_ate
      UNION ALL
      SELECT p.id_parcela, p.dia, p.juros FROM app_parcela p
      WHERE NOT EXISTS (
        SELECT 1 FROM repetido r
        WHERE r.sale_id IS NOT DISTINCT FROM p.sale_id
          AND r.acordo_id IS NOT DISTINCT FROM p.acordo_id)
    ),
    linhas AS (
      SELECT COALESCE(b.documento, '') AS doc, max(b.cliente) AS nome,
        COALESCE(b.nome_da_loja, '') AS loja, m.empresa,
        COALESCE(b.user_id::text, '') AS cob, j.dia, round(sum(j.valor), 2) AS juros
      FROM juros j
      JOIN "BANCO_DADOS" b ON b.id_parcela = j.id_parcela
      LEFT JOIN ciclone_titulo_map m ON m.id_parcela = b.id_parcela
      CROSS JOIN LATERAL (SELECT CASE extract(isodow FROM b.data_vencimento)
          WHEN 6 THEN b.data_vencimento + 2
          WHEN 7 THEN b.data_vencimento + 1
          ELSE b.data_vencimento END AS vs) v
      WHERE b.data_vencimento IS NOT NULL
        AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
        AND (p_lojas IS NULL OR b.nome_da_loja = ANY (p_lojas))
        AND (p_cobradores IS NULL OR COALESCE(b.user_id::text, '') = ANY (p_cobradores))
        AND CASE p_coluna
          WHEN 'entrou' THEN true
          WHEN 'no_dia' THEN j.dia = v.vs
          WHEN 'atrasados' THEN j.dia > v.vs
          WHEN 'ant_mes' THEN j.dia < v.vs AND date_trunc('month', v.vs) = date_trunc('month', j.dia)
          WHEN 'ant_fora' THEN j.dia < v.vs AND date_trunc('month', v.vs) <> date_trunc('month', j.dia)
          WHEN 'atr_mes' THEN j.dia > v.vs AND date_trunc('month', v.vs) = date_trunc('month', j.dia)
          WHEN 'atr_fora' THEN j.dia > v.vs AND date_trunc('month', v.vs) <> date_trunc('month', j.dia)
          ELSE p_coluna = 'faixa_' || CASE
            WHEN j.dia - b.data_vencimento <= 0 THEN '0'
            WHEN j.dia - b.data_vencimento <= 30 THEN '1'
            WHEN j.dia - b.data_vencimento <= 60 THEN '31'
            WHEN j.dia - b.data_vencimento <= 90 THEN '61'
            WHEN j.dia - b.data_vencimento <= 180 THEN '91'
            WHEN j.dia - b.data_vencimento <= 365 THEN '181'
            ELSE '366' END
        END
      GROUP BY 1, 3, 4, 5, 6
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'documento', l.doc, 'cliente', l.nome, 'loja', l.loja, 'empresa', l.empresa,
      'razao_social', c.razao_social, 'codigo', c.codigo_cliente_erp,
      'cobrador', l.cob, 'dia', l.dia, 'juros', l.juros)), '[]'::jsonb)
    FROM linhas l
    LEFT JOIN clientes c ON c.documento = l.doc
    WHERE l.juros > 0
  );
END;
$function$;
GRANT EXECUTE ON FUNCTION public.contas_receber_juros(date, date, text, text[], text[]) TO authenticated;
