-- Cliente sem cobrador nao fica com situacao de "cobrador trabalhando"
-- (decisao do usuario 02/12, item 106).
--
-- So o inativo (liberar_carteira_cobrador_inativo) e o quitado
-- (liberar_quitados_da_carteira) limpavam a situacao ao tirar o cobrador. A
-- distribuicao automatica (saida por faixa / regra), a remocao manual e a
-- saida por cheque deixavam "Em mãos" / "Cobrança Interna" etc. em cliente
-- "Sem cobrador": 445 clientes (6.525 parcelas) em 02/12.
--
-- Regra unica, num lugar so (vale para os caminhos de hoje e os futuros):
-- quando a parcela perde o cobrador (user_id passa a NULL), situacao de
-- cobrador ativo vira NULL ("Vazio"). Ficam como estao: "Aguardando X"
-- (indica pra quem o cliente deve ir), encerramentos (SPC etc.) e
-- "Em acordo" (acordo ativo ja impede a saida). Lista = PRIMARY_SITUACAO +
-- "Em tratamento" (config/profiles.ts).
--
-- Nome do gatilho: BEFORE UPDATE roda em ordem alfabetica -- depois de
-- trg_bancodados_protege_situacao_acordo e antes de
-- zz_banco_dados_marca_alteracao (carga incremental ve a mudanca).

CREATE OR REPLACE FUNCTION public.trg_sem_cobrador_sem_situacao()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  NEW.situacao := NULL;
  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.trg_sem_cobrador_sem_situacao() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_bancodados_sem_cobrador_situacao ON public."BANCO_DADOS";
CREATE TRIGGER trg_bancodados_sem_cobrador_situacao
  BEFORE UPDATE ON public."BANCO_DADOS"
  FOR EACH ROW
  WHEN (
    OLD.user_id IS NOT NULL
    AND NEW.user_id IS NULL
    AND NEW.situacao IN ('Em mãos', 'Em tratamento', 'Cobrança Interna',
                         'Cobrança Terceirizada', 'Cobrança Jurídica')
  )
  EXECUTE FUNCTION public.trg_sem_cobrador_sem_situacao();

-- Limpeza dos que ja estao assim (autorizada pelo usuario 02/12).
DO $$
BEGIN
  PERFORM set_config('cobranca.motivo', 'limpeza: sem cobrador sem situacao', true);
  UPDATE public."BANCO_DADOS"
  SET situacao = NULL
  WHERE user_id IS NULL
    AND situacao IN ('Em mãos', 'Em tratamento', 'Cobrança Interna',
                     'Cobrança Terceirizada', 'Cobrança Jurídica');
END $$;
