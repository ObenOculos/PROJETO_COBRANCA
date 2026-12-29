-- Rastreio de cheques recebidos de clientes (docs/PLANO_CHEQUES.md): cadastro
-- com foto, destino (fornecedor ou conta), entrega, devolucao. A situacao vem
-- do ultimo movimento; nada e apagado. NAO soma no recebido (o Ciclone ja
-- conta) e nao mexe na carteira.

-- ---------------------------------------------------------------------------
-- 1. Perfil "financeiro": so o modulo Financeiro.
-- ---------------------------------------------------------------------------
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_type_check;
ALTER TABLE public.users ADD CONSTRAINT users_type_check CHECK (type IN
  ('manager', 'collector', 'internal_collector', 'third_party_collector',
   'legal_collector', 'financeiro'));

-- Corpo de producao (pg_get_functiondef, 23/12/2026) + perfil novo.
CREATE OR REPLACE FUNCTION public.criar_usuario_com_login(p_name text, p_login text, p_type text, p_senha text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_name text := trim(coalesce(p_name, ''));
  v_login text := trim(coalesce(p_login, ''));
  v_base text;
  v_email text;
  v_sufixo integer := 2;
  v_user_id uuid := gen_random_uuid();
  v_auth_id uuid := gen_random_uuid();
BEGIN
  IF public.app_current_user_type() IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem criar usuários.'
      USING ERRCODE = '42501';
  END IF;

  IF v_name = '' OR v_login = '' THEN
    RAISE EXCEPTION 'Informe nome e login.';
  END IF;
  IF p_type IS NULL OR p_type NOT IN
     ('manager', 'collector', 'internal_collector', 'third_party_collector', 'legal_collector', 'financeiro') THEN
    RAISE EXCEPTION 'Perfil inválido.';
  END IF;
  IF p_senha IS NULL OR length(p_senha) < 6 THEN
    RAISE EXCEPTION 'A senha precisa ter pelo menos 6 caracteres.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.users WHERE lower(login) = lower(v_login)) THEN
    RAISE EXCEPTION 'Já existe um usuário com o login "%".', v_login;
  END IF;

  -- slug: sem acento, minusculo, so [a-z0-9._-]
  v_base := lower(translate(v_login,
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'));
  v_base := regexp_replace(v_base, '[^a-z0-9._-]+', '-', 'g');
  v_base := regexp_replace(v_base, '-+', '-', 'g');
  v_base := regexp_replace(v_base, '^-|-$', '', 'g');
  IF v_base = '' THEN
    v_base := 'usuario';
  END IF;
  v_email := v_base || '@collectors.internal';
  WHILE EXISTS (SELECT 1 FROM auth.users WHERE email = v_email)
     OR EXISTS (SELECT 1 FROM public.users WHERE auth_email = v_email) LOOP
    v_email := v_base || '-' || v_sufixo || '@collectors.internal';
    v_sufixo := v_sufixo + 1;
  END LOOP;

  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, is_sso_user, is_anonymous,
    confirmation_token, recovery_token, email_change_token_new,
    email_change, email_change_token_current, phone_change,
    phone_change_token, reauthentication_token
  ) VALUES (
    '00000000-0000-0000-0000-000000000000', v_auth_id, 'authenticated',
    'authenticated', v_email,
    extensions.crypt(p_senha, extensions.gen_salt('bf')),
    now(),
    '{"provider": "email", "providers": ["email"]}'::jsonb,
    jsonb_build_object('email_verified', true, 'legacy_login', v_login,
                       'legacy_user_id', v_user_id),
    now(), now(), false, false,
    '', '', '', '', '', '', '', ''
  );

  INSERT INTO auth.identities (
    provider_id, user_id, identity_data, provider, created_at, updated_at
  ) VALUES (
    v_auth_id::text, v_auth_id,
    jsonb_build_object('sub', v_auth_id::text, 'email', v_email,
                       'email_verified', false, 'phone_verified', false),
    'email', now(), now()
  );

  INSERT INTO public.users (id, name, login, type, auth_user_id, auth_email)
  VALUES (v_user_id, v_name, v_login, p_type, v_auth_id, v_email);

  RETURN v_user_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 2. Tabelas (leitura: gestor e financeiro; escrita so pelas funcoes)
-- ---------------------------------------------------------------------------
CREATE TABLE public.cheque_destinos (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo        text NOT NULL CHECK (tipo IN ('fornecedor', 'conta')),
  nome        text NOT NULL CHECK (length(trim(nome)) >= 2),
  codigo_erp  text,
  ativo       boolean NOT NULL DEFAULT true,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tipo, codigo_erp)
);
CREATE UNIQUE INDEX cheque_destinos_nome_uk ON public.cheque_destinos (tipo, lower(trim(nome)));
COMMENT ON TABLE public.cheque_destinos IS
  'Para onde um cheque pode ir: fornecedor ou conta da empresa. codigo_erp = codigo no Ciclone.';

CREATE TABLE public.cheques (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_documento  text NOT NULL,
  cliente_nome       text NOT NULL,
  emissor_nome       text NOT NULL,
  emissor_documento  text,
  banco              text,
  agencia            text,
  conta              text,
  numero             text NOT NULL,
  valor              numeric(14,2) NOT NULL CHECK (valor > 0),
  vencimento         date NOT NULL,
  remetente          text NOT NULL,
  observacao         text,
  foto_frente        text NOT NULL,
  foto_verso         text,
  criado_por         uuid NOT NULL REFERENCES public.users(id),
  criado_em          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cheques_vencimento_idx ON public.cheques (vencimento, id);
CREATE INDEX cheques_cliente_idx ON public.cheques (cliente_documento);
COMMENT ON TABLE public.cheques IS
  'Cheque recebido de cliente (rastreio do papel). Nao soma no recebido. Situacao = ultimo cheque_movimentos.';

CREATE TABLE public.cheque_movimentos (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cheque_id     uuid NOT NULL REFERENCES public.cheques(id),
  tipo          text NOT NULL CHECK (tipo IN ('cadastrado', 'destino_definido',
                  'entregue', 'depositado', 'devolvido', 'cancelado', 'corrigido')),
  destino_id    bigint REFERENCES public.cheque_destinos(id),
  destino_tipo  text,
  destino_nome  text,
  data_fato     date NOT NULL,
  detalhe       text,
  -- corrigido: valores de antes da correcao
  dados         jsonb,
  usuario_id    uuid NOT NULL REFERENCES public.users(id),
  criado_em     timestamptz NOT NULL DEFAULT now(),
  CHECK (tipo <> 'destino_definido' OR destino_id IS NOT NULL)
);
CREATE INDEX cheque_movimentos_cheque_idx ON public.cheque_movimentos (cheque_id, id DESC);
COMMENT ON TABLE public.cheque_movimentos IS
  'Linha do tempo do cheque. So INSERT, pelas funcoes. "corrigido" nao muda a situacao.';

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cheque_destinos', 'cheques', 'cheque_movimentos']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format($p$
      CREATE POLICY leitura_financeiro ON public.%I
        FOR SELECT TO authenticated
        USING ((SELECT public.app_current_user_type()) IN ('manager', 'financeiro'))$p$, t);
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Fotos: area privada. Entra foto nova; ninguem troca nem apaga pelo app.
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('cheques', 'cheques', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY cheques_foto_envio ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'cheques'
    AND (SELECT public.app_current_user_type()) IN ('manager', 'financeiro'));
CREATE POLICY cheques_foto_leitura ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'cheques'
    AND (SELECT public.app_current_user_type()) IN ('manager', 'financeiro'));

-- ---------------------------------------------------------------------------
-- 4. Funcoes internas (sem acesso pela API)
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.cheque_hoje() RETURNS date
LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date $function$;

-- Regra unica da situacao. Compensado: 60 dias do vencimento, ja entregue ou
-- depositado e sem devolucao marcada. E presuncao: o banco nao avisa o app.
CREATE FUNCTION public.cheque_situacao(p_tipo text, p_vencimento date) RETURNS text
LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN p_tipo = 'cadastrado' THEN 'aguardando_destino'
    WHEN p_tipo IN ('entregue', 'depositado')
         AND p_vencimento + 60 <= public.cheque_hoje() THEN 'compensado'
    ELSE p_tipo
  END
$function$;

CREATE FUNCTION public.cheque_exigir_perfil(p_so_gestor boolean) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_tipo text := public.app_current_user_type();
BEGIN
  IF v_tipo IS DISTINCT FROM 'manager'
     AND (p_so_gestor OR v_tipo IS DISTINCT FROM 'financeiro') THEN
    RAISE EXCEPTION '%', CASE WHEN p_so_gestor
      THEN 'Só o gestor pode fazer isso.'
      ELSE 'Sem permissão para mexer nos cheques.' END
      USING ERRCODE = '42501';
  END IF;
  RETURN public.app_current_user_id();
END;
$function$;

-- Trava o cheque (duas pessoas ao mesmo tempo) e devolve a situacao atual.
CREATE FUNCTION public.cheque_travar(p_cheque uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_vencimento date;
  v_tipo text;
BEGIN
  SELECT vencimento INTO v_vencimento FROM public.cheques WHERE id = p_cheque FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cheque não encontrado.';
  END IF;
  SELECT m.tipo INTO v_tipo FROM public.cheque_movimentos m
  WHERE m.cheque_id = p_cheque AND m.tipo <> 'corrigido'
  ORDER BY m.id DESC LIMIT 1;
  RETURN public.cheque_situacao(v_tipo, v_vencimento);
END;
$function$;

-- Mesmo cheque ja cadastrado (cancelado nao conta): mesmo numero e mesma conta
-- bancaria ou, se faltar banco/agencia/conta, mesmo cliente, valor e vencimento.
CREATE FUNCTION public.cheque_exigir_unico(
  p_ignorar uuid, p_documento text, p_numero text, p_banco text, p_agencia text,
  p_conta text, p_valor numeric, p_vencimento date
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('cheque:' || ltrim(p_numero, '0')));
  IF EXISTS (
    SELECT 1 FROM public.cheques c
    WHERE c.id IS DISTINCT FROM p_ignorar
      AND ltrim(c.numero, '0') = ltrim(p_numero, '0')
      AND ((lower(c.banco) = lower(p_banco) AND c.agencia = p_agencia AND c.conta = p_conta)
        OR (c.cliente_documento = p_documento AND c.valor = p_valor AND c.vencimento = p_vencimento))
      AND NOT EXISTS (SELECT 1 FROM public.cheque_movimentos m
                      WHERE m.cheque_id = c.id AND m.tipo = 'cancelado')
  ) THEN
    RAISE EXCEPTION 'Este cheque já está cadastrado.';
  END IF;
END;
$function$;

CREATE FUNCTION public.cheque_exigir_foto(p_caminho text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.objects
                 WHERE bucket_id = 'cheques' AND name = p_caminho) THEN
    RAISE EXCEPTION 'A foto não foi enviada. Tire a foto de novo.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.cheques
             WHERE foto_frente = p_caminho OR foto_verso = p_caminho) THEN
    RAISE EXCEPTION 'Esta foto já está em outro cheque.';
  END IF;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Funcoes do app
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.cadastrar_cheque(
  p_documento text, p_numero text, p_valor numeric, p_vencimento date,
  p_remetente text, p_foto_frente text, p_foto_verso text DEFAULT NULL,
  p_emissor_nome text DEFAULT NULL, p_emissor_documento text DEFAULT NULL,
  p_banco text DEFAULT NULL, p_agencia text DEFAULT NULL, p_conta text DEFAULT NULL,
  p_observacao text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario uuid := public.cheque_exigir_perfil(false);
  v_nome text;
  v_numero text := trim(coalesce(p_numero, ''));
  v_banco text := nullif(trim(p_banco), '');
  v_agencia text := nullif(trim(p_agencia), '');
  v_conta text := nullif(trim(p_conta), '');
  v_verso text := nullif(trim(p_foto_verso), '');
  v_id uuid;
BEGIN
  SELECT nome INTO v_nome FROM public.clientes WHERE documento = p_documento;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Escolha o cliente na lista.';
  END IF;
  IF v_numero = '' THEN RAISE EXCEPTION 'Informe o número do cheque.'; END IF;
  IF p_valor IS NULL OR p_valor <= 0 THEN RAISE EXCEPTION 'Informe o valor do cheque.'; END IF;
  IF p_vencimento IS NULL THEN RAISE EXCEPTION 'Informe o vencimento.'; END IF;
  IF p_vencimento NOT BETWEEN public.cheque_hoje() - 730 AND public.cheque_hoje() + 1825 THEN
    RAISE EXCEPTION 'Confira o ano do vencimento.';
  END IF;
  IF length(trim(coalesce(p_remetente, ''))) < 2 THEN
    RAISE EXCEPTION 'Informe quem entregou o cheque.';
  END IF;
  IF nullif(trim(p_foto_frente), '') IS NULL THEN
    RAISE EXCEPTION 'Tire a foto da frente do cheque.';
  END IF;
  PERFORM public.cheque_exigir_foto(p_foto_frente);
  IF v_verso IS NOT NULL THEN PERFORM public.cheque_exigir_foto(v_verso); END IF;
  PERFORM public.cheque_exigir_unico(NULL, p_documento, v_numero, v_banco, v_agencia,
                                     v_conta, p_valor, p_vencimento);

  INSERT INTO public.cheques (
    cliente_documento, cliente_nome, emissor_nome, emissor_documento, banco, agencia,
    conta, numero, valor, vencimento, remetente, observacao, foto_frente, foto_verso, criado_por
  ) VALUES (
    p_documento, coalesce(v_nome, p_documento),
    coalesce(nullif(trim(p_emissor_nome), ''), v_nome, p_documento),
    nullif(trim(p_emissor_documento), ''), v_banco, v_agencia, v_conta, v_numero, p_valor,
    p_vencimento, trim(p_remetente), nullif(trim(p_observacao), ''), p_foto_frente, v_verso, v_usuario
  ) RETURNING id INTO v_id;
  INSERT INTO public.cheque_movimentos (cheque_id, tipo, data_fato, usuario_id)
  VALUES (v_id, 'cadastrado', public.cheque_hoje(), v_usuario);
  RETURN v_id;
END;
$function$;

CREATE FUNCTION public.definir_destino_cheque(
  p_cheque uuid, p_destino bigint, p_observacao text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario uuid := public.cheque_exigir_perfil(true);
  v_destino public.cheque_destinos%ROWTYPE;
BEGIN
  IF public.cheque_travar(p_cheque) NOT IN ('aguardando_destino', 'devolvido', 'destino_definido') THEN
    RAISE EXCEPTION 'Este cheque já saiu. Atualize a tela.';
  END IF;
  SELECT * INTO v_destino FROM public.cheque_destinos WHERE id = p_destino AND ativo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Escolha o fornecedor ou a conta.';
  END IF;
  INSERT INTO public.cheque_movimentos
    (cheque_id, tipo, destino_id, destino_tipo, destino_nome, data_fato, detalhe, usuario_id)
  VALUES (p_cheque, 'destino_definido', v_destino.id, v_destino.tipo, v_destino.nome,
          public.cheque_hoje(), nullif(trim(p_observacao), ''), v_usuario);
END;
$function$;

CREATE FUNCTION public.confirmar_saida_cheque(
  p_cheque uuid, p_data date DEFAULT NULL, p_detalhe text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario uuid := public.cheque_exigir_perfil(false);
  v_data date := coalesce(p_data, public.cheque_hoje());
  v_destino public.cheque_movimentos%ROWTYPE;
BEGIN
  IF public.cheque_travar(p_cheque) IS DISTINCT FROM 'destino_definido' THEN
    RAISE EXCEPTION 'Este cheque não está para entregar. Atualize a tela.';
  END IF;
  IF v_data > public.cheque_hoje() THEN
    RAISE EXCEPTION 'A data não pode ser futura.';
  END IF;
  SELECT * INTO v_destino FROM public.cheque_movimentos
  WHERE cheque_id = p_cheque AND tipo = 'destino_definido' ORDER BY id DESC LIMIT 1;
  INSERT INTO public.cheque_movimentos
    (cheque_id, tipo, destino_id, destino_tipo, destino_nome, data_fato, detalhe, usuario_id)
  VALUES (p_cheque, CASE v_destino.destino_tipo WHEN 'conta' THEN 'depositado' ELSE 'entregue' END,
          v_destino.destino_id, v_destino.destino_tipo, v_destino.destino_nome,
          v_data, nullif(trim(p_detalhe), ''), v_usuario);
END;
$function$;

-- So o rastreio do papel. A divida do cliente continua com marcar_cheque_voltou
-- (Correcoes > Cheques) ate a etapa que liga o cheque a baixa do Ciclone.
CREATE FUNCTION public.devolver_cheque(
  p_cheque uuid, p_motivo text, p_data date DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario uuid := public.cheque_exigir_perfil(false);
  v_data date := coalesce(p_data, public.cheque_hoje());
BEGIN
  IF public.cheque_travar(p_cheque) NOT IN ('entregue', 'depositado', 'compensado') THEN
    RAISE EXCEPTION 'Só volta cheque que já foi entregue ou depositado.';
  END IF;
  IF length(trim(coalesce(p_motivo, ''))) < 3 THEN
    RAISE EXCEPTION 'Escreva por que o cheque voltou.';
  END IF;
  IF v_data > public.cheque_hoje() THEN
    RAISE EXCEPTION 'A data não pode ser futura.';
  END IF;
  INSERT INTO public.cheque_movimentos (cheque_id, tipo, data_fato, detalhe, usuario_id)
  VALUES (p_cheque, 'devolvido', v_data, trim(p_motivo), v_usuario);
END;
$function$;

CREATE FUNCTION public.cancelar_cheque(p_cheque uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario uuid := public.cheque_exigir_perfil(false);
BEGIN
  IF public.cheque_travar(p_cheque) NOT IN ('aguardando_destino', 'destino_definido', 'devolvido') THEN
    RAISE EXCEPTION 'Só dá para cancelar cheque que está com a empresa.';
  END IF;
  IF length(trim(coalesce(p_motivo, ''))) < 3 THEN
    RAISE EXCEPTION 'Escreva o motivo do cancelamento.';
  END IF;
  INSERT INTO public.cheque_movimentos (cheque_id, tipo, data_fato, detalhe, usuario_id)
  VALUES (p_cheque, 'cancelado', public.cheque_hoje(), trim(p_motivo), v_usuario);
END;
$function$;

-- Erro de digitacao: grava o valor novo e guarda o antigo na linha do tempo.
-- Cliente e fotos nao mudam: nesse caso, cancelar e cadastrar de novo.
CREATE FUNCTION public.corrigir_cheque(
  p_cheque uuid, p_motivo text, p_numero text, p_valor numeric, p_vencimento date,
  p_remetente text, p_emissor_nome text, p_emissor_documento text, p_banco text,
  p_agencia text, p_conta text, p_observacao text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario uuid := public.cheque_exigir_perfil(false);
  v_situacao text := public.cheque_travar(p_cheque);
  v_antes public.cheques%ROWTYPE;
  v_depois public.cheques%ROWTYPE;
  v_mudou jsonb;
BEGIN
  IF v_situacao = 'cancelado' THEN RAISE EXCEPTION 'Este cheque foi cancelado.'; END IF;
  IF length(trim(coalesce(p_motivo, ''))) < 3 THEN
    RAISE EXCEPTION 'Escreva o motivo da correção.';
  END IF;
  IF nullif(trim(p_numero), '') IS NULL OR p_valor IS NULL OR p_valor <= 0
     OR p_vencimento IS NULL OR length(trim(coalesce(p_remetente, ''))) < 2 THEN
    RAISE EXCEPTION 'Número, valor, vencimento e quem entregou são obrigatórios.';
  END IF;
  IF p_vencimento NOT BETWEEN public.cheque_hoje() - 730 AND public.cheque_hoje() + 1825 THEN
    RAISE EXCEPTION 'Confira o ano do vencimento.';
  END IF;
  SELECT * INTO v_antes FROM public.cheques WHERE id = p_cheque;
  PERFORM public.cheque_exigir_unico(p_cheque, v_antes.cliente_documento, trim(p_numero),
    nullif(trim(p_banco), ''), nullif(trim(p_agencia), ''), nullif(trim(p_conta), ''),
    p_valor, p_vencimento);

  UPDATE public.cheques SET
    numero = trim(p_numero), valor = p_valor, vencimento = p_vencimento,
    remetente = trim(p_remetente),
    emissor_nome = coalesce(nullif(trim(p_emissor_nome), ''), cliente_nome),
    emissor_documento = nullif(trim(p_emissor_documento), ''),
    banco = nullif(trim(p_banco), ''), agencia = nullif(trim(p_agencia), ''),
    conta = nullif(trim(p_conta), ''), observacao = nullif(trim(p_observacao), '')
  WHERE id = p_cheque RETURNING * INTO v_depois;

  SELECT jsonb_object_agg(a.key, a.value) INTO v_mudou
  FROM jsonb_each(to_jsonb(v_antes)) a
  WHERE a.value IS DISTINCT FROM to_jsonb(v_depois) -> a.key;
  IF v_mudou IS NULL THEN RAISE EXCEPTION 'Nada foi alterado.'; END IF;
  INSERT INTO public.cheque_movimentos (cheque_id, tipo, data_fato, detalhe, dados, usuario_id)
  VALUES (p_cheque, 'corrigido', public.cheque_hoje(), trim(p_motivo), v_mudou, v_usuario);
END;
$function$;

-- Lista da tela. A API devolve ate 1000 linhas por vez: paginar com .range().
CREATE FUNCTION public.listar_cheques()
RETURNS TABLE (
  id uuid, cliente_documento text, cliente_nome text, emissor_nome text,
  emissor_documento text, banco text, agencia text, conta text, numero text,
  valor numeric, vencimento date, remetente text, observacao text,
  foto_frente text, foto_verso text, situacao text, desde date,
  destino_id bigint, destino_tipo text, destino_nome text, compensa_em date
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.cheque_exigir_perfil(false);
  RETURN QUERY
  SELECT c.id, c.cliente_documento, c.cliente_nome, c.emissor_nome, c.emissor_documento,
    c.banco, c.agencia, c.conta, c.numero, c.valor, c.vencimento, c.remetente, c.observacao,
    c.foto_frente, c.foto_verso, public.cheque_situacao(u.tipo, c.vencimento), u.data_fato,
    u.destino_id, u.destino_tipo, u.destino_nome,
    CASE WHEN u.tipo IN ('entregue', 'depositado') THEN c.vencimento + 60 END
  FROM public.cheques c
  CROSS JOIN LATERAL (
    SELECT m.* FROM public.cheque_movimentos m
    WHERE m.cheque_id = c.id AND m.tipo <> 'corrigido'
    ORDER BY m.id DESC LIMIT 1
  ) u
  ORDER BY c.vencimento, c.id;
END;
$function$;

-- O perfil financeiro nao le `clientes`: a busca devolve so o que identifica.
CREATE FUNCTION public.buscar_cliente_cheque(p_busca text)
RETURNS TABLE (documento text, nome text, razao_social text, codigo text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_busca text := lower(trim(coalesce(p_busca, '')));
  v_num text := regexp_replace(coalesce(p_busca, ''), '\D', '', 'g');
BEGIN
  PERFORM public.cheque_exigir_perfil(false);
  IF length(v_busca) < 3 THEN RETURN; END IF;
  RETURN QUERY
  SELECT c.documento::text, c.nome::text, c.razao_social,
         coalesce(c.codigo_cliente_erp, c.codigo_cliente_ssotica)
  FROM public.clientes c
  WHERE strpos(lower(c.nome), v_busca) > 0
     OR strpos(lower(coalesce(c.razao_social, '')), v_busca) > 0
     OR strpos(lower(coalesce(c.apelido, '')), v_busca) > 0
     OR c.codigo_cliente_erp = v_busca
     OR (length(v_num) >= 3
         AND strpos(regexp_replace(c.documento, '\D', '', 'g'), v_num) = 1)
  ORDER BY strpos(lower(c.nome), v_busca) <> 1, c.nome, c.documento
  LIMIT 20;
END;
$function$;

-- Gestor inclui, renomeia ou desativa fornecedor/conta (p_id NULL = novo).
CREATE FUNCTION public.salvar_destino_cheque(
  p_id bigint, p_tipo text, p_nome text, p_ativo boolean DEFAULT true
) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_id bigint;
BEGIN
  PERFORM public.cheque_exigir_perfil(true);
  IF length(trim(coalesce(p_nome, ''))) < 2 THEN RAISE EXCEPTION 'Informe o nome.'; END IF;
  IF EXISTS (SELECT 1 FROM public.cheque_destinos d
             WHERE d.tipo = p_tipo AND lower(trim(d.nome)) = lower(trim(p_nome))
               AND d.id IS DISTINCT FROM p_id) THEN
    RAISE EXCEPTION 'Já existe um cadastro com este nome.';
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.cheque_destinos (tipo, nome, ativo)
    VALUES (p_tipo, trim(p_nome), coalesce(p_ativo, true)) RETURNING id INTO v_id;
  ELSE
    UPDATE public.cheque_destinos SET nome = trim(p_nome), ativo = coalesce(p_ativo, ativo)
    WHERE id = p_id AND tipo = p_tipo RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Cadastro não encontrado.'; END IF;
  END IF;
  RETURN v_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. Permissoes
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS assinatura, p.proname FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN (
      'cheque_hoje', 'cheque_situacao', 'cheque_exigir_perfil', 'cheque_travar',
      'cheque_exigir_unico', 'cheque_exigir_foto', 'cadastrar_cheque',
      'definir_destino_cheque', 'confirmar_saida_cheque', 'devolver_cheque',
      'cancelar_cheque', 'corrigir_cheque', 'listar_cheques',
      'buscar_cliente_cheque', 'salvar_destino_cheque')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.assinatura);
    IF f.proname NOT IN ('cheque_hoje', 'cheque_situacao', 'cheque_exigir_perfil',
        'cheque_travar', 'cheque_exigir_unico', 'cheque_exigir_foto') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.assinatura);
    END IF;
  END LOOP;
END;
$$;
