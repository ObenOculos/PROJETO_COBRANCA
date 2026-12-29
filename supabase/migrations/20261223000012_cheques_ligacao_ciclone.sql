-- Rastreio de cheques, etapa 4 (docs/PLANO_CHEQUES.md): liga o cheque a baixa
-- do Ciclone e usa um registro so de devolucao. Regras:
--   * uma baixa <-> um cheque, do mesmo cliente; uma pessoa confirma;
--   * cheque ligado que volta grava tambem em cheque_devolucoes (a divida do
--     cliente volta na proxima carga); marcar em Correcoes > Cheques tambem
--     move o rastreio. As duas telas nao discordam;
--   * reenviar um cheque que voltou NAO tira a divida: so o gestor tira.

-- ---------------------------------------------------------------------------
-- 1. Colunas e tipos de movimento novos
-- ---------------------------------------------------------------------------
ALTER TABLE public.cheques ADD COLUMN baixa_erp text;
CREATE UNIQUE INDEX cheques_baixa_erp_uk ON public.cheques (baixa_erp);
COMMENT ON COLUMN public.cheques.baixa_erp IS
  'Baixa em cheque no Ciclone ("<empresa>-<numero>", a mesma chave de cheque_devolucoes).';

ALTER TABLE public.cheque_movimentos
  ADD COLUMN restaura_id bigint REFERENCES public.cheque_movimentos(id);
COMMENT ON COLUMN public.cheque_movimentos.restaura_id IS
  'devolucao_desfeita: movimento cuja situacao volta a valer.';
ALTER TABLE public.cheque_movimentos DROP CONSTRAINT cheque_movimentos_tipo_check;
ALTER TABLE public.cheque_movimentos ADD CONSTRAINT cheque_movimentos_tipo_check
  CHECK (tipo IN ('cadastrado', 'destino_definido', 'entregue', 'depositado', 'devolvido',
    'cancelado', 'corrigido', 'vinculado', 'desvinculado', 'devolucao_desfeita', 'divida_retirada'));
ALTER TABLE public.cheque_movimentos ADD CONSTRAINT cheque_movimentos_restaura_check
  CHECK ((tipo = 'devolucao_desfeita') = (restaura_id IS NOT NULL));

-- ---------------------------------------------------------------------------
-- 2. Situacao atual: regra unica (antes repetida em cheque_travar/listar)
-- ---------------------------------------------------------------------------
-- Compensado conta 60 dias do vencimento. Se o cheque ja voltou uma vez, conta
-- da nova saida: senao, reenviado depois do prazo, nasceria "compensado".
CREATE FUNCTION public.cheque_estado(
  p_cheque uuid,
  OUT movimento_id bigint, OUT tipo text, OUT data_fato date, OUT destino_id bigint,
  OUT destino_tipo text, OUT destino_nome text, OUT compensa_em date, OUT situacao text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT m.id, m.tipo, m.data_fato, m.destino_id, m.destino_tipo, m.destino_nome,
         CASE WHEN m.tipo IN ('entregue', 'depositado') THEN p.base + 60 END,
         public.cheque_situacao(m.tipo, p.base)
  FROM (SELECT coalesce(x.restaura_id, x.id) AS id
        FROM public.cheque_movimentos x
        WHERE x.cheque_id = p_cheque
          AND x.tipo NOT IN ('corrigido', 'vinculado', 'desvinculado', 'divida_retirada')
        ORDER BY x.id DESC LIMIT 1) u
  JOIN public.cheque_movimentos m ON m.id = u.id
  JOIN public.cheques c ON c.id = m.cheque_id
  CROSS JOIN LATERAL (
    SELECT CASE WHEN EXISTS (SELECT 1 FROM public.cheque_movimentos d
                             WHERE d.cheque_id = p_cheque AND d.tipo = 'devolvido' AND d.id < m.id)
                THEN greatest(c.vencimento, m.data_fato) ELSE c.vencimento END AS base
  ) p
$function$;

CREATE OR REPLACE FUNCTION public.cheque_travar(p_cheque uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM 1 FROM public.cheques WHERE id = p_cheque FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cheque não encontrado.';
  END IF;
  RETURN (SELECT e.situacao FROM public.cheque_estado(p_cheque) e);
END;
$function$;

DROP FUNCTION public.listar_cheques();
CREATE FUNCTION public.listar_cheques()
RETURNS TABLE (
  id uuid, cliente_documento text, cliente_nome text, emissor_nome text,
  emissor_documento text, banco text, agencia text, conta text, numero text,
  valor numeric, vencimento date, remetente text, observacao text,
  foto_frente text, foto_verso text, situacao text, desde date,
  destino_id bigint, destino_tipo text, destino_nome text, compensa_em date,
  baixa_erp text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.cheque_exigir_perfil(false);
  RETURN QUERY
  SELECT c.id, c.cliente_documento, c.cliente_nome, c.emissor_nome, c.emissor_documento,
    c.banco, c.agencia, c.conta, c.numero, c.valor, c.vencimento, c.remetente, c.observacao,
    c.foto_frente, c.foto_verso, e.situacao, e.data_fato,
    e.destino_id, e.destino_tipo, e.destino_nome, e.compensa_em, c.baixa_erp
  FROM public.cheques c
  CROSS JOIN LATERAL public.cheque_estado(c.id) e
  ORDER BY c.vencimento, c.id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Baixas em cheque do Ciclone (carga: BANCO_DADOS.cheques)
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.cheque_baixa(
  p_baixa text, OUT documento text, OUT dia date, OUT valor numeric, OUT voltou boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT max(b.documento), max((c.item->>'d')::date), round(sum((c.item->>'v')::numeric), 2),
         coalesce((SELECT d.devolvido FROM public.cheque_devolucoes d WHERE d.baixa = p_baixa
                   ORDER BY d.criado_em DESC, d.id DESC LIMIT 1), false)
  FROM public."BANCO_DADOS" b
  CROSS JOIN LATERAL jsonb_array_elements(b.cheques) AS c(item)
  WHERE b.cheques IS NOT NULL AND c.item->>'b' = p_baixa
$function$;

-- Para a tela: as ja ligadas e as que ainda podem ser ligadas (as sem cheque
-- saem 60 dias depois da data, quando ja seriam "compensado").
CREATE FUNCTION public.listar_baixas_cheque()
RETURNS TABLE (
  baixa text, documento text, cliente text, codigo text, data_cheque date,
  valor numeric, observacao text, titulos text, voltou boolean, cheque_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.cheque_exigir_perfil(false);
  RETURN QUERY
  WITH chq AS (
    SELECT c.item->>'b' AS baixa, max(b.documento) AS documento, max(b.cliente) AS cliente,
           max((c.item->>'d')::date) AS dia, round(sum((c.item->>'v')::numeric), 2) AS valor,
           max(c.item->>'o') AS obs,
           string_agg(DISTINCT coalesce(b.numero_titulo::text, b.descricao, '?'), ', ') AS titulos
    FROM public."BANCO_DADOS" b
    CROSS JOIN LATERAL jsonb_array_elements(b.cheques) AS c(item)
    WHERE b.cheques IS NOT NULL
    GROUP BY 1
  ),
  marca AS (
    SELECT DISTINCT ON (d.baixa) d.baixa, d.devolvido FROM public.cheque_devolucoes d
    ORDER BY d.baixa, d.criado_em DESC, d.id DESC
  )
  SELECT q.baixa, q.documento::text, coalesce(cl.nome, q.cliente)::text, cl.codigo_cliente_erp::text,
         q.dia, q.valor, q.obs, q.titulos, coalesce(m.devolvido, false), ch.id
  FROM chq q
  LEFT JOIN marca m ON m.baixa = q.baixa
  LEFT JOIN public.cheques ch ON ch.baixa_erp = q.baixa
  LEFT JOIN public.clientes cl ON cl.documento = q.documento
  WHERE ch.id IS NOT NULL OR coalesce(m.devolvido, false) OR q.dia + 60 > public.cheque_hoje()
  ORDER BY q.dia, q.baixa;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Devolucao: um registro so
-- ---------------------------------------------------------------------------
-- Miolo de marcar_cheque_voltou (corpo de producao, 23/12/2026), sem a
-- conferencia de perfil: quem chama confere.
CREATE FUNCTION public.cheque_gravar_devolucao(
  p_baixa text, p_voltou boolean, p_motivo text, p_usuario uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v record;
BEGIN
  -- Dois cliques/duas pessoas no mesmo cheque.
  PERFORM pg_advisory_xact_lock(hashtext('cheque_devolucoes|' || coalesce(p_baixa, '')));
  SELECT * INTO v FROM public.cheque_baixa(p_baixa);
  IF v.documento IS NULL THEN
    RAISE EXCEPTION 'Cheque não encontrado (a baixa pode ter sido cancelada no Ciclone).';
  END IF;
  IF v.voltou = p_voltou THEN
    RAISE EXCEPTION '%', CASE WHEN p_voltou
      THEN 'Este cheque já está marcado como devolvido.'
      ELSE 'Este cheque não está marcado como devolvido.' END;
  END IF;
  INSERT INTO public.cheque_devolucoes (baixa, devolvido, documento, data_cheque, valor, motivo, usuario_id)
  VALUES (p_baixa, p_voltou, v.documento, v.dia, v.valor, trim(p_motivo), p_usuario);
END;
$function$;

-- Desfaz a ultima devolucao do papel: volta a valer o que valia antes dela.
CREATE FUNCTION public.cheque_restaurar(p_cheque uuid, p_motivo text, p_usuario uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $function$
  INSERT INTO public.cheque_movimentos (cheque_id, tipo, data_fato, detalhe, usuario_id, restaura_id)
  SELECT p_cheque, 'devolucao_desfeita', public.cheque_hoje(), trim(p_motivo), p_usuario,
         coalesce(a.restaura_id, a.id)
  FROM public.cheque_movimentos a
  WHERE a.cheque_id = p_cheque
    AND a.tipo NOT IN ('corrigido', 'vinculado', 'desvinculado', 'divida_retirada')
    AND a.id < (SELECT max(d.id) FROM public.cheque_movimentos d
                WHERE d.cheque_id = p_cheque AND d.tipo = 'devolvido')
  ORDER BY a.id DESC LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION public.marcar_cheque_voltou(p_baixa text, p_voltou boolean, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_eu       uuid := (SELECT app_current_user_id());
  v_cheque   uuid;
  v_situacao text;
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' OR v_eu IS NULL THEN
    RAISE EXCEPTION 'Só o gestor marca cheque que voltou.';
  END IF;
  IF p_voltou IS NULL THEN
    RAISE EXCEPTION 'Informe se o cheque voltou ou se é para desfazer.';
  END IF;
  IF length(trim(COALESCE(p_motivo, ''))) < 3 THEN
    RAISE EXCEPTION 'Escreva o motivo (mínimo 3 letras).';
  END IF;

  -- Trava o cheque antes da baixa, na mesma ordem de devolver_cheque.
  SELECT c.id INTO v_cheque FROM public.cheques c WHERE c.baixa_erp = p_baixa;
  IF v_cheque IS NOT NULL THEN
    v_situacao := public.cheque_travar(v_cheque);
  END IF;
  PERFORM public.cheque_gravar_devolucao(p_baixa, p_voltou, p_motivo, v_eu);
  IF v_cheque IS NULL THEN RETURN; END IF;

  IF p_voltou AND v_situacao <> 'devolvido' THEN
    INSERT INTO public.cheque_movimentos (cheque_id, tipo, data_fato, detalhe, usuario_id)
    VALUES (v_cheque, 'devolvido', public.cheque_hoje(), trim(p_motivo), v_eu);
  ELSIF NOT p_voltou AND v_situacao = 'devolvido' THEN
    PERFORM public.cheque_restaurar(v_cheque, p_motivo, v_eu);
  ELSIF NOT p_voltou THEN
    INSERT INTO public.cheque_movimentos (cheque_id, tipo, data_fato, detalhe, usuario_id)
    VALUES (v_cheque, 'divida_retirada', public.cheque_hoje(), trim(p_motivo), v_eu);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.devolver_cheque(
  p_cheque uuid, p_motivo text, p_data date DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario uuid := public.cheque_exigir_perfil(false);
  v_data date := coalesce(p_data, public.cheque_hoje());
  v_baixa text;
  v record;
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

  -- Ligado: a divida do cliente volta. Baixa cancelada no Ciclone (documento
  -- nulo) ja devolveu a divida la.
  SELECT c.baixa_erp INTO v_baixa FROM public.cheques c WHERE c.id = p_cheque;
  IF v_baixa IS NOT NULL THEN
    SELECT * INTO v FROM public.cheque_baixa(v_baixa);
    IF v.documento IS NOT NULL AND NOT v.voltou THEN
      PERFORM public.cheque_gravar_devolucao(v_baixa, true, p_motivo, v_usuario);
    END IF;
  END IF;
END;
$function$;

-- Gestor: foi engano, ou o cheque reenviado compensou. A divida sai de novo.
CREATE FUNCTION public.desfazer_devolucao_cheque(p_cheque uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario uuid := public.cheque_exigir_perfil(true);
  v_situacao text := public.cheque_travar(p_cheque);
  v_baixa text;
  v record;
BEGIN
  IF length(trim(coalesce(p_motivo, ''))) < 3 THEN
    RAISE EXCEPTION 'Escreva o motivo.';
  END IF;
  SELECT c.baixa_erp INTO v_baixa FROM public.cheques c WHERE c.id = p_cheque;
  IF v_baixa IS NOT NULL THEN
    SELECT * INTO v FROM public.cheque_baixa(v_baixa);
    IF v.documento IS NOT NULL AND v.voltou THEN
      PERFORM public.marcar_cheque_voltou(v_baixa, false, p_motivo);
      RETURN;
    END IF;
  END IF;
  IF v_situacao <> 'devolvido' THEN
    RAISE EXCEPTION 'Este cheque não está marcado como devolvido.';
  END IF;
  PERFORM public.cheque_restaurar(p_cheque, p_motivo, v_usuario);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Ligar e desligar
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.vincular_cheque(p_cheque uuid, p_baixa text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario uuid := public.cheque_exigir_perfil(false);
  v_situacao text := public.cheque_travar(p_cheque);
  v_cheque public.cheques%ROWTYPE;
  v record;
BEGIN
  IF v_situacao = 'cancelado' THEN RAISE EXCEPTION 'Este cheque foi cancelado.'; END IF;
  SELECT * INTO v_cheque FROM public.cheques WHERE id = p_cheque;
  IF v_cheque.baixa_erp IS NOT NULL THEN
    RAISE EXCEPTION 'Este cheque já está ligado a uma baixa do Ciclone.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cheque_devolucoes|' || coalesce(p_baixa, '')));
  SELECT * INTO v FROM public.cheque_baixa(p_baixa);
  IF v.documento IS NULL THEN
    RAISE EXCEPTION 'Esta baixa não está mais no Ciclone. Atualize a tela.';
  END IF;
  IF v.documento <> v_cheque.cliente_documento THEN
    RAISE EXCEPTION 'A baixa é de outro cliente.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.cheques WHERE baixa_erp = p_baixa) THEN
    RAISE EXCEPTION 'Esta baixa já está ligada a outro cheque.';
  END IF;

  UPDATE public.cheques SET baixa_erp = p_baixa WHERE id = p_cheque;
  INSERT INTO public.cheque_movimentos (cheque_id, tipo, data_fato, detalhe, dados, usuario_id)
  VALUES (p_cheque, 'vinculado', public.cheque_hoje(), 'Baixa ' || p_baixa,
          jsonb_build_object('baixa_erp', p_baixa), v_usuario);

  -- Um dos lados ja sabia que voltou: iguala.
  IF v_situacao = 'devolvido' AND NOT v.voltou THEN
    PERFORM public.cheque_gravar_devolucao(p_baixa, true,
      (SELECT m.detalhe FROM public.cheque_movimentos m
       WHERE m.cheque_id = p_cheque AND m.tipo = 'devolvido' ORDER BY m.id DESC LIMIT 1), v_usuario);
  ELSIF v.voltou AND NOT EXISTS (SELECT 1 FROM public.cheque_movimentos m
                                 WHERE m.cheque_id = p_cheque AND m.tipo = 'devolvido') THEN
    INSERT INTO public.cheque_movimentos (cheque_id, tipo, data_fato, detalhe, usuario_id)
    VALUES (p_cheque, 'devolvido', public.cheque_hoje(), 'Já marcado em Correções › Cheques', v_usuario);
  END IF;
END;
$function$;

CREATE FUNCTION public.desvincular_cheque(p_cheque uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario uuid := public.cheque_exigir_perfil(false);
  v_baixa text;
  v record;
BEGIN
  PERFORM public.cheque_travar(p_cheque);
  SELECT c.baixa_erp INTO v_baixa FROM public.cheques c WHERE c.id = p_cheque;
  IF v_baixa IS NULL THEN RAISE EXCEPTION 'Este cheque não está ligado ao Ciclone.'; END IF;
  IF length(trim(coalesce(p_motivo, ''))) < 3 THEN RAISE EXCEPTION 'Escreva o motivo.'; END IF;
  SELECT * INTO v FROM public.cheque_baixa(v_baixa);
  IF v.documento IS NOT NULL AND v.voltou THEN
    RAISE EXCEPTION 'A devolução deste cheque já voltou a dívida. O gestor precisa desfazer a devolução antes.';
  END IF;
  UPDATE public.cheques SET baixa_erp = NULL WHERE id = p_cheque;
  INSERT INTO public.cheque_movimentos (cheque_id, tipo, data_fato, detalhe, dados, usuario_id)
  VALUES (p_cheque, 'desvinculado', public.cheque_hoje(), trim(p_motivo),
          jsonb_build_object('baixa_erp', v_baixa), v_usuario);
END;
$function$;

-- Cadastro a partir da baixa: tudo ou nada.
CREATE FUNCTION public.cadastrar_cheque_da_baixa(
  p_baixa text, p_documento text, p_numero text, p_valor numeric, p_vencimento date,
  p_remetente text, p_foto_frente text, p_foto_verso text DEFAULT NULL,
  p_emissor_nome text DEFAULT NULL, p_emissor_documento text DEFAULT NULL,
  p_banco text DEFAULT NULL, p_agencia text DEFAULT NULL, p_conta text DEFAULT NULL,
  p_observacao text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
BEGIN
  v_id := public.cadastrar_cheque(p_documento, p_numero, p_valor, p_vencimento, p_remetente,
    p_foto_frente, p_foto_verso, p_emissor_nome, p_emissor_documento, p_banco, p_agencia,
    p_conta, p_observacao);
  PERFORM public.vincular_cheque(v_id, p_baixa);
  RETURN v_id;
END;
$function$;

-- Cancelar solta a baixa, para o cadastro certo poder usa-la.
CREATE OR REPLACE FUNCTION public.cancelar_cheque(p_cheque uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_usuario uuid := public.cheque_exigir_perfil(false);
  v_baixa text;
BEGIN
  IF public.cheque_travar(p_cheque) NOT IN ('aguardando_destino', 'destino_definido', 'devolvido') THEN
    RAISE EXCEPTION 'Só dá para cancelar cheque que está com a empresa.';
  END IF;
  IF length(trim(coalesce(p_motivo, ''))) < 3 THEN
    RAISE EXCEPTION 'Escreva o motivo do cancelamento.';
  END IF;
  SELECT c.baixa_erp INTO v_baixa FROM public.cheques c WHERE c.id = p_cheque;
  UPDATE public.cheques SET baixa_erp = NULL WHERE id = p_cheque AND baixa_erp IS NOT NULL;
  INSERT INTO public.cheque_movimentos (cheque_id, tipo, data_fato, detalhe, dados, usuario_id)
  VALUES (p_cheque, 'cancelado', public.cheque_hoje(), trim(p_motivo),
          CASE WHEN v_baixa IS NOT NULL THEN jsonb_build_object('baixa_erp', v_baixa) END, v_usuario);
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
      'cheque_estado', 'cheque_baixa', 'cheque_gravar_devolucao', 'cheque_restaurar',
      'listar_cheques', 'listar_baixas_cheque', 'desfazer_devolucao_cheque',
      'vincular_cheque', 'desvincular_cheque', 'cadastrar_cheque_da_baixa')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.assinatura);
    IF f.proname NOT IN ('cheque_estado', 'cheque_baixa', 'cheque_gravar_devolucao', 'cheque_restaurar') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.assinatura);
    END IF;
  END LOOP;
END;
$$;

-- Relatorio antigo que ninguem usa no app e passava por cima do RLS: qualquer
-- login lia o recebido de todos os cobradores.
REVOKE ALL ON public.daily_payment_report FROM anon, authenticated;
