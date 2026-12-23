-- Cheques pre-datados que ainda vao cair, um a um pela data do cheque (item
-- 172): quadro "Cheques a cair por mes" do Contas a receber. A coluna "Em
-- cheque" segue o vencimento da parcela; aqui e quando o dinheiro entra.
-- Mesma regra do sync: data depois de hoje e nao marcado como devolvido.
CREATE OR REPLACE FUNCTION public.contas_receber_cheques(
  p_lojas text[] DEFAULT NULL, p_cobradores text[] DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT app_current_user_type()) IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Sem permissão para ver o contas a receber da empresa.';
  END IF;

  RETURN (
    WITH linhas AS (
      SELECT COALESCE(b.documento, '') AS doc, max(b.cliente) AS nome,
        COALESCE(b.nome_da_loja, '') AS loja, m.empresa,
        COALESCE(b.user_id::text, '') AS cob,
        (c.item->>'d')::date AS dia, sum((c.item->>'v')::numeric) AS valor
      FROM "BANCO_DADOS" b
      CROSS JOIN LATERAL jsonb_array_elements(b.cheques) AS c(item)
      LEFT JOIN ciclone_titulo_map m ON m.id_parcela = b.id_parcela
      WHERE b.valor_em_cheque > 0
        AND (c.item->>'d')::date > (now() AT TIME ZONE 'America/Sao_Paulo')::date
        AND NOT COALESCE((c.item->>'x')::boolean, false)
        AND lower(trim(COALESCE(b.status, ''))) NOT IN ('cancelado', 'agrupado', 'renegociado')
        AND (p_lojas IS NULL OR b.nome_da_loja = ANY (p_lojas))
        AND (p_cobradores IS NULL OR COALESCE(b.user_id::text, '') = ANY (p_cobradores))
      GROUP BY 1, 3, 4, 5, 6
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'documento', l.doc, 'cliente', l.nome, 'loja', l.loja, 'empresa', l.empresa,
      'razao_social', k.razao_social, 'codigo', k.codigo_cliente_erp,
      'cobrador', l.cob, 'dia', l.dia, 'vencida', NULL, 'valor', l.valor)
      ORDER BY l.dia), '[]'::jsonb)
    FROM linhas l
    LEFT JOIN clientes k ON k.documento = l.doc
  );
END;
$function$;
GRANT EXECUTE ON FUNCTION public.contas_receber_cheques(text[], text[]) TO authenticated;
