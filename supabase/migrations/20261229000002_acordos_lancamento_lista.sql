-- App x Sistema da loja: "enviado, falta lancar" (item 178, 29/12/2026).
--
-- A lista so sabia se o acordo tinha sido ENVIADO ao financeiro; enviado e
-- nunca lancado aparecia como resolvido, e acordo feito por gestor nem
-- entrava. Aqui cada acordo sai com a situacao no sistema da loja, pela MESMA
-- conferencia do detalhe (acordo_lancamento_ciclone / _ssotica): nenhuma regra
-- de "bate ou nao bate" e repetida nesta funcao.
--
-- situacao:
--   diferente     lancado, mas algo nao bate (divergencias diz o que)
--   lancado       lancado e batendo em todos os sistemas do acordo
--   falta_enviar  acordo de cobrador ainda nao mandado ao financeiro
--   falta_lancar  enviado (ou feito por gestor) e ainda nao lancado
--   sem_conferencia  titulos fora do Ciclone e da SSOtica
--
-- Entram todos os acordos ativos e os encerrados criados nos ultimos 30 dias.
-- So leitura; SECURITY INVOKER: vale a RLS de quem chama.

-- 1) ciclone_titulo_map tinha RLS ligada e NENHUMA policy. Como
-- acordo_lancamento_ciclone roda com a permissao de quem chama, todo acordo do
-- Ciclone saia "fora_do_ciclone" para o usuario logado e o quadro sumia do
-- detalhe do acordo (so a SSOtica aparecia). Leitura so para a equipe de
-- cobranca; a tabela so liga o uuid do Ciclone ao id_parcela.
DROP POLICY IF EXISTS equipe_cobranca_leitura ON public.ciclone_titulo_map;
CREATE POLICY equipe_cobranca_leitura ON public.ciclone_titulo_map
  FOR SELECT TO authenticated
  USING ((SELECT public.app_current_user_type()) IN
    ('manager', 'collector', 'internal_collector',
     'third_party_collector', 'legal_collector'));

-- 2) A lista.
CREATE OR REPLACE FUNCTION public.acordos_lancamento_lista()
RETURNS TABLE (
  acordo_id uuid,
  client_document text,
  client_name text,
  valor_negociado numeric,
  numero_parcelas integer,
  status text,
  criado_em timestamptz,
  autor_id uuid,
  autor_nome text,
  autor_tipo text,
  enviado_financeiro_em timestamptz,
  sistemas text[],
  sistemas_faltando text[],
  situacao text,
  lancado_em date,
  divergencias text[],
  parcelas jsonb
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO 'public'
AS $function$
  WITH base AS MATERIALIZED (
    SELECT a.*, u.name AS autor_nome, u.type::text AS autor_tipo,
           public.acordo_lancamento_ciclone(a.id) AS cic,
           public.acordo_lancamento_ssotica(a.id) AS sso
    FROM public.acordos a
    LEFT JOIN public.users u ON u.id = a.created_by_id
    WHERE a.status = 'ativo' OR a.created_at >= now() - interval '30 days'
  ), conf AS (
    SELECT b.id AS acordo_id, s.sistema, s.r ->> 'status' AS st,
           (s.r ->> 'data_baixa')::date AS data_baixa,
           s.r -> 'divergencias' AS divs
    FROM base b
    CROSS JOIN LATERAL (VALUES ('ciclone', b.cic), ('ssotica', b.sso)) AS s(sistema, r)
    WHERE s.r ->> 'status' NOT IN ('fora_do_ciclone', 'fora_da_ssotica')
  ), resumo AS (
    SELECT c.acordo_id,
           array_agg(c.sistema ORDER BY c.sistema) AS sistemas,
           COALESCE(array_agg(c.sistema ORDER BY c.sistema)
                    FILTER (WHERE c.st = 'nao_lancado'), '{}') AS faltando,
           bool_or(c.st = 'divergente') AS diferente,
           max(c.data_baixa) AS lancado_em
    FROM conf c
    GROUP BY c.acordo_id
  )
  SELECT b.id, b.client_document::text, b.client_name::text, b.valor_negociado::numeric,
         b.numero_parcelas::integer, b.status::text, b.created_at,
         b.created_by_id, b.autor_nome::text, b.autor_tipo, b.enviado_financeiro_em,
         COALESCE(r.sistemas, '{}'), COALESCE(r.faltando, '{}'),
         CASE
           WHEN r.diferente THEN 'diferente'
           WHEN r.acordo_id IS NOT NULL AND cardinality(r.faltando) = 0 THEN 'lancado'
           -- O envio passou a existir em 01/12: acordo mais antigo nunca teve
           -- onde marcar, entao vai direto para falta_lancar.
           WHEN b.enviado_financeiro_em IS NULL
                AND b.autor_tipo IS DISTINCT FROM 'manager'
                AND (b.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= DATE '2026-12-01'
             THEN 'falta_enviar'
           WHEN r.acordo_id IS NULL THEN 'sem_conferencia'
           ELSE 'falta_lancar'
         END,
         r.lancado_em,
         COALESCE((SELECT array_agg(d.txt)
                   FROM conf c, jsonb_array_elements_text(c.divs) AS d(txt)
                   WHERE c.acordo_id = b.id AND c.st = 'divergente'), '{}'),
         -- Para a mensagem ao financeiro (numero 1 = entrada).
         (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                   'numero', ap.numero, 'valor', ap.valor_parcela,
                   'vencimento', ap.data_vencimento) ORDER BY ap.numero), '[]'::jsonb)
          FROM public.acordo_parcelas ap WHERE ap.acordo_id = b.id)
  FROM base b
  LEFT JOIN resumo r ON r.acordo_id = b.id
  ORDER BY b.created_at DESC, b.id;
$function$;

COMMENT ON FUNCTION public.acordos_lancamento_lista() IS
  'Acordos ativos (e encerrados dos ultimos 30 dias) com a situacao no Ciclone/SSOtica: falta_enviar, falta_lancar, diferente, lancado. So leitura; usa acordo_lancamento_ciclone/_ssotica.';

REVOKE EXECUTE ON FUNCTION public.acordos_lancamento_lista() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acordos_lancamento_lista() TO authenticated, service_role;
