-- Distribuicao da carteira: mais tempo so para a previa e o aplicar (01/12).
--
-- Chamadas do app (role authenticated) tem statement_timeout de 8 s. Em
-- 01/12 o "Aplicar" deu 500 duas vezes: so o plano levou 3,8 s (cliente a
-- cliente, ~6 mil clientes) e havia 585 clientes / 6.690 parcelas para
-- mover, cada parcela passando pelos gatilhos de BANCO_DADOS. A previa
-- tambem estourou em horario de carga. A rodada automatica das 7h nao tem
-- esse limite (roda no servidor).
--
-- O PostgREST aplica o SET da funcao como configuracao da transacao antes
-- de chamar (function settings, PostgREST 12+), entao o limite maior vale
-- so para estas duas chamadas -- o resto do app continua com 8 s.
-- So configuracao: o corpo das funcoes nao muda.

ALTER FUNCTION public.distribuicao_carteira_previa(jsonb, uuid[])
  SET statement_timeout = '60s';

ALTER FUNCTION public.aplicar_distribuicao_carteira(jsonb, uuid[])
  SET statement_timeout = '120s';
