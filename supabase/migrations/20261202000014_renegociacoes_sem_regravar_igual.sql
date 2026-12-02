-- Disk IO (02/12): o sync do Ciclone faz upsert merge-duplicates de todas as
-- renegociacoes (~324) e dos titulos delas (~4.070) a cada rodada; quase
-- sempre nada mudou, mas o Postgres regravava cada linha (WAL, vacuum, IO).
-- suppress_redundant_updates_trigger (nativo do Postgres) descarta o UPDATE
-- quando a linha nova e identica a atual. Seguro aqui: as tabelas nao tem
-- outros gatilhos e o sync nao le o retorno desse upsert.
-- (ciclone_titulo_map foi resolvido no script: le o mapa e so insere os novos.)

CREATE TRIGGER zz_sem_regravar_igual
  BEFORE UPDATE ON public.ciclone_renegociacoes
  FOR EACH ROW EXECUTE FUNCTION suppress_redundant_updates_trigger();

CREATE TRIGGER zz_sem_regravar_igual
  BEFORE UPDATE ON public.ciclone_renegociacao_titulos
  FOR EACH ROW EXECUTE FUNCTION suppress_redundant_updates_trigger();
