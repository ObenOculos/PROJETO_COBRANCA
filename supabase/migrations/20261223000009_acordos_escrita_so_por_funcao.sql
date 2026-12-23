-- acordos, acordo_parcelas, acordo_titulos e acordo_pagamentos: as telas so
-- leem. Toda gravacao passa pelas funcoes SECURITY DEFINER (criar_acordo,
-- cancelar_acordo, registrar_pagamento_acordo, importar_parcelas_ssotica...),
-- que conferem quem pode. Aqui sai a gravacao direta pela API.
-- A leitura vale para gestor e cobradores, listados um a um: perfil novo que
-- nao trabalha com acordo nao le por padrao.

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['acordos', 'acordo_parcelas', 'acordo_titulos', 'acordo_pagamentos']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS authenticated_full_access ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS acordo_leitura_equipe ON public.%I', t);
    EXECUTE format($p$
      CREATE POLICY acordo_leitura_equipe ON public.%I
        FOR SELECT TO authenticated
        USING ((SELECT public.app_current_user_type()) IN
          ('manager', 'collector', 'internal_collector',
           'third_party_collector', 'legal_collector'))$p$, t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
  END LOOP;
END;
$$;
