-- Acordo: parcela paga no titulo do Ciclone conta como paga no acordo (16/12).
--
-- Caso real (16/12): acordo de 49 parcelas lancado pelo financeiro no Ciclone
-- (titulo tipo 20 com as mesmas 49 parcelas). As parcelas 2 e 3 foram pagas
-- nesse titulo (o cobrador registrou o Pix na venda, pelo app), mas o acordo
-- so olha acordo_pagamentos: mostrava 1/49 e a #2 "vencida". Pior: a quebra
-- automatica (15 dias) ia quebrar o acordo em 27/12 com o cliente em dia.
--
-- Achado junto: o financeiro lancou esse acordo pelo titulo-ponte (item 116:
-- originais baixados na Focco 01, ponte na Focco 02, ponte renegociado pela
-- forma 100). A renegociacao do Ciclone tem como origem a ponte, nao os
-- titulos do acordo -- acordo_lancamento_ciclone nao achava a ligacao.
--
-- Decisoes do usuario (16/12):
--  1. Ligar tambem pelo titulo-ponte: sem ligacao pelos titulos, vale a
--     renegociacao ATIVA do mesmo cliente, feita do dia do acordo ate 30 dias
--     depois, com a mesma quantidade de parcelas e o mesmo total (folga
--     R$ 0,05), quando for uma so e nenhum outro acordo do cliente servir
--     para ela.
--  2. Parcela do acordo quitada no titulo do Ciclone conta como paga, so
--     quando a parcela bate (mesmo vencimento e valor, folga R$ 0,05). Vale o
--     maior dos dois lados, nunca a soma: a entrada aparece nos dois.
--
-- Nada e gravado em acordo_pagamentos nem em BANCO_DADOS por esta regra: o
-- titulo e a fonte (fato do ERP/da venda), o acordo so le. saldo_acordo_parcela
-- (livro do app, usado na imputacao, SSOtica etc.) NAO muda.
--
-- Funcoes:
--  - acordo_renegociacao_ciclone(acordo): qual renegociacao e a do acordo.
--  - acordo_parcelas_erp(acordo): cada parcela do acordo com a do titulo.
--  - acordo_parcela_quitada(parcela): app OU titulo.
--  - acordo_lancamento_ciclone: usa a ligacao nova (corpo de PRODUCAO
--    2026-12-16; muda so a escolha da renegociacao e a conferencia de
--    titulos, que nao se aplica a ponte).
--  - marcar_acordos_quebrados: nao quebra por parcela quitada no titulo
--    (corpo de PRODUCAO 2026-12-16 + essa condicao).
--  - registrar_pagamento_acordo: recusa pagar parcela ja quitada no titulo
--    (evita registrar duas vezes; corpo de PRODUCAO 2026-12-16 + a trava).
--  - marcar_acordos_cumpridos_no_titulo(): acordo ligado ao Ciclone com todas
--    as parcelas quitadas vira 'cumprido'. Ainda NAO chamada pelo front
--    (etapa 2).

-- ---------------------------------------------------------------------------
-- 1. Qual renegociacao do Ciclone e a do acordo
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.acordo_renegociacao_ciclone(p_acordo_id uuid)
RETURNS TABLE (baixa_uuid uuid, via text, candidatas integer)
LANGUAGE plpgsql
STABLE
-- DEFINER: a regra "nenhum outro acordo do cliente serve" precisa ver todos
-- os acordos, senao o resultado mudaria conforme o RLS de quem chama.
-- Devolve so o id da renegociacao.
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_acordo public.acordos%ROWTYPE;
  v_dia date;
  v_n_app integer;
  v_cand uuid[];
BEGIN
  SELECT * INTO v_acordo FROM public.acordos WHERE id = p_acordo_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  v_dia := (v_acordo.created_at AT TIME ZONE 'America/Sao_Paulo')::date;

  -- (a) Pelos titulos do acordo (regra de 2026-11-06, igual a antes).
  SELECT array_agg(DISTINCT r.baixa_uuid) INTO v_cand
  FROM public.ciclone_renegociacoes r
  JOIN public.ciclone_renegociacao_titulos rt
    ON rt.baixa_uuid = r.baixa_uuid AND rt.papel = 'origem'
  JOIN public.acordo_titulos at2
    ON at2.collection_id = rt.id_parcela AND at2.acordo_id = p_acordo_id
  WHERE r.situacao = 'ativa'
    AND r.documento = v_acordo.client_document
    AND r.data_baixa >= v_dia;

  IF COALESCE(cardinality(v_cand), 0) = 1 THEN
    RETURN QUERY SELECT v_cand[1], 'titulos'::text, 1;
    RETURN;
  ELSIF COALESCE(cardinality(v_cand), 0) > 1 THEN
    RETURN QUERY SELECT NULL::uuid, 'titulos'::text, cardinality(v_cand);
    RETURN;
  END IF;

  -- (b) Pelo titulo-ponte: mesmo cliente, ativa, do dia do acordo ate 30
  -- dias depois, mesma quantidade de parcelas e mesmo total. A renegociacao
  -- nao pode estar ligada pelos titulos a outro acordo, e nenhum outro
  -- acordo do cliente (nao cancelado) pode servir para ela.
  SELECT count(*) INTO v_n_app FROM public.acordo_parcelas WHERE acordo_id = p_acordo_id;

  SELECT array_agg(r.baixa_uuid) INTO v_cand
  FROM public.ciclone_renegociacoes r
  JOIN LATERAL (
    SELECT count(*) AS n, COALESCE(sum(g.valor), 0) AS total
    FROM public.ciclone_renegociacao_titulos g
    WHERE g.baixa_uuid = r.baixa_uuid AND g.papel = 'gerado'
  ) ger ON true
  WHERE r.situacao = 'ativa'
    AND r.documento = v_acordo.client_document
    AND r.data_baixa BETWEEN v_dia AND v_dia + 30
    AND ger.n = v_n_app
    AND abs(ger.total - v_acordo.valor_negociado) <= 0.05
    AND NOT EXISTS (
      SELECT 1
      FROM public.ciclone_renegociacao_titulos o
      JOIN public.acordo_titulos at3 ON at3.collection_id = o.id_parcela
      WHERE o.baixa_uuid = r.baixa_uuid AND o.papel = 'origem'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.acordos a2
      WHERE a2.id <> v_acordo.id
        AND a2.client_document = v_acordo.client_document
        AND a2.status <> 'cancelado'
        AND (a2.created_at AT TIME ZONE 'America/Sao_Paulo')::date <= r.data_baixa
        AND (a2.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= r.data_baixa - 30
        AND abs(a2.valor_negociado - ger.total) <= 0.05
        AND (SELECT count(*) FROM public.acordo_parcelas ap2 WHERE ap2.acordo_id = a2.id) = ger.n
    );

  IF COALESCE(cardinality(v_cand), 0) = 1 THEN
    RETURN QUERY SELECT v_cand[1], 'ponte'::text, 1;
  ELSIF COALESCE(cardinality(v_cand), 0) > 1 THEN
    RETURN QUERY SELECT NULL::uuid, 'ponte'::text, cardinality(v_cand);
  END IF;
  -- Nenhuma: nao devolve linha (nao lancado).
END;
$function$;

COMMENT ON FUNCTION public.acordo_renegociacao_ciclone(uuid) IS
  'Renegociacao do Ciclone (ciclone_renegociacoes.baixa_uuid) que corresponde ao acordo: pelos titulos do acordo (via=titulos) ou, sem isso, pelo titulo-ponte (via=ponte: mesmo cliente, 0-30 dias, mesma quantidade de parcelas e total). baixa_uuid nulo com candidatas > 1 = ambigua. Sem linha = nao lancado. 2026-12-16.';

GRANT EXECUTE ON FUNCTION public.acordo_renegociacao_ciclone(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Cada parcela do acordo ao lado da parcela do titulo do Ciclone
-- ---------------------------------------------------------------------------
-- Mesmo pareamento de acordo_lancamento_ciclone: ordem por vencimento.
-- quitada_titulo so vale quando a parcela bate (vencimento e valor iguais).
-- Quitada no titulo = saldo zero (valor - recebido - desconto) e status que
-- nao seja decisao do ERP de encerrar sem pagar (cancelado/agrupado/
-- renegociado de novo). Cheque a compensar conta como quitada (o sync poe
-- no desconto: ninguem cobra).
CREATE OR REPLACE FUNCTION public.acordo_parcelas_erp(p_acordo_id uuid)
RETURNS TABLE (
  acordo_parcela_id uuid,
  id_parcela_erp bigint,
  numero_titulo_erp text,
  bate boolean,
  recebido_titulo numeric,
  quitada_titulo boolean,
  data_recebimento_titulo date
)
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_baixa uuid;
BEGIN
  SELECT rc.baixa_uuid INTO v_baixa FROM public.acordo_renegociacao_ciclone(p_acordo_id) rc;
  IF v_baixa IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH app AS (
    SELECT ap.id, ap.valor_parcela, ap.data_vencimento,
           row_number() OVER (ORDER BY ap.data_vencimento, ap.numero) AS ordem
    FROM public.acordo_parcelas ap WHERE ap.acordo_id = p_acordo_id
  ), erp AS (
    SELECT rt.id_parcela, rt.valor, rt.data_vencimento,
           row_number() OVER (ORDER BY rt.data_vencimento, rt.parcela, rt.id_parcela) AS ordem
    FROM public.ciclone_renegociacao_titulos rt
    WHERE rt.baixa_uuid = v_baixa AND rt.papel = 'gerado'
  )
  SELECT app.id,
         erp.id_parcela,
         b.numero_titulo::text,
         (abs(app.valor_parcela - erp.valor) <= 0.05 AND app.data_vencimento = erp.data_vencimento),
         COALESCE(b.valor_recebido, 0),
         (abs(app.valor_parcela - erp.valor) <= 0.05
          AND app.data_vencimento = erp.data_vencimento
          AND b.id_parcela IS NOT NULL
          AND COALESCE(b.valor_original, 0) > 0
          AND COALESCE(b.status, '') NOT IN ('cancelado', 'agrupado', 'renegociado')
          AND COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0) - COALESCE(b.desconto, 0) <= 0.01),
         b.data_de_recebimento
  FROM app
  JOIN erp ON erp.ordem = app.ordem
  LEFT JOIN public."BANCO_DADOS" b ON b.id_parcela = erp.id_parcela;
END;
$function$;

COMMENT ON FUNCTION public.acordo_parcelas_erp(uuid) IS
  'Parcelas do acordo pareadas (por vencimento) com as do titulo gerado pela renegociacao do Ciclone. quitada_titulo so quando a parcela bate (vencimento e valor) e o titulo esta com saldo zero sem ter sido cancelado/agrupado/renegociado. So leitura. 2026-12-16.';

GRANT EXECUTE ON FUNCTION public.acordo_parcelas_erp(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Parcela quitada: pelo app OU pelo titulo (o maior, nunca a soma)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.acordo_parcela_quitada(p_parcela_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  SELECT public.saldo_acordo_parcela(p_parcela_id) <= 0.01
      OR EXISTS (
        SELECT 1
        FROM public.acordo_parcelas ap
        CROSS JOIN LATERAL public.acordo_parcelas_erp(ap.acordo_id) e
        WHERE ap.id = p_parcela_id
          AND e.acordo_parcela_id = p_parcela_id
          AND e.quitada_titulo
      );
$function$;

COMMENT ON FUNCTION public.acordo_parcela_quitada(uuid) IS
  'Parcela do acordo quitada: saldo do app zerado OU parcela correspondente quitada no titulo do Ciclone (acordo_parcelas_erp). Nao soma os dois lados. 2026-12-16.';

GRANT EXECUTE ON FUNCTION public.acordo_parcela_quitada(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. acordo_lancamento_ciclone -- corpo de PRODUCAO (2026-12-16); muda a
--    escolha da renegociacao (agora acordo_renegociacao_ciclone, que tambem
--    acha a ponte) e pula a conferencia de titulos quando via = ponte.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.acordo_lancamento_ciclone(p_acordo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_acordo public.acordos%ROWTYPE;
  v_reneg_count integer;
  v_reneg public.ciclone_renegociacoes%ROWTYPE;
  v_via text;
  v_baixa uuid;
  v_divergencias text[] := ARRAY[]::text[];
  v_faltando integer;
  v_extras integer;
  v_n_app integer;
  v_n_erp integer;
  v_total_erp numeric;
  v_parcelas jsonb;
BEGIN
  SELECT * INTO v_acordo FROM public.acordos WHERE id = p_acordo_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Acordo não encontrado.';
  END IF;

  -- Titulos do acordo que vieram do Ciclone (outras lojas nao tem lancamento).
  IF NOT EXISTS (
    SELECT 1 FROM public.acordo_titulos at2
    JOIN public.ciclone_titulo_map m ON m.id_parcela = at2.collection_id
    WHERE at2.acordo_id = p_acordo_id
  ) THEN
    RETURN jsonb_build_object('status', 'fora_do_ciclone');
  END IF;

  SELECT rc.baixa_uuid, rc.via, rc.candidatas
    INTO v_baixa, v_via, v_reneg_count
  FROM public.acordo_renegociacao_ciclone(p_acordo_id) rc;

  IF COALESCE(v_reneg_count, 0) = 0 THEN
    RETURN jsonb_build_object('status', 'nao_lancado');
  END IF;

  IF v_reneg_count > 1 THEN
    RETURN jsonb_build_object(
      'status', 'divergente',
      'divergencias', jsonb_build_array(
        CASE WHEN v_via = 'ponte'
          THEN format('Há %s renegociações do cliente no Ciclone que podem ser deste acordo.', v_reneg_count)
          ELSE format('Os títulos do acordo aparecem em %s renegociações diferentes no Ciclone.', v_reneg_count)
        END
      )
    );
  END IF;

  SELECT r.* INTO v_reneg
  FROM public.ciclone_renegociacoes r
  WHERE r.baixa_uuid = v_baixa;

  -- Titulos: mesmos dos dois lados? (Pela ponte a origem e o titulo-ponte,
  -- nao os titulos do acordo -- a conferencia nao se aplica.)
  IF v_via = 'titulos' THEN
    SELECT count(*) INTO v_faltando
    FROM public.acordo_titulos at2
    WHERE at2.acordo_id = p_acordo_id
      AND NOT EXISTS (
        SELECT 1 FROM public.ciclone_renegociacao_titulos rt
        WHERE rt.baixa_uuid = v_reneg.baixa_uuid AND rt.papel = 'origem' AND rt.id_parcela = at2.collection_id
      );
    SELECT count(*) INTO v_extras
    FROM public.ciclone_renegociacao_titulos rt
    WHERE rt.baixa_uuid = v_reneg.baixa_uuid AND rt.papel = 'origem'
      AND NOT EXISTS (
        SELECT 1 FROM public.acordo_titulos at2
        WHERE at2.acordo_id = p_acordo_id AND at2.collection_id = rt.id_parcela
      );
    IF v_faltando > 0 THEN
      v_divergencias := v_divergencias || format('%s título(s) do acordo não foram baixados na renegociação do Ciclone.', v_faltando);
    END IF;
    IF v_extras > 0 THEN
      v_divergencias := v_divergencias || format('A renegociação do Ciclone baixou %s título(s) que não estão no acordo.', v_extras);
    END IF;
  END IF;

  -- Parcelas: quantidade, total, e uma a uma.
  SELECT count(*) INTO v_n_app FROM public.acordo_parcelas WHERE acordo_id = p_acordo_id;
  SELECT count(*), COALESCE(sum(valor), 0) INTO v_n_erp, v_total_erp
  FROM public.ciclone_renegociacao_titulos
  WHERE baixa_uuid = v_reneg.baixa_uuid AND papel = 'gerado';

  IF v_n_app <> v_n_erp THEN
    v_divergencias := v_divergencias || format('O acordo tem %s parcela(s) e o Ciclone gerou %s.', v_n_app, v_n_erp);
  END IF;
  IF abs(v_total_erp - v_acordo.valor_negociado) > 0.05 THEN
    v_divergencias := v_divergencias || format(
      'Total negociado no app R$ %s; total gerado no Ciclone R$ %s.',
      replace(to_char(v_acordo.valor_negociado, 'FM999999990.00'), '.', ','),
      replace(to_char(v_total_erp, 'FM999999990.00'), '.', ',')
    );
  END IF;

  WITH app AS (
    SELECT ap.numero, ap.valor_parcela, ap.data_vencimento,
           row_number() OVER (ORDER BY ap.data_vencimento, ap.numero) AS ordem
    FROM public.acordo_parcelas ap WHERE ap.acordo_id = p_acordo_id
  ), erp AS (
    SELECT rt.id_parcela, rt.parcela, rt.valor, rt.data_vencimento,
           COALESCE(b.valor_recebido, 0) AS recebido_erp,
           row_number() OVER (ORDER BY rt.data_vencimento, rt.parcela, rt.id_parcela) AS ordem
    FROM public.ciclone_renegociacao_titulos rt
    LEFT JOIN public."BANCO_DADOS" b ON b.id_parcela = rt.id_parcela
    WHERE rt.baixa_uuid = v_reneg.baixa_uuid AND rt.papel = 'gerado'
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'ordem', COALESCE(app.ordem, erp.ordem),
           'numero_app', app.numero,
           'valor_app', app.valor_parcela,
           'vencimento_app', app.data_vencimento,
           'id_parcela_erp', erp.id_parcela,
           'valor_erp', erp.valor,
           'vencimento_erp', erp.data_vencimento,
           'recebido_erp', erp.recebido_erp,
           'bate', app.ordem IS NOT NULL AND erp.ordem IS NOT NULL
                   AND abs(app.valor_parcela - erp.valor) <= 0.05
                   AND app.data_vencimento = erp.data_vencimento
         ) ORDER BY COALESCE(app.ordem, erp.ordem)), '[]'::jsonb)
    INTO v_parcelas
  FROM app FULL OUTER JOIN erp ON erp.ordem = app.ordem;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_parcelas) e WHERE NOT (e ->> 'bate')::boolean) THEN
    v_divergencias := v_divergencias || 'Há parcela com valor ou vencimento diferente do acordo.'::text;
  END IF;

  RETURN jsonb_build_object(
    'status', CASE WHEN cardinality(v_divergencias) = 0 THEN 'lancado' ELSE 'divergente' END,
    'baixa_uuid', v_reneg.baixa_uuid,
    'novo_documento', v_reneg.novo_documento,
    'data_baixa', v_reneg.data_baixa,
    'via', v_via,
    'divergencias', to_jsonb(v_divergencias),
    'parcelas', v_parcelas
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. marcar_acordos_quebrados -- corpo de PRODUCAO (2026-12-16) + nao conta
--    parcela quitada no titulo do Ciclone.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.marcar_acordos_quebrados()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer := 0;
  v_acordo record;
BEGIN
  FOR v_acordo IN
    SELECT DISTINCT a.id, a.client_document, a.collector_id
    FROM public.acordos a
    JOIN public.acordo_parcelas ap ON ap.acordo_id = a.id
    WHERE a.status = 'ativo'
      AND ap.data_vencimento < (current_date - 15)
      AND public.saldo_acordo_parcela(ap.id) > 0.01
      -- 2026-12-16: paga no titulo do Ciclone nao e atraso.
      AND NOT public.acordo_parcela_quitada(ap.id)
  LOOP
    UPDATE public.acordos
    SET status = 'quebrado',
        motivo_cancelamento = 'Quebrado automaticamente: parcela com mais de 15 dias de atraso.',
        resolved_at = now()
    WHERE id = v_acordo.id;

    UPDATE public."BANCO_DADOS"
    SET situacao = public.situacao_primaria_do_tipo(
      (SELECT type FROM public.users WHERE id = v_acordo.collector_id)
    )
    WHERE documento = v_acordo.client_document AND situacao = 'Em acordo';

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. registrar_pagamento_acordo -- corpo de PRODUCAO (2026-12-16) + recusa
--    parcela ja quitada no titulo do Ciclone (seria o mesmo dinheiro duas
--    vezes: no titulo e no acordo).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.registrar_pagamento_acordo(p_acordo_parcela_id uuid, p_valor_pago numeric, p_data_pagamento date, p_notes text DEFAULT NULL::text, p_credito_para uuid DEFAULT NULL::uuid)
 RETURNS acordo_pagamentos
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_collector_id uuid := (SELECT app_current_user_id());
  v_user_type text := (SELECT app_current_user_type());
  v_acordo_collector uuid;
  v_credito uuid;
  v_acordo_id uuid;
  v_titulo text;
  v_pago_em date;
BEGIN
  IF v_collector_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  SELECT a.collector_id, a.id INTO v_acordo_collector, v_acordo_id
  FROM public.acordos a
  JOIN public.acordo_parcelas ap ON ap.acordo_id = a.id
  WHERE ap.id = p_acordo_parcela_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parcela de acordo não encontrada.';
  END IF;

  IF v_user_type IS DISTINCT FROM 'manager' AND v_acordo_collector IS DISTINCT FROM v_collector_id THEN
    RAISE EXCEPTION 'Sem permissão para registrar pagamento neste acordo.';
  END IF;

  -- 2026-12-16: parcela ja quitada no titulo do Ciclone nao se paga de novo.
  SELECT e.numero_titulo_erp, e.data_recebimento_titulo INTO v_titulo, v_pago_em
  FROM public.acordo_parcelas_erp(v_acordo_id) e
  WHERE e.acordo_parcela_id = p_acordo_parcela_id AND e.quitada_titulo;
  IF FOUND THEN
    RAISE EXCEPTION 'Esta parcela já foi paga no título % (%). Não registre de novo pelo acordo.',
      v_titulo, COALESCE(to_char(v_pago_em, 'DD/MM/YYYY'), 'sem data');
  END IF;

  -- Para quem conta o crédito: sem escolha, quem registrou (como antes).
  v_credito := COALESCE(p_credito_para, v_collector_id);
  IF v_credito IS DISTINCT FROM v_collector_id THEN
    IF v_user_type IS DISTINCT FROM 'manager' THEN
      RAISE EXCEPTION 'Só o gestor escolhe para quem conta o pagamento.';
    END IF;
    IF v_credito IS DISTINCT FROM v_acordo_collector THEN
      RAISE EXCEPTION 'O pagamento só pode contar para o responsável do acordo ou para quem registra.';
    END IF;
  END IF;

  RETURN public.registrar_pagamento_acordo_interno(
    p_acordo_parcela_id, p_valor_pago, p_data_pagamento, p_notes, v_credito, v_collector_id
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 7. Acordo cumprido pelo titulo do Ciclone. Ainda nao chamada pelo front.
--    So acordo ativo LIGADO ao Ciclone com todas as parcelas quitadas (app
--    ou titulo). Diferente do cumprimento em registrar_pagamento_acordo_
--    interno, NAO mexe em desconto dos titulos originais: no Ciclone eles ja
--    foram encerrados pela renegociacao (o ERP e o dono deles).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.marcar_acordos_cumpridos_no_titulo()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer := 0;
  v_acordo record;
BEGIN
  FOR v_acordo IN
    SELECT a.id, a.client_document, a.collector_id
    FROM public.acordos a
    WHERE a.status = 'ativo'
      AND EXISTS (SELECT 1 FROM public.acordo_parcelas ap WHERE ap.acordo_id = a.id)
      AND EXISTS (
        SELECT 1 FROM public.acordo_renegociacao_ciclone(a.id) rc WHERE rc.baixa_uuid IS NOT NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.acordo_parcelas ap
        WHERE ap.acordo_id = a.id AND NOT public.acordo_parcela_quitada(ap.id)
      )
    FOR UPDATE OF a
  LOOP
    UPDATE public.acordos
    SET status = 'cumprido', resolved_at = now()
    WHERE id = v_acordo.id AND status = 'ativo';

    UPDATE public."BANCO_DADOS"
    SET situacao = public.situacao_primaria_do_tipo(
      (SELECT type FROM public.users WHERE id = v_acordo.collector_id)
    )
    WHERE documento = v_acordo.client_document AND situacao = 'Em acordo';

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;

COMMENT ON FUNCTION public.marcar_acordos_cumpridos_no_titulo() IS
  'Acordo ativo ligado ao Ciclone com todas as parcelas quitadas (app ou titulo) vira cumprido; cliente volta pra fila normal. Nao mexe em valores. 2026-12-16.';

GRANT EXECUTE ON FUNCTION public.marcar_acordos_cumpridos_no_titulo() TO authenticated;
