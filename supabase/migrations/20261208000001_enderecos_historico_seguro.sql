-- Endereço do cliente: histórico protegido, com origem e autor (item 123, etapa 1).
--
-- PROBLEMAS (conferidos em produção em 08/12):
--  1. `enderecos_historico` ainda tinha a política ampla da etapa 2a
--     (`authenticated_full_access`, ALL, true): qualquer usuário logado lia o
--     endereço de todos os clientes e podia ALTERAR ou APAGAR o histórico
--     direto pela API, pulando a trava de carteira de `update_client_address`.
--  2. 11 clientes com DOIS endereços `is_atual` (carga dupla de 24/07, mesmo
--     milissegundo). Nada no banco impedia; a tela escolhia um pela data.
--  3. O histórico não dizia de onde veio cada endereço (cobrador, sistema da
--     loja ou importação) nem quem alterou ou por quê. Sem isso não dá para
--     decidir se o endereço novo do Ciclone pode substituir o atual (etapa 3).
--  4. Sobrava uma sobrecarga antiga de 7 argumentos de `update_client_address`
--     sem guarda nenhuma (só postgres/service_role executavam, mas era lixo
--     perigoso para um GRANT futuro).
--
-- REGRA NOVA: histórico é fato. Só entra linha nova; a única alteração
-- permitida é a linha atual deixar de ser atual (is_atual true -> false), e
-- nada se apaga. Escrita só pelas funções SECURITY DEFINER.

-- ---------------------------------------------------------------- colunas
ALTER TABLE public.enderecos_historico
  ADD COLUMN IF NOT EXISTS origem       text,
  ADD COLUMN IF NOT EXISTS alterado_por uuid REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS motivo       text;

-- Origem das linhas antigas (heurística, não havia registro):
--   linha atual de cliente que tem linha arquivada antes dela = veio do
--   botão "Atualizar Endereço" (a função arquiva o anterior e grava o novo);
--   o resto veio das cargas/importações.
UPDATE public.enderecos_historico h
SET origem = 'app'
WHERE h.origem IS NULL
  AND h.is_atual
  AND EXISTS (
    SELECT 1 FROM public.enderecos_historico a
    WHERE a.cliente_documento = h.cliente_documento
      AND NOT a.is_atual
      AND a.created_at < h.created_at
  );
UPDATE public.enderecos_historico SET origem = 'importacao' WHERE origem IS NULL;

-- Linha inserida sem origem (ex.: importar_parcelas_ssotica, que grava o 1º
-- endereço de cliente novo) conta como importação.
ALTER TABLE public.enderecos_historico
  ALTER COLUMN origem SET DEFAULT 'importacao',
  ALTER COLUMN origem SET NOT NULL;

ALTER TABLE public.enderecos_historico
  DROP CONSTRAINT IF EXISTS enderecos_historico_origem_check;
ALTER TABLE public.enderecos_historico
  ADD CONSTRAINT enderecos_historico_origem_check
  CHECK (origem IN ('app', 'erp', 'importacao'));

COMMENT ON COLUMN public.enderecos_historico.origem IS
  'De onde veio o endereço: app (cobrador/gestor pela tela), erp (mudança vinda do Ciclone/SSÓtica nas parcelas) ou importacao (cargas e 1º endereço de cliente novo). Endereço de origem app não é substituído pelo ERP.';
COMMENT ON COLUMN public.enderecos_historico.alterado_por IS
  'Usuário do app que informou o endereço (origem app). NULL nas cargas automáticas e nas linhas anteriores a 08/12.';
COMMENT ON COLUMN public.enderecos_historico.motivo IS
  'Por que o endereço mudou, informado na tela (ex.: Mudou de endereço, Estava errado).';

-- ------------------------------------------------- um endereço atual só
-- Nos duplicados, fica atual a linha mais nova (são cópias da mesma carga).
UPDATE public.enderecos_historico h
SET is_atual = false
WHERE h.is_atual
  AND EXISTS (
    SELECT 1 FROM public.enderecos_historico o
    WHERE o.cliente_documento = h.cliente_documento
      AND o.is_atual
      AND (o.created_at, o.id) > (h.created_at, h.id)
  );

CREATE UNIQUE INDEX IF NOT EXISTS enderecos_historico_um_atual
  ON public.enderecos_historico (cliente_documento)
  WHERE is_atual;

-- -------------------------------------------------- histórico imutável
CREATE OR REPLACE FUNCTION public.enderecos_historico_imutavel()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Histórico de endereço não se apaga.';
  END IF;
  -- UPDATE: só "deixar de ser atual".
  IF NEW.id                IS DISTINCT FROM OLD.id
     OR NEW.cliente_documento IS DISTINCT FROM OLD.cliente_documento
     OR NEW.logradouro     IS DISTINCT FROM OLD.logradouro
     OR NEW.numero         IS DISTINCT FROM OLD.numero
     OR NEW.complemento    IS DISTINCT FROM OLD.complemento
     OR NEW.bairro         IS DISTINCT FROM OLD.bairro
     OR NEW.cidade         IS DISTINCT FROM OLD.cidade
     OR NEW.estado         IS DISTINCT FROM OLD.estado
     OR NEW.cep            IS DISTINCT FROM OLD.cep
     OR NEW.created_at     IS DISTINCT FROM OLD.created_at
     OR NEW.origem         IS DISTINCT FROM OLD.origem
     OR NEW.alterado_por   IS DISTINCT FROM OLD.alterado_por
     OR NEW.motivo         IS DISTINCT FROM OLD.motivo
     OR (NEW.is_atual AND NOT OLD.is_atual) THEN
    RAISE EXCEPTION 'Histórico de endereço não se altera: grave um endereço novo.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enderecos_historico_imutavel ON public.enderecos_historico;
CREATE TRIGGER enderecos_historico_imutavel
  BEFORE UPDATE OR DELETE ON public.enderecos_historico
  FOR EACH ROW EXECUTE FUNCTION public.enderecos_historico_imutavel();

-- ------------------------------------------------------------------ RLS
-- Leitura: gestor ou cobrador que tem o cliente na carteira (mesma regra de
-- `clientes`). Escrita: nenhuma política -- só pelas funções SECURITY
-- DEFINER (update_client_address, importar_parcelas_ssotica e a da etapa 3).
DROP POLICY IF EXISTS "authenticated_full_access" ON public.enderecos_historico;
DROP POLICY IF EXISTS "Allow authenticated user to view addresses" ON public.enderecos_historico;
DROP POLICY IF EXISTS "Allow authenticated user to insert new addresses" ON public.enderecos_historico;
DROP POLICY IF EXISTS "Allow authenticated user to update addresses" ON public.enderecos_historico;
DROP POLICY IF EXISTS select_dono_ou_gestor ON public.enderecos_historico;

CREATE POLICY select_dono_ou_gestor ON public.enderecos_historico
  FOR SELECT TO authenticated
  USING (
    (SELECT app_current_user_type()) = 'manager'
    OR EXISTS (
      SELECT 1 FROM public."BANCO_DADOS" b
      WHERE b.documento = enderecos_historico.cliente_documento
        AND b.user_id = (SELECT app_current_user_id())
    )
  );

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.enderecos_historico FROM authenticated, anon;

-- ---------------------------------------------- função de atualização
DROP FUNCTION IF EXISTS public.update_client_address(text, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.update_client_address(text, text, text, text, text, text, text, text);

-- Corpo de produção (08/12) + origem/autor/motivo, trava por cliente (duas
-- gravações ao mesmo tempo geravam dois "atuais") e normalização (espaços,
-- vazio vira NULL, UF maiúscula, CEP só dígitos). Mesmo endereço do atual:
-- não grava nada (evita linha repetida no histórico).
CREATE FUNCTION public.update_client_address(
  p_cliente_documento text,
  p_logradouro text,
  p_numero text,
  p_bairro text,
  p_cidade text,
  p_estado text,
  p_cep text,
  p_complemento text DEFAULT NULL,
  p_motivo text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario_id uuid := (SELECT app_current_user_id());
  v_atual public.enderecos_historico%ROWTYPE;
  v_original record;
  v_logradouro text := nullif(btrim(p_logradouro), '');
  v_numero text := nullif(btrim(p_numero), '');
  v_complemento text := nullif(btrim(p_complemento), '');
  v_bairro text := nullif(btrim(p_bairro), '');
  v_cidade text := nullif(btrim(p_cidade), '');
  v_estado text := upper(nullif(btrim(p_estado), ''));
  v_cep text := nullif(regexp_replace(coalesce(p_cep, ''), '\D', '', 'g'), '');
BEGIN
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' AND NOT EXISTS (
    SELECT 1 FROM public."BANCO_DADOS"
    WHERE documento = p_cliente_documento AND user_id = v_usuario_id
  ) THEN
    RAISE EXCEPTION 'Este cliente não está na sua carteira.';
  END IF;
  IF v_logradouro IS NULL OR v_cidade IS NULL THEN
    RAISE EXCEPTION 'Informe ao menos a rua e a cidade.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('endereco:' || p_cliente_documento));

  SELECT * INTO v_atual
  FROM public.enderecos_historico
  WHERE cliente_documento = p_cliente_documento AND is_atual;

  IF FOUND THEN
    IF v_atual.logradouro IS NOT DISTINCT FROM v_logradouro
       AND v_atual.numero IS NOT DISTINCT FROM v_numero
       AND v_atual.complemento IS NOT DISTINCT FROM v_complemento
       AND v_atual.bairro IS NOT DISTINCT FROM v_bairro
       AND v_atual.cidade IS NOT DISTINCT FROM v_cidade
       AND v_atual.estado IS NOT DISTINCT FROM v_estado
       AND regexp_replace(coalesce(v_atual.cep, ''), '\D', '', 'g') = coalesce(v_cep, '') THEN
      RETURN;
    END IF;
    UPDATE public.enderecos_historico SET is_atual = false WHERE id = v_atual.id;
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.enderecos_historico WHERE cliente_documento = p_cliente_documento
  ) THEN
    -- Primeira alteração: arquiva o endereço das parcelas antes do novo.
    SELECT endereco, numero, bairro, cidade, estado, cep, complemento
    INTO v_original
    FROM public."BANCO_DADOS"
    WHERE documento = p_cliente_documento
      AND endereco IS NOT NULL
    ORDER BY data_lancamento DESC, id_parcela DESC
    LIMIT 1;

    IF FOUND THEN
      INSERT INTO public.enderecos_historico (
        cliente_documento, logradouro, numero, bairro, cidade, estado,
        cep, complemento, is_atual, created_at, origem
      ) VALUES (
        p_cliente_documento, v_original.endereco, v_original.numero,
        v_original.bairro, v_original.cidade, v_original.estado,
        v_original.cep, v_original.complemento, false,
        now() - interval '1 second', 'importacao'
      );
    END IF;
  END IF;

  INSERT INTO public.enderecos_historico (
    cliente_documento, logradouro, numero, bairro, cidade, estado,
    cep, complemento, is_atual, origem, alterado_por, motivo
  ) VALUES (
    p_cliente_documento, v_logradouro, v_numero, v_bairro, v_cidade,
    v_estado, v_cep, v_complemento, true, 'app', v_usuario_id,
    nullif(btrim(p_motivo), '')
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.update_client_address(text, text, text, text, text, text, text, text, text)
  TO authenticated;
