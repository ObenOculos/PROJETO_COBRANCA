-- Baixas do Ciclone lancadas na conta CAIXA GERAL (110101000001) com forma
-- "dinheiro" que NAO sao dinheiro entrando (2026-11-30, a pedido do usuario).
--
-- Contexto: o Ciclone usa o CAIXA GERAL como conta de acerto -- o saldo nunca
-- e depositado em banco (conferido no Livro Razao). Ali caem baixas
-- autorizadas pelo diretor sem pagamento, acertos com empresas do grupo,
-- renegociacoes lancadas como dinheiro (titulos novos emitidos no mesmo dia)
-- e tambem pagamentos reais que cairam em outra conta (PIX na conta antiga,
-- link, cheque). Nao ha regra automatica que separe: a classificacao e por
-- baixa, a partir da observacao do financeiro (planilha
-- Caixa_Geral_Focco_classificacao.xlsx, fora do repo).
--
-- Uso: scripts/ciclone/sync_financeiro.py le esta tabela a cada rodada.
--   perda       -> a parte da baixa no CAIXA GERAL vai para `desconto`
--                  (nao e recebido; saldo continua zero).
--   renegociado -> tratada como a forma RENEGOCIACAO (status "renegociado").
--   dinheiro    -> conferida; segue contando como recebido (nada muda).
-- Baixa nao listada (sem observacao, desconto em folha/comissao) segue como
-- recebido ate o financeiro confirmar. Correcao = UPDATE da categoria com
-- nova `fonte`; o historico do titulo fica em recebimentos_historico.
--
-- Carga inicial: 21 perda, 6 renegociado, 41 dinheiro (Focco 1 e 2, jan/2025-nov/2026).

CREATE TABLE IF NOT EXISTS public.ciclone_baixas_classificadas (
  pgemp_codigo integer NOT NULL,        -- empresa do Ciclone (1 = Focco 1, 2 = Focco 2)
  numero_baixa integer NOT NULL,        -- fn_crbaixa.fncrb_numerobaixa
  categoria text NOT NULL CHECK (categoria IN ('perda', 'renegociado', 'dinheiro')),
  motivo text,
  fonte text NOT NULL DEFAULT 'analise_2026_11_30',
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (pgemp_codigo, numero_baixa)
);

COMMENT ON TABLE public.ciclone_baixas_classificadas IS
  'Baixas do CAIXA GERAL do Ciclone classificadas (perda/renegociado/dinheiro). Lida pelo sync_financeiro.py. Ver migration 20261130000005.';

ALTER TABLE public.ciclone_baixas_classificadas ENABLE ROW LEVEL SECURITY;

CREATE POLICY authenticated_select ON public.ciclone_baixas_classificadas
  FOR SELECT TO authenticated USING (true);

INSERT INTO public.ciclone_baixas_classificadas (pgemp_codigo, numero_baixa, categoria, motivo) VALUES
  (1, 4962, 'perda', 'Devolução de mercadoria'),
  (1, 5373, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 5486, 'perda', 'Lançamento em duplicidade'),
  (1, 5516, 'perda', 'Taxa da operadora de cartão: valor não entrou'),
  (1, 5654, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 5686, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 5935, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 5936, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 6006, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 6046, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (1, 6047, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (1, 6048, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (1, 6049, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (1, 6050, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (1, 6051, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (1, 6101, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 6517, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 6562, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 6570, 'perda', 'Compra cancelada'),
  (1, 6682, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (1, 6683, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (1, 6853, 'renegociado', 'Renegociação lançada como dinheiro: títulos novos emitidos'),
  (1, 6983, 'perda', 'Desconto autorizado pelo diretor'),
  (1, 7002, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 7071, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 7090, 'renegociado', 'Renegociação lançada como dinheiro: títulos novos emitidos'),
  (1, 7091, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 7224, 'perda', 'Baixa autorizada pelo diretor, sem pagamento'),
  (1, 7252, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 7263, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 7271, 'renegociado', 'Renegociação lançada como dinheiro: títulos novos emitidos'),
  (1, 7273, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (1, 7359, 'renegociado', 'Renegociação lançada como dinheiro: títulos novos emitidos'),
  (1, 7362, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (1, 7363, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (1, 7364, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (1, 7365, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (2, 16, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 98, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 116, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 126, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 133, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 140, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 147, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 148, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 149, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 159, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 174, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 192, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 209, 'renegociado', 'Renegociação lançada como dinheiro: títulos novos emitidos'),
  (2, 332, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 399, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 456, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (2, 490, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 496, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 520, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 521, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 566, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 568, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 628, 'perda', 'Empresa do grupo: acerto interno, sem pagamento'),
  (2, 638, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 664, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 730, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 752, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 780, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 880, 'dinheiro', 'Pagamento em outra conta ou canal (PIX/link/cheque/conta antiga)'),
  (2, 917, 'renegociado', 'Renegociação lançada como dinheiro: títulos novos emitidos'),
  (2, 977, 'perda', 'Empresa do grupo: acerto interno, sem pagamento')
ON CONFLICT (pgemp_codigo, numero_baixa) DO NOTHING;
