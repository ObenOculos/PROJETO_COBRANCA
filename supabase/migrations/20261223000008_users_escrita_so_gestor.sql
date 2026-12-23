-- public.users: todo logado continua lendo (nomes nas telas, sessao), mas so o
-- gestor edita e exclui.
--   - Criar usuario: so pela RPC criar_usuario_com_login (SECURITY DEFINER).
--   - Trocar senha: so pela RPC redefinir_senha_usuario.
--   - auth_user_id / auth_email (vinculo com o login) nao mudam pela API.
-- service_role e funcoes SECURITY DEFINER nao sao afetadas.

DROP POLICY IF EXISTS "authenticated_full_access" ON public.users;
DROP POLICY IF EXISTS users_leitura_logado ON public.users;
DROP POLICY IF EXISTS users_edicao_gestor ON public.users;
DROP POLICY IF EXISTS users_exclusao_gestor ON public.users;

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

CREATE POLICY users_leitura_logado ON public.users
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY users_edicao_gestor ON public.users
  FOR UPDATE TO authenticated
  USING ((SELECT public.app_current_user_type()) = 'manager')
  WITH CHECK ((SELECT public.app_current_user_type()) = 'manager');

CREATE POLICY users_exclusao_gestor ON public.users
  FOR DELETE TO authenticated
  USING ((SELECT public.app_current_user_type()) = 'manager');

-- Permissoes de tabela: leitura e exclusao (esta filtrada pela politica acima),
-- e edicao apenas das colunas que a tela de Usuarios grava.
REVOKE ALL ON public.users FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.users TO authenticated;
GRANT UPDATE (name, login, type, active, dias_quitado_na_carteira)
  ON public.users TO authenticated;
