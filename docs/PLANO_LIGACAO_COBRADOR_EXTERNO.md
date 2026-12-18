# Plano: ligação agendada pelo cobrador externo

Análise de 18/12/2026. Nada implementado ainda. O usuário respondeu "Perfeito"
ao plano e às recomendações abaixo; confirmar as decisões antes da Etapa 1.

## O pedido

Depois da visita, alguns clientes dizem "me ligue daqui a 3… 10 dias". O
cobrador externo precisa agendar essa **ligação** sem as datas fixas do
roteiro (Datas Programadas), parecido com o agendamento de contato do
cobrador interno.

## Base que já existe

- `scheduled_visits.channel` (`presencial` / `ligacao` / `whatsapp`), migration
  `20261104000004`: ligação já mora na mesma tabela das visitas.
- Hoje o único bloqueio é `CHANNELS_BY_PROFILE.collector = ["presencial"]` em
  `src/config/profiles.ts`.
- RPC `registrar_contato` (versão atual em `20261210000001`): grava a tentativa,
  fecha o agendamento de ligação do próprio cobrador (`v_minha` = dele e não
  presencial) e cria o próximo com canal.
- Índice `uniq_active_visit_per_client`: um agendamento ativo por cliente.

## Fluxo

1. Na visita, o externo conclui com o desfecho novo **"Pediu para ligar"** e
   escolhe "Ligar em: 3 / 5 / 7 / 10 dias ou data".
2. Banco: a visita fica **realizada** (fato não se sobrescreve) e nasce um
   agendamento novo `channel = 'ligacao'` para o mesmo cobrador, na mesma
   transação. Sem conflito com o índice único: a visita fecha antes.
3. No dia, o cliente aparece em **"Ligações de hoje"**. Resultado: pagou /
   prometeu → encerra; não atendeu → liga de novo; pediu visita → volta a
   presencial, e aí **as Datas Programadas valem de novo**.

## Etapas

### 1. Banco (migration; corpo das funções copiado de produção)
- Trava das datas: `trg_agendamento_dia_programado`, `reagendar_visita` /
  `visita_fora_dia_programado` passam a pular `channel <> 'presencial'`
  explicitamente. Hoje a ligação só escapa porque nasce sem cidade; se a tela
  do externo gravar a cidade, a trava bloqueia.
- RPC (nova ou extensão da conclusão) "concluir visita com pedido de ligação":
  fecha a visita e cria a ligação numa transação.
- `agendar_pelo_roteiro` (`20261207000003`): ignorar ligações.
- Depois do `db push`: `npm run check:db`.

### 2. Regras em `src/config/`
- `profiles.ts`: `collector: ["presencial", "ligacao"]` (também acerta
  `transferVisits`).
- `visitOutcomes.ts`: desfecho "Pediu para ligar" (texto exato em `notes`).
- `collectionAttempts.ts` → `countsTowardVisitsGoal`: hoje toda "realizada" do
  externo conta na meta; ligação não deve contar como visita (decisão 3).

### 3. Telas do externo
- `VisitScheduler`: seção "Ligações de hoje" no topo, fora do agrupamento
  Cidade > Bairro > Endereço. Botão Ligar + Registrar, nada mais.
- Painel / Previsão do externo (item 151): ligações separadas das visitas.

### 4. Telas do gestor
- `VisitTracking`: já mostra o ícone do canal; conferir filtros que assumem
  externo = presencial.
- `RotaCobradorModal` / mapa: excluir ligações.
- Atrasados (`isVisitOverdue`): decidir como a ligação atrasada aparece.

## Decisões (recomendação aprovada com "Perfeito" em 18/12; confirmar)

1. Prazo máximo do "ligar em": **até 30 dias** (o limite de 60 dias segue nas
   remarcações).
2. Ligação sem atender: **mesma escada do interno** (`ESCADA_SEM_RETORNO_DIAS`,
   5 tentativas → gestor).
3. Ligação do externo **não conta na meta de visitas**; vira número à parte.
4. Ligação **só nasce da conclusão de uma visita** (o externo não agenda
   ligação do nada).
5. Visita pedida durante a ligação **segue as Datas Programadas**.

## Cuidados

- Ligação ativa ocupa o "um agendamento por cliente": ninguém agenda visita
  (nem o Agendar pelo roteiro) enquanto ela existir. O gestor precisa ver
  "aguardando ligação".
- Transferência para interno: a ligação segue (canal compatível); para outro
  externo, só depois da Etapa 2.
- Ordem de publicação: migration (usuário roda `db push`) → `check:db` → front.
