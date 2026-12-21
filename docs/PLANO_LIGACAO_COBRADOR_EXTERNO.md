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

## Revisão de 21/12 (antes da Etapa 1)

- **Escada:** `ESCADA_SEM_RETORNO_DIAS` (15/15/30/30) é a espera da Fila de
  Cobrança do interno e não serve para "me ligue em 3 dias". O que o
  interno usa na agenda é `reagendar_visita`: "não atendeu" remarca (contador
  +1, prazo de 60 dias) e a 4ª remarcação vai para o gestor. A ligação do
  externo herda isso sem mudança.
- **Conclusão da visita é update direto do front** (`updateVisitStatus`), com
  fila offline. A RPC nova só funciona online: decidir se "Pediu para ligar"
  exige internet (recomendado) ou entra na fila offline.
- **Visita pedida na ligação nascia sem endereço** (`registrar_contato`, passo
  3): sumiria do agrupamento por cidade e pularia a trava. Corrigido na
  migration (copia o endereço do agendamento que fecha).
- **Agendar pelo Roteiro** (`reorganizar_visitas_roteiro`) não olhava o canal:
  agora pula ligação (`nao_presencial`). O modal ainda deve filtrar na Etapa 4.
- Telas que contam "realizada" do externo sem olhar o canal (painel, desempenho,
  Acompanhamento) vão contar a ligação como visita até a Etapa 3/4.

## Andamento

- **Decisão 21/12:** "Pediu para ligar" exige internet (sem fila offline).
- **Etapa 1:** migration `20261221000001_ligacao_cobrador_externo.sql` escrita
  (corpos conferidos por diff contra produção). Inclui também: trava em
  `registrar_contato` para "remarcar ligação → presencial" fora das datas, e
  `agenda_periodo` sem as ligações do externo. Aplicada com `db push` em 21/12; `check:db` OK.
- **Etapas 2 e 3 (front, sem commit):** `profiles`, `visitOutcomes`
  (`pediu_ligar`, 3/5/7/10 dias, teto 30), `countsTowardVisitsGoal` (externo:
  só presencial); `VisitScheduler` com seção "Ligações de hoje" (Ligar +
  Registrar pelo `LogContactModal`, canais ligação/presencial) e a 2ª tela do
  modal de conclusão; calendário/atrasadas só presencial; `CollectorDashboard`
  com `myVisits` só presencial para o externo. `tsc` ok, lint sem aumento.
- **Falta (Etapa 4):** `VisitTracking` (filtros), `RotaCobradorModal`/mapa,
  `AgendarPeloRoteiroModal` (filtrar ligações), selo "aguardando ligação" para
  o gestor. Testar na tela depois do `db push`.

## Cuidados

- Ligação ativa ocupa o "um agendamento por cliente": ninguém agenda visita
  (nem o Agendar pelo roteiro) enquanto ela existir. O gestor precisa ver
  "aguardando ligação".
- Transferência para interno: a ligação segue (canal compatível); para outro
  externo, só depois da Etapa 2.
- Ordem de publicação: migration (usuário roda `db push`) → `check:db` → front.

## Redesenho da visita (21/12, local, aguardando avaliação do usuário)

Análise de 90 dias: "Não Localizado" com 0 usos, mas "cliente mudou" gravado
como realizada em texto livre (ficava na carteira); 23% das realizadas em
texto livre, a maioria "vai pagar dia X na ótica"; "não estava em casa" em 3
lugares e "endereço não localizado" em 2 com efeitos opostos.

- Card: **Encontrei** / **Não encontrei** grandes; Remarcar e Cancelar
  discretos.
- Encontrei: Pagou tudo, Pagou uma parte, **Vai pagar** (na ótica: realizada
  com a data; na próxima visita: RPC `concluir_visita_e_agendar_volta`,
  realizada + volta presencial), Pediu para ligar, revisão, devolveu, SPC,
  faleceu, Outro. "Agendou pagamento" e "não estava em casa" viram legado.
- Não encontrei: Não estava em casa / Evitou (remarca com motivo já marcado),
  Mudou / Endereço não existe (sai da carteira, confirma na mesma tela).
- Remarcar: motivo primeiro; com "Cliente pediu outra data" escolhe Visita ou
  **Ligação** (RPC `remarcar_como_ligacao`, conta como remarcação, até 30
  dias, sem Datas Programadas).
- Migrations `20261221000002` e `0003` aplicadas (`db push` 21/12), `check:db` OK.
  A `0003` deixa o cobrador liberar para "Aguardando Interno" e "Falecido"
  (antes só SPC: "Faleceu"/"Mudou" não tiravam da carteira, em silêncio).
- Confirmação: em "Encontrei" e "Não encontrei" o toque só marca; grava no
  "Confirmar". "Quando voltar?" é o 2º passo do "Não encontrei" (Voltar
  reabre a escolha).
