-- Histórico de recebimentos: separar "baixa do Ciclone" de "edição manual"
-- (07/12/2026, pedido do usuário no histórico do cliente 102079).
--
-- Até aqui toda alteração sem `cobranca.origem` virava 'erp_ou_manual' --
-- a atualização do Ciclone (REST com a chave de serviço) e uma edição feita
-- à mão caíam no mesmo balde. Agora, sem `cobranca.origem`:
--   * chave de serviço + cabeçalho X-Cobranca-Origem: ciclone -> 'ciclone'
--     (scripts/ciclone/sync_financeiro.py manda o cabeçalho);
--   * chave de serviço sem o cabeçalho                     -> 'script'
--   * usuário logado no app (authenticated)                 -> 'edicao_app'
--   * sem login (SQL Editor, migration, psql)               -> 'edicao_banco'
-- O cabeçalho só vale com a chave de serviço: usuário do app não consegue se
-- passar pelo Ciclone. Quem alterou pelo app fica em registrado_por_id.
-- Linhas antigas continuam 'erp_ou_manual' (fato registrado não se reescreve).
--
-- Corpos copiados de produção (pg_get_functiondef, 07/12) e acrescidos só da
-- origem e de registrado_por_id.

ALTER TABLE public.recebimentos_historico
  ADD COLUMN IF NOT EXISTS registrado_por_id uuid;

COMMENT ON COLUMN public.recebimentos_historico.registrado_por_id IS
  'Usuário do app que fez a alteração (origem edicao_app ou rotinas do app). Nulo em scripts e no banco.';

ALTER TABLE public.recebimentos_historico
  DROP CONSTRAINT recebimentos_historico_origem_check;
ALTER TABLE public.recebimentos_historico
  ADD CONSTRAINT recebimentos_historico_origem_check CHECK (origem = ANY (ARRAY[
    'app', 'erp_ou_manual', 'foto_inicial', 'acordo', 'acordo_cancelado',
    'ssotica', 'estorno', 'ciclone', 'script', 'edicao_app', 'edicao_banco'
  ]));

CREATE OR REPLACE FUNCTION public._recebimentos_origem_padrao()
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_papel text;
  v_cabecalho text;
BEGIN
  BEGIN
    v_papel := NULLIF(current_setting('request.jwt.claims', true), '')::json->>'role';
  EXCEPTION WHEN others THEN
    v_papel := NULL;
  END;
  BEGIN
    v_cabecalho := lower(NULLIF(current_setting('request.headers', true), '')::json->>'x-cobranca-origem');
  EXCEPTION WHEN others THEN
    v_cabecalho := NULL;
  END;

  IF v_papel = 'service_role' THEN
    RETURN CASE WHEN v_cabecalho = 'ciclone' THEN 'ciclone' ELSE 'script' END;
  ELSIF v_papel = 'authenticated' THEN
    RETURN 'edicao_app';
  END IF;
  RETURN 'edicao_banco';
END;
$function$;

REVOKE ALL ON FUNCTION public._recebimentos_origem_padrao() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_recebimentos_historico_ins()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.recebimentos_historico (
    id_parcela, documento, chave_venda,
    recebido_antes, recebido_depois, desconto_antes, desconto_depois,
    data_de_recebimento, origem, sale_payment_id, cobrador_carteira_id,
    registrado_por_id
  )
  SELECT
    n.id_parcela,
    n.documento,
    COALESCE(n.numero_titulo, n.venda_n, 0),
    0,
    n.valor_recebido,
    0,
    n.desconto,
    n.data_de_recebimento,
    COALESCE(NULLIF(current_setting('cobranca.origem', true), ''), public._recebimentos_origem_padrao()),
    NULLIF(current_setting('cobranca.sale_payment_id', true), '')::uuid,
    n.user_id,
    public.app_current_user_id()
  FROM novas n
  WHERE COALESCE(n.valor_recebido, 0) <> 0
     OR COALESCE(n.desconto, 0) <> 0;

  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_recebimentos_historico_upd()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.recebimentos_historico (
    id_parcela, documento, chave_venda,
    recebido_antes, recebido_depois, desconto_antes, desconto_depois,
    data_de_recebimento, origem, sale_payment_id, cobrador_carteira_id,
    acordo_pagamento_id, registrado_por_id
  )
  SELECT
    n.id_parcela,
    n.documento,
    COALESCE(n.numero_titulo, n.venda_n, 0),
    o.valor_recebido,
    n.valor_recebido,
    o.desconto,
    n.desconto,
    n.data_de_recebimento,
    COALESCE(NULLIF(current_setting('cobranca.origem', true), ''), public._recebimentos_origem_padrao()),
    NULLIF(current_setting('cobranca.sale_payment_id', true), '')::uuid,
    n.user_id,
    NULLIF(current_setting('cobranca.acordo_pagamento_id', true), '')::uuid,
    public.app_current_user_id()
  FROM novas n
  JOIN antigas o ON o.id_parcela = n.id_parcela
  WHERE COALESCE(o.valor_recebido, 0)
          IS DISTINCT FROM COALESCE(n.valor_recebido, 0)
     OR COALESCE(o.desconto, 0)
          IS DISTINCT FROM COALESCE(n.desconto, 0);

  RETURN NULL;
END;
$function$;
