-- Item 102, etapa 2: etiqueta "Baixado como perda" na tela.
--
-- Parte do titulo do Ciclone que foi baixada no CAIXA GERAL e classificada
-- como perda (ciclone_baixas_classificadas, categoria 'perda'). O valor ja
-- esta dentro de `desconto` (nao e recebimento); esta coluna so separa
-- quanto desse desconto e perda, para a Ficha mostrar a etiqueta em vez de
-- "desc.". Gravada pelo sync_financeiro.py; NULL = nada baixado como perda.
--
-- As views da base listam as colunas uma a uma: entram com valor_perda no
-- fim (corpo de producao, pg_get_viewdef em 30/11, igual a 20261130000004).

ALTER TABLE public."BANCO_DADOS"
  ADD COLUMN IF NOT EXISTS valor_perda numeric;

COMMENT ON COLUMN public."BANCO_DADOS".valor_perda IS
  'Parte do desconto baixada como perda no CAIXA GERAL do Ciclone (item 102). Gravada pelo sync; NULL = nenhuma.';

CREATE OR REPLACE VIEW public.banco_dados_clientes_ativos
WITH (security_invoker = on) AS
 SELECT b.nome_da_loja,
    b.data_lancamento,
    b.data_vencimento,
    b.valor_original,
    b.valor_reajustado,
    b.multa,
    b.juros_por_dia,
    b.multa_aplicada,
    b.juros_aplicado,
    b.valor_recebido,
    b.data_de_recebimento,
    b.dias_em_atraso,
    b.dias_carencia,
    b.desconto,
    b.acrescimo,
    b.multa_paga,
    b.juros_pago,
    b.tipo_de_cobranca,
    b.numero_titulo,
    b.parcela,
    b.id_parcela,
    b.status,
    b.cliente,
    b.documento,
    b.endereco,
    b.numero,
    b.bairro,
    b.complemento,
    b.cep,
    b.cidade,
    b.estado,
    b.obs,
    b.codigo_externo,
    b.descricao,
    b.venda_n,
    b.convenio,
    b.user_id,
    b.situacao,
    b.origem,
    b.valor_perda
   FROM ("BANCO_DADOS" b
     LEFT JOIN saldo_por_documento s ON ((s.documento = b.documento)))
  WHERE COALESCE((s.saldo > 0.01), true);

CREATE OR REPLACE VIEW public.banco_dados_clientes_quitados
WITH (security_invoker = on) AS
 SELECT b.nome_da_loja,
    b.data_lancamento,
    b.data_vencimento,
    b.valor_original,
    b.valor_reajustado,
    b.multa,
    b.juros_por_dia,
    b.multa_aplicada,
    b.juros_aplicado,
    b.valor_recebido,
    b.data_de_recebimento,
    b.dias_em_atraso,
    b.dias_carencia,
    b.desconto,
    b.acrescimo,
    b.multa_paga,
    b.juros_pago,
    b.tipo_de_cobranca,
    b.numero_titulo,
    b.parcela,
    b.id_parcela,
    b.status,
    b.cliente,
    b.documento,
    b.endereco,
    b.numero,
    b.bairro,
    b.complemento,
    b.cep,
    b.cidade,
    b.estado,
    b.obs,
    b.codigo_externo,
    b.descricao,
    b.venda_n,
    b.convenio,
    b.user_id,
    b.situacao,
    b.origem,
    b.valor_perda
   FROM ("BANCO_DADOS" b
     JOIN saldo_por_documento s ON ((s.documento = b.documento)))
  WHERE (s.saldo <= 0.01);
