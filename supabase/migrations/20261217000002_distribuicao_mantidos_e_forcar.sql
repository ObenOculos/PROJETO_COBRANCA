-- Distribuicao da carteira (17/12/2026, pedido do usuario).
-- Caso real: faixa do Alvaro (31 a 1500 dias, Focco Brasil) estimava 230
-- clientes com outro cobrador, mas a simulacao nao trazia nenhum e nao dizia
-- por que. Eram 193 do Jose (agiu nos ultimos 30 dias; 138 pela atribuicao
-- manual do gestor), 34 do Fabio ("abaixo da 1a faixa dele": a faixa dele
-- comeca em 1826) e 3 do Alemao (sem faixa, ja aparecem como 'retido').
--
-- plano_distribuicao_carteira (corpo de producao de 17/12 +):
--  * cliente que outra regra cobre e fica com o atual volta como 'mantido',
--    motivo em bloqueado_por: faixa_do_dono | acao_recente;
--  * "abaixo da 1a faixa do dono" so segura quando nenhuma outra regra cobre
--    (era para a carencia);
--  * p_perfis->'forcar' (documentos): o gestor autoriza a troca mesmo assim,
--    inclusive de cliente com agendamento ativo (a visita segue o novo dono
--    pelo trg_agendamento_segue_carteira). Acordo ativo trava sempre.
-- _aplicar_distribuicao_carteira: troca autorizada grava o motivo
--   'distribuicao_autorizada_gestor' no historico. Linha 'mantido' nunca e
--   aplicada (o filtro e entra/troca/sai).
-- Assinaturas e permissoes nao mudam (CREATE OR REPLACE).

CREATE OR REPLACE FUNCTION public.plano_distribuicao_carteira(p_perfis jsonb, p_retirar_de uuid[] DEFAULT '{}'::uuid[])
 RETURNS TABLE(documento text, cliente text, loja text, atraso integer, situacao text, cobrador_atual uuid, cobrador_destino uuid, acao text, bloqueado_por text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_carga jsonb;
  v_encerramento text[] := ARRAY(
    SELECT jsonb_array_elements_text(COALESCE(p_perfis->'encerramento', '[]'::jsonb))
  );
  c record;
  v_dest uuid;
  v_bloq text;
  v_ativo boolean;
  -- Selecao de cobradores (2026-11-19): p_perfis->'cobradores' = lista de
  -- ids. Ausente = todos (rotina automatica e chamadas antigas).
  v_sel uuid[] := CASE
    WHEN jsonb_typeof(p_perfis->'cobradores') = 'array' THEN ARRAY(
      SELECT jsonb_array_elements_text(p_perfis->'cobradores')::uuid
    )
  END;
  -- 17/12: clientes que o GESTOR autorizou mudar mesmo com a regra que os
  -- seguraria com o cobrador atual (p_perfis->'forcar' = documentos). So a
  -- tela do gestor manda; a rotina automatica nao.
  v_forcar text[] := ARRAY(
    SELECT jsonb_array_elements_text(COALESCE(p_perfis->'forcar', '[]'::jsonb))
  );
  v_motivo text;
BEGIN
  SELECT COALESCE(jsonb_object_agg(x.user_id::text, x.n), '{}'::jsonb) INTO v_carga
  FROM (
    SELECT b.user_id, count(DISTINCT b.documento) AS n
    FROM public."BANCO_DADOS" b
    WHERE b.user_id IS NOT NULL
      AND lower(trim(COALESCE(b.status, ''))) <> 'cancelado'
      AND (COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0) - COALESCE(b.desconto, 0)) > 0.01
    GROUP BY b.user_id
  ) x;

  FOR c IN
    WITH abertos AS (
      SELECT b.documento, b.cliente, b.user_id, b.situacao, b.nome_da_loja, b.data_vencimento
      FROM public."BANCO_DADOS" b
      WHERE b.documento IS NOT NULL
        AND lower(trim(COALESCE(b.status, ''))) <> 'cancelado'
        AND (COALESCE(b.valor_original, 0) - COALESCE(b.valor_recebido, 0) - COALESCE(b.desconto, 0)) > 0.01
    ), por_cliente AS (
      SELECT
        a.documento,
        (array_agg(a.cliente ORDER BY a.data_vencimento ASC NULLS LAST, a.nome_da_loja))[1] AS cliente,
        (array_agg(a.nome_da_loja ORDER BY a.data_vencimento ASC NULLS LAST, a.nome_da_loja))[1] AS loja,
        (array_agg(a.user_id ORDER BY a.user_id NULLS LAST))[1] AS user_id,
        max(a.situacao) AS situacao
      FROM abertos a
      GROUP BY a.documento
    ), cheque AS (
      -- Item 87: condicao de cheque fica fora da distribuicao (quem ainda
      -- estiver com cobrador sai por retirar_clientes_cheque_da_carteira).
      SELECT x.documento FROM public.clientes_condicao_cheque() x
    )
    SELECT pc.*, public.cliente_max_atraso_dias(pc.documento) AS atraso
    FROM por_cliente pc
    WHERE NOT EXISTS (SELECT 1 FROM cheque ch WHERE ch.documento = pc.documento)
    -- 6 = atraso: por ordinal porque "atraso" sem prefixo colide com o
    -- parametro OUT de mesmo nome (plpgsql recusa referencia ambigua).
    ORDER BY 6 DESC, pc.documento
  LOOP
    IF c.situacao = ANY (v_encerramento) THEN
      CONTINUE;
    END IF;

    -- Dono da regra ativa que cobre o cliente (menor carga primeiro).
    SELECT r.collector_id INTO v_dest
    FROM public.collector_overdue_ranges r
    JOIN public.users u ON u.id = r.collector_id
    WHERE r.vigente_ate IS NULL AND r.ativa
      AND u.active IS DISTINCT FROM false
      AND (p_perfis->'perfis') ? u.type
      AND r.collector_id IS DISTINCT FROM c.user_id
      AND public.faixa_cobre_cliente(r.min_dias, r.max_dias, r.lojas, c.atraso, c.loja)
      AND (
        c.situacao IS NULL
        OR c.situacao NOT LIKE 'Aguardando %'
        OR c.situacao IN (
          SELECT jsonb_array_elements_text(p_perfis->'perfis'->u.type->'manter')
        )
      )
    ORDER BY COALESCE((v_carga->>r.collector_id::text)::integer, 0), r.collector_id
    LIMIT 1;

    IF c.user_id IS NOT NULL THEN
      SELECT u.active IS DISTINCT FROM false INTO v_ativo
      FROM public.users u WHERE u.id = c.user_id;
      v_ativo := COALESCE(v_ativo, false);

      -- Cobrador ATIVO sem regra = carteira manual: a distribuicao nao tira
      -- dele por conta propria (2026-11-09, substitui a "regra mestre" do
      -- 20261109000003). Cliente que nenhuma regra cobre fica; cliente que
      -- uma regra cobre so vai para o dono dela se o GESTOR marcou este
      -- cobrador em p_retirar_de -- senao volta como 'retido' (aviso com
      -- checkbox na tela), sem mexer.
      IF v_ativo AND NOT EXISTS (
        SELECT 1 FROM public.collector_overdue_ranges r
        WHERE r.collector_id = c.user_id AND r.vigente_ate IS NULL
      ) THEN
        IF v_dest IS NULL THEN
          CONTINUE;
        END IF;
        IF NOT (c.user_id = ANY (COALESCE(p_retirar_de, '{}'::uuid[]))) THEN
          IF v_sel IS NOT NULL
             AND NOT (COALESCE(c.user_id = ANY (v_sel), false)
                      OR COALESCE(v_dest = ANY (v_sel), false)) THEN
            CONTINUE;
          END IF;
          v_bloq := CASE
            WHEN public.cliente_tem_acordo_ativo(c.documento) THEN 'acordo_ativo'
            WHEN public.cliente_tem_visita_agendada_ativa(c.documento)
                 AND NOT (c.documento = ANY (v_forcar)) THEN 'agendamento_ativo'
            ELSE NULL
          END;
          documento := c.documento; cliente := c.cliente; loja := c.loja;
          atraso := c.atraso; situacao := c.situacao; cobrador_atual := c.user_id;
          cobrador_destino := v_dest; acao := 'retido'; bloqueado_por := v_bloq;
          RETURN NEXT;
          CONTINUE;
        END IF;
      -- Cobrador ativo COM regra: fica com o que alguma regra dele cobre
      -- (ativa ou pausada), com quem esta abaixo da 1a faixa dele na loja e
      -- com quem ele AGIU nos ultimos 30 dias (item 55, como no Cedrus).
      -- 17/12: (1) "abaixo da 1a faixa" so segura quando nenhuma outra regra
      -- cobre o cliente (era para a carencia; segurava, p.ex., todo cliente
      -- abaixo de 1826 dias de quem cobra 1826+); (2) quando outra regra
      -- cobre e o cliente fica, volta como 'mantido' com o motivo em
      -- bloqueado_por (antes era pulado sem linha e a tela nao mostrava);
      -- (3) o gestor pode autorizar a troca (v_forcar).
      ELSIF v_ativo THEN
        v_motivo := CASE
          WHEN EXISTS (
            SELECT 1 FROM public.collector_overdue_ranges r
            WHERE r.collector_id = c.user_id
              AND r.vigente_ate IS NULL
              AND public.faixa_cobre_cliente(r.min_dias, r.max_dias, r.lojas, c.atraso, c.loja)
          ) THEN 'faixa_do_dono'
          WHEN public.cobrador_teve_acao_recente(c.documento, c.user_id)
            THEN 'acao_recente'
          WHEN v_dest IS NULL AND c.atraso < (
            SELECT min(r.min_dias) FROM public.collector_overdue_ranges r
            WHERE r.collector_id = c.user_id
              AND r.vigente_ate IS NULL
              AND (r.lojas IS NULL OR c.loja = ANY (r.lojas))
          ) THEN 'abaixo_da_faixa'
        END;
        IF v_motivo IS NOT NULL THEN
          -- Ninguem mais cobre: fica, sem linha (como antes).
          IF v_dest IS NULL THEN
            CONTINUE;
          END IF;
          IF NOT (c.documento = ANY (v_forcar)) THEN
            IF v_sel IS NOT NULL
               AND NOT (COALESCE(c.user_id = ANY (v_sel), false)
                        OR COALESCE(v_dest = ANY (v_sel), false)) THEN
              CONTINUE;
            END IF;
            documento := c.documento; cliente := c.cliente; loja := c.loja;
            atraso := c.atraso; situacao := c.situacao; cobrador_atual := c.user_id;
            cobrador_destino := v_dest; acao := 'mantido'; bloqueado_por := v_motivo;
            RETURN NEXT;
            CONTINUE;
          END IF;
          -- Autorizado pelo gestor: segue para a troca abaixo.
        END IF;
      END IF;
    END IF;

    IF c.user_id IS NULL AND v_dest IS NULL THEN
      IF v_sel IS NOT NULL THEN
        CONTINUE;
      END IF;
      documento := c.documento; cliente := c.cliente; loja := c.loja;
      atraso := c.atraso; situacao := c.situacao; cobrador_atual := NULL;
      cobrador_destino := NULL; acao := 'sem_regra'; bloqueado_por := NULL;
      RETURN NEXT;
      CONTINUE;
    END IF;

    IF v_sel IS NOT NULL
       AND NOT (COALESCE(c.user_id = ANY (v_sel), false)
                      OR COALESCE(v_dest = ANY (v_sel), false)) THEN
      CONTINUE;
    END IF;

    v_bloq := CASE
      WHEN public.cliente_tem_acordo_ativo(c.documento) THEN 'acordo_ativo'
      -- Agendamento: o gestor pode autorizar (a visita segue o novo dono,
      -- trg_agendamento_segue_carteira). Acordo ativo trava sempre.
      WHEN public.cliente_tem_visita_agendada_ativa(c.documento)
           AND NOT (c.documento = ANY (v_forcar)) THEN 'agendamento_ativo'
      ELSE NULL
    END;

    documento := c.documento; cliente := c.cliente; loja := c.loja;
    atraso := c.atraso; situacao := c.situacao; cobrador_atual := c.user_id;
    cobrador_destino := v_dest; bloqueado_por := v_bloq;
    acao := CASE
      WHEN c.user_id IS NULL THEN 'entra'
      WHEN v_dest IS NOT NULL THEN 'troca'
      ELSE 'sai'
    END;
    RETURN NEXT;

    IF v_bloq IS NULL THEN
      IF v_dest IS NOT NULL THEN
        v_carga := jsonb_set(v_carga, ARRAY[v_dest::text],
          to_jsonb(COALESCE((v_carga->>v_dest::text)::integer, 0) + 1));
      END IF;
      IF c.user_id IS NOT NULL THEN
        v_carga := jsonb_set(v_carga, ARRAY[c.user_id::text],
          to_jsonb(COALESCE((v_carga->>c.user_id::text)::integer, 0) - 1));
      END IF;
    END IF;
  END LOOP;
END;
$function$;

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
                      WHERE r.collector_id = p.cobrador_atual AND r.vigente_ate IS NULL)) AS sem_acao,
         -- 17/12: troca autorizada pelo gestor (p_perfis->'forcar').
         p.documento IN (SELECT jsonb_array_elements_text(COALESCE(p_perfis->'forcar', '[]'::jsonb))) AS forcado
  FROM public.plano_distribuicao_carteira(p_perfis, COALESCE(p_retirar_de, '{}'::uuid[])) p
  WHERE p.acao IN ('entra', 'troca', 'sai') AND p.bloqueado_por IS NULL;

  FOR d IN
    SELECT p.cobrador_destino, u.type, p.sem_acao, p.forcado, array_agg(p.documento) AS docs
    FROM tmp_plano_distribuicao p
    JOIN public.users u ON u.id = p.cobrador_destino
    WHERE p.acao IN ('entra', 'troca')
    GROUP BY p.cobrador_destino, u.type, p.sem_acao, p.forcado
  LOOP
    PERFORM set_config('cobranca.motivo',
      CASE WHEN d.forcado THEN 'distribuicao_autorizada_gestor'
           WHEN d.sem_acao THEN 'fora_da_faixa_sem_acao' ELSE p_motivo END, true);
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
      AND (d.forcado OR NOT public.cliente_tem_visita_agendada_ativa(b.documento));
    v_atribuidos := v_atribuidos + cardinality(d.docs);
    IF d.sem_acao AND NOT d.forcado THEN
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

-- aplicar_distribuicao_carteira: corpo de producao; so nao salva 'forcar' na
-- configuracao que a rotina automatica le.
CREATE OR REPLACE FUNCTION public.aplicar_distribuicao_carteira(p_perfis jsonb, p_retirar_de uuid[] DEFAULT '{}'::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '120s'
AS $function$
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem aplicar a distribuição da carteira.';
  END IF;
  -- Regras de perfil do app, reaproveitadas pela rotina automatica.
  INSERT INTO public.distribuicao_config (id, perfis, atualizado_em, atualizado_por)
  -- Sem 'cobradores': a selecao vale so para esta aplicacao manual; a
  -- rotina automatica continua distribuindo para todos.
  -- Sem 'forcar' (17/12): a autorizacao do gestor vale so para esta
  -- aplicacao; salvo aqui, a rotina diaria forcaria esses clientes sempre.
  VALUES (1, p_perfis - 'cobradores' - 'forcar', now(), (SELECT app_current_user_id())::text)
  ON CONFLICT (id) DO UPDATE
    SET perfis = EXCLUDED.perfis, atualizado_em = now(), atualizado_por = EXCLUDED.atualizado_por;
  RETURN public._aplicar_distribuicao_carteira(
    p_perfis, p_retirar_de, 'distribuicao_regra', (SELECT app_current_user_id())::text);
END;
$function$;
