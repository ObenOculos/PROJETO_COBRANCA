# Sistema de Cobrança (Focco Brasil)

App de cobrança para gestores e cobradores: carteira de clientes/títulos,
atribuição, agendamento e acompanhamento de visitas, pagamentos e desempenho.
Responda em **português**.

> **Progresso, decisões e pendências: [`docs/PROGRESSO.md`](docs/PROGRESSO.md).**
> Leia antes de propor mudanças estruturais e atualize ao fechar uma etapa.
>
> **Atualizações automáticas (Ciclone/SSÓtica → app e Power BI): [`docs/ATUALIZACOES.md`](docs/ATUALIZACOES.md).**
> Tudo em `scripts/`; tarefas do Windows só por `scripts/agendar_tarefas.ps1`; senhas só no `.env`.

## Stack

- React 18 + TypeScript + Vite 5 + Tailwind. Capacitor para o app mobile.
- Supabase (Postgres 17), projeto **Cobradores**, ref `rseiuknbwhmfjaiiywkj`
  (sa-east-1). Deploy do front na Vercel.
- Planilhas: `xlsx` 0.20.3 vindo do CDN da SheetJS (não do npm, que foi abandonado).

## Comandos

```bash
npm ci            # instalar (se `vite` não for reconhecido, faltou isto)
npm run dev       # http://localhost:5173
npx tsc -b        # checagem de tipos
npm run build     # tsc + vite build (reescreve public/version.json — não commitar só isso)
npx eslint <arquivo>
```

O lint já tem erros antigos em vários arquivos. Critério: **não aumentar** a
contagem do arquivo que você mexeu (compare com `git show HEAD:<arquivo>`).

## Banco / migrations

- Migrations em `supabase/migrations/`. Local e remoto estavam **53/53
  alinhados em 2026-10-02**.
- `.env` tem `SUPABASE_ACCESS_TOKEN` (Management API) — nunca imprimir o valor.
  Consultas de leitura: `POST https://api.supabase.com/v1/projects/<ref>/database/query`.
- Migration aplicada à mão no SQL Editor precisa ser registrada:
  `npx supabase migration repair --status applied <versao>` (senão um
  `db push` futuro tenta rodar de novo).
- Escritas em produção: confirmar com o usuário antes.
- Guard de papel em função `SECURITY DEFINER` (`IF app_current_user_type() ...`):
  use **`IS DISTINCT FROM 'manager'`**, nunca `<> 'manager'`. Sessão sem login
  (`anon`) tem `app_current_user_type()` `NULL`, e `NULL <> 'manager'` avalia
  `NULL` — um `IF` com condição `NULL` não executa o `THEN`, a exceção nunca
  dispara e a função roda como se fosse gestor (achado e corrigido em
  2026-11-03, migrations `20261103000007`/`8`, ver `docs/PROGRESSO.md`).
- `CREATE OR REPLACE` de função existente: copie o corpo **de produção**
  (`pg_get_functiondef` via Management API), nunca de uma migration antiga —
  foi assim que guards de gestor sumiram de 4 RPCs (migration
  `20261105000001`). Depois do `db push`, rode `npm run check:db` (só leitura:
  falha se houver `<> 'manager'`, função liberada para `anon` ou
  `SECURITY DEFINER` sem `search_path`).
- Função nova **não** precisa mais de `REVOKE EXECUTE ... FROM anon` manual —
  `ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM
  PUBLIC` (migration `20261106000003`) fecha isso por padrão. A `20261103000008`
  sozinha não bastava: tirava só o grant direto a `anon` no schema, e `anon`
  herdava o EXECUTE que o Postgres dá a `PUBLIC` no padrão global. Rode
  `npm run check:db` depois de todo `db push` mesmo assim. Tabela nova continua precisando de RLS explícita `TO authenticated`
  (padrão desde a Etapa 2a/2b) — isso o default privileges não cobre.

## Mapa do código

- `src/contexts/CollectionContext.tsx` (~4.3k linhas): estado global, todas as
  cargas e mutações do Supabase.
- `src/contexts/AuthContext.tsx`: login próprio contra a tabela `users` (ver
  pendência de segurança em PROGRESSO).
- `src/components/dashboard/VisitScheduler.tsx` (~5.4k): agendamento/calendário.
- `src/components/dashboard/VisitTracking.tsx` (~2.9k): Acompanhamento de Visitas.
- `src/config/`: **fontes únicas de regras** — `visitStatus.ts`,
  `visitOutcomes.ts`, `rescheduleReasons.ts`, `profiles.ts`.
- `src/financeiro/`: módulo Financeiro (rastreio de cheques), isolado: não usa o
  `CollectionContext`. O perfil `financeiro` entra por `AppFinanceiro` e só vê ele.
- `src/filters/`, `src/utils/` (`fetchAllRows`, `supabasePagination`).
- Perfis (`UserType`): `manager`, `collector`, `internal_collector`,
  `third_party_collector`, `legal_collector`, `financeiro` (não é cobrador).

## Convenções que já custaram bug — siga

- **Regra de negócio em um lugar só.** Antes de escrever uma regra ("atrasada",
  "status do cliente", "data efetiva"), procure em `src/config/` e `src/filters/`.
  Visita atrasada = `isVisitOverdue` / `visitOverdueDays` de `config/visitStatus`.
- **Saldo em aberto sempre em Vencido × A vencer.** Nada de um "Em aberto",
  "Falta" ou "Pendente" único em vermelho: faz parecer atrasado o que ainda vai
  vencer. Conta: `clientBalanceSplit` / `collectionsBalanceSplit` (cliente, já
  segue acordo ativo) ou `parcelaNoPeriodo` (recorte por vencimento), em
  `filters/clientStatus`. Na tela: `components/common/SaldoAberto` (chips ou
  linhas). Exceção: o valor congelado do agendamento (`total_pending_value`).
- **Datas de calendário são strings `YYYY-MM-DD` no fuso local.** Use
  `todayLocalStr()`. Nunca `toISOString().split("T")[0]`, `getUTC*` ou
  `new Date("YYYY-MM-DD")` (é meia-noite UTC = 21h da véspera em Brasília).
- **Toda paginação com `.range()` precisa de ordem única**: termine com
  `.order("<pk>")` (`id`; `id_parcela` em `BANCO_DADOS`).
- Predicados com parâmetro opcional não vão direto em `.filter(fn)` — o índice
  do array vira o 2º argumento. Use `.filter((v) => fn(v))`.
- Domínio financeiro: aplicar a skill `arquiteto-cobranca` (fato histórico não
  se sobrescreve, correção é registro novo, nada de `DELETE` em histórico).

## Git

- Commits direto na `master`, mensagens em português; push só quando o usuário pedir
  (a Vercel publica a partir da `master`).
- Arquivos mistos CRLF/LF no repo (`core.autocrlf`). Em edição por script,
  preserve a quebra de linha do arquivo; o `grep` do Git Bash não mostra `\r`.
