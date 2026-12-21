-- Titulos em atraso numa data, um a um (pedido do gestor, 21/12/2026,
-- item 2: "detalhamento por cliente e titulo, conferindo com os totais").
--
-- Mesma regra de inadimplencia_calculo / inadimplencia_posicao, por titulo:
--   so pagamentos ate o dia (titulo pago depois continua aberto na foto);
--   aberto = original - desconto (perda conta como NAO paga) - recebido;
--   atraso a partir de 3 dias; escopo 'oficial' = vencidos entre D-365 e
--   D-3 (o % oficial), 'todo' = todo o atraso (inclui mais de 1 ano).
-- Cada linha traz os totais do filtro inteiro (total_titulos, total_saldo):
-- o detalhe vem limitado, o total nao -- e a soma do escopo 'oficial' sem
-- filtro e o nao_pago de inadimplencia_posicao do mesmo dia.
--
-- SEGURANCA (LGPD, decisao do usuario 21/12): nenhum dado pessoal. O cliente
-- sai so como codigo (clientes.id; o app acha com a busca "#codigo"). Nada
-- de nome, CPF/CNPJ, endereco, telefone ou observacao. So gestor. No maximo
-- 200 linhas por chamada (plano Micro).

CREATE OR REPLACE FUNCTION public.cobranca_titulos_na_data(
  p_dia date DEFAULT NULL,
  p_escopo text DEFAULT 'oficial',
  p_lojas text[] DEFAULT NULL,
  p_cobrador text DEFAULT NULL,
  p_faixa text DEFAULT NULL,
  p_codigo_cliente integer DEFAULT NULL,
  p_limite integer DEFAULT 50
)
RETURNS TABLE(
  dia date,
  codigo_cliente integer,
  loja text,
  id_parcela bigint,
  numero_titulo bigint,
  parcela bigint,
  venda bigint,
  emissao date,
  vencimento date,
  valor_original numeric,
  desconto numeric,
  recebido_ate_dia numeric,
  saldo_no_dia numeric,
  dias_atraso integer,
  faixa text,
  ultimo_pagamento_ate_dia date,
  quitado_depois_em date,
  cobrador_id uuid,
  situacao text,
  total_titulos bigint,
  total_saldo numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_d date := LEAST(COALESCE(p_dia, v_hoje), v_hoje);
  v_lim integer := LEAST(GREATEST(COALESCE(p_limite, 50), 1), 200);
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver os títulos da empresa.';
  END IF;
  IF p_escopo IS NULL OR p_escopo NOT IN ('oficial', 'todo') THEN
    RAISE EXCEPTION 'p_escopo deve ser oficial ou todo.';
  END IF;
  IF p_faixa IS NOT NULL AND p_faixa NOT IN
     ('3-30', '31-60', '61-90', '91-180', '181-365', '365+') THEN
    RAISE EXCEPTION 'p_faixa deve ser 3-30, 31-60, 61-90, 91-180, 181-365 ou 365+.';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      b.*,
      COALESCE(b.valor_original, 0) - (COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0)) AS cheio,
      GREATEST(COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0)
               - (COALESCE(b.desconto, 0) - COALESCE(b.valor_perda, 0)), 0) AS resto
    FROM "BANCO_DADOS" b
    WHERE b.data_vencimento IS NOT NULL
      AND b.data_vencimento <= v_d - 3
      AND (p_escopo = 'todo' OR b.data_vencimento >= v_d - 365)
      AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND (p_lojas IS NULL OR b.nome_da_loja = ANY (p_lojas))
      AND (p_cobrador IS NULL
           OR (p_cobrador = 'sem' AND b.user_id IS NULL)
           OR b.user_id::text = p_cobrador)
  ),
  aberto AS (
    SELECT
      x.*,
      CASE WHEN x.data_de_recebimento IS NULL OR x.data_de_recebimento <= v_d
           THEN x.resto ELSE x.cheio END AS aberto_d,
      (v_d - x.data_vencimento) AS atraso
    FROM base x
  ),
  linhas AS (
    SELECT
      a.*,
      c.id AS cod,
      CASE
        WHEN a.atraso <= 30 THEN '3-30'
        WHEN a.atraso <= 60 THEN '31-60'
        WHEN a.atraso <= 90 THEN '61-90'
        WHEN a.atraso <= 180 THEN '91-180'
        WHEN a.atraso <= 365 THEN '181-365'
        ELSE '365+'
      END AS fx
    FROM aberto a
    LEFT JOIN clientes c ON c.documento = a.documento
    WHERE a.aberto_d > 0.01
  ),
  filtradas AS (
    SELECT l.*,
           COUNT(*) OVER () AS n_total,
           SUM(l.aberto_d) OVER () AS s_total
    FROM linhas l
    WHERE (p_faixa IS NULL OR l.fx = p_faixa)
      AND (p_codigo_cliente IS NULL OR l.cod = p_codigo_cliente)
  )
  SELECT
    v_d,
    f.cod,
    f.nome_da_loja,
    f.id_parcela,
    f.numero_titulo,
    f.parcela,
    f.venda_n,
    f.data_lancamento,
    f.data_vencimento,
    ROUND(COALESCE(f.valor_original, 0), 2),
    ROUND(COALESCE(f.desconto, 0) - COALESCE(f.valor_perda, 0), 2),
    ROUND(f.cheio - f.aberto_d, 2),
    ROUND(f.aberto_d, 2),
    f.atraso,
    f.fx,
    CASE WHEN f.data_de_recebimento <= v_d THEN f.data_de_recebimento END,
    CASE WHEN f.data_de_recebimento > v_d THEN f.data_de_recebimento END,
    f.user_id,
    f.situacao,
    f.n_total,
    ROUND(f.s_total, 2)
  FROM filtradas f
  ORDER BY f.aberto_d DESC, f.id_parcela
  LIMIT v_lim;
END;
$function$;

REVOKE ALL ON FUNCTION public.cobranca_titulos_na_data(date, text, text[], text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cobranca_titulos_na_data(date, text, text[], text, text, integer, integer) TO authenticated;
