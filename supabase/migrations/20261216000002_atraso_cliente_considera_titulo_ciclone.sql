-- Atraso do cliente com acordo: parcela quitada no titulo do Ciclone nao e
-- atraso (16/12, continua 20261216000001).
--
-- cliente_max_atraso_dias (usada por carteira_mapa, clientes_fora_da_faixa e
-- plano_distribuicao_carteira) olhava so acordo_pagamentos: o cliente com a
-- parcela paga no titulo aparecia com atraso na carteira e na distribuicao
-- por faixa.
--
-- 1. cliente_max_atraso_dias: corpo de PRODUCAO (2026-12-16); no ramo do
--    acordo ativo, parcela quitada no titulo nao conta. Filtro extra
--    "vencimento antes de hoje" so poupa calculo: parcela futura da 0 de
--    atraso (GREATEST(0, ...)) e o resultado nao muda.
-- 2. acordo_parcelas_quitadas_no_titulo(acordos[]): o mesmo, em lote, para o
--    mapa de atraso dos acordos ativos no front (fetchAcordoAtivoOverdueMap),
--    em vez de uma chamada por acordo.

CREATE OR REPLACE FUNCTION public.cliente_max_atraso_dias(p_documento text)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM public.acordos a
      WHERE a.client_document = p_documento AND a.status = 'ativo'
    )
    THEN COALESCE((
      SELECT MAX(
        GREATEST(0, ((now() AT TIME ZONE 'America/Sao_Paulo')::date - ap.data_vencimento))
      )
      FROM public.acordos a
      JOIN public.acordo_parcelas ap ON ap.acordo_id = a.id
      WHERE a.client_document = p_documento
        AND a.status = 'ativo'
        AND ap.data_vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date
        AND public.saldo_acordo_parcela(ap.id) > 0.01
        -- 2026-12-16: quitada no titulo do Ciclone nao e atraso.
        AND NOT EXISTS (
          SELECT 1 FROM public.acordo_parcelas_erp(a.id) e
          WHERE e.acordo_parcela_id = ap.id AND e.quitada_titulo
        )
    ), 0)
    ELSE COALESCE((
      SELECT MAX(
        GREATEST(0, ((now() AT TIME ZONE 'America/Sao_Paulo')::date - bd.data_vencimento))
      )
      FROM public."BANCO_DADOS" bd
      WHERE bd.documento = p_documento
        AND bd.data_vencimento IS NOT NULL
        AND lower(trim(COALESCE(bd.status, ''))) <> 'cancelado'
        AND (COALESCE(bd.valor_original, 0) - COALESCE(bd.valor_recebido, 0) - COALESCE(bd.desconto, 0)) > 0.01
    ), 0)
  END::integer
$function$;

CREATE OR REPLACE FUNCTION public.acordo_parcelas_quitadas_no_titulo(p_acordo_ids uuid[])
RETURNS TABLE (acordo_parcela_id uuid)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  SELECT e.acordo_parcela_id
  FROM unnest(p_acordo_ids) AS x(acordo_id)
  CROSS JOIN LATERAL public.acordo_parcelas_erp(x.acordo_id) e
  WHERE e.quitada_titulo;
$function$;

COMMENT ON FUNCTION public.acordo_parcelas_quitadas_no_titulo(uuid[]) IS
  'Parcelas (dos acordos informados) quitadas no titulo do Ciclone -- acordo_parcelas_erp em lote. So leitura. 2026-12-16.';

GRANT EXECUTE ON FUNCTION public.acordo_parcelas_quitadas_no_titulo(uuid[]) TO authenticated;
