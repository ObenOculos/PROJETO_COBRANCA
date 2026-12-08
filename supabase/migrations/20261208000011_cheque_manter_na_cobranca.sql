-- Item 87 (complemento, 2026-12-08): "Manter na cobrança" nas Sugestões de
-- cheque.
--
-- Pedido do gestor ("cheques para manter na cobrança"): a lista de Sugestões
-- (pagou em cheque no Ciclone nos últimos 24 meses) só tinha "Marcar Paga em
-- cheque", que tira o cliente da carteira. Faltava dizer "não é cheque, fica
-- com o cobrador" -- o cliente ficava para sempre na lista.
--
-- Regras (decisão do usuário 08/12):
--   * O gestor dispensa a sugestão: o cliente continua na cobrança normal e
--     some das Sugestões. Nada muda na carteira (dispensar não mexe em
--     cobrador nem em agendamento).
--   * Registro só INSERT (quem, quando, motivo opcional, e a data da última
--     baixa em cheque que ele viu). Desfazer é registro novo (dispensada =
--     false), nada se apaga.
--   * A sugestão volta sozinha se o Ciclone trouxer uma baixa em cheque MAIS
--     NOVA que a vista na dispensa.
--   * Painel: grupo novo 'dispensada' ("Mantidos na cobrança"), reaproveitando
--     as colunas marcado_em / marcado_por / motivo (sem mudar o tipo de
--     retorno de painel_cheques).
--
-- Corpo de painel_cheques copiado de PRODUÇÃO (pg_get_functiondef,
-- 2026-12-08); só os trechos "Manter na cobrança" mudam.

-- ---------------------------------------------------------------------------
-- 1. Registro das dispensas (só INSERT)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cheque_sugestao_dispensas (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  documento           text NOT NULL,
  dispensada          boolean NOT NULL,
  ultima_baixa_cheque date,
  motivo              text,
  usuario_id          uuid NOT NULL,
  criado_em           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cheque_sugestao_dispensas_documento_idx
  ON public.cheque_sugestao_dispensas (documento, criado_em DESC, id DESC);

COMMENT ON TABLE public.cheque_sugestao_dispensas IS
  'Item 87 (08/12): gestor manteve na cobrança um cliente sugerido como "paga em cheque". Só INSERT -- vale a última linha do documento. A sugestão volta se clientes.ultima_baixa_cheque_erp ficar mais nova que ultima_baixa_cheque. Escrita só por dispensar_sugestao_cheque.';

ALTER TABLE public.cheque_sugestao_dispensas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cheque_sugestao_dispensas FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.cheque_sugestao_dispensas FROM authenticated;

DROP POLICY IF EXISTS "cheque_sugestao_dispensas_leitura" ON public.cheque_sugestao_dispensas;
CREATE POLICY "cheque_sugestao_dispensas_leitura" ON public.cheque_sugestao_dispensas
  FOR SELECT TO authenticated
  USING (true);

-- ---------------------------------------------------------------------------
-- 2. Dispensar / voltar às sugestões (só gestor)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispensar_sugestao_cheque(
  p_documento text,
  p_dispensar boolean,
  p_motivo text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario uuid := (SELECT app_current_user_id());
  v_atual boolean;
  v_baixa_vista date;
  v_baixa date;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Só o gestor mantém um cliente sugerido na cobrança.';
  END IF;
  IF v_usuario IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;
  IF p_dispensar IS NULL THEN
    RAISE EXCEPTION 'Informe se é para manter na cobrança ou voltar às sugestões.';
  END IF;

  SELECT c.ultima_baixa_cheque_erp INTO v_baixa
  FROM public.clientes c
  WHERE c.documento = p_documento;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cliente não encontrado.';
  END IF;

  IF p_dispensar AND public.cliente_em_condicao_cheque(p_documento) THEN
    RAISE EXCEPTION 'Este cliente já está em condição de cheque (marcado ou com cheque em carteira) -- não é mais uma sugestão.';
  END IF;

  SELECT d.dispensada, d.ultima_baixa_cheque INTO v_atual, v_baixa_vista
  FROM public.cheque_sugestao_dispensas d
  WHERE d.documento = p_documento
  ORDER BY d.criado_em DESC, d.id DESC
  LIMIT 1;

  -- Dispensa ainda valendo = mesma regra do painel (sem cheque mais novo).
  v_atual := COALESCE(v_atual, false)
    AND (v_baixa IS NULL OR v_baixa_vista IS NULL OR v_baixa <= v_baixa_vista);

  IF p_dispensar AND v_atual THEN
    RAISE EXCEPTION 'Este cliente já está em "Mantidos na cobrança".';
  END IF;
  IF NOT p_dispensar AND NOT v_atual THEN
    RAISE EXCEPTION 'Este cliente não está na lista "Mantidos na cobrança".';
  END IF;

  INSERT INTO public.cheque_sugestao_dispensas
    (documento, dispensada, ultima_baixa_cheque, motivo, usuario_id, criado_em)
  VALUES
    (p_documento, p_dispensar, v_baixa, NULLIF(trim(COALESCE(p_motivo, '')), ''), v_usuario,
     clock_timestamp());
END;
$function$;

REVOKE ALL ON FUNCTION public.dispensar_sugestao_cheque(text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispensar_sugestao_cheque(text, boolean, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Painel: grupo 'dispensada' e Sugestões sem os dispensados
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.painel_cheques(p_dias_conferir integer DEFAULT 30, p_meses_sugestao integer DEFAULT 24)
 RETURNS TABLE(documento text, cliente text, codigo_cliente_erp text, loja text, grupo text, paga_em_cheque boolean, marcado_em timestamp with time zone, marcado_por uuid, motivo text, cheques_qtd integer, cheques_valor numeric, cheque_venc_mais_antigo date, dias_cheque_vencido integer, vencido numeric, a_vencer numeric, ultima_baixa_cheque date, saiu_de uuid, saiu_em timestamp with time zone, cobrador_atual uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Só o gestor vê o painel de cheques.';
  END IF;

  RETURN QUERY
  WITH cond AS (
    SELECT * FROM public.clientes_condicao_cheque(NULL)
  ),
  ult_marca AS (
    SELECT DISTINCT ON (m.documento) m.documento, m.criado_em, m.usuario_id, m.motivo
    FROM public.cheque_marcacoes m
    ORDER BY m.documento, m.criado_em DESC, m.id DESC
  ),
  -- Manter na cobrança (08/12): última dispensa do documento, ainda valendo
  -- (o Ciclone não trouxe baixa em cheque mais nova que a vista na dispensa).
  dispensa AS (
    SELECT x.documento, x.criado_em, x.usuario_id, x.motivo
    FROM (
      SELECT DISTINCT ON (d.documento) d.documento, d.dispensada, d.ultima_baixa_cheque,
             d.criado_em, d.usuario_id, d.motivo
      FROM public.cheque_sugestao_dispensas d
      ORDER BY d.documento, d.criado_em DESC, d.id DESC
    ) x
    JOIN public.clientes cl ON cl.documento = x.documento
    WHERE x.dispensada
      AND (cl.ultima_baixa_cheque_erp IS NULL
           OR x.ultima_baixa_cheque IS NULL
           OR cl.ultima_baixa_cheque_erp <= x.ultima_baixa_cheque)
  ),
  saldos AS (
    SELECT b.documento,
      sum(CASE WHEN b.data_vencimento < v_hoje THEN s.saldo ELSE 0 END) AS vencido,
      sum(CASE WHEN b.data_vencimento >= v_hoje OR b.data_vencimento IS NULL THEN s.saldo ELSE 0 END) AS a_vencer,
      (array_agg(b.cliente ORDER BY b.id_parcela DESC))[1] AS cliente,
      (array_agg(b.nome_da_loja ORDER BY b.data_vencimento NULLS LAST, b.id_parcela))[1] AS loja,
      min(b.user_id::text)::uuid AS cobrador_atual
    FROM public."BANCO_DADOS" b
    CROSS JOIN LATERAL (
      SELECT COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0) - COALESCE(b.desconto, 0) AS saldo
    ) s
    WHERE b.documento IS NOT NULL
      AND lower(trim(COALESCE(b.status, ''))) <> 'cancelado'
      AND s.saldo > 0.01
      AND b.tipo_titulo_erp IS DISTINCT FROM 2
      AND b.tipo_titulo_erp IS DISTINCT FROM 3
      AND b.tipo_titulo_erp IS DISTINCT FROM 5
    GROUP BY b.documento
  ),
  saida AS (
    SELECT DISTINCT ON (h.documento) h.documento, h.cobrador_anterior_id, h.assigned_at
    FROM public.atribuicoes_historico h
    WHERE h.motivo = 'condicao_cheque'
    ORDER BY h.documento, h.assigned_at DESC
  ),
  linhas AS (
    SELECT c.documento,
      CASE
        WHEN c.cheques_qtd > 0 AND c.cheque_venc_mais_antigo < v_hoje - p_dias_conferir THEN 'cheque_conferir'
        WHEN c.cheques_qtd > 0 THEN 'cheque_carteira'
        ELSE 'paga_em_cheque'
      END AS grupo,
      c.paga_em_cheque, c.cheques_qtd, c.cheques_valor, c.cheque_venc_mais_antigo
    FROM cond c
    UNION ALL
    SELECT s.documento,
      CASE WHEN EXISTS (SELECT 1 FROM dispensa dp WHERE dp.documento = s.documento)
           THEN 'dispensada' ELSE 'sugestao' END,
      false, 0, 0::numeric, NULL::date
    FROM saldos s
    JOIN public.clientes cl ON cl.documento = s.documento
    WHERE cl.ultima_baixa_cheque_erp >= (v_hoje - make_interval(months => p_meses_sugestao))::date
      AND NOT EXISTS (SELECT 1 FROM cond c WHERE c.documento = s.documento)
  )
  SELECT l.documento,
    COALESCE(cl.nome::text, s.cliente, l.documento),
    cl.codigo_cliente_erp,
    COALESCE(s.loja, (SELECT b.nome_da_loja FROM public."BANCO_DADOS" b WHERE b.documento = l.documento LIMIT 1)),
    l.grupo,
    l.paga_em_cheque,
    -- marcado_em/por/motivo: da marcação "Paga em cheque" ou, no grupo
    -- 'dispensada', de quem manteve na cobrança.
    CASE WHEN l.paga_em_cheque THEN um.criado_em WHEN l.grupo = 'dispensada' THEN dp.criado_em END,
    CASE WHEN l.paga_em_cheque THEN um.usuario_id WHEN l.grupo = 'dispensada' THEN dp.usuario_id END,
    CASE WHEN l.paga_em_cheque THEN um.motivo WHEN l.grupo = 'dispensada' THEN dp.motivo END,
    l.cheques_qtd,
    l.cheques_valor,
    l.cheque_venc_mais_antigo,
    CASE WHEN l.cheque_venc_mais_antigo < v_hoje THEN (v_hoje - l.cheque_venc_mais_antigo) END,
    COALESCE(s.vencido, 0),
    COALESCE(s.a_vencer, 0),
    cl.ultima_baixa_cheque_erp,
    sa.cobrador_anterior_id::uuid,
    sa.assigned_at,
    s.cobrador_atual
  FROM linhas l
  LEFT JOIN public.clientes cl ON cl.documento = l.documento
  LEFT JOIN saldos s ON s.documento = l.documento
  LEFT JOIN ult_marca um ON um.documento = l.documento
  LEFT JOIN dispensa dp ON dp.documento = l.documento
  LEFT JOIN saida sa ON sa.documento = l.documento
  ORDER BY l.grupo, COALESCE(s.vencido, 0) + l.cheques_valor DESC, l.documento;
END;
$function$;

REVOKE ALL ON FUNCTION public.painel_cheques(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.painel_cheques(integer, integer) TO authenticated;
