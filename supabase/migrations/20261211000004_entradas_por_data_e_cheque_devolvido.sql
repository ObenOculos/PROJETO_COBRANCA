-- Item 140: os dois limites do item 139 (cheque a compensar).
--
-- 1. Cada entrada no seu mes. BANCO_DADOS guarda uma data so por titulo (a da
--    ultima baixa): titulo pago em varios cheques levava o valor inteiro para
--    o mes do ultimo. `recebido_partes` guarda dia e valor de cada entrada, so
--    nos titulos em que a data unica nao basta. Vale apenas se a soma fecha com
--    valor_recebido; senao, segue a data unica.
-- 2. Cheque que voltou. O gestor marca no painel Cheques; o registro e so
--    INSERT (cheque_devolucoes) e o sync do Ciclone devolve o valor a divida
--    enquanto o financeiro nao cancelar a baixa. Desfazer = registro novo.
--
-- Funcoes e views: corpo de producao de 11/12/2026 (apos a 20261211000003).

ALTER TABLE public."BANCO_DADOS"
  ADD COLUMN IF NOT EXISTS recebido_partes jsonb,
  ADD COLUMN IF NOT EXISTS cheques jsonb;

COMMENT ON COLUMN public."BANCO_DADOS".recebido_partes IS
  'Entradas do titulo por data [{"d","v"}] (item 140). Gravada pelo sync do Ciclone; NULL = data_de_recebimento basta.';
COMMENT ON COLUMN public."BANCO_DADOS".cheques IS
  'Cheques baixados um a um no Ciclone [{"b": baixa, "d": data, "v": valor, "o": observacao, "x": voltou}] (item 140). Gravada pelo sync.';

CREATE INDEX IF NOT EXISTS banco_dados_cheques_idx
  ON public."BANCO_DADOS" (id_parcela) WHERE cheques IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Cheque que voltou (so INSERT)
-- ---------------------------------------------------------------------------
CREATE TABLE public.cheque_devolucoes (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  baixa       text NOT NULL,
  devolvido   boolean NOT NULL,
  documento   text NOT NULL,
  data_cheque date NOT NULL,
  valor       numeric NOT NULL,
  motivo      text NOT NULL,
  usuario_id  uuid NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cheque_devolucoes_baixa_idx
  ON public.cheque_devolucoes (baixa, criado_em DESC, id DESC);
COMMENT ON TABLE public.cheque_devolucoes IS
  'Item 140: gestor marcou que o cheque voltou (ou desfez). So INSERT -- vale a ultima linha da baixa. Escrita so por marcar_cheque_voltou; lida pelo sync do Ciclone.';

ALTER TABLE public.cheque_devolucoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cheque_devolucoes FROM anon, authenticated;
GRANT SELECT ON public.cheque_devolucoes TO authenticated, service_role;
CREATE POLICY cheque_devolucoes_leitura_gestor ON public.cheque_devolucoes
  FOR SELECT TO authenticated
  USING ((SELECT app_current_user_type()) = 'manager');

-- Lista do painel: um cheque por linha (a baixa pode cobrir mais de um titulo).
CREATE OR REPLACE FUNCTION public.cheques_pre_datados(p_dias integer DEFAULT 90)
 RETURNS TABLE(baixa text, documento text, cliente text, codigo_cliente_erp text, loja text, titulos text, data_cheque date, valor numeric, observacao text, situacao text, aplicado boolean, marcado_em timestamptz, marcado_por text, motivo text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Só o gestor vê os cheques pré-datados.';
  END IF;

  RETURN QUERY
  WITH chq AS (
    SELECT c.item->>'b' AS baixa,
           (c.item->>'d')::date AS dia,
           max(b.documento) AS documento,
           max(b.cliente) AS cliente,
           max(b.nome_da_loja) AS loja,
           string_agg(DISTINCT COALESCE(b.numero_titulo::text, b.descricao, '?'), ', ') AS titulos,
           sum((c.item->>'v')::numeric) AS valor,
           max(c.item->>'o') AS obs,
           bool_or((c.item->>'x')::boolean) AS no_sync
    FROM public."BANCO_DADOS" b
    CROSS JOIN LATERAL jsonb_array_elements(b.cheques) AS c(item)
    WHERE b.cheques IS NOT NULL
    GROUP BY 1, 2
  ),
  marca AS (
    SELECT DISTINCT ON (d.baixa) d.baixa, d.devolvido, d.criado_em, d.motivo, u.name::text AS quem
    FROM public.cheque_devolucoes d
    LEFT JOIN public.users u ON u.id = d.usuario_id
    ORDER BY d.baixa, d.criado_em DESC, d.id DESC
  )
  SELECT q.baixa, q.documento, q.cliente, cl.codigo_cliente_erp::text, q.loja, q.titulos,
         q.dia, round(q.valor, 2), q.obs,
         CASE WHEN COALESCE(m.devolvido, false) THEN 'voltou'
              WHEN q.dia > v_hoje THEN 'a_compensar'
              ELSE 'entrou' END,
         COALESCE(m.devolvido, false) = COALESCE(q.no_sync, false),
         m.criado_em, m.quem, m.motivo
  FROM chq q
  LEFT JOIN marca m ON m.baixa = q.baixa
  LEFT JOIN public.clientes cl ON cl.documento = q.documento
  WHERE q.dia >= v_hoje - p_dias OR COALESCE(m.devolvido, false)
  ORDER BY q.dia, q.baixa;
END;
$function$;

CREATE OR REPLACE FUNCTION public.marcar_cheque_voltou(p_baixa text, p_voltou boolean, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_eu    uuid := (SELECT app_current_user_id());
  v_atual boolean;
  v_chq   record;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' OR v_eu IS NULL THEN
    RAISE EXCEPTION 'Só o gestor marca cheque que voltou.';
  END IF;
  IF p_voltou IS NULL THEN
    RAISE EXCEPTION 'Informe se o cheque voltou ou se é para desfazer.';
  END IF;
  IF length(trim(COALESCE(p_motivo, ''))) < 3 THEN
    RAISE EXCEPTION 'Escreva o motivo (mínimo 3 letras).';
  END IF;

  -- Dois cliques/duas pessoas no mesmo cheque.
  PERFORM pg_advisory_xact_lock(hashtext('cheque_devolucoes|' || COALESCE(p_baixa, '')));

  SELECT max(b.documento) AS documento, (c.item->>'d')::date AS dia,
         round(sum((c.item->>'v')::numeric), 2) AS valor
  INTO v_chq
  FROM public."BANCO_DADOS" b
  CROSS JOIN LATERAL jsonb_array_elements(b.cheques) AS c(item)
  WHERE b.cheques IS NOT NULL AND c.item->>'b' = p_baixa
  GROUP BY 2;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cheque não encontrado (a baixa pode ter sido cancelada no Ciclone).';
  END IF;

  SELECT d.devolvido INTO v_atual
  FROM public.cheque_devolucoes d
  WHERE d.baixa = p_baixa
  ORDER BY d.criado_em DESC, d.id DESC
  LIMIT 1;
  IF COALESCE(v_atual, false) = p_voltou THEN
    RAISE EXCEPTION '%', CASE WHEN p_voltou
      THEN 'Este cheque já está marcado como devolvido.'
      ELSE 'Este cheque não está marcado como devolvido.' END;
  END IF;

  INSERT INTO public.cheque_devolucoes (baixa, devolvido, documento, data_cheque, valor, motivo, usuario_id)
  VALUES (p_baixa, p_voltou, v_chq.documento, v_chq.dia, v_chq.valor, trim(p_motivo), v_eu);
END;
$function$;

REVOKE ALL ON FUNCTION public.cheques_pre_datados(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.marcar_cheque_voltou(text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cheques_pre_datados(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.marcar_cheque_voltou(text, boolean, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Entradas por data nas telas
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.banco_dados_clientes_ativos
WITH (security_invoker = on) AS
 SELECT b.nome_da_loja,
    b.data_lancamento,
    b.data_vencimento,
    b.valor_original,
    b.valor_reajustado,
    b.multa,
    b.juros_por_dia,
    b.multa_aplicada,
    b.juros_aplicado,
    b.valor_recebido,
    b.data_de_recebimento,
    b.dias_em_atraso,
    b.dias_carencia,
    b.desconto,
    b.acrescimo,
    b.multa_paga,
    b.juros_pago,
    b.tipo_de_cobranca,
    b.numero_titulo,
    b.parcela,
    b.id_parcela,
    b.status,
    b.cliente,
    b.documento,
    b.endereco,
    b.numero,
    b.bairro,
    b.complemento,
    b.cep,
    b.cidade,
    b.estado,
    b.obs,
    b.codigo_externo,
    b.descricao,
    b.venda_n,
    b.convenio,
    b.user_id,
    b.situacao,
    b.origem,
    b.valor_perda,
    b.valor_em_cheque,
    b.cheque_proximo_em,
    b.recebido_partes
   FROM ("BANCO_DADOS" b
     LEFT JOIN saldo_por_documento s ON ((s.documento = b.documento)))
  WHERE COALESCE((s.saldo > 0.01), true);

CREATE OR REPLACE VIEW public.banco_dados_clientes_quitados
WITH (security_invoker = on) AS
 SELECT b.nome_da_loja,
    b.data_lancamento,
    b.data_vencimento,
    b.valor_original,
    b.valor_reajustado,
    b.multa,
    b.juros_por_dia,
    b.multa_aplicada,
    b.juros_aplicado,
    b.valor_recebido,
    b.data_de_recebimento,
    b.dias_em_atraso,
    b.dias_carencia,
    b.desconto,
    b.acrescimo,
    b.multa_paga,
    b.juros_pago,
    b.tipo_de_cobranca,
    b.numero_titulo,
    b.parcela,
    b.id_parcela,
    b.status,
    b.cliente,
    b.documento,
    b.endereco,
    b.numero,
    b.bairro,
    b.complemento,
    b.cep,
    b.cidade,
    b.estado,
    b.obs,
    b.codigo_externo,
    b.descricao,
    b.venda_n,
    b.convenio,
    b.user_id,
    b.situacao,
    b.origem,
    b.valor_perda,
    b.valor_em_cheque,
    b.cheque_proximo_em,
    b.recebido_partes
   FROM ("BANCO_DADOS" b
     JOIN saldo_por_documento s ON ((s.documento = b.documento)))
  WHERE (s.saldo <= 0.01);

CREATE OR REPLACE FUNCTION public.carteira_mudancas_desde(p_dia date, p_collector uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_eu  uuid := public.app_current_user_id();
  v_cob uuid := COALESCE(p_collector, v_eu);
  v_fim timestamptz := ((p_dia + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo');
  v_res jsonb;
BEGIN
  IF v_eu IS NULL THEN
    RAISE EXCEPTION 'Sessão sem usuário.';
  END IF;
  IF v_cob IS DISTINCT FROM v_eu
     AND public.app_current_user_type() IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Só o gestor vê a carteira de outro cobrador.';
  END IF;
  IF p_dia IS NULL OR p_dia >= (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RAISE EXCEPTION 'Informe um dia já passado.';
  END IF;

  WITH dono_dia AS (
    SELECT DISTINCT ON (documento) documento, cobrador_novo_id AS dono
    FROM public.atribuicoes_historico
    WHERE assigned_at < v_fim
    ORDER BY documento, assigned_at DESC, id DESC
  ),
  meus_dia AS (
    SELECT documento FROM dono_dia WHERE dono::text = v_cob::text
  ),
  meus_hoje AS (
    SELECT DISTINCT documento FROM public."BANCO_DADOS" WHERE user_id = v_cob
  )
  SELECT jsonb_build_object(
    'entraram', COALESCE((
      SELECT jsonb_agg(h.documento ORDER BY h.documento)
      FROM meus_hoje h
      WHERE NOT EXISTS (SELECT 1 FROM meus_dia d WHERE d.documento = h.documento)
    ), '[]'::jsonb),
    'sairam', COALESCE((
      -- Só as colunas que as contas usam (sem endereço, obs etc.): ~1/3 do
      -- tamanho da linha inteira.
      SELECT jsonb_agg(jsonb_build_object(
               'id_parcela', b.id_parcela, 'documento', b.documento,
               'cliente', b.cliente, 'nome_da_loja', b.nome_da_loja,
               'data_lancamento', b.data_lancamento, 'data_vencimento', b.data_vencimento,
               'data_de_recebimento', b.data_de_recebimento,
               'valor_original', b.valor_original, 'valor_recebido', b.valor_recebido,
               'desconto', b.desconto, 'valor_perda', b.valor_perda,
               'valor_em_cheque', b.valor_em_cheque,
               'recebido_partes', b.recebido_partes,
               'status', b.status, 'situacao', b.situacao,
               'numero_titulo', b.numero_titulo, 'parcela', b.parcela,
               'venda_n', b.venda_n, 'descricao', b.descricao,
               'tipo_de_cobranca', b.tipo_de_cobranca, 'origem', b.origem)
             ORDER BY b.id_parcela)
      FROM public."BANCO_DADOS" b
      -- Só o que as contas do mês fechado usam: vencimento nos 12 meses até
      -- p_dia (janela da inadimplência, que contém o mês da Previsão).
      WHERE b.data_vencimento::date BETWEEN p_dia - 366 AND p_dia
        AND b.documento IN (
        SELECT d.documento FROM meus_dia d
        WHERE NOT EXISTS (SELECT 1 FROM meus_hoje h WHERE h.documento = d.documento)
      )
    ), '[]'::jsonb)
  ) INTO v_res;

  RETURN v_res;
END;
$function$;

CREATE OR REPLACE FUNCTION public.contas_receber_faixas(p_de date, p_ate date, p_lojas text[] DEFAULT NULL::text[], p_cobradores text[] DEFAULT NULL::text[])
 RETURNS TABLE(tipo text, mes text, faixa integer, valor numeric, parcelas integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver o contas a receber da empresa.';
  END IF;
  IF p_de IS NULL OR p_ate IS NULL OR p_de > p_ate THEN
    RAISE EXCEPTION 'Período inválido.';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      b.data_vencimento AS venc,
      b.data_de_recebimento AS dr,
      -- Entradas por data (item 140); só vale se fecha com o recebido atual
      -- (pagamento ou estorno feito no app depois do sync muda o recebido).
      CASE WHEN b.recebido_partes IS NOT NULL
            AND abs((SELECT sum((e.item->>'v')::numeric)
                     FROM jsonb_array_elements(b.recebido_partes) AS e(item))
                    - COALESCE(b.valor_recebido, 0)) <= 0.01
           THEN b.recebido_partes END AS partes,
      COALESCE(b.valor_recebido, 0) AS r,
      GREATEST(COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0)
               - COALESCE(b.desconto, 0), 0) AS resto
    FROM "BANCO_DADOS" b
    WHERE b.data_vencimento IS NOT NULL
      AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND (p_lojas IS NULL OR b.nome_da_loja = ANY (p_lojas))
      AND (p_cobradores IS NULL OR COALESCE(b.user_id::text, '') = ANY (p_cobradores))
  ),
  classif AS (
    SELECT x.*,
      CASE
        WHEN d <= 0 THEN 0
        WHEN d <= 30 THEN 1
        WHEN d <= 60 THEN 31
        WHEN d <= 90 THEN 61
        WHEN d <= 180 THEN 91
        WHEN d <= 365 THEN 181
        ELSE 366
      END AS faixa_pg
    FROM (
      SELECT x.venc, ent.dia AS dr, ent.valor AS r, (ent.dia - x.venc) AS d
      FROM base x
      CROSS JOIN LATERAL (
        SELECT x.dr AS dia, x.r AS valor WHERE x.partes IS NULL
        UNION ALL
        SELECT (e.item->>'d')::date, (e.item->>'v')::numeric
        FROM jsonb_array_elements(x.partes) AS e(item)
      ) ent
      WHERE ent.valor > 0 AND ent.dia BETWEEN p_de AND p_ate
    ) x
  ),
  aberto AS (
    SELECT b3.resto,
      CASE
        WHEN b3.venc >= v_hoje THEN -1
        WHEN v_hoje - b3.venc <= 30 THEN 1
        WHEN v_hoje - b3.venc <= 60 THEN 31
        WHEN v_hoje - b3.venc <= 90 THEN 61
        WHEN v_hoje - b3.venc <= 180 THEN 91
        WHEN v_hoje - b3.venc <= 365 THEN 181
        ELSE 366
      END AS faixa_ab
    FROM base b3
    WHERE b3.resto > 0.01
  )
  SELECT 'recebido'::text, to_char(c.dr, 'YYYY-MM'), c.faixa_pg,
         round(sum(c.r), 2), count(*)::integer
  FROM classif c
  GROUP BY to_char(c.dr, 'YYYY-MM'), c.faixa_pg
  UNION ALL
  SELECT 'aberto'::text, NULL::text, a.faixa_ab,
         round(sum(a.resto), 2), count(*)::integer
  FROM aberto a
  GROUP BY a.faixa_ab;
END;
$function$;

CREATE OR REPLACE FUNCTION public.contas_receber_periodo(p_de date, p_ate date, p_lojas text[] DEFAULT NULL::text[], p_cobradores text[] DEFAULT NULL::text[], p_agrupar text DEFAULT 'dia'::text)
 RETURNS TABLE(chave text, titulo numeric, recebido_titulo numeric, a_receber numeric, a_receber_vencido numeric, clientes integer, recebido numeric, pago_no_dia numeric, ant_no_mes numeric, ant_fora numeric, atr_no_mes numeric, atr_fora numeric, em_cheque numeric)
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
  IF p_agrupar NOT IN ('dia', 'total', 'cobrador') THEN
    RAISE EXCEPTION 'Agrupamento inválido.';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      b.documento AS doc,
      COALESCE(b.user_id::text, '') AS cob,
      COALESCE(b.valor_original, 0) AS o,
      COALESCE(b.valor_recebido, 0) AS r,
      GREATEST(COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0)
               - COALESCE(b.desconto, 0), 0) AS resto,
      -- Cheque pré-datado a compensar (dentro do desconto): nem pago nem a cobrar.
      COALESCE(b.valor_em_cheque, 0) AS cheque,
      -- Vencido = mesma regra da carteira (vencimento original < hoje).
      b.data_vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date AS vencida,
      b.data_de_recebimento AS dr,
      -- Entradas por data (item 140); só vale se fecha com o recebido atual
      -- (pagamento ou estorno feito no app depois do sync muda o recebido).
      CASE WHEN b.recebido_partes IS NOT NULL
            AND abs((SELECT sum((e.item->>'v')::numeric)
                     FROM jsonb_array_elements(b.recebido_partes) AS e(item))
                    - COALESCE(b.valor_recebido, 0)) <= 0.01
           THEN b.recebido_partes END AS partes,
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
      -- Só o que pode cair no período: título vencendo nele ou pago nele.
      AND (
        b.data_vencimento BETWEEN p_de - 2 AND p_ate
        OR b.data_de_recebimento BETWEEN p_de AND p_ate
        OR b.recebido_partes IS NOT NULL
      )
  ),
  titulos AS (
    SELECT x.* FROM base x WHERE x.vs BETWEEN p_de AND p_ate
  ),
  pagos AS (
    SELECT
      x.vs, ent.dia AS dr, ent.valor AS r,
      date_trunc('month', x.vs) = date_trunc('month', ent.dia) AS mesmo_mes
    FROM base x
    CROSS JOIN LATERAL (
      SELECT x.dr AS dia, x.r AS valor WHERE x.partes IS NULL
      UNION ALL
      SELECT (e.item->>'d')::date, (e.item->>'v')::numeric
      FROM jsonb_array_elements(x.partes) AS e(item)
    ) ent
    WHERE ent.valor > 0 AND ent.dia BETWEEN p_de AND p_ate
  )
  -- Por dia
  SELECT
    d.dia::text,
    ROUND(COALESCE(t.titulo, 0), 2),
    ROUND(COALESCE(t.recebido_titulo, 0), 2),
    ROUND(COALESCE(t.a_receber, 0), 2),
    ROUND(COALESCE(t.a_receber_vencido, 0), 2),
    COALESCE(t.clientes, 0),
    ROUND(COALESCE(p.no_dia + p.ant_mes + p.ant_fora + p.atr_mes + p.atr_fora, 0), 2),
    ROUND(COALESCE(p.no_dia, 0), 2),
    ROUND(COALESCE(p.ant_mes, 0), 2),
    ROUND(COALESCE(p.ant_fora, 0), 2),
    ROUND(COALESCE(p.atr_mes, 0), 2),
    ROUND(COALESCE(p.atr_fora, 0), 2),
    ROUND(COALESCE(t.cheque, 0), 2)
  FROM (
    SELECT DISTINCT y.vs AS dia FROM titulos y
    UNION
    SELECT DISTINCT z.dr FROM pagos z
  ) d
  LEFT JOIN (
    SELECT y.vs AS dia, SUM(y.o) AS titulo, SUM(y.r) AS recebido_titulo,
           SUM(y.resto) AS a_receber,
           SUM(y.cheque) AS cheque,
           COALESCE(SUM(y.resto) FILTER (WHERE y.vencida), 0) AS a_receber_vencido,
           COUNT(DISTINCT y.doc) FILTER (WHERE y.resto > 0.01)::integer AS clientes
    FROM titulos y GROUP BY y.vs
  ) t ON t.dia = d.dia
  LEFT JOIN (
    SELECT z.dr AS dia,
      COALESCE(SUM(z.r) FILTER (WHERE z.dr = z.vs), 0) AS no_dia,
      COALESCE(SUM(z.r) FILTER (WHERE z.dr < z.vs AND z.mesmo_mes), 0) AS ant_mes,
      COALESCE(SUM(z.r) FILTER (WHERE z.dr < z.vs AND NOT z.mesmo_mes), 0) AS ant_fora,
      COALESCE(SUM(z.r) FILTER (WHERE z.dr > z.vs AND z.mesmo_mes), 0) AS atr_mes,
      COALESCE(SUM(z.r) FILTER (WHERE z.dr > z.vs AND NOT z.mesmo_mes), 0) AS atr_fora
    FROM pagos z GROUP BY z.dr
  ) p ON p.dia = d.dia
  WHERE p_agrupar = 'dia'

  UNION ALL

  -- Total do período (clientes distintos não se somam por dia)
  SELECT
    NULL::text,
    ROUND(COALESCE((SELECT SUM(y.o) FROM titulos y), 0), 2),
    ROUND(COALESCE((SELECT SUM(y.r) FROM titulos y), 0), 2),
    ROUND(COALESCE((SELECT SUM(y.resto) FROM titulos y), 0), 2),
    ROUND(COALESCE((SELECT SUM(y.resto) FROM titulos y WHERE y.vencida), 0), 2),
    (SELECT COUNT(DISTINCT y.doc) FILTER (WHERE y.resto > 0.01) FROM titulos y)::integer,
    ROUND(COALESCE((SELECT SUM(z.r) FROM pagos z), 0), 2),
    NULL, NULL, NULL, NULL, NULL,
    ROUND(COALESCE((SELECT SUM(y.cheque) FROM titulos y), 0), 2)
  WHERE p_agrupar = 'total'

  UNION ALL

  -- Por cobrador atual da parcela
  SELECT
    y.cob,
    ROUND(SUM(y.o), 2),
    ROUND(SUM(y.r), 2),
    ROUND(SUM(y.resto), 2),
    ROUND(COALESCE(SUM(y.resto) FILTER (WHERE y.vencida), 0), 2),
    (COUNT(DISTINCT y.doc) FILTER (WHERE y.resto > 0.01))::integer,
    NULL, NULL, NULL, NULL, NULL, NULL,
    ROUND(COALESCE(SUM(y.cheque), 0), 2)
  FROM titulos y
  WHERE p_agrupar = 'cobrador'
  GROUP BY y.cob;
END;
$function$;
