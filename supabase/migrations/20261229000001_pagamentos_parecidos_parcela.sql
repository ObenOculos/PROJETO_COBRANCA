-- Aviso de pagamento parecido: dizer DE QUAL PARCELA foi a baixa (29/12).
--
-- Cliente com parcelas de valor igual via "Este pagamento ja pode estar
-- registrado" por causa da baixa da parcela ANTERIOR, sem como saber que era
-- outra. A regra da busca nao muda (mesmo cliente, ate R$ 3 de diferenca,
-- mesmos dias): so voltam mais tres colunas para a tela explicar.
--
-- Corpo copiado de producao em 29/12. O retorno muda, entao CREATE OR REPLACE
-- nao serve: precisa de DROP. A tela publicada ignora as colunas novas.

DROP FUNCTION IF EXISTS public.pagamentos_parecidos(text, numeric, date);

CREATE FUNCTION public.pagamentos_parecidos(p_documento text, p_valor numeric, p_dia date)
 RETURNS TABLE(tipo text, dia date, valor numeric, quem text,
               id_parcela bigint, parcela integer, vencimento date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT app_current_user_type()) IS NULL THEN
    RAISE EXCEPTION 'Entre no app para conferir o pagamento.';
  END IF;
  IF NULLIF(trim(p_documento), '') IS NULL OR COALESCE(p_valor, 0) < 0.01
     OR p_dia IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT 'app'::text, s.payment_date,
         round(s.payment_amount + COALESCE(s.juros_amount, 0), 2),
         CASE WHEN s.payment_method = 'Cedrus'
              THEN 'importado do Cedrus (' || COALESCE(s.collector_name, '') || ')'
              ELSE COALESCE(s.collector_name, '') END,
         NULL::bigint, NULL::integer, NULL::date
  FROM sale_payments s
  WHERE s.client_document = p_documento
    AND s.payment_date BETWEEN p_dia - 15 AND p_dia + 15
    AND s.payment_amount > 0
    AND s.estorno_de IS NULL
    AND COALESCE(s.payment_method, '') !~* '^(ajuste|estorno)'
    AND NOT EXISTS (SELECT 1 FROM sale_payments e WHERE e.estorno_de = s.id)
    AND (abs(s.payment_amount - p_valor) <= 3
         OR abs(s.payment_amount + COALESCE(s.juros_amount, 0) - p_valor) <= 3)
  UNION ALL
  SELECT 'loja'::text, b.data_de_recebimento, round(b.valor_recebido, 2),
         COALESCE(b.nome_da_loja, '')::text,
         b.id_parcela::bigint, b.parcela::integer, b.data_vencimento
  FROM "BANCO_DADOS" b
  WHERE b.documento = p_documento
    AND b.data_de_recebimento BETWEEN p_dia - 15 AND p_dia
    AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
    AND abs(COALESCE(b.valor_recebido, 0) - p_valor) <= 3
  ORDER BY 2 DESC
  LIMIT 10;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.pagamentos_parecidos(text, numeric, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pagamentos_parecidos(text, numeric, date) TO authenticated, service_role;

COMMENT ON FUNCTION public.pagamentos_parecidos(text, numeric, date) IS
  'Pagamento em dobro (17/12): lancamentos do app (qualquer cobrador, inclui importado do Cedrus) e baixas da loja do mesmo cliente, valor ate R$ 3 de diferenca, perto da data. A tela de pagamento avisa antes de gravar. So leitura; qualquer usuario logado. Desde 29/12 devolve a parcela da baixa da loja.';

NOTIFY pgrst, 'reload schema';
