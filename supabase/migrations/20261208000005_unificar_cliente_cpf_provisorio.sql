-- ============================================================================
-- Cliente com CPF provisório (000.000..., controle interno da planilha
-- CLIENTES_E_APELIDO, nunca cadastrado na SSÓtica) que ganhou o CPF real.
--
-- Caso de 08/12/2026: o cliente da SSÓtica (Cliente ID 24498974) passou a ter
-- o CPF real; a venda nova (02/12) entrou no app com ele e criou um 2º
-- cadastro. A sincronização do cadastro da SSÓtica recusou ligar o Cliente ID
-- ao cadastro novo (clientes_codigo_cliente_ssotica_uk), e as parcelas do
-- cliente ficaram divididas entre duas fichas. Autorizado pelo usuário
-- ("caso achar o CPF de verdade, pode fazer a correção"); evidência: a base
-- da SSÓtica de 08/12 traz o CPF real no mesmo Cliente ID.
--
-- O que muda:
--  * BANCO_DADOS: parcelas do provisório passam para o CPF real (o gatilho de
--    saldo recalcula os dois lados; recebimentos_historico NÃO ganha linha,
--    pois valor/desconto não mudam). A importação da SSÓtica nunca reescreve o
--    documento de parcela existente, então a correção não é desfeita.
--  * clientes: o Cliente ID sai do provisório e vai para o real; campos de
--    cadastro vazios no real são completados com os do provisório. O cadastro
--    provisório NÃO é apagado (fica sem parcelas, fora das listas).
--  * Histórico (recebimentos_historico, enderecos_historico) fica como foi
--    registrado: fato histórico não se reescreve.
--  * clientes_unificacoes: registro da correção (quem, quando, por quê).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.clientes_unificacoes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  documento_origem   text NOT NULL,
  documento_destino  text NOT NULL REFERENCES public.clientes(documento),
  motivo             text NOT NULL,
  evidencia          text NOT NULL,
  parcelas_movidas   integer NOT NULL,
  campos_completados text[] NOT NULL DEFAULT '{}',
  codigo_ssotica     text,
  feito_por          uuid,
  feito_em           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clientes_unificacoes_origem_provisoria CHECK (documento_origem LIKE '000.000%'),
  CONSTRAINT clientes_unificacoes_destino_diferente CHECK (documento_origem <> documento_destino)
);

COMMENT ON TABLE public.clientes_unificacoes IS
  'Registro de cadastros com CPF provisório (000.000...) unificados no CPF real. Só inserção.';

CREATE OR REPLACE FUNCTION public.trg_clientes_unificacoes_imutavel()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  RAISE EXCEPTION 'clientes_unificacoes é só inserção (correção é registro novo).';
END;
$$;

DROP TRIGGER IF EXISTS clientes_unificacoes_imutavel ON public.clientes_unificacoes;
CREATE TRIGGER clientes_unificacoes_imutavel
  BEFORE UPDATE OR DELETE ON public.clientes_unificacoes
  FOR EACH ROW EXECUTE FUNCTION public.trg_clientes_unificacoes_imutavel();

ALTER TABLE public.clientes_unificacoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS select_gestor ON public.clientes_unificacoes;
CREATE POLICY select_gestor ON public.clientes_unificacoes
  FOR SELECT TO authenticated
  USING (public.app_current_user_type() = 'manager');
REVOKE INSERT, UPDATE, DELETE ON public.clientes_unificacoes FROM anon, authenticated;

-- ------------------------------------------------------------ o caso de 08/12
DO $$
DECLARE
  -- Pelos ids internos de `clientes` (sem CPF no repositório).
  v_id_origem  constant bigint := 10549;
  v_id_destino constant bigint := 20926;
  v_codigo     constant text := '24498974';
  v_origem  text;
  v_destino text;
  o public.clientes;
  d public.clientes;
  v_parcelas integer;
  v_campos text[] := '{}';
  v_outros integer;
BEGIN
  SELECT * INTO o FROM public.clientes WHERE id = v_id_origem;
  SELECT * INTO d FROM public.clientes WHERE id = v_id_destino;

  IF o.id IS NULL OR d.id IS NULL THEN
    RAISE EXCEPTION 'Cadastro de origem ou destino não encontrado.';
  END IF;
  v_origem := o.documento;
  v_destino := d.documento;
  IF v_origem NOT LIKE '000.000%' OR v_destino LIKE '000.000%' THEN
    RAISE EXCEPTION 'Origem precisa ser CPF provisório e destino, CPF real.';
  END IF;
  -- Rodar de novo não faz nada.
  IF EXISTS (SELECT 1 FROM public.clientes_unificacoes
             WHERE documento_origem = v_origem AND documento_destino = v_destino) THEN
    RAISE NOTICE 'Já unificado.';
    RETURN;
  END IF;
  IF upper(btrim(o.nome)) IS DISTINCT FROM upper(btrim(d.nome)) THEN
    RAISE EXCEPTION 'Nomes diferentes entre os dois cadastros: conferir antes.';
  END IF;
  IF o.codigo_cliente_ssotica IS DISTINCT FROM v_codigo
     OR d.codigo_cliente_ssotica IS NOT NULL THEN
    RAISE EXCEPTION 'Cliente ID da SSÓtica não está como na leitura de 08/12: conferir antes.';
  END IF;

  -- Nada de cobrança em andamento no provisório (lido em 08/12: só parcelas
  -- pagas, sem acordo, visita, pedido ou pagamento pelo app).
  SELECT (SELECT count(*) FROM public.acordos WHERE client_document = v_origem)
       + (SELECT count(*) FROM public.scheduled_visits WHERE client_document = v_origem)
       + (SELECT count(*) FROM public.sale_payments WHERE client_document = v_origem)
       + (SELECT count(*) FROM public.authorization_history WHERE client_document = v_origem)
       + (SELECT count(*) FROM public.pedidos_desconto WHERE documento = v_origem)
       + (SELECT count(*) FROM public.atribuicoes_pagamento WHERE documento = v_origem)
       + (SELECT count(*) FROM public."BANCO_DADOS" WHERE documento = v_origem
            AND (user_id IS NOT NULL
                 OR lower(trim(COALESCE(status, ''))) NOT IN ('pago', 'cancelado', 'renegociado')))
    INTO v_outros;
  IF v_outros > 0 THEN
    RAISE EXCEPTION 'O cadastro provisório tem cobrança em andamento (% registros): conferir antes.', v_outros;
  END IF;

  UPDATE public."BANCO_DADOS" SET documento = v_destino WHERE documento = v_origem;
  GET DIAGNOSTICS v_parcelas = ROW_COUNT;

  -- Cliente ID: tira do provisório antes (índice único) e passa ao real.
  UPDATE public.clientes SET codigo_cliente_ssotica = NULL WHERE id = o.id;

  IF d.data_nascimento IS NULL AND o.data_nascimento IS NOT NULL THEN v_campos := array_append(v_campos, 'data_nascimento'); END IF;
  IF COALESCE(d.apelido, '') = '' AND COALESCE(o.apelido, '') <> '' THEN v_campos := array_append(v_campos, 'apelido'); END IF;
  IF COALESCE(d.telefone, '') = '' AND COALESCE(o.telefone, '') <> '' THEN v_campos := array_append(v_campos, 'telefone'); END IF;
  IF COALESCE(d.celular, '') = '' AND COALESCE(o.celular, '') <> '' THEN v_campos := array_append(v_campos, 'celular'); END IF;
  IF COALESCE(d.celular1, '') = '' AND COALESCE(o.celular1, '') <> '' THEN v_campos := array_append(v_campos, 'celular1'); END IF;
  IF COALESCE(d.celular2, '') = '' AND COALESCE(o.celular2, '') <> '' THEN v_campos := array_append(v_campos, 'celular2'); END IF;
  IF COALESCE(d.email, '') = '' AND COALESCE(o.email, '') <> '' THEN v_campos := array_append(v_campos, 'email'); END IF;
  IF COALESCE(d.loja_cadastro_ssotica, '') = '' AND COALESCE(o.loja_cadastro_ssotica, '') <> '' THEN v_campos := array_append(v_campos, 'loja_cadastro_ssotica'); END IF;
  IF COALESCE(d.observacao_ssotica, '') = '' AND COALESCE(o.observacao_ssotica, '') <> '' THEN v_campos := array_append(v_campos, 'observacao_ssotica'); END IF;

  UPDATE public.clientes SET
    codigo_cliente_ssotica = v_codigo,
    data_nascimento       = COALESCE(d.data_nascimento, o.data_nascimento),
    apelido               = COALESCE(NULLIF(d.apelido, ''), NULLIF(o.apelido, '')),
    telefone              = COALESCE(NULLIF(d.telefone, ''), NULLIF(o.telefone, '')),
    celular               = COALESCE(NULLIF(d.celular, ''), NULLIF(o.celular, '')),
    celular1              = COALESCE(NULLIF(d.celular1, ''), NULLIF(o.celular1, '')),
    celular2              = COALESCE(NULLIF(d.celular2, ''), NULLIF(o.celular2, '')),
    email                 = COALESCE(NULLIF(d.email, ''), NULLIF(o.email, '')),
    loja_cadastro_ssotica = COALESCE(NULLIF(d.loja_cadastro_ssotica, ''), NULLIF(o.loja_cadastro_ssotica, '')),
    observacao_ssotica    = COALESCE(NULLIF(d.observacao_ssotica, ''), NULLIF(o.observacao_ssotica, ''))
  WHERE id = d.id;

  INSERT INTO public.clientes_unificacoes
    (documento_origem, documento_destino, motivo, evidencia, parcelas_movidas,
     campos_completados, codigo_ssotica, feito_por)
  VALUES
    (v_origem, v_destino,
     'CPF provisório (controle interno) substituído pelo CPF real; autorizado pelo usuário em 08/12/2026',
     'Base de clientes da SSÓtica de 08/12/2026: Cliente ID ' || v_codigo || ' com o CPF real; mesmo nome e mesma loja',
     v_parcelas, v_campos, v_codigo, NULL);

  RAISE NOTICE 'Unificado: % parcelas movidas; campos completados: %', v_parcelas, v_campos;
END;
$$;
