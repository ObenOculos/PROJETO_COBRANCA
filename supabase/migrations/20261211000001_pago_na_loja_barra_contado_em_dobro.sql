-- "Pago na loja" aceitava pagamento que ja contava para o cobrador (2026-12-11).
--
-- Achado em producao: 75 parcelas de novembro (R$ 19.187,11) contadas duas
-- vezes, uma pela importacao do Cedrus (sale_payments) e outra pela atribuicao;
-- e 4 (R$ 4.355,98) pelo pagamento do app + titulo "Outras entradas" do
-- Ciclone. A trava so olhava recebimentos_historico, onde nenhum dos dois
-- aparece. Regra unica: vale para o pedido do cobrador, a aprovacao, a excecao
-- do gestor e as listas. Corpo copiado de PRODUCAO (pg_get_functiondef, 11/12);
-- so entram os dois WHEN marcados com (11/12). So funcao, sem dados.

CREATE OR REPLACE FUNCTION public.atribuicao_bloqueio_parcela(p_id_parcela bigint)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN b.id_parcela IS NULL OR COALESCE(b.valor_recebido, 0) <= 0
         OR b.data_de_recebimento IS NULL THEN
      'Parcela não está paga no ERP.'
    WHEN lower(trim(COALESCE(b.status, ''))) IN ('cancelado', 'agrupado', 'renegociado') THEN
      'Parcela cancelada ou renegociada.'
    WHEN b.situacao = 'Em acordo' THEN 'Parcela em acordo.'
    WHEN EXISTS (
      SELECT 1 FROM public.recebimentos_historico h
      WHERE h.id_parcela = p_id_parcela
        AND h.origem IN ('app', 'acordo', 'estorno')
    ) THEN 'Tem pagamento lançado no app.'
    WHEN EXISTS (
      SELECT 1
      FROM public.acordos a
      WHERE b.data_de_recebimento
              >= (a.created_at AT TIME ZONE 'America/Sao_Paulo')::date
        AND (a.status IN ('ativo', 'cumprido')
             OR b.data_de_recebimento
                  <= (a.resolved_at AT TIME ZONE 'America/Sao_Paulo')::date)
        AND (
          -- (1) titulo atrelado ao acordo
          EXISTS (
            SELECT 1 FROM public.acordo_titulos at
            WHERE at.acordo_id = a.id AND at.collection_id = p_id_parcela
          )
          -- (2) parcela gerada pela renegociacao do Ciclone desse acordo
          OR EXISTS (
            SELECT 1
            FROM public.ciclone_renegociacao_titulos g
            JOIN public.ciclone_renegociacoes r ON r.baixa_uuid = g.baixa_uuid
            JOIN public.ciclone_renegociacao_titulos o
              ON o.baixa_uuid = g.baixa_uuid AND o.papel = 'origem'
            JOIN public.acordo_titulos at
              ON at.collection_id = o.id_parcela AND at.acordo_id = a.id
            WHERE g.id_parcela = p_id_parcela
              AND g.papel = 'gerado'
              AND r.data_baixa
                    >= (a.created_at AT TIME ZONE 'America/Sao_Paulo')::date
          )
        )
    ) THEN 'Parcela do acordo — o pagamento já conta pelo acordo.'
    -- (11/12) "Outras entradas" do Ciclone (tipo 121): registro do PIX no
    -- caixa, criado e baixado no dia em que a parcela original foi baixada.
    WHEN b.tipo_titulo_erp = 121
         AND b.data_lancamento = b.data_de_recebimento
         AND EXISTS (
           SELECT 1 FROM public."BANCO_DADOS" o
           WHERE o.documento = b.documento
             AND o.id_parcela <> b.id_parcela
             AND o.tipo_titulo_erp IS DISTINCT FROM 121
             AND COALESCE(o.valor_recebido, 0) > 0
             AND o.data_de_recebimento BETWEEN b.data_de_recebimento - 3
                                           AND b.data_de_recebimento + 3
         ) THEN 'Entrada de caixa da loja — o pagamento já está na parcela original.'
    -- (11/12) Pagamento importado do Cedrus: nao deixa rastro em
    -- recebimentos_historico. Barra enquanto o valor importado ainda cobre
    -- esta baixa, descontadas as baixas mais proximas da data do pagamento
    -- (outra parcela paga dias depois continua podendo ser atribuida).
    WHEN EXISTS (
      SELECT 1
      FROM public.sale_payments sp
      WHERE sp.client_document = b.documento
        AND sp.payment_method = 'Cedrus'
        AND sp.payment_amount > 0
        AND b.data_de_recebimento BETWEEN sp.payment_date - 1
                                      AND sp.payment_date + 5
        AND sp.payment_amount + COALESCE(sp.juros_amount, 0)
            + COALESCE((SELECT sum(e.payment_amount)
                        FROM public.sale_payments e
                        WHERE e.estorno_de = sp.id), 0)
            - COALESCE((
                SELECT sum(o.valor_recebido)
                FROM public."BANCO_DADOS" o
                WHERE o.documento = b.documento
                  AND o.id_parcela <> b.id_parcela
                  AND o.tipo_titulo_erp IS DISTINCT FROM 121
                  AND COALESCE(o.valor_recebido, 0) > 0
                  AND o.data_de_recebimento BETWEEN sp.payment_date - 1
                                                AND sp.payment_date + 5
                  AND (abs(o.data_de_recebimento - sp.payment_date), o.id_parcela)
                      < (abs(b.data_de_recebimento - sp.payment_date), b.id_parcela)
              ), 0) >= b.valor_recebido - 1
    ) THEN 'Pagamento já contado pela importação do Cedrus.'
    ELSE NULL
  END
  FROM (SELECT 1) x
  LEFT JOIN public."BANCO_DADOS" b ON b.id_parcela = p_id_parcela;
$function$;
