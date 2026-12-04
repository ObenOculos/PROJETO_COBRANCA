-- Acordos de titulos da Focco 01 renegociados na Focco 02 (2026-12-04).
--
-- A Focco 01 nao gera mais titulos. Orientacao da StormSystem (Ciclone) ao
-- financeiro: (1) baixar o titulo original na Focco 01 em DINHEIRO no CAIXA
-- GERAL (110101000001), (2) criar na Focco 02 um titulo-ponte "RENEG0..." com
-- o principal, (3) renegociar o titulo-ponte na Focco 02 com a forma 100
-- (gera os titulos tipo 20 das parcelas do acordo).
--
-- O passo 1 caia no sync como recebimento (dinheiro): o original aparecia
-- "Pago" e o Recebido de 03/12 subia R$ 18.316 sem dinheiro entrar. Aqui as
-- duas baixas viram "renegociado" (mesma regra das 6 da carga de 30/11). O
-- passo 3 ja e reconhecido sozinho (forma 100).
--
--   Focco 01, baixa 7429 (03/12, R$ 13.066,00): "baixa financeiro - registrado
--     acordo Focco 02." -- titulo-ponte RENEG03129 (Focco 02), passo 3 ainda
--     nao feito em 04/12.
--   Focco 01, baixa 7425 (03/12, R$ 5.250,00): "Baixado para renegociacao
--     Focco 02." -- titulo-ponte RENEG0312 renegociado na baixa 1078 (Focco 02).
--
-- So dados; nenhuma mudanca de schema. Vale na proxima rodada do sync.
INSERT INTO public.ciclone_baixas_classificadas (pgemp_codigo, numero_baixa, categoria, motivo, fonte)
VALUES
  (1, 7429, 'renegociado', 'Renegociação na Focco 02: original baixado como dinheiro na Focco 01', 'acordo_focco02_2026_12_04'),
  (1, 7425, 'renegociado', 'Renegociação na Focco 02: original baixado como dinheiro na Focco 01', 'acordo_focco02_2026_12_04')
ON CONFLICT (pgemp_codigo, numero_baixa) DO UPDATE
  SET categoria = EXCLUDED.categoria,
      motivo = EXCLUDED.motivo,
      fonte = EXCLUDED.fonte,
      atualizado_em = now();
