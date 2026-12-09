-- Pagamento de acordo: o gestor escolhe para quem conta o crédito (09/12/2026).
--
-- Caso real: a gestora fez acordo de um cliente da carteira de outro cobrador
-- (acordo "em nome de" ele, certo), mas a entrada foi creditada a ela --
-- registrar_pagamento_acordo gravava collector_id = quem clicou, sem olhar o
-- responsável do acordo. Decisão do usuário: o gestor decide na hora, para
-- quem conta (o responsável do acordo ou ele mesmo).
--
-- 1. registrar_pagamento_acordo ganha p_credito_para (opcional):
--    - NULL: como antes (conta para quem registrou) -- o front antigo segue
--      funcionando até o novo ser publicado;
--    - só o gestor escolhe outra pessoa, e só entre o responsável do acordo e
--      ele mesmo. registrado_por_id continua sendo quem clicou.
-- 2. corrigir_credito_pagamento_acordo: o gestor troca para quem conta um
--    pagamento já lançado (e os estornos ligados a ele), com motivo
--    obrigatório. Valor, data e parcela não mudam -- só a atribuição do
--    crédito. Cada troca vira linha nova em acordo_pagamentos_credito_correcoes
--    (só INSERT, pela RPC).
-- 3. Trava: collector_id de acordo_pagamentos só muda pela RPC do item 2
--    (gatilho). Hoje a tabela tem RLS "authenticated_full_access" -- fechar a
--    escrita direta como um todo é item à parte.
--
-- Corpo de registrar_pagamento_acordo copiado de produção
-- (pg_get_functiondef em 09/12) e alterado só no crédito.

-- ---------------------------------------------------------------------------
-- 1. registrar_pagamento_acordo com p_credito_para
-- ---------------------------------------------------------------------------

-- Assinatura nova (5º parâmetro com default): sem o DROP ficariam duas
-- versões e a chamada com 4 argumentos seria ambígua.
DROP FUNCTION public.registrar_pagamento_acordo(uuid, numeric, date, text);

CREATE FUNCTION public.registrar_pagamento_acordo(
  p_acordo_parcela_id uuid,
  p_valor_pago numeric,
  p_data_pagamento date,
  p_notes text DEFAULT NULL::text,
  p_credito_para uuid DEFAULT NULL::uuid
)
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
BEGIN
  IF v_collector_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;

  SELECT a.collector_id INTO v_acordo_collector
  FROM public.acordos a
  JOIN public.acordo_parcelas ap ON ap.acordo_id = a.id
  WHERE ap.id = p_acordo_parcela_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parcela de acordo não encontrada.';
  END IF;

  IF v_user_type IS DISTINCT FROM 'manager' AND v_acordo_collector IS DISTINCT FROM v_collector_id THEN
    RAISE EXCEPTION 'Sem permissão para registrar pagamento neste acordo.';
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

GRANT EXECUTE ON FUNCTION public.registrar_pagamento_acordo(uuid, numeric, date, text, uuid)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Histórico das correções de crédito
-- ---------------------------------------------------------------------------

CREATE TABLE public.acordo_pagamentos_credito_correcoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acordo_pagamento_id uuid NOT NULL REFERENCES public.acordo_pagamentos(id),
  de_collector_id uuid REFERENCES public.users(id),
  para_collector_id uuid NOT NULL REFERENCES public.users(id),
  motivo text NOT NULL CHECK (length(btrim(motivo)) > 0),
  corrigido_por_id uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.acordo_pagamentos_credito_correcoes IS
  'Trocas de "para quem conta" de pagamentos de acordo (collector_id), feitas pelo gestor via corrigir_credito_pagamento_acordo. Só INSERT. Valor e data do pagamento não mudam.';

CREATE INDEX acordo_pagamentos_credito_correcoes_pagamento_idx
  ON public.acordo_pagamentos_credito_correcoes (acordo_pagamento_id, created_at);

ALTER TABLE public.acordo_pagamentos_credito_correcoes ENABLE ROW LEVEL SECURITY;

CREATE POLICY select_gestor_ou_envolvido ON public.acordo_pagamentos_credito_correcoes
  FOR SELECT TO authenticated
  USING (
    (SELECT app_current_user_type()) = 'manager'
    OR de_collector_id = (SELECT app_current_user_id())
    OR para_collector_id = (SELECT app_current_user_id())
  );

-- Escrita só pela RPC (SECURITY DEFINER).
GRANT SELECT ON public.acordo_pagamentos_credito_correcoes TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.acordo_pagamentos_credito_correcoes FROM authenticated;
REVOKE ALL ON public.acordo_pagamentos_credito_correcoes FROM anon;

-- ---------------------------------------------------------------------------
-- 3. Trava: collector_id só muda pela correção
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.trg_protege_credito_acordo_pagamento()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.collector_id IS DISTINCT FROM OLD.collector_id
     AND current_setting('app.corrigindo_credito_acordo', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Para quem conta o pagamento só muda por "Trocar" no detalhe do acordo (gestor).';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER protege_credito_acordo_pagamento
  BEFORE UPDATE OF collector_id ON public.acordo_pagamentos
  FOR EACH ROW EXECUTE FUNCTION public.trg_protege_credito_acordo_pagamento();

-- ---------------------------------------------------------------------------
-- 4. corrigir_credito_pagamento_acordo
-- ---------------------------------------------------------------------------

-- Troca para quem conta um pagamento (não estorno) e os estornos ligados a
-- ele, que seguem sempre o original. Vale: o responsável do acordo, o gestor
-- que corrige ou quem registrou o pagamento. Retorna quantas linhas mudaram.
CREATE FUNCTION public.corrigir_credito_pagamento_acordo(
  p_acordo_pagamento_id uuid,
  p_credito_para uuid,
  p_motivo text
)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_autor uuid := (SELECT app_current_user_id());
  v_pg public.acordo_pagamentos%ROWTYPE;
  v_acordo_collector uuid;
  v_linha record;
  v_qtd integer := 0;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Só o gestor troca para quem conta um pagamento.';
  END IF;
  IF v_autor IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;
  IF p_credito_para IS NULL THEN
    RAISE EXCEPTION 'Escolha para quem conta o pagamento.';
  END IF;
  IF length(btrim(COALESCE(p_motivo, ''))) = 0 THEN
    RAISE EXCEPTION 'Informe o motivo da troca.';
  END IF;

  SELECT * INTO v_pg FROM public.acordo_pagamentos WHERE id = p_acordo_pagamento_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pagamento de acordo não encontrado.';
  END IF;
  IF v_pg.estorno_de IS NOT NULL THEN
    RAISE EXCEPTION 'Estorno segue o pagamento original: troque pelo original.';
  END IF;
  IF v_pg.collector_id IS NOT DISTINCT FROM p_credito_para THEN
    RAISE EXCEPTION 'O pagamento já conta para essa pessoa.';
  END IF;

  SELECT a.collector_id INTO v_acordo_collector
  FROM public.acordos a
  JOIN public.acordo_parcelas ap ON ap.acordo_id = a.id
  WHERE ap.id = v_pg.acordo_parcela_id;

  IF p_credito_para IS DISTINCT FROM v_acordo_collector
     AND p_credito_para IS DISTINCT FROM v_autor
     AND p_credito_para IS DISTINCT FROM v_pg.registrado_por_id THEN
    RAISE EXCEPTION 'O pagamento só pode contar para o responsável do acordo, para quem registrou ou para você.';
  END IF;

  PERFORM set_config('app.corrigindo_credito_acordo', 'on', true);

  FOR v_linha IN
    SELECT id, collector_id FROM public.acordo_pagamentos
    WHERE (id = v_pg.id OR estorno_de = v_pg.id)
      AND collector_id IS DISTINCT FROM p_credito_para
    FOR UPDATE
  LOOP
    UPDATE public.acordo_pagamentos SET collector_id = p_credito_para
    WHERE id = v_linha.id;

    INSERT INTO public.acordo_pagamentos_credito_correcoes (
      acordo_pagamento_id, de_collector_id, para_collector_id, motivo, corrigido_por_id
    ) VALUES (
      v_linha.id, v_linha.collector_id, p_credito_para, btrim(p_motivo), v_autor
    );
    v_qtd := v_qtd + 1;
  END LOOP;

  PERFORM set_config('app.corrigindo_credito_acordo', 'off', true);

  RETURN v_qtd;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.corrigir_credito_pagamento_acordo(uuid, uuid, text)
  TO authenticated, service_role;
