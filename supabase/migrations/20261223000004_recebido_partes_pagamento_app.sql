-- Parcela paga em mais de uma data pelo APP (item 170). recebido_partes (item
-- 140) so tinha as baixas do Ciclone. Pagamento lancado no app depois disso, ou
-- dois pagamentos do app em dias diferentes, fazia a lista faltar ou nao
-- fechar com valor_recebido, e o recebido INTEIRO caia na ultima data (ex.:
-- R$ 3.030,34 de setembro + R$ 1,00 em 10/12 = R$ 3.031,34 em 10/12).
-- A correcao e na gravacao: quem le (contas_receber_*, recebido_*_por_cobrador,
-- recebidoNoPeriodo no app) continua igual.

-- Aplica um pagamento (p_delta > 0) ou estorno (< 0) na lista de entradas.
-- NULL = basta a data unica da parcela, ou a data do que ja havia e
-- desconhecida (segue como antes).
CREATE OR REPLACE FUNCTION public.recebido_partes_aplicar(
  p_partes jsonb, p_recebido numeric, p_data date,
  p_delta numeric, p_dia date, p_data_nova date
) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v jsonb;
  v_resto numeric;
  v_tira numeric;
  r record;
BEGIN
  IF p_partes IS NOT NULL AND abs(COALESCE((
       SELECT sum((e->>'v')::numeric) FROM jsonb_array_elements(p_partes) e), 0)
       - COALESCE(p_recebido, 0)) <= 0.01 THEN
    v := p_partes;
  ELSIF COALESCE(p_recebido, 0) <= 0.01 THEN
    v := '[]'::jsonb;
  ELSIF p_data IS NOT NULL THEN
    v := jsonb_build_array(jsonb_build_object('d', p_data, 'v', p_recebido));
  ELSE
    RETURN NULL;
  END IF;

  IF p_delta > 0 THEN
    IF p_dia IS NULL THEN RETURN NULL; END IF;
    v := v || jsonb_build_object('d', p_dia, 'v', p_delta);
  ELSE
    -- Estorno: tira do dia do pagamento estornado; o que faltar, do mais novo.
    v_resto := -p_delta;
    FOR r IN
      SELECT o.n, (o.e->>'v')::numeric AS valor
      FROM jsonb_array_elements(v) WITH ORDINALITY AS o(e, n)
      ORDER BY ((o.e->>'d')::date IS NOT DISTINCT FROM p_dia) DESC, o.e->>'d' DESC, o.n DESC
    LOOP
      EXIT WHEN v_resto <= 0;
      v_tira := LEAST(v_resto, r.valor);
      v := jsonb_set(v, ARRAY[(r.n - 1)::text, 'v'], to_jsonb(r.valor - v_tira));
      v_resto := v_resto - v_tira;
    END LOOP;
  END IF;

  SELECT jsonb_agg(jsonb_build_object('d', x.d, 'v', x.v) ORDER BY x.d) INTO v
  FROM (
    SELECT e->>'d' AS d, round(sum((e->>'v')::numeric), 2) AS v
    FROM jsonb_array_elements(v) e
    GROUP BY 1
    HAVING round(sum((e->>'v')::numeric), 2) > 0
  ) x;
  IF jsonb_array_length(v) = 1 AND (v->0->>'d')::date IS NOT DISTINCT FROM p_data_nova THEN
    RETURN NULL;
  END IF;
  RETURN v;
END;
$function$;

-- Dia do pagamento que um estorno (ou estorno desfeito) corrige.
CREATE OR REPLACE FUNCTION public.recebido_dia_estornado(p_sale uuid, p_acordo uuid)
RETURNS date
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    (SELECT o.payment_date::date FROM sale_payments e
       JOIN sale_payments o ON o.id = e.estorno_de WHERE e.id = p_sale),
    (SELECT o.data_pagamento::date FROM acordo_pagamentos e
       JOIN acordo_pagamentos o ON o.id = e.estorno_de WHERE e.id = p_acordo));
$function$;
-- So o gatilho (SECURITY DEFINER) usa.
REVOKE ALL ON FUNCTION public.recebido_dia_estornado(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_recebido_partes_app()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_origem text := COALESCE(NULLIF(current_setting('cobranca.origem', true), ''),
                            public._recebimentos_origem_padrao());
  v_delta numeric := COALESCE(NEW.valor_recebido, 0) - COALESCE(OLD.valor_recebido, 0);
  v_dia date := NEW.data_de_recebimento;
BEGIN
  -- Quem grava a lista (sync do Ciclone) manda nela.
  IF NEW.recebido_partes IS DISTINCT FROM OLD.recebido_partes THEN
    RETURN NEW;
  END IF;
  IF v_origem IN ('app', 'acordo', 'acordo_cancelado', 'estorno') THEN
    IF v_delta <> 0 THEN
      IF v_origem = 'estorno' OR v_delta < 0 THEN
        v_dia := COALESCE(public.recebido_dia_estornado(
          NULLIF(current_setting('cobranca.sale_payment_id', true), '')::uuid,
          NULLIF(current_setting('cobranca.acordo_pagamento_id', true), '')::uuid), v_dia);
      END IF;
      NEW.recebido_partes := public.recebido_partes_aplicar(
        OLD.recebido_partes, OLD.valor_recebido, OLD.data_de_recebimento,
        v_delta, v_dia, NEW.data_de_recebimento);
    END IF;
  ELSIF v_origem = 'ssotica' THEN
    -- A SSOtica mudou valor ou data: vale a data unica dela.
    NEW.recebido_partes := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

-- "zy_": depois dos gatilhos que protegem a linha, antes do zz_ (alterado_em).
DROP TRIGGER IF EXISTS zy_recebido_partes_app ON public."BANCO_DADOS";
CREATE TRIGGER zy_recebido_partes_app
  BEFORE UPDATE ON public."BANCO_DADOS"
  FOR EACH ROW
  WHEN (OLD.valor_recebido IS DISTINCT FROM NEW.valor_recebido
        OR OLD.data_de_recebimento IS DISTINCT FROM NEW.data_de_recebimento)
  EXECUTE FUNCTION public.trg_recebido_partes_app();

-- Parcelas ja pagas: refaz a lista pelo historico de recebimentos. So grava
-- quando fecha com o valor e a data atuais; o resto fica como esta.
DO $$
DECLARE
  b record;
  h record;
  v_partes jsonb;
  v_r numeric;
  v_data date;
  v_app boolean;
  v_dia date;
  v_n integer := 0;
BEGIN
  FOR b IN
    SELECT x.id_parcela, x.valor_recebido AS r, x.data_de_recebimento AS dr, x.recebido_partes AS partes
    FROM public."BANCO_DADOS" x
    WHERE COALESCE(x.valor_recebido, 0) > 0
      AND lower(trim(COALESCE(x.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
      AND EXISTS (SELECT 1 FROM public.recebimentos_historico y
                  WHERE y.id_parcela = x.id_parcela
                    AND y.origem IN ('app', 'acordo', 'acordo_cancelado', 'estorno'))
      AND (x.recebido_partes IS NULL OR abs((
             SELECT sum((e->>'v')::numeric) FROM jsonb_array_elements(x.recebido_partes) e)
             - x.valor_recebido) > 0.01)
  LOOP
    v_partes := NULL; v_r := NULL; v_data := NULL; v_app := false;
    FOR h IN
      SELECT y.origem, COALESCE(y.recebido_antes, 0) AS antes, COALESCE(y.recebido_depois, 0) AS depois,
             -- Texto no historico: linhas antigas em DD/MM/AAAA.
             CASE WHEN y.data_de_recebimento ~ '^\d{4}-\d{2}-\d{2}' THEN left(y.data_de_recebimento, 10)::date
                  WHEN y.data_de_recebimento ~ '^\d{2}/\d{2}/\d{4}' THEN to_date(left(y.data_de_recebimento, 10), 'DD/MM/YYYY')
             END AS dia, y.sale_payment_id, y.acordo_pagamento_id
      FROM public.recebimentos_historico y
      WHERE y.id_parcela = b.id_parcela
        AND COALESCE(y.recebido_antes, 0) <> COALESCE(y.recebido_depois, 0)
      ORDER BY y.id
    LOOP
      IF h.origem IN ('app', 'acordo', 'acordo_cancelado', 'estorno') THEN
        IF v_r IS NULL OR abs(v_r - h.antes) > 0.01 THEN
          v_partes := NULL; v_data := NULL;
        END IF;
        -- O que ja havia veio do Ciclone, com as datas dele.
        IF v_partes IS NULL AND b.partes IS NOT NULL AND h.antes > 0.01 AND abs((
             SELECT sum((e->>'v')::numeric) FROM jsonb_array_elements(b.partes) e) - h.antes) <= 0.01 THEN
          v_partes := b.partes;
        END IF;
        v_dia := h.dia;
        IF h.origem = 'estorno' OR h.depois < h.antes THEN
          v_dia := COALESCE(public.recebido_dia_estornado(h.sale_payment_id, h.acordo_pagamento_id), h.dia);
        END IF;
        v_partes := public.recebido_partes_aplicar(
          v_partes, h.antes, v_data, h.depois - h.antes, v_dia, h.dia);
        v_app := true;
      ELSE
        v_partes := NULL; v_app := false;
      END IF;
      v_r := h.depois; v_data := h.dia;
    END LOOP;
    IF v_app AND v_partes IS NOT NULL AND abs(v_r - b.r) <= 0.01
       AND v_data IS NOT DISTINCT FROM b.dr
       AND abs((SELECT sum((e->>'v')::numeric) FROM jsonb_array_elements(v_partes) e) - b.r) <= 0.01 THEN
      UPDATE public."BANCO_DADOS" SET recebido_partes = v_partes WHERE id_parcela = b.id_parcela;
      v_n := v_n + 1;
    END IF;
  END LOOP;
  RAISE NOTICE 'recebido_partes refeito em % parcelas', v_n;
END $$;
