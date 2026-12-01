-- Quitado sai da carteira (2026-12-01, decisao do usuario).
--
-- Antes: o cliente quitado continuava com o cobrador para sempre (user_id),
-- so saia da lista de trabalho. Agora, passados N dias do ultimo recebimento
-- sem saldo, ele fica "Sem cobrador" (user_id NULL) e "Vazio" (situacao NULL).
-- N e por cobrador (users.dias_quitado_na_carteira, padrao 7 = o tempo que o
-- quitado ja aparecia com o selo na Carteira completa), editavel pelo gestor
-- no cadastro do usuario.
--
-- Roda na rotina diaria das 7h (executar_distribuicao_automatica), antes da
-- distribuicao. A saida fica em atribuicoes_historico com motivo 'quitado'
-- (gatilho historico_carteira_upd) -- quem cobrou o cliente nao se perde.
--
-- Efeito aceito pelo usuario: no Resumo por cobrador, a baixa do ERP sem
-- registro do cobrador e o "Pagaram no periodo" leem a carteira ATUAL; o
-- quitado que saiu deixa de contar ali em periodos passados. Meta e comissao
-- nao mudam (vem de sale_payments + pago na loja aprovado).

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS dias_quitado_na_carteira integer NOT NULL DEFAULT 7;

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_dias_quitado_na_carteira_check;
ALTER TABLE public.users
  ADD CONSTRAINT users_dias_quitado_na_carteira_check
  CHECK (dias_quitado_na_carteira BETWEEN 1 AND 365);

COMMENT ON COLUMN public.users.dias_quitado_na_carteira IS
  'Dias depois da quitacao (ultimo recebimento) em que o cliente sai da carteira deste cobrador e fica sem cobrador/situacao vazia. Gestor edita no cadastro.';

-- So o dono (postgres: pg_cron e executar_distribuicao_automatica) executa:
-- o default privileges ja nao da EXECUTE a PUBLIC (20261106000003) e aqui
-- nao ha GRANT para authenticated.
CREATE OR REPLACE FUNCTION public.liberar_quitados_da_carteira()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Fortaleza')::date;
  v_docs text[];
BEGIN
  SELECT array_agg(q.documento) INTO v_docs
  FROM (
    SELECT b.documento
    FROM public."BANCO_DADOS" b
    JOIN public.users u ON u.id = b.user_id
    JOIN public.saldo_por_documento_tbl s ON s.documento = b.documento
    WHERE u.type IS DISTINCT FROM 'manager'
      AND s.saldo <= 0.01
    GROUP BY b.documento
    HAVING COALESCE(
             max(b.data_de_recebimento),
             max((b.alterado_em AT TIME ZONE 'America/Fortaleza')::date),
             v_hoje
           ) < v_hoje - max(u.dias_quitado_na_carteira)
  ) q
  WHERE NOT public.cliente_tem_acordo_ativo(q.documento)
    AND NOT public.cliente_tem_visita_agendada_ativa(q.documento);

  IF v_docs IS NULL THEN
    RETURN 0;
  END IF;

  PERFORM set_config('cobranca.motivo', 'quitado', true);
  PERFORM set_config('cobranca.usuario_id',
    COALESCE((SELECT app_current_user_id())::text, ''), true);
  -- trg_protege_atribuicao aceita user_id -> NULL com esta autorizacao
  -- (pg_cron roda sem gestor logado).
  PERFORM set_config('cobranca.liberacao_autorizada', 'true', true);

  UPDATE public."BANCO_DADOS" b
  SET user_id = NULL,
      situacao = NULL
  WHERE b.documento = ANY (v_docs)
    AND (b.user_id IS NOT NULL OR b.situacao IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = b.user_id AND u.type = 'manager'
    );

  PERFORM set_config('cobranca.liberacao_autorizada', '', true);
  PERFORM set_config('cobranca.motivo', '', true);

  RETURN cardinality(v_docs);
END;
$function$;

REVOKE ALL ON FUNCTION public.liberar_quitados_da_carteira() FROM PUBLIC, anon, authenticated;

-- Rotina das 7h: corpo copiado de producao (pg_get_functiondef, 01/12) +
-- a retirada dos quitados antes da distribuicao.
CREATE OR REPLACE FUNCTION public.executar_distribuicao_automatica()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_perfis jsonb;
  v_res jsonb;
  v_cheque integer;
  v_quitados integer;
BEGIN
  SELECT perfis INTO v_perfis FROM public.distribuicao_config WHERE id = 1;
  IF v_perfis IS NULL THEN
    INSERT INTO public.distribuicao_execucoes (erro) VALUES ('sem distribuicao_config');
    RETURN NULL;
  END IF;
  BEGIN
    -- Item 87: antes de distribuir, tira de cobrador quem entrou em
    -- condicao de cheque (rede de seguranca do fim do sync).
    v_cheque := public.retirar_clientes_cheque_da_carteira(NULL);
    -- 01/12: quitado ha mais de N dias (por cobrador) sai da carteira.
    v_quitados := public.liberar_quitados_da_carteira();
    PERFORM set_config('cobranca.distribuicao_automatica', 'true', true);
    v_res := public._aplicar_distribuicao_carteira(v_perfis, '{}'::uuid[], 'distribuicao_automatica', '');
    PERFORM set_config('cobranca.distribuicao_automatica', '', true);
    v_res := v_res || jsonb_build_object(
      'retirados_condicao_cheque', v_cheque,
      'retirados_quitados', v_quitados
    );
  EXCEPTION WHEN OTHERS THEN
    -- O bloco volta atras sozinho (nada aplicado pela metade); fica o erro.
    PERFORM set_config('cobranca.distribuicao_automatica', '', true);
    INSERT INTO public.distribuicao_execucoes (erro) VALUES (left(SQLERRM, 500));
    RETURN NULL;
  END;
  INSERT INTO public.distribuicao_execucoes (resultado) VALUES (v_res);
  RETURN v_res;
END;
$function$;
