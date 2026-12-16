-- Cliente sem saldo por cancelamento sai da carteira na hora (16/12/2026,
-- pedido do usuario: "Se estiver cancelado ... pode retirar imediatamente da
-- carteira da pessoa, independente de agendamentos"; "para todos os
-- cancelamentos").
--
-- Antes: venda cancelada (SSOtica, gestor no app, ou Ciclone pelo sync)
-- zerava o saldo, mas o cliente ficava com o cobrador ate a rotina de
-- quitados (liberar_quitados_da_carteira, 7 dias depois). Nao ha nada a
-- cobrar nem credito a ver: so ocupava a carteira.
--
-- Agora: gatilho por comando em BANCO_DADOS (mesmo padrao dos outros
-- gatilhos de carteira). Quando alguma parcela PASSA a cancelada e o cliente
-- fica sem saldo, o cliente sai da carteira no mesmo comando:
--   * pega todos os caminhos (cancelar_parcelas_ssotica, cancelar_vendas,
--     sync do Ciclone) sem mexer neles;
--   * cliente com outra venda em aberto fica com o cobrador;
--   * cliente com acordo ativo nao sai (protecao; mesma regra dos quitados);
--   * parcela de gestor nao e mexida (mesma regra dos quitados);
--   * agendamento em aberto: o gatilho agendamento_segue_carteira cancela
--     ("cliente saiu da carteira do cobrador");
--   * historico: atribuicoes_historico com motivo 'venda_cancelada'.
-- Pagamento ja recebido continua contando para quem recebeu (nao muda
-- sale_payments, acordo_pagamentos nem atribuicoes_pagamento).
--
-- Sync do Ciclone: titulo cancelado e titulo novo do mesmo cliente no mesmo
-- lote (upsert de ate 500) chegam no mesmo comando; o gatilho roda no fim
-- do comando, com o titulo novo ja la (e ja herdado o cobrador), entao o
-- cliente fica.

CREATE OR REPLACE FUNCTION public.trg_liberar_cancelados_da_carteira()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_docs        text[];
  v_motivo_ant  text;
  v_usuario_ant text;
  v_lib_ant     text;
BEGIN
  -- Caminho rapido: quase todo UPDATE nao cancela nada.
  SELECT array_agg(DISTINCT n.documento)
  INTO v_docs
  FROM novas n
  JOIN antigas o ON o.id_parcela = n.id_parcela
  WHERE n.documento IS NOT NULL
    AND lower(trim(COALESCE(n.status, ''))) = 'cancelado'
    AND lower(trim(COALESCE(o.status, ''))) <> 'cancelado';

  IF v_docs IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT array_agg(d.doc)
  INTO v_docs
  FROM unnest(v_docs) AS d(doc)
  WHERE NOT public.cliente_tem_acordo_ativo(d.doc)
    -- Sem saldo: nenhuma parcela fora de cancelada/agrupada/renegociada
    -- com valor em aberto (mesma regra de hasInstallmentBalance no app).
    AND NOT EXISTS (
      SELECT 1
      FROM public."BANCO_DADOS" b
      WHERE b.documento = d.doc
        AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
        AND COALESCE(b.valor_original, 0)
          - COALESCE(b.valor_recebido, 0)
          - COALESCE(b.desconto, 0) > 0.01
    )
    -- Algo a soltar: cobrador (nao gestor) ou situacao sem cobrador.
    AND EXISTS (
      SELECT 1
      FROM public."BANCO_DADOS" b
      LEFT JOIN public.users u ON u.id = b.user_id
      WHERE b.documento = d.doc
        AND (
          (b.user_id IS NOT NULL AND u.type IS DISTINCT FROM 'manager')
          OR (b.user_id IS NULL AND b.situacao IS NOT NULL)
        )
    );

  IF v_docs IS NULL THEN
    RETURN NULL;
  END IF;

  -- Guarda e devolve as configuracoes da transacao: quem chamou (ex.:
  -- cancelar_vendas) pode seguir gravando depois deste comando.
  v_motivo_ant  := current_setting('cobranca.motivo', true);
  v_usuario_ant := current_setting('cobranca.usuario_id', true);
  v_lib_ant     := current_setting('cobranca.liberacao_autorizada', true);

  PERFORM set_config('cobranca.motivo', 'venda_cancelada', true);
  PERFORM set_config('cobranca.usuario_id',
    COALESCE((SELECT public.app_current_user_id())::text, ''), true);
  -- trg_protege_atribuicao aceita user_id -> NULL com esta autorizacao
  -- (o sync roda sem gestor logado).
  PERFORM set_config('cobranca.liberacao_autorizada', 'true', true);

  UPDATE public."BANCO_DADOS" b
  SET user_id  = NULL,
      situacao = NULL
  WHERE b.documento = ANY (v_docs)
    AND (b.user_id IS NOT NULL OR b.situacao IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = b.user_id AND u.type = 'manager'
    );

  PERFORM set_config('cobranca.liberacao_autorizada', COALESCE(v_lib_ant, ''), true);
  PERFORM set_config('cobranca.usuario_id', COALESCE(v_usuario_ant, ''), true);
  PERFORM set_config('cobranca.motivo', COALESCE(v_motivo_ant, ''), true);

  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS liberar_cancelados_da_carteira_upd ON public."BANCO_DADOS";
CREATE TRIGGER liberar_cancelados_da_carteira_upd
AFTER UPDATE ON public."BANCO_DADOS"
REFERENCING OLD TABLE AS antigas NEW TABLE AS novas
FOR EACH STATEMENT
EXECUTE FUNCTION public.trg_liberar_cancelados_da_carteira();

-- Funcao de gatilho: ninguem chama direto.
REVOKE EXECUTE ON FUNCTION public.trg_liberar_cancelados_da_carteira() FROM PUBLIC, anon, authenticated;

-- Quem ja esta assim hoje (cancelado, sem saldo, sem nada pago no cliente,
-- ainda na carteira): sai agora, com o mesmo motivo. So clientes em que
-- TODAS as parcelas estao fora da cobranca e nada foi recebido -- quem
-- pagou outra venda segue a regra dos quitados (7 dias).
DO $$
DECLARE
  v_docs text[];
BEGIN
  SELECT array_agg(q.documento)
  INTO v_docs
  FROM (
    SELECT b.documento
    FROM public."BANCO_DADOS" b
    LEFT JOIN public.users u ON u.id = b.user_id
    WHERE b.documento IS NOT NULL
    GROUP BY b.documento
    HAVING bool_and(lower(trim(COALESCE(b.status, ''))) IN ('cancelado', 'agrupado', 'renegociado'))
       AND bool_or(lower(trim(COALESCE(b.status, ''))) = 'cancelado')
       AND COALESCE(sum(b.valor_recebido), 0) <= 0.01
       AND bool_or(b.user_id IS NOT NULL AND u.type IS DISTINCT FROM 'manager')
  ) q
  WHERE NOT public.cliente_tem_acordo_ativo(q.documento);

  IF v_docs IS NULL THEN
    RETURN;
  END IF;

  PERFORM set_config('cobranca.motivo', 'venda_cancelada', true);
  PERFORM set_config('cobranca.usuario_id', '', true);
  PERFORM set_config('cobranca.liberacao_autorizada', 'true', true);

  UPDATE public."BANCO_DADOS" b
  SET user_id  = NULL,
      situacao = NULL
  WHERE b.documento = ANY (v_docs)
    AND (b.user_id IS NOT NULL OR b.situacao IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = b.user_id AND u.type = 'manager'
    );

  PERFORM set_config('cobranca.liberacao_autorizada', '', true);
  PERFORM set_config('cobranca.motivo', '', true);

  RAISE NOTICE 'Clientes com venda cancelada que sairam da carteira: %', cardinality(v_docs);
END;
$$;
