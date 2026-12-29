-- Conferencia do acordo no Ciclone: titulo refeito em outra empresa (29/12/2026).
--
-- Quando o acordo junta parcelas da Focco 01 e da Focco 02, o financeiro baixa
-- a parcela na empresa de origem e a registra de novo na outra, usando como
-- numero do titulo o codigo do app (id_parcela) da parcela antiga. A
-- conferencia comparava so o id_parcela e acusava "faltam N / sobram N" num
-- acordo lancado certo. Agora vale como o mesmo titulo quando o numero e o
-- id_parcela do titulo do acordo, o cliente e o mesmo e o valor bate (R$ 0,05).
--
-- Corpo copiado de PRODUCAO (29/12); so mudam as duas contagens de titulos.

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
        LEFT JOIN public."BANCO_DADOS" bt ON bt.id_parcela = rt.id_parcela
        WHERE rt.baixa_uuid = v_reneg.baixa_uuid AND rt.papel = 'origem'
          AND (rt.id_parcela = at2.collection_id
               -- Refeito em outra empresa: numero = codigo do app, mesmo valor.
               OR (bt.numero_titulo = at2.collection_id
                   AND bt.documento = v_acordo.client_document
                   AND abs(rt.principal - at2.saldo_no_momento) <= 0.05))
      );
    SELECT count(*) INTO v_extras
    FROM public.ciclone_renegociacao_titulos rt
    LEFT JOIN public."BANCO_DADOS" bt ON bt.id_parcela = rt.id_parcela
    WHERE rt.baixa_uuid = v_reneg.baixa_uuid AND rt.papel = 'origem'
      AND NOT EXISTS (
        SELECT 1 FROM public.acordo_titulos at2
        WHERE at2.acordo_id = p_acordo_id
          AND (at2.collection_id = rt.id_parcela
               OR (bt.numero_titulo = at2.collection_id
                   AND bt.documento = v_acordo.client_document
                   AND abs(rt.principal - at2.saldo_no_momento) <= 0.05))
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
