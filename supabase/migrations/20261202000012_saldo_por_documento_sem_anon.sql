-- Segurança: a view saldo_por_documento (dono postgres, sem security_invoker)
-- furava a RLS de saldo_por_documento_tbl. Conferido em 2026-12-02: com a
-- chave anon (pública, vai no bundle do site) um HEAD em
-- /rest/v1/saldo_por_documento devolvia 16.929 linhas (documento + saldo),
-- sem login. A view também era "auto-updatable" e tinha
-- INSERT/UPDATE/DELETE para anon e authenticated (escrita como postgres,
-- passando por cima da RLS da tabela).
--
-- Ninguém do app lê a view direto: só banco_dados_clientes_ativos/quitados
-- (security_invoker, usadas por authenticated) e funções SECURITY DEFINER.
-- Por isso: tira tudo de anon/PUBLIC e deixa só SELECT para authenticated.
-- (Trocar a view para security_invoker quebraria as duas views da carteira:
-- a tabela não tem policy nenhuma.)

REVOKE ALL ON public.saldo_por_documento FROM anon;
REVOKE ALL ON public.saldo_por_documento FROM PUBLIC;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.saldo_por_documento FROM authenticated;
GRANT SELECT ON public.saldo_por_documento TO authenticated;
