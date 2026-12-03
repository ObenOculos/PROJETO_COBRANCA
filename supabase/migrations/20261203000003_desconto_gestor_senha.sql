-- Desconto do gestor com senha + quem registrou o pagamento (2026-12-03).
--
-- 1. sale_payments.registrado_por_id passa a ser gravado em todo pagamento
--    (usuario logado). Antes so o cobrador em nome de quem foi lancado ficava
--    registrado: no "Lancar como" nao dava para saber qual gestor registrou.
-- 2. Desconto dado pelo gestor pede a senha da propria conta: o app chama
--    confirmar_senha antes de gravar e process_payment exige uma confirmacao
--    certa dos ultimos 10 minutos. Tentativas (certas e erradas) ficam em
--    confirmacoes_senha (so insere; leitura do gestor). 5 erros em 15 minutos
--    bloqueiam novas tentativas por 15 minutos.
--
-- process_payment: corpo copiado de producao (pg_get_functiondef, 03/12).

CREATE TABLE IF NOT EXISTS public.confirmacoes_senha (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id),
  finalidade text NOT NULL,
  ok boolean NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS confirmacoes_senha_user_em_idx
  ON public.confirmacoes_senha (user_id, finalidade, criado_em DESC);

ALTER TABLE public.confirmacoes_senha ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.confirmacoes_senha FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.confirmacoes_senha TO authenticated;

DROP POLICY IF EXISTS confirmacoes_senha_leitura ON public.confirmacoes_senha;
-- Cada um ve as proprias; o gestor ve todas (auditoria). process_payment roda
-- com a permissao de quem chama e le daqui.
CREATE POLICY confirmacoes_senha_leitura ON public.confirmacoes_senha
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT public.app_current_user_id())
    OR (SELECT public.app_current_user_type()) = 'manager'
  );

CREATE OR REPLACE FUNCTION public.confirmar_senha(p_senha text, p_finalidade text DEFAULT 'desconto')
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := public.app_current_user_id();
  v_hash text;
  v_ok boolean;
BEGIN
  IF v_user IS NULL OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Entre no sistema para confirmar a senha.'
      USING ERRCODE = '42501';
  END IF;
  IF p_finalidade IS DISTINCT FROM 'desconto' THEN
    RAISE EXCEPTION 'Finalidade inválida.';
  END IF;

  IF (
    SELECT count(*)
    FROM public.confirmacoes_senha
    WHERE user_id = v_user
      AND NOT ok
      AND criado_em > now() - interval '15 minutes'
  ) >= 5 THEN
    RAISE EXCEPTION 'Muitas tentativas com a senha errada. Aguarde 15 minutos.';
  END IF;

  SELECT encrypted_password INTO v_hash
  FROM auth.users
  WHERE id = auth.uid();

  v_ok := v_hash IS NOT NULL
          AND p_senha IS NOT NULL
          AND extensions.crypt(p_senha, v_hash) = v_hash;

  INSERT INTO public.confirmacoes_senha (user_id, finalidade, ok)
  VALUES (v_user, p_finalidade, v_ok);

  RETURN v_ok;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.confirmar_senha(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirmar_senha(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.process_payment(p_collector_id uuid, p_client_document text, p_payment_amount numeric, p_discount_amount numeric DEFAULT 0, p_payment_method text DEFAULT 'dinheiro'::text, p_notes text DEFAULT ''::text, p_sale_number bigint DEFAULT NULL::bigint, p_juros_amount numeric DEFAULT 0, p_payment_date date DEFAULT NULL::date, p_parcelas bigint[] DEFAULT NULL::bigint[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
    v_payment_id uuid;
    v_remaining_payment numeric;
    v_remaining_discount numeric;
    v_total_pending_client numeric;
    v_installments_to_update record;
    v_client_name text;
    v_collector_name text;
    v_current_pending numeric;
    v_payment_to_apply numeric;
    v_discount_to_apply numeric;
    v_current_received numeric;
    v_current_discount numeric;
    v_current_original numeric;
    v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
    -- Data em que o cliente PAGOU (informada por quem registra); o momento do
    -- registro continua em sale_payments.created_at.
    v_data date := COALESCE(p_payment_date, (now() AT TIME ZONE 'America/Sao_Paulo')::date);
    -- Item 71: autorizacao do gestor usada neste pagamento (NULL = sem desconto,
    -- ou desconto de quem pode dar direto).
    v_pedido_desconto uuid := NULL;
    -- Boleto pago fora de ordem (17/11): saldo das parcelas escolhidas.
    v_saldo_escolhidas numeric;
BEGIN
    IF v_data > v_hoje THEN
        RAISE EXCEPTION 'A data do pagamento não pode ser no futuro.';
    END IF;
    IF v_data < v_hoje - 30 THEN
        RAISE EXCEPTION 'A data do pagamento não pode ser anterior a 30 dias. Fale com o gestor.';
    END IF;

    -- Juros/multa cobrados do cliente: ficam so no registro do pagamento, NAO
    -- abatem parcela (o principal e p_payment_amount). Migration 20261109000008.
    IF COALESCE(p_juros_amount, 0) < 0 THEN
        RAISE EXCEPTION 'Juros/multa não pode ser negativo.';
    END IF;

    -- Item 69: desconto direto so do gestor ou do cobrador externo, que
    -- negocia na rua (decisao do usuario, 2026-11-16).
    -- Item 71: interno, terceirizado e juridico precisam de autorizacao do
    -- gestor aprovada, dentro da validade, pedida por quem registra, para este
    -- cliente e com saldo (aprovado - ja usado) que cubra o desconto. Sessao
    -- sem login (NULL) e barrada (nao tem usuario para casar o pedido).
    IF COALESCE(p_discount_amount, 0) > 0
       AND COALESCE((SELECT app_current_user_type()), '') NOT IN ('manager', 'collector') THEN
        -- Dois pagamentos simultaneos nao gastam a mesma autorizacao duas
        -- vezes. Trava por cliente ate o fim da transacao (process_payment
        -- roda com a permissao de quem chama, sem UPDATE na tabela -- por
        -- isso nao da para usar SELECT ... FOR UPDATE).
        PERFORM pg_advisory_xact_lock(hashtext('pedido_desconto:' || p_client_document));
        SELECT d.id INTO v_pedido_desconto
        FROM public.pedidos_desconto d
        WHERE d.documento = p_client_document
          -- Liberacao de desconto de ACORDO nao vale no Receber pagamento.
          AND d.tipo IN ('parcelas', 'tudo')
          AND d.solicitado_por_id = (SELECT app_current_user_id())
          AND d.decisao = 'aprovado'
          AND d.valido_ate >= v_hoje
          AND d.desconto_aprovado - COALESCE((
                -- discount_amount e real (float): converte antes de somar.
                SELECT round(sum(sp.discount_amount::numeric), 2)
                FROM public.sale_payments sp
                WHERE sp.pedido_desconto_id = d.id
              ), 0) >= round(p_discount_amount, 2) - 0.009
        ORDER BY d.decidido_em DESC
        LIMIT 1;

        IF v_pedido_desconto IS NULL THEN
            RAISE EXCEPTION 'Desconto sem autorização do gestor (ou maior que o autorizado, ou vencida). Peça o desconto ao gestor no Receber pagamento.';
        END IF;
    END IF;

    -- Desconto dado pelo gestor (2026-12-03): pede a senha dele, conferida
    -- por confirmar_senha nos ultimos 10 minutos (vale para as varias vendas
    -- do mesmo pagamento, uma chamada por venda).
    IF COALESCE(p_discount_amount, 0) > 0
       AND (SELECT app_current_user_type()) = 'manager'
       AND NOT EXISTS (
           SELECT 1
           FROM public.confirmacoes_senha c
           WHERE c.user_id = (SELECT app_current_user_id())
             AND c.finalidade = 'desconto'
             AND c.ok
             AND c.criado_em > now() - interval '10 minutes'
       ) THEN
        RAISE EXCEPTION 'Confirme sua senha para dar o desconto.';
    END IF;

    -- Boleto pago fora de ordem (2026-11-17): p_parcelas aponta as parcelas
    -- que o cliente pagou; so elas sao abatidas (as mais antigas em aberto
    -- continuam abertas). Todas precisam ser deste cliente/venda, estar em
    -- aberto e fora de acordo ativo, e o valor nao pode passar do saldo delas
    -- (senao sobraria dinheiro registrado sem abater nada).
    IF p_parcelas IS NOT NULL THEN
        IF cardinality(p_parcelas) = 0 THEN
            RAISE EXCEPTION 'Escolha a parcela que o cliente pagou.';
        END IF;
        IF (
            SELECT count(*)
            FROM public."BANCO_DADOS"
            WHERE id_parcela = ANY (p_parcelas)
              AND documento = p_client_document
              AND (
                p_sale_number IS NULL
                OR (
                  p_sale_number > 0 AND (
                    numero_titulo = p_sale_number
                    OR (numero_titulo IS NULL AND venda_n = p_sale_number)
                  )
                )
                OR (p_sale_number = 0 AND numero_titulo IS NULL AND venda_n IS NULL)
              )
              AND (COALESCE(valor_recebido, 0) + COALESCE(desconto, 0)) < COALESCE(valor_original, 0)
              AND NOT public.titulo_em_acordo_ativo(id_parcela)
        ) <> cardinality(ARRAY(SELECT DISTINCT unnest(p_parcelas))) THEN
            RAISE EXCEPTION 'Parcela escolhida não está em aberto para este cliente (ou está em acordo ativo).';
        END IF;
        SELECT SUM(COALESCE(valor_original, 0) - COALESCE(valor_recebido, 0) - COALESCE(desconto, 0))
          INTO v_saldo_escolhidas
        FROM public."BANCO_DADOS"
        WHERE id_parcela = ANY (p_parcelas);
        IF COALESCE(p_payment_amount, 0) + COALESCE(p_discount_amount, 0) > v_saldo_escolhidas + 0.01 THEN
            RAISE EXCEPTION 'O valor passa do saldo da parcela escolhida.';
        END IF;
    END IF;

    -- Get client and collector names
    SELECT cliente INTO v_client_name FROM public."BANCO_DADOS" WHERE documento = p_client_document LIMIT 1;
    SELECT name INTO v_collector_name FROM public.users WHERE id = p_collector_id LIMIT 1;

    -- Sem isto, um cliente cuja divida esteja inteiramente dentro de um
    -- acordo ativo geraria um sale_payments "fantasma" (credita merito ao
    -- cobrador) sem abater nada de verdade em nenhum titulo.
    IF NOT EXISTS (
        SELECT 1
        FROM public."BANCO_DADOS"
        WHERE documento = p_client_document
          AND (
            p_sale_number IS NULL
            OR (
              p_sale_number > 0 AND (
                numero_titulo = p_sale_number
                OR (numero_titulo IS NULL AND venda_n = p_sale_number)
              )
            )
            OR (p_sale_number = 0 AND numero_titulo IS NULL AND venda_n IS NULL)
          )
          AND (COALESCE(valor_recebido, 0) + COALESCE(desconto, 0)) < COALESCE(valor_original, 0)
          AND NOT public.titulo_em_acordo_ativo(id_parcela)
    ) THEN
        RAISE EXCEPTION 'Não há títulos disponíveis para pagamento direto (podem estar vinculados a um acordo ativo). Registre o pagamento pela tela do acordo.';
    END IF;

    -- Insert into sale_payments
    INSERT INTO public.sale_payments (
        collector_id,
        client_document,
        payment_amount,
        discount_amount,
        payment_method,
        notes,
        sale_number,
        client_name,
        collector_name,
        juros_amount,
        payment_date,
        pedido_desconto_id,
        registrado_por_id
    ) VALUES (
        p_collector_id,
        p_client_document,
        p_payment_amount,
        p_discount_amount,
        p_payment_method,
        p_notes,
        p_sale_number,
        v_client_name,
        v_collector_name,
        round(COALESCE(p_juros_amount, 0), 2),
        v_data,
        v_pedido_desconto,
        -- Quem registrou de fato (2026-12-03): no "Lancar como" o gestor
        -- registra em nome do cobrador e collector_id e o cobrador.
        (SELECT app_current_user_id())
    )
    RETURNING id INTO v_payment_id;

    -- As mudancas de parcela abaixo sao registradas em recebimentos_historico
    -- como origem 'app', ligadas a este pagamento.
    PERFORM set_config('cobranca.origem', 'app', true);
    PERFORM set_config('cobranca.sale_payment_id', v_payment_id::text, true);

    v_remaining_payment := p_payment_amount;
    v_remaining_discount := p_discount_amount;

    -- Loop through pending installments for the client.
    -- Seleção da venda por numero_titulo (fallback venda_n); 0 = avulsa.
    -- Titulos vinculados a acordo ativo ficam de fora (ver RAISE acima e
    -- migration 20261102000005).
    FOR v_installments_to_update IN
        SELECT id_parcela, valor_original, valor_recebido, desconto, venda_n
        FROM public."BANCO_DADOS"
        WHERE documento = p_client_document
          AND (
            p_sale_number IS NULL -- General payment (todas as parcelas)
            OR (
              p_sale_number > 0 AND (
                numero_titulo = p_sale_number
                OR (numero_titulo IS NULL AND venda_n = p_sale_number) -- fallback
              )
            )
            OR (p_sale_number = 0 AND numero_titulo IS NULL AND venda_n IS NULL) -- avulsa
          )
          AND (COALESCE(valor_recebido, 0) + COALESCE(desconto, 0)) < COALESCE(valor_original, 0)
          AND NOT public.titulo_em_acordo_ativo(id_parcela)
          AND (p_parcelas IS NULL OR id_parcela = ANY (p_parcelas))
        ORDER BY data_vencimento ASC, id_parcela ASC
    LOOP
        -- Colunas ja sao numeric (migration 20261102000004) -- sem parsing de texto.
        v_current_original := COALESCE(v_installments_to_update.valor_original, 0);
        v_current_received := COALESCE(v_installments_to_update.valor_recebido, 0);
        v_current_discount := COALESCE(v_installments_to_update.desconto, 0);

        v_current_pending := v_current_original - v_current_received - v_current_discount;

        -- Apply discount first
        IF v_remaining_discount > 0 AND v_current_pending > 0 THEN
            v_discount_to_apply := LEAST(v_remaining_discount, v_current_pending);

            UPDATE public."BANCO_DADOS"
            SET desconto = round(v_current_discount + v_discount_to_apply, 2)
            WHERE id_parcela = v_installments_to_update.id_parcela;

            v_remaining_discount := v_remaining_discount - v_discount_to_apply;
            v_current_pending := v_current_pending - v_discount_to_apply;
            v_current_discount := v_current_discount + v_discount_to_apply;
        END IF;

        -- Apply payment
        IF v_remaining_payment > 0 AND v_current_pending > 0 THEN
            v_payment_to_apply := LEAST(v_remaining_payment, v_current_pending);

            UPDATE public."BANCO_DADOS"
            SET valor_recebido = round(v_current_received + v_payment_to_apply, 2),
                data_de_recebimento = v_data
            WHERE id_parcela = v_installments_to_update.id_parcela;

            v_remaining_payment := v_remaining_payment - v_payment_to_apply;
            v_current_pending := v_current_pending - v_payment_to_apply;
            v_current_received := v_current_received + v_payment_to_apply;
        END IF;

        -- Update status based on the final state of the installment
        UPDATE public."BANCO_DADOS"
        SET status = CASE
                        WHEN v_current_pending <= 0.01 THEN 'Pago'
                        WHEN (v_current_received + v_current_discount) > 0 THEN 'Pago Parcial'
                        ELSE 'Em atraso'
                     END
        WHERE id_parcela = v_installments_to_update.id_parcela;

        -- Exit loop if payment and discount are fully distributed
        IF v_remaining_payment <= 0 AND v_remaining_discount <= 0 THEN
            EXIT;
        END IF;
    END LOOP;

    -- Valor em aberto do cliente nas visitas AINDA EM ABERTO. Visitas fechadas
    -- guardam o valor do momento em que aconteceram. Mantem TODOS os titulos
    -- (inclusive os de acordo ativo) -- e "quanto o cliente deve no total",
    -- nao "quanto pode ser pago por aqui".
    SELECT SUM(COALESCE(valor_original, 0) - COALESCE(valor_recebido, 0) - COALESCE(desconto, 0)) INTO v_total_pending_client
    FROM public."BANCO_DADOS"
    WHERE documento = p_client_document;

    UPDATE public.scheduled_visits
    SET total_pending_value = v_total_pending_client
    WHERE client_document = p_client_document
      AND status IN ('agendada', 'cancelamento_solicitado');

END;
$function$;
