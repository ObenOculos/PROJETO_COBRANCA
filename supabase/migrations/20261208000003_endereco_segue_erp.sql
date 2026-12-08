-- Endereço do sistema da loja volta a atualizar o app (item 123, etapa 3).
--
-- PROBLEMA: depois que o cliente ganhava a 1ª linha em `enderecos_historico`
-- (quase todos), o app passava a mostrar SÓ o histórico. O Ciclone continua
-- gravando o endereço em cada parcela (BANCO_DADOS), mas a mudança nunca
-- chegava à tela: 112 clientes com o endereço das parcelas diferente do
-- histórico em 08/12.
--
-- REGRA (decisão do usuário, 08/12): endereço informado no app (origem
-- 'app') vale mais que o do sistema da loja -- o cobrador esteve lá. Nesse
-- caso o do ERP não substitui; a Ficha mostra ao gestor a divergência para
-- corrigir no Ciclone. Endereço de carga/ERP é substituído pelo novo.
--
-- COMO: gatilho por comando em BANCO_DADOS (padrão das outras tabelas de
-- histórico). Só age quando o endereço de alguma parcela MUDOU (UPDATE) ou
-- quando chega parcela nova com endereço diferente do atual (INSERT). Cliente
-- sem histórico continua lendo o endereço das parcelas, como antes.

-- Chave de comparação: ignora maiúsculas e espaços repetidos; CEP só dígitos.
CREATE OR REPLACE FUNCTION public.endereco_chave(
  p_rua text, p_numero text, p_complemento text,
  p_bairro text, p_cidade text, p_cep text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT concat_ws('|',
    upper(regexp_replace(btrim(coalesce(p_rua, '')), '\s+', ' ', 'g')),
    upper(btrim(coalesce(p_numero, ''))),
    upper(regexp_replace(btrim(coalesce(p_complemento, '')), '\s+', ' ', 'g')),
    upper(regexp_replace(btrim(coalesce(p_bairro, '')), '\s+', ' ', 'g')),
    upper(regexp_replace(btrim(coalesce(p_cidade, '')), '\s+', ' ', 'g')),
    regexp_replace(coalesce(p_cep, ''), '\D', '', 'g')
  );
$$;

-- Grava como atual o endereço das parcelas de cada documento da lista, quando
-- difere do atual e o atual não foi informado no app. Devolve quantos gravou.
CREATE OR REPLACE FUNCTION public.registrar_endereco_erp(p_documentos text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r record;
  v_n integer := 0;
BEGIN
  FOR r IN
    SELECT DISTINCT ON (b.documento)
           b.documento, b.endereco, b.numero, b.complemento, b.bairro,
           b.cidade, b.estado, b.cep
    FROM public."BANCO_DADOS" b
    WHERE b.documento = ANY (p_documentos)
      AND nullif(btrim(b.endereco), '') IS NOT NULL
    ORDER BY b.documento, b.data_lancamento DESC NULLS LAST, b.id_parcela DESC
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext('endereco:' || r.documento));

    -- Só quem já tem histórico (sem histórico a tela lê das parcelas), cujo
    -- atual não veio do app e é diferente do das parcelas.
    IF EXISTS (
      SELECT 1 FROM public.enderecos_historico h
      WHERE h.cliente_documento = r.documento
        AND h.is_atual
        AND h.origem <> 'app'
        AND public.endereco_chave(h.logradouro, h.numero, h.complemento, h.bairro, h.cidade, h.cep)
            <> public.endereco_chave(r.endereco, r.numero, r.complemento, r.bairro, r.cidade, r.cep)
    ) THEN
      UPDATE public.enderecos_historico
      SET is_atual = false
      WHERE cliente_documento = r.documento AND is_atual;

      INSERT INTO public.enderecos_historico (
        cliente_documento, logradouro, numero, complemento, bairro, cidade,
        estado, cep, is_atual, origem
      ) VALUES (
        r.documento, btrim(r.endereco), nullif(btrim(r.numero), ''),
        nullif(btrim(r.complemento), ''), nullif(btrim(r.bairro), ''),
        nullif(btrim(r.cidade), ''), upper(nullif(btrim(r.estado), '')),
        nullif(regexp_replace(coalesce(r.cep, ''), '\D', '', 'g'), ''),
        true, 'erp'
      );
      v_n := v_n + 1;
    END IF;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.registrar_endereco_erp(text[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_endereco_segue_erp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_docs text[];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT array_agg(DISTINCT n.documento) INTO v_docs
    FROM novas n
    JOIN antigas a ON a.id_parcela = n.id_parcela
    WHERE n.documento IS NOT NULL
      AND nullif(btrim(n.endereco), '') IS NOT NULL
      AND public.endereco_chave(n.endereco, n.numero, n.complemento, n.bairro, n.cidade, n.cep)
          IS DISTINCT FROM
          public.endereco_chave(a.endereco, a.numero, a.complemento, a.bairro, a.cidade, a.cep);
  ELSE
    SELECT array_agg(DISTINCT n.documento) INTO v_docs
    FROM novas n
    WHERE n.documento IS NOT NULL
      AND nullif(btrim(n.endereco), '') IS NOT NULL;
  END IF;

  IF v_docs IS NOT NULL THEN
    PERFORM public.registrar_endereco_erp(v_docs);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.trg_endereco_segue_erp() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS endereco_segue_erp_upd ON public."BANCO_DADOS";
CREATE TRIGGER endereco_segue_erp_upd
  AFTER UPDATE ON public."BANCO_DADOS"
  REFERENCING OLD TABLE AS antigas NEW TABLE AS novas
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_endereco_segue_erp();

DROP TRIGGER IF EXISTS endereco_segue_erp_ins ON public."BANCO_DADOS";
CREATE TRIGGER endereco_segue_erp_ins
  AFTER INSERT ON public."BANCO_DADOS"
  REFERENCING NEW TABLE AS novas
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_endereco_segue_erp();

-- ------------------------------------------------------ acerto inicial
-- Os clientes travados hoje: só onde a parcela mais recente é POSTERIOR ao
-- endereço do histórico (a venda nova trouxe endereço mais novo). Quando o
-- histórico é mais novo que a última venda, ele pode ter vindo de uma
-- correção por carga -- fica como está até o ERP mudar de novo.
SELECT public.registrar_endereco_erp(array_agg(x.documento))
FROM (
  SELECT DISTINCT ON (b.documento) b.documento, b.data_lancamento
  FROM public."BANCO_DADOS" b
  WHERE nullif(btrim(b.endereco), '') IS NOT NULL AND b.documento IS NOT NULL
  ORDER BY b.documento, b.data_lancamento DESC NULLS LAST, b.id_parcela DESC
) x
JOIN public.enderecos_historico h
  ON h.cliente_documento = x.documento AND h.is_atual AND h.origem <> 'app'
WHERE x.data_lancamento::timestamptz > h.created_at;
