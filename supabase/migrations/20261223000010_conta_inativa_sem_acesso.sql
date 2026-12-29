-- Conta desativada deixa de ter acesso no banco (antes o bloqueio era so na
-- tela). As duas funcoes abaixo sao a base das politicas e dos guards: para
-- conta inativa passam a devolver NULL, e tudo que exige perfil recusa.
-- Ao reativar, o acesso volta na hora.
CREATE OR REPLACE FUNCTION public.app_current_user_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select id from public.users where auth_user_id = auth.uid() and active is not false;
$function$;

CREATE OR REPLACE FUNCTION public.app_current_user_type()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select type from public.users where auth_user_id = auth.uid() and active is not false;
$function$;

-- Tabelas da cobranca com leitura liberada a qualquer logado: passam a exigir
-- gestor ou cobrador ativo. RESTRICTIVE soma com a politica que ja existe, sem
-- troca-la. `users` fica de fora: o login le o proprio cadastro para avisar
-- que a conta esta inativa.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'acordo_configuracao_padrao', 'acordo_credor_loja', 'banco_dados_excluidos',
    'cancelamento_erp', 'cheque_marcacoes', 'cheque_sugestao_dispensas',
    'ciclone_baixas_classificadas', 'ciclone_renegociacao_titulos',
    'ciclone_renegociacoes', 'collector_overdue_ranges', 'configuracoes_sistema',
    'loja_marca', 'manager_collector_links', 'marca_credor', 'marcas',
    'pagamento_divergencia_erp', 'rota_saida_cobrador', 'ssotica_acordo_parcelas',
    'vendas_canceladas', 'vendas_canceladas_parcelas', 'vendas_reabertas']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS so_equipe_cobranca ON public.%I', t);
    EXECUTE format($p$
      CREATE POLICY so_equipe_cobranca ON public.%I
        AS RESTRICTIVE FOR SELECT TO authenticated
        USING ((SELECT public.app_current_user_type()) IN
          ('manager', 'collector', 'internal_collector',
           'third_party_collector', 'legal_collector'))$p$, t);
  END LOOP;
END;
$$;
