-- 02/12/2026: correção rápida do "pagamento sem baixa na loja" (item 111).
-- Pedido do usuário: o gestor corrige direto na linha da aba
-- Correções › App × Sistema da loja:
--   * "Pedir baixa à loja" (app certo): WhatsApp ao financeiro + marca o
--     envio aqui (enviado_loja_em/por). Continua pendente até a importação
--     ver a baixa.
--   * "Estornar no app" (app errado): estornar_pagamento (já existente, só
--     gestor) no último pagamento do app na parcela. A lista passa a
--     comparar com o recebido ATUAL da parcela, então a linha sai na hora.
--
-- divergencias_pagamento muda o retorno: DROP + CREATE (criada hoje na
-- 20261202000010, sem outra versão em produção).

ALTER TABLE public.pagamento_divergencia_erp
  ADD COLUMN IF NOT EXISTS enviado_loja_em  timestamptz,
  ADD COLUMN IF NOT EXISTS enviado_loja_por uuid REFERENCES public.users(id);

DROP FUNCTION IF EXISTS public.divergencias_pagamento();

-- recebido_app_atual: o que a parcela tem hoje no app (cai na hora com um
-- estorno). pagamento_id/pagamento_valor/pagamento_parcelas: último
-- recebimento do app na parcela (o que o estorno rápido usa); só se oferece
-- o estorno rápido quando esse pagamento tocou uma parcela só.
CREATE FUNCTION public.divergencias_pagamento()
 RETURNS TABLE (
   id_parcela bigint, erp text, documento text, cliente text, nome_da_loja text,
   venda bigint, parcela bigint, valor_original numeric, recebido_app numeric,
   recebido_app_atual numeric, recebido_erp numeric, status_erp text,
   pago_no_app_em date, registrado_por text, forma_pagamento text,
   pagamento_id uuid, pagamento_disponivel numeric, pagamento_parcelas integer,
   em_aberto_desde timestamptz, conferido_em timestamptz, resolvido_em timestamptz,
   enviado_loja_em timestamptz, enviado_loja_por text
 )
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem ver as divergências.';
  END IF;

  RETURN QUERY
  SELECT d.id_parcela, d.erp, b.documento, b.cliente, b.nome_da_loja,
         COALESCE(b.numero_titulo, b.venda_n), b.parcela, b.valor_original,
         d.recebido_app, round(COALESCE(b.valor_recebido, 0), 2), d.recebido_erp,
         d.status_erp, b.data_de_recebimento, sp.quem, sp.forma,
         sp.pagamento_id, sp.disponivel, sp.parcelas,
         d.em_aberto_desde, d.conferido_em, d.resolvido_em,
         d.enviado_loja_em, ue.name
  FROM public.pagamento_divergencia_erp d
  JOIN public."BANCO_DADOS" b ON b.id_parcela = d.id_parcela
  LEFT JOIN public.users ue ON ue.id = d.enviado_loja_por
  LEFT JOIN LATERAL (
    SELECT COALESCE(u.name, p.collector_name) AS quem,
           p.payment_method AS forma,
           p.id AS pagamento_id,
           round(p.payment_amount + COALESCE((SELECT sum(e.payment_amount)
                                               FROM public.sale_payments e
                                               WHERE e.estorno_de = p.id), 0), 2) AS disponivel,
           (SELECT count(DISTINCT h2.id_parcela)::integer
            FROM public.recebimentos_historico h2
            WHERE h2.sale_payment_id = p.id) AS parcelas
    FROM public.recebimentos_historico h
    JOIN public.sale_payments p ON p.id = h.sale_payment_id
    LEFT JOIN public.users u ON u.id = COALESCE(p.registrado_por_id, p.collector_id)
    WHERE h.id_parcela = d.id_parcela
      AND h.origem = 'app'
      AND h.recebido_depois > COALESCE(h.recebido_antes, 0)
    ORDER BY h.registrado_em DESC
    LIMIT 1
  ) sp ON true
  WHERE d.resolvido_em IS NULL
     OR d.resolvido_em > now() - interval '30 days';
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.divergencias_pagamento() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.divergencias_pagamento() TO authenticated;

-- Marca "pedido de baixa enviado à loja" (só gestor; vale o último envio).
CREATE OR REPLACE FUNCTION public.marcar_divergencia_pagamento_enviada(p_id_parcela bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas gestores podem executar esta ação.';
  END IF;
  UPDATE public.pagamento_divergencia_erp
  SET enviado_loja_em = now(),
      enviado_loja_por = (SELECT app_current_user_id())
  WHERE id_parcela = p_id_parcela
    AND resolvido_em IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esta divergência não está mais em aberto.';
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.marcar_divergencia_pagamento_enviada(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marcar_divergencia_pagamento_enviada(bigint) TO authenticated;
