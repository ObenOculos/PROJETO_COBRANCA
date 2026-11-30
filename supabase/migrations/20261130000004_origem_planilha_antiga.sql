-- Títulos antigos da planilha OBEN que não existem no Ciclone (2026-11-30,
-- item 101). Pedido do usuário: clientes antigos da Focco que estão só na
-- planilha do BI entram no app UMA VEZ, "só para os valores ficarem
-- corretos" (histórico do Contas a receber / Resumo). O Ciclone continua
-- sendo a única fonte de atualização: nenhuma rotina relê a planilha.
--
-- origem: NULL = veio do sistema (Ciclone ou SSÓtica, como sempre);
--         'planilha_antiga' = carga única da planilha (rastreável no filtro
--         "Origem" da Atribuição e na Ficha).
-- Nenhuma rotina automática toca nesses títulos: o sync do Ciclone só grava
-- os títulos que vieram do Ciclone, e as rotinas da SSÓtica só as lojas dela.
-- A carteira automática trata como qualquer título (atrasado dentro da faixa
-- de um cobrador entra na cobrança -- decisão do usuário, 30/11).
--
-- As views da base listam as colunas uma a uma: entram com origem no fim
-- (corpo copiado de produção, pg_get_viewdef em 30/11).

ALTER TABLE public."BANCO_DADOS"
  ADD COLUMN origem text
  CHECK (origem IS NULL OR origem = 'planilha_antiga');

COMMENT ON COLUMN public."BANCO_DADOS".origem IS
  'NULL = Ciclone/SSÓtica. planilha_antiga = carga única de 30/11 dos clientes antigos da planilha OBEN que não existem no Ciclone (scripts/focco/importar_antigos_planilha.py). Migration 20261130000004.';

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
    b.origem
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
    b.origem
   FROM ("BANCO_DADOS" b
     JOIN saldo_por_documento s ON ((s.documento = b.documento)))
  WHERE (s.saldo <= 0.01);
