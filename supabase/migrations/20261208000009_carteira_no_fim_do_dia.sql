-- ============================================================================
-- Carteira do cobrador como era no FIM de um dia passado (08/12/2026).
--
-- Reclamação dos cobradores: o mês fechado "só diminui". Além do pago na loja
-- (corrigido na 20261208000008), o card Previsão ("já pago" do mês) e a
-- inadimplência "no fim do mês passado" do Meu desempenho eram calculados
-- sobre a carteira de HOJE: cliente que saiu levava o mês junto (desde 30/11:
-- 1.206 clientes saíram; R$ 75.894 venciam em novembro).
--
-- O front continua fazendo a MESMA conta (filters/resumoEmpresa e
-- filters/inadimplencia); muda só o conjunto de clientes. Esta função devolve
-- a diferença entre a carteira de hoje e a do fim do dia p_dia:
--   entraram: documentos que são do cobrador hoje e NÃO eram no fim de p_dia
--             (o front tira da conta);
--   sairam:   parcelas (linhas de BANCO_DADOS) dos clientes que ERAM do
--             cobrador no fim de p_dia e não são mais (o front põe na conta),
--             só com vencimento nos 12 meses até p_dia (o que a Previsão do
--             mês e a foto de inadimplência do dia usam).
--             A RLS de BANCO_DADOS não deixaria o cobrador lê-las -- por isso
--             SECURITY DEFINER, restrita ao próprio cobrador (ou ao gestor).
-- Dono num instante = último registro de atribuicoes_historico até ali
-- (histórico completo desde 18/05/2026: em 08/12 o último registro de cada um
-- dos 4.080 clientes com cobrador batia com BANCO_DADOS.user_id). Dono hoje =
-- BANCO_DADOS.user_id (um só por cliente). Fim do dia = meia-noite seguinte
-- em Brasília.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.carteira_mudancas_desde(
  p_dia date,
  p_collector uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_eu  uuid := public.app_current_user_id();
  v_cob uuid := COALESCE(p_collector, v_eu);
  v_fim timestamptz := ((p_dia + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo');
  v_res jsonb;
BEGIN
  IF v_eu IS NULL THEN
    RAISE EXCEPTION 'Sessão sem usuário.';
  END IF;
  IF v_cob IS DISTINCT FROM v_eu
     AND public.app_current_user_type() IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Só o gestor vê a carteira de outro cobrador.';
  END IF;
  IF p_dia IS NULL OR p_dia >= (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RAISE EXCEPTION 'Informe um dia já passado.';
  END IF;

  WITH dono_dia AS (
    SELECT DISTINCT ON (documento) documento, cobrador_novo_id AS dono
    FROM public.atribuicoes_historico
    WHERE assigned_at < v_fim
    ORDER BY documento, assigned_at DESC, id DESC
  ),
  meus_dia AS (
    SELECT documento FROM dono_dia WHERE dono::text = v_cob::text
  ),
  meus_hoje AS (
    SELECT DISTINCT documento FROM public."BANCO_DADOS" WHERE user_id = v_cob
  )
  SELECT jsonb_build_object(
    'entraram', COALESCE((
      SELECT jsonb_agg(h.documento ORDER BY h.documento)
      FROM meus_hoje h
      WHERE NOT EXISTS (SELECT 1 FROM meus_dia d WHERE d.documento = h.documento)
    ), '[]'::jsonb),
    'sairam', COALESCE((
      -- Só as colunas que as contas usam (sem endereço, obs etc.): ~1/3 do
      -- tamanho da linha inteira.
      SELECT jsonb_agg(jsonb_build_object(
               'id_parcela', b.id_parcela, 'documento', b.documento,
               'cliente', b.cliente, 'nome_da_loja', b.nome_da_loja,
               'data_lancamento', b.data_lancamento, 'data_vencimento', b.data_vencimento,
               'data_de_recebimento', b.data_de_recebimento,
               'valor_original', b.valor_original, 'valor_recebido', b.valor_recebido,
               'desconto', b.desconto, 'valor_perda', b.valor_perda,
               'status', b.status, 'situacao', b.situacao,
               'numero_titulo', b.numero_titulo, 'parcela', b.parcela,
               'venda_n', b.venda_n, 'descricao', b.descricao,
               'tipo_de_cobranca', b.tipo_de_cobranca, 'origem', b.origem)
             ORDER BY b.id_parcela)
      FROM public."BANCO_DADOS" b
      -- Só o que as contas do mês fechado usam: vencimento nos 12 meses até
      -- p_dia (janela da inadimplência, que contém o mês da Previsão).
      WHERE b.data_vencimento::date BETWEEN p_dia - 366 AND p_dia
        AND b.documento IN (
        SELECT d.documento FROM meus_dia d
        WHERE NOT EXISTS (SELECT 1 FROM meus_hoje h WHERE h.documento = d.documento)
      )
    ), '[]'::jsonb)
  ) INTO v_res;

  RETURN v_res;
END;
$$;

COMMENT ON FUNCTION public.carteira_mudancas_desde(date, uuid) IS
  'Diferença entre a carteira de hoje do cobrador e a do fim de p_dia (atribuicoes_historico): documentos que entraram depois e parcelas dos clientes que saíram. Usada para o mês fechado não mudar quando a carteira muda.';

REVOKE EXECUTE ON FUNCTION public.carteira_mudancas_desde(date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.carteira_mudancas_desde(date, uuid) TO authenticated;
