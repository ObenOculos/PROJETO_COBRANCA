-- Rota do cobrador (07/12/2026): cidade de onde ele sai todo dia.
-- Usada pela janela "Ver a rota" das Datas Programadas para montar o
-- roteiro diario (saida -> cidades do dia -> volta). So o gestor altera.

CREATE TABLE IF NOT EXISTS public.rota_saida_cobrador (
  collector_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  cidade text NOT NULL,
  uf text,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid REFERENCES public.users(id)
);

ALTER TABLE public.rota_saida_cobrador ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rota_saida_cobrador_select ON public.rota_saida_cobrador;
CREATE POLICY rota_saida_cobrador_select ON public.rota_saida_cobrador
  FOR SELECT TO authenticated USING (true);
-- Escrita so pela funcao abaixo (sem policy de insert/update/delete).

CREATE OR REPLACE FUNCTION public.definir_saida_rota(
  p_collector_id uuid,
  p_cidade text,
  p_uf text DEFAULT NULL
)
RETURNS public.rota_saida_cobrador
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := public.app_current_user_id();
  v_linha public.rota_saida_cobrador;
BEGIN
  IF public.app_current_user_type() IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Apenas o gestor define a saída da rota.'
      USING ERRCODE = '42501';
  END IF;
  IF p_cidade IS NULL OR btrim(p_cidade) = '' THEN
    RAISE EXCEPTION 'Informe a cidade de saída.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_collector_id) THEN
    RAISE EXCEPTION 'Cobrador não encontrado.';
  END IF;

  INSERT INTO public.rota_saida_cobrador AS r
    (collector_id, cidade, uf, atualizado_em, atualizado_por)
  VALUES
    (p_collector_id, btrim(p_cidade), NULLIF(upper(btrim(p_uf)), ''), now(), v_uid)
  ON CONFLICT (collector_id) DO UPDATE
    SET cidade = EXCLUDED.cidade,
        uf = EXCLUDED.uf,
        atualizado_em = EXCLUDED.atualizado_em,
        atualizado_por = EXCLUDED.atualizado_por
  RETURNING * INTO v_linha;

  RETURN v_linha;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.definir_saida_rota(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.definir_saida_rota(uuid, text, text) TO authenticated;
