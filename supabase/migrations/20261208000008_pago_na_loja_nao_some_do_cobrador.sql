-- ============================================================================
-- "Pago na loja" atribuído ao cobrador sumia do recebido dele quando o cliente
-- saía da carteira (achado 08/12/2026, reclamação dos cobradores: "fechamos o
-- mês com um número e está só diminuindo").
--
-- Causa: a view atribuicoes_pagamento_vigentes é security_invoker e calcula
-- valor_vigente = LEAST(valor_aprovado, BANCO_DADOS.valor_recebido) com LEFT
-- JOIN em BANCO_DADOS. Para o cobrador, a RLS de BANCO_DADOS só mostra
-- parcelas com user_id = ele (carteira de HOJE): cliente que saiu da carteira
-- -> parcela invisível -> valor_recebido NULL -> vigente 0 -> linha filtrada.
-- Em 08/12, novembro: Monalisa R$ 5.470,66 (tela 33.000 x real 38.470,19),
-- José R$ 9.642,73, Jonathan R$ 1.295, Aline R$ 225, Francisco R$ 100.
-- O gestor (vê todo BANCO_DADOS) não tinha o problema.
--
-- Correção: o valor recebido da parcela é lido por uma função SECURITY
-- DEFINER que só responde a quem pode ver a ATRIBUIÇÃO (gestor ou quem a
-- solicitou) -- mesma regra da RLS de atribuicoes_pagamento, então o cobrador
-- não passa a ver nada de parcela alheia além do valor do pagamento que ele
-- mesmo atribuiu. A regra "some se o ERP desfizer a baixa" continua.
-- View recriada a partir da definição de PRODUÇÃO (pg_get_viewdef, 08/12),
-- mesmas colunas e ordem; continua security_invoker.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.valor_recebido_parcela_atribuida(p_atribuicao_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT b.valor_recebido
  FROM public.atribuicoes_pagamento ap
  JOIN public."BANCO_DADOS" b ON b.id_parcela = ap.id_parcela
  WHERE ap.id = p_atribuicao_id
    AND (public.app_current_user_type() = 'manager'
         OR ap.solicitado_por_id = public.app_current_user_id());
$$;

COMMENT ON FUNCTION public.valor_recebido_parcela_atribuida(uuid) IS
  'Valor recebido hoje da parcela de uma atribuição de pagamento, para o gestor ou para quem solicitou a atribuição (independe da carteira atual). Usada por atribuicoes_pagamento_vigentes.';

REVOKE EXECUTE ON FUNCTION public.valor_recebido_parcela_atribuida(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.valor_recebido_parcela_atribuida(uuid) TO authenticated;

CREATE OR REPLACE VIEW public.atribuicoes_pagamento_vigentes
WITH (security_invoker = true) AS
 SELECT id,
    lote,
    id_parcela,
    documento,
    cliente,
    venda,
    parcela,
    valor,
    data_pagamento,
    observacao,
    ultimo_contato_em,
    solicitado_por_id,
    created_at,
    decisao,
    valor_aprovado,
    resposta,
    decidido_por_id,
    decidido_em,
    excecao,
    valor_vigente
   FROM ( SELECT ap.id,
            ap.lote,
            ap.id_parcela,
            ap.documento,
            ap.cliente,
            ap.venda,
            ap.parcela,
            ap.valor,
            ap.data_pagamento,
            ap.observacao,
            ap.ultimo_contato_em,
            ap.solicitado_por_id,
            ap.created_at,
            ap.decisao,
            ap.valor_aprovado,
            ap.resposta,
            ap.decidido_por_id,
            ap.decidido_em,
            ap.excecao,
            LEAST(ap.valor_aprovado,
                  COALESCE(public.valor_recebido_parcela_atribuida(ap.id), (0)::numeric)) AS valor_vigente
           FROM atribuicoes_pagamento ap
          WHERE ((ap.decisao = 'aprovado'::text) AND (ap.desfeita_em IS NULL))) x
  WHERE (valor_vigente > (0)::numeric);
