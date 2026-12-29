-- Item 175 (2026-12-28). RODAR UMA VEZ, DEPOIS da migration 20261228000001 e da
-- primeira rodada de scripts/ciclone/sync_financeiro.py com a regra nova.
-- As fotos diarias de 24/12 em diante contaram baixas do Caixa Geral como nao
-- pagas (degrau falso de 19,1% para 21,4%). Refaz esses dias pela conta de
-- sempre (inadimplencia_calculo) e marca fonte = 'reconstrucao'.
WITH dias AS (
  SELECT array_agg(DISTINCT dia) AS d FROM public.inadimplencia_retrato WHERE dia >= DATE '2026-12-24'
), novo AS (
  SELECT c.* FROM dias, LATERAL public.inadimplencia_calculo(dias.d, NULL) c
)
UPDATE public.inadimplencia_retrato r
SET venceu = ROUND(COALESCE(n.venceu, 0), 2),
    nao_pago = ROUND(COALESCE(n.nao_pago, 0), 2),
    atraso_3_30 = ROUND(COALESCE(n.atraso_3_30, 0), 2),
    atraso_31_60 = ROUND(COALESCE(n.atraso_31_60, 0), 2),
    atraso_61_90 = ROUND(COALESCE(n.atraso_61_90, 0), 2),
    atraso_91_180 = ROUND(COALESCE(n.atraso_91_180, 0), 2),
    atraso_181_365 = ROUND(COALESCE(n.atraso_181_365, 0), 2),
    atraso_365_mais = ROUND(COALESCE(n.atraso_365_mais, 0), 2),
    atraso_inicio_mes = ROUND(COALESCE(n.atraso_inicio_mes, 0), 2),
    recuperado_mes = ROUND(COALESCE(n.recuperado_mes, 0), 2),
    fonte = 'reconstrucao'
FROM public.inadimplencia_retrato a
LEFT JOIN novo n
  ON n.dia = a.dia
 AND n.nome_da_loja IS NOT DISTINCT FROM a.nome_da_loja
 AND n.cobrador_id IS NOT DISTINCT FROM a.cobrador_id
WHERE r.id = a.id
  AND a.dia >= DATE '2026-12-24';
