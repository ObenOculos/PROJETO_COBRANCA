-- Contatos e apelido informados pelo cobrador (item 123, etapa 2).
--
-- ANTES: telefone, celular, celular1, celular2, email e apelido moravam só em
-- `clientes`, preenchidos pela importação e pelos syncs (Ciclone/SSÓtica só
-- preenchem campo vazio). Só o gestor podia alterar, não havia tela para isso,
-- e não ficava registrado quem trocou o quê. Com 4 espaços fixos de telefone,
-- número a mais era descartado.
--
-- AGORA:
--  * `clientes_contatos`: um contato por linha (telefone ou e-mail), com de
--    quem é (cliente, familiar, recado, trabalho), se tem WhatsApp, quem
--    cadastrou e quando. Contato errado NÃO se apaga: é marcado como "não
--    usar", com motivo, autor e data. Re-cadastrar o mesmo número depois
--    gera linha nova (o histórico fica).
--  * Os campos de `clientes` continuam sendo o cadastro da loja (os syncs não
--    mudam). Marcar um número DA LOJA como "não usar" grava aqui uma linha de
--    origem 'cadastro' já marcada -- a tela cruza pelo número.
--  * Apelido: o cobrador pode corrigir; cada troca vai para
--    `clientes_cadastro_alteracoes` (valor anterior, novo, quem, quando).
--
-- Escrita só pelas funções abaixo (carteira do cobrador ou gestor).

-- ------------------------------------------------------------ contatos
CREATE TABLE IF NOT EXISTS public.clientes_contatos (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_documento  text NOT NULL,
  tipo               text NOT NULL CHECK (tipo IN ('telefone', 'email')),
  -- telefone: só dígitos, com DDD; e-mail: minúsculo, sem espaços.
  valor              text NOT NULL CHECK (btrim(valor) <> ''),
  whatsapp           boolean NOT NULL DEFAULT false,
  de_quem            text NOT NULL DEFAULT 'cliente'
                     CHECK (de_quem IN ('cliente', 'familiar', 'recado', 'trabalho')),
  observacao         text,
  -- app: cadastrado pela tela; cadastro: linha criada só para marcar como
  -- "não usar" um número que veio do cadastro da loja.
  origem             text NOT NULL DEFAULT 'app' CHECK (origem IN ('app', 'cadastro')),
  criado_por         uuid NOT NULL REFERENCES public.users(id),
  criado_em          timestamptz NOT NULL DEFAULT now(),
  invalidado_em      timestamptz,
  invalidado_por     uuid REFERENCES public.users(id),
  invalidado_motivo  text,
  CONSTRAINT clientes_contatos_invalidacao_completa CHECK (
    (invalidado_em IS NULL AND invalidado_por IS NULL AND invalidado_motivo IS NULL)
    OR (invalidado_em IS NOT NULL AND invalidado_por IS NOT NULL
        AND nullif(btrim(invalidado_motivo), '') IS NOT NULL)
  ),
  CONSTRAINT clientes_contatos_cadastro_ja_invalidado CHECK (
    origem = 'app' OR invalidado_em IS NOT NULL
  )
);

COMMENT ON TABLE public.clientes_contatos IS
  'Contatos do cliente informados no app (telefone/e-mail), além do cadastro da loja em `clientes`. Não se apaga: contato errado é marcado (invalidado_*). Escrita só por adicionar_contato_cliente / invalidar_contato_cliente.';

CREATE INDEX IF NOT EXISTS clientes_contatos_documento_idx
  ON public.clientes_contatos (cliente_documento);
-- O mesmo contato ativo uma vez só por cliente.
CREATE UNIQUE INDEX IF NOT EXISTS clientes_contatos_ativo_unico
  ON public.clientes_contatos (cliente_documento, tipo, valor)
  WHERE invalidado_em IS NULL;

-- Fato não se reescreve: a única mudança permitida é marcar "não usar" uma vez.
CREATE OR REPLACE FUNCTION public.clientes_contatos_imutavel()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Contato não se apaga: marque como "não usar".';
  END IF;
  IF OLD.invalidado_em IS NOT NULL
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.cliente_documento IS DISTINCT FROM OLD.cliente_documento
     OR NEW.tipo IS DISTINCT FROM OLD.tipo
     OR NEW.valor IS DISTINCT FROM OLD.valor
     OR NEW.whatsapp IS DISTINCT FROM OLD.whatsapp
     OR NEW.de_quem IS DISTINCT FROM OLD.de_quem
     OR NEW.observacao IS DISTINCT FROM OLD.observacao
     OR NEW.origem IS DISTINCT FROM OLD.origem
     OR NEW.criado_por IS DISTINCT FROM OLD.criado_por
     OR NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
    RAISE EXCEPTION 'Contato não se altera: cadastre um novo e marque o antigo como "não usar".';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS clientes_contatos_imutavel ON public.clientes_contatos;
CREATE TRIGGER clientes_contatos_imutavel
  BEFORE UPDATE OR DELETE ON public.clientes_contatos
  FOR EACH ROW EXECUTE FUNCTION public.clientes_contatos_imutavel();

-- ------------------------------------------- alterações do cadastro
CREATE TABLE IF NOT EXISTS public.clientes_cadastro_alteracoes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_documento text NOT NULL,
  campo             text NOT NULL CHECK (campo IN ('apelido')),
  valor_anterior    text,
  valor_novo        text,
  alterado_por      uuid NOT NULL REFERENCES public.users(id),
  alterado_em       timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.clientes_cadastro_alteracoes IS
  'Histórico de alterações feitas no app em campos de `clientes` (hoje: apelido). Só entra linha nova.';

CREATE INDEX IF NOT EXISTS clientes_cadastro_alteracoes_documento_idx
  ON public.clientes_cadastro_alteracoes (cliente_documento);

CREATE OR REPLACE FUNCTION public.clientes_cadastro_alteracoes_imutavel()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  RAISE EXCEPTION 'Histórico de alterações do cadastro não se altera nem se apaga.';
END;
$$;

DROP TRIGGER IF EXISTS clientes_cadastro_alteracoes_imutavel ON public.clientes_cadastro_alteracoes;
CREATE TRIGGER clientes_cadastro_alteracoes_imutavel
  BEFORE UPDATE OR DELETE ON public.clientes_cadastro_alteracoes
  FOR EACH ROW EXECUTE FUNCTION public.clientes_cadastro_alteracoes_imutavel();

-- ------------------------------------------------------------------ RLS
ALTER TABLE public.clientes_contatos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes_cadastro_alteracoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS select_dono_ou_gestor ON public.clientes_contatos;
CREATE POLICY select_dono_ou_gestor ON public.clientes_contatos
  FOR SELECT TO authenticated
  USING (
    (SELECT app_current_user_type()) = 'manager'
    OR EXISTS (
      SELECT 1 FROM public."BANCO_DADOS" b
      WHERE b.documento = clientes_contatos.cliente_documento
        AND b.user_id = (SELECT app_current_user_id())
    )
  );

DROP POLICY IF EXISTS select_dono_ou_gestor ON public.clientes_cadastro_alteracoes;
CREATE POLICY select_dono_ou_gestor ON public.clientes_cadastro_alteracoes
  FOR SELECT TO authenticated
  USING (
    (SELECT app_current_user_type()) = 'manager'
    OR EXISTS (
      SELECT 1 FROM public."BANCO_DADOS" b
      WHERE b.documento = clientes_cadastro_alteracoes.cliente_documento
        AND b.user_id = (SELECT app_current_user_id())
    )
  );

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.clientes_contatos, public.clientes_cadastro_alteracoes
  FROM authenticated, anon;
GRANT SELECT ON public.clientes_contatos, public.clientes_cadastro_alteracoes
  TO authenticated;

-- ------------------------------------------------------- helpers
-- Telefone: só dígitos, sem DDI 55 na frente. E-mail: minúsculo, sem espaços.
CREATE OR REPLACE FUNCTION public.normalizar_contato(p_tipo text, p_valor text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN p_tipo = 'telefone' THEN
      CASE
        WHEN length(regexp_replace(coalesce(p_valor, ''), '\D', '', 'g')) > 11
             AND regexp_replace(coalesce(p_valor, ''), '\D', '', 'g') LIKE '55%'
          THEN substr(regexp_replace(p_valor, '\D', '', 'g'), 3)
        ELSE nullif(regexp_replace(coalesce(p_valor, ''), '\D', '', 'g'), '')
      END
    ELSE nullif(lower(regexp_replace(coalesce(p_valor, ''), '\s', '', 'g')), '')
  END;
$$;

-- Guarda comum: usuário logado e gestor, ou cliente na carteira dele.
CREATE OR REPLACE FUNCTION public.exigir_cliente_na_carteira(p_documento text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_usuario_id uuid := (SELECT app_current_user_id());
BEGIN
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' AND NOT EXISTS (
    SELECT 1 FROM public."BANCO_DADOS"
    WHERE documento = p_documento AND user_id = v_usuario_id
  ) THEN
    RAISE EXCEPTION 'Este cliente não está na sua carteira.';
  END IF;
  RETURN v_usuario_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.exigir_cliente_na_carteira(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------- adicionar contato
CREATE OR REPLACE FUNCTION public.adicionar_contato_cliente(
  p_documento text,
  p_tipo text,
  p_valor text,
  p_whatsapp boolean DEFAULT false,
  p_de_quem text DEFAULT 'cliente',
  p_observacao text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_usuario_id uuid := public.exigir_cliente_na_carteira(p_documento);
  v_valor text := public.normalizar_contato(p_tipo, p_valor);
  v_id uuid;
BEGIN
  IF p_tipo NOT IN ('telefone', 'email') THEN
    RAISE EXCEPTION 'Tipo de contato inválido.';
  END IF;
  IF v_valor IS NULL THEN
    RAISE EXCEPTION 'Informe o contato.';
  END IF;
  IF p_tipo = 'telefone' AND length(v_valor) NOT IN (10, 11) THEN
    RAISE EXCEPTION 'Telefone com DDD: 10 dígitos (fixo) ou 11 (celular).';
  END IF;
  IF p_tipo = 'email' AND v_valor !~ '^[^@]+@[^@]+\.[^@]+$' THEN
    RAISE EXCEPTION 'E-mail inválido.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('contato:' || p_documento));

  IF EXISTS (
    SELECT 1 FROM public.clientes_contatos
    WHERE cliente_documento = p_documento AND tipo = p_tipo
      AND valor = v_valor AND invalidado_em IS NULL
  ) THEN
    RAISE EXCEPTION 'Esse contato já está cadastrado.';
  END IF;

  INSERT INTO public.clientes_contatos (
    cliente_documento, tipo, valor, whatsapp, de_quem, observacao,
    origem, criado_por
  ) VALUES (
    p_documento, p_tipo, v_valor,
    coalesce(p_whatsapp, false) AND p_tipo = 'telefone',
    coalesce(nullif(p_de_quem, ''), 'cliente'),
    nullif(btrim(p_observacao), ''),
    'app', v_usuario_id
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- -------------------------------------------- marcar como "não usar"
-- Contato do app ativo: marca a própria linha. Número do cadastro da loja
-- (sem linha ativa aqui): grava uma linha de origem 'cadastro' já marcada.
CREATE OR REPLACE FUNCTION public.invalidar_contato_cliente(
  p_documento text,
  p_tipo text,
  p_valor text,
  p_motivo text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_usuario_id uuid := public.exigir_cliente_na_carteira(p_documento);
  v_valor text := public.normalizar_contato(p_tipo, p_valor);
  v_motivo text := nullif(btrim(p_motivo), '');
BEGIN
  IF p_tipo NOT IN ('telefone', 'email') OR v_valor IS NULL THEN
    RAISE EXCEPTION 'Contato inválido.';
  END IF;
  IF v_motivo IS NULL THEN
    RAISE EXCEPTION 'Informe o motivo.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('contato:' || p_documento));

  UPDATE public.clientes_contatos
  SET invalidado_em = now(), invalidado_por = v_usuario_id, invalidado_motivo = v_motivo
  WHERE cliente_documento = p_documento AND tipo = p_tipo
    AND valor = v_valor AND invalidado_em IS NULL;

  IF NOT FOUND THEN
    INSERT INTO public.clientes_contatos (
      cliente_documento, tipo, valor, origem, criado_por,
      invalidado_em, invalidado_por, invalidado_motivo
    ) VALUES (
      p_documento, p_tipo, v_valor, 'cadastro', v_usuario_id,
      now(), v_usuario_id, v_motivo
    );
  END IF;
END;
$$;

-- ------------------------------------------------------------- apelido
CREATE OR REPLACE FUNCTION public.definir_apelido_cliente(
  p_documento text,
  p_apelido text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_usuario_id uuid := public.exigir_cliente_na_carteira(p_documento);
  v_novo text := nullif(btrim(p_apelido), '');
  v_anterior text;
BEGIN
  SELECT apelido INTO v_anterior
  FROM public.clientes WHERE documento = p_documento
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cliente sem cadastro.';
  END IF;
  IF v_anterior IS NOT DISTINCT FROM v_novo THEN
    RETURN;
  END IF;

  UPDATE public.clientes SET apelido = v_novo WHERE documento = p_documento;
  INSERT INTO public.clientes_cadastro_alteracoes (
    cliente_documento, campo, valor_anterior, valor_novo, alterado_por
  ) VALUES (p_documento, 'apelido', v_anterior, v_novo, v_usuario_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.adicionar_contato_cliente(text, text, text, boolean, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.invalidar_contato_cliente(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.definir_apelido_cliente(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.normalizar_contato(text, text) TO authenticated;
