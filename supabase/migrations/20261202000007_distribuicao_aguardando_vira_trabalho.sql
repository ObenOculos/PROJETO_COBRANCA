-- Distribuicao: cliente "Aguardando Interno/Juridico/Terceirizado" que a
-- distribuicao entrega a um cobrador do perfil passa para a situacao de
-- trabalho do perfil ("confirmar": Cobranca Interna/Juridica/Terceirizada).
-- Antes, "Aguardando X" estava em "manter" (necessario para o plano deixar o
-- perfil X receber o cliente) e por isso era mantido ao gravar.
-- Corpo copiado de producao (pg_get_functiondef em 02/12); so muda o CASE.

CREATE OR REPLACE FUNCTION public._aplicar_distribuicao_carteira(p_perfis jsonb, p_retirar_de uuid[], p_motivo text, p_usuario text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  d record;
  v_atribuidos integer := 0;
  v_retirados integer := 0;
  v_sem_acao integer := 0;
BEGIN
  PERFORM set_config('cobranca.usuario_id', COALESCE(p_usuario, ''), true);

  CREATE TEMP TABLE tmp_plano_distribuicao ON COMMIT DROP AS
  SELECT p.*,
         (p.cobrador_atual IS NOT NULL
          AND EXISTS (SELECT 1 FROM public.users u
                      WHERE u.id = p.cobrador_atual AND u.active IS DISTINCT FROM false)
          AND EXISTS (SELECT 1 FROM public.collector_overdue_ranges r
                      WHERE r.collector_id = p.cobrador_atual AND r.vigente_ate IS NULL)) AS sem_acao
  FROM public.plano_distribuicao_carteira(p_perfis, COALESCE(p_retirar_de, '{}'::uuid[])) p
  WHERE p.acao IN ('entra', 'troca', 'sai') AND p.bloqueado_por IS NULL;

  FOR d IN
    SELECT p.cobrador_destino, u.type, p.sem_acao, array_agg(p.documento) AS docs
    FROM tmp_plano_distribuicao p
    JOIN public.users u ON u.id = p.cobrador_destino
    WHERE p.acao IN ('entra', 'troca')
    GROUP BY p.cobrador_destino, u.type, p.sem_acao
  LOOP
    PERFORM set_config('cobranca.motivo',
      CASE WHEN d.sem_acao THEN 'fora_da_faixa_sem_acao' ELSE p_motivo END, true);
    UPDATE public."BANCO_DADOS" b
    SET user_id = d.cobrador_destino,
        situacao = CASE
          -- "Aguardando X" so permite que o perfil X receba o cliente; ao
          -- receber, vira a situacao de trabalho dele (02/12: cliente ficou
          -- "Aguardando Interno" ja com cobradora interna).
          WHEN b.situacao LIKE 'Aguardando %'
            THEN COALESCE(p_perfis->'perfis'->d.type->>'confirmar', b.situacao)
          WHEN b.situacao IN (
            SELECT jsonb_array_elements_text(p_perfis->'perfis'->d.type->'manter')
          ) THEN b.situacao
          ELSE COALESCE(p_perfis->'perfis'->d.type->>'confirmar', b.situacao)
        END
    WHERE b.documento = ANY (d.docs)
      AND NOT public.cliente_tem_acordo_ativo(b.documento)
      AND NOT public.cliente_tem_visita_agendada_ativa(b.documento);
    v_atribuidos := v_atribuidos + cardinality(d.docs);
    IF d.sem_acao THEN
      v_sem_acao := v_sem_acao + cardinality(d.docs);
    END IF;
  END LOOP;

  FOR d IN SELECT DISTINCT p.sem_acao FROM tmp_plano_distribuicao p WHERE p.acao = 'sai'
  LOOP
    PERFORM set_config('cobranca.motivo',
      CASE WHEN d.sem_acao THEN 'fora_da_faixa_sem_acao' ELSE p_motivo END, true);
    UPDATE public."BANCO_DADOS" b
    SET user_id = NULL
    WHERE b.documento IN (SELECT p.documento FROM tmp_plano_distribuicao p
                          WHERE p.acao = 'sai' AND p.sem_acao = d.sem_acao)
      AND NOT public.cliente_tem_acordo_ativo(b.documento)
      AND NOT public.cliente_tem_visita_agendada_ativa(b.documento);
  END LOOP;

  SELECT count(*) INTO v_retirados FROM tmp_plano_distribuicao p WHERE p.acao = 'sai';
  v_sem_acao := v_sem_acao
    + (SELECT count(*) FROM tmp_plano_distribuicao p WHERE p.acao = 'sai' AND p.sem_acao);

  RETURN jsonb_build_object(
    'clientes_atribuidos', v_atribuidos,
    'clientes_retirados', v_retirados,
    'saidas_sem_acao', v_sem_acao
  );
END;
$function$;
