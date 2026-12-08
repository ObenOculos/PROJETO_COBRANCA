-- Cadastro da SSÓtica na ficha + observações do cobrador (item 123, etapa 4).
--
-- 1. SSÓtica: a faixa de identificação da Ficha mostra código, vendedor,
--    região e observação do Ciclone; para cliente da SSÓtica só havia o
--    código (codigo_cliente_ssotica). A exportação "Exportar Clientes" (que o
--    scripts/ssotica/clientes_ssotica.py já baixa a cada 14 dias) traz a loja
--    de cadastro (todos) e a observação (626 de 20 mil). Região não existe lá:
--    a loja de cadastro faz esse papel. Vendedor de preferência: 7 preenchidos,
--    não vale trazer.
--    DONO DO DADO: espelho da SSÓtica, o script sobrescreve (inclusive apaga);
--    correção se faz na SSÓtica. Mesma regra das colunas do Ciclone.
--
-- 2. Observações do cobrador: anotações livres sobre o cliente ("trabalha à
--    noite", "procurar a mãe no mercado"). Não havia onde guardar -- a
--    observação do contato registrado fica presa àquele contato. Uma linha
--    por anotação, com autor e data; tirar da lista não apaga (removida_em).

ALTER TABLE public.clientes
  ADD COLUMN IF NOT EXISTS loja_cadastro_ssotica text,
  ADD COLUMN IF NOT EXISTS observacao_ssotica    text;

COMMENT ON COLUMN public.clientes.loja_cadastro_ssotica IS
  'Loja onde o cliente foi cadastrado na SSÓtica ("Cadastrado Em" da exportação de clientes). Espelho da SSÓtica: scripts/ssotica/clientes_ssotica.py sobrescreve; corrigir na SSÓtica.';
COMMENT ON COLUMN public.clientes.observacao_ssotica IS
  'Observação do cadastro do cliente na SSÓtica. Espelho da SSÓtica: o script sobrescreve, inclusive apagando; corrigir na SSÓtica.';

-- ---------------------------------------------------- observações
CREATE TABLE IF NOT EXISTS public.clientes_observacoes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_documento text NOT NULL,
  texto             text NOT NULL CHECK (length(btrim(texto)) BETWEEN 1 AND 1000),
  criado_por        uuid NOT NULL REFERENCES public.users(id),
  criado_em         timestamptz NOT NULL DEFAULT now(),
  removida_em       timestamptz,
  removida_por      uuid REFERENCES public.users(id),
  CONSTRAINT clientes_observacoes_remocao_completa CHECK (
    (removida_em IS NULL) = (removida_por IS NULL)
  )
);

COMMENT ON TABLE public.clientes_observacoes IS
  'Anotações do cobrador/gestor sobre o cliente. Não se altera nem se apaga: tirar da lista marca removida_em/removida_por. Escrita só por adicionar_observacao_cliente / remover_observacao_cliente.';

CREATE INDEX IF NOT EXISTS clientes_observacoes_documento_idx
  ON public.clientes_observacoes (cliente_documento);

CREATE OR REPLACE FUNCTION public.clientes_observacoes_imutavel()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Observação não se apaga: tire da lista.';
  END IF;
  IF OLD.removida_em IS NOT NULL
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.cliente_documento IS DISTINCT FROM OLD.cliente_documento
     OR NEW.texto IS DISTINCT FROM OLD.texto
     OR NEW.criado_por IS DISTINCT FROM OLD.criado_por
     OR NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
    RAISE EXCEPTION 'Observação não se altera: escreva uma nova.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS clientes_observacoes_imutavel ON public.clientes_observacoes;
CREATE TRIGGER clientes_observacoes_imutavel
  BEFORE UPDATE OR DELETE ON public.clientes_observacoes
  FOR EACH ROW EXECUTE FUNCTION public.clientes_observacoes_imutavel();

ALTER TABLE public.clientes_observacoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS select_dono_ou_gestor ON public.clientes_observacoes;
CREATE POLICY select_dono_ou_gestor ON public.clientes_observacoes
  FOR SELECT TO authenticated
  USING (
    (SELECT app_current_user_type()) = 'manager'
    OR EXISTS (
      SELECT 1 FROM public."BANCO_DADOS" b
      WHERE b.documento = clientes_observacoes.cliente_documento
        AND b.user_id = (SELECT app_current_user_id())
    )
  );

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.clientes_observacoes FROM authenticated, anon;
GRANT SELECT ON public.clientes_observacoes TO authenticated;

CREATE OR REPLACE FUNCTION public.adicionar_observacao_cliente(
  p_documento text,
  p_texto text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_usuario_id uuid := public.exigir_cliente_na_carteira(p_documento);
  v_texto text := nullif(btrim(p_texto), '');
  v_id uuid;
BEGIN
  IF v_texto IS NULL THEN
    RAISE EXCEPTION 'Escreva a observação.';
  END IF;
  IF length(v_texto) > 1000 THEN
    RAISE EXCEPTION 'Observação muito longa (até 1000 caracteres).';
  END IF;
  INSERT INTO public.clientes_observacoes (cliente_documento, texto, criado_por)
  VALUES (p_documento, v_texto, v_usuario_id)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Tira da lista: quem escreveu ou o gestor.
CREATE OR REPLACE FUNCTION public.remover_observacao_cliente(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_obs public.clientes_observacoes%ROWTYPE;
  v_usuario_id uuid;
BEGIN
  SELECT * INTO v_obs FROM public.clientes_observacoes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Observação não encontrada.';
  END IF;
  v_usuario_id := public.exigir_cliente_na_carteira(v_obs.cliente_documento);
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager'
     AND v_obs.criado_por IS DISTINCT FROM v_usuario_id THEN
    RAISE EXCEPTION 'Só quem escreveu (ou o gestor) pode tirar esta observação.';
  END IF;
  IF v_obs.removida_em IS NOT NULL THEN
    RETURN;
  END IF;
  UPDATE public.clientes_observacoes
  SET removida_em = now(), removida_por = v_usuario_id
  WHERE id = p_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.adicionar_observacao_cliente(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remover_observacao_cliente(uuid) TO authenticated;
