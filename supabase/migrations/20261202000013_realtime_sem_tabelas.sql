-- Disk IO (02/12): o app deixou de usar o tempo real do Supabase
-- (postgres_changes). Era so sale_payments no front; as outras 5 tabelas
-- estavam na publicacao sem ninguem escutar. Com a publicacao vazia, o
-- Realtime nao tem mudanca de tabela para decodificar nem mandar, mesmo que
-- alguma aba antiga (antes do F5) ainda se inscreva.
-- realtime.list_changes era a consulta mais pesada do banco (4 mi chamadas).
--
-- Para voltar: ALTER PUBLICATION supabase_realtime ADD TABLE public.<tabela>;

ALTER PUBLICATION supabase_realtime DROP TABLE
  public.allowed_visit_dates,
  public.authorization_history,
  public.monthly_goals,
  public.sale_payments,
  public.scheduled_visits,
  public.users;
