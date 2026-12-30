# Progresso e pendências

Registro vivo do que foi feito, por quê, e do que falta. Atualize ao concluir
uma etapa (mova o item para "Concluído", com data e commit).

## Prioridades em aberto

| # | Item | Gravidade | Esforço |
|---|------|-----------|---------|
| 1 | Segurança: RLS desligado + login em texto puro | **Crítica** | Grande, em etapas |
| 1b | ~~Desempenho credita pela atribuição atual — Fase 2 (telas)~~ | Alta | Médio |
| 1c | ~~Regras de "pendente/pago" divergentes (desconto, coluna `status`)~~ | Média | Pequeno/médio |
| 2 | ~~Reagendamento atômico (RPC)~~ | Média | Pequeno/médio |
| 3 | Trocar exclusão de visitas por cancelamento | Média | Pequeno |
| 4 | Modelagem de `scheduled_visits` | Baixa/média | Médio, incremental |
| 5 | Quebrar componentes gigantes | Baixa | Contínuo |
| 6 | `RouteMap` não detecta reagendadas | Baixa | Pequeno |
| 7 | Vulnerabilidades restantes (só dev) | Baixa | — |
| 8 | ~~Escopo completo do gestor baixa `BANCO_DADOS` inteiro pro navegador~~ | Média | Médio |
| 9 | Status "A Vencer" não existe hoje — avaliar relação com os demais | Baixa | A analisar |
| 10 | ~~Etapa 3 — tipar `BANCO_DADOS` (FK `documento`/dinheiro `numeric`/datas `date`)~~ | Média | Grande, em 3 fases |
| 11 | ~~Título de acordo ativo pagável por fora (Distribuir Pagamento/CollectionModal/upload)~~ | Alta | Pequeno/médio |
| 12 | Atraso ciente de acordo ativo + Termo de Acordo automático (ver detalhe abaixo) | Alta | Grande, em etapas |
| 13 | ~~Agendamento de contato pro cobrador de carteira (interno/terceirizado/jurídico)~~ | Alta | Grande, em etapas |
| 14 | ~~Guard de agendamento ativo ausente em `atribuir_clientes_em_lote`/`remover_cobrador_em_lote`~~ | Alta | Pequeno |
| 15 | ~~Transferência de carteira em massa não filtra agendamento por canal~~ | Alta | Pequeno/médio |
| 16 | ~~Cobrador de carteira não tem como cancelar um contato agendado (só concluir/reagendar)~~ | Média/Alta | Médio |
| 17 | ~~Duas implementações de "desfecho libera cliente da carteira" (visitOutcomes vs. `if` no LogContactModal)~~ | Média | Pequeno/médio |
| 18 | ~~`AllowedVisitDatesManager` aceita os 4 perfis mas só `VisitScheduler` (externo) lê o resultado~~ | Média | Pequeno |
| 19 | ~~`monthly_goals.visits_goal` muda de significado por perfil sem isso aparecer no schema/UI do %~~ | Média | Pequeno |
| 20 | ~~Helper `WALLET_COLLECTOR_TYPES.includes(...)` repetido em 6+ lugares em vez de `isWalletCollectorType()` único~~ | Baixa | Pequeno |
| 21 | Jurídico (`legal_collector`) é 100% idêntico a Interno/Terceirizado — zero modelagem de processo/protesto/prazo legal | A avaliar com o negócio | A analisar |
| 22 | ~~Sem histórico de cancelamento de acordo e de agendamento~~ — bloco "Acordos e agendamentos cancelados" no Histórico da ficha, 2026-11-10 (item 45) | Baixa/Média | Pequeno/médio |
| 23 | `AcordoModal` (parcelas) não bloqueia de verdade data anterior a hoje — só `min` do `<input type="date">`, sem validação no "Continuar" | Baixa | Pequeno |
| 24 | Registrar contato + Reagendar + Agendar viram um botão só, "Atender" (RPC `registrar_contato`; modal em 2 etapas em 2026-11-06) — RPC testada ao vivo; front publicado e 2 etapas conferidas no site (2026-11-09) — falta uma submissão real | Média | Médio |
| 25 | Distribuição da carteira por regra (faixas × lojas, várias por cobrador, ativa/pausada) — migrations 6–10 aplicadas; regras da Monalisa e do José cadastradas e 1ª distribuição aplicada em 2026-11-06 | Alta | Grande |
| 26 | Razão social + contato/vendedor/região do Ciclone no cadastro do cliente — migration, sync e front no ar (2026-11-06); gestor testado na tela e cobrador/Termo conferidos por código+dados; "Atender" e agenda de contato com razão social/"Falar com" (`cf68ed7`); publicado (push 2026-11-09) — falta ver o PDF do Termo; telefone do ERP no card e saudação do WhatsApp a decidir | Média | Pequeno/médio |
| 27 | ~~Detalhes do Cliente: parcela paga/atrasada decidida pelo texto do status ("recebido" do Ciclone aparecia atrasado)~~ — `15e780a`, publicado e testado no site 2026-11-09 | Alta | Pequeno |
| 28 | ~~Busca por CPF/CNPJ exigia a máscara~~ — `f756638`, publicado 2026-11-09 (histórico de Autorizações, busca no servidor, ficou de fora) | Baixa | Pequeno |
| 34 | ~~Carteira mostrava saldo total (vencido + a vencer) como "pendente"~~ — vencido em destaque + "a vencer" separado, selo "Em dia", aviso de loja desatualizada na Distribuição (2026-11-09); falta `db push` da `20261109000006` e teste na tela | Média/Alta | Médio |
| 33 | Distribuição: tirar cliente de outra carteira só com o gestor marcando o cobrador (checkbox na simulação); "regra mestre" (`0003`) desfeita sem ter sido usada; inativo libera a carteira (`0004`, aplicado) — migration `0005` pronta, falta `db push` e teste na tela | **Alta** | Médio |
| 31 | ~~Detalhes do Cliente: abas Todos / Em aberto / Pagos na lista de vendas~~ — 2026-11-09 | Média | Pequeno |
| 32 | ~~WhatsApp: mensagem com o valor só em atraso + reaproveitar a mesma aba do WhatsApp Web no computador~~ — 2026-11-09 | Média | Pequeno |
| 30 | ~~"Distribuir Pagamento" dá 400 em venda do Ciclone com número > 2.147.483.647 (parâmetro/coluna `integer`; 562 clientes com saldo afetados) — migration `20261109000002` aplicada 2026-11-09, `check:db` OK; falta o usuário repetir o pagamento real~~ — conferido 2026-11-13: 11 pagamentos reais de cobradores em vendas > 2^31 desde a correção (9 dinheiro, 2 Pix) | **Alta** | Pequeno |
| 29 | Código do cliente do Ciclone (`pgcln_codigo`) no cadastro — migration `20261109000001` aplicada + `check:db` OK, sync rodado (1.888 clientes com código); falta publicar o front e testar na tela | Média | Pequeno |
| 39 | Fila de Cobrança: gestor define, na Distribuição, quantos clientes de cada faixa a cada rodada da lista "Ligar" (manhã/tarde opcional) — etapa 1 (configuração) commitada, `0010` aplicada; ordenação e faixa de dívida por faixa (`0011` aplicada); etapa 2 (lista intercalada + "Deixar para depois") feita, `0012` aplicada, `0013` (só INSERT/SELECT no privilégio) aplicada, falta teste na tela; etapa 3 (supervisão) não iniciada | Alta | Grande, em etapas |
| 40 | Fila de Cobrança em lotes substitui a Agenda do cobrador de carteira (lote = soma das quantidades do gestor; próximo só com o atual todo registrado) + filtros da Agenda na Carteira completa — código feito 2026-11-10, migration `20261110000003` aplicada (`check:db` OK), 1º lote do José conferido no banco (5/2/2/1); falta teste completo na tela e push | Alta | Grande |
| 41 | Gestor atende e faz acordo pelo cobrador (escolhe "em nome de": cobrador da carteira ou ele) — botões no detalhe do cliente (Cobranças etc.); migration `20261110000004` aplicada (`check:db` OK); falta teste na tela e push | Alta | Médio |
| 42 | ~~`CollectionModal` grava status/recebimento/tentativa direto, sem RPC~~ — era código morto (nenhuma tela abria); removido com o `addAttempt` do contexto em 2026-11-10 (item 43, etapa 3) | Média | Pequeno/médio |
| 43 | Ficha do cliente única (`ClientDetailModal`) — 4 etapas feitas 2026-11-10 (sem push, sem teste do usuário) | Média | Médio, em etapas |
| 44 | Carregamento parcial/inconsistente (precisava de F5 2–3 vezes) — nova tentativa em erro passageiro, sem lista incompleta, caches das derivações por carga, corrida da carga de títulos; feito 2026-11-10, sem teste no navegador (extensão caiu), sem push | Alta | Médio |
| 45 | Acordo cancelado: quem cancela escolhe estornar (refazer) ou manter (desistiu) o valor pago + histórico de acordos/agendamentos cancelados — `0005`/`0006` aplicadas (entrada da OTICA FERNANDA estornada); falta teste na tela | Alta | Médio |
| 46 | Atender: "Cliente diz que já pagou" (comprovante → registro do pagamento) e "Cliente informa venda cancelada" (parcelas da venda vão para conferência do gestor) — migration `20261110000008` aplicada (`check:db` OK); falta teste na tela | Alta | Médio |
| 47 | Lentidão/travamento do cobrador — 5 correções de front (`a7d7874`, `33e2278`, `cb749d1`, `3161703`, `af7f311`) + índice `20261111000001` (aplicado), 2026-11-11; sem push, sem teste no navegador | Alta | Pequeno |
| 48 | Gestor: números errados depois de sair e entrar na mesma aba (só quitados) + travamento ao trocar de aba (Desempenho ~32 s, Lojas, Cobranças) — `831d182`, `96fb4f8`, `c563f22`, `63aaef6`, `87439e5`, 2026-11-11; testado no build de produção, sem push | Alta | Pequeno |
| 50 | Desempenho do Cedrus → app — 2026-11-11: recebido do período inteiro (4.792 parcelas `sale_payments` "Cedrus", 7 operadores) + log real de 43.387 atendimentos (PROD_OPERADORES; aproximados apagados) + aba Conferência com seletor; publicado (`1c355e2`); carga da carteira do cobrador corrigida (RPC `ultimos_contatos_titulos`, `e97ba81`) | Alta | Médio |

| 51 | Vendas canceladas na SSÓtica → app — 2026-11-11: script sem navegador `scripts/ssotica/cancelados_ssotica.py` (login + filtro Cancelada, 11 lojas, ~5 min) + função `cancelar_parcelas_ssotica` (migration `20261111000006`, aplicada); 959 parcelas / 173 vendas / R$ 118 mil canceladas no app em 2026-11-11; tarefa diária 6h `Cobranca_Cancelados_SSOtica` registrada | Alta | Médio |
| 52 | Contas a receber da SSÓtica num lugar só e automático — 2026-11-12: `scripts/ssotica/contas_receber_ssotica.py` (sem navegador, substitui os 11 Selenium + Renomear/Organizar/Juntar/Formatar e o upload manual) + função `importar_parcelas_ssotica` (migrations `20261112000001`/`3`); renegociadas na SSÓtica saem da cobrança (342 parcelas); acordo do app × renegociação da SSÓtica ligados; tarefa única `Cobranca_Atualizar_SSOtica` 6h, "Python Óticas" desativada; data do pagamento informada pelo cobrador interno (`20261112000002`) | Alta | Grande |
| 53 | Carteira do cobrador de carteira: painel "Meu desempenho" no lugar dos 4 cards + filtros "Atendidos hoje"/"Sem atendimento" (`c4f663b`, testado pelo usuário 2026-11-13); quitados dos últimos 7 dias (`QUITADO_VISIVEL_DIAS`, `filters/clientStatus.ts`) ficam na Carteira completa com o selo "Quitado" e só a ficha, sem Fila/faixa/"Sem atendimento"/valor, e contam em "Atendidos hoje"; a busca acha qualquer quitado do cobrador. Regra só de visibilidade, igual para pagamento do cobrador ou do ERP (conferência com o ERP continua na Conferência de Recebimentos). O contexto carrega os quitados do cobrador (`carregarQuitadosDoCobrador`, view `banco_dados_clientes_quitados` + `user_id`) junto com a carteira, em paralelo com a carga principal; chip "Quitados (n)" na Carteira completa (some quando 0, ignora a faixa); quitado antigo achado pela busca mostra "Histórico na ficha" (contatos dele não são lidos); agenda de contatos (`ContactScheduler`) passou a listar só quem deve. Conferidos os outros leitores de títulos do perfil de carteira: avisos (`notificationRules`) e ficha (Atender só com saldo) já filtravam — 2026-11-13, sem commit, falta teste | Média | Pequeno |
| 54 | SSÓtica: parcela "Pago Parcial" com saldo que a loja renegociou (RE) continuava em aberto no app — cobrada em dobro com a renegociação nova (29 parcelas, ~R$ 1.650; conferidas 23 fichas na SSÓtica em 2026-11-13, todas "Renegociado", renegociação nova já no app — Itapipoca Ext na loja Messejana). `importar_parcelas_ssotica` decidia "já fora de cobrança" pelo status; migration `20261113000001` decide pelo saldo — aplicada 2026-11-13 (`check:db` OK); a rodada das 6h de 14/11 deve tirar as 29 da cobrança (conferir). Na mesma conferência: Ciclone × app 100% igual; regra "Pago Parcial" (resto somado a outra parcela da venda) confirmada; Exxlab fora do app e renegociação de cliente com acordo no espelho são de propósito | Média | Pequeno |
| 55 | Carteira automática (2026-11-13): entra sozinho quem a regra faixa × loja cobre; quem sai da faixa fica com o cobrador se ele teve ação (qualquer registro) desde que entrou, nos últimos 30 dias; sem ação troca/sai com motivo `fora_da_faixa_sem_acao` (lista do gestor); roda às 7h no banco. Achado: nenhuma saída foi automática nos 8 dias anteriores (todas por gestor). Migration `20261113000002` aplicada 2026-11-13 (`check:db` OK; motor da Distribuição + `executar_distribuicao_automatica`, sem agendamento); simulação só leitura: hoje moveria 0 clientes (Distribuição aplicada de manhã). Os 2.317 sem cobrador não entram porque nenhuma regra cobre: em dia (~730), buracos de faixa (Crateús/Crateús Ext/Novo Oriente/Poranga 61–365, Independência e Quiterianópolis 91–365) e atraso acima do teto (948 dias; Focco 1.460). Agendamento `20261113000003` aplicado 2026-11-13: pg_cron `carteira_automatica_7h` (10h UTC = 7h), 1ª rodada 14/11 — conferir `distribuicao_execucoes`. "Saíram sem ação" no card (bloco Carteira) e na linha da tabela de cada cobrador de carteira no Resumo por Cobrador → modal com cliente, loja, data e com quem está hoje; o gestor marca quem devolver ao cobrador (atribuição manual de sempre). Atribuição manual do gestor protegida 30 dias da rotina (migration `20261113000004` aplicada 2026-11-13, `check:db` OK) — 2026-11-13, sem commit, falta ver na tela. **2026-11-16:** a rotina falhou em 14, 15 e 16/11 sem registro (pg_cron sem usuário logado; o trigger `protege_atribuicao_banco_dados` recusava a troca de cobrador). Migration `20261116000001` aplicada (flag local só da `executar_distribuicao_automatica`, que só postgres/service_role executam; erro passa a ficar em `distribuicao_execucoes`), `check:db` OK; simulação sem login: 48 atribuídos (42 entram, 6 trocas sem ação), cobrador logado segue barrado. Saída continua automática com conferência depois (decisão do usuário 16/11). Conferir a rodada de 17/11 | Alta | Médio |
| 56 | Atribuição de Cobradores: a listagem mostrava o saldo total (vencido + a vencer) em vermelho, sem rótulo, como se fosse tudo vencido — agora mostra **Vencido** (vermelho), **A vencer** (azul) e **Pago** (verde), com rótulo, pela mesma regra da carteira (`clientBalanceSplit` via `collectionsBalanceSplit`; com acordo ativo valem as parcelas do acordo); alerta crítico (>= R$ 2.500) passa a olhar o vencido. Card "Valor em Aberto" e ordenação "Valores" continuam pelo saldo total — 2026-11-13, sem commit, falta ver na tela | Alta | Pequeno |
| 57 | Ficha do cliente (Detalhes do Cliente) reorganizada: cabeçalho com nome/documento, **Vencido + atraso** e selo "Em acordo" só quando há (sem telefones nem "em dia/a vencer", pedido do usuário); ações numa barra (Atender, **Receber pagamento** — antigo "Distribuir Pagamento" —, Acordo; Editar pagamentos no menu ⋯); Vendas/Histórico/Cadastro viraram abas; celular em tela cheia, uma rolagem só. **Histórico** virou linha do tempo única (`LinhaDoTempoCliente`, substitui `ClientHistoryViewer` e `HistoricoAcordosAgendamentos`): por mês, filtro por tipo, "Ver mais antigos", próximo agendamento e reagendamentos no topo; passa a mostrar visita realizada sem observação, não encontrado, reagendada e o autor do contato. Vendas: "Pago/Falta" em vez de setas, "Parcela N" em vez do ID — 2026-11-13 (`90f45b6`…`ec35c78`), sem push, falta ver na tela | Média | Médio |
| 58 | **Receber pagamento** (antigo "Distribuir Pagamento", `GeneralPaymentModal`) em 3 etapas — Valor (aceita vírgula; atalhos "Todo o vencido"/"Saldo total"; juros×adiantamento; quitação com desconto mostra valor e %) → Pagamento (forma em botões; data Hoje/Ontem/outra; **observação obrigatória só com desconto ou juros/multa**) → Conferir (quanto cada parcela recebe, vencido que sobra; externo agenda a próxima visita na mesma tela). Sem `alert()`; distribuição em `useMemo` (com `useEffect` um Enter rápido via lista vazia); gravação inalterada. Testado no navegador até a conferência, **sem confirmar** (banco é produção) — 2026-11-13 (`a8ffcaa`), sem push; falta um pagamento real | Alta | Médio |
| 59 | Cobrador não via a **loja** do cliente (cobrador com mais de uma loja). Agora a linha do cliente na Fila/Carteira mostra "Loja: X" e a Ficha mostra a(s) loja(s) no cabeçalho e, com mais de uma, em cada venda. Regra única `clientOpenStores` (lojas com saldo, a da parcela mais antiga primeiro = `clientReferenceStore`) / `clientStoresForDisplay` — 2026-11-13 (`a5b6474`), sem push; conferido na tela do cobrador. Telas do cobrador externo (agenda de visitas) não mudaram | Alta | Pequeno |
| 60 | **Receber pagamento seguro** (cobrador deu baixa na dívida inteira digitando valor maior): etapa 1 vira "o que o cliente está pagando" — lista de parcelas (vencidas marcadas, a vencer escondidas em "Adiantar"), cada uma com **juros/multa sugeridos** (`config/encargos.encargosPorAtraso`, mesma regra do acordo: 2% + 8% a.m. do padrão do gestor), já pago e total; marcação só na ordem do vencimento (decisão do usuário). Valor digitado **confere** com o marcado: acima → aviso + Continuar travado 5 s, o a mais fica como juros/multa (decisão do usuário: o juros do app pode estar abaixo do cobrado); entre parcelas e parcelas+juros → "Dispensei juros" × "Pagou só uma parte"; aviso de quitação total; sem atalho "Saldo total". Conferir vira recibo (abate, juros, dívida antes → depois, juros por parcela). Observação obrigatória: desconto, juros dispensado ou valor acima. Sem migration (juros total em `juros_amount`, detalhe no resumo do histórico). Acordo ativo e quitação com desconto seguem o modo antigo (só valor) — 2026-11-13 (`d17f745`, `0a6dd6b`), sem push; testado no navegador sem confirmar. Ajustes no teste do usuário (`5976558`): valor acima de parcelas só a vencer bloqueia (não vira juros); aviso quando digita sem marcar; "Quitar com desconto" só se sobra algo a descontar; `getSalesByClient` não descontava o `desconto` da parcela (venda quitada com desconto aparecia com saldo — inflava a quitação); selos da lista de Cobranças com rótulo (Pago / Desconto já dado / Em aberto). **Revisto (decisão do usuário, mesmo dia):** juros/multa **não** são mais sugeridos — "A cobrar" = valor original; juros só num campo manual ("acordados com o cliente"); valor acima pergunta "juros/multa acordados" × "erro de digitação" (sem timer). Avisos num formato só (`Aviso`). Isso encerra a questão do teto de juros | Alta | Médio |
| 61 | **Conferência de recebimentos mais fácil de usar** — etapa A (só front, 2026-11-13): cobrador em chips no topo (contador vermelho de pendências), busca por nome/CPF, cards de grupo que filtram a lista (Precisa conferir / App maior (provável juros) / Confere / Todos; padrão "Precisa conferir"), situações do grupo em sub-chips, lista única de clientes com coluna Cobrador quando "Todos", 100 por vez. Agrupamento em `filters/conferenciaRecebimentos.ts` (`CONFERENCIA_GRUPO`), mesma regra de pendência de antes. Testado no localhost. Paginação 50 por página e Imprimir/Exportar TXT/Excel no formato do Caixa (`conferenciaRelatorio.ts`, saem com o recorte da tela: resumo por cobrador + clientes) — impressão e arquivos não testados no navegador. Etapa B: clicar no cliente abre, lado a lado, as parcelas baixadas na base (data, venda/título, vencimento) × lançamentos do app (data, forma/acordo, cobrador, estorno) do mês + "Abrir ficha do cliente" (`ConferenciaDetalhe.tsx`, leitura direta — documento tem grafia única nas 3 tabelas, sem migration); o que não soma na linha aparece esmaecido. Testado no localhost. Detalhe mostra também "Fora deste mês" (baixas e lançamentos até 45 dias antes/depois, sem somar) — explica diferença que é só data. Conferido no Ciclone (2026-11-13): as baixas de nov com vencimento > 60 dias (R$ 29,2 mil) **não são renegociação** — dinheiro (R$ 24,3 mil, 44 títulos de uma renegociação de 2024), cheque, Pix e 1 **PERCAS** (forma 99); grupo "provável renegociação" descartado. Formas não-dinheiro seguem nas perguntas 6–10 ao financeiro (PERCAS em 2026: R$ 28,7 mil contando como recebido). Limpeza da lista (2026-11-13): situações novas **"Diferença só de data"** (mês diverge, mas base e app batem na janela de ±45 dias — RPC ganha `base_janela`/`app_janela`, migration `20261113000009`, linhas e valores do mês conferidos idênticos aos da função anterior nas duas visões) e **"Pago direto (sem cobrador)"** (baixa sem registro de cliente fora de qualquer carteira), cada uma com seu card, fora de "Precisa conferir". Novembro, visão Todos: 421 → 139 (280 pago direto, 3 só data); Só carteira: 142 (7 só data). Migration `0009` aplicada 13/11 (`check:db` OK; função em produção devolve as mesmas 582/308 linhas e totais; `anon` sem EXECUTE). Publicado e conferido pelo usuário no site (139 em "Precisa conferir"). Etapa D (marcar conferido): tabela `conferencia_marcacoes` (migration `20261113000005`, **sem db push** — depois rodar `npm run check:db`), só INSERT, RLS só gestor; vale a última marcação do cliente no mês; guarda base/app/visão — se entrar baixa ou registro novo depois, a linha volta como "Mudou depois de conferido". Observação obrigatória para conferir com diferença (> R$ 1) ou reabrir (CHECK na tabela + tela). Card "Já conferidos", selo na linha, histórico e botão no detalhe, coluna no relatório. Testado no localhost só até o aviso de tabela inexistente; falta testar a marcação de verdade depois do push | Média | Pequeno |
| 62 | **Correção de pagamento refeita** (2026-11-13). Revisão do "Editar pagamentos" antigo: gestor pedia token a si mesmo; token só conferido na tela (qualquer token aprovado servia para qualquer cliente, nunca marcado como usado); para o cobrador nunca funcionou (`registrar_ajuste_recebimento` já era só gestor); regravava `valor_recebido`/status/`data_de_recebimento` = hoje em `BANCO_DADOS` redistribuindo a partir da parcela 1 (o sync do Ciclone desfaz 3x/dia e o ajuste em `sale_payments` ficava contraditório); gravação em etapas; `alert`/`confirm`. Novo: **gestor** → "Corrigir pagamento" na Ficha (`CorrigirPagamentoModal`): escolhe o pagamento do app, estorna total/parte com motivo; RPC `estornar_pagamento` (migration `20261113000006`, só gestor) grava o estorno como registro novo e desfaz nas parcelas só o que aquele pagamento aplicou (`recebimentos_historico`, origem nova `estorno`), sem travar a parcela — ERP/lojas continuam valendo por cima. **Cobrador** → "Pedir correção de pagamento" (só pagamento que ele registrou; RLS) → tabela `pedidos_correcao_pagamento` + RPC `decidir_pedido_correcao` (migration `20261113000007`); aba **Correções** do gestor (substitui Autorizações; não carrega mais as cobranças ao abrir) estorna ou recusa com resposta; a resposta aparece na Ficha. Removidos token, `AuthorizationManager`, `authorizationHistoryService`, `GeneralPaymentEditModal` (tabela `authorization_history` fica como histórico). **Migrations 0006 e 0007 sem db push** (depois `npm run check:db`); testado no localhost só até a tela (aba Correções e menu da Ficha), sem estorno/pedido real. Estorno **total** desfaz também o desconto que o pagamento aplicou (histórico) e grava `discount_amount` negativo; parcial mantém o desconto (decisão do usuário). Travamento no sync corrigido (`ce0f259`): o sync do Ciclone regravava as ~36 mil parcelas a cada rodada (um evento realtime por linha em cada tela) e o app logava cada payload; agora o sync compara com o app e grava só o que mudou (teste só leitura após o sync das 17h: 0 de 35.909) e o app conta a rajada e agrupa as releituras de pagamentos. Rodado à mão em 13/11 20:44 (usuário): `BANCO_DADOS: 0 de 35909 linhas mudaram`, 0 gravadas, exit 0 (antes: 35.909 regravadas a cada rodada). **Migrations 0005–0007 aplicadas 13/11 (`check:db` OK, RLS/grants conferidos)**; simulação em transação desfeita (gestor/cobrador via `request.jwt.claims`): pedido do cobrador (RLS), cobrador não estorna, aprovação parcial 200 (desconto mantido), valor acima do disponível recusado, estorno total desfaz recebido + desconto e grava `discount_amount` negativo, histórico com origem `estorno`; marcação da conferência (CHECK de observação, cobrador sem acesso). Conferência de integridade (13/11): dos 39 pagamentos do app desde 09/11, 23 batem com o aplicado nas parcelas; 16 (22 parcelas) têm a gravação repetida no histórico em 12/11 13:36 (carga das 13:21 zerou as parcelas e a reaplicação marcou de novo com o pagamento) — parcelas corretas, mas o estorno somava em dobro e distribuía errado entre parcelas; migration `20261113000010` (estorno usa só a gravação original do pagamento) simulada certa, **sem db push**. Achado: o desconto que o app aplica na parcela é zerado pelas sincronizações (nenhum pagamento com desconto ainda na parcela). Migration `0008` (REVOKE UPDATE/DELETE nas 2 tabelas + mensagem em R$) aplicada 13/11, `check:db` OK, simulação refeita depois dela (decisão do pedido segue gravando). Publicado (push do usuário 13/11); marcar conferido + reabrir testado pelo usuário na tela (2 marcações gravadas, observação obrigatória com diferença). Falta: conferir no log do sync de 14/11 5h quantas linhas foram gravadas; estorno e pedido reais só quando houver caso | Alta | Médio |
| 63 | **Pendências anotadas para depois (2026-11-13)**: (a) primeiro estorno e primeiro pedido de correção reais (fluxo do item 62 só validado em simulação); (b) Conferência: os 122 clientes de carteira que pagaram sem registro no app (grosso dos 139 em "Precisa conferir" de nov) — olhar com cada cobrador; (c) sync do Ciclone conta como recebido formas que não são dinheiro (PERCAS R$ 28,7 mil em 2026, devolução, taxas, crédito em carteira) — depende das perguntas 6–10 ao financeiro; (observação, não pendência: o desconto que o app grava na parcela é substituído pela versão da loja/ERP no sync; conferido 13/11 — 10 pagamentos, 12 parcelas, R$ 992,50 de desconto, todas quitadas na versão da loja, nenhuma reaberta. Só seria problema se a loja baixasse sem o desconto e a parcela voltasse a ficar em aberto) | Média | — |
| 64 | **Juros entram no recebido do cobrador** (2026-11-16). Caso real: cobrador lançou certo (parcela + juros no campo próprio), mas Desempenho/Caixa mostravam só a parcela — `juros_amount` (item 36) era gravado e nunca lido. Agora `SalePayment.jurosAmount` é carregado e todo total de recebido usa `valorRecebidoTotal` (`filters/sales`): Caixa Diário (total, linha, Excel com coluna Juros, TXT, impressão — "inclui R$ X de juros"; pendente da linha segue só com o principal), Painel do cobrador (dia/semana/mês), Meu desempenho, Resumo por Cobrador, meta do mês da equipe, gráfico de desempenho, desempenho no modal de metas, média sugerida de meta e aviso "recebidos hoje". Estorno grava juros 0 (CHECK não aceita negativo): na leitura `jurosDosEstornos` dá ao estorno juros negativos proporcionais ao valor estornado (total zera). Fica de fora: Conferência de recebimentos (compara com a baixa do Ciclone, que só tem principal) e telas de correção/estorno (operam no principal). Sync do Ciclone não toca `sale_payments`. **Em aberto:** os 93 pagamentos importados do Cedrus têm R$ 2.307,79 em `juros_amount` (mora); se o `Vl. Pago` do Cedrus já incluía a mora, esses contam em dobro — conferir no relatório do Cedrus. Só front, sem migration. Falta teste na tela | Alta | Pequeno |
| 65 | **Egress do Supabase: BANCO_DADOS fora do tempo real** (2026-11-16). Aviso do Supabase: organização passou da cota do plano Free (egress > 5,5 GB), Fair Use a partir de 15/12/2026. Diagnóstico (só leitura): o app escutava `BANCO_DADOS` em tempo real; cada rotina (Ciclone 3x/dia, SSÓtica, carteira 7h) altera milhares de linhas, o Realtime mandava cada linha para cada aba aberta (10 inscrições no momento) e cada aba baixava a carteira inteira de novo (`select *`, páginas de 1000). Depois de um pagamento a carteira era baixada 2x (refreshData + realtime 8 s depois). Rotinas regravam linha sem mudança (~1,1 mi UPDATEs em 165 mil linhas; `ciclone_titulo_map` 1,1 mi em 36 mil; `saldo_por_documento_tbl` 768 mil em 17 mil). **Feito:** front não escuta mais `BANCO_DADOS` (`sale_payments` segue); ações do próprio usuário já recarregam; o que outros mudaram entra ao voltar para a aba com carga > 30 min (`COLLECTIONS_STALE_MS`, visibilitychange) ou no F5. Migration `20261116000002` tira a tabela da publicação `supabase_realtime` (corta as abas na versão antiga) — **sem db push**. **Próximas medidas (não feitas):** rotinas só gravam o que mudou (`IS DISTINCT FROM`); colunas explícitas em vez de `select *` nas cargas grandes; carga incremental por `updated_at`; avaliar plano Pro. Falta: conferir no Usage Dashboard se o egress era Realtime ou API. **16/11, depois:** Usage mostrou realtime baixo (294 mil msgs) → o grosso era API. Medido: carga do gestor (`banco_dados_clientes_ativos`, 71 mil linhas) ≈ 59 MB de JSON, `BANCO_DADOS` inteiro ≈ 133 MB. Colunas explícitas **descartado** (as 3 fontes têm 38 colunas e `mapRowFields` usa as 38). Sync Ciclone: upsert de `ciclone_titulo_map` com `select=fncrt_uuid,id_parcela` (2d8380b). `refreshData`/`refreshCollections` só recarregam a carteira se ela já foi pedida (`collectionsRequestedRef`) — antes, gestor que nunca abriu a carteira baixava ~59 MB a cada pagamento, atribuição, usuário editado ou ação de visita. Agenda (VisitScheduler): agendar e mudar status de visita não chamam mais `refreshData` (só gravam `scheduled_visits`, já atualizada no estado local; liberação de carteira já atualiza a carteira local) — mantidos: conclusão que libera cliente e fechar a ficha (a ficha pode registrar pagamento/acordo; analisar à parte). Fechar a ficha na agenda só recarrega se houve acordo (criado, ou detalhe aberto — é onde se cancela): `ClientDetailModal` passa `onClose(acordoMexeu)`; Atender, pagamento e estorno já se atualizam sozinhos; `registrar_pagamento_acordo` não mexe em `BANCO_DADOS` (conferido). Pagamento recarrega uma vez só: `processSalePayment(…, recarregar = true)`; o Receber pagamento grava todas as vendas com `false` e chama `refreshData` uma vez no `finally` (também se uma venda do meio falhar; offline não recarrega); `handleGeneralPaymentSuccess` da ficha não recarrega mais (antes: 1 recarga por venda + 1 na ficha). Próximos candidatos: cache no aparelho + incremental (precisa `updated_at`) | Alta | Pequeno |
| 66 | **Atribuir pagamento ao cobrador** (2026-11-16). Caso: cobrador tratou o cliente, o cliente pagou depois na loja/banco (baixa do ERP) e não avisou. Antes o gestor "retirava" o pagamento e o cobrador lançava de novo: título reabria, caixa do cobrador mostrava dinheiro que não passou por ele, data podia cair errada. Agora: cobrador pede pela Ficha (Mais ações → "Cliente pagou na loja"), gestor aprova/recusa por lote; crédito em tabela própria `atribuicoes_pagamento` (não em `sale_payments`: `process_payment` mexeria no título, `cancelados_ssotica.py` deixaria de cancelar, `cobrador_teve_acao_recente` seguraria a carteira, `fila_item_finalizado` fecharia o item). Decisões do usuário: conta no desempenho **e na meta**; no caixa aparece em linha separada "Pago na loja (atribuído)", fora do repasse; vale só **contato efetivo** (regra de `EFFECTIVE_ATTEMPT_RESULTS` sem "diz que já pagou"/"venda cancelada") nos 30 dias até o pagamento, inclusive o próprio dia; pedido até 30 dias depois do pagamento; parcela fora de acordo, sem lançamento do app, não cancelada/renegociada; uma parcela em um pedido aberto/aprovado só. Etapa 1 (migration `20261116000003` + modal `AtribuirPagamentoModal`) aplicada 16/11 (`check:db` OK; listagem testada como o José, só leitura). Etapa 2 (16/11, migration `20261116000004` **sem db push**): regras únicas `atribuicao_contato_conta`/`atribuicao_bloqueio_parcela` (usadas pela tela do cobrador, pelo painel e pela aprovação — aprovação agora barra pagamento lançado no app depois do pedido), índice parcial do histórico (consulta 33 s → ~2 s), RPC `atribuicoes_painel_gestor` e tela "Pagos na loja" na aba Correções (`AbaPedidosGestor`/`PedidosAtribuicao`): pedidos em análise com as conversas de todos os cobradores (alerta se outro também conversou), elegíveis sem pedido por cobrador (só consulta — decisão do usuário: nada automático) e decididos. Etapa 3 (2026-11-17, caso real da Jucelia — ver item 81 e a correção da venda renegociada): `atribuicoes_pagamento` aprovadas somam no **Caixa Diário** (nova forma "Pago na loja (atribuído)", própria linha/cor, entra no total e no card do cobrador) e em **Meu desempenho** (mesmo padrão de `acordo_pagamentos`, por `solicitado_por_id`); só front, sem migration. **Faltou** (não entrou nesta etapa, escopo pedido foi só Caixa+Meu desempenho): Resumo por Cobrador, metas, e o `LEAST(valor_aprovado, valor_recebido atual)` + sumir se o ERP desfizer a baixa — hoje soma `valor_aprovado` direto, sem reconferir o ERP. Falta: 4) Conferência + linha do tempo + avisos. Volume visto na simulação (16/11): José (Cobrança Interna) teria 140 parcelas / ~R$ 109 mil elegíveis em 30 dias. | Alta | Médio, em 4 etapas |
| 67 | **Multa e juros do Ciclone para o cobrador** (2026-11-16). Títulos do Ciclone apareciam só com o valor original: o sync grava só os percentuais (`multa`, `juros_por_dia`) e nada no app calculava. Regra conferida nas baixas de 2026 (`fn_crtitulobaixado`) e na coluna "Prev. Baixa" do Ciclone (saldo 849,93, 8 dias → 883,93): multa = saldo × % (uma vez) + juros simples = saldo × %/dia × dias corridos, cada parte em centavos. Na prática o Ciclone cobra ~88% da regra em 4–15 dias (dias contados pela baixa), quase nada em 1–3 dias (compensação de boleto) e ~29% em 61+ dias (negociado). Feito: `src/filters/encargos.ts` (fonte única; só título `nome_da_loja = Focco Brasil`, sem acordo ativo; juros/dia > 1% = "conferir no Ciclone" — 1 título com multa/juros trocados no ERP) — valor de referência calculado na hora, **não grava e não muda saldo/carteira/desempenho**. Telas: selo âmbar "+ R$ X multa e juros · Hoje: R$ Y" na Fila/Carteira; na Ficha selo no cabeçalho, aviso "Este cliente tem multa e juros" com a conta e encargo por parcela; WhatsApp manda vencido + multa e juros separados; Receber pagamento avisa o total de hoje das parcelas marcadas e tem botão "Usar multa e juros do Ciclone" (juro continua informado pelo cobrador, item 60). Decisões do usuário: regra cheia sem teto. Testado só a função (tsx, 10 casos + cliente); falta ver nas telas. Ajustes do mesmo dia (com o usuário vendo a tela): Fila com o total de hoje em destaque + linha "vencido + juros"; Ficha com uma linha só "Cobrar hoje R$ X — vencido há N dias + multa + juros" (o selo Vencido some quando há encargo); Receber pagamento: "A cobrar hoje" com os atalhos "Recebi R$ X com multa e juros" (preenche valor + juros) e "Recebi só R$ Y", aviso "acima do esperado" reconhece quando a diferença é a multa e os juros do Ciclone ("Confirmar multa e juros"), caixa âmbar duplicada removida, parcela como "Título N · Parcela X de N". Multa/juros do Ciclone não cobrados (todos ou parte — ex.: R$ 300,50 com encargo, acordado R$ 300) exigem justificativa (decisão do usuário: só com autorização do gestor): aviso já na etapa 1, caixa "R$ X de R$ Y de multa e juros" → "Multa e juros com desconto", observação preenchida "Multa e juros do Ciclone não cobrados (R$ Z). Motivo:" que só passa com o motivo escrito; cobrados pela regra preenche "Multa e juros do Ciclone até hoje (R$ X)." — fica no histórico do pagamento, sem mudar o banco. Depois: multa/juros no Receber pagamento calculados até a **data do pagamento** (pagamento retroativo de até 30 dias somava dias a mais e pedia justificativa falsa); "Quando pagou?" aparece já na etapa 1 quando há encargo (mesmo campo da etapa 2), "A cobrar em dd/mm". Observações da revisão final em aberto: pagamento do app que o sync do Ciclone reabre (aparece "Cobrar hoje" de novo — medir), dispensas de juros sem relatório para o gestor, juros recebidos fora da Conferência. **Avaliar depois:** multa/juros da SSÓtica. | Alta | Pequeno/médio |
| 68 | **Ficha: achar a venda em atraso** (2026-11-16). Cliente com várias vendas (uma com parcela atrasada, outra só a vencer) mostrava os cartões iguais ("Parcial · Falta R$ …"); não dava para saber onde estava o atraso. Agora cada cartão de venda tem selo vermelho "Em atraso R$ X · N parcelas · D dias · + multa/juros" e selo cinza "A vencer R$ Y · próxima dd/mm", borda vermelha (esquerda grossa) na venda atrasada, vendas atrasadas já abertas ao abrir a ficha e parcela atrasada com fundo vermelho claro. Com acordo ativo nada disso aparece (o atraso segue o acordo). Depois (mesmo dia): cartão com o nome do sistema de origem — Ciclone "Título 2603034422" (o número do título É o da "venda": 0 de 35.615 diferentes), SSÓtica "Venda 4237" — com botão de copiar; selo "Parcial" sai quando há selos Em atraso/A vencer; parcela "Parcela 6 de 6"; os ~290 títulos de texto do Ciclone sem número (PEDIDO7176/6, ACORDO…, JUROS), antes agrupados como "Venda Renegociada", viram "Outros títulos do Ciclone" e cada parcela mostra o seu título (`tituloDaParcela` em `filters/sales.ts`). Só front; falta ver na tela. | Média | Pequeno |
| 69 | **"Quitar tudo com desconto" só para gestor e cobrador externo** (2026-11-16). Antes qualquer perfil dava qualquer desconto (até 99,99%, inclusive sobre parcelas a vencer), o banco aceitava tudo e o "o gestor é avisado" era falso (o aviso ficava no navegador do cobrador; o gestor só vê no sino o desconto das últimas 24h). Dados: 157 descontos de cobradores externos, R$ 21,7 mil, média 37%, 34 maiores que o valor pago (Zidane média 59%). Decisão do usuário: externo continua podendo (negocia na rua); interno/terceirizado/jurídico não — o gestor registra pela ficha em nome deles (item 41). Feito: `podeDarDescontoNaQuitacao` em `config/profiles.ts`, opção escondida + orientação "só o gestor pode dar" para carteira, texto do aviso corrigido; trava no banco em `process_payment` (migration `20261116000005`, aplicada 16/11, `check:db` OK; diff com a versão anterior = só a trava). Fica para decidir: limite para o externo; desconto sobre parcelas a vencer; `sale_payments.discount_amount` é `real` (dinheiro em ponto flutuante). O acordo tem trava própria (desconto máximo da configuração do gestor). | Alta | Pequeno |
| 70 | **Receber pagamento, modais e Histórico — ajustes de uso** (2026-11-16, com o usuário vendo a tela). Receber pagamento: data do pagamento num lugar só (etapa 1, "Pago em" no topo da esquerda; multa/juros calculados até ela), juros "dos quais" ao lado do valor recebido, atalhos somem quando o valor já está certo, forma **Boleto**, observação com a altura da coluna e texto automático que acompanha a situação, pagamento parcial explica os juros que saem do valor, **trava "Conferi os valores" em todo pagamento** (decisão do usuário; âmbar com os motivos de risco — desconto, multa/juros não cobrados, quita tudo, valor ≥ R$ 2.000 — e neutra sem risco; Enter também respeita). Fundo de modal único `bg-black/50` sem desfoque nos 42 modais (desempenho no celular). Histórico da ficha: cache em memória de 5 min (`utils/cacheHistoricoCliente.ts`), descartado em toda tela que grava algo do cliente (Atender, pagamento, acordo, parcela/cancelamento de acordo, cancelar contato, correção/estorno, pagou na loja, decisões do gestor) + "Atualizado há X min · Atualizar" (menos egress, item 65). Testado: funções (tsx); telas vistas pelo usuário em parte. | Média | Pequeno |
| 71 | **Desconto nas parcelas marcadas + pedido de desconto ao gestor** (2026-11-16). Caso: cliente pagou R$ 224 pelas 2 parcelas mais atrasadas (R$ 120 de uma venda + R$ 110 de outra), gestor autorizou R$ 6 de desconto; o "Quitar tudo com desconto" jogava o desconto na dívida inteira (saldo total − valor). **Etapa 1 (feita, só front):** no Receber pagamento, pagamento parcial das parcelas marcadas oferece "Dar R$ X de desconto e quitar as parcelas marcadas" (só gestor/externo, item 69; sem juros informado); o desconto vai por venda junto do pagamento (`appliedDiscount`) e o `process_payment` aplica desconto+pagamento nas abertas da venda em ordem de vencimento; resumo, conferência e trava "Conferi" mostram o desconto. Tela reorganizada (`49b0cbc`): valor menor que o devido mostra UMA pergunta "O que fazer com a diferença?" — fica devendo (padrão) / desconto nas marcadas / quitar a dívida inteira, com R$ e %. **Etapa 2 (publicada até `7454745`; migration `20261116000006_pedido_desconto` aplicada 16/11 — 1ª tentativa falhou em `round(real)` porque `sale_payments.discount_amount` é `real`, corrigido com `::numeric`; `check:db` OK; tipos manuais conferidos contra o `gen types`; pedido dentro da própria opção, sem bloco de botões — `d0a3f4c`; falta teste ponta a ponta na tela):** tabela `pedidos_desconto` (retrato: tipo parcelas/tudo, parcelas, devido, pago, desconto pedido, motivo; decisão única do gestor com `desconto_aprovado` e `valido_ate` = hoje+3), RPCs `pedir_desconto` (confere o devido no banco), `decidir_pedido_desconto` (gestor, pode aprovar outro valor), `pedidos_desconto_do_cliente` (com `desconto_usado`); `sale_payments.pedido_desconto_id`; `process_payment` (corpo de produção) aceita desconto de interno/terceirizado/jurídico só com autorização aprovada, válida, do próprio cobrador e com saldo (aprovado − soma dos descontos ligados), trava `pg_advisory_xact_lock` por cliente. Front: Receber pagamento mostra situação do pedido e "Pedir R$ X ao gestor" com motivo; libera as opções até o autorizado; aba Correções → **Descontos** (`PedidosDesconto.tsx`). Estorno não devolve a autorização. Sino de notificações: não (nenhum pedido usa o sino ainda) | Alta | Médio |
| 72 | **Metas com faixas de comissão** (2026-11-16). Antes: uma meta de valor por pessoa/mês, sem comissão; modal com sanfonas, sugestões e 2 checkboxes que não faziam nada. Agora: modal único (mês, faixas, meta de atendimentos opcional recolhida) e tabela `comissao_faixas` (migration `20261116000007`): várias faixas por pessoa/mês, gravadas só pela RPC `definir_metas_mes` (editar = substitui o conjunto vigente, o antigo fica com `substituida_em`). Decisões do usuário: vale a **maior faixa atingida** (não progressiva); abaixo da 1ª não há comissão; forma por pessoa/mês: **% sobre todo o recebido** (José 90/110/130 mil → 0,889/1,3/1,5%; Monalisa 20/25/30 mil → 2/2,3/2,5%; Francisco 12 mil → 10%) ou **valor fixo da faixa** (Aline e Aline Freitas 4/5/6 mil → R$ 100/200/300 — fixo não vira %: com 4% em 5 mil, 5.900 daria R$ 236 em vez de R$ 200); faixa maior não paga menos que a anterior; **gestor** tem faixas próprias sobre o recebido da **equipe vinculada** (chip "Meta" agora aparece na linha do gestor em Usuários); **mês encerrado trava** (RPC + trigger em `monthly_goals`). `monthly_goals.payments_goal` = meta da 1ª faixa (telas atuais seguem lendo ela). Metas já existentes do mês viraram 1 faixa com 0% (gestor completa). **Vigência** (decisão do usuário, mesmo dia): a meta gravada num mês vale dali em diante até a próxima alteração (linha de `monthly_goals` no mês M = "a partir de M"; sem faixas e payments_goal 0 = "sem meta a partir de M"); só a partir de 2026-11 (`INICIO_METAS_VIGENTES`), metas antigas seguem isoladas por mês. Regra única `metaDoMes` em `filters/metas.ts`, usada no painel do cobrador, meta da equipe, Usuários, histórico do modal de desempenho e gráfico de desempenho (este somava `g.month + "-01"` e nunca casava a meta — corrigido junto). Modal mostra de que mês a meta veio. Migration `0007` aplicada 16/11. Regra de cálculo única em `filters/comissao.ts`. Falta: 1) db push + cadastrar as faixas reais e conferir na tela; 2) mostrar comissão (Meu desempenho, Resumo por Cobrador, meta da equipe) — antes, unificar a **base do recebido**: o painel do cobrador soma `acordo_pagamentos`, a meta da equipe não, e os "pagos na loja" (item 66) ainda não entram. | Alta | Médio, em etapas |
| 73 | **Reunião de cobrança — bloco menu e nomes** (2026-11-16). Anotações da reunião organizadas na planilha `Documents/Anotacoes_reuniao_cobranca.xlsx` (fora do repo; coluna "Decisão final" é o que vale, status atualizado a cada etapa). Feito em 5 etapas, todas testadas no localhost, **sem push**: (1) `ac3fbe3` Cobranças → **Caixa**, Lojas → **Desempenho Loja**; (2) `469282e` tela **Desempenho / Ranking de Performance apagada** (`EnhancedPerformanceChart`), incluindo a tabela Carteira vs Fichas/Venda que confundia — o Resumo por Cobrador ganhou "Meta de <mês>" por cobrador (mesma base da meta da equipe) e o botão **Histórico** (`CollectorPerformanceModal` sem a aba Resumo; Pendências = carteira inteira); (3) `772916b` página **Cobradores** (id `collectors-summary`) com abas Resumo / Acompanhamento de Visitas / Conferência — "Agendar contatos" para carteira e "Agendar visitas" (VisitScheduler) para o externo; (4) `247b72e` página **Atribuição** (id `clients`) com abas Manual / Automática-Alcance (a Automática não dispara a carga completa); (5) `36f388c` **Configurações Gerais** (id `users`) com abas Usuários / Acordos / Upload. Abas salvas antigas são redirecionadas em `App.tsx`. Junto: `59c1464` `.fixed.inset-0 { margin: 0 !important }` no `index.css` (dentro de `space-y-*` o fundo de modal descia 16px). Depois, no mesmo dia (tudo publicado até c9fef32): Atribuição com cards Clientes e Em aberto no formato "valor | %", sem "Novos Clientes" (pedido do gestor), Com/Sem cobrador filtram (item 17); Desempenho Loja com filtro por loja, sem cidade/cobrador (27/29/30) e **inadimplência** no lugar de Conversão e % Recebido (19–21) — regra única em `filters/inadimplencia.ts`, padrão de mercado decidido pelo usuário: do esperado, quanto não foi pago, atraso > 30 dias, vencimentos dos últimos 12 meses (seletor "Tudo"; filtro de vencimento prevalece), 18,8% em 16/11 batido contra SQL; PERCAS ainda conta como pago (pergunta 7 ao financeiro). Card "Carteira automática" no Resumo (7/18/35). Pagos na loja (38): migration `20261116000008` (CTE MATERIALIZED, 9,2 s → 0,36 s, aplicada, check:db OK) + 3 cards. `utils/cacheTela.ts`: Resumo não recarrega ao voltar. `SummaryCard` ganhou `selecionado`. Faltam (precisam de proposta): Previsto (15/16), relatório por mês de vencimento congelado (22/23), safra (26), fim de semana na previsão (24), filtros por emissão/pagamento (25), vendedor (28), faixa por data → dias (34). Resumo para o gestor: https://claude.ai/artifact/P57RFpUKKZ8ddGxu3Eypxz | Alta | Médio, em etapas |
| 74 | **Desempenho Loja sem redundância** (2026-11-16, pedido do usuário após análise). Dados que guiaram (16/11): as 11 lojas atendem várias cidades e 10 têm mais de um cobrador; o "Operador" único (cobrador com mais títulos) estava errado. Topo: um só "sem cobrador", Carteira sem Títulos, Financeiro mostra Em aberto = vencido + a vencer (antes o vencido sumia), "Pago" da inadimplência virou "Pago do esperado" (não é o Recebido). Card da loja: inadimplência uma vez (etiqueta; a barra só mostra não pago/esperado), todos os cobradores, cidade principal +N, Em aberto com o vencido dentro + Recebido; saíram Atrasado como card, Ticket Médio e o selo "Formal" (sempre falso). Modal: blocos Inadimplência (no recorte) × Carteira hoje, lista **Quem deve** (só com saldo, por vencido, dias de atraso, cobrador; chips de cobrador filtram) que abre a **Ficha** (modal da loja minimizado); saíram as 9 caixas, visão Cidades, tabela de vendas, "Renegociação" para título sem venda e "Concluir Análise". Modal lê de `storeStats` pelo nome (antes ficava com a foto do clique). `clientsWithPending` contava fichas — agora clientes. Otimização: `criarCalculoAtraso()` (cache por data) em `utils/formatters` e opção `atrasoDias` em `inadimplenciaDe` — ~3 cálculos de atraso por título a cada filtro (~0,9 s em 150 mil, medido fora do navegador) caem para ~0,05 s. Testado no localhost (cards, modal, Ficha e volta). **Depois (mesmo dia, `composicaoCarteira`):** Financeiro e Inadimplência viraram um card só — o vencido do Financeiro era exatamente não pago + atraso até 30 dias da Inadimplência, e Recebido × Pago do esperado (25,93 × 25,72 mi) pareciam o mesmo número. Agora: % no topo com a frase de onde sai, e o Vendido dividido numa barra em Recebido, Desconto, A vencer, Atraso até 30 dias, Inadimplente (12 meses — exatamente o não pago do %) e Inadimplente mais antigo; soma fecha no centavo (R$ 31.913.222,51 em 16/11). Regra em `filters/inadimplencia.ts` (`composicaoCarteira`, por parcela), usada também nos cards das lojas (valores iguais aos de antes). Legenda sem %, para não competir com o % da inadimplência. % com vírgula (`formatarInadimplencia`; outras telas ainda usam `toFixed`). **Ajuste final (usuário: gestor leigo; quadradinhos testados e recusados):** nomes e forma iguais aos do card da loja — frase "R$ 1,1 mi não pago de R$ 6 mi esperado" + linha do recorte; legenda Recebido · Desconto | Em aberto (a vencer, vencido). "Em atraso até 30 dias" saiu do topo e do modal ("só atrapalha"); continua só no CSV/regra. **Card da loja (17/11):** Em aberto dividido em a vencer / vencido e Recebido com desconto (cores da barra do topo); nas duas caixas, clientes · vendas · títulos (por parcela: com saldo × com algum recebido; um cliente pode estar nas duas). Linha da barra só "Inadimplência" (valores "não pago de esperado" na dica e no modal — confundiam com o vencido). Sem push. | Média | Médio |
| 75 | **Boleto pago fora de ordem** (2026-11-17). Cliente paga por engano o boleto de 17/12 com o de 17/11 aberto; o app marcava sempre as mais antigas e o process_payment abatia da mais antiga (diferente do boleto pago e do que o Ciclone baixa). O cobrador precisa lançar no nome dele (esperar o Ciclone tira o desempenho). Decisões do usuário: todos os perfis podem; só alerta na tela (sem aviso ao gestor), com espera antes de seguir. Feito: migration `20261117000001` (`p_parcelas` opcional: abate só as parcelas indicadas, valida cliente/venda/aberta/fora de acordo e valor ≤ saldo; corpo de produção de 17/11); Receber pagamento com link "O cliente pagou um boleto fora de ordem?" → alerta vermelho com 10 s → escolhe UMA parcela (valor preenchido, sem desconto) → alerta de quantas antigas ficam abertas, repetido na conferência; observação gravada "Boleto pago fora de ordem (...)"; fila offline leva `parcelas`. Testado na tela até a conferência, sem confirmar. **Falta db push da 0001 antes do push do front** (sem ela o RPC com `p_parcelas` falha) + pagamento real. | Alta | Médio |
| 76 | **Conferência × Pagos na loja; Correções no mesmo formato** (2026-11-17). Usuário: só a lista "Elegíveis sem pedido" repetia a Conferência; autorizações continuam em Correções; aprovação conta como conferido. Feito: migration `20261117000002` (RPC `conferencia_conversas(p_inicio, p_fim)`, só gestor: por parcela baixada no mês, conversa do cobrador nos 30 dias antes + pedido + "ainda pode pedir"); Conferência mostra "conversou com X em dd/mm (resultado)", filtro "Com conversa de cobrador", "Pedido em análise" (atalho para Correções > Pagos na loja) e soma o pago na loja aprovado ao app (card e linha: "R$ X pago na loja"); detalhe com conversa/pedido por parcela e linha "Pago na loja (aprovado)" no lado do app. Saiu "Elegíveis sem pedido". Correções de pagamento e Descontos no formato de Pagos na loja (cards Em análise/Decididos que trocam a lista, "Fulano pediu em", motivo entre aspas, botões teal). **Falta db push da 0002** (sem ela a Conferência fica como antes, sem erro) + ver na tela com dados. **Melhorias (17/11, mesmo dia):** linha conferida que passou a conferir (ex.: pago na loja aprovado depois) não mostra mais "mudou"; aviso ao marcar quando o cobrador ainda pode pedir; "Estornados" com o valor do estorno gravado; aviso local de desconto do modal removido (a regra de notificações já avisa o gestor pelo banco); atalhos Conferência ⇄ Correções (selo "N pedidos para decidir" e botão "Conferência de recebimentos"). | Média | Médio |
| 77 | **Pago na loja: mostrar o motivo quando não pode pedir** (2026-11-17). Caso real: cliente da carteira pagou 2 parcelas na loja; contatos da cobradora no período = "não atendeu", "não encontrado", "cliente diz que já pagou" — nenhum conta (regra de 16/11) e a lista vinha vazia (parecia defeito). Regra mantida (vai para a reunião de 17/11: contar mais tipos de contato ou deixar o gestor atribuir direto). Feito: migration `20261117000003` (`parcelas_para_atribuicao`, corpo de produção: cobrador vê as parcelas pagas dos clientes da carteira dele ou com qualquer contato dele, e o motivo cita os contatos que não contam); modal abre a lista bloqueada com o motivo quando nada pode ser pedido. 0003 aplicada 17/11. **Proposta do usuário para a reunião:** manter a regra restrita como padrão + o gestor aprovar exceção (conversa que aconteceu mas não ficou registrada como efetiva), com motivo obrigatório. Números de 30 dias para a reunião: baixas sem registro R$ 383,9 mil; regra restrita R$ 142,3 mil (37%), + "diz que já pagou" R$ 188,2 mil (49%), qualquer tentativa R$ 231,0 mil (60%). Implementar só depois da reunião. | Média | Baixo |
| 78 | **Pago na loja: exceção do gestor** (2026-11-17, decisão do usuário). Regra restrita continua o padrão (cobrador pede com conversa efetiva; gestor aprova). Exceção: o gestor atribui direto quando a conversa aconteceu mas não ficou registrada como efetiva, com motivo obrigatório. Feito: migration `20261117000004` (`atribuicoes_pagamento.excecao`, `ultimo_contato_em` opcional só na exceção; RPCs `parcelas_para_excecao` e `atribuir_pagamento_excecao`, só gestor, mesmas travas do pedido e prazo de 30 dias; grava já aprovado, resposta "Exceção do gestor"); modal `AtribuirExcecaoModal` (escolhe o cobrador, sugere o dono da carteira; aviso de uso; motivo) aberto pela Ficha (Mais ações, gestor) e pelo detalhe da Conferência; selo "exceção do gestor" em Correções > Pagos na loja e "(atribuído pelo gestor)" na lista do cobrador. **Falta db push da 0004** + teste com gravação real. | Média | Médio |
| 79 | **Duas contas no mesmo navegador; inatividade** (2026-11-17, relato do usuário). A sessão do Supabase é uma por navegador (localStorage) e o perfil mostrado é por aba (sessionStorage): entrar como cobrador numa aba fazia a aba do gestor consultar **e gravar** como cobrador mostrando "Gestor". Feito (só front, `AuthContext`): cada aba guarda o id de Auth da sua conta e, quando outra conta entra no navegador, passa para ela com o aviso "A conta deste navegador mudou" (evento de Auth + conferência ao voltar para a aba; antes dizia "desconectada" e o F5 conectava na outra conta); aba parada no login entra sozinha quando alguém entra em outra aba; login com outra conta já conectada pergunta antes ("X está conectado… desconecta X em todas as abas deste navegador"), como o WhatsApp Web; sair e inatividade passam a `signOut({ scope: "local" })` (antes o padrão global derrubava a pessoa em todos os aparelhos, ex.: celular do cobrador); inatividade 3 h (antes 1 h) e compartilhada entre as abas pelo último uso no localStorage (antes uma aba esquecida desconectava o navegador). Testado: recarregar mantém a sessão do gestor. Aviso de troca testado pelo usuário em 17/11. | Alta | Baixo |
| 80 | **Relatório do Caixa no padrão do projeto** (2026-11-17). Fundo do modal sem desfoque; parcelas indexadas por documento (semestre travava a aba >90 s → ~0,3 s, mesmos totais: R$ 850.833,93). Redesenho: período sempre à vista (chips + "Escolher datas"), cobrador e loja; card próprio "Recebido no período" (total, pagamentos, cobradores, juros e descontos + divisão por forma de pagamento clicável, nomes em `config/formasPagamento.ts`); um `SummaryCard` por cobrador (clique filtra a lista); tabela "Pagamentos" com "Por página" 10/25/50/100, padrão 10 (`common/Pagination` ganhou a opção, outras telas iguais). Decisões do usuário: sem filtro de valor mínimo/máximo, sem card "Dívida de quem pagou", "Vendas" → "Pagamentos" também na impressão/TXT/Excel. Commits `dd517ca`, `b5f54b5`, `bf1df4a`, sem push. Mover o relatório para Cobradores: usuário disse "deixar assim por enquanto". Depois: comparação com o período anterior. **Falta teste do usuário** (não testados: impressão, TXT e Excel gerados, modo escuro, celular). | Média | Baixo |
| — | **Histórico: estorno sem rótulo** ("Origem desconhecida (estorno)" na linha do tempo). `LinhaDoTempoCliente.tsx` nunca tinha mapeamento para `origem = "estorno"` — todo estorno feito em "Corrigir pagamento" (item 62) cai no "desconhecido". Corrigido: ícone + "Estorno de pagamento" (2026-11-17). Achado ao corrigir o caso de uma cliente com venda renegociada na SSÓtica (ver abaixo); sem commit. | Baixa | Pequeno |
| — | **"Pago na loja": parcela sem venda não identificava nada** ("venda #—"). Parcela de renegociação da SSÓtica (sem `venda_n`/`numero_titulo`) não dava nenhuma pista do que era. `BANCO_DADOS.descricao` já guarda isso (ex. "Renegociação de Parcelas") — RPCs `parcelas_para_atribuicao`/`parcelas_para_excecao` passam a devolver (migration `20261117000006`, corpo de produção + coluna nova) e `AtribuirPagamentoModal`/`AtribuirExcecaoModal` mostram a descrição no lugar de "#—" (2026-11-17). Mesmo padrão existe em `PedidosAtribuicao.tsx` e `ConferenciaDetalhe.tsx` (não tocados). Sem push; falta `db push` da `20261117000006` + `npm run check:db`. | Baixa | Pequeno |
| 81 | **Mensagem enviada passa a contar como contato efetivo** (2026-11-17, decisão do gestor na reunião do dia — resolve a dúvida dos itens 77/78). Antes "mensagem enviada" (WhatsApp/SMS, já registrável no Atender desde sempre) ficava fora de `EFFECTIVE_ATTEMPT_RESULTS`/`atribuicao_contato_conta` — não contava na meta de atendimentos nem como "conversa efetiva" do item 66 (atribuir pagamento ao cobrador, exceção do item 78, conferência do item 76). Agora conta: `src/config/collectionAttempts.ts` (`message_sent` no set) e a função SQL única `atribuicao_contato_conta` (migration `20261117000005`, corpo copiado de produção, `check:db` pendente). Efeito automático pela fonte única: meta de atendimentos (`isEffectiveLabel`), "quem conversou" em `useAtendimentosPeriodo`, e todo o item 66 (pedido/painel/exceção/conferência) passam a aceitar — reduz bastante os casos que precisariam da exceção manual do item 78 (o exemplo real dos itens 77/78 tinha só "não atendeu"/"não encontrado"/"diz que já pagou", nenhum WhatsApp, então continua precisando da exceção). Decidido também: nenhum registro novo/automático no clique do WhatsApp (ficaria sem a etapa de agendamento do próximo contato) — a forma de registrar continua sendo o Atender de sempre. Falta: `db push` da `20261117000005` + `npm run check:db`. | Média | Pequeno |
| 82 | **Sync/importação desfaziam pagamento que o cobrador já tinha registrado no app** (achado 2026-11-18, caso real: cliente Ciclone 100116 OTICA SANTA LUZIA, parcela `100030823`). José registrou um PIX pelo app antes do Ciclone lançar a baixa; a rodada do sync das 17h (12 min depois) viu saldo aberto no ERP e sobrescreveu `valor_recebido`/`status` de volta pra "em aberto" sem aviso — o título reapareceu pra cobrar de novo. **Escopo real, bem maior que o caso isolado**: rastreando o padrão (pagamento do app seguido de reversão sem motivo explícito) em todo o histórico, achei **84 parcelas / 58 clientes atingidos desde 2026-10-06** — a maioria (72) se autocorrigiu quando a loja finalmente lançou a baixa real, mas **12 parcelas / 11 clientes continuavam erradas em produção hoje**, todas em lojas "Oticas Luana" (SSÓtica). Causa na SSÓtica: `importar_parcelas_ssotica` já tinha uma proteção "pago_no_app", mas só valia se o ÚLTIMO evento do histórico fosse `origem=app`/`acordo` — bastava a própria SSÓtica tocar a parcela sem mudar o valor (ex.: só reconhecer um desconto, caso real do id_parcela `48096318` em 17/11) pra "esquecer" o pagamento e desproteger a rodada seguinte (que reverteu de novo na própria manhã de 18/11, antes desta correção). Desempenho/Caixa dos cobradores não foi afetado em nenhum dos casos (vêm de `sale_payments`, nunca tocada pelo sync/importação) — só o título voltava a aparecer pendente. Corrigido 2026-11-18: (1) caso do 100116 e as 11 parcelas da SSÓtica remediados em produção (valor_recebido/status/data_de_recebimento restaurados a partir de `sale_payments`/do último evento legítimo antes da reversão; rastro novo em `recebimentos_historico`, nada sobrescrito sem registro) — ficou de fora de propósito a parcela `57500465` (Ana Denilsa Rodrigues da Silva): a loja já tinha reconciliado como R$50 recebido + R$50 de desconto = 100% do valor, então não é "dinheiro apagado", é uma composição diferente da que o app registrou — precisa de alguém que saiba o caso real, não dá pra decidir isso automaticamente; (2) `scripts/ciclone/sync_financeiro.py` ganhou `proteger_e_filtrar_alteradas` — uma rodada normal (status em_atraso/pendente/recebido) nunca mais baixa `valor_recebido` do que já está gravado, só aplica a versão do Ciclone quando iguala ou supera; cancelamento/agrupamento/renegociação (decisão explícita do ERP) continuam valendo sempre; todo título protegido é logado (nunca falha silenciosa); (3) migration `20261118000001` corrige `importar_parcelas_ssotica`: a proteção "pago_no_app" deixa de depender de qual foi o último evento do histórico, passa a valer sempre que a rodada reduziria o valor já gravado — testada só a sintaxe (criação sob nome temporário + drop), **sem `db push`**. Sem commit. Falta: `db push` da `20261118000001` + `npm run check:db`, confirmar numa rodada real do sync Ciclone e da SSÓtica (6h) que a proteção funciona sem efeito colateral, ver os clientes nas telas, e decidir o caso da Ana Denilsa (`57500465`) com quem conhece o cliente. | Alta | Médio |
| 83 | **Clientes reincidentes: limites de remarcação e tentativas sem retorno** (pedido do usuário 2026-11-18; todo perfil de cobrador — interno, terceirizado, jurídico, presencial —, gestor isento). Regras: (1) remarcação no máximo 60 dias depois do agendamento (ou de hoje, se o agendamento já passou — senão um agendamento vencido há mais de 60 dias nunca mais seria remarcável); (2) depois da 3ª remarcação **seguida do mesmo agendamento** (cadeia `rescheduled_from_id`, mesma definição de `countPriorReschedules`; a cadeia recomeça quando o agendamento é concluído), a próxima vira pedido ao gestor, que mantém o cliente (e a remarcação pedida é aplicada) ou manda para o SPC (`Aguardando Jurídico`, mesmo destino da contestação); (3) a partir de 5 tentativas sem retorno (não atendeu, ocupado, número errado, **mensagem sem resposta** — mensagem segue contando como atendimento nas métricas, item 81) desde o último retorno real (conversa, pagamento ou acordo), o Atender avisa a cada nova tentativa e o cobrador pode reportar ao gestor (mesma fila). Achado no caminho: `reagendar_visita` gravava `reschedule_count = 0` fixo na visita nova, então o contador nunca passava de 1 — corrigido (herda o acumulado) e backfill das visitas ativas pela cadeia real (39 com remarcação, 9 com 3+ em 18/11). Banco: migration `20261118000003` (tabela `casos_gestor` com RLS, `tentativas_sem_retorno`, `pedir_autorizacao_remarcacao`, `reportar_tentativas_gestor`, `decidir_caso_gestor`; `reagendar_visita` e `registrar_contato` com corpo de produção — no limite, o "não atendeu" registra a tentativa e manda a nova data ao gestor em vez de falhar inteiro). Front: `config/reincidencia.ts` (números, repetidos no SQL), `utils/casosGestor.ts`, Atender (data máx., prévia, pedido ao gestor no "Não fiz contato", aviso das 5+ tentativas), VisitScheduler (data máx., botão vira "Pedir autorização ao gestor"), aba Pedidos > **Reincidentes** (`CasosGestor.tsx`). Sem commit. Falta: `db push` da `20261118000003` + `npm run check:db`, teste na tela (cobrador no limite, aviso das 5 tentativas, decisão do gestor nos dois sentidos). Não coberto: agendamento NOVO (sem remarcação) longe no futuro não tem limite — a regra pedida é só para remarcação. | Alta | Grande |
| 84 | **Atender com 3 opções** (pedido do gestor 2026-11-18; prévia aprovada). As 9 opções de resultado viraram **Sem retorno** / **Com retorno** (com marcação opcional “Prometeu pagar” + data) / **Precisa de ação** (escolhe: já pagou, venda cancelada, contestou). O detalhe (telefone errado, caixa postal, mensagem sem resposta, recusa) vai na observação, com modelos de texto por opção. Cada opção cai num `result` existente (no_answer / contact_made / promise / claims_paid / sale_cancel_reported / disputed), então remarcação, item 83, meta, crédito do pago na loja e SPC não mudaram e o banco não mudou. O Atender não grava mais not_found, refusal nem message_sent (continuam válidos no histórico). **Decisões aceitas pelo gestor:** mensagem sem resposta deixa de contar como atendimento (revisa em parte o item 81); não atende / telefone errado / ocupado deixam de ser separados no relatório. Rótulo de no_answer passou de “Não atendeu” para “Sem retorno”. Próximo contato sugere WhatsApp quando o contato foi pelo WhatsApp. | Feito 2026-11-18, sem commit; falta teste na tela |
| 85 | **Pago na loja: filtro do cobrador e prazo dentro do mês** (2026-11-23, depois de revisão do fluxo do Atender). Achado: só 3 pedidos de cobrador × ~246 clientes (R$ 106 mil) que ele poderia pedir, porque pedir exigia abrir a Ficha de cada cliente; quase metade desses clientes já saiu da carteira (quitou ao pagar). Feito: chip **"Pagou na loja"** na Carteira completa do cobrador (`PagosNaLojaLista`), um cartão por cliente com valor/data, última conversa dele, prazo e "Pedir ao gestor" (abre o `AtribuirPagamentoModal` de sempre); some quando vazio; selo "Saiu da sua carteira" e "Em análise". RPC nova `pagos_na_loja_pediveis()` parte dos **contatos** do cobrador (conversa efetiva, mesma regra do pedido), não da carteira. **Decisões do usuário:** incluir quem saiu da carteira só se houve conversa dele; prazo do pedido do cobrador = mês do pagamento + até o **dia 5 do mês seguinte** (antes 30 dias corridos), para a lista não crescer — vale para tudo do cobrador (`parcelas_para_atribuicao`, `pedir_atribuicao_pagamento`, aviso "ainda pode pedir" da `conferencia_conversas`), função única `atribuicao_prazo_pedido`; exceção do gestor segue 30 dias; aprovação não confere prazo. Migration `20261123000001` (corpos de produção, só as linhas do prazo mudam); consulta da lista testada só como leitura (Jonathan 15 clientes, José 57, Monalisa 54; só pagamentos de novembro). Também no dia: modelos de mensagem do pago na loja (`config/mensagensAtribuicao`) e Linha do Tempo com "automático do sistema". Pendências da revisão (não feitas): gestor ler a observação da conversa em Correções; exceção gravada como normal quando houve conversa (12 de 28); atribuições na Linha do Tempo; "diz que já pagou" fora do pago na loja (120 parcelas / R$ 46,6 mil, decisão de negócio). | Feito 2026-11-23; migration `20261123000001` aplicada 23/11 (`check:db` OK); publicado 23/11; falta teste na tela |
| 86 | **Parcela de acordo no Caixa** (2026-11-23, caso real: parcela 2/2 de acordo recebida pelo José não aparecia no Caixa nem, até recarregar, no Meu desempenho). `registrar_pagamento_acordo` grava só em `acordo_pagamentos`; o Caixa (`DailyCashReport`) lia só `sale_payments` + atribuições. Feito: (1) `b9ce743` fechar o detalhe do acordo incrementa `versaoRegistros` (Meu desempenho/Recuperação do Mês releem); (2) `249d7ab` Caixa lê `acordo_pagamentos`. **Decisões do usuário:** forma própria "Acordo — <forma combinada>" (o app não grava a forma ao receber; entrada = Pix); parcela que a loja recebeu (espelho da SSÓtica, `notes` "SSÓtica:" sem autor) como "Acordo pago na loja"; soma por parcela × dia (correção que se anula no mesmo dia some; saldo negativo = Estorno); juros/multa na coluna de juros. Só front. | Publicado 23/11; falta conferir na tela (23/11 José R$ 924,53; 10/11 uma linha de R$ 500) e impressão/TXT/Excel |
| 87 | **Cliente em condição de cheque fica fora da carteira dos cobradores** (pedido 2026-11-23). Levantamento no Ciclone: não existe condição de pagamento "cheque" (a venda usa a 999 CONDICAO ESPECIAL, como ~80% dos títulos); o cheque só aparece no **tipo do título** (`fntti_codigo` 2 cheque em carteira, 3 custódia, 5 depósito — cheque em mãos; 4 devolvido volta à cobrança) e na **forma da baixa** (2 = CHEQUE). O sync trazia cheque em carteira como dívida comum (3 clientes, R$ 25,5 mil, vencidos de 2022 a mar/2026; dois na carteira de um cobrador só por isso). Cliente que paga com cheque pré-datado e cujo título ainda não tem baixa não tem nenhuma marca no Ciclone. **Decisões do usuário:** (A) cheque em mãos tira o cliente da carteira sozinho; (B) gestor marca "Paga em cheque" (motivo obrigatório) e o cliente sai **na hora**; painel só do gestor; cheque vencido há +30 dias vai para "Conferir com o financeiro"; sugestões (pagou em cheque nos últimos 24 meses) nunca marcam sozinhas. Banco (migration `20261123000002`): regra única `clientes_condicao_cheque`; `BANCO_DADOS.tipo_titulo_erp`, `clientes.ultima_baixa_cheque_erp`, `cheque_marcacoes` (só INSERT, RLS); portas fechadas no banco — `protege_atribuicao_banco_dados` recusa pôr cobrador (nem gestor; só usuário gestor pode ficar), parcela nova não herda, `plano_distribuicao_carteira` pula, agendamento novo de cobrador recusado; `retirar_clientes_cheque_da_carteira` (motivo `condicao_cheque`, cancela agendamentos de cobrador) roda ao marcar, no fim do sync e antes da rotina das 7h; RPCs `marcar_paga_em_cheque`, `condicao_cheque_cliente`, `painel_cheques`. Corpos alterados copiados de produção. Sync: traz `fntti_codigo` e a última baixa em cheque; segue sem as colunas novas se a migration não estiver aplicada (dry-run OK). Front: Pedidos > **Cheques** (`PainelCheques`), selo + marcar/desmarcar na Ficha (`SeloChequeFicha`). Financeiro confirmou (23/11) que a baixa em cheque de R$ 10.082 foi lançada no cliente errado; corrigem no Ciclone em 24/11. Achado no caminho: a proteção do item 82 seguraria esse estorno (o recebido tinha vindo do próprio ERP, origem `erp_ou_manual`) e o cliente ficaria com R$ 10.082 de recebido falso para sempre — `sync_financeiro.py` agora só protege parcela com pagamento lançado pelo app (`recebimentos_historico` origem `app`/`acordo`, 284 parcelas); as 4 protegidas nas últimas rodadas são todas do app (não mudam); falha ao ler = protege tudo, como antes. Corrigido no Ciclone em 23/11 e conferido: baixa errada cancelada, baixa em cheque lançada no cliente certo, e o outro cliente tinha pago o título inteiro em cheque em 13/11 sem lançamento (confirmado pelo financeiro) — os dois ficam sem saldo e sem cheque em carteira. Pendências: ver no app depois do próximo sync que os dois saíram da cobrança; cheques em carteira vencidos compensaram ou voltaram? Não coberto: o valor do cheque em carteira continua somando no saldo vencido de relatórios gerais (duplicidade da pergunta 10). | Feito 2026-11-23; migrations `20261123000002` e `20261123000003` (painel_cheques: `clientes.nome` varchar → `::text`, falhava ao executar) aplicadas 23/11, `check:db` OK, painel executado como gestor (0 linhas antes do sync) e recusado para cobrador; falta 1ª rodada do sync, push e teste na tela |
| 88 | **Ficha, Histórico e Caixa: hierarquia e leitura (celular e computador)** (pedido do usuário 2026-11-24, em etapas, cada uma proposta antes e vista no navegador em 390 px e no computador). **Ficha** (`ClientDetailModal`): cabeçalho em 3 faixas — quem é (nome + selos "Em acordo"/"Cheque", dados numa linha; "Carteira:" só quando não há "Lançar como"), situação (Vencido/"Cobrar hoje" em card vermelho claro, A vencer em card cinza só se houver valor, dias de atraso no rótulo, conta de multa/juros recolhida no celular) e ações ("Registrar em nome de" virou **"Lançar como"**, junto dos botões; no celular vai para a barra de baixo, em largura total; perfil não se repete no select). No computador cards e ações na mesma faixa. Barra do celular do mais raro ao mais usado (⋯, Acordo neutro, Receber, Atender — espelho do computador). Marcar/desmarcar "Paga em cheque" (item 87) foi para o menu ⋯ do gestor; carga da condição em `hooks/useCondicaoCheque`. Cabeçalho no celular: 197 → 125 px. **Vendas da Ficha:** saem as abas Todos/Em atraso/A vencer/Pagos (contavam **vendas** e mostravam "A vencer (0)" com R$ a vencer no topo); em aberto sempre à vista, mais atrasada primeiro; quitadas e canceladas num bloco recolhido (abre sozinho sem nada em aberto ou quando a Ficha abre numa venda encerrada). **Histórico** (`LinhaDoTempoCliente`): sem coluna de data; cada registro num card cinza; hora à direita do título; autor curto (sem o perfil) + venda numa linha; no computador hora e autor/venda numa coluna à direita (2 linhas por registro); filtros numa linha (rolam de lado) e Atualizar virou ícone. **Caixa** (`CollectionTable`): sai a expansão das vendas na lista (só repetia a Ficha); no celular Pago/Vencido/A vencer em mini-colunas numa linha (Desconto fica no computador e na Ficha). **Paginação padrão do projeto:** `common/Pagination` redesenhada (fundo claro; celular ‹ Página X de Y › + totais; computador totais à esquerda e 1 … N à direita; tocar em "Página X de Y" vai direto); o Caixa usa (antes dois blocos escuros duplicados) e as 4 telas que já a usavam mudaram junto. Só front. Commits `7453154`, `ddbc0ae`, `144b372`, `551d540`. Não visto na tela: cliente com multa/juros, com acordo ativo, com selo de cheque, Ficha aberta numa venda quitada, e as 4 telas que herdaram a paginação nova. Pendente sem urgência (só quando o usuário pedir): 8 telas com paginação feita à mão (VisitTracking, ClientAssignment, CollectorDashboard, RouteMap, OverviewTab, ConferenciaRecebimentos, AllowedVisitDatesManager, ContactScheduler) passarem a usar `common/Pagination`. | Publicado 24/11 (`551d540`) | Médio |
| 89 | **Cancelamento de venda × ERP: divergências visíveis** (pedido do usuário 2026-11-24, depois da revisão do cancelamento). Revisão achou: (1) o sync do Ciclone gravava o status do ERP por cima do app — venda cancelada no app e ainda aberta no Ciclone voltava para a cobrança na rodada seguinte, sem aviso (nunca aconteceu: os 15 registros de `vendas_canceladas` são todos da importação da SSÓtica, que já ignorava parcela cancelada no app); (2) cliente com acordo ativo: `trg_protege_titulo_em_acordo` recusava com mensagem de pagamento e, no cancelamento em massa, um cliente derrubava todos; (3) pedido de desconto / venda informada cancelada ficavam pendentes. **Decisões do usuário:** cancelar no app continua permitido e **vale até o ERP confirmar**; o gestor precisa ver onde ficou a falha (quem cancelou no app e quando × desde quando o ERP segue aberto); divergência "atrasada" depois de **7 dias**; começar só pelo cancelamento (pagamento sem baixa e acordo não lançado depois). Feito: migration `20261124000001` — `vendas_canceladas_parcelas` (status anterior de cada parcela, para reabrir), `vendas_reabertas` (reabrir é registro novo), `cancelamento_erp` (último estado visto no ERP; `em_aberto_desde`/`confirmado_em` preenchidos uma vez); `cancelar_vendas` (corpo de produção + guarda de acordo com mensagem clara + parcelas + pedidos de desconto recusados / conferência de venda confirmada); `cancelar_clientes` devolve jsonb e **pula** cliente com acordo; `reabrir_venda_cancelada` (gestor, motivo, recusa se o ERP já confirmou); `parcelas_canceladas_no_app` e `registrar_conferencia_cancelamento` (só service_role, para o sync); `divergencias_cancelamento` (painel). Sync Ciclone: `segurar_canceladas_no_app` mantém status/recebido do app nessas parcelas (sem a lista, segura toda parcela "Cancelado" com C maiúsculo — o Ciclone grava minúsculo) e manda o que o ERP mostra (`em_aberto`/`pago`/`cancelado`); testado com dados de mentira. Front: Pedidos › **Divergências** (`PainelDivergencias`: Atrasadas/Recentes/Sem conferência/Resolvidas, história app × ERP, "Reabrir no app" com motivo), aviso no Caixa de quem foi pulado por acordo, textos dos modais. Não coberto: conferência da SSÓtica (venda cancelada no app e aberta na SSÓtica aparece em "Sem conferência"); pedidos de pago na loja / correção de pagamento não são encerrados (o pagamento existiu). | Feito 2026-11-24; **falta `db push` da `20261124000001` + `npm run check:db`**, rodada real do sync, teste na tela | Médio |
| 90 | **Desconto do acordo acima do máximo: cobrador pede liberação ao gestor** (pedido do usuário 2026-11-24). Antes o `AcordoModal` só barrava na tela ("peça para o gestor liberar", sem caminho no app) e o `criar_acordo` **não conferia nada** — nem o máximo, nem se o `desconto_valor` dos títulos batia com o percentual. **Decisões do usuário:** gestor sem limite de desconto no acordo (inclusive em nome do cobrador); pedido **envia e fecha** o modal (sem rascunho) — aprovado, o cobrador refaz o acordo e o máximo dele já vem liberado. Migration `20261124000007`: `pedidos_desconto` ganha tipo `acordo` + `desconto_percentual_pedido/aprovado` (gestor aprova o pedido ou menor, vale 3 dias), índice de pedido aberto separado entre acordo e pagamento; `acordos.pedido_desconto_id` (único: uma liberação, um acordo; acordo cancelado não devolve); RPCs `pedir_desconto_acordo` e `pedido_desconto_acordo_atual`; `decidir_pedido_desconto` ganha `p_percentual_aprovado` (assinatura nova, antiga dropada); `criar_acordo` (corpo de produção) confere desconto por título × percentual, soma das parcelas ≥ total negociado e máximo da configuração ou liberação válida não usada; `process_payment` (corpo de produção) só aceita pedido `parcelas`/`tudo` (sem isso uma liberação de acordo valeria como desconto no Receber pagamento); sai o `criar_acordo` antigo de 3 argumentos (sem uso, aceitava qualquer desconto). Front: etapa Encargos mostra o pedido (motivo + enviar) assim que o desconto passa do máximo, "em análise" se já pediu, recusa com a resposta e faixa verde com a liberação vigente; tela do gestor (Pedidos de desconto) com selo "Acordo" e aprovação em %; Receber pagamento ignora pedidos de acordo. Sino do cobrador: decisão do gestor (aprovado/recusado, acordo ou pagamento) aparece por 3 dias e o toque abre a Ficha do cliente (relido a cada 2 min e ao voltar à aba). Não coberto: `saldo_no_momento`/multa/juros enviados pela tela não são recalculados no banco (só a coerência entre eles). | Feito 2026-11-24; migration `20261124000007` aplicada 24/11, `check:db` OK; falta push e teste ponta a ponta (cobrador pede → gestor aprova → acordo) | Médio |
| 91 | **Acordo por loja: Pix, logo e credor de cada loja** (pedido do usuário 2026-11-24). Antes havia um credor só (Focco: nome, CNPJ, endereço, chave Pix) e o logo da Focco fixo no código, para qualquer loja. **Decisões do usuário:** tudo por loja (nome, CNPJ, endereço, Pix e logo); cadastro por loja (as 11 de `nome_da_loja`, inclusive as "Ext"), loja sem cadastro usa o padrão; cliente com títulos em mais de uma loja (43 em 24/11) faz **um acordo por loja**. **Etapa 1 (feita):** migration `20261124000008` — tabela `acordo_credor_loja` com histórico (trocar fecha o vigente; "voltar ao padrão" = registro todo NULL; CHECK exige nome+CNPJ+Pix), RPC `definir_credor_acordo_loja` (guard `IS DISTINCT FROM 'manager'`), trigger `acordo_titulos_mesma_loja` (recusa título de outra loja no mesmo acordo), bucket público `logos-lojas` (PNG/JPEG até 1 MB, só gestor sobe, sem UPDATE/DELETE: cada troca é arquivo novo). Regra em `utils/credorAcordo.ts` (`resolverCredorAcordo`: loja configurada = todos os dados dela, nunca mistura campo a campo com o padrão). Termo/Resumo/QR Pix do `AcordoModal` usam a loja; cliente com 2+ lojas escolhe a loja na etapa Títulos (abre na de maior saldo); etapa do Pix mostra para quem vai o Pix. Termo baixado depois (`AcordoDetailModal`) usa a loja dos títulos com os dados vigentes no `created_at` do acordo. Tela do gestor: seção "Dados por loja" em Config. de Acordos (logo, copiar de outra loja, voltar ao padrão). De passagem: "Emitido em" do PDF usava data UTC, trocado por `todayLocalStr`. **Etapa 2 (pendente):** mais de um acordo ativo por cliente (1 por loja) — hoje `uniq_acordo_ativo_por_cliente` segura 1 por cliente e o app inteiro (`getAcordoAtivoDoCliente`, `acordoAtivoOverdueMap`, saldo que segue acordo) assume isso. | Etapa 1 feita 2026-11-24 (`e555d35`); migration `20261124000008` aplicada 24/11, `check:db` OK; falta push, cadastrar as lojas e testar na tela | Médio |
| 91b | **Credor do acordo por marca** (pedido do usuário 2026-11-24, ajuste do item 91 antes de qualquer cadastro). Logo, nome, CNPJ, endereço e Pix cadastrados **uma vez por marca** (Focco Brasil, Óticas Luana, Excellence Óticas); toda loja da marca herda e trocar na marca atualiza todas. Loja nova só escolhe a marca. Exceção por loja (dados próprios e/ou logo própria) continua em `acordo_credor_loja`. **Decisão do usuário:** tudo segue a marca, não só o logo. Migration `20261124000009`: `marcas`, `marca_credor` (com histórico, dados completos ou nenhum, logo independente), `loja_marca` (vínculo sem histórico — trocar a marca de uma loja muda o Termo antigo regenerado), seed das 3 marcas + vínculo das 11 lojas pelo prefixo do nome, RPCs `criar_marca`, `definir_credor_marca`, `definir_marca_da_loja` (guard `IS DISTINCT FROM`), e `acordo_credor_loja` passa a aceitar exceção só de logo. Regra em `utils/credorAcordo.ts`: dados loja → marca → padrão (bloco inteiro de uma fonte); logo loja → marca → logo do app só quando os dados também vêm do padrão. Tela: Config. de Acordos com cartões das marcas (logo, dados, nº de lojas, nova marca) e lojas agrupadas por marca (selo Segue a marca / Exceção / Sem marca, marca sugerida pelo nome); modais com prévia do Termo/Pix. Apagar marca pela tela (migration `20261124000010`): exclusão lógica (`excluida_em`, histórico de `marca_credor` fica), só marca sem loja, confirmação na própria tela; nome volta a ficar livre (único só entre ativas). Marca duplicada "Ótica Luana" (criada pela tela, vazia) apagada à mão em 24/11 com aval do usuário. | `0009` e `0010` aplicadas 24/11, `check:db` OK; falta push, cadastrar as 3 marcas e testar | Médio |
| 92 | **Resumo vira painel geral: Empresa + Cobrador** (reunião com o gestor 2026-11-25). Em cima, painel **Empresa** com a base inteira (inclusive sem cobrador e quitados) e filtro de loja: Clientes (em atraso → sem cobrador / com cobrador sem agendamento / agendados; em dia; quitados — cada cliente em uma linha só), Carteira da empresa (vencido × a vencer, fora da cobrança, inadimplência) e Previsão de recebimento (de hoje até o fim do período: parcelas a vencer + parcelas de acordo + vencido de quem tem agendamento na janela; com acordo ativo entra só pelo acordo). Embaixo, os mesmos 3 cards só com os cobradores marcados (+ Desempenho; "Pagaram no período" no lugar de Quitados; Previsão com "Já recebido" = a receber × recebido). Saem os cards Acordos, Agendamentos, Vencido e Número de clientes. **Decisões do usuário:** inadimplência geral com filtro de loja; base completa = todo mundo; previsão respeita o período ("Tudo" vê tudo); "cobrador da carteira em dia" não é perfil, é segmentar em dia/pagos; mesma lógica de agendamento para todos os perfis (achado: só 185 de 3.653 atrasados com cobrador têm agendamento — o interno trabalha pela Fila). Regras em `filters/resumoEmpresa.ts`, cards em `dashboard/ResumoEmpresa.tsx`. Mudança: Carteira dos cobradores volta a ser a situação de hoje (o período vale para a Previsão).  **Ajuste 25/11 (etapa 3):** empresa e cobradores no mesmo quadro ("Visão geral da empresa" / "Visão geral do(s) cobrador(es)"), 4 cards na mesma ordem nas duas — Clientes → Previsão → Recebido/Desempenho → Carteira (pedido: Carteira por último); recebido separado por fonte (baixa no ERP × registrado pelo cobrador; "pago direto" = baixa sem registro, não somar as duas); Carteira mostra hoje + recorte do período; "desses, acionados no período" sob "sem agendamento" (RPC nova `clientes_acionados_periodo`, migration `20261125000001`). **25/11 (tarde):** inadimplente a partir de **3 dias** de atraso (gestor; antes 30) — `INADIMPLENCIA_A_PARTIR_DIAS` em `filters/inadimplencia` (b6dc126). Menu "Cobradores" vira **Resumo Geral** (0139dc8). Desempenho Loja sem os cards do topo (826ae1e). Resumo Geral em 3 abas: **Geral** (empresa + cobradores somados), **Por cobrador** (tabela; clicar na linha abre os cards, sai o modo Cards) e **Por loja** (1 linha por loja com `resumoPorLoja`, mesma conta da empresa; linha abre os cards + "Quem deve"; CSV) — 7071b46, 867edc7, c6a0ad3, a62de9b. Card Recebido agora segue o filtro de loja ("pelos cobradores"/"acionados" por cliente da base). Fora (ok do usuário): filtros cidade/lançamento/valor, histórico vendido e "Tudo" da inadimplência. **Etapa 5 (25/11, após o usuário conferir):** Desempenho Loja sai do menu; aba salva "stores" abre o Resumo Geral na aba Por loja (`EnhancedStoreManagement` fica sem uso; a OverviewTab com o atalho "Cobertura da Rede" já não é montada em lugar nenhum). **Falta:** 5º card Inadimplência aguarda "só boleto?"; push. | Etapas 1 (`1929ecd`), 2 (`4318bc8`) e 3 commitadas 25/11; `20261125000001` aplicada 25/11 (`check:db` OK, `anon` sem EXECUTE); falta ver na tela + push **26/11 (observações do gestor):** ordem Carteira → Inadimplência → Previsão → Recebido e Clientes numa faixa embaixo (Geral e Por loja); Inadimplência ganhou card próprio (sai da Carteira) com o tracinho do mês passado (retrato guardado) e link "mês a mês"; nos cobradores a 2ª posição é Recuperação (Carteira → Recuperação → Previsão → Desempenho). Pendentes com o gestor: item 2 ("outra posição" do Clientes — faixa provisória) e item 3 (o que não ficou claro nos detalhes da Carteira). | Médio |
| 93 | **Aba Inadimplência no Resumo Geral: a cobrança está fazendo bom trabalho?** (pedido 2026-11-25; o gestor vê isso no Power BI). Dois indicadores separados: **Inadimplência** (do que venceu nos últimos 12 meses, % não pago com atraso a partir de 3 dias — regra de `filters/inadimplencia`; mede venda + cobrança) e **Recuperação** (do saldo em atraso no início do mês, quanto foi pago até o fim do mês; mede só a cobrança), mais faixas de atraso (3–30, 31–60, 61–90, 91–180, 181–365, +365) e quebra por loja/cobrador. Cobre também os itens 22/23 (mês de vencimento) e 26 (safra) da reunião. **Decisões do usuário (25/11):** entram **todos os títulos a prazo** (não só boleto; vale também para o 5º card); **reconstruir o histórico** pelas datas de recebimento **e** guardar **retrato diário** daqui para frente (fato histórico, nunca sobrescrito). Viabilidade (SQL 25/11): reconstrução por fim de mês 19,2–20,3% de out/25 a out/26, 19,1% hoje; atraso acumulado (todas as idades) subiu de R$ 2,9 mi para R$ 3,9 mi. Limites: cancelado/agrupado/renegociado sem data do evento (saem do passado inteiro); cobrador do passado só existe pelo retrato (a reconstrução usa o de hoje). **Plano:** (1a) RPC `inadimplencia_historico` — reconstrução por mês, filtro de loja, agrupar por loja/cobrador; (1b) tabela `inadimplencia_retrato` + pg_cron diário depois das sincronizações; (1c) RPC passa a usar o retrato onde houver; (2) aba **Inadimplência** no Resumo Geral (gráfico 12 meses inadimplência × recuperação, faixas, tabela loja/cobrador com ↑↓); (3) 5º card Inadimplência na aba Geral; (4) conferir com o Power BI (print pendente). | Plano 25/11. **1a feita 25/11** (migration `20261125000002`, corpo validado por SQL: 19,3% hoje = mesma conta do app com corte de 3 dias — os 18,6% de antes eram com 30; recuperação 1,5–2,6% ao mês do atraso acumulado de R$ 3,0→3,9 mi); aplicada 25/11 (`check:db` OK, `anon` sem EXECUTE, testada como gestor). **1b 25/11** (migration `20261125000003`): conta única `inadimplencia_calculo` (interna, sem EXECUTE para o app) usada pela RPC e pelo retrato (validada: mesmos números da 1a); tabela `inadimplencia_retrato` (loja × cobrador do dia, só insere, RLS leitura do gestor); `gravar_retrato_inadimplencia()` no pg_cron `retrato_inadimplencia_7h30` (10h30 UTC); **1c no mesmo arquivo** (RPC lê o retrato nos dias anteriores a hoje onde houver, coluna `fonte`); `20261125000003` aplicada 25/11 (`check:db` OK; `inadimplencia_calculo` sem EXECUTE para anon/authenticated; tabela sem leitura para anon e sem escrita para o app; job `retrato_inadimplencia_7h30` ativo); 1º retrato gravado à mão 25/11 (43 linhas, 19,3%, bate com a reconstrução; 2ª chamada no mesmo dia grava 0). **Etapa 2 25/11:** aba **Inadimplência** no Resumo Geral (`AcompanhamentoInadimplencia.tsx` + `filters/inadimplenciaHistorico.ts`): filtro de loja, 6/12/24 meses, cards Inadimplência (hoje × fim do mês passado em p.p.) / Recuperação (mês até hoje + média dos meses fechados) / Atraso acumulado (até 90 dias, 91 a 1 ano, +1 ano); gráficos de linha separados (escalas diferentes), barras empilhadas por faixa, tabela "Quem está pior agora" por loja/cobrador; o período do topo some nesta aba. Visto no localhost 25/11. **Simplificação 25/11** (usuário: "pessoa leiga vai se assustar"; entender pelo visual, pouco texto): veredito grande Melhorou/Estável/Piorou (±0,3 p.p.; `tendenciaInadimplencia`), card Inadimplência com 100 quadradinhos (R$ x a cada R$ 100), card Recuperação com barra este mês × média (`tendenciaRecuperacao`, margem 10%), "Dívida antiga +1 ano" numa faixa discreta, um gráfico só (resto em "mais gráficos"), lista das 5 piores com barra + seta; explicações só na dica do (i). Por cobrador a lista usa **recuperação** (a carteira do cobrador é só de atrasados: inadimplência sempre alta, não compara o trabalho). Cards no **formato A** (escolha do usuário: um número, barra sobre cinza com tracinho do mês passado/média, R$ pequeno embaixo); abas do Resumo em 2×2 no celular. **Intervalo + egress 25/11** (migration `20261125000004`, aplicada 25/11: `check:db` OK, 58 fins de mês guardados, base inteira em ~2,4 s; testado no localhost: abre sem carga da base, "Tudo" ok): fins de mês de jan/2022 até o mês passado guardados em `inadimplencia_retrato` com `fonte = 'reconstrucao'` (36 meses calculados na hora levavam ~11 s); a gravação diária repõe o fim do mês anterior se faltar; `inadimplencia_historico(p_inicio, p_fim, p_lojas, p_agrupar)` lê o guardado e só calcula hoje. Tela: 12 meses / 24 meses / Tudo / de–até (mês); cards e veredito = último mês do intervalo. A aba não monta mais o Resumo inteiro (`CabecalhoResumoGeral` separado; ManagerDashboard não pede a carga completa da base nem as consultas do Resumo nesta aba). Achado: 11,4% (dez/22) → 13,4% (dez/24) → 17,8% (jun/25) → 19,6% (dez/25); a virada foi no 1º semestre de 2025 e desde então está parada perto de 19–20%. Depois (25/11): cards com 3 quadrinhos + "ver detalhes" (sem pagar por tempo de atraso, pior/melhor loja, maior/menor do período; mês passado, melhor/pior mês, total recuperado), valor da média no tracinho e em R$, etiqueta do mês no card (o número é do "até"; o "de" muda gráfico e médias). Recuperação divide pelo atraso de **qualquer idade**: em 2022 havia pouca dívida antiga e o % era 12–22%/mês (dez/22 23% com baixa em lote de 70 parcelas em 31/12/22 — talvez PERCAS, pergunta 7); **decisão do usuário: manter a conta e deixar claro na tela** (nota no detalhe e no gráfico). Sem push | Médio, em etapas |
| 94 | **Carga incremental da carteira (egress do Supabase)** (2026-11-26, pedido do usuário: "tudo que salve o egress"). Cada F5 do gestor baixava a base inteira (~59 MB ativos + ~74 MB quitados, item 65) ao abrir Resumo Geral, Atribuição Manual ou Visitas. **Plano:** (1) banco: `BANCO_DADOS.alterado_em` com gatilho que só marca quando algum valor muda (as rotinas regravam o mesmo valor: 1,2 mi de UPDATEs em 165 mil linhas), índice, e `banco_dados_excluidos` (id + hora, gatilho AFTER DELETE); (2) app do gestor: base guardada no navegador (IndexedDB) + a cada abertura só o que mudou desde a última vez (margem de 10 min) e as exclusões; recortes ativos/quitados calculados da cópia; (3) cadastro `clientes` no mesmo esquema; (4) medir egress no painel. **Etapa 1 feita 26/11:** migration `20261126000002` (testada em transação desfeita: regravar igual não marca, mudar marca, excluir registra), **falta db push**. Junto (mesmo dia, outro assunto): `20261126000001` deixa `carteira_mapa` (0,7→0,35 s) e `atribuicoes_painel_gestor` mais leves, resultado idêntico por md5 — **falta db push**. Já feito hoje sem migration: Conferência sem carga da base (Ficha sob demanda), cache de tela em Correções/Atribuição/acordos do Resumo, telas montadas ao trocar de aba. **Etapa 2 feita 26/11** (ae235aa): `utils/baseLocal.ts` (IndexedDB; incremental por `alterado_em` a partir da hora do servidor da última sincronização − 30 min, paginação por id; se mais de 20 mil linhas mudaram, carga completa em faixas paralelas; contagem do banco tem de bater, senão carga completa; completa de novo a cada 7 dias) ligada só para o gestor em `loadCollectionsOnce` (falha cai na carga de rede). Migrations 0001/0002/0003 aplicadas 26/11, `check:db` OK. **Testado 26/11:** 1ª carga completa 165.183 linhas, 70.793 ativas = view; F5 seguinte incremental (sem carga completa), Resumo com os mesmos 16.807 clientes em ~24 s desde o F5 (antes ~66 s + ~133 MB). Sync 12h regravou 36.048 linhas e só 7 ganharam `alterado_em` novo. **Incidente 26/11 12:03:** a 1ª versão paginava por OFFSET e sobrecarregou o banco; o sync das 12h teve timeout em `carregar_atuais` e gravou sem a proteção contra regressão — conferido: 0 pagamentos desfeitos, 0 reduções de recebido. Risco antigo: o sync grava sem proteção quando a comparação falha (fail-open); sugerido abortar a rodada. 27/11: sync das 17h de 26/11 conferido (3 linhas gravadas, 0 recebido reduzido); quitados do gestor (`ensureSettledCollections`) passam a sair da base local, mesma carga dos ativos (`5caf16d`) -- antes baixavam a view inteira (~74 MB) a cada Resumo/Clientes/Conferencia; conferido no localhost: 70.884 + 94.353 = 165.237, igual as views, sem requisicao a `banco_dados_clientes_quitados`. Falta: carga inicial em dobro (AuthContext), etapa 3 (cadastro `clientes`), medir egress. | Alta | Médio, em etapas |
| 95 | **Inadimplência e recuperação seguem o filtro de datas do Resumo Geral** (2026-11-26, pergunta do usuário: "selecionar ago–out não deveria mudar?"). Antes: card Inadimplência = 12 meses até hoje fixo; recuperação = mês atual fixo (RPC). **Agora (Geral, Por loja, Por cobrador):** inadimplência = das parcelas que **venceram no período**, quanto segue sem pagar hoje (atraso ≥ 3 dias; tracinho = 12 meses); recuperação = do atraso na véspera do início, quanto foi pago até o fim do período (no máximo hoje), mesma regra de `inadimplencia_calculo` com início livre (`recuperacaoDe` em `filters/inadimplencia`; tracinho = período anterior do mesmo tamanho). Calculado no navegador sobre a base local, sem RPC nos cards (menos egress). Conferido em SQL 26/11: ago–out 18,7% / R$ 1,52 mi venceu / recuperação 3,8%; nov até hoje 29,3% e recuperado R$ 68.528 = função do banco. Aba Inadimplência (730ff0a): número grande é foto de um dia — etiqueta "fim de out/26"/"hoje" no lugar das setas ‹ › (repetiam o "Até"), dica de que período se vê no Resumo Geral; não conferida na tela (extensão do Chrome caiu). **Achado corrigido:** `inadimplencia_calculo` descartava parcela vencida há > 1 ano com último pagamento antes do mês mesmo com saldo (pago parcial) — faltava na base da recuperação e na faixa "mais de 1 ano" (até 83 parcelas / R$ 9,5 mil, ~0,25%; o corte dependia da menor data do lote). Migration `20261126000004` (corpo de produção + filtro), testada em transação desfeita: base 3.868.159 → 3.877.703 (= tela), demais números iguais — aplicada 26/11 (db push), check:db OK, conferida em produção. Retratos já gravados não são recalculados (fato histórico; diferença ≤ 0,25%). | Média | Pequeno |
| 96 | **Atalhos de período olham para trás** (2026-11-26, pedido do usuário: "7 dias"/"30 dias" iam de hoje para a frente). `filters/periodo.ts`, usado pelo Resumo Geral e pelo filtro de vencimento da Atribuição: Mês atual (1º ao fim do mês, a Previsão usa o resto), Hoje, 7 dias e 15 dias (últimos N dias contando hoje), Mês passado (mês anterior inteiro), Tudo (só no Resumo). Dica no botão com as datas exatas. Na Atribuição "7 dias" passa a ser vencidas nos últimos 7 dias (antes: vencem nos próximos 7). Datas conferidas (virada de ano, fevereiro); não visto na tela (extensão do Chrome fora). | Baixa | Pequeno |
| 97 | **Aba Inadimplência com o filtro do Geral e conta do período** (2026-11-26, usuário: "o filtro não deveria ser igual ao do Geral?" → escolheu o mesmo filtro, compartilhado, e "conta do período, igual ao Geral"). Período do Resumo sobe para o ManagerDashboard (`hooks/usePeriodoResumo`, guardado em `sessionStorage`: atalho pela chave, datas à mão como datas — a tela de carregamento desmontava o painel e o período voltava a "Mês atual"); barra `FiltroPeriodoResumo` igual nas 4 abas. Aba: gráfico do mês do De ao do Até; cards pela RPC `inadimplencia_periodo` (migration `20261126000005`, aplicada 26/11, check:db OK; mesma regra de `filters/inadimplencia`): venceu no período × sem pagar, atraso < 3 dias, recuperação do período; tracinhos = 12 meses e período anterior; histórico busca 1 mês antes (o "vs. mês passado" sumia com 1 mês só). (i) dos cards e do rodapé de clicar. Conferido no localhost: Mês atual 28,8%/1,8% e Mês passado 19,8%/2,1% iguais ao Geral; período mantido entre abas e no F5. **Não muda:** tabela por loja/cobrador continua mês do Até × anterior (foto 12 meses). Tracinho "12 meses" difere um pouco entre Geral (até hoje) e aba (fim do mês do Até). | Baixa | Médio |
| 98 | **Inadimplência: um número oficial (revisão da regra, 26/11)**. Usuário pediu avaliação sincera. Conclusão: conta implementada certo (tela = banco); regras de mercado ok (do que venceu × não pago, janela 12 meses com dívida +1 ano à parte, cancelado/agrupado/renegociado fora; corte 3 dias = decisão do gestor, 19,2% × 18,5% com 30 dias; desconto 12 m = R$ 12,8 mil). Problemas: (a) dois números com o mesmo nome (período × foto 12 meses); (b) "venceu no período, sem pagar hoje" não compara períodos (nov 28,8% × out 19,8% só por tempo de maturação); (c) PERCAS conta como pago (item 63). **Etapa 1 feita:** número oficial = **foto de 12 meses no último dia do período** (`inadimplenciaFotoEm`, mesma regra de `inadimplencia_calculo`) no Resumo (empresa/loja/cobradores) e na aba; tracinho = fim do mês anterior; recuperação segue a do período. Conferido: Mês atual 19,2% e Mês passado 19,3% (tracinho 19,6%) iguais no Geral, na aba e no gráfico. **Etapa 2 feita (bf15ab9):** safra de 30 dias (`safraDe`): das que venceram no período há 30+ dias, quanto estava sem pagar 30 dias depois; < 30 dias à parte ("no prazo"). Quadrinho "período · 30 dias" no card Inadimplência do Resumo e da aba (RPC `inadimplencia_periodo` com colunas novas, migration `20261126000006`). Set 22,7% × out 18,6% (pela conta antiga parecia o contrário); 2025 23,8%. **Etapa 3:** perda do Caixa Geral conta como não paga (01/12, ver item 102, migration `20261201000001`); forma PERCAS (99) ainda depende do financeiro (item 63). | Alta | Médio, em etapas |
| 99 | **Desfazer "pago na loja" atribuído** (2026-11-30, caso real: gestor atribuiu por engano uma baixa do ERP ao cobrador, exceção com motivo "em [data]" sem preencher; depois de aprovada não havia como voltar — `decidir_atribuicao_pagamento` só age em pedido aberto e o estorno da Ficha só desfaz pagamento do app). Migration `20261130000001`: colunas `desfeita_em/por_id/motivo` em `atribuicoes_pagamento` (registro novo, nada apagado nem trocado de decisão), RPC `desfazer_atribuicao_pagamento(lote, motivo)` só gestor; view `atribuicoes_pagamento_vigentes`, índice único e as 5 funções que mostram "já atribuído" passam a ignorar a desfeita (parcela fica livre). Corpos copiados de produção em 30/11; ensaiada em transação desfeita (anon barrado, motivo obrigatório, 2ª vez barrada, some da view, parcela livre). Tela (revisto com o usuário 30/11: um lugar só): **Desfazer** apenas na Ficha → **Corrigir pagamento**, seção "Pago na loja atribuído a cobrador" (motivo na própria linha, sem pop-up) — é onde o gestor procura para corrigir. Correções → Pagos na loja vira só fila + histórico (mostra "Desfeito por… em… — motivo"); o modal de exceção só cria e orienta "Para desfazer: Corrigir pagamento". Histórico do cobrador mostra "Desfeito pelo gestor". Junto: modais de pedido e de exceção não gravam com lacuna de modelo `[ ]` no texto. Migration aplicada 30/11 (check:db OK). **Falta:** push, desfazer o caso real pela tela. | Média | Pequeno |
| 100 | **Aba Contas a receber (formato do BI da Focco)** (2026-11-30, pedido do gestor: achou o app confuso e quer a tabela do Power BI). Aba nova no Resumo Geral, leve como a Inadimplência (RPC `contas_receber_periodo`, migration `20261130000002`): cards Vlr Recebido / A Receber / % Inadimplência (conta do BI, com (i) avisando que não é o número oficial) / Qtd da Carteira / Comportamento %, gestão por cobrador e a tabela mês → dia com as colunas do BI. Vencimento no sábado/domingo conta na segunda — conferido: o BI faz igual, inclusive entre meses (31/05 domingo → junho). Sem gráfico por vendedor (não há vendedor no banco). **Divergências BI × app (Focco, mai–nov):** 88% dos títulos casam (CPF + vencimento + valor); 262 só no BI (R$ 189 mil; 147 da carteira FOCCO 2, 71 de clientes que nem existem no app), 50 que o Ciclone deu como cancelado/renegociado e o BI ainda conta, 127 só no app (R$ 171 mil). Data do pagamento: o app (Ciclone, `fncrb_databaixa`) fica 1 dia depois do BI em 51% dos casos e 3–7 dias em 11% — por isso "Pago no dia" diverge. Detalhe no scratchpad da sessão (não vai pro repo: tem dado de cliente). **Falta:** db push, ver na tela, decidir fonte da data de pagamento. | Média | Médio |
| 101 | **Clientes antigos da planilha OBEN que não estão no Ciclone** (2026-11-30, pedido do usuário: "só para os valores ficarem corretos"; a planilha NÃO vira fonte de atualização, o Ciclone continua). Coluna `BANCO_DADOS.origem` (`planilha_antiga`; NULL = Ciclone/SSÓtica) também nas views da base (migration `20261130000004`, aplicada 30/11, check:db OK); filtro **Origem** na Atribuição; script `scripts/focco/importar_antigos_planilha.py` (simula por padrão, `--gravar` uma vez só, histórico como `foto_inicial`, ids 900.000.000+). Achado: o Excel tira o zero à esquerda do CPF/CNPJ — completando, são 23 clientes / 241 títulos / R$ 67 mil (6 em aberto), não 84; 2 clientes com nome igual a cliente do app ficam de fora para conferir. Atrasado na faixa de um cobrador entra na cobrança normal. **Falta:** gravar (aguardando confirmação), ver o filtro na tela. | Baixa | Pequeno |
| 102 | **Baixas "dinheiro" no CAIXA GERAL do Ciclone não são recebimento** (2026-11-30, confirmado pelo usuário: é dinheiro de perda). O CAIXA GERAL (conta `110101000001`) é conta de acerto: o saldo nunca vai para banco (Livro Razão). Mas é misto — 267 baixas Focco 1+2 desde jan/2025 (R$ 395 mil): perda/baixa autorizada pelo diretor e acertos com empresas do grupo; renegociação lançada como dinheiro (títulos novos emitidos no mesmo dia — a dívida aparecia recebida e a receber); pagamento real em outra conta (PIX na conta antiga/Focco 01/02, link, cheque); desconto em folha/comissão de representante; internos (código < 100000, fora do app); 108 sem observação. Classificação por baixa (planilha para o financeiro confirmar, fora do repo). Feito: tabela `ciclone_baixas_classificadas` com 21 perda / 6 renegociado / 41 dinheiro (migration `20261130000005`, aplicada 30/11); `sync_financeiro.py` lê a tabela (falha ao ler = segue como antes, com aviso): perda → `desconto`, renegociado → como a forma RENEGOCIAÇÃO. Desconto em folha/comissão de representante **conta como recebido** (decisão do usuário, 2026-12-01: o dinheiro entrou, só que descontado do salário/comissão) — já era o comportamento, nada muda. Sem observação segue como recebido até o financeiro devolver a planilha. Sync rodado à mão 30/11: Recebido de nov caiu exatos R$ 40.459,07, 192 títulos, renegociados +37 (igual à simulação). Etapa 2: coluna `BANCO_DADOS.valor_perda` (+ views de ativos/quitados; migration `20261130000006`, aplicada 30/11) gravada pelo sync; Ficha mostra a etiqueta "Baixado como perda" na parcela e na venda, "perda R$" no lugar de "desc." e venda quitada só por perda deixa de aparecer como "Pago" (156 títulos, R$ 108 mil). Aplicado e publicado 30/11 (45c9106, a568310, 26d19d5: perda separada do desconto também no Caixa e no Por loja). Etapa 3 (01/12, item 98 etapa 3): **perda conta como NÃO paga na inadimplência** — `filters/inadimplencia.ts` (foto, safra, recuperação, %) e RPCs `inadimplencia_calculo`/`inadimplencia_periodo` usam `desconto - valor_perda`; saldo em aberto da carteira não muda (o título saiu da cobrança). Histórico guardado (`inadimplencia_retrato`) corrigido somando a perda na linha loja × cobrador (até 30/11 só a partir da data da baixa, que antes contava como recebido; a recuperação do mês da baixa cai). Simulado: hoje 19,50% → 19,83%; out/25 19,2% → 20,1% (recuperação 4,45% → 2,75%: uma perda grande contava como recuperada); out/26 19,33% → 19,54%. Migration `20261201000001`, **sem db push** (aplicar antes do push do front; depois `npm run check:db`). Falta: carregar a planilha do financeiro (108 sem observação). | Alta | Médio |
| 103 | **Calendário padrão do projeto** (01/12). Calendário próprio `common/SeletorData` (feito no acordo/simulação, 428c858 + 26cd91a) vira o padrão no lugar do `<input type="date">` do navegador. **Etapa 1 feita (campos únicos):** SeletorData ganhou modo `campo` (visual de campo de formulário, largura toda, ícone, dia da semana, `compacto` para linhas apertadas), `max` (bloqueia dias e mês seguinte) e atalho "Hoje" quando permitido. Trocados 11 campos: parcelas do Fazer acordo, data do pagamento da parcela no Detalhe do acordo, Agendar contato, Receber pagamento (outra data, até N dias atrás; próxima visita), Registrar contato (promessa; próximo contato), Agendamento de visitas (reagendar; data por cliente; data geral para os selecionados; data por cliente na revisão — aviso de domingo mantido). **Falta conferir na tela.** **Etapa 2 descartada (decisão do usuário, 01/12: calendário só nesses campos específicos; filtros seguem com o campo do navegador):** filtros início/fim — `common/CampoData` (FiltroPeriodoResumo, FilterPanel; tem debounce de digitação), AssignmentReportModal, DailyCashReport, VisitScheduler (Vencimento De/Até), VisitTracking (Início/Fim); calendário de intervalo + atalhos. Some a digitação da data — perguntar ao usuário antes. | Baixa | Médio, em etapas |
| 104 | **Quitado sai da carteira** (01/12, decisão do usuário). Antes o quitado ficava com o cobrador para sempre (`user_id`), só saía da lista de trabalho. Agora: N dias depois do último recebimento sem saldo, fica **Sem cobrador** (`user_id` NULL) e **Vazio** (`situacao` NULL). N por cobrador em `users.dias_quitado_na_carteira` (padrão 7, 1–365), editável pelo gestor em Usuários › Editar ("Cliente quitado sai da carteira depois de N dias"); a janela do selo "Quitado" na Carteira completa segue o mesmo N. Função `liberar_quitados_da_carteira()` (só o dono executa) chamada pela rotina das 7h (`executar_distribuicao_automatica`, corpo copiado de produção), antes da distribuição; pula acordo ativo, visita ativa e parcela do gestor; saída em `atribuicoes_historico` com motivo `quitado`. **Efeito aceito pelo usuário:** no Resumo por cobrador, baixa do ERP sem registro e "Pagaram no período" leem a carteira atual — o quitado que saiu deixa de contar ali em períodos passados; meta/comissão não mudam. Migration `20261201000006`, testada em transação desfeita (saem 207, histórico 207, 81 recentes ficam, 2ª rodada 0). Limpeza inicial autorizada pelo usuário. **Ordem:** db push → `npm run check:db` → rodar a limpeza → push do front (o formulário grava a coluna nova). | Média | Pequeno |
| 105 | **Atribuição de cliente com agendamento em aberto** (02/12, decisão do usuário; fecha a decisão em aberto do item 14). Desde o item 14 a `atribuir_clientes_em_lote` não movia cliente com agendamento em aberto — nem com "Sim, transferir agendamentos" — e a tela dizia "sucesso" com 0 parcelas. Agora a RPC recebe `p_agendamentos`: `transferir` leva o agendamento junto quando o canal serve ao perfil novo (presencial = Externo; ligação/WhatsApp = carteira) e cancela o resto; `cancelar` (botão "Não, cancelar os agendamentos") cancela com motivo "Troca de cobrador" (status `cancelada`, fica no histórico); NULL = trava antiga (Saídas sem ação segue assim). Tudo na mesma transação (antes a transferência era feita pelo navegador depois da RPC). `cancelamento_solicitado` e acordo ativo continuam travando. Retorno vira jsonb (`parcelas`, `transferidos`, `cancelados`, `bloqueados`): a tela lista quem ficou de fora, e o passo "Status das parcelas" não muda a situação de cliente barrado. Migration `20261202000001` (DROP + CREATE: muda assinatura e retorno). **Ordem:** db push → `npm run check:db` → push do front (o front novo manda `p_agendamentos`; com a função antiga a chamada falha). **Revisão da atribuição (02/12):** produção sem agendamento órfão (754 abertos: 0 com cobrador inativo, 0 com cobrador que não é dono do cliente, 0 com canal errado para o perfil). "Remover cobrador atual" tinha a mesma trava silenciosa: agora pergunta e, confirmando, cancela o agendamento ("Troca de cobrador") e tira o cobrador (`remover_cobrador_em_lote` com `p_agendamentos`, retorno jsonb; migration `20261202000003`; decisão do usuário 02/12). **Bug corrigido (02/12, migration `20261202000004`):** no "transferir", o agendamento transferido continuava `agendada` e o passo de cancelar o resto cancelava ele também (1 caso em produção, ligação do cliente que originou o item). **2º bug (02/12, migration `20261202000005`):** com o agendamento transferido (continua `agendada`), a trava antiga no UPDATE do `BANCO_DADOS` segurava o cliente — o agendamento mudava de cobrador e o cliente não (sem caso real: o único teste foi com cliente já do destino). Com `p_agendamentos` informado só `cancelamento_solicitado` e acordo travam. Testado em transação desfeita (5 cenários: transferir interno, transferir para externo, remover+cancelar, trava antiga, cancelar). Atenção: os gatilhos `agendamento_segue_carteira` (item 37) e `cancelar_visitas_de_quitados` também agem no UPDATE — cliente sem saldo tem o agendamento cancelado como quitado. O aviso de agendamento no modal ignora o que já está com o cobrador escolhido. Janela de confirmação vai por portal para o body (dentro do painel do Modal, que tem `transform`, o fundo escuro não cobria a tela). 5 funções antigas sem trava e sem uso (`atribuir_cobrador`, `atribuir_cobrador_parcela`, `atribuir_multiplos_clientes`, `remover_cobrador`, `transferir_clientes`) removidas pela migration `20261202000002` (corpo de produção guardado em comentário na própria migration). 20261202000001 aplicada 02/12, check:db OK. | Alta | Pequeno |
| 106 | **Cliente "Sem cobrador" com situação de cobrador trabalhando** (02/12, decisão do usuário). Só o inativo e o quitado limpavam a situação ao tirar o cobrador; distribuição automática (saída por faixa/regra), remoção manual e saída por cheque deixavam "Em mãos"/"Cobrança Interna" em cliente sem cobrador — 445 clientes / 6.525 parcelas em 02/12 (396 da distribuição). Não travava a volta para a carteira (a distribuição grava a situação por cima), mas filtros e tela mostravam informação falsa. Regra única no banco: gatilho `trg_bancodados_sem_cobrador_situacao` (BEFORE UPDATE, user_id → NULL) deixa vazia a situação de `SITUACOES_COM_COBRADOR` (Em mãos, Em tratamento, Cobrança Interna/Terceirizada/Jurídica; fonte no front: `config/profiles.ts`, patch otimista da remoção segue igual). "Aguardando X", encerramentos e "Em acordo" ficam. Limpeza dos existentes na mesma migration `20261202000006` (autorizada). Testado em transação desfeita (limpeza → 0; 180 parcelas "Aguardando" intactas; remover cliente "Em mãos" → vazio). | Média | Pequeno |
| 107 | **Acordo lançado na SSÓtica: parcela antiga vira "Renegociado", igual ao Ciclone** (02/12, decisão do usuário). O cliente que fazia acordo no app e era renegociado na SSÓtica ficava com "duas vendas": a renegociação (já ligada ao acordo no espelho `ssotica_acordo_parcelas`, migration `20261112000003`) e a venda antiga, que continuava "Em atraso" com saldo, porque a trava de acordo ativo não deixava a importação gravar o "Renegociado". A Ficha mostrava essas parcelas como vencidas (corrigido antes em `b622494`: selo "Em acordo"). Agora `importar_parcelas_ssotica` (migration `20261202000008`): (1) título de acordo ativo com a renegociação da loja ligada aceita o "Renegociado" — o recebido do app fica (ex.: entrada imputada), o resto vira desconto, saldo zero; a `trg_protege_titulo_em_acordo` é liberada só nesse UPDATE; (2) acordo do app cancelado/quebrado: a renegociação ainda em aberto na loja entra em `BANCO_DADOS` como dívida normal, com o já pago no app na parcela de mesmo número como recebido (antes ficava para sempre no espelho); (3) "Renegociado" com saldo sobrando se ajusta na rodada seguinte (0 casos em 02/12). Pagamentos seguintes do acordo não tocam mais o título antigo (saldo zero), como no Ciclone. Em 02/12: 1 acordo ligado, 5 parcelas antigas mudam na rodada das 6h. Sem tela nova: a Ficha já mostra "Renegociado" como fora da cobrança. **Falta:** db push + `npm run check:db`; conferir a rodada seguinte (contador `renegociadas`). | Média | Pequeno |
| 108 | **Multa e juros da SSÓtica no app, igual ao Ciclone** (02/12, pedido do usuário). A importação apagava multa/juros das parcelas da SSÓtica: o app mostrava 125,00 onde a loja cobra 128,34. A exportação da SSÓtica já trazia tudo (Multa, Juros por dia, Multa/Juros aplicado, Valor Reajustado). Conferido nas 23.642 parcelas em atraso de todas as lojas: multa uma vez; juros = centavos por dia × dias desde o vencimento — a coluna "Juros por dia" é arredondada só para exibir (0,27 onde aplica 0,26), por isso o valor ao dia sai de juros aplicado ÷ dias; carência da loja (1 ou 5 dias) = parcela sem encargo até passar, depois conta desde o vencimento. Taxas variam por loja: ~1%/mês na maioria, ~8%/mês Externa Crateús e parte de Eusébio/Loja Crateús, ~10%/mês Messejana e Quiterianópolis. Decisão (02/12): guardar a TAXA e calcular no app, não o valor das 6h (ficaria defasado e errado depois de pagamento no app). `contas_receber_ssotica.py` manda multa e juros/dia em % do valor (`_taxas_encargo`); `importar_parcelas_ssotica` grava em `multa`/`juros_por_dia` (antes zerava) — migration `20261202000009`, com limpeza única das 335 parcelas fora do Ciclone que tinham valores em R$ soltos da importação antiga. `filters/encargos.ts`: SSÓtica entra (não Ciclone e sem `origem`), juro ao dia arredondado antes de × dias; aviso "conferir juros" segue só Ciclone. Simulação taxa→conta do app = Valor Reajustado da SSÓtica em 23.642/23.642; tsx com as parcelas do exemplo (128,34 / 129,58 / 157,10) e Ciclone inalterado (883,93). Textos de juros na Fila/Ficha/Receber pagamento sem "do Ciclone". **Ordem:** db push → `npm run check:db` → rodada 6h (script já local) → push do front. **Falta:** conferir rodada (contador `atualizadas` sobe uma vez) e ver na tela. Obs.: a 0008 (item 107) já está em produção (corpo igual em 02/12). | Alta | Pequeno |
| 109 | **Extrato da dívida (PDF) na Ficha, para todos** (02/12, pedido do dono: "na ligação, ver a dívida detalhada com principal e valor atualizado"). Item "Extrato da dívida" no menu "Mais ações" da Ficha (o menu passa a aparecer para quem tem algo em aberto). PDF no padrão do Termo: 4 quadros (vencido principal, multa + juros, vencido atualizado, a vencer), tabela das vencidas (venda/título, parcela, vencimento, dias, principal, multa, juros, atualizado) e das a vencer; credor/logo pela loja com mais saldo (`resolverCredorAcordo`). Regra em `filters/extratoDivida.ts` (mesmo recorte de `clientBalanceSplit`: com acordo ativo valem as parcelas do acordo, sem encargo; encargo de `encargoParcela`, Ciclone e SSÓtica); layout em `utils/extratoDividaPdf.ts` (ajudantes exportados de `termoAcordo.ts`). Abre em aba nova; se o navegador bloquear, baixa o arquivo. Testado: montagem com as parcelas do exemplo (157,10 / 129,58 / 128,34 = SSÓtica) e PDF gerado e conferido em imagem. **Falta:** ver na tela (menu, aba nova no celular). Próximo do mesmo pedido: lista "Maiores devedores" do gestor (decisões na memória do dia). | Alta | Pequeno |
| 110 | **Maiores devedores (gestor)** (02/12, pedido do dono). Aba nova na Atribuição (escolha do usuário), ao lado de Manual e Automática. **Etapa 1 (feita):** ranking dos clientes com vencido — filtros loja (Focco Brasil = Ciclone, cada loja SSÓtica), cobrador (inclui "Sem cobrador"), busca; ordem: maior vencido (padrão), maior atualizado, mais dias, atraso mais recente; Top 20/50/100. Linha: posição, cliente, loja, dias, vencido × a vencer (`SaldoAberto`), atualizado (vencido + `encargoCliente`), cobrador e perfil, último contato (data, resultado, quem — consulta só dos clientes na tela), ligar, WhatsApp e "Atender" (abre a Ficha; o cliente continua com o cobrador — decisão 02/12). Card do topo: soma do top N, % do vencido da seleção, com multa e juros, quantos sem cobrador. `components/dashboard/MaioresDevedores.tsx`. **Etapa 2 (feita, sem banco novo):** botão "Encaminhar" (`EncaminharClienteModal`): (a) "Pedir prioridade" = agendamento do gestor (`scheduleVisit` com `scheduled_by_manager_id`, notas "Pedido do gestor: <recado>") para o cobrador ATUAL — carteira: ligação no dia escolhido, entra em "Marcados para hoje" no topo da Fila (pedido do gestor primeiro, recado na linha) e sai no 1º registro, como todo agendamento (decisão 02/12); Externo: visita agendada com endereço e valor congelado (decisão do usuário: "como um agendamento para ele"), selo "Agend. Gerente" já existente; um agendamento em aberto por cliente bloqueia outro. (b) "Trocar cobrador"/"Dar cobrador": `assignCollectorToClients` (mesma RPC da Atribuição, acordo ativo trava), agendamento em aberto passa junto ou é cancelado, com passo "Tem certeza?" (de → para). Lista mostra selo "Pedido p/ dd/mm" enquanto o agendamento do gestor está aberto. **Etapa 3 (feita):** `filters/chanceRecuperacao.ts` — nota 0–100: pagou há ≤30 dias 40 / ≤90 dias 30; atraso ≤30 30, ≤60 25, ≤90 18, ≤180 10, ≤365 5; já pagou ≥70% das compras 20, ≥40% 12, algo 6; telefone 10. Alta ≥60, Média ≥30. Ordem "Maior valor provável de recuperar" = vencido × nota/100 (escolha do usuário); selo Alta/Média/Baixa com os motivos na dica. **Falta:** ver na tela (extensão do Chrome desconectada em 02/12) e testar um encaminhar real (grava agendamento/troca em produção); motivo de estar sem cobrador. | Alta | Médio |
| 111 | **Pagamento do app sem baixa na loja (SSÓtica)** (02/12). A importação já protegia a parcela paga no app (motivo `pago_no_app`: a rodada não reduz o que o app gravou), mas só anotava num CSV. 1ª comparação (02/12, só leitura): 40 parcelas / R$ 4.012 — 37 sem nada lançado na loja (algumas pagas no app em outubro, ainda "Em atraso" na loja, que segue cobrando e calculando juros), 2 com a loja lançando menos (o caso dos R$ 25, venda 2369), 1 sem dados; quem registrou: interno Pix 18, externo dinheiro 16, interno boleto 3, interno dinheiro 2. Decisão do usuário: mostrar em Correções › App × Sistema da loja. Migration `20261202000010`: tabela `pagamento_divergencia_erp` (último estado visto na loja, só leitura para o app), `importar_parcelas_ssotica` (corpo de produção) grava as `pago_no_app` e dá como resolvida a parcela vista na chamada que deixou de ser protegida; RPC `divergencias_pagamento` (gestor; pendentes + resolvidos 30 dias; quem/forma pelo `recebimentos_historico` origem app → `sale_payments`). Tela: tipo "Pagamento" (venda, parcela, loja, App recebeu X em dd/mm por Fulano (forma), Loja: status/recebido, sem baixa há N dias, vermelho > 7). 0010 aplicada 02/12 (check:db ok); Itapipoca rodada à mão: 2 casos (o dos R$ 25 e um de R$ 75 de 12/11 cujo pagamento do app já tinha sido estornado). **Correção rápida** (pedido do usuário, migration `20261202000011`): na linha, "Pedir baixa à loja" (WhatsApp do financeiro da configuração do acordo com a mensagem pronta; sem número, copia a mensagem; marca `enviado_loja_em/por`, segue pendente até a loja baixar) e "Estornar R$ X" (app errado: `estornar_pagamento` só da diferença, só quando o último pagamento do app na parcela tocou uma parcela só; motivo pré-preenchido editável; a linha sai na hora porque a lista compara com o recebido ATUAL da parcela); senão "Abrir ficha" (Corrigir pagamento). **Falta:** db push da 0011 + check:db antes do push do front; as outras lojas na rodada das 6h; Ciclone não entra ainda (o sync tem proteção própria, item 82). | Alta | Pequeno |
| 112 | **Agendados e painel do cobrador mais claros** (03/12, queixa do gestor e dos cobradores: "quantos agendados eu tenho, quantos tive ontem, quantos clientes acionei hoje/ontem"). Achado: o "atraso com agendamento" contava agendamento vencido como se estivesse em dia (348 de 771 em aberto já tinham passado da data em 03/12; Aline Freitas com 35 de 36, sem atividade). Decisões do usuário: nada de card novo (usar os existentes) e agendados **seguem o filtro de datas** (não "hoje/ontem" engessado). RPC `agenda_periodo(p_inicio, p_fim, p_collector)` (migration `20261203000001`, aplicada 03/12, check:db ok; testada em transação desfeita): foto de agora (em aberto = atrasados + faltam hoje + próximos) + período (agendados com data nele: feitos, remarcados, sem registro; novos marcados sem contar remarcação). Acionados continuam em `atendimentos_periodo`. Hook `useAgendaPeriodo`. **Gestor:** atalho "Ontem" no filtro (lista compartilhada com a Atribuição); card Clientes ganha o bloco Agendados (agora + período) e, na visão geral, tabela por cobrador no "ver detalhes". **Cobrador interno (Meu desempenho):** período no topo do painel; 4 cards, cada um uma pergunta — Minha meta (recebido no período, meta de hoje, ritmo e projeção do mês), O que eu fiz (acionados, conversaram, promessas, agendados no período, novos), Minha carteira (em aberto, vencido × a vencer, clientes, % inadimplente), Minha agenda (em aberto, atrasados, faltam hoje, próximos, sem agendamento). Ritmo em `filters/ritmoMeta.ts` (decisões 03/12): dia útil = seg a sex (feriado não descontado); projeção = média do mês × dias úteis do mês; bom ≥ 100% da meta, regular ≥ 85%, ruim abaixo; meta de hoje = o que faltava até ontem ÷ dias úteis restantes contando hoje. **Externo:** card Visitas = agendadas para hoje, feitas hoje, atrasadas, total em aberto. Conferido no localhost (interno, Jonathan). **Falta:** ver a tela do gestor e a do externo; celular; card **Previsão** no painel do cobrador (5º card, aprovado 03/12; mesma conta do gestor via `resumoEmpresa`; Mês = até o fim do mês). Gestor (03/12): visão dos cobradores com as mesmas 4 perguntas — Meta da equipe (ritmo, projeção, meta de hoje; sai a faixa solta do topo), O que fizeram, Carteira (com recuperação e previsão), Agenda (barra já passou/hoje/próximos + tabela por cobrador); faixa Clientes separa "agendamento atrasado" (laranja). Migration `20261203000002` (sem registro só até hoje) aplicada 03/12, check:db ok. Regra do usuário: **agendado** = data hoje ou depois; **atrasado** = data passou sem registro; nunca somados (card Agenda, Minha agenda, externo, tabela). Card Clientes sem o bloco de agendados repetido (período no ver detalhes); zeros em cinza na barra. Pendentes: promessas para hoje na Agenda, vencido por tempo de atraso. | Alta | Médio |
| 113 | **Receber pagamento mais compacto + desconto do gestor com senha** (03/12, pedido do usuário). **Tela** (só front): lista de parcelas e "Vai abater" com altura fixa e rolagem (`common/ListaRolavel`: esmaecido + seta que pulsa quando há mais embaixo); "Adiantar a vencer" e "Boleto fora de ordem?" no rodapé da lista; aviso do fora de ordem vira janela sobre o modal (espera de 10 s mantida) e, ativo, faixa vermelha no rodapé; "A cobrar" + 2 botões viram 2 cartões "Com multa e juros" × "Só as parcelas"; valor que fecha deixa o campo verde com ✓ (sai a caixa verde), na mesma linha do "+ Juros/multa"; avisos do valor num bloco com espaço menor; Conferir com cartão único "como o cliente fica" e "Conferi os valores" redondo. Paginação/slider descartados: marcar a 7ª marca da 1ª à 7ª, o cobrador precisa ver tudo. **Desconto do gestor** (migration `20261203000003`): `process_payment` (corpo de produção) passa a gravar `registrado_por_id` (antes só 10 de 5.115 pagamentos do mês tinham — no "Lançar como" não dava para saber qual gestor deu o desconto) e exige confirmação de senha dos últimos 10 min para desconto do gestor; RPC `confirmar_senha` (bcrypt de `auth.users`, 5 erros em 15 min bloqueiam) grava cada tentativa em `confirmacoes_senha` (só insere; leitura do gestor). Testado em transação desfeita (senha errada = false e registrada; desconto sem senha barrado; sem desconto passa; com confirmação grava com quem registrou; anon sem EXECUTE). Tela: janela de senha na etapa Conferir; sem internet não deixa. **Correções › Descontos**: todo desconto do mês com quem deu (gestor com cadeado / liberado por pedido / cobrador), barra por origem. Fora do escopo: aprovação de pedido de desconto e desconto de acordo pelo gestor não pedem senha. Commits `8064c0e`…`626246d`. Migration **aplicada 03/12** (`check:db` OK; `process_payment` grava quem registrou e pede senha; `confirmar_senha` sem EXECUTE para anon; `confirmacoes_senha` com RLS, sem escrita direta). **Falta push do front** — até publicar, desconto do gestor é barrado pelo banco. Falta: teste na tela. | Migration aplicada, front sem push | Médio |
| 114 | **Acordo recusado: "O desconto dos títulos não bate com o percentual informado"** (04/12, caso real: 13 tentativas seguidas, cliente da Focco com 8 títulos de ~R$ 5 mil cada com juros). Causa: o `criar_acordo` arredonda o percentual para 2 casas antes de conferir o desconto de cada título (folga R$ 0,01); a tela usava o percentual cheio do campo "Outro". Percentual com 3+ casas (ex.: digitado para fechar num total redondo — 25 mil = 35,1622%) que arredonda para baixo dá desconto maior na tela e o banco recusa; em título grande a diferença passa da folga. Reproduzido com os títulos do cliente (10/20/35/50% passam; 33,333% e o % de "fechar em 25 mil" falham). Já havia acordo gravado com 19,73999999% em 03/12. Correção só no front: `percentualDoAcordo` (2 casas) em `filters/acordoCalculo` usado na conta, no envio e na simulação; campos de % não aceitam mais de 2 casas (`limitarDuasCasas`). Sem migration. **Falta:** push e o gestor refazer o acordo. Ideia anotada (não feita): desconto em R$ / "fechar em" valor, que é o que o gestor parecia querer | Alta | Pequeno |
| 115 | **Meu desempenho para o cobrador externo** (04/12, queixa do gestor: o externo não tinha onde ver como está indo; a antiga aba "Metas" com gráficos estava inacessível desde que o App passou a abrir sempre na Minha Carteira). O mesmo painel do interno (`MeuDesempenho`, 5 cards e período Hoje/Ontem/Semana/Mês/calendário) no topo da Minha Carteira do externo, com prop `externo`: Minha meta ganha "Visitas no mês" (feitas × `monthly_goals.visits_goal`, mesma regra de visita feita da meta antiga); textos falam em visita; "Sem agendamento" vira "Sem visita marcada" (vencido e nenhuma visita `agendada`; atrasada conta como marcada). Carteira em vencido × a vencer por `clientBalanceSplit`. Clique nos cards só rola até a lista (a lista do externo não tem os filtros da carteira do interno). Sem migration (atendimentos e agenda já contavam visita presencial). Falta: teste na tela com um externo, push; depois remover o código morto da aba "Metas" antiga. | Front feito, sem push | Pequeno |
| 116 | **Acordo de título da Focco 01 renegociado na Focco 02 aparecia como recebido** (04/12). A Focco 01 não gera mais títulos; orientação da StormSystem ao financeiro: (1) baixar o original na Focco 01 em DINHEIRO no CAIXA GERAL, com observação "renegociação Focco 02"; (2) criar na Focco 02 um título-ponte "RENEG0…" com o principal (os juros do acordo ficam em `fncrt_valortaxajuromulta`); (3) renegociar o título-ponte na Focco 02 com a forma 100 (títulos tipo 20 das parcelas). O passo 1 entrava no sync como recebimento: original "Pago" e Recebido de 03/12 R$ 18.316 maior. Dois casos, ambos de 03/12: baixa 7429 (R$ 13.066, título-ponte RENEG03129 ainda sem o passo 3 — por isso o 3129 aparece "Pendente" na Ficha até o financeiro terminar) e baixa 7425 (R$ 5.250, completo: RENEG0312 → baixa 1078 forma 100). Corrigido classificando as duas como `renegociado` em `ciclone_baixas_classificadas` (migration `20261204000001`, só dados, aplicada 04/12 e registrada); vale na próxima rodada do sync. **Pontos para o financeiro/StormSystem:** os dois casos usaram tipos diferentes no título-ponte (121 Outras entradas × 1 Contas a receber); a baixa em dinheiro no Caixa Geral põe na Focco 01 um caixa que não entrou (e o título-ponte da Canindé tem contrapartida no Caixa Geral da Focco 02) — conferir com o contador se não deveria ser uma conta entre empresas; no 2º caso a entrada de R$ 120 por PIX aparece baixada nas duas empresas (TIT031226 na Focco 01 e parcela 1 na Focco 02) — possível duplicidade. **Falta:** conferir a rodada do sync (original vira Renegociado); **Reconhecimento automático (04/12):** `sync_financeiro.py` (`QUERY_RENEGOCIADO_OUTRA_EMPRESA`) marca como renegociado a baixa em dinheiro no Caixa Geral quando o mesmo cliente tem, na outra empresa, título emitido de 3 dias antes a 7 dias depois, com o mesmo valor, baixado pela forma 100. Sem o "baixado pela forma 100" a regra pegaria 27 casos de pagamento em conta errada (cliente pagou PIX na outra empresa, dinheiro de verdade); com ele, no histórico todo, só 7425 e 7429. Classificação manual vale mais; falha na consulta não derruba o sync. Dry-run 04/12: 2 achados (já classificados); com a tabela vazia acha os dois; com 7429 marcada "dinheiro" respeita. Entre a baixa na Focco 01 e a renegociação na Focco 02 a baixa ainda conta como recebida. | Classificação aplicada + regra automática no sync | Pequeno |
| 117 | **Metas contra a inadimplência por cobrador** (05/12, conversa com o usuário: "qual meta o cobrador teria para diminuir a inadimplência?"). Decisões: a meta de recebido (R$) **continua**; entram duas metas como **sugestão** no painel do gestor e acompanhamento no do cobrador — (1) **Parcelas do mês**: do que venceu no mês, quanto foi pago até o fim do mês (meta = % da equipe); (2) **Atrasados recuperados**: recebido de clientes já atrasados (3+ dias) no início do mês, limitado ao saldo em atraso deles; meta = saldo do cobrador por faixa (3–30/31–90/91–365/>1 ano) × taxa da equipe na faixa, +20% (ou a média dele, se maior). % de inadimplência fica como termômetro, não meta. Cobrador não escolhe faixa (Fila/Distribuição são do gestor), por isso a idade do atraso não vai na tela dele. Achados: recuperação calculada por `BANCO_DADOS.data_de_recebimento` (só a última baixa) subestima muito — usar os pagamentos; `venda_n` se repete entre clientes (3.691 vendas) — ligar pelo documento. **Etapa 1 (feita, sem tela):** RPC `metas_cobranca_mes(p_mes, p_collector)` (migration `20261205000001`, **falta db push + check:db**) + contas em `filters/metasCobranca.ts`. Nov/2026: taxas da equipe 58% / 15% / 1,1% / 0,1% por faixa; parcelas do mês 46%. **Etapa 2 (feita, falta ver na tela):** painel do cobrador ganhou a linha **Inadimplência** com ▲▼ desde o fim do mês passado (foto de 12 meses, mesma conta da aba). O card **Metas contra o atraso** chegou a entrar no painel do cobrador e **saiu no mesmo dia** (usuário 05/12: não faz sentido o cobrador ver); as metas sugeridas ficam só para o gestor (etapa 3), e o hook `useMetasCobranca` fica pronto para ela. Referência da meta = equipe no **mês anterior** (com o mês corrente a meta começava quase zero). Recebido da RPC em dez bateu com o card Minha meta (R$ 3.065). **Etapa 3a (feita, vista no localhost 05/12):** Resumo › Por cobrador ganhou o card **Metas contra o atraso** em cada cobrador (% da meta de recuperação sugerida, recuperado × meta, parcelas do mês pagas × média da equipe; faixas de atraso no ver detalhes), só para o gestor. Também 05/12: card Previsão de volta na visão geral da equipe (3+3). **Etapa 3b (feita, vista no localhost 05/12):** cor do card pelo ritmo (meta × dias passados do mês, tracinho "esperado hoje"); "Se bater a meta, inadimplência X% → ≈ Y%" no ver detalhes; aba Inadimplência ganhou **Atrasou × Recuperou** por cobrador no mês (atrasou = parcelas do mês não pagas; recuperou = de clientes já atrasados; saldo ▼/▲); card Clientes da equipe em 2 colunas (rótulos cortavam). Limite conhecido: no começo do mês o "atrasou" inclui parcelas vencidas há poucos dias. **Próximas:** 3) gestor › Resumo › Por cobrador (metas sugeridas, perfis 2×2, quanto valeria) e › Inadimplência (atrasou × recuperou); 4) configuração em Usuários e, depois de 1–2 meses, comissão. Exemplo visual: artifact "Inadimplência — visão do cobrador e do gestor". | Média | Médio, em etapas |
| 118 | **Datas Programadas: Excel, inativos e trava do externo** (07/12). Excel em Acompanhamento de Visitas › Datas Programadas (abas Por cidade/Por dia, só dia do mês, arquivo com o nome do cobrador do filtro; `f19469f`, `94b75de`); cobrador inativo some da aba (`12d8bdc`). Revisão: as datas só SUGERIAM o dia, não travavam nada. Decisão do usuário: trava que liga/desliga em Configurações › Agendamento (nasce desligada); ligada, o externo só agenda nos dias cadastrados da cidade/bairro (bairro com regra própria → ela; senão a da cidade inteira; sem dia cadastrado → livre) e remarcar fora deles vira pedido ao gestor (Pedidos › Reincidentes, motivo `fora_dia_programado`, Autorizar/Recusar; status novo `recusado`; não vai para SPC); gestor livre. Migration `20261207000001` (configuracoes_sistema + histórico, `definir_configuracao_sistema`, `dias_programados_visita`, `visita_fora_dia_programado`, trigger `agendamento_dia_programado` só quando quem grava é `collector`, e corpos de produção de `reagendar_visita`/`pedir_autorizacao_remarcacao`/`decidir_caso_gestor`). **Falta db push + `npm run check:db` + teste na tela (ligar, agendar fora/dentro do dia, remarcar fora → pedido → autorizar/recusar).** | Média | Médio |
| 119 | **Datas Programadas viram grade cidades × dias** (07/12, pedido do usuário: "montamos manualmente"). Achados (Francisco): Crateús (56 clientes) sem dia, cidades com 1–5 clientes ocupando dias, só 19–24% das visitas no dia certo. Feito (`RoteiroDatasProgramadas.tsx` no lugar do `AllowedVisitDatesManager`, mesma aba): grade por cobrador externo ativo (cidades da carteira com clientes/vencido; clique ou arraste; bairro abre pelo selo "N bairros" e ganha dia separado), calendário do mês ao lado, filtros (sem dia, com dia, visita fora do dia, bairro com dia separado, cidade sem cliente, busca), resumo (cidades com dia, sem dia, visitas no dia certo 90 dias), "Montar dias automaticamente" (`utils/roteiroDatasProgramadas.ts`: dias ∝ vencido ou clientes, espalhados 1–28, máx. N cidades/dia, cidades visitadas juntas desempatam; ajuste por cidade e "não mexer"; só cidade inteira) e **rascunho**: nada grava até "Salvar alterações" (revisão do que entra/sai, aviso ao trocar de cobrador/fechar a página). Independência apagada sem querer no teste (borracha gravava na hora) e restaurada 07/12 (1, 23, 24, 30). Depois: proposta divide cidade grande por bairro (pergunta 4, `dividirPorBairros`: cidade com 2+ dias, cada bairro vai num dia só dentro dos dias da cidade, equilibrando clientes por dia e juntando bairros visitados juntos; cliente sem bairro segue a cidade) + botão "Dividir os bairros nos dias da cidade" fora da proposta + opção "Não trabalha no fim de semana" (sábados/domingos do mês da grade; dia do mês muda de dia da semana a cada mês) + rascunho sobrevive à troca de aba + contador "− N dias +" por cidade na proposta (gestor fixa a quantidade; a montagem refaz o resto em volta) + quadradinhos e cor fixa por cidade. Conflitos (07/12): coordenadas IBGE em `src/data/municipiosCoord.ts` (lista pública kelvins/municipios-brasileiros); montagem automática nunca põe no mesmo dia cidades a mais de 60 km (regra do gestor: dentro disso, sem limite de cidades — pergunta "quantas cidades por dia" saiu), prefere dias com visita já agendada e dá 2+ dias a cidade/bairro com mais de 30 clientes; no manual, avisos (aviso na hora ao marcar, ⚠ na linha, rodapé vermelho, bloco "Atenção antes de salvar"): cidades longe, agendadas fora dos dias, bairro fora dos dias da cidade, dias 29–31, +30 clientes com 1 dia + linhas sutis na grade. Sem push; falta o usuário testar salvar. | Média | Médio |
| 120 | **Rota do cobrador (fase 1)** (07/12): botão "Ver a rota" embaixo do calendário das Datas Programadas abre mapa (Leaflet + OpenStreetMap) com a sede de cada cidade (IBGE, nunca endereço de cliente). Dia a dia: rota ideal (plano, ordem mais curta a partir da cidade de saída) × rota dos agendamentos, "agendado fora do plano", clientes por cidade (vencido × a vencer). Mês inteiro: rota de cada dia, km do mês e alerta de dia com cidade a mais de 60 km. km = linha reta × 1,3, 60 km/h. Cidade de saída por cobrador: tabela `rota_saida_cobrador` + RPC `definir_saida_rota` (migration 20261207000002, aplicada 07/12, check:db ok; sem saída escolhida, sugere a cidade com mais clientes). Fases seguintes: 2 estradas reais (OpenRouteService), 3 bairros no mapa (pelo nome do bairro), 4 GPS da visita realizada. | Média | Médio |
| 121 | **Regras do acordo: desconto só em multa e juros, acréscimo de parcelamento e limite de parcelas** (07/12). Decisões do usuário: (1) desconto só sobre multa e juros para **todos** os perfis, gestor inclusive (antes só o externo; os outros davam % sobre o total). Acordos antigos ficam como foram feitos; `criar_acordo` recusa `desconto_base` 'total' em acordo novo; `pedir_desconto_acordo` calcula o R$ do pedido sobre multa e juros. (2) **Acréscimo de parcelamento:** da 7ª parcela em diante (contada depois da entrada; até a 6ª nada) cada parcela paga multa % sobre o valor dela + juros simples % a.m. pelos dias desde a 6ª parcela; o desconto não incide no acréscimo. O gestor controla parcela de corte, multa e juros em Configurações › Acordos › Parcelamento (começam **0%**: sem preencher, não há acréscimo). (3) **Máximo de 24 parcelas fora a entrada** (configurável). Congelado em `acordos.acrescimo_*_aplicado` e por parcela em `acordo_parcelas.valor_base/acrescimo_multa/acrescimo_juros`; `valor_parcela` segue sendo o devido (base + acréscimo), então o pagamento do acordo não mudou — o acréscimo entra na parte de encargos da imputação proporcional. O banco refaz a conta do acréscimo e recusa se não bater. Tela: simulação e Fazer acordo mostram o acréscimo por plano, no total, no rodapé, por parcela e no Termo. Migration `20261207000005`. | Feito 07/12; migration aplicada (check:db OK) e publicado `e6bfab7`; falta gestor preencher os % + teste na tela. **Revisto 07/12 (`0a22de0`, migration `20261207000006` aplicada, check:db OK):** plano com 7+ parcelas (fora a entrada) paga acréscimo em todas as parcelas, juros desde a entrada; botão WhatsApp da proposta na simulação e no Fazer acordo | Médio |
| 122 | **Resumo Geral: totais, Sem cobrador e clientes por cobrador; aba Atraso recente na Atribuição** (07/12). Tabelas Por cobrador e Por loja ganharam linha **Total** no fim (clientes contados 1 vez; dinheiro e agenda somam). Por cobrador: coluna **Clientes** (devem: em atraso + em dia) e linha **Sem cobrador** (cliente sem parcela com saldo na carteira de ninguém, mesma regra do resumoEmpresa). Atribuição › **Atraso recente**: a lista do Maiores devedores filtrada por "venceu há até N dias" (padrão 10; atraso = parcela vencida mais antiga) + filtro especial **1ª parcela não paga** (`primeiraParcelaNaoPaga` em `filters/clientStatus`: parcela 1 vencida sem nada recebido; parcial conta como pago; acordo ativo não entra), também no Maiores devedores. | Feito e publicado 07/12; falta conferir na tela | Pequeno |
| 123 | **Contatos, apelido e endereço pelo cobrador** (08/12, pedido do usuário: "o cobrador poder adicionar apelido, e-mail, telefone" + revisar a lógica do endereço; decisões: cobrador marca contato como "não usar"; endereço do app vale mais que o do ERP). **Etapa 1** (`79defa4`, migration `20261208000001`): `enderecos_historico` tinha a política ampla (`authenticated_full_access`) — qualquer logado lia todos os endereços e podia alterar/apagar o histórico direto, pulando a trava de carteira; agora leitura gestor/dono, escrita só por função, gatilho impede alterar/apagar, índice único de 1 atual (11 duplicados de 24/07 corrigidos), colunas `origem` (app/erp/importacao; antigas por heurística), `alterado_por`, `motivo`; `update_client_address` com trava por cliente, normalização, ignora endereço igual e motivo; sobrecarga antiga de 7 args removida. Tela: motivo obrigatório, quem informou/quando, aviso ao gestor quando o app difere do sistema da loja, Ficha minimiza; selo "Novo endereço" ignora 1º endereço de importação; `CollectionTable` lia só 1.000 endereços (sem paginar) — usa o mapa do contexto. **Etapa 2** (`e45eb0d`, migration `20261208000002`): `clientes_contatos` (telefone/e-mail por linha, de quem é, WhatsApp, autor; "não usar" com motivo, nunca apaga; número da loja marcado vira linha `origem=cadastro`), `clientes_cadastro_alteracoes` (apelido), RPCs `adicionar_contato_cliente`, `invalidar_contato_cliente`, `definir_apelido_cliente`. Ficha › Dados redesenhada em cards (cliente com apelido editável e idade; contatos loja+app numa lista com ligar/WhatsApp/e-mail; endereço; dados do Ciclone) — antes `celular1`, `celular2` e e-mail nem apareciam. **Etapa 3** (`c34c162`, migration `20261208000003`): o endereço travava no histórico e mudança do Ciclone nunca chegava (112 divergentes em 08/12); gatilho em `BANCO_DADOS` grava o endereço da parcela mais recente como atual (origem erp) quando o endereço de parcela muda/chega diferente, exceto se o atual veio do app; acerto inicial só onde a última venda é posterior ao histórico. **Etapa 4** (migration `20261208000004`): faixa de identificação larga na Ficha com campos sempre visíveis em caixa cinza ("Não informado"/"Não se aplica"), Contatos | Endereço com mesma altura; cliente da SSÓtica mostra Código na SSÓtica (já havia `codigo_cliente_ssotica`), Loja de cadastro no lugar de Região e a observação da SSÓtica (`clientes.loja_cadastro_ssotica`/`observacao_ssotica`, espelho preenchido por `scripts/ssotica/clientes_ssotica.py`, que também preenche apelido só onde está vazio, ≥3 letras e diferente do nome — relatório 08/12 sem gravar: 1.782 apelidos). Observações do cobrador: `clientes_observacoes` (não apaga; quem escreveu ou gestor tira da lista), RPCs `adicionar_observacao_cliente`/`remover_observacao_cliente`, aba Observação no modal único e card na Ficha. 0004 aplicada 08/12 (check:db OK); `clientes_ssotica.py --gravar` 08/12: 15.061 clientes (loja de cadastro 15.061, observação 454, apelido 1.823); tarefa passa a ser diária 7h30 (a de 26/11 falhou na exportação, passageiro). **CPF provisório × real** (migration `20261208000005`): 1 cliente tinha 2 cadastros (provisório 000.000..., controle interno, e o real vindo de venda nova) e a sincronização recusou o Cliente ID repetido — parcelas passam para o CPF real, Cliente ID vai junto, cadastro provisório fica sem parcelas, registro em `clientes_unificacoes` (só inserção). Leitura dos 347 provisórios: só esse confirmado pela SSÓtica; 25 coincidem só pelo nome (6 na mesma loja) — não mexidos, conferir com a loja. **Falta:** testar na tela; contatos do app ainda não entram nos botões Ligar/WhatsApp da Fila/Carteira (só na Ficha); syncs/importação ainda gravam apelido sem histórico. | Feito 08/12 (`79defa4`…`d272bc7`, inclui modal único de cadastro e ações em círculos); migrations aplicadas 08/12, `check:db` OK, acerto inicial gravou 53 endereços do ERP, 0 duplicados; falta push e testar na tela (cobrador e gestor) | Médio |
| 124 | **Cheque: "Manter na cobrança" nas Sugestões** (08/12, pedido do gestor: "cheques para manter na cobrança"; complemento do item 87). A lista de Sugestões (pagou em cheque no Ciclone em 24 meses) só tinha "Marcar Paga em cheque"; quem não era cheque ficava lá para sempre. Agora botão **Manter na cobrança** (um clique, só gestor): o cliente segue com o cobrador (nada muda na carteira) e vai para "Mantidos na cobrança" (link no topo das Sugestões, com quem/quando e "Voltar às Sugestões"). Volta sozinho se o Ciclone trouxer baixa em cheque mais nova que a vista na dispensa. Banco: migration `20261208000011` — tabela `cheque_sugestao_dispensas` (só INSERT, RLS leitura `authenticated`), RPC `dispensar_sugestao_cheque` (guard `IS DISTINCT FROM 'manager'`), `painel_cheques` com grupo `dispensada` (corpo de produção; reaproveita marcado_em/por/motivo, tipo de retorno igual). Testada em transação desfeita como gestor: dispensa, 2ª dispensa recusada, cheque novo volta à sugestão, voltar, sem login recusado. **Publicado 08/12** (`f7cb249`). Visto na tela como gestor (celular, 375 px): manter → sai das Sugestões e vai para "Mantidos"; voltar → retorna. Data de "mantido em" corrigida no `2955149` (mostrava o dia seguinte depois das 21h). | Baixa | Pequeno |
| 125 | **Acordo: o gestor define a quantidade de parcelas** (08/12, resposta do usuário sobre a calculadora do acordo: regras do item 121 corretas; o limite de 24 do padrão continua para os cobradores). Simulação e Acordo ganham, só para o gestor, "Outra quantidade de parcelas (gestor)": digita N e o plano entra na lista mesmo acima do limite do padrão e da parcela mínima (sem teto, decisão do usuário). Componente `common/OutraQuantidadeParcelas`; a quantidade da Simulação do gestor segue para o Acordo. Banco: migration `20261208000012` — `criar_acordo` (corpo de produção) só recusa acima do limite quando quem está logado não é gestor (vale também "em nome de" cobrador, item 41). Testada em transação desfeita (compila, condição nova). **Publicado 08/12** (`8e05006`). Visto na Simulação como gestor: 36× entra na lista e fica escolhido. **Falta:** gravar um acordo real acima de 24x como gestor e conferir a recusa como cobrador. | Média | Pequeno |
| 126 | **Financiado: safra das vendas a prazo — Etapa 1** (08/12, pedido do Fábio; respostas dele: financiado = carnê/boleto/promissória e cheque pré-datado; cartão conta como à vista; olha por safra e por vencimento). Aba nova **Financiado** no Resumo Geral (leve, período próprio 12/24/36 meses de venda + filtro de loja): cards Financiado (barra pago / a vencer / vencido / desconto), Sem pagar (% do que venceu, 3+ dias, regra da inadimplência) e A receber (próximos 6 meses + vencido da carteira); barras "sem pagar por quantidade de parcelas" (1x…6x, 7–9, 10–12, 13+) e tabelas por mês da venda e por loja (% cinza = safra recente). Venda = Ciclone documento+título (tipos 1 e cheques 2–5; renegociação 20, agrupado e cancelado fora); SSÓtica loja+documento+venda_n só "Venda Crediário". Mês = `data_lancamento`. RPC `safra_financiado` (migration `20261208000013`, só gestor), testada em transação desfeita: 24 meses = 7.496 vendas, R$ 11,0 mi, 15,3% sem pagar; 1x 3,2% × 10–12x 24,4%; ~1,3 s. **Publicado 08/12** (`ba3ba45`), visto no computador, celular e escuro; chips de período não quebram mais (`2955149`). **Etapa 2** (faturamento cartão/à vista × financiado por loja) precisa de extração nova do Ciclone e da SSÓtica. | Alta | Médio |
| 127 | **Contas a receber por faixa de atraso** (08/12, anotações: "incluir rec por faixa histórico", urgente; feito com o usuário fora, a pedido dele). No fim da aba Contas a receber: (1) **Atraso de hoje por faixa** — vencido × a vencer e o vencido em 1–30 / 31–60 / 61–90 / 91–180 / 181–365 / +1 ano (foto de hoje, filtros de loja e cobrador); (2) **Recebido por faixa de atraso** — dinheiro que entrou no período, por mês, pela idade do atraso no dia do pagamento (em dia/antecipado … +1 ano), com % do mês. RPC `contas_receber_faixas` (migration `20261208000014`, só gestor; mesma base/filtros de `contas_receber_periodo`). Testada em transação desfeita: set–dez recebido R$ 1.293.647,62 e a receber R$ 5.706.381,15 = exatamente os totais da aba. Limite: parcela paga em partes conta na data da última baixa (igual ao BI). **Publicado 08/12** (`cad90cf`), visto no computador, celular e escuro (total recebido bate com a tabela de cima). | Média | Pequeno |
| 128 | **Modo escuro: cor com transparência não aparece** (08/12, achado no teste do item 127). As cores `dark-*` do `tailwind.config` são `var(--dark-…)` sem `<alpha-value>`, então o Tailwind não gera `dark:bg-dark-bg/40`, `dark:border-dark-border/40` etc.: no escuro o elemento fica com a cor clara (linhas brancas). Corrigido só na tabela do Contas a receber (`2955149`, cor sólida). **Falta:** ~26 usos espalhados (ex.: Por loja) — correção global: variáveis em canais RGB + `rgb(var(--dark-bg) / <alpha-value>)`; propor antes. | Baixa | Pequeno || 129 | **Pagamento de acordo: o gestor escolhe para quem conta** (09/12, caso real: gestora fez acordo de cliente da carteira de outro cobrador — acordo ficou no nome dele, certo, mas a entrada foi creditada a ela, porque `registrar_pagamento_acordo` gravava `collector_id` = quem clicou). Decisão do usuário: o gestor decide na hora (responsável do acordo ou ele mesmo). **Etapa 1 (banco)**, migration `20261209000001` (aplicada 09/12, check:db OK): `registrar_pagamento_acordo` ganha `p_credito_para` (sem ele, como antes; só gestor escolhe, e só responsável do acordo ou ele mesmo; autor segue em `registrado_por_id`); `corrigir_credito_pagamento_acordo` (só gestor, motivo obrigatório; leva os estornos ligados juntos; valor/data não mudam) com histórico só-INSERT em `acordo_pagamentos_credito_correcoes`; gatilho trava troca de `collector_id` fora da RPC. Levantamento: 4 lançamentos em acordos do mesmo cobrador creditados à gestora (líquido R$ 3.620; um par 500/−500 de acordo cancelado). **Etapa 2 (front, commit seguinte, sem push):** `EscolhaCreditoAcordo` (nada marcado) na entrada do `AcordoModal` (gestor com acordo em nome do cobrador) e no Pagar do `AcordoDetailModal` (acordo de outro); seção "Pagamentos e para quem contam" (só gestor, também em acordo cancelado) com **Trocar** + motivo. Acordo no nome do próprio gestor: conta para ele, sem pergunta. tsc ok, lint sem aumento; **tela não vista** (Chrome da extensão não abre o localhost). **Falta:** Etapa 3 (gestão corrige os 4 pelo Trocar), Etapa 4 (teste). Fora do escopo, item próprio: `acordo_pagamentos` tem RLS `authenticated_full_access` (qualquer logado escreve direto). | Alta | Médio |

| 130 | **Detalhe do acordo reorganizado** (09/12, pedido do usuário: "informações muito espalhadas"; feito como recomendado). Cabeçalho com responsável, quem criou, data, forma e motivo do cancelamento; **um quadro de dinheiro** (total, barra Pago/Vencido/A vencer via `clientBalanceSplit` + `SaldoAberto`, próxima parcela) no lugar de "Valor negociado"/"Títulos" e do "Saldo em aberto" vermelho; **uma lista de parcelas** (entrada = #1; paga/vencida há N dias/a vencer; Pagar; gestor vê "conta para" + Trocar em cada pagamento; com mais de 2 pagas, elas se agrupam) no lugar da faixa da entrada, quitadas, pendentes e da seção de pagamentos do item 129; títulos de origem fechados (uma vez só); Ciclone/SSÓtica numa linha compacta no fim ("não lançado" em cinza, explicação na dica). Rodapé fixo [Voltar][Cancelar acordo]. Só tela, sem banco. tsc/lint ok; **tela não vista** (Chrome da extensão não abre o localhost). | Média | Médio |
| 131 | **Calendário do cobrador externo: visitas do dia por local** (10/12, pedido do usuário). O dia abre em **Cidade > Bairro > Endereço** (alfabético em cada nível, sem diferença de acento/maiúscula; vazio no fim); um ícone só (casa) aplica essa ordem, saíram os de Endereço (pin) e Cidade; Nome e Valor continuam. Pílulas com clientes por cidade acima da lista (da maior para a menor): tocar filtra a cidade, tocar de novo volta a todas; trocar de dia limpa. Com a cidade escolhida e mais de um bairro, as outras cidades somem e aparecem embaixo pílulas menores dos bairros, que quebram em linhas. Cabeçalho do calendário no celular em duas linhas (título e atrasadas; mês), pois saía da tela. Ordem, filtro e card usam o mesmo local (`utils/visitasPorLocal`: cadastro atual, senão o gravado na visita; antes a ordem usava só o gravado). Vale também quando o gestor abre o agendamento do cobrador (mesma tela). Só tela, sem banco. **Card da visita mais baixo** (10/12, pedido do usuário): endereço com número e complemento na linha inteira, Bairro/Cidade e Saldo/atraso em duas colunas também no celular, botões 2×2 (uma linha na tela larga). "Valor Pendente" virou Vencido × A vencer (`clientBalanceSplit` + `SaldoAberto`) e o número de parcelas em atraso segue a mesma regra (`clientOverdueInstallmentCount`); a ordem por valor também. tsc ok, lint sem aumento; **tela não vista**. **Revisão da página** (10/12, pedido do usuário): contagem de atraso do `CollectionContext` (gravada em `scheduled_visits.overdue_count`) pela mesma regra; aviso do desfecho com a situação nova; visita de cliente já quitado pode ser concluída; falha ao salvar avisa; avisos de data apareciam atrás do modal e o de conflito não fechava; data recusada volta para a confirmação com os clientes marcados; confirmação lista todos os escolhidos; mês não pula no dia 31; trocar de mês não baixa as visitas de novo; motivo legível na observação; motivos só do canal presencial; cancelamento recusado aparece no card; "Não Localizado" avisa que sai da carteira; lista de agendar em Cidade > Bairro > Endereço com Vencido × A vencer; sem `alert()`; código morto removido. **Falta:** conferir na tela; visitas antigas seguem com o `overdue_count` antigo gravado. | Média | Pequeno |
| 132 | **Agendar pelo roteiro: "Só os atrasados" × "Carteira inteira"** (10/12, pedido do gestor). Só os atrasados: remarca a visita atrasada, nada mais. Carteira inteira: remarca também a visita futura que está **fora** dos dias do roteiro e cria visita para quem tem valor vencido e está sem nenhuma (não visitado há 30 dias). Nunca muda: visita de hoje e futura que já cai num dia do roteiro. "Manter as datas que o cliente pediu" vem marcado (motivo `pediu_outra_data` na visita de origem). Aviso na prévia e segunda confirmação quando muda visita futura. "Para você resolver" ganhou a atrasada de quem já tem outra visita (antes ficava de fora sem aviso). Só tela: usa a mesma RPC `reorganizar_visitas_roteiro`. Levantamento 10/12 (só leitura): 42 atrasadas; 436 futuras, 266 já em dia do roteiro e 170 fora (25 pedidas pelo cliente). **Falta:** ver na tela e usar de verdade. | Alta | Pequeno |
| 133 | **Relatório do Caixa: cobrador no nome do arquivo** (10/12). Com um cobrador marcado no filtro, Excel e TXT saem com o nome dele (`Relatorio_Caixa_Francisco_2026-11-01_a_2026-11-30.xlsx`); com vários, "N_cobradores"; sem filtro, como antes. Corrigido junto: pagamento lançado por gestor passava pelo filtro de cobrador (5 lançamentos desde 01/11) e saía no relatório de qualquer um. Sem filtro, continuam aparecendo. **Arquivos refeitos** (Excel, TXT e impressão, `utils/relatorioCaixa` + `utils/planilhaXlsx`, que grava .xlsx com estilo via `fflate`; a SheetJS gratuita não grava cor): aba nova "Clientes" com Vencido × A vencer uma vez por cliente e situação; saíram "Total da dívida", "Total pago" e "Pendente" por pagamento, que repetiam a mesma dívida (100 de 567 linhas desde 01/11). Loja agora é a da venda paga (antes, a da 1ª parcela do cliente); datas são datas; clientes contados por documento. **Falta:** conferir com dado real; a tabela da tela ainda mostra "Dívida"/"Pendente" por venda. | Média | Médio |
| 134 | **Filtro de cobradores separado por categoria, em todas as telas** (10/12). `common/FiltroMultiplo` recebe o `tipo` e agrupa com `agruparPorPerfil` (Externo, Interno, Terceirizado, Jurídico); tocar na categoria marca/desmarca todos dela. Vale no Resumo (2 filtros), Contas a receber, Cobranças (`CobradorOptions`) e Relatório do Caixa, que deixou de ter cópia própria do filtro. Com um só marcado, o botão mostra o nome. **Falta:** ver na tela. | Média | Pequeno |
| 135 | **Histórico da ficha mostra os pagamentos do Cedrus** (10/12). A importação gravou quem recebeu (`sale_payments`), mas não mexeu na parcela; o Histórico só lia `recebimentos_historico`. `utils/pagamentosCedrus` liga cada um à baixa da mesma venda (mesma data ou até 5 dias) e mostra "No Cedrus: valor, data, quem recebeu" junto dela; sem baixa, linha própria. Só leitura. **Falta:** ver na tela. | Média | Pequeno |
| 136 | **Extrato da dívida salvava como "Unknown"** (10/12). O PDF abria cru numa aba (`blob:`), sem nome de arquivo; o "Extrato pelo WhatsApp" já saía certo. `utils/abrirPdf`: no computador, aba com "Baixar PDF" (nome certo) e "Imprimir"; no celular, baixa direto. Falha ao gerar agora avisa na tela (antes a aba só fechava). **Falta:** ver no celular de verdade. | Média | Pequeno |
| 137 | ~~**Travas do agendamento: "Liberar até uma data"**~~ — feito, publicado 10/12 (`dc8432a`). Em Configurações › Agendamento o gestor escolhe uma data (padrão: fim do mês; até 180 dias) e as travas voltam sozinhas depois dela; dá para mudar a data ou encerrar antes. Decisões do usuário: solta as duas travas que mandam ao gestor, Datas Programadas **e** limite de 3 remarcações (esta gerou 45 pedidos desde 26/11; a das datas, 3 desde 07/12); vale a data da **visita** (marcada em dezembro para janeiro segue a regra normal). Vale para todos os cobradores. Continuam: 60 dias, contador de remarcações. Pedido pendente é encerrado sozinho se o cobrador remarcar durante a liberação. Regra: `travas_agendamento_liberadas` (migration `20261210000001`), espelho `config/travasAgendamento.ts`; `hooks/useTravasAgendamento` relê ao abrir a tela e ao voltar ao app (antes, uma vez por sessão). Migration testada em Postgres em memória. Migration aplicada 10/12, `check:db` OK. Uso: o gestor escolhe a data na tela. Em janeiro, quem passou de 3 remarcações volta a pedir autorização. Tela refeita no mesmo dia (pedido do usuário: explicação confusa, sentido do liga/desliga, gravava sozinha): opções com nome ("Dias programados": Obrigatórios × Só sugestão; "Período livre": Sem × Livre até uma data), quadro do que o cobrador pode fazer até a data e depois, e barra Salvar/Descartar. | Alta | Médio |
| 138 | **"Pago na loja" contado em dobro** (11/12, achado ao desfazer um estorno feito por engano). Conferidas as 327 atribuições aprovadas contra as baixas: 75 parcelas de novembro (R$ 19.187,11: José 16, Monalisa 44, Jonathan 15) já contavam pela importação do Cedrus; 4 do José (R$ 4.355,98) são "Outras entradas" do Ciclone (tipo 121, registro do PIX no caixa, gêmeo da baixa da parcela original que ele já tinha lançado no app). Causa: `atribuicao_bloqueio_parcela` só olhava `recebimentos_historico`, onde nenhum dos dois aparece. **Etapa 1 (feita, dados):** 75 desfeitas por parcela (`desfeita_*`, com motivo; nada apagado; não usar o Desfazer da tela em lote misto, ele desfaz o lote inteiro); estorno por engano anulado com Ajuste Administrativo. Novembro: José 86.439,94, Monalisa 32.846,26, Jonathan 21.784,45. **Etapa 2:** migration `20261211000001` (dois bloqueios novos na função única; simulada em produção com rollback: barra 78 das 79 — a outra teve o Cedrus estornado e já passou dos 30 dias — e nenhuma das corretas) + telas separam a parcela desfeita da que vale no mesmo pedido. **Etapa 2 aplicada e publicada** (`3842831`). **Etapa 3 (dados, 11/12):** as 4 do José desfeitas (a observação no Ciclone confirma: PIX caiu na conta da outra empresa, "CLIENTE PAGOU O VENCIMENTO… FOCCO 01"; novembro dele = 82.083,96) e −R$ 102,03 de juros lançados a mais pelo Jonathan em 02/12 (loja baixou 250,00, app contava 352,03). **Etapa 4: "Desfazer estorno"** em Corrigir pagamento (migration `20261211000002`: RPC `desfazer_estorno`, registro novo positivo com `estorno_de` + `desfaz_estorno`; devolve às parcelas o que o estorno tirou, até o saldo em aberto; liga os dois ajustes manuais de 01/12 e 11/12 ao estorno, e com isso a trava também pega o caso que escapava). Simulada com rollback: 60 pagamentos reais estornados e desfeitos voltaram ao mesmo valor e status. Aviso na tela ao estornar pagamento do Cedrus. `db push` e push feitos em 11/12 (`f07e9f0`). **Etapa 5 (11/12): recebido da EMPRESA.** PIX na conta da outra Focco gera título avulso (tipo 121 "Outras entradas" e, de mai a out/2026, tipo 16 "Transferência entre contas") além da baixa da parcela original; somavam os dois. `sync_financeiro.py` (`casar_entradas_outra_empresa`) reconhece a baixa gêmea (mesmo cliente, outra empresa, mesmo valor com ou sem juros, até 7 dias; até 45 se a gêmea foi no CAIXA GERAL) e grava o avulso como `agrupado`; a parcela original segue recebida. 5 baixas com valor digitado diferente classificadas à mão em `ciclone_baixas_classificadas` (fonte `entrada_repetida_2026_12_11`). Resultado: 156 títulos, −R$ 141.872,28 no recebido da Focco em 2026 (jan 1.457,00; fev 5.562,58; mar 19.607,31; abr 25.170,89; mai 23.098,36; jun 17.581,51; jul 13.279,03; ago 8.131,09; set 15.667,50; out 6.191,03; nov 4.655,98; dez 1.470,00). Recebido dos cobradores não muda; a meta sugerida "parcelas do mês" do José em nov vai de 59,0% para 57,4% (não paga comissão). Avulso sem gêmea segue recebido. **Etapa 6 (11/12):** mais 6 avulsos conferidos no extrato do cliente e classificados à mão (2-41, 2-668, 1-6612, 1-6675, 1-6994, 2-728; −R$ 3.690,28, total 162 títulos e R$ 145.562,56); pagamento de 11/11 lançado duas vezes pelo Jonathan estornado pela RPC (R$ 112,48 + R$ 135,04 de juros: os R$ 247,52 eram as parcelas 2 e 3 com multa e juros de 29/10; a parcela 4 segue em aberto na loja; o usuário vai investigar). **Aba Contas a receber conferida contra o Ciclone (jan–dez):** a soma está certa; distorções: (1) 29 cheques pré-datados (R$ 55.082, 3 clientes, dez/26 a nov/27) já contam como recebidos no título; (2) com filtro de cobrador, cliente quitado sai da conta e o % em aberto sobe (nov ~41% × 29% sem filtro); (3) mês corrente inclui o que vai vencer; (4) "Recebido do Mês" × "Recebido no Mês" confundem. Proposta aguarda o usuário. **Falta conferir no extrato do banco:** avulsos 2-232 (R$ 577,55) e 1-7006 (R$ 482,00); `metas_cobranca_mes` não desconta os juros do pagamento estornado; ver as telas no navegador. | Etapas 1 a 5 feitas; faltam conferências | Pequeno |
| 139 | **Cheque só conta como recebido depois de compensado** (decisão do usuário, 11/12). O Ciclone não registra a compensação (tabela de depósito vazia; a conta "Cheques pré-datados" só recebe), então vale a **data do cheque**: desde ~30/11 o financeiro baixa um a um na data de vencimento. Baixa na forma 2 com data futura vai para `valor_em_cheque` (dentro de `desconto`, mesmo modelo de `valor_perda`; + `cheque_proximo_em`): saldo zero (ninguém cobra, não é atraso nem inadimplência) e fora do recebido. Na data, a próxima rodada do `sync_financeiro.py` passa para recebido. Migration `20261211000003` (colunas, views, `contas_receber_periodo` com `em_cheque`, safra conta cheque em "a vencer"). Telas: "Em cheque, a compensar" na Ficha, Carteira, Lojas, Previsão e Contas a receber; nesta última também "Já pago desses títulos" × "Total que entrou" (eram "Recebido do Mês" × "Recebido no Mês") e aviso com filtro de cobrador. Ensaio: 12 títulos, R$ 55.082,00, 3 clientes; com a regra desligada nada muda; inadimplência de hoje 1.214.369,77 → 1.174.287,77 (esses títulos contavam como não pagos, pela data futura). **Limites:** cheque devolvido só volta à cobrança se o financeiro cancelar a baixa no Ciclone; baixas antigas em lote (vários cheques numa data só) ficam como estão; título pago em vários cheques guarda só a data do último compensado, então o mês do "Total que entrou" concentra o valor acumulado do título (limite antigo de `data_de_recebimento`); sem a migration o sync mantém a regra antiga sozinho. **Aplicado em 11/12** (migration e sync: 12 títulos, R$ 55.082,00; 0 datas futuras como recebido). Os dois primeiros limites viraram o item 140. | Banco feito; telas vistas no navegador em 11/12 (gestor, computador); falta publicar | Pequeno |
| 140 | **Entradas na data certa e "Cheque voltou"** (11/12, limites do item 139). (1) `BANCO_DADOS.recebido_partes` (jsonb, gravado pelo sync): dia e valor de cada entrada, só nos títulos em que a data única não basta (113: pagos em mais de uma data ou em parte). Vale só se a soma fecha com `valor_recebido`; senão, a data única. Usado em `contas_receber_periodo`, `contas_receber_faixas` e `recebidoNoPeriodo` (`filters/clientStatus`, fonte única no front). Efeito em 2026: +R$ 4.639,74 no "Total que entrou" (parciais que não tinham data); título de R$ 30.000,00 passa a contar R$ 3.000,00 por mês. (2) Painel Cheques > "Cheques pré-datados": a compensar, já entraram, voltaram. "Cheque voltou" grava em `cheque_devolucoes` (só INSERT; desfazer = linha nova) e o sync devolve o valor à dívida, com o vencimento original, na rodada seguinte; se o financeiro cancelar a baixa no Ciclone, vale o Ciclone, sem dobrar. Migration `20261211000004`. **Limites:** só cheques baixados um a um (desde 30/11/2026); inadimplência, metas e Conferência seguem pela data única; parcial da SSÓtica também. **Aplicado em 11/12** (migration e sync): 113 parcelas com partes, 30 cheques na lista (29 a compensar, 1 já entrou). 3 parcelas com pagamento lançado no app que o Ciclone ainda não baixou seguem pela data única até a baixa chegar. | Banco feito; telas vistas no navegador em 11/12 (gestor, computador); falta publicar | Pequeno |
| 141 | **Ficha abre no primeiro clique** (11/12). Nas telas que não carregam a carteira (Correções, Conferência), o primeiro clique no cliente ligava o "Carregando" do app inteiro, a página desmontava e voltava à aba inicial sem abrir a Ficha. Agora `requestCollections({ semTelaCheia: true })` carrega em segundo plano (usado por `useFichaCliente` e pela Conferência); se outra tela precisar da carteira no meio, o "Carregando" volta. | Testado no navegador pela aba Cheques; falta publicar |
| 142 | **Acordo: valor fechado e parcela fixa do gestor** (15/12). O gestor fechou um acordo num valor redondo e não chegava nele com o desconto em % só sobre multa e juros. Decisão do usuário: "se for o gestor, o valor é o que ele define; se for menor, fica como desconto" e ele pode fixar o valor da parcela (todas iguais, a última com o resto). No "Fazer acordo", só gestor: campo **Fechar em (R$)** (etapa 2; some o % e o desconto é repartido entre os títulos pelo bruto de cada um, `repartirValorFechado`, podendo passar da multa e dos juros) e **Valor de cada parcela (R$)** (etapa 3; troca a lista de planos, `parcelasDeValorFixo`, teto de 120). Nos dois casos o valor é o final: **sem acréscimo de parcelamento**. Banco (migration `20261215000001`): `desconto_base` aceita `'fechado'` (só gestor; desconto por título de 0 até o bruto) e o gestor que manda toda parcela com `valor_parcela = valor_base` fica sem acréscimo (percentuais gravados zerados). Cobradores sem mudança. **Limites:** a Simulação não tem os campos; o Termo diz "desconto de X% aplicado sobre o total" (X = efetivo). | Migration aplicada 15/12 (check:db OK); publicado 15/12 sem teste na tela — conferir como gestor |
| 143 | **Acordo: parcela paga no título do Ciclone conta como paga** (16/12; é a parte 2 da etapa 3b). Caso real: acordo de 49 parcelas lançado pelo financeiro no Ciclone (título tipo 20 com as mesmas parcelas) mostrava 1/49 e a #2 "vencida", mas a #2 e a #3 estavam pagas **no título** — o cobrador registrou o Pix na venda pelo app, não pelo acordo. A quebra automática (15 dias) quebraria o acordo em 27/12 com o cliente em dia, e o cliente aparecia com atraso na carteira. Achado junto: o financeiro lançou pelo título-ponte (item 116) e `acordo_lancamento_ciclone` não achava a ligação (mais um acordo de 09/12 no mesmo caso). Decisões do usuário: ligar também pela ponte; parcela quitada no título conta como paga, **vale o maior lado, nunca a soma** (a entrada — sempre a parcela 1 — aparece nos dois). Migration `20261216000001`: `acordo_renegociacao_ciclone` (pelos títulos ou pela ponte: mesmo cliente, 0–30 dias, mesma quantidade de parcelas e total, sem ambiguidade), `acordo_parcelas_erp` (pareia por vencimento; quitada só se vencimento e valor batem e o título tem saldo zero sem ser cancelado/agrupado/renegociado de novo), `acordo_parcela_quitada`; `acordo_lancamento_ciclone`, `marcar_acordos_quebrados` e `registrar_pagamento_acordo` (recusa parcela já paga no título) com corpo de produção + a regra; `marcar_acordos_cumpridos_no_titulo` (sem mexer em valores). Migration `20261216000002`: `cliente_max_atraso_dias` (carteira_mapa, distribuição por faixa) e `acordo_parcelas_quitadas_no_titulo` (lote). Nada grava em `acordo_pagamentos` nem em `BANCO_DADOS`; `saldo_acordo_parcela` não muda. Tela: detalhe do acordo ("paga em 11/12 · no título N", sem Pagar; barra/chips/Próxima), mapa de atraso da carteira, sessão chama o cumprido junto da quebra. Testado em Postgres local com cópia dos dados: só esse acordo muda (1→3 pagas, atraso 5→0); quebra simulada (+20 dias não quebra, +30 quebra pela #4); pagar a #2 pelo acordo recusado. **Selo da Ficha corrigido 16/12 (c451762):** parcela do título que o próprio acordo gerou mostra a situação real + selo "Parcela do acordo". **Para depois:** "Falta" em vermelho único na Ficha; dois caminhos de pagar a mesma parcela (venda × acordo) — decidir se o acordo lançado no Ciclone deve ser pago só pela venda. | 0001 e 0002 aplicadas 16/12 (check:db OK, funções conferidas em produção em transação só leitura); publicado 16/12 (push 0c58f1e); falta ver na tela |
| 144 | **Venda cancelada: sem cobrança e fora da carteira na hora** (16/12). Caso real: venda cancelada na SSÓtica seguia com "Cobrar hoje" no topo da Ficha e o cliente ficava 7 dias na carteira. Causa: o cancelamento da SSÓtica grava `Cancelado` sem zerar o valor (desconto 0; ~1.300 parcelas) e `hasInstallmentBalance` olhava só os valores. Correção (e10e85b): parcela fora da cobrança (cancelada/agrupada/renegociada) nunca tem saldo — vale para Ficha, extrato, cálculo de acordo, encargos e filtros. Conferido: as 15 funções de saldo/inadimplência do banco já excluíam cancelados (sem diferença de maiúscula); Resumo Geral e Inadimplência não contavam. Decisão do usuário: "para todos os cancelamentos", independente de agendamento. Migration `20261216000003`: gatilho por comando em BANCO_DADOS — parcela passa a cancelada e o cliente fica sem saldo → sai da carteira e da situação (motivo `venda_cancelada`; agendamento cancelado pelo `agendamento_segue_carteira`); fica quem tem outra venda em aberto, acordo ativo ou é do gestor; título cancelado + título novo no mesmo lote do sync: fica. Saída imediata dos 3 que já estavam assim. Testado em Postgres local com as funções de produção (9 cenários). Ficha: "(venda cancelada — sem nada a cobrar)". Junto: desempenho mês a mês soma acordo e pago na loja atribuído (5270f76); texto da correção de inativação por engano na linha do tempo (86c6448); troca de "para quem conta" como etapa do modal do acordo (e4cd4f4). **Risco:** Ciclone cancelar num lote e mandar o título novo noutro → cliente cai em Sem cobrador. **Chip da lista de títulos (d4fd246):** cancelado/agrupado/renegociado do Ciclone vinha com desconto = valor e aparecia como "Desconto já dado"; nova regra `foraDaCobrancaCliente` tira essa parte do desconto e o cancelado ganha chip cinza "Cancelado R$ X". **Mensagem ao informar venda cancelada (migration `20261216000004`, cedc74f):** cobradora com tela desatualizada tentou informar venda já cancelada na SSÓtica e via "Essas vendas não têm parcela em aberto"; agora, se todas as parcelas da venda já estão canceladas, "Esta venda já foi cancelada: não há nada a informar. Atualize a página." (corpo de produção, só a mensagem; testado em banco local: cancelada, paga, inexistente). | 0003 e 0004 aplicadas 16/12 (check:db OK, 3 clientes saíram); front publicado 16/12 (push cedc74f); falta ver na tela |
| 145 | **De onde veio o recebido, por cobrador** (16/12, pedido do gestor). Painel Geral > Por cobrador ganha a opção **Origem do recebido** (ao lado de Tabela | Cards): por cobrador, *Recebeu pelo app* (direto + acordo), *Pago na loja atribuído* (+ pedidos aguardando), *Conta para ele*, *A loja recebeu sem ele* e *Passou por ele* (% com barra). **Etapa 1** (correções na conta do "sem ele", que também aparecia no card Desempenho e no card Clientes): (1) o pago na loja atribuído entrava também como "não conta para ele"; (2) a conta olhava a carteira de **hoje** — quem quitou na loja sai da carteira (em nov/26, 244 dos 267 que quitaram estavam sem cobrador); (3) `cobrador_na_data_em_lote` usa o evento do próprio dia (a remoção por quitação apagava o dono) e, se o último evento é remoção, cai no dono atual — fica como está (ranking), a função nova usa o dono **no início do dia** do pagamento; (4) `sale_payments.distribution_details` está vazio em todos os pagamentos e o `recebimentos_historico` só liga 271 de 414 pagamentos de nov/26, então a comparação é **por cliente e valor**, na regra da Conferência (`classificarConferencia`: R$ 1 de tolerância, janela de 45 dias = só data). Migration `20261216000005` (`recebido_loja_por_cobrador`, só gestor, só leitura; consulta testada em produção só leitura: ~2 s para nov/26); regra única em `filters/origemRecebido.ts`; tela `OrigemRecebidoCobradores.tsx`. **Próximas etapas:** 2) dividir o "sem ele" em *com contato dele, sem pedido* × *sem nenhum contato* (regra `atribuicao_contato_conta`, 30 dias); 3) lista de clientes ao clicar + exportar. **Pendência pedida pelo usuário:** investigar por que o `recebimentos_historico` tem tanto ruído (ex.: −R$ 3,4 mi de `erp_ou_manual` na carteira de um cobrador em nov/26 e pagamentos do app sem linha). **Limites:** cliente que pagou parte pelo app e parte na loja conta só a diferença; o "Pagaram no período" do card Clientes segue a carteira atual. **Correção (migration `20261216000006`):** no app a função passava do limite de 8 s (17 s como gestor): a view `atribuicoes_pagamento_vigentes` confere o gestor por linha e era recalculada por cliente; virou CTE `MATERIALIZED` (0,3 s). O teste da 0005 pela Management API não pegou porque sem login essa checagem zera o atribuído. **Por faixa (16/12, migration `20261216000007`):** coluna *Total recebido*; clicar em *Conta para ele* ou *A loja recebeu sem ele* abre embaixo do cobrador os dois lados por faixa de atraso do cliente **no início do período** (regra das Metas: 3–30, 31–90, 91 dias–1 ano, +1 ano, acordo, em dia/adiantado). Decisão do usuário: *Passou por ele* conta **só cliente atrasado** (em nov/26, 76–88% do "sem ele" da maioria era parcela em dia). Banco: `atraso_clientes_em` (regra das metas extraída; `metas_cobranca_mes` ainda tem a cópia — trocar é etapa separada), `faixa_do_atraso`, `recebido_faixas_por_cobrador` (nov/26: idêntica às metas, R$ 145.498,05, zero diferenças) e `recebido_loja_por_cobrador` com `faixa_inicio`/`atrasado_inicio`. Tempo como gestor: 0,4 s + 0,7 s no mês, 1,5 s no ano. **Correção das faixas (16/12, migration `20261216000008`):** a faixa passa a ser o atraso **no dia do pagamento** (foto no fim do dia anterior, 3+ dias), não o do início do período — com o início, R$ 10,4 mil da Monalisa em nov/26 (clientes que atrasaram durante o mês) caíam em "sem atraso". As Metas seguem no início do mês; as faixas desta tela deixam de bater com elas (avisado no (i)). Regra única de saldo numa data: `aberto_parcela_em`; por (cliente, dia): `atraso_clientes_no_dia` (pelo índice de documento); por parcela: `faixa_parcela_no_dia`. "Sem ele" por faixa: o registrado no app/atribuído abate primeiro o atraso mais antigo. Nomes da tela trocados a pedido (Recebeu ele mesmo, Pagou na loja crédito dele, Total dele, Pagou na loja sem ele, Total que entrou, % cobrado por ele) com explicação no hover de cada coluna e faixa. Tempo como gestor: 0,1 s + 0,4 s no mês, 0,8 s + 1,6 s no ano. **Faixa a partir de 1 dia + lista de pagamentos (16/12, migration `20261216000009`):** a tela passa a contar atraso a partir de **1 dia** (a inadimplência e as Metas seguem com 3). Clicar numa faixa do "Total dele" (ou em "Ver pagamentos um a um") abre o modal `PagamentosCobradorModal`: cada pagamento com "Estava atrasado?", em que faixa entrou ("Conta como"), como recebeu e quem aprovou o crédito de loja; filtros rápidos por faixa e por forma, busca e Excel; destaque âmbar "crédito de loja para cliente que não estava atrasado" (Monalisa, nov/26: R$ 11,5 mil, 85 clientes). Conta única `recebido_pagamentos_faixa` (interna), que alimenta os totais por faixa e a lista (`recebido_pagamentos_do_cobrador`): batem centavo a centavo. **Correção da lista (16/12, migration `20261216000010`, achada pelo usuário no modal):** juros/multa cobrados dentro do valor caíam em "além do que devia" — o teto agora é atraso + encargo (regra de `filters/encargos.ts`; sem encargo no ERP, padrão do gestor de `acordo_configuracao_padrao`); crédito de loja classificado pela própria parcela no dia (não rateado); filtro do modal por linha inteira (o "Não" não mostra mais cliente atrasado). Coluna **Vencimento** no modal (no app, a parcela mais antiga em aberto do cliente, que o app abate primeiro) com "pagou X dias antes/depois de vencer"; ponto de atenção também com o recebido pelo próprio cobrador de cliente em dia. Atraso = dia do pagamento − vencimento, a partir de 1 dia (pagar no dia seguinte já é atraso). Monalisa nov/26: linhas com "além" de 33 para 6 (todas sobra real de ~1 parcela). **Lançado depois da baixa da loja (`20261216000011`, regra aprovada 16/12):** pagamento do app sem parcela em aberto no dia usa a parcela de mesmo valor (R$ 1 de folga) que o ERP baixou até 3 dias antes; atraso = baixa − vencimento. Lançamento + estorno que se anulam saem da lista do modal. Nov/26: 9 → 4 pagamentos sem parcela (2 são lançamento desfeito). | 0005–0011 aplicadas 16/12 (check:db OK); modal visto como gestor 16/12 (nov/26: Antonia Vieira "Sim, 4 dias"); publicado 16/12. Falta: modo escuro, celular, botão Excel; etapas 2 e 3 | Médio |
| 146 | **Pagamento em dobro** (17/12, achado ao investigar os "sem parcela" do item 145). A importação única do Cedrus (11/11) pôs em `sale_payments` o pagamento dos acordos. Depois disso houve duas situações: o mesmo cobrador lançou de novo no app (Jonathan, 3 casos), e dois cobradores ficaram com o mesmo pagamento (Francisco lançou "pagou na ótica" ou "pagou pra mim", e o Cedrus deu o crédito a quem fez o acordo: José, Iara, Samila, Aline, Monalisa; mais 1 do Luís). Em todos, o ERP tem uma baixa só. **Dados (17/12, decisão do usuário: o crédito fica com quem fez o acordo):** 21 lançamentos estornados por `registrar_ajuste_recebimento` em nome do usuário, cada um com motivo (acordo NEG e data). Esse caminho grava o estorno com `estorno_de` e não mexe na parcela (o ERP já tem a baixa certa; `estornar_pagamento` tiraria o valor da parcela). Total R$ 3.034,58 de principal: Francisco R$ 2.507,00 (16 pares + R$ 78 de 08/11, venda quitada no ERP desde 04/08, sem baixa em novembro), Jonathan R$ 305,00 (+ R$ 2,57 de juros), Luís R$ 222,58. Os estornos têm data de 17/12 e descontam em dezembro, como todo estorno. Ficaram de fora os casos em que o ERP tem uma baixa para cada lançamento (José R$ 250, Monalisa R$ 100, Jonathan 24/11, Francisco out/26). **Migration `20261217000001`:** (1) `recebido_pagamentos_faixa`: o estorno leva os juros do original na proporção, como `jurosDosEstornos`; (2) `pagamentos_parecidos`: a tela de pagamento avisa, antes de confirmar, se há lançamento no app (de qualquer cobrador ou do Cedrus) ou baixa da loja de valor parecido em ±15 dias, e o caso entra no "Conferi os valores"; (3) `pagamentos_em_dobro_suspeitos` (só gestor): na Conferência de recebimentos aparece um quadro âmbar com os pares parecidos quando o app tem mais lançado que a loja baixou na janela (15 dias antes do primeiro a 15 depois do segundo). Simulada com rollback: 0,5 s no ano, 15 ms no mês, 3 ms no aviso. Modal do Origem do recebido: o par lançamento + estorno sai da lista pelo `estorno_de`, mesmo em dias diferentes, e a linha de estorno mostra a data do lançamento e o motivo. **Em aberto (decisão do gestor):** a leitura do ano ainda aponta cerca de 90 pares. Os principais: Francisco com ele mesmo, cerca de 60 a 65 pares (~R$ 11 mil; o padrão continua mesmo com 30 dias de folga para a loja dar baixa), e Iara com linhas repetidas da própria importação do Cedrus (~R$ 8 mil, clientes PJ; parte pode não estar na base). **17/12:** `db push` feito, `check:db` OK. **Falta:** ver na tela (aviso no pagamento, quadro na Conferência, modal), push. | Aplicado, falta conferir | Médio |
| 147 | **Distribuição: quem fica com o cobrador atual e por quê** (17/12). Dúvida do gestor: a faixa do Álvaro estimava 230 clientes "com outro cobrador", mas a simulação não mostrava nenhum. A função `plano_distribuicao_carteira` pulava sem linha o cliente que a regra segura com quem já cobra. **Migration `20261217000002` (aplicada 17/12, check:db OK):** o cliente volta como `mantido`, com o motivo (`acao_recente`: o cobrador agiu em 30 dias, inclusive atribuição manual do gestor; `faixa_do_dono`: faixas em conflito). A carência "abaixo da 1ª faixa" deixa de segurar quando outra faixa cobre. `p_perfis.forcar` (lista de documentos) permite ao gestor autorizar a troca, inclusive de cliente com agendamento (a visita segue o novo dono); acordo ativo nunca muda. A troca é gravada como `distribuicao_autorizada_gestor`, e `forcar` não fica salvo em `distribuicao_config` (a rotina diária não força nada). Testado com rollback: a rotina diária continua com 0 trocas novas; 2 clientes forçados mudaram com o motivo certo. **Tela (`SimulacaoNaoMudam`, regra em `config/distribuicaoMotivos`):** o "3. Simular e aplicar" foi redesenhado: número principal + barra (mudam / ficam / sem faixa), abas Mudam · Ficam com o atual · Sem faixa, grupos por motivo com a explicação uma vez, "Mudar mesmo assim" por grupo ou cliente a cliente (círculo de seleção), modal de alerta para autorizar e para aplicar, "Só este" por cobrador e aplicar fixo embaixo. Visto na tela em 17/12 (autorizar 34 Fábio → Álvaro só na simulação; nada aplicado). **Depois (17/12, visto na tela):** o Manual só lista e conta clientes com saldo (vencido + a vencer, com acordo ativo valem as parcelas dele); quem está todo pago volta com o filtro "Pago". O Álvaro deu 191, igual ao banco (195 com parcela, 191 com saldo). Cobertura por loja: filtro de loja; clicar numa casa abre o Manual com o chip "Da Cobertura: loja · X a Y dias" (loja de referência + atraso do cliente, a mesma regra; Focco Brasil 181 a 365 = 36 nos dois). O filtro fica na sessão do navegador porque a primeira abertura do Manual carrega a base e remonta o painel. **Saídas sem ação (migration `20261217000003`, aplicada 17/12, check:db OK):** o número do Resumo deixa de contar quem o gestor já devolveu ao cobrador; o fato segue no histórico e no modal ("Já voltaram"). Dezembro: Jonathan 171 → 146. **Falta:** conferir no celular; push. | Aplicado, sem push | Médio |
| 148 | **Origem do recebido: "Recebido na faixa dele" e histórico ano a ano** (17/12). Pedido do gestor: quanto entrou na faixa do cobrador (ex.: José 1–30), de qualquer cliente. **Migration `20261217000004` (aplicada 17/12, check:db OK):** `recebido_na_faixa_por_cobrador(de, ate, modo)` soma a baixa do ERP (mesma regra do Recebido da empresa: partes por data; o lançado no app não soma, porque também baixa) das parcelas pagas com atraso ≥ 1 dentro da faixa (dias e lojas). `modo` = faixa de hoje ou a que valia no dia do pagamento (vigente_desde ≤ dia < vigente_ate). Divide em com ele / com outro / sem cobrador (dono no início do dia) e avisa faixa dividida entre cobradores (hoje não há nenhuma, nem no histórico). Dezembro, faixa de hoje: a soma das linhas = R$ 161.836,96 = todo o recebido atrasado da empresa. Leitura por linha ("não somar" no rodapé). **"Tudo" / mais de 13 meses:** as RPCs aceitam 400 dias; a tela pede confirmação (modal) e consulta ano a ano com barra de carregamento e cancelar (`services/origemRecebido`); cliente que pagou em dois anos conta uma vez. Histórico inteiro em cerca de 12 s, visto na tela. Ideia anotada: tabela-resumo por mês × loja × atraso se o "Tudo" virar uso frequente. **Falta:** conferir no celular; push. | Aplicado, sem push | Médio |
| 149 | **Financiado: filtro por data da venda** (17/12). A aba usa a barra de período do Resumo Geral (atalhos + De/Até) no lugar de "últimos 12/24/36 meses". **Migration `20261217000005` (aplicada 17/12, check:db OK):** `safra_financiado(p_de, p_ate, p_lojas)`, com o corpo de produção e só o recorte trocado (`data_lancamento` entre as datas, até hoje); as mesmas datas de 24 meses deram resultado idêntico à versão antiga (51 linhas). O fluxo "A receber" continua com a carteira toda. A versão antiga `safra_financiado(p_meses, p_lojas)` ficou porque o app publicado a usa. **Lista das vendas (migration `20261217000006`, aplicada 17/12, check:db OK):** clicar num valor das tabelas por mês e por loja, ou numa barra de parcelas, abre `SafraVendasModal` (RPC `safra_financiado_vendas`, mesma regra; paginada no banco, 50 por página; filtro pela coluna clicada; busca; parcelas da venda; ficha do cliente). A lista inteira soma o mesmo que a linha (jul/25: 387 vendas, R$ 653.177,15). Vista na tela (jul/25 vencido = 97 vendas, 2 páginas). **Falta:** push; depois, migration que remove a versão antiga; conferir no celular. | Aplicado, sem push | Baixo |
| 150 | **Acordo por venda: mais de um acordo ativo por cliente** (17/12, pedido: fazer acordo só da venda X, deixar claro no Acordo, Simular e Extrato). Decisões do usuário: o cliente **pode** ter mais de um acordo ativo, sempre com aviso na tela ao criar o segundo; na quebra/cancelamento só os títulos daquele acordo voltam para a cobrança. Achado: o acordo valia para o **cliente inteiro** — índice `uniq_acordo_ativo_por_cliente`, gatilho punha todos os títulos do cliente em "Em acordo", atraso (SQL e front) e Extrato só pelas parcelas do acordo; título deixado de fora ficava congelado e sumia da conta (3 acordos ativos com títulos de fora: 39 títulos, ~R$ 64,9 mil, quase tudo a vencer). **Etapa 1a (banco), migration `20261217000007` (aplicada 17/12, check:db OK; conferido: índice antigo removido, 0 título "Em acordo" sem cobertura, 0 coberto sem "Em acordo", 39 de fora liberados):** `titulo_coberto_por_acordo_ativo` / `titulos_cobertos_por_acordo` (título de origem + gerados pela renegociação do Ciclone, inclusive pela ponte do item 143 + parcelas SSÓtica ligadas); gatilho de situação por título; `criar_acordo` e `pedir_desconto_acordo` barram só título já em acordo ativo (com trava por cliente contra dois acordos simultâneos); `cliente_max_atraso_dias` = parcelas de todos os acordos ativos + títulos de fora; índice único removido; os 39 títulos de fora voltam para "Cobrança Interna". Corpos de produção. Simulado em SELECT antes (sem os gerados do Ciclone, que ficam protegidos). Regras de carteira seguem por cliente. **Etapa 2, parte do Acordo e Simular (front, sem push):** cada venda num bloco com nome ("Venda 1150"/"Título N", regra única `rotuloDaVenda` em `filters/sales`, também na ficha e no detalhe do acordo — antes as vendas da SSÓtica apareciam todas como "Venda Crediário"), quantas parcelas entram, Vencido × A vencer da venda e círculo que marca a venda inteira (`vendasDosTitulos` em `filters/acordoCalculo`); aviso "o acordo pode ser de uma venda só"; rodapé "1 de 2 vendas · N parcelas"; linha mostra "Parcela 3/6" no lugar do id interno; no Simular a lista abre sozinha com mais de uma venda e usa o círculo do kit. tsc ok, lint sem aumento. **1b + 1c + Extrato (front):** o mapa de acordos ativos traz `titulosEmAcordo` (RPC `titulos_cobertos_por_acordo`; falhou = conta antiga); `clientBalanceSplit`, `clientMaxOverdueDays`, contagem de vencidas, 1ª parcela não paga, `encargoCliente` e previsão do Resumo somam acordo + títulos de fora (`tituloForaDeAcordo`). Ficha: botão vira menu com cada acordo ("Ver acordo — Venda X") e "Fazer outro acordo" quando sobra venda fora; parcela de fora mostra situação e encargo reais; selos de atraso voltam na venda de fora; Registrar pagamento do Atender vai para o Receber quando há venda fora. Fazer acordo e Simular: títulos já em acordo saem da lista e aparece o aviso "já tem um acordo ativo (Venda X). Este será mais um acordo" (etapas 1 e 4 do acordo; topo da simulação) — `AvisoOutroAcordo` + `useAcordosAtivosDoCliente`; contexto ganha `getAcordosAtivosDoCliente`. Extrato: com acordo traz também as vendas de fora; PDF agrupado por venda com subtotal; com mais de uma opção, "Extrato da dívida…" abre a escolha (acordo e cada venda, Vencido × A vencer) com Abrir PDF e WhatsApp. Receber pagamento sem mudança (já aceita títulos de fora por valor; o banco barra só o título de origem do acordo e deixa pagar a parcela gerada no Ciclone, item 143). Teste da conta com cliente fictício (scratchpad) ok; build ok; **telas não vistas**. **Falta:** ver na tela (2 acordos de verdade no mesmo cliente); externo vê "Fazer outro acordo" além de Simular no menu (conferir se quer). Ponto aberto: `importar_parcelas_ssotica` liga renegociação nova ao acordo ativo mais recente do cliente (com 2 acordos SSÓtica, conferir). | Feito, falta ver na tela | Médio |
| 151 | **Painel e agenda do cobrador externo** (18/12). (a) Card Previsão do externo não mostrava os agendados: `MeuDesempenho` só recebia `agendados` no interno; agora o externo recebe `agendadosExterno` (visitas `agendada` de hoje até o fim do período, clientes distintos que ainda devem, vencido por `clientBalanceSplit`; clique abre a agenda). Mesmo status do card Minha agenda (RPC `agenda_periodo`) e do "Sem visita marcada". (b) Card da visita na agenda (`VisitScheduler`) mostrava só o vencido: agora mostra o total de hoje com multa e juros (`encargoCliente`) e a conta visível (celular não tem dica), mais "Conferir juros". (c) Pílulas de cidade e bairro da agenda do dia somam o vencido dos clientes (`visitasPorLocal`, cada cliente uma vez, sem juros). Falta: ver no celular; clique em "Sem visita marcada" do externo só rola a lista, sem filtrar. | Média | Pequeno |
| 152 | **Forma PERCAS / PREJUÍZO (99) do Ciclone deixa de contar como recebido** (18/12; fecha a pergunta 7 e a parte PERCAS do item 63c). Confirmado no Ciclone: nome da forma "PERCAS / PREJUIZO", contas "PROVISAO PARA PERDAS" (330103000014) e "( - ) PERDIDAS" (110205000001), observações de baixa autorizada pelo diretor como prejuízo. 14 baixas ativas (32 títulos, R$ 44.209,11) contavam como recebido, parte na carteira de cobradores (dez: ~R$ 7,3 mil numa carteira, ~R$ 2,1 mil em outra; nov: R$ 382). `scripts/ciclone/sync_financeiro.py`: `FORMA_PERDA = 99` vai para `desconto` + `valor_perda` (etiqueta "Baixado como perda"; inadimplência conta como não paga), fora do recebido por data (`QUERY_PARTES`) e das gêmeas de entrada repetida; a classificação manual em `ciclone_baixas_classificadas` vale também para a 99 e manda mais ("renegociado" = atalho de acordo refeito na outra empresa; "dinheiro"). Dry-run 18/12: perda 156 → 188 títulos, R$ 108.082,11 → R$ 152.291,22 (diferença = soma exata das 14 baixas). Dicas da tela sem "Caixa Geral". **Aplicado 18/12** (2 rodadas forçadas com ok do usuário): 32 títulos com recebido 0 e perda cheia, exceto 1 parcela do acordo com entrada lançada pelo app (protegida contra redução de recebido: fica com o recebido da baixa de 14/12 até o financeiro refazer pela ponte — renegociado sempre vale). Junto: na proteção, `valor_perda` não passa do desconto mantido (antes a parcela ficava com recebido cheio e perda cheia). Conferido: perda 187 títulos / R$ 150.781,54; 0 parcelas com perda > desconto ou recebido + desconto > valor. Origem: acordo com 2 parcelas da Focco 01 que o financeiro baixou como prejuízo (14/12) — orientado a refazer pela ponte da StormSystem (item 116). Não muda: retratos de inadimplência já gravados (fato histórico) e mês fechado do cobrador. Ainda pendentes do item 63c: devolução (9), taxas (4/10/13), crédito em carteira (101). | Feito e aplicado no banco 18/12; dicas da tela sem push | Pequeno |
| 153 | **Visita do cobrador externo: Encontrei com Reagendar presencial** (21/12). "Devolveu os óculos" sai (legado, 1 uso em 60 dias); "Vai pagar" vira **Reagendar presencial** dentro do Encontrei: abre a remarcação direto (motivo `pediu_outra_data`, conta como remarcação; sem mais "na ótica / na próxima visita"), com Voltar para o Encontrei. "Pediu para ligar" vira **Agendamento Ligação**. O Remarcar de fora do card some para o externo (o gestor mantém; a lista de atrasadas mantém). Fonte única: `config/visitOutcomes` (`ENCONTREI_REAGENDAR`, `ORDEM_ENCONTREI`). Falta: ver no celular. | Feito, falta ver no celular | Pequeno |
| 154 | **Acordo: limite em meses, valor fixo e prazo pedido ao gestor** (21/12, urgente: trocar diário/semanal/quinzenal não mudava os valores — com acréscimo 0% e o limite em **quantidade** de parcelas, era a regra, não bug). Decisões do usuário: o limite é o **prazo** (última parcela até hoje + `max_parcelas` meses, que passa a significar meses; config "Prazo máximo do acordo"); a frequência só muda as datas; o cobrador define o valor de cada parcela (a última com o resto, aviso sem travar); passou do prazo, pede ao gestor. **Banco, migration `20261221000005` (db push 21/12, check:db OK):** tabela `pedidos_prazo_acordo` (RLS `TO authenticated`), `acordos.pedido_prazo_id`, RPCs `pedir_prazo_acordo` / `pedido_prazo_acordo_atual` / `decidir_pedido_prazo_acordo` (guard `IS DISTINCT FROM`; vale 3 dias, um acordo), `criar_acordo` (corpo de produção) troca a conta de parcelas pela do prazo e exige liberação válida para passar. **Front:** `dataLimitePrazo`/`mesesDoPrazo`/`parcelasNoPrazo` em `filters/acordoCalculo`; `services/pedidosPrazoAcordo`; Fazer acordo e Simular com os planos até o prazo (e a parcela mínima de R$ 50), valor fixo para todos, "Outra quantidade de parcelas" também para o cobrador (com o mínimo de R$ 50), botão "Pedir N meses ao gestor"; Pedidos dos cobradores com o tipo **Prazo** (libera menos que o pedido ou recusa com motivo), ponto vermelho e sino do cobrador. Junto: externo com o mesmo botão Acordo do interno (Simular / Fazer acordo; antes começava na simulação), entrada começa vazia, Continuar cinza enquanto falta algo (inclusive o Pedir prazo), "Limpar alterações" na etapa 3, mensagens de erro que dizem o que fazer. Falta: testar o pedido de prazo ponta a ponta (cobrador pede, gestor libera, cobrador refaz). | Feito; falta teste ponta a ponta | Médio |
| 155 | **Acordo acima da dívida: acréscimo do gestor** (21/12, urgente). Ex.: dívida 15.000 + 2.000 de juros, gestor fecha em 17.500. O "Fechar em (R$)" aceita valor acima da dívida: a diferença é o acréscimo do gestor, só nas parcelas depois da entrada (proporcional ao valor de cada uma), gravado à parte (`acordo_parcelas.acrescimo_gestor`, total em `acordos.acrescimo_gestor`); títulos sem desconto e sem mudança (retrato da dívida bate com o Ciclone); no pagamento conta como encargo (principal já limitado ao saldo). Sem acréscimo de parcelamento por cima (decisão de 15/12 mantida); sem teto, a tela mostra o % sobre a dívida e a taxa ao mês equivalente sobre o parcelado. Entrada precisa ser menor que a dívida. Termo soma o acréscimo no chip de encargos; proposta de WhatsApp mostra "juros do parcelamento". Migration `20261221000006` (corpo de produção do `criar_acordo`, mesma assinatura) testada em transação desfeita. db push e check:db OK em 21/12. **Falta:** teste na tela como gestor. | Publicado e aplicado; falta teste | Pequeno |
| 156 | **Recebido do dia: de onde veio (relatório no app)** (21/12, pedido; só anotado, **nada feito**). O Recebido de 18/12 (R$ 23,7 mil) estranhou: R$ 10.237,40 eram a baixa 1184 da Focco 02, devolução de mercadoria lançada como DINHEIRO no CAIXA GERAL e não classificada. O usuário decidiu **não** classificar como perda (fica como o Ciclone baixou). No app não dá para achar isso: o sync grava só valor/data na parcela; número da baixa, forma, conta e observação do financeiro só existem para cheque (`BANCO_DADOS.cheques`). Feito à mão uma planilha do dia (script de leitura no scratchpad: parcelas por origem via `recebimentos_historico` + baixas do Ciclone com forma/conta/observação/alertas). Pedido: ter esse relatório no app, **no Painel Geral, clicando no Recebido** (abre o dia/período filtrado). Proposta em etapas: (1) sync passa a guardar cada baixa do Ciclone (empresa, nº, data, principal/juros/multa, forma, conta, observação, parcelas); (2) tela/planilha "de onde veio": resumo por origem (Ciclone, acordo, app, SSÓtica) + uma linha por baixa, alertas por cor (Caixa Geral sem classificação, baixa grande, título com mais de 1 ano, pago na loja pedido depois da baixa — caso da baixa 7507 da Focco 01 em 18/12, pedido em 21/12 e aprovado) e exportar planilha; (3) talvez classificar a baixa pela tela. Decisões pendentes: limite de "baixa grande" (sugestão R$ 3 mil) e se o gestor classifica pela tela. | Média | Médio, em etapas |
| 157 | **Recebido comparado com o mês anterior** (22/12, pedido do gestor, que prefere tabela). Card Recebido (Resumo Geral › Geral) › "comparar com o mês anterior": número até ontem (dia escolhível) × mesmo ponto do mês anterior, tabela **dia a dia** e **por loja**, por data ou por dia útil (feriados nacionais em `config/feriados`; a meta não mudou), Tudo/Focco/Óticas, meses passados e gráfico de apoio. Sai da base já carregada, mesma regra do card (`filters/recebidoComparado`), sem consulta nem migration. Aviso quando uma fonte fica um dia útil sem nenhuma entrada (não pega atraso parcial). **Falta:** etapa 2 (previsão de fechamento em faixa); o Caixa Geral não classificado continua contando (depende do item 156). | Etapa 1 feita; falta publicar | Pequeno |
| 158 | **Externo pede desconto acima de 50% no acordo** (22/12, pedido do gestor). Até 50% na multa e juros segue livre; acima, "Outro" + "Pedir N% ao gestor", na mesma fila, validade (3 dias, um acordo) e sino dos demais perfis, no Fazer acordo e no Simular. Regra única em `descontoMaximoDoPerfil` (`filters/acordoCalculo`). Migration `20261222000001` (corpos de produção de `criar_acordo` e `pedir_desconto_acordo`; só muda a regra do externo). **Falta:** db push ANTES do front, check:db e teste ponta a ponta (a migration não foi executada em lugar nenhum). | Feito; falta db push e teste | Pequeno |
| 159 | **Cancelar ligação agendada** (22/12, pedido). Externo: botão Cancelar em cada ligação da Agenda, inclusive as próximas, e dentro do Registrar. Gestor: Cancelar na linha da ligação/WhatsApp no Acompanhamento de Visitas (além da Ficha › Atender, que já tinha). Pede motivo, sem aprovação (`cancelScheduledContact`); visita presencial não muda. **Falta:** ver na tela. | Feito; falta ver na tela | Pequeno |
| 160 | **Acordo que não aparecia depois de fechar** (22/12, relato do gestor). Causas achadas no código: `refreshData` (botão Atualizar) não relia os acordos, então o de outra pessoa só vinha no F5; busca de acordos que saía antes da criação e voltava depois apagava o acordo novo; falha de rede era engolida sem nova tentativa. Agora só a última busca grava, `criarAcordo` confere com o banco (com 1 nova tentativa) e os acordos são relidos no Atualizar, ao abrir a ficha e ao voltar para o app (se a carga tem mais de 1 min). Não reproduzido com o caso real do gestor. | Feito; acompanhar | Pequeno |
| 161 | **Clientes do card Recebido** (22/12, pedido). "clientes pagaram" e "clientes acionados" abrem a tabela com cliente, loja, cobrador e valor recebido, busca e total (`ClientesRecebidoModal`, `clientesDoRecebido`: mesma regra das quantidades do card). Só no Resumo Geral › Geral. **Falta:** ver na tela com dados reais. | Feito; falta ver na tela | Pequeno |
| 162 | **Clicar no Recebido abre os clientes; comparação também por loja** (22/12, pedidos do gestor). O valor do Recebido (Geral, Por loja e Por cobrador, cards e tabela) abre a lista de quem pagou no período do filtro, no formato do "Saíram sem ação": busca, páginas, total no rodapé e clique no cliente para abrir a Ficha. Na aba Por cobrador a lista agrupa os mesmos lançamentos do card (`clientesDosLancamentos`: ele mesmo, acordo, pago na loja; estorno negativo). "Comparar com o mês anterior": mais largo e mais alto, escolha das lojas dentro de Óticas, e na aba Por loja (botão geral + um por loja, cards e tabela). Card do cobrador: a meta do mês virou a 1ª coluna das métricas. Depois, na mesma lista: clicar no título da coluna ordena, e filtros por loja, cobrador e quem recebeu (pelo cobrador, pago na loja, acordo; na empresa, cobrador registrou ou só na loja), sempre sobre a lista inteira e somando só a parte escolhida (`filtrarClientesRecebido`). **Falta:** ver na tela com dados reais. | Feito; falta ver na tela | Médio |
| 163 | **Acordo: dia em que o cliente pagou** (22/12, pedido do usuário). A entrada saía sempre com a data de hoje. Agora todos os perfis informam "Cliente pagou em" (até 30 dias atrás, nunca no futuro; o externo foi liberado no mesmo dia), na etapa 3 e na janela "Parcelas do acordo", que passou a mostrar a entrada. Muda só o pagamento: vencimento, prazo, multa e juros contam do dia do acordo. As demais parcelas ganharam o mesmo limite de data. Data diferente de hoje abre "Tem certeza da data?" e o botão libera em 10 s (`common/ConfirmarDataPagamento`). O banco confere na migration `20261222000002`. Limite de **12 meses** conferido vindo da simulação: a trava funciona (é prazo, não quantidade: 16 semanais cabem); confirmado pelo usuário. Corrigida só uma brecha: parcela do meio editada para depois do prazo não avisava na tela. O aviso "Incluir títulos que ainda não venceram?" passou para o Continuar da etapa 1 (só repete na etapa 4 se a 1 foi pulada). Migration aplicada em 22/12. **Falta:** teste com dado real. | Feito; falta teste real | Médio |
| 164 | **Simulação em duas etapas** (22/12, pedido do usuário). Etapa 1 = Títulos, a mesma tela do acordo (`EscolhaTitulosAcordo`); etapa 2 = Proposta. No Continuar da etapa 1, simulação e acordo perguntam se inclui o que ainda não venceu (`AvisoTitulosAVencer`), com o botão "Só os vencidos", porque há cliente que só faz acordo do vencido. O que foi confirmado na simulação não é perguntado de novo no acordo. Vindo da simulação, o acordo abre na etapa 3 (na 2 se for pedir desconto acima do limite); "Voltar" ainda leva a encargos e títulos. Coluna direita (planos) mais baixa nos dois. Testado no navegador com dados fictícios. Etapa Parcelas do acordo redesenhada no mesmo dia: total no topo, um bloco por assunto (entrada com valor e "Cliente pagou em" lado a lado; datas; como paga o resto, com o valor restante); no celular a tela não abre mais rolada. "Outra quantidade de parcelas" virou janela (acordo e simulação). Etapa Entrada no mesmo desenho: valor a receber no topo, "1. Cliente paga o Pix" e "2. Confirme o recebimento" (com a data); PDF e WhatsApp ficaram num lugar só, com o código Pix no texto. Etapa Pagamento: formas de pagamento em opções, sem nenhuma marcada (é obrigatório escolher), e testemunhas recolhidas. Lista de parcelas (`common/OpcoesParcelamento`, a mesma na simulação e no acordo): os cobradores liam cada linha como uma parcela do carnê; agora pergunta "Em quantas vezes?", cada opção diz "10 parcelas de R$ X · termina em out/2027" e um quadro confirma o escolhido com a 1ª e a última data. Etapas em barra fina no cabeçalho com "Parcelas · 3 de 5" (`common/EtapasModal`), no lugar das bolinhas; em tela baixa de computador (variante `baixa:` do Tailwind, até 820 px) o modal usa 96% da altura e margens menores, sem rolagem na etapa. Proposta da simulação no mesmo desenho. "Acordo criado" no computador ganhou "Baixar o Termo". Trocar a frequência ajusta a quantidade ao prazo (50 diárias viravam 50 mensais, até 2031) e, vindo da simulação, refaz a 1ª data se ela não foi escolhida. **Falta:** ver com login real. | Feito; falta ver com login real | Médio |
| 165 | **Multa e juros do acordo: só o gestor muda** (22/12, achado pelo usuário). O desconto em % do interno já pedia liberação, mas ele podia baixar a multa e os juros na etapa Encargos e o banco aceitava: 7 acordos de internos entre 10/12 e 22/12 ficaram abaixo da regra sem pedido (cerca de R$ 12 mil de multa e juros). Agora as taxas são fixas para todos os cobradores (externo também; os 50% livres dele são no desconto) e o `criar_acordo` recusa taxa ou valor diferente da configuração (migration `20261222000003`, aplicada em 22/12). O cobrador ainda digita a multa e os juros que quer, mas isso vira o desconto equivalente (`descontoDasTaxas`) e segue o mesmo pedido ao gestor, com as taxas escritas no motivo. Os 7 acordos ficam como estão (decisão do usuário, 22/12). | Feito | Alto |
| 166 | **Receber pagamento: várias parcelas fora de ordem e modal no padrão do acordo** (22/12, pedido do usuário). "Boleto fora de ordem?" aceita uma ou mais parcelas, inclusive de vendas diferentes (o `process_payment` já aceitava; cada venda manda só as suas); espera do aviso de 10 s para 5 s. Modal com a mesma estrutura do acordo e da simulação: `EtapaAtual`/`BarraEtapas`, altura fixa no computador e resumo no rodapé. No computador as listas de parcelas ocupam a altura que sobra (`ListaRolavel` com `preencher`) e só elas rolam. Testado no navegador com dados fictícios (600 a 900 px de altura e celular). **Falta:** etapa 2 do redesenho (total no topo e um bloco por assunto) e conferir com login real. | Etapa 1 feita | Médio |
| 167 | **Contas a receber: clicar no valor abre os clientes** (23/12, pedido do usuário). Toda célula em dinheiro da tabela (dia, mês e total, títulos e dinheiro que entrou) e os cards Vlr Recebido, A Receber e Qtd da Carteira abrem a lista do Recebido (`ListaClientesRecebido`: busca, filtros, Ficha); em "A Receber" há filtro Vencido × A vencer. As colunas de % não abrem. RPC nova `contas_receber_clientes` (migration `20261223000001`), com a mesma regra de `contas_receber_periodo`: mudou uma, mudar a outra. Corpo conferido em produção só com leitura: 44 comparações (11 colunas × 4 recortes) iguais ao centavo. **Revisão do Caixa Geral/99 no mesmo dia:** 99 e baixas classificadas estão fora do recebido (251 títulos, 0 diferenças); sem classificação segue contando (dez/26: R$ 14.953,41, incluindo as baixas 1-7508 e 1-7466, que são renegociação; set/26: 1-7427). A regra automática não pega a 1-7508 porque foram dois títulos-ponte. O usuário decidiu **deixar como está**. Migration aplicada em 23/12, check:db OK; publicado (3c70121) e conferido na tela pelo usuário em 23/12. Depois, a pedido: na tabela só as linhas rolam; tabela centralizada com linhas verticais (publicado). "Recebido por faixa de atraso" mais discreto, com as cores da Inadimplência (`config/faixasAtraso`), e os valores também abrem os clientes: migration `20261223000002` (novos `p_coluna` `faixa_*`), 21 comparações com `contas_receber_faixas` iguais. Migration aplicada em 23/12. Publicado (8126814). A decisão sobre o Caixa Geral mudou no mesmo dia: ver item 168. | Publicado 23/12; falta ver o clique por faixa na tela | Pequeno |
| 168 | **Caixa Geral do Ciclone: nada conta como recebido** (23/12, decisão do gestor, "por enquanto"; substitui o "deixar como está" do item 167 e o "não classificar" da 1184 no item 156). Motivo: a baixa 2-1184, devolução de mercadoria lançada como DINHEIRO no CAIXA GERAL, aparecia como recebida. `sync_financeiro.py`: chave `IGNORAR_CAIXA_GERAL = True` + `ignorar_caixa_geral`; toda baixa da conta sem classificação **ou classificada como "dinheiro"** vale como perda (o saldo continua zerado); renegociado segue renegociado. A tabela `ciclone_baixas_classificadas` não foi alterada. Vale para todo o histórico: simulação antes × depois, 760 títulos alterados, nenhum saldo em aberto mudou, recebido −R$ 567.962,45 desde 2021 (dez/26 −R$ 14.953,41; set/26 −R$ 22.108,82). Quando o PIX caiu na outra empresa e a parcela original foi baixada no Caixa Geral, passa a contar o título avulso do PIX (101 títulos saíram de "agrupado" para "recebido"). Pagamento lançado pelo app segue protegido. Para desfazer: `False` e rodar a carga. | Feito 23/12; a carga das 17h foi interrompida antes de gravar, rodada de novo às 17h13 | Pequeno |
| 169 | **Lista de clientes do Contas a receber: busca completa e Focco Loja 1 × Loja 2** (23/12, pedido do usuário). A busca acha por nome fantasia, razão social, apelido, CPF/CNPJ, código do Ciclone, "#" do app e loja, sem depender de acento (mesma regra da carteira: `matchesSearch`, `filters/predicates`); a linha mostra razão social e "Cód.". A busca vale também na lista do Recebido, que é o mesmo componente. Na Focco, a coluna e o filtro de loja separam "Focco Brasil · Loja 1" e "· Loja 2" (empresas 1 e 2 do Ciclone), **só no Contas a receber**. A empresa fica em `ciclone_titulo_map.empresa`, preenchida pelo `sync_financeiro.py` (`--so-empresas` na primeira vez). Migration `20261223000003`: função nova × atual, 18 colunas de dezembro iguais ao centavo. Migration e `--so-empresas` aplicados em 23/12 (36.562 títulos). **Falta:** ver na tela e push. | Aplicado 23/12; falta tela e push | Pequeno |
| 170 | **Parcela paga em mais de uma data pelo app: cada valor no seu dia** (23/12, achado pelo usuário no Contas a receber de 10/12). `recebido_partes` (item 140) só tinha as baixas do Ciclone; pagamento lançado no app depois delas, ou dois pagamentos do app em dias diferentes, jogava o recebido inteiro na última data. Gatilho `zy_recebido_partes_app` em `BANCO_DADOS` monta a lista a cada pagamento/estorno do app; a SSÓtica mudando valor ou data volta à data única dela; no sync do Ciclone, `recebido_partes` entrou nas colunas protegidas. A migration `20261223000004` refaz as antigas por `recebimentos_historico`. Ensaio em Postgres local com cópia das linhas: 14 parcelas (9 Focco, 5 óticas); dezembro −R$ 5.202,15, que voltam a abr, jun, set, out e nov; total recebido igual. Limite: histórico só desde 06/10/2026. Migration aplicada em 23/12, check:db OK, 14 parcelas refeitas e conferidas. **Falta:** ver na tela e push. | Aplicado 23/12; falta tela e push | Pequeno |
| 171 | **Contas a receber: coluna Juros, só informativa** (23/12, pedido do usuário). `valor_recebido` é só o principal; juros e multa pagos não apareciam nessa aba. Coluna "Juros (fora do total)" depois de "Total que entrou" e no modal das colunas de pagamento; não soma no Total nem no Comport%. Clicar nela abre só quem pagou juros. Migration `20261223000005`: tabela `juros_pagos` (espelho do Ciclone e da SSÓtica, gravada por `gravar_juros_pagos`, só service_role) e RPC `contas_receber_juros`, que junta os juros lançados no app (`sale_payments.juros_amount`, `acordo_pagamentos.valor_encargos`), descontando estorno. **Repetição:** se o ERP já tem juro em parcela do mesmo pagamento (de 7 dias antes em diante), vale o do ERP (em dezembro, 160 pagamentos). SSÓtica: juro pago = o que passou do valor da parcela (perdoado vem em "Juros Pago" e também em Desconto). Ciclone: mesma proporção em dinheiro do principal, sem Caixa Geral. Ensaio em Postgres local: dezembro R$ 3.530,78 (Loja 1 94,46; Loja 2 2.166,61; óticas 1.269,71). Limite: juro do app sem parcela ligada (quase todo antes de nov/2026) fica fora. 0005 e `--so-juros` aplicados em 23/12 (5.367 lançamentos do Ciclone). `20261223000006`: a função relia o histórico inteiro por pagamento (7,3 s em dezembro, limite de 8 s); lendo uma vez, 38 ms (188 ms de 2021 a 2026), mesmo resultado. 0006 aplicada em 23/12. **Falta:** conferir na tela; óticas preenchem na rodada das 6h da SSÓtica. | Publicado 23/12; falta conferir na tela | Pequeno |
| 172 | **Contas a receber: quadro "Cheques a cair por mês"** (23/12, pedido do gestor). A coluna "Em cheque" seguia o vencimento da parcela (uma parcela paga com 10 cheques ficava toda num mês só). Agora a tabela mostra cada cheque no dia em que cai (a linha deixa de fechar com o Título; a coluna some se nenhum cai no período) e o quadro soma por mês todos os futuros, com clique para os clientes ("Cai em"). A pílula do card "Vlr Recebido" segue pelo vencimento. Não depende do período; respeita loja e cobrador. RPC `contas_receber_cheques` (migration `20261223000007`), sobre `BANCO_DADOS.cheques`: data depois de hoje e não devolvido. A soma fecha com `valor_em_cheque` nas 12 parcelas de hoje. Migration aplicada em 23/12, check:db OK. **Quadro retirado em 23/12: o Fábio não quer ver.** Ficou a coluna "Em cheque" da tabela, com o clique para os clientes; a RPC continua em uso por ela. **Falta:** conferir na tela. | Publicado 23/12; falta conferir na tela | Pequeno |
| 173 | **Carga do Ciclone: clientes com código abaixo de 100000 liberados um a um** (23/12, pedido do gestor: pagamento de 03/09 não aparecia no Contas a receber). A carga ignora esses códigos (contas internas), ativo ou inativo no cadastro. `CODIGOS_LIBERADOS` em `sync_financeiro.py`: 7, 66 e 73 só com CONTAS A RECEBER (tipo 1); 44 também com 16/121, porque o PIX entrou na Loja 1 e a parcela original foi baixada no Caixa Geral (item 168). Código interno fora da lista com conta a receber em aberto vira aviso no log. Não tirar da lista quem quitou: o recebido sumiria. Simulado sem gravar: 25 títulos (recebido 1.430,40 do 44, 10.920,00 do 73 em 04/12 e 325,60 do 7). **Falta:** conferir na tela depois da carga. | Feito 23/12; entra na próxima carga | Pequeno |
| 174 | **Financeiro › Cheques: rastreio do cheque recebido** (23/12, pedido do Fábio). Módulo `src/financeiro`, item no menu do gestor e app próprio para o perfil novo `financeiro` (não carrega a carteira). Cadastro com foto, destino, entrega, devolução, correção, linha do tempo e ligação com a baixa em cheque do Ciclone, com um registro só de devolução. Plano e regras em `docs/PLANO_CHEQUES.md`. Migrations `20261223000010` e `11` aplicadas em 23/12; `20261223000012` (ligação com o Ciclone; também fecha a view `daily_payment_report`) testada em Postgres local. 0012 aplicada e tela publicada em 28/12; leitura conferida em produção por perfil (gestor vê, cobrador e anônimo não). **Falta:** testar o cadastro com login real e só depois criar o login do Financeiro. | Publicado 28/12; falta teste com login real | Médio |
| 175 | **Caixa Geral por baixa: a inadimplência subiu sem calote novo** (28/12; substitui o item 168). O 168 gravava toda baixa do Caixa Geral como `valor_perda`, e perda conta como não paga: 19,07% (foto de 23/12) → 21,38% (24/12), só na Focco. Decisão do gestor: cada baixa com a sua categoria em `ciclone_baixas_classificadas`: `dinheiro` (cliente pagou por outro caminho), `renegociado`, `perda` e a nova `fora` (nem pagamento nem calote: devolução, venda cancelada, acerto do grupo, transferência, sem explicação). `fora` vira status `agrupado` (não `cancelado`, que soltaria o cliente da carteira pelo gatilho `liberar_cancelados_da_carteira`); pagamento lançado no app continua valendo. **Cheques:** quando a parcela é paga em cheque, o Ciclone cria um título "cheque em carteira" (tipo 2); se os dois contam, o dinheiro dobra, então a baixa desses no Caixa Geral é `fora`. Baixa nova sem categoria: `dinheiro` se houver o PIX gêmeo na outra empresa, senão `fora` com aviso no log. Migration `20261228000001`, aplicada em 28/12. Carga rodada e fotos de 24/12 a 28/12 refeitas em 28/12 (`scripts/sql/refazer_fotos_inadimplencia_caixa_geral.sql`, não rodar de novo): a de 28/12 foi de 21,65% para 18,87%. Fechamentos até 30/11 não mudam. **Aberto:** baixas com fonte `a_confirmar_2026_12_28` esperam o financeiro; título tipo 2 pago fora do Caixa Geral também conta em dobro com a parcela (R$ 52 mil em todo o histórico, R$ 5,9 mil em 2026), não corrigido. | Concluído 28/12; falta o financeiro confirmar as baixas em aberto | Médio |
| 176 | **Reunião geral da cobrança, início de janeiro** (28/12, pedido do Fábio; presencial). Levar a história de dezembro por cobrador: acionamentos, agendamentos, recebimento, % de inadimplência e o que ficou sem acionar ou visitar. Com isso, definir as metas de janeiro e quantos clientes cada um consegue atender. Fazer com dezembro fechado e depois do item 175 aplicado. | Registrado 28/12; nada feito | Médio |
| 177 | **Receber pagamento com acordo ativo: parcelas de fora do acordo livres** (29/12, pedido do usuário). Caso real: cliente com acordo de uma parcela só e outras 17 fora dele; não dava para receber uma específica. Com acordo ativo a tela escondia a lista e só aceitava valor, distribuído pela venda de menor saldo (podia abater parcela a vencer com outra vencida), e o "Saldo total" incluía o título do acordo (parte do dinheiro ficaria registrada sem abater nada). Agora (`GeneralPaymentModal`, `vendasForaDoAcordo`): lista normal só com as parcelas de fora (escolha, multa/juros, fora de ordem, desconto); o pagamento manda `p_parcelas` ao banco com as marcadas; o vencido do próprio acordo continua contando no "Ainda ficam". O aviso "Este cliente tem um acordo ativo" continua aparecendo sempre antes de abrir (pedido do usuário), com texto que diz que ali se recebe só o que está fora do acordo. Sem nada fora do acordo, ou se a lista de títulos do acordo não carregar, segue o modo antigo por valor. A lista abre em "Por venda" quando há acordo ativo. **Tela mais simples (29/12, pedido: leigo vê informação demais):** saíram as etiquetas de título do topo, a frase sobre a ordem (virou dica) e o título/saldo repetidos no cabeçalho; linha "Parcela 4 · 25/12/2026" com atraso embaixo (e o título, no Por vencimento); círculo no lugar do quadradinho; vale para todos. Só com acordo ativo a marcação é livre: começa sem nada marcado e tocar marca só aquela (sem "Boleto fora de ordem?"); a etapa Conferir avisa se uma mais antiga continua em aberto. Cartões do valor: "Valor cheio" (com multa e juros) e "Sem multa e juros" (desconto de R$ X); só nome, a gravação não muda. Valor igual ao das parcelas marcadas não oferece mais "Quitar tudo" com desconto; a opção segue quando o valor é menor que o das marcadas. Altura do modal volta a seguir o conteúdo (era fixa desde o item 166), com teto de 46rem / 96% da tela; no celular continua tela cheia. O aviso "Só parcelas fora do acordo" saiu do corpo e virou "· fora do acordo" ao lado do nome do cliente: a caixa empurrava os juros para fora da tela no celular. No celular, cartões e campos do valor mais baixos, e a lista desconta isso, para caber sem rolar. Também no celular, valor que não fecha com as marcadas abre um painel ao tocar em Continuar (fica devendo / desconto / quitar tudo com segundo toque / pedir ao gestor; a mais = juros ou corrigir), sem nada pré-escolhido; os blocos embaixo do campo ficam só no computador. Aviso de pagamento parecido diz a parcela da baixa da loja (migration `20261229000001`, aplicada em 29/12). As três etapas em blocos brancos sobre fundo cinza claro (na Valor: quando pagou / o que está pagando / quanto recebeu), com "Vencidas" e "A vencer" separadas no Por vencimento; no celular os cartões de valor ficam no mesmo bloco do campo. Parcela gerada no Ciclone pelo acordo não entra nessa lista (paga pela tela do acordo). Só front, sem migration. | Feito, simulado com cliente fictício; falta ver com login real + push | Pequeno |
| 178 | **App × Sistema da loja: "enviado, falta lançar" + lembrete de envio** (29/12, pedido do usuário). A lista só sabia se o acordo tinha sido enviado; enviado e nunca lançado aparecia como resolvido e acordo de gestor não entrava. Em 29/12: 34 acordos ativos, 20 sem lançamento (R$ 107 mil; 12 feitos por gestor). Agora a situação vem de `acordos_lancamento_lista` (migration `20261229000002`), que usa a mesma conferência do detalhe: falta enviar → falta lançar (vermelho após 7 dias) → lançado diferente / lançado. Cliente sempre com nome fantasia, razão social, CPF/CNPJ e código (`ClienteIdentificado`). Depois de criar o acordo, a tela "falta enviar ao financeiro" aparece também para o gestor; ao entrar no app, `LembreteAcordosFinanceiro` lista os acordos que a pessoa fez e não enviou (uma vez por login). **Defeito corrigido junto:** `ciclone_titulo_map` tinha RLS sem policy, então a conferência do Ciclone nunca aparecia no detalhe do acordo para usuário logado. **Falso "lançado diferente"** (`20261229000003`): parcela da Focco 01 refeita na Focco 02 com o código do app como número do título, mesmo cliente e valor, conta como a mesma. Filtros de tipo, situação e pessoa em menus de marcar vários (`FiltroMultiplo`). `abrirWhatsApp` abre por link quando `window.open` não funciona (provável extensão do navegador). | Feito 29/12; migrations 0002 e 0003 aplicadas e conferidas em 29/12; publicado 29/12; falta conferir os filtros e o botão do WhatsApp na tela | Médio |
| 179 | **App × Sistema da loja: Excel e PDFs de vários acordos** (30/12, pedido do usuário). Botão "Excel" baixa todos os itens da lista com os filtros aplicados, uma aba por tipo (`utils/appSistemaLojaExcel.ts`, mesmo gravador do Relatório do Caixa). O botão "Acordos PDF" abre um menu com "Selecionar" e "Selecionar todos"; na seleção a lista mostra só acordos e a linha inteira do acordo marca e desmarca (os botões dela ficam parados) e "Baixar selecionados" gera os arquivos: um sai em PDF, vários num `.zip`; o que falhar é listado e continua marcado. Ícone de PDF em cada acordo. A montagem do Termo saiu do `AcordoDetailModal` para `hooks/useTermosAcordo.ts` (fonte única). Mais ícones nos botões da tela. | Feito 30/12, só front; falta conferir na tela com login real e publicar | Baixo |
| 180 | **Correções: mesmo padrão nas cinco subabas** (30/12, pedido do usuário). Pedidos, Reincidentes, Cheques e Descontos ganharam o que a App × Sistema da loja tem: filtros em menu de marcar vários com "Limpar filtros", botão "Selecionar" (Selecionar / Selecionar todos, linha inteira clicável) e Excel (lista filtrada ou só os selecionados). Na seleção aparecem as ações em lote que já existiam: Aprovar/Recusar (Pedidos; estorno continua fora do lote) e Manter/SPC (Reincidentes). "Selecionar todos" vale para todas as páginas da lista filtrada; antes era uma página por vez. Peças comuns: `hooks/useSelecaoLista.ts`, `components/common/AcoesLista.tsx`, `utils/tabelaExcel.ts`, `utils/correcoesExcel.ts`; tudo na barra com 32 px (`pilulaMenu`). | Feito 30/12, só front; testado no Chrome com dados fictícios; falta conferir com login real, no celular, e publicar | Médio |
| 181 | **Relatório do Caixa: busca na lista de pagamentos** (30/12, pedido do usuário). Campo "Buscar cliente, CPF ou nº da venda" no topo da lista (`DailyCashReport`): nome sem acento, documento por `documentoCombina`, venda pelo começo do número. Filtra só a lista e mostra a soma encontrada; total do período, cards e exportações não mudam. | Feito 30/12, só front; falta conferir na tela e publicar | Pequeno |
| 182 | **Relatório do Caixa: "Por cobrador" em tabela** (30/12, pedido do usuário). Os cards grandes viraram uma linha por cobrador (recebido, barra e % do total, pagamentos, clientes, juros, descontos); 8 à vista, "Ver todos" abre o resto com rolagem própria, para caber com 50 cobradores. No celular ficam nome e recebido. O card do total também encolheu: total, juros e descontos numa faixa e as formas de pagamento em grade de cards pequenos, com ícone e cor fixa por forma (`config/formasPagamentoEstilo`). A lista de Pagamentos e o "Por cobrador" dividem o mesmo espaço, com um botão que alterna; clicar num cobrador marca só ele no filtro de cima (total, formas e Excel acompanham) e abre a lista; "Limpar filtros" volta a todos. No cabeçalho, 4 períodos em botão (Hoje, Ontem, Mês Atual, Mês Passado) sem título repetido (o do topo muda com a aba: Todas as Cobranças / Relatório do Caixa), e os demais no menu "Outro período" (`common/MenuEscolha`, mesmo visual do `FiltroMultiplo`, para escolher um só). | Feito 30/12, só front; falta conferir na tela, no celular e publicar | Pequeno |
| 183 | **Relatório do Caixa: lista de pagamentos redesenhada** (30/12, pedido do usuário). De 9 para 7 colunas: cliente primeiro, no padrão da Atribuição de Cobradores (nome, nome/razão social, CPF/CNPJ e códigos da loja; a busca acha por todos) e a venda embaixo, loja em coluna própria, juros e desconto embaixo do recebido, forma com ícone colorido. Ordem: mais recente primeiro (antes não havia ordem de data). "Dívida" e "Pendente" (ora da venda, ora do cliente todo, sempre em vermelho) viraram a coluna "Ainda deve" (cliente todo), em Vencido × A vencer (`collectionsBalanceSplit`), igual à aba Clientes do Excel. | Feito 30/12, só front; falta conferir na tela, no celular e publicar | Pequeno |
| 184 | **Cheques em três abas** (30/12, pedido do usuário: "a hierarquia é toda confusa"). A subaba Cheques de Correções tinha quatro cards de mesmo peso e a lista de pré-datados no meio. Agora, abas à direita do título: "Para decidir" (cheque vencido há +30 dias, já pagou em cheque), "Acompanhar" (cheque em carteira, paga em cheque, mantido na cobrança) e "Cheques a compensar" (pré-datados). Situação e loja em menus de filtro, como nas outras subabas; abre na primeira aba com algo. Linha: cliente, valores à direita, botões discretos. "Manter na cobrança" e "Rever" também em lote. Decidir o último de uma lista não muda mais de aba. Regras e banco iguais. | Feito 30/12, só front; testado no Chrome com dados fictícios; falta conferir com login real e no celular | Baixo |

## Perguntas em aberto para o financeiro

Lista viva: o usuário leva ao financeiro (Márcia) e traz as respostas. Ao
responder, mover a resposta para a seção do assunto e riscar aqui.
**Versão com um exemplo real do Ciclone por pergunta** (nomes de clientes e
valores — por isso fora deste repositório):
`Projetos_Dev/Ciclone/Esquema_SQL/saidas/perguntas_financeiro_2026-11-06.md`.
Já respondido pelos dados: na 10, cartão e BLU não duplicam (o título novo
fica no nome da operadora, que o sync ignora) — só o cheque fica em aberto;
na 12, a entrada é a parcela 1 dos títulos novos, baixada por Pix no mesmo
dia numa baixa separada (183 de 207) — só confirmar.

**Quebra do acordo** (mensagem do financeiro em 2026-11-06: "as parcelas
pagas ficam baixadas e as a vencer ficam em aberto correndo juros 7")
1. "Juros 7" é **7% ao mês**? A configuração atual dos acordos usa **8% a.m.**
   — é a mesma taxa (erro de digitação) ou uma taxa só para depois da quebra?
2. As parcelas a vencer **mantêm o vencimento** (não vence tudo de uma vez)?
3. Os juros correm sobre a **parcela inteira** (que já tem juros embutidos =
   juros sobre juros) ou **só sobre a parte de valor original**?
4. Parcela atrasada depois da quebra leva **multa** também, ou só juros?
5. Depois da quebra o cliente ainda pode **pagar as parcelas do acordo
   quebrado**, ou só via novo acordo/SPC? (Hoje o app fecha o acordo
   quebrado e não aceita mais pagamento nele.)

**Formas de pagamento do Ciclone que não são dinheiro** (hoje contam como
"recebido" no app; renegociação e desconto já foram corrigidos na etapa 3a)
6. **DEVOLUÇÃO** (24 baixas, R$ 79,6 mil): é mercadoria devolvida abatendo a
   dívida? Então não é recebimento — confirmar.
7. **PERCAS** (12 baixas, R$ 102,7 mil): é baixa por perda (dívida
   considerada incobrável)? Não é recebimento — confirmar.
8. **CRÉDITO EM CARTEIRA** (7 baixas, R$ 15,2 mil): o que é? Crédito que o
   cliente já tinha (adiantamento/devolução anterior)?
9. **TAXA DE ANTECIPAÇÃO** (142 baixas, R$ 42,3 mil), **TAXA OPERADORA
   CARTÃO** (3, R$ 7,2 mil) e **TAXA DE BOLETO** (1, R$ 700): são a tarifa
   descontada do valor? O recebido deve ser o líquido (sem a taxa)?
10. **CHEQUE / CARTÃO DE CRÉDITO / BLU** geram um título novo ao baixar
    (cheque em carteira, recebível do cartão). O dinheiro conta como recebido
    na baixa do título original ou só quando o cheque/cartão compensa?
    (Hoje pode aparecer duas vezes: recebido no original e dívida no novo.)

**Lançamento do acordo do app no Ciclone (etapa 3b)**
11. Ao lançar a renegociação, a Márcia segue **exatamente as parcelas do
    acordo do app** (quantidade, valores, vencimentos)? Se ela precisar
    mudar algo, quem decide e o app deve aceitar a versão do Ciclone?
12. A **entrada via Pix** entra na mesma baixa de renegociação (como parcela 1
    já paga) ou é baixada depois, no título novo da parcela 1?
13. Depois do lançamento, o cliente paga **os boletos gerados no Ciclone**
    (e o app só acompanha), ou o cobrador também registra pagamento no app?

### Publicação 2026-11-09

Push de 13 commits (`47f2503`…`15e780a`) para a `master` → Vercel. Antes do
push: 102/102 migrations locais aplicadas em produção (conferido via
`supabase_migrations.schema_migrations`) e `npm run build` OK. Entraram no ar
juntos: quadro "Lançamento no Ciclone" (acordo), "Atender" (item 24),
distribuição da carteira (item 25), remoção de `users.password`, item 26,
item 27 e item 28.

**Testado no site publicado em 2026-11-09** (cobrador interno, só leitura;
conferido no banco que nada foi gravado): busca por CPF/CNPJ só com números
(carteira e agenda de contato), razão social na busca, "Ver Vendas" com
parcelas recebidas do Ciclone verdes e sem atraso e "Maior atraso" igual ao
card da carteira, "Atender" com razão social + "Falar com" e as 2 etapas
(fechado sem gravar). Todos OK. Observação: cliente usado no teste do gestor
não tinha cobrador (por isso não aparecia na carteira) — não é defeito.

### Item 39 — Fila de Cobrança — etapa 1 em 2026-11-09

Pedido do Fábio/Jaqueline (modelo do Cedrus): o gestor organiza o trabalho
do cobrador de carteira sem ele trocar filtro — faixas intercaladas numa
proporção (ex.: a cada 10, 5 de 3–60, 2 de 61–90, 2 de 91–365, 1 de 366+),
com regras diferentes de manhã e de tarde.

**Decisões fechadas com o usuário:**
- Dentro da faixa, ordem de hoje (maior atraso primeiro).
- A fila é a lista de hoje (aba "Ligar"), não um modo "um cliente por vez".
- "Para hoje" (retornos, promessas, acordo quebrado) segue no topo, fixo.
- Manhã/Tarde (virada às 12h) é opcional, o gestor liga; padrão desligado.
- Sem configuração a lista fica como hoje (fila desligada).
- Etapa 2: "Deixar para depois" na linha, motivo de lista curta, cliente
  vai para o fim da lista de hoje.

**Etapa 1 (feita, sem commit):** peso na própria regra
(`collector_overdue_ranges.fila_peso`/`fila_peso_tarde`), mudança por versão
nova (histórico de quem mudou). RPC `definir_fila_cobranca` grava todas as
regras do cobrador de uma vez; `salvar_regra_carteira` e
`definir_regra_carteira_ativa` (corpo de produção) passam a carregar o peso
para a versão nova. Testada em produção dentro de transação revertida (anon
recusado, validações, versões, desligar). Tela: bloco "Fila da lista
Ligar" no cartão de cada cobrador com 2+ faixas ativas na Distribuição,
com prévia da ordem. Regra única em `src/filters/filaCobranca.ts`
(`intercalarPorPeso` = round-robin ponderado suave; 5/2/2/1 dá
A B C A A D A B C A). Peso 0 = fim da lista no turno; faixa nova sem peso
vale 1.

**`0010` aplicada 2026-11-09** (`db push` do usuário, `check:db` OK).

**Ordenação e faixa de dívida (pedido após ver o "Grupo do Contato Ativo" do
Cedrus, onde cada grupo tem ordenação própria e faixa de saldo):** migration
`20261109000011` — por regra, `fila_ordem` (`atraso` padrão / `valor` = maior
dívida vencida primeiro) e `fila_saldo_min`/`fila_saldo_max` (dívida
**vencida**, R$; fora do valor o cliente vai para o fim da lista, não sai da
carteira). As três RPCs (corpo de produção da 0010) carregam as colunas.
Testada em transação revertida. Tela: colunas "Ordenar por" e "Dívida
vencida de/até" no bloco da fila. `montarFilaLigar` (filters/filaCobranca)
já monta a lista: intercaladas → tentou hoje → fim (sem faixa / fora do
valor / peso 0) → em dia → deixados para depois; conferida com cenário
fictício.

`0011` aplicada 2026-11-09 (`check:db` OK).

**Etapa 2 (feita, 2026-11-09):** aba "Ligar" do cobrador de carteira usa
`montarFilaLigar` quando o gestor ligou a fila (sem coluna clicada no
cabeçalho); turno reavaliado a cada minuto (muda sozinho às 12h); aviso
"Ordem definida pela gestão (manhã/tarde)" acima da lista. Sem fila, a
ordem é a de antes. **Deixar para depois**: botão "Depois" só na aba
Ligar → modal com 3 motivos (pediu para ligar mais tarde / sem telefone
válido / outro, com texto obrigatório) → selo "Deixado para depois: …" e
o cliente vai para o fim da lista só hoje (com ou sem fila). Tabela
`fila_adiamentos` (migration `20261109000012`): só INSERT/SELECT, RLS —
cobrador grava só cliente da própria carteira, só no dia de hoje; gestor lê
tudo. Testada como cobrador (`SET ROLE authenticated`) em transação
revertida. Hook `src/hooks/useFilaAdiamentos.ts` (fora do contexto).

`0012` aplicada 2026-11-09 (`check:db` OK).

**Achado (geral, não corrigido):** o default do Supabase dá a `authenticated`
todos os privilégios nas tabelas do `public`, inclusive `TRUNCATE` (que
ignora RLS) — visto em `collection_attempts` e na `fila_adiamentos` nova.
Pelo app não é explorável (PostgREST não executa TRUNCATE), mas é defesa a
menos; a `20261109000013` fecha só na `fila_adiamentos`. Avaliar revogar
`TRUNCATE`/`REFERENCES`/`TRIGGER` de `authenticated` em todas as tabelas e
incluir a checagem no `check:db`.

`0013` aplicada 2026-11-09 (`check:db` OK; só INSERT/SELECT conferido).

**Tela da Distribuição reorganizada (2026-11-10):** regras como texto com
Editar/Desativar/Remover; cobradores em sanfona (fechado mostra faixas,
tamanho da carteira e resumo da fila; abre sozinho se há edição em
andamento); "Configurar fila" virou modal; sem regra numa caixa só. Cobertura
com uma barra por loja (escala raiz quadrada + régua) e seletor "Com falha
na cobertura | Todas as lojas" (falha = buraco entre faixas, conflito, ou
loja com clientes sem faixa ativa; antes da 1ª/depois da última faixa é só
informação). Migration `20261109000014` (`carteira_por_cobrador()`, leitura,
SECURITY INVOKER) aplicada, `check:db` OK. Visto ao vivo: 6 lojas sem
cobrador entre ~61/91 e 365 dias.

**Falta:** teste na tela do cobrador (aba Ligar intercalada → Depois);
etapa 3 (supervisão: previstos × trabalhados por faixa; referência é o
HTML do Cedrus que está na raiz, fora do Git).

### Item 52 — Contas a receber da SSÓtica num lugar só — 2026-11-12

Pedido: "toda essa lógica de atualização, seria bom organizar em um único
lugar" e deixar automático. Antes: tarefa "Python Óticas" (11 scripts Selenium
+ Renomear_Aba + Organizar_Colunas + Enviar_Para_Ciclone, ~3 h, em
`Empresa_Oben\...\SSÓTICA`) → cópia manual para
`Desktop\Ajuste_Fábio\...\Arquivos` → Juntar + Formatar → upload na tela.

**Agora (tudo em `scripts/ssotica`, tarefa única `Cobranca_Atualizar_SSOtica`,
6h, `atualizar_ssotica.py`):**
- `contas_receber_ssotica.py`: login + filtro do relatório (Em aberto + Pago,
  Lançamento, por semestre), mesmos arquivos `BD_Contasareceber_*.xlsx` no
  `\\ciclone` (Power BI; validado contra os do processo antigo: mesmos IDs e
  colunas); `--app` aplica no app. Exxlab só Power BI. ~36 min.
- `importar_parcelas_ssotica` (regras do Juntar no banco): só o que mudou;
  parcela nova com cadastro/contatos/endereço (cobrador herdado pelo gatilho);
  não mexe em Cancelado, acordo ativo, nem **pagamento lançado no app que a
  loja ainda não baixou** (o upload manual zerava esses — incidente
  2026-11-12 10h20: 22 pagamentos/R$ 2.224,80 restaurados). Origem `ssotica`
  no `recebimentos_historico`.
- **Renegociação na SSÓtica** (situação RE): a parcela antiga em aberto vira
  `Renegociado` com desconto = saldo (convenção do Ciclone); as novas vêm como
  "Renegociação de Parcelas" sem venda. 342 parcelas / R$ 44 mil cobradas em
  dobro saíram da cobrança na 1ª rodada.
- **Acordo do app × renegociação da SSÓtica** (`20261112000003`): a loja lança
  o acordo do app como renegociação; as parcelas novas vão para
  `ssotica_acordo_parcelas` (parcela N = parcela N do acordo), não viram
  dívida; parcela paga na loja dá baixa no acordo (`registrar_pagamento_acordo_interno`,
  mesma imputação da tela; o que o app já recebeu não duplica). Quadro
  "Lançado na SSÓtica" no detalhe do acordo (mesmo do Ciclone).
- 1ª rodada (2026-11-12 10h41): 423 atualizadas, 60 novas, 342 renegociadas,
  12 pagos no app preservados; `check:db` OK.

**Ajustes do mesmo dia no fluxo do cobrador:** retorno do "Acordo criado" é a
1ª parcela depois da entrada (`e502d48`; 3 clientes corrigidos); promessa
vencida só fica em "Marcados para hoje" se ainda há dívida vencida
(`877777d`) e aparece cinza "em dia" na Carteira (`44f424b`); cobrador interno
e gestor informam a data do pagamento, até 30 dias atrás (`ab37330`,
`process_payment.p_payment_date`; offline guarda a data do registro).

**Tela de upload (2026-11-12):** os cards "Atualizar Status de Parcelas" e
"Adicionar Novas Parcelas" (escreviam direto em `BANCO_DADOS`, causa do
incidente das 10h20) saíram, com o código e os modelos CSV deles. No lugar,
card "Contas a Receber SSÓtica": aceita os `BD_Contasareceber_*.xlsx` (aba BD;
recusa Exxlab), converte igual a `linhas_para_app`
(`src/services/ssoticaContasReceberImport.ts`, conferido sem diferença contra
o Python em 3 lojas / ~28 mil linhas) e envia em lotes de 2.000 para
`importar_parcelas_ssotica` (lote que estoura o limite de 8s da sessão do
gestor é dividido ao meio e reenviado). O modal mostra os totais da função e
a lista das não mexidas com o motivo. Antes de tirar os cards: todas as lojas
de `BANCO_DADOS` fora a Focco Brasil (Ciclone) são lojas da SSÓtica cobertas
pelo script — nenhuma outra origem dependia deles. "Cadastro de Clientes" e
"Adicionar Título" ficam.

**Parcelas "sumidas" (2026-11-12):** o relatório de contas a receber só filtra
Em aberto / Pago / Renegociado / SPC — **não tem Cancelado**. Parcela cancelada
sozinha na loja (venda segue ativa; o `cancelados_ssotica` só pega venda
cancelada inteira) sumia do relatório e o app seguia cobrando. Decisão do
usuário: cancelada na SSÓtica = cancelada no app, qualquer que seja o motivo.
Sumir NÃO basta para cancelar: das 223 em aberto no app fora do relatório,
29 eram `Pago Parcial` (fechadas: original = recebido + desconto), 4 em acordo
ativo (renegociação do acordo, protegidas de propósito), e o resto foi
conferido na SSÓtica:
- busca da venda por número (tela de vendas, filtro `nsa_venda`) → 67
  "Cancelado" com venda/parcela/vencimento iguais;
- ficha do cliente (`/cadastro/cliente/<id>/detalhe/crediario`, cliente
  achado pelo CPF em `/cadastro/cliente`, campo `search_Cliente`) → mais 55.
  Casamento: loja + nº parcela + vencimento + valor e, se o app tem nº de
  título/venda, o mesmo número (sem isso uma venda refeita casou com a
  errada); sem nº no app, nenhuma outra linha do app pode ter o
  título/parcela casado.
- 122 canceladas no app por `cancelar_parcelas_ssotica` (33 vendas, 0 visitas).
- Das 68 que sobraram, o usuário conferiu um caso na SSÓtica (renegociação
  lançada em 21/09 e desfeita quando a venda de origem foi cancelada: não
  existe mais na loja, e renegociação ATIVA aparece na ficha — testado) e
  decidiu: "se no app estiver errado, deixar de acordo com a SSÓtica". Mais
  51 canceladas: 25 sem nada ativo na ficha do cliente e 26 de **venda
  APAGADA** (situação diferente de cancelada; o `cancelados_ssotica` não vê;
  ex. Quiterionopolis 151, Crateus 3609). Total do dia: 173 parcelas.
- Ficam 17 em conferência (Itapipoca Ext 928 e 1148 e mais 4): título ATIVO
  na SSÓtica com vencimento/valor diferentes do app — não se cancela.

Rotina diária: `sumidas_ssotica.py --gravar` virou o 3º passo de
`atualizar_ssotica.py` (só roda se o contas a receber deu certo). Lê
`saida/contas_receber_ids.json` (IDs do relatório do dia, gravado pelo
`contas_receber_ssotica.py --app` com todas as lojas; arquivo de outro dia →
não confere), confere as sumidas na ficha do cliente e cancela com prova: parcela casada
"Cancelado"; nada ativo na ficha que corresponda (renegociação desfeita,
título refeito); ou venda APAGADA. Título ativo com outros dados, cliente não
achado ou ficha sem títulos da loja → `saida/sumidas_ssotica_<data>.csv`.
Validado contra as decisões manuais do dia (51 + 17 iguais). Para se
houver mais de 1.500 sumidas (download incompleto).

**Cadastro de clientes da SSÓtica (2026-11-12):** a exportação "Exportar
Clientes" (Cadastro > Clientes, filtro Ativos e Inativos) traz o **Cliente ID**
— a ficha abre direto por ele (`/cadastro/cliente/<Cliente ID>/detalhe`).
959 clientes não têm CPF na SSÓtica; na planilha CLIENTES_E_APELIDO cada um
ganhou um CPF genérico ÚNICO (000.000...), 347 deles no app. Novo
`clientes_ssotica.py` (tarefa `Cobranca_Clientes_SSOtica`, a cada 14 dias,
7h30, `agendar_clientes.ps1`): exporta (assíncrono: POST
`/cadastro/cliente/exportar/clientes` → status → baixar), salva no Dropbox
(`4 - Relação_Óticas_CPF/BASE_CLIENTE_SSÓTICA_dd-mm-aaaa.xlsx`, nunca
sobrescreve), liga `clientes.codigo_cliente_ssotica` (migration
`20261112000004`; CPF, ou genérico por nome+loja/nome com casamento único) e
completa só o que está VAZIO no app (decisão do usuário): telefone no 1º
campo vazio (convertido de `+55...` para `(88) 9.9999-9999`), nascimento
(ignora < 5 anos), e-mail. 1ª leitura: 14.971 ligados (6 genéricos sem
casamento), 276 telefones, 9.945 nascimentos, 3 e-mails. O
`sumidas_ssotica.py` abre a ficha pelo Cliente ID quando guardado.

1ª gravação 12/11 15h (fluxo completo, 4 min): 14.971 clientes com Cliente ID
(todos distintos; 341 de CPF genérico), 274 telefones, ~9,9 mil nascimentos,
3 e-mails; 2ª rodada = 0 mudanças; `check:db` OK. Gravação em paralelo com
sessão (um PATCH por vez levava ~1 s cada).

**Falta:** testar o card novo na tela (grava em produção); conferir a 1ª
rodada agendada com o 3º passo; o usuário olhar as 17 divergentes (planilha
`saida/sumidas_para_conferir_20261112.xlsx`; destino futuro: CSV ou tela?); critério para cliente que
não atende (proposta de degraus 1–3 / 4–7 / 8+ e 21 dias, aguardando decisão).

**Unificação das atualizações (2026-11-12, `95d63a6`):** pedido do usuário —
toda atualização de app e Power BI num lugar só. Ver `docs/ATUALIZACOES.md`.
`scripts/ciclone` (sync financeiro), `scripts/focco` (DRE e contas a receber
→ Power BI), `scripts/ssotica` (+ `dre/`, DRE das óticas, antes rodada à mão;
outubro gerado em 12/11), `scripts/atualizar_dre.py` (DRE mensal, dia 6),
`scripts/agendar_tarefas.ps1` (registro único; remove Atualizar_BI,
DRE_Atualização, "Python Óticas"). Senhas todas no `.env` da raiz. Achado: o
Power BI da Focco recebia DUAS versões do contas a receber (9h30 nova, com
PARCELA, pelo processo do Cedrus; 19h antiga, sem PARCELA, pelo Atualizar_BI)
— fica só a nova, às 19h. Cedrus acaba 15/11: depois `-RemoverCedrus`.

### Item 51 — Vendas canceladas na SSÓtica → app — 2026-11-11

Pedido: identificar as vendas canceladas na SSÓtica (sem API) e levar ao
app sem o passo manual. Antes: nenhuma parcela das lojas SSÓtica estava
`Cancelado` e `vendas_canceladas` estava vazia. A venda cancelada na loja
seguia "Em atraso" para o cobrador.

**Leitura (sem Selenium):** a SSÓtica é Laravel com HTML montado no
servidor. Login = formulário com `_token`, sem captcha; vendas = POST em
`/movimentacao/vendas/<empresa>/listar` com `filterForm[situacao][]=CANCELADO`
e período `TUDO`; paginação `?page=N` (18 por página). Cada card traz venda,
quem/quando/motivo do cancelamento e as parcelas do crediário com a situação
de cada uma. `requests` + `BeautifulSoup`; credenciais do `.env` dos scripts
da SSÓtica (`Código_Óticas`). Saída em `scripts/ssotica/saida/` (fora do Git,
tem dado de cliente).

**Casamento:** loja + `venda_n` + nº da parcela, conferindo vencimento; se o
vencimento difere mas o valor bate, é a mesma parcela (29 casos: vencimento
prorrogado na SSÓtica e não reimportado). Empresa `PzBXYZ` = "Messejana" e
"Oticas Luana Itapipoca Ext" no app (mesma empresa renomeada; numeração
contínua 1–2189 / 2192+). Exxlab e Amontada: sem parcelas no app.

**Decisões do usuário (2026-11-11):** parcela paga antes do cancelamento fica
`Pago` (só cancela o que a SSÓtica marcou como Cancelado); 1ª rodada com todo o
histórico só em relatório; script dentro do repo.

**1ª leitura (19:29):** 2.230 vendas canceladas nas 11 lojas (contagem bate
com a tela em todas). No app: 953 parcelas / 172 vendas / R$ 117.550,08 a
cancelar (Em atraso 610, A vencer 347, 2 Pago Parcial; 628 na Cobrança
Interna, 121 na Jurídica, 65 Em mãos). Nenhuma em acordo ou conferência.
Fora da gravação: Messejana 2865 (cancelada 16/08, pagamentos do Cedrus em
02/09 e 05/10 — conferir) e 13 parcelas "Pago" no app que a SSÓtica tem como
canceladas (não mexer). 1.447 parcelas de vendas canceladas não estão
Cancelado na SSÓtica (quase todas pagas antes) — mantidas.

**Gravação:** `cancelar_parcelas_ssotica(p_itens jsonb)`, só `service_role`
(`SECURITY INVOKER`). Cancela só parcela em aberto fora de acordo ativo,
registra 1 linha por venda em `vendas_canceladas` (motivo "SSÓtica: venda N
(loja) cancelada em dd/mm/aaaa por X - motivo", `usuario_id` nulo) e cancela as
visitas de quem fica sem nada em aberto (antes do UPDATE, para não sair com o
motivo "cliente quitou"). Idempotente: rodar de novo ignora o que já está
Cancelado.

**A observar:** se a importação manual do contas a receber trouxer de volta
uma parcela cancelada com outro status, ela sobrescreve o `Cancelado`; a
próxima rodada cancela de novo e grava outra linha em `vendas_canceladas`.

**Aplicado (2026-11-11):** migration `20261111000006` + `check:db` OK.
Gravação primeiro só na Eusébio (64 parcelas / 16 vendas), conferida no
banco, depois as demais lojas (889 / 156). Total: 953 parcelas `Cancelado`,
172 linhas em `vendas_canceladas`, 0 ignoradas. A única visita agendada de
cliente afetado ficou (o cliente ainda tem outra dívida em aberto — certo).
Rodada seguinte só em relatório: 0 a cancelar, 953 `JA_CANCELADA`.

**Agendamento:** `scripts/ssotica/agendar_tarefa.ps1` registra a tarefa
`Cobranca_Cancelados_SSOtica` (diária 6h, `--gravar`; mesmo padrão da tarefa
do Ciclone). Log com data em `saida/cancelados_ssotica.log`, inclusive erro
fatal; JSON/CSV com mais de 30 dias são apagados a cada rodada.

Tarefa registrada pelo usuário em 2026-11-11 (1ª execução 12/11 6h).

**Conferência (2026-11-11):**
- Messejana 2865: cancelada 16/08 e refeita no mesmo dia como Crateus Ext
  7368 (mesmo valor e parcelas); os pagamentos do Cedrus vieram com o número
  antigo. Era cobrança em dobro — cancelada. O script agora reconhece venda
  refeita: pagamento depois do cancelamento só segura a venda
  (`PAGTO_APOS_CANCELAMENTO`) se o cliente não tiver outra venda (loja +
  número) lançada a partir da data do cancelamento.
- 13 "Pago no app": 7 pagas de fato antes do cancelamento; Itapipoca Ext
  1385 parcelas 5–10 estão Pago com R$ 0 recebido (importação antiga) — não
  somam no recebido nem estão em cobrança, mantidas.
- Cancelamentos administrativos ("problema no PJBank", "refazer a venda",
  "renegociado", "venda errada"): quase todos refeitos em outra venda que
  está no app. Messejana 2706 e 2678 (R$ 1.840) sem venda nova do mesmo
  cliente no app — usuário confere na SSÓtica.

**Falta:** automatizar a atualização da base (contas a receber).

### Item 50 — Desempenho do Cedrus → app — 2026-11-11

Os cobradores trabalharam no Cedrus antes do app; o usuário quer que o
recebido de lá conte no desempenho. Exports em `Documentos/Arquivo_Cobranca/Dados_Cedrus/`
(fora do projeto desde 01/12: tem dado de cliente).

**O que os arquivos permitem:** `COD_DEVEDOR` do Cedrus = `clientes.codigo_cliente_erp`
(casou ~100%, CNPJ conferido). Contato: só o ÚLTIMO por cliente (sem
histórico). Recebido com operador: `ANALISE_NEGOCIACOES` (export filtrado
para pagamentos de 03 a 10/11/2026). O título original do acordo
(`.:.<n>`) é o número da venda no Ciclone (`BANCO_DADOS.numero_titulo`).

**Decisão (usuário):** vale só o valor recebido; é o mesmo caso do cliente
que paga na loja e o gestor passa o pagamento para o cobrador — registrar em
nome dele em `sale_payments`, sem duplicar. Aparece no Caixa Diário.

**Feito para o José (dados direto em produção, não em migration — tem dado
de cliente):** 33 parcelas como `sale_payments` (`payment_method = 'Cedrus'`,
data/valor do Cedrus, mora em `juros_amount`, nota com o nº do acordo,
insert direto: não baixa título — o Ciclone já baixou). As 8 parcelas que ele
já tinha lançado no app ficaram de fora (cliente + valor com juros + até 10
dias, ou `NEG-<acordo>` citado na observação). Conferência: 30.056,50 do
relatório = 22.771,33 importados + o que ele já lançou. 3 estornos (registro
novo com `estorno_de`, juros 0 — `sale_payments_juros_amount_nao_negativo`):
1 lançamento no cliente errado, 2 lançamentos repetidos em 11/11. Os juros
desses 3 continuam no original (mesmo comportamento de
`registrar_ajuste_recebimento`; o Resumo soma só `payment_amount`).

**Cuidado no script da Management API:** o JSON do SQL tem que ser montado
em UTF-8 (`sys.stdin.buffer...decode("utf-8")`); no Windows o padrão cp1252
corrompe acento ao gravar.

**Venda (`sale_number`) das importadas:** a do título que o Ciclone de fato
baixou para o cliente perto da data (3 dias antes a 10 depois; depois 30
dias; mais de uma → valor mais próximo). O título original do acordo no
Cedrus nem sempre é a venda baixada (acordo renegociado gera título novo; nas
outras lojas o original nem é número de venda do Ciclone). Sem baixa → vazio.
6 do José corrigidas depois da gravação (`update` só do vínculo).

**Base do Ciclone guarda só o principal:** `valor_recebido` sem juros
(`juros_pago` vem vazio). O Cedrus põe os juros do acordo dentro do valor da
parcela, então "app um pouco maior que a base" é juros, não erro.

**Painel (aba "Conferência de recebimentos" no Resumo por Cobrador,
`af80e81`):** RPC `conferencia_recebimentos(p_inicio, p_fim)` (SECURITY
INVOKER, leitura) — por cliente no mês: baixado na base × registrado no app
(`sale_payments` sem "Ajuste Administrativo", estornos incluídos, +
`acordo_pagamentos`). Cliente fica com quem registrou; sem registro, com o
dono da carteira (ou "Sem cobrador"). Situações em
`filters/conferenciaRecebimentos.ts`: confere (±R$ 1), pagou sem registro,
registrado sem baixa, app maior, base maior. Migration `20261111000002`
**sem db push**; depois do push rodar `npm run check:db` e testar a aba.

**Outros cobradores (mesmo relatório), gravados 2026-11-11:** Monalisa 56
parcelas R$ 7.956,66, Jonathan 44 R$ 6.013,79, Aline 2 R$ 280,00 (as que já
estavam no app ficaram de fora; nenhum lançamento repetido nem em cliente
errado). **Nas óticas não há Ciclone: a base é o próprio BANCO_DADOS (upload
diário das lojas).** Lá o título original do acordo no Cedrus (`Num. Título`)
**é o `id_parcela`** do app (124 de 125) — vínculo exato; a venda das
importadas veio daí (16 ajustadas depois da gravação, 1 continua sem venda).

**Atendimentos (`collection_attempts`), 2.043 gravados:** um por cliente, na
data do último contato no Cedrus (é o único que os exports guardam), nota
"Importado do Cedrus…". Base Focco (José, Iara) tem operador e resultado →
resultado equivalente do app. Arquivos de carteira das outras lojas não têm
operador nem resultado: só os dos internos (Monalisa, Jonathan, Aline, Aline
Freitas) e só a partir de 09/2026; Receptivo/Agendado = `contact_made`, o
resto = `contact_no_result` (novo, "Contato sem resultado registrado": conta
como atendido, não como conversa; não é opção do Atender). Arquivos do
Francisco e do Jurídico ficaram de fora (mesmo cliente/data aparece no
arquivo do interno — arquivos são por faixa de atraso e a data do último
contato é do cliente). Pulados: mesmo cobrador/cliente/dia já no app, cliente
fora do app. Novembro: José 138, Monalisa 227, Jonathan 139, Aline 15.

**Acordos como atendimento (mesmo dia):** cliente que fecha acordo sai dos
arquivos de carteira (48 de 57 da Monalisa, 36 de 47 do Jonathan não estavam
em nenhum), então o acordo do relatório de negociações virou atendimento
`agreement` na data da negociação, em nome do operador (97 novos; pulados os
que já tinham atendimento do mesmo cobrador no dia). 2 contatos importados
"sem resultado" no mesmo dia de um acordo passaram a `agreement`. Novembro:
Monalisa 305 atendidos/71 conversaram, Jonathan 219/90. Os arquivos mostram
outros operadores agendando (Carlos, Samila): atribuir "último contato" ao
dono do arquivo é suposição; o acordo não (operador explícito).

**Conferência do recebido (148 parcelas pagas do relatório):** todas estão no
app uma única vez — importada (135) ou já lançada pelo cobrador (13); nenhuma
importada sem parcela no relatório, nenhuma em dobro. Totais batem com o
relatório por operador. O "Recebido no período" do Resumo soma só
`payment_amount` (sem juros e sem `acordo_pagamentos`) — por isso o José
mostra R$ 29.358 e não R$ 30.058.

**Duas visões na Conferência (migration `20261111000004`, aplicada,
`check:db` OK, testada no localhost):** o usuário achou a visão "só carteira"
pior que a original e pediu um seletor. `conferencia_recebimentos(p_inicio,
p_fim, p_so_carteira DEFAULT false)`:
- **Todos os recebimentos (padrão):** por cliente, todas as baixas; a linha
  fica com quem registrou, senão com o dono da carteira ou "Sem cobrador";
  aviso "carteira: …" quando quem lançou não é o dono.
- **Só carteira:** baixas das parcelas da carteira do cobrador × o que ele
  lançou para esses clientes; lançamento fora da carteira só como linha
  informativa ("não conferido").
A tela lembra a escolha (localStorage `conferenciaVisao`).

**Tela reorganizada (item 61, etapa A, 2026-11-13):** chips de cobrador,
busca, cards de grupo como filtro e lista única. Grupos em
`CONFERENCIA_GRUPO`: "Registrado, sem baixa" ficou em "Precisa conferir"
(pode ser cobrador sem repasse, não só baixa atrasada).

**Exports completos do Cedrus (2026-11-11, à tarde):** `PROD_OPERADORES.xlsx`
= log de TODOS os contatos (44.118, mai/2025–nov/2026: operador, data,
resultado, credor; COD_DEVEDOR mapeado para CPF/CNPJ pelos outros arquivos,
99% casam com o app). `ANALISE_NEGOCIACOES.xlsx` completo (4.691 negociações,
9 operadores, cancelamentos). Também: `PAGAMENTOS_RECEBIDOS.csv`,
`ANALISE_CONTATOS (1)` (promessas/agendamentos), `ANALISE_DESEMPENHO`,
`PREST_CONTAS_ANALITICO`, `ANALISE_CARTEIRA_ANALITICO`.
- **Recebido:** +4.657 parcelas (R$ 1.664.395,35), total "Cedrus" 4.792:
  Iara R$ 1,00 mi, José R$ 408,5 mil, Samila R$ 233,6 mil, Monalisa R$ 36,0 mil,
  Jonathan R$ 11,3 mil, Aline R$ 7,9 mil, Aline Freitas R$ 1,7 mil. Por operador
  = relatório − o que já estava lançado no app. Valor = `Vl. Pago` (25 parcelas
  diferem centavos/reais da parcela), mora em `juros_amount`. Fora: "GESTÃO" e
  Carlos Elton (demitido, sem usuário). Caixa Diário ganha lançamentos desde 2025.
- **Atendimentos:** apagados os 2.140 aproximados (último contato + acordos,
  decisão do usuário) e gravado o log real: 43.387 (`notes` "Importado do Cedrus -
  log de contatos: RESULTADO (tipo), duração X #n"; resultado mapeado; RETORNO
  efetivo = `contact_made`, senão `message_sent`). Fora: 51 já no app no mesmo
  dia, 7 sem título, Carlos/GESTÃO.
- **Janela de 180 dias** no último contato da carteira (`1c355e2`, publicado antes
  da gravação). **Pendente:** mesmo assim a tela do cobrador carrega
  2–4,5 mil linhas (antes ~200–600), porque a RLS mostra contatos de qualquer
  operador nos títulos da carteira (Iara/Samila). **Corrigido** (`e97ba81`, migration
  `20261111000005` aplicada, `check:db` OK): RPC `ultimos_contatos_titulos(p_ids,
  p_desde, p_efetivos)` (SECURITY INVOKER) devolve no máximo 2 linhas por título
  (`ultimo` e `efetivo`); lista de efetivos vem de `config/collectionAttempts`
  (`EFFECTIVE_ATTEMPT_RESULT_LIST`). Lotes de 450 ids em paralelo (≤1000 linhas
  por resposta). Jonathan: 4.381 → 1.306 linhas, último contato igual ao método
  antigo nos 869 títulos com contato; chamada real pelo PostgREST: 900 títulos,
  2 lotes, 166 ms. Testado com login de cobrador no localhost: 7 chamadas da
  RPC em paralelo, nenhuma leitura direta de `collection_attempts`.
- **Exibição** (`fd73388`): `notaContatoExibicao` (config/collectionAttempts)
  mostra o contato importado como "Cedrus: Não atendeu (1min50s)" na carteira e
  na ficha do cliente.
- **Revisão final (2026-11-11):** 0 pagamentos e 0 atendimentos duplicados, 0
  aproximados restantes, 0 atendimentos sem título, 0 datas futuras; 113
  parcelas sem venda. Parcelas pagas por mês = `ANALISE_DESEMPENHO` do Cedrus
  (set 443, out 413, nov 158 = importadas + já lançadas no app + GESTÃO/Carlos).

**Falta (Cedrus):** push dos commits `9ba1c46`…`fd73388` (bloqueado pela
permissão automática; usuário publica); agenda das promessas em aberto
(`ANALISE_CONTATOS (1)` / `ACOMP_GRUPO_CONTATO`), decidido fazer depois.
Achado à parte: o "Recebido no período" do Resumo não soma `acordo_pagamentos`
(nem juros) — anterior à importação.
- **Agenda** (promessas em aberto no Cedrus): decidido fazer depois.

**Base guarda só o principal** em todas as fontes (Ciclone e lojas: nenhum
`juros_pago`).

**Falta:** push (Vercel) e conferência do gestor no site.

### Item 47 — Lentidão do cobrador — 2026-11-11

Relato: cobradores reclamando de demora para carregar e travamentos.
Medido no banco (EXPLAIN ANALYZE como cobrador de carteira, em transação
desfeita) e no código:

1. **Carga da carteira** (`loadCollectionsOnce`): só o perfil `collector`
   mandava filtro de cobrador (e ainda um `or` com `nome_da_loja.in.()`
   vazio); os 3 de carteira não mandavam nenhum e contavam só com a RLS.
   A policy `select_dono_ou_gestor` é `gestor OR user_id = eu` — atrás do
   OR o Postgres não usa `idx_banco_dados_user_id`: cada página de 1000
   varria a PK descartando ~130 mil linhas (**~600–700 ms por página**).
   Agora todo perfil não gestor manda `user_id = eu` explícito (mesmo
   resultado da RLS): **~50 ms por página**. `a7d7874`.
2. **Contatos da carteira na Fila** (`InternalCollectorWallet`): lia
   `collection_attempts` em lotes de 300 ids **em sequência** (~30–45
   requisições para carteiras de 9–13 mil parcelas), no boot **e a cada
   registro** (`versaoRegistros`). Cobrador agora faz uma leitura paginada
   (a RLS já limita à carteira dele; ~160 linhas, ~16 ms) e filtra pelos
   títulos em aberto no cliente; gestor continua por id. `33e2278`.
3. **Atender** (`LogContactModal`): todo registro chamava
   `refreshCollections()` (baixar a carteira inteira de novo), que por
   sua vez disparava o item 2. `registrar_contato` só grava
   `collection_attempts`/`scheduled_visits` — só mexe em `BANCO_DADOS`
   quando libera o cliente (`liberar_cliente_da_carteira`). Agora recarrega
   a carteira só nesse caso e na venda cancelada. `cb749d1`.

4. **Agendamento** (`prefetchClientsData`/`getClientDataForVisit`):
   `activeAddressHistory.find` (15 mil endereços) e `clientGroups.find`
   dentro do laço por cliente → índices `Map` por documento. `3161703`.
5. **Renders do contexto**: `getCollectorCollections`,
   `getFilteredCollections`, `getVisitsByCollector` e os dois
   `getAcordo*DoCliente` eram funções soltas (identidade nova a cada render
   do provider — o `value` não é memoizado). A carteira do cobrador
   (`myCollections`) e a fila têm essas funções nas deps: qualquer
   mudança de estado do contexto refiltrava 10k+ parcelas e **relia os
   contatos no servidor**. Agora `useCallback` com as deps certas (lint
   `exhaustive-deps` sem aviso novo). `af7f311`.
6. Migration `20261111000001`: índice `(user_id, id_parcela)` em
   `BANCO_DADOS` (troca o só-`user_id`, que fica redundante) — a página
   da carteira passa a ser leitura direta em vez de ler as ~9–13 mil
   parcelas do cobrador e ordenar. **Aplicada 2026-11-11**, `check:db` OK; página de 1000 caiu de ~650 ms (original) para ~6 ms. Independe do
   front (pode ir antes ou depois).

**Próximos passos (medidos, não feitos):**
- Boot do cobrador também baixa `enderecos_historico` inteiro (15 mil
  linhas, RLS `true`, ~180 ms + transferência) e `users` inteiro.
- Realtime: qualquer mudança em `BANCO_DADOS` visível ao cobrador (sync do
  Ciclone 3x/dia) recarrega a carteira inteira dele — já com debounce.
- Não medido: custo de renderização no celular (derivações sobre 10k+
  parcelas no `CollectionContext`).

**Push feito 2026-11-11** (`fa190b3`). **Teste no navegador** (dev local,
mesmo código): José (8.867 parcelas) abre em 1,9–2,7 s; contatos da fila
em 1 requisição; trocar Fila ↔ Carteira completa não faz requisição
nenhuma. Cobrador Externo Teste: Atender "não atende" gravou 9 tentativas
+ 1 agendamento, fila foi de 7 para 6 e **a carteira não foi baixada de
novo** (só agendamentos, contatos e `fila_lote_atual`). Dados do teste
apagados depois por SQL com os ids exatos.
**Falta:** conferir "resultado que libera o cliente" ainda o tirar da lista
(não testado) e o retorno dos cobradores no uso real. Detalhe pequeno
visto: `fila_lote_atual` é chamado 2x após cada registro (efeito de
`versaoRegistros` e de `attemptsByCollection`) — inofensivo.


### Item 49 — Resumo por Cobrador: atendimentos não apareciam — 2026-11-11

A tela só lia `scheduled_visits`; o que o cobrador de carteira registra no
Atender/Fila vai para `collection_attempts` (uma linha por título) e só
virava "Realizada" se havia agendamento aberto — raro desde a Fila (item
40). Novembro: Jonathan 75 atendimentos × 11 "Realizadas", Monalisa 53 × 0.
Agora a tela busca `collection_attempts` do período (+ `BANCO_DADOS` para
título → documento) e mostra **Atendimentos** na Visão geral, nos cards e
na tabela (coluna ordenável, grupo "Registrados"). Unidade decidida com o
usuário: **por cliente, nunca por título** — um atendimento = cliente ×
dia; embaixo, clientes distintos e efetivos (`isEffectiveAttemptResult`).
"Sem agendamento" mantido para todos os perfis (o gestor quer ver quem
ainda não tem próximo contato marcado). Só tela, sem migration.
Conferido na tela (dev, Mês atual): José 27 / Monalisa 53 / Jonathan 75 /
Terceirizado teste 2 = 157, igual à consulta direta no banco.

**Mesmo dia, segunda rodada (usuário: "precisa ser mais simples para o
gestor entender"):**
- Unidade final: **clientes atendidos** no período (cada cliente conta 1
  vez, nem por título nem por dia) + "conversaram" (cliente com algum
  contato efetivo). "Cliente × dia" saiu: "19 clientes · 22 efetivos"
  confundia (efetivos eram por atendimento).
- Visão geral, cards por cobrador e tabela reorganizados nas mesmas 4
  perguntas: **Carteira** (vencido + a vencer, somam o total),
  **Recebido no período** (+ ainda vence no período), **Clientes
  atendidos** (+ conversaram), **Agenda** (atrasados em destaque; agendados,
  feitos, remarcados, não encontrado, sem agendamento, remarcados 3x+ em
  linhas). Tabela de 15 → 10 colunas. Saíram "A receber" (solto), R$ dos
  agendamentos e o bloco "Carteira automática por faixa de atraso"
  (pedido do usuário: inútil nesta tela). Ordenação padrão: maior carteira.
- "Tudo" vai até 9999-12-31 (era 2099): o Ciclone tem vencimento digitado
  com ano 2245, que ficava em "a vencer" mas fora de "vence no período".
  Conferido direto no ERP: a data está errada lá (correção é no Ciclone,
  o sync traz).


### Item 48 — Gestor: números errados após login e travamento entre abas — 2026-11-11

**Números errados após login (`831d182`).** Sair e entrar de novo na mesma
aba (sem F5) mostrava só os clientes quitados: total menor, todos "Sem
Cobrador", valor em aberto R$ 0. O provider não desmonta no logout e o
ramo "usuário não logado" do `CollectionContext` só zerava a trava dos
quitados; `collectionsRequestedRef`/escopo `all` sobreviviam, então
`requestCollections`/`ensureAllCollections` achavam a carteira carregada.
Agora o logout zera todas as travas de carga.
Caso raro (`87439e5`): carga em voo que atravessa logout + login. Cada
login abre uma "sessão" (`sessaoRef`, muda quando muda o `user.id`); a
carga guarda a sessão em que começou e, se mudou, não publica, não grava
cache, não mexe no escopo nem em `error`/`loading`. A carga lê o usuário
atual (`currentUserRef`), não o da closure — uma recarga enfileirada na
sessão anterior serve ao usuário novo. Logout também libera as travas de
carga em andamento e cancela a recarga do realtime (8 s) e o timeout de
60 s do boot. Testado no build de produção: sair no meio da carga da aba
Clientes e entrar de novo sem F5 → mesmos números do F5 (16.809 clientes,
R$ 5.964.970,10). Outras cargas do boot (pagamentos, visitas, usuários)
não têm essa guarda — mesma corrida, efeito menor.

**Travamento ao trocar de aba (gestor).** Medido com `PerformanceObserver`
(long tasks), dados já carregados, ~150 mil títulos. Em dev o `StrictMode`
dobra cada cálculo — os números finais são do build de produção
(`vite preview`):

| Aba | Antes | Depois |
|---|---|---|
| Desempenho | ~32 s (dev) | 0,4–0,5 s |
| Lojas | 1,5 s | 0,5–0,6 s |
| Cobranças | 1,3 s | 0,6–0,7 s |

- `96fb4f8` Desempenho: cada um dos 15 cobradores varria a carteira
  inteira (2 datas parseadas por título), pagamentos, visitas e clientes →
  uma passada por fonte agrupada por cobrador.
- `c563f22` Lojas: 2 filtros iguais da carteira por loja → agrupamento
  único. `FilterBar` reenviava 300 ms após montar um objeto de filtros novo
  com os mesmos valores (debounce da busca) → toda tela com a barra
  recalculava tudo 2x; agora só avisa quando a busca muda.
- `63aaef6` Desempenho: datas do período convertidas uma vez (cache por
  data crua) e compartilhadas entre o ranking e a busca do dono histórico.

Conferência: texto da aba comparado caractere a caractere antes/depois
(Lojas e Desempenho idênticos; numa rodada a única diferença foram 2
agendamentos criados no meio do teste, confirmados no banco). Busca da
FilterBar testada (filtra e limpa).
**Falta:** push e teste do usuário no site. Restante: Cobranças 0,6 s e
Clientes 0,4 s não investigados. Reteste completo 2026-11-11 (build de
produção, todas as abas 2x): maior trava 0,63 s (Lojas).
### Item 46 — "Já pagou" e "venda cancelada" no Atender — 2026-11-10

Reclamação dos cobradores: o cliente diz que já pagou (ou que a venda foi
cancelada) e não há opção no Resultado do Contato para registrar o
atendimento.

**"Cliente diz que já pagou"** (só tela): pergunta se o comprovante chegou.
*Sim* → salva o atendimento (resultado `claims_paid`, efetivo) e abre o
registro do pagamento (ficha → Distribuir Pagamento com
`contatoJaRegistrado`, sem gravar um 2º contato; ou a parcela do acordo).
*Ainda não* → retorno sugerido para amanhã. O fluxo real (decisão do
usuário): o cliente manda o comprovante e o cobrador registra o pagamento.

**"Cliente informa venda cancelada"** (migration `20261110000008`, decisão:
conferência, não cancelamento direto — a venda é do Ciclone e o ERP vence no
sync): o cobrador marca a(s) venda(s) e descreve. `informar_venda_cancelada`
registra o atendimento (`sale_cancel_reported`) nas parcelas da venda, grava
`vendas_conferencia` (fato) e tira as parcelas em aberto da carteira com
situação "Aguardando conferência" (outras vendas ficam). Gestor: painel
"Vendas aguardando conferência" na Cobranças → `decidir_venda_cancelada`
(confirmar = `cancelar_vendas` com registro em `vendas_canceladas`;
devolver = parcelas voltam a quem tinha a carteira). Venda em acordo ativo
é recusada (cancelar o acordo antes).
`0008` aplicada 2026-11-10 (`check:db` OK; tabela só SELECT para
`authenticated`, funções fechadas para `anon`). **Falta:** teste na tela.

### Item 45 — Acordo cancelado e histórico — 2026-11-10

Caso real (cobrador José): acordo de 2 parcelas criado, entrada de R$ 500
registrada e acordo cancelado 43 s depois ("Erro no lançamento"). Pela
imputação proporcional, R$ 476,49 abateram o título e R$ 23,51 ficaram como
juros de um acordo que deixou de valer. O cancelamento não deixava rastro no
histórico da ficha.

**Decisões do usuário:** ao cancelar, os juros já pagos abatem a dívida
original (qualquer motivo de cancelamento; quebra continua com a regra do
financeiro); o Histórico mostra criado/cancelado/quebrado/cumprido e
agendamento cancelado; o cliente do caso real é ajustado.

**Banco** (`20261110000005`, sem `db push`): `acordos.encargos_reimputados`;
origem `acordo_cancelado` em `recebimentos_historico`;
`reimputar_encargos_acordo_cancelado` (interna, idempotente, abate nos
títulos do acordo do mais antigo para o mais novo, nunca além do saldo);
`cancelar_acordo` (corpo de produção) chama no fim; ajuste dos já cancelados
na própria migration (em 2026-11-10 só o da OTICA FERNANDA, R$ 23,51).
Pagamento original não é alterado (registro novo).

**App:** `HistoricoAcordosAgendamentos` no Histórico da ficha; rótulos de
origem `acordo` (antes aparecia "Origem desconhecida (acordo)") e
`acordo_cancelado` no `ClientHistoryViewer`.

**Atenção:** o título é do Ciclone e o sync das 5h faz o ERP vencer — se a
baixa dos R$ 500 não for lançada no Ciclone, o abatimento some do app no
dia seguinte (o registro do pagamento fica no acordo). Avisar o financeiro.
`0005` aplicada 2026-11-10 (`check:db` OK): título da OTICA FERNANDA com
recebido 500,00 (falta 857,56), `encargos_reimputados` 23,51, histórico com
a linha `acordo_cancelado` (476,49 → 500,00); função interna sem EXECUTE
para `anon`/`authenticated`.
**Falta:** teste na tela e push.

**Revisão no mesmo dia (migration `20261110000006`):** o usuário apontou que,
cancelado por erro de lançamento, o acordo é refeito e a entrada é digitada
de novo — manter o pagamento no acordo cancelado contaria o dinheiro duas
vezes. Decisão: **quem cancela escolhe** (obrigatório quando há pagamento):
*Estornar* (será refeito / não aconteceu → estorno ligado a cada pagamento
em `acordo_pagamentos.estorno_de`, títulos voltam ao saldo, inclusive a
reimputação da 0005) ou *Manter como recebido* (cliente pagou e desistiu →
regra da 0005). `acordos.destino_pagamentos` guarda a escolha;
`cancelar_acordo(id, motivo, destino)` (DROP + CREATE pela assinatura);
funções internas `estornar_pagamentos_acordo_cancelado` e
`estornar_valor_no_titulo`. A migration estorna a entrada da OTICA FERNANDA
(pedido do usuário; o título volta a R$ 1.357,56 em aberto). Tela: escolha
no cancelamento do `AcordoDetailModal`; histórico mostra o destino.
`0006` aplicada e conferida 2026-11-10 (`check:db` OK): título da OTICA
FERNANDA de volta a R$ 1.357,56 em aberto (em_atraso), estorno −500
(−476,49/−23,51) ligado à entrada, `destino_pagamentos = estornar`; funções
internas sem EXECUTE para `authenticated`. Falta teste na tela.

**Imputação revista (migration `20261110000007`):** o usuário: "a entrada
não pega juros e multa". Regra nova: a **entrada** (parcela 1) abate 100% do
valor original; as **demais** dividem o original restante e os encargos na
proporção (substitui o "abate nos dois" de 2026-11-05 só para a entrada).
`registrar_pagamento_acordo` (corpo de produção) muda só o cálculo de
`valor_principal`. Termo: Cláusula Segunda reescrita (entrada integral ao
original + percentual das demais). Acordo ativo da OTICA FERNANDA corrigido
na migration: estorno da entrada como foi imputada (476,49/23,51) + novo
lançamento de 500 todo em original (título 476,49 → 500,00).
`0007` aplicada e conferida 2026-11-10 (`check:db` OK): título com 500,00
recebidos (falta 857,56), parcela 1 com líquido 500 (500 − 500 + 500, o
estorno ligado ao lançamento original). Falta teste na tela (Termo novo).

### Item 44 — Carregamento confiável — 2026-11-10

Relato: às vezes a página abre com valores incompletos e só acerta depois de
2–3 F5. Não é limite do Supabase (o teto de ~1000 linhas por resposta já é
paginado); são falhas passageiras tratadas como sucesso + caches velhas.

**Causas encontradas:**
1. Estatísticas do painel e desempenho por cobrador guardadas no
   `statsCache` (**sessionStorage, 2 min, sobrevive ao F5**); a invalidação
   apagava `dashboard-stats` no cache errado e o prefixo `performance` (a
   chave era `collector-performance`) — nunca limpava. Grupos por cliente
   no `dataCache` (10 min) sem ligação com a carga que os gerou.
2. Boot publicava lotes parciais de títulos a cada 2,5 s; se uma faixa
   falhava, a tela ficava com a carteira pela metade.
3. `fetchAllRows` engolia erro de página e devolvia o que tinha como se
   fosse tudo; `sale_payments` em erro virava lista vazia ("Recuperação do
   mês R$ 0"); limites de id com erro viravam "escopo vazio".
4. `fetchCollections` chamado durante outra carga voltava "pronto" na hora
   (com os dados velhos) — `requestCollections`/`ensureAllCollections`
   seguiam com a tela incompleta.
5. Nenhuma requisição tentava de novo em 502/503/504, timeout ou queda de
   rede. Usuários vinham do `localStorage` (30 min) mesmo após F5.

**Correções:** `utils/supabaseRetry.ts` (`comRetentativa`: até 3 novas
tentativas com espera crescente só para erro passageiro; resposta 5xx sem
corpo conta como erro) em todos os helpers de paginação, `fetchAllRows`,
usuários, visitas, pagamentos, limites de faixa e contatos da carteira.
`fetchAllRows` lança em falha definitiva (4 telas mostram aviso).
Títulos: só o conjunto completo vai para a tela; em erro fica o anterior +
mensagem. `fetchCollections` vira fila de promessas (quem pede durante uma
carga espera a próxima). Derivações com memo dentro do `useMemo` (morre
quando os dados mudam). Boot busca usuários sem cache. Fila: lote só com a
carteira inteira e os contatos da carga atual (erro → aviso, sem lote).
**Falta:** teste no navegador (abrir/F5 como gestor e cobrador, Cobranças,
Desempenho, Fila) e push.

### Item 43 — Ficha do cliente única — 2026-11-10

Achado no teste do item 41: a Cobranças do gestor (lista por venda do
`CollectionTable`) não abria o detalhe do cliente — clicar no cliente
expandia as vendas e "Ver detalhes da venda" abria o `SaleDetailsModal`.
Existiam 3 janelas para ver um cliente (detalhe do cliente, detalhe da venda,
título/`CollectionModal`). Pedido do usuário: unificar. Plano aprovado:
uma "Ficha do cliente" (`ClientDetailModal`) como porta única, em etapas.

**Etapa 1 (feita):** na Cobranças, clicar no cliente abre a Ficha; a seta
"Ver vendas aqui" mostra/esconde as vendas na lista; "Ver detalhes da venda"
abre a Ficha na aba Todos com a venda expandida e rolada até ela (prop
`vendaInicial`; sem o cliente carregado cai na janela antiga). Visto no
navegador local como gestor (só abrindo, sem gravar).
**Etapa 2 (feita):** `SaleDetailsModal` removido. "Detalhes" da venda, o
`openSaleDetails` da tabela (usado pelo ManagerDashboard) e as notificações
de venda abrem a Ficha na venda. Parcelas, endereço (com atualizar),
visitas e pagamentos já estavam na Ficha; faltava a observação do
pagamento — agora no Histórico (`ClientHistoryViewer`). Visto no navegador.
**Etapa 3 (feita):** `CollectionModal` era código morto (o estado que o abria
nunca virava true); removido com `addAttempt` (único insert em
`collection_attempts` fora da RPC além do pagamento parcial com contato
agendado do `GeneralPaymentModal`, que é proposital e ficou).
**Etapa 4 (feita):** a Ficha mostra Atender / Fazer acordo / Ver acordo
também para cobrador de carteira (sempre no próprio nome, sem a escolha
do gestor). A linha da Fila/Carteira continua com os mesmos botões.
Resultado: uma janela para ver o cliente; os modais de ação (Atender,
Acordo, Detalhe do acordo, Distribuir pagamento) já eram únicos.
Observação: a Ficha mostra as vendas que o gestor consultou na Cobranças
(filtro "Em atraso" etc.) — conferir no teste do acordo se faltam títulos.

### Item 41 — Gestor atende e faz acordo pelo cobrador — 2026-11-10

Pedido: o gestor precisa fazer os acordos e atendimentos que o cobrador faz.
Levantamento: o gestor já tinha no detalhe do cliente Ver Dados/Vendas/
Histórico/Distribuir/Editar Pagamentos; faltavam Atender e Acordo (só na
tela do cobrador). No banco, `criar_acordo`/pagamento/cancelamento de
acordo já aceitavam o gestor, mas gravavam tudo em nome de quem registrou.

**Decisões do usuário:** em cada registro o gestor/diretor escolhe se fica
no nome dele ou no do cobrador ("um pouco dos dois"); o próximo contato
agendado segue a mesma escolha; registro do gestor conta como "registrado"
no lote da Fila do cobrador. O usuário sugeriu reaproveitar a tela
Cobranças: o detalhe do cliente que ela abre recebeu os botões (o
`CollectionModal` antigo não foi reaproveitado — ver item 42).

**Banco** (`20261110000004`, corpos de produção): `registrar_contato` e
`criar_acordo` ganham `p_em_nome_de uuid` (fim, default NULL; DROP + CREATE
pela assinatura, GRANT explícito). Só o gestor usa, e só para o cobrador
cuja carteira tem o cliente (acordo: só perfil de carteira). Autor fica em
`collection_attempts.registrado_por_id` (coluna nova),
`scheduled_visits.scheduled_by_manager_id` e `acordos.created_by_id`.
`fila_item_finalizado`: contato/pagamento de qualquer um e acordo criado
contam.

**App:** no detalhe do cliente (gestor, com saldo ou acordo): "Registrar em
nome de: [cobrador da carteira | Eu]" + Atender / Fazer acordo / Ver acordo,
abrindo `LogContactModal`/`AcordoModal`/`AcordoDetailModal` (props
`emNomeDe`). Títulos em aberto com mais de um cobrador: só "Eu". Acordo em
nome de cobrador de visita cai no nome do gestor (avisado na tela).

**Limitações conhecidas:** gestor "Eu" com próximo contato agendado — não
há lista de retornos do gestor (o agendamento existe e trava agendamento de
outro no mesmo cliente). Pagamento de parcela de acordo pelo gestor
continua em nome do gestor (não foi perguntado).
`0004` aplicada 2026-11-10 (`check:db` OK): versões antigas de
`registrar_contato`/`criar_acordo` (11 args) removidas, novas só para
`authenticated`; o `criar_acordo(text,jsonb,jsonb)` legado continua igual.
**Falta:** teste na tela, push.

### Item 40 — Fila de Cobrança em lotes (substitui a Agenda) — 2026-11-10

Orientação do gestor: a Agenda deixa de existir; o cobrador de carteira tem
**Fila de Cobrança** (trabalho do dia, controlado) e **Carteira completa**
(consulta de todos). A fila mostra só os clientes definidos na Distribuição,
nas quantidades/faixas/ordem do gestor, em lotes: ex. José 5 (1–60) + 2
(61–90) + 2 (91–365) + 1 (366–1460) = 10; os próximos 10 só depois de
finalizar os 10. Substitui a decisão do item 39 "fila = lista do dia".

**Decisões (2026-11-10, todas as recomendadas):**
- Finalizado = qualquer registro depois que o lote abriu: "Atender"
  (inclusive não atendeu), "Deixar para depois", pagamento; ou o cliente
  saiu da carteira / quitou. Nunca trava.
- Urgências: compromisso com data (contato agendado, promessa vencendo) fica
  acima do lote, fora da contagem; alerta (acordo quebrado, vai sair da
  carteira) entra no lote primeiro dentro da faixa dele.
- Lote não terminado continua no dia seguinte.
- Carteira completa ganha os filtros da Agenda: Para hoje | Sem contato |
  Contatados hoje | Contatados 1–7 dias, e faixa de atraso.
- Padrões assumidos: tamanho = soma das quantidades do turno em que o lote
  abriu; faixa sem clientes suficientes cede vagas às outras na proporção;
  sem fila configurada, lote de 10 por maior atraso; candidato = dívida
  vencida, sem compromisso marcado, sem contato efetivo em 7 dias, não
  tentado nem deixado para depois hoje; faixa com 0 ou fora do valor não
  entra (só "exclusivamente os clientes definidos pelo gestor").

**Banco** (`20261110000003`, sem `db push`): `fila_lotes` (um aberto por
cobrador, índice único parcial) e `fila_lote_itens` (posição, regra, alerta)
— fato histórico, só SELECT para `authenticated` (dono ou gestor), escrita só
por função. `fila_item_finalizado` (regra única do "finalizado"),
`fila_lote_atual()` (INVOKER) e `abrir_lote_fila(itens, turno, tamanho)`
(DEFINER, só cobrador, lock por cobrador; com pendente devolve o lote aberto
em vez de criar; valida carteira/saldo/regra).

**App:** `montarLoteFila`/`tamanhoDoLote` em `filters/filaCobranca.ts`
(substituem `montarFilaLigar`; cenário fictício conferido), hook
`useFilaLote`, `CollectorDashboard` (abas "Fila de Cobrança" | "Carteira
completa"; lote abre sozinho quando não há lote ou o atual acabou; relê após
Atender/acordo/detalhe/cancelar contato; busca leva para a Carteira).
Distribuição: textos da fila falam em lote.

`0003` aplicada 2026-11-10 (`check:db` OK; tabelas só SELECT para
`authenticated`, nada para `anon`). Primeiro lote real: José, turno tarde,
10 clientes = 5 (1–60) + 2 (61–90) + 2 (91–365) + 1 (366–1460, com alerta),
conforme a Distribuição.
**Falta:** teste completo na tela (registrar os 10 e ver o próximo lote
abrir), push. Etapa 3 (supervisão) pode usar
`fila_lote_itens` (previstos × registrados por faixa).

### Senha de login — 2026-11-10

Sem tela de troca de senha: modelo SQL em `scripts/sql/trocar-senha-usuario.sql`
(conferência + UPDATE em `auth.users`, rodar no SQL Editor; não commitar com
senha preenchida).

**Criar usuário já com login** (mesmo dia): a tela Usuários (gestor) pede
senha + confirmação no "Novo Usuário" e chama a RPC
`criar_usuario_com_login` (migration `20261110000001`, `SECURITY DEFINER`,
guard `IS DISTINCT FROM 'manager'`). Numa transação: `auth.users` (bcrypt,
e-mail confirmado, formato copiado da conta de `jose_focco`) +
`auth.identities` + `public.users` com `auth_user_id`/`auth_email`. E-mail
sintético = slug do login `@collectors.internal` (sufixo `-2`… se colidir).
Login duplicado é recusado sem diferenciar maiúscula. O provisionamento
manual no SQL Editor deixa de ser necessário para usuário novo.
**Redefinir senha** (mesmo dia): botão de chave na linha do usuário abre
modal (senha + confirmação) → RPC `redefinir_senha_usuario` (migration
`20261110000002`, só gestor, troca só o hash em `auth.users`; erro se o
usuário não tiver conta de login). O modelo SQL fica só como reserva.
Migrations `0001`/`0002` aplicadas e conferidas em produção 2026-11-10
(gestor-only, sem `anon`, `check:db` OK).
**Falta:** teste na tela (criar e entrar com o login novo; redefinir e
entrar com a senha nova) e push do front.

### Item 38 — Carteira: filtro "já entrei em contato" — 2026-11-09

Pedido dos cobradores: cliente contatado hoje continuava na agenda igual aos
outros, sem filtro. Na tela do cobrador de carteira: card **"Contatados
hoje"** (clicável, filtra), botões **Contato: Todos · Contatados hoje ·
Últimos 7 dias · Sem contato há 7+ dias** (valem para a Agenda e a Carteira
completa; os KPIs de valor seguem com a carteira inteira) e selo verde
**"✓ Contatado hoje"** na coluna "Última interação". Regra: qualquer
interação registrada (`collection_attempts`, mesma fonte da coluna "Última
interação"). Só front. Falta testar na tela.

**Revisão no mesmo dia (feedback: "fica confuso ter tudo isso").** A Agenda
misturava três perguntas em 12 botões ("o que fazer hoje", "quão atrasado",
"já falei?"). Virou **3 abas pelo que o cobrador faz**: **Para hoje**
(contato agendado ou promessa que chegou; acordo quebrado e "perto de sair
da faixa" só sem contato recente) · **A contatar** (sem contato há 7+ dias;
maior atraso primeiro, em dia no fim) · **Já contatados** (contato nos
últimos 7 dias). Subfiltro da aba separado por "|" (motivo / faixa de atraso
/ hoje × antes). Ao registrar o contato o cliente passa de "A contatar" para
"Já contatados". Saíram a fileira "Contato:" e as abas por faixa,
"Sem contato" e "Em tratamento"; o card "Contatados hoje" abre "Já
contatados › Hoje".

**"Retorno" × "Agendado".** Eram dois fatos com nome confuso: "Retorno" era
a data que o **cliente prometeu pagar** e o selo "Agendado" o contato que o
**cobrador marcou** (o Atender sugere o dia seguinte à promessa). Viraram
uma coluna só, **"Próximo passo"**: "Ligar/WhatsApp em dd/mm às hh:mm"
(vermelho "Atrasado:" se passou) e "Prometeu pagar dd/mm" (vermelho
"Promessa venceu" se passou). O selo saiu da coluna do nome. Com contato
agendado ativo, a promessa vencida não joga o cliente em "Para hoje" — o
agendamento manda.

**Fluxo pela perspectiva do cobrador (mesmo dia).** Simulando o dia dele:
(1) "Não atende"/"Ocupado"/"Telefone errado"/"Mensagem enviada" jogavam o
cliente em "Já contatados" por 7 dias sem ele ter falado com ninguém;
(2) Telefone/WhatsApp só abriam a ligação/conversa — o contato acontecia e
não era registrado; (3) 9 números no topo, vários de acompanhamento do
gestor; (4) jargão ("faixa"); (5) 5 botões iguais na linha. Mudanças:
- **"Já contatados" só com contato efetivo** (mesma regra da meta,
  `isEffectiveAttemptResult`). Tentativa sem sucesso deixa o cliente em
  **"Ligar"** (antes "A contatar"), no fim da lista, com o selo
  **"Tentou hoje: Não atendeu"**; contato efetivo mostra **"Falou hoje"**.
  A promessa vem do último contato efetivo (uma tentativa depois não apaga
  a data prometida).
- **Atender abre sozinho** depois de WhatsApp (quando o cobrador volta para
  a tela) e ao fechar o telefone depois de Ligar/Copiar, já com o canal
  marcado ("Você abriu o WhatsApp deste cliente. Como foi?").
- **Cards de contadores do dia removidos** (o usuário também dispensou um
  card de progresso).
- "Perto de sair da faixa" → **"Vai sair da carteira"**.
- **Atender** virou o botão principal da linha (azul, com texto);
  **"Cancelar este agendamento"** foi para dentro do Atender.

### Publicação 2026-11-09 (tarde) — itens 29 a 37

Commits `25de5dd`…`6d48d2e` publicados na `master` ao longo do dia, cada um
com `npm run build` OK antes do push. Migrations `20261109000001`…`0009`
todas aplicadas em produção (`db push` pelo usuário) com `npm run check:db`
OK depois de cada uma. A 0009 cancelou os 20 agendamentos presos (0 órfãos
restantes conferido no banco).

| Item | O que | Commit |
|---|---|---|
| 29 | Código do cliente do Ciclone | `25de5dd` |
| 30 | Pagamento: venda do Ciclone em bigint (400 no Distribuir) | `a63fa1d` |
| 31 | Detalhes do Cliente: abas Todos / Em aberto / Pagos | `105c621` |
| 32 | WhatsApp: valor só em atraso, aba única no computador | `af82e92` |
| 33 | Distribuição: retirar de outra carteira só marcando; inativo libera | `86332b9` |
| 34 | Carteira: vencido × a vencer; aviso de loja desatualizada | `7bce278` |
| — | Selo "Agendado: ligação em dd/mm às hh:mm" | `3cc012a` |
| 35 | Detalhes do Cliente mais rápido; "Histórico" para todos; RLS do histórico | `a335caf` |
| 36 | Distribuir Pagamento: juros, ordem por vencimento, interação automática; só externo reagenda; modo noturno | `ef14834`, `6d48d2e`, `1047006` |
| 37 | Agendamento segue o cliente ao sair da carteira | `44a69ce` |

**Falta testar no site** (nada destes foi testado na tela ainda):
- Item 34: coluna "Em atraso" com "+ a vencer", selo "Em dia", aviso de
  loja desatualizada na Distribuição (hoje só uma loja externa está velha).
- Item 35: modal mais leve; aba "Histórico" do cobrador sem nomes de outros
  cobradores; gestor vê a linha do tempo da carteira.
- Item 36: pergunta juros × adiantamento; interno pagando a menos não pede
  agendamento e grava "Pagamento parcial" com resumo; externo reagenda a
  visita (sem data/hora no passado); modo noturno do modal.
- Item 37: ao remover/redistribuir um cliente com agendamento, ele é
  cancelado (ou vai junto para cobrador de perfil compatível).

**Pendências que continuam abertas:** conciliação pagamento no app × baixa no
Ciclone (o sync sobrescreve o recebido todo dia; 59 de 104 mudanças do app
baixadas depois — levar para a reunião); pagamento real da loja com venda
grande (item 30) a repetir; tela do externo ainda mostra saldo total (item
34); memoizar o `value` do `CollectionContext` se o modal ainda engasgar.

### Item 37 — Agendamento segue o cliente quando ele sai da carteira — 2026-11-09

**Achado.** Nenhum caminho que tira o cliente da carteira (inativar cobrador,
distribuição, remover cobrador, liberar) mexia no agendamento ativo; só a
quitação total cancelava. O agendamento ficava com quem não tem mais o
cliente (a RLS esconde dele), aparecia atrasado no Acompanhamento e, pelo
índice de um agendamento ativo por cliente, **bloqueava o novo cobrador de
agendar**. Em produção: 20 visitas presenciais presas (16 de cobrador
inativado, de abril/2026; 4 de clientes removidos de um externo). Os
agendamentos de contato da carteira estavam todos com o dono certo.
Observação: `atribuir_clientes_em_lote` recusa cliente com agendamento ativo,
então a transferência "leva o agendamento junto" quase nunca acontece.

**Regra nova** (migration `20261109000009_agendamento_segue_carteira`,
gatilho por comando em `BANCO_DADOS` quando `user_id` muda): agendamento
ativo cujo cobrador não tem mais parcela do cliente passa para o novo
cobrador se o canal for do perfil dele (presencial = Externo; ligação/
WhatsApp = carteira); senão é **cancelado** ("cliente saiu da carteira do
cobrador", `cancellation_approved_by = 'sistema (saiu da carteira)'`). A
mesma migration cancela os 20 presos. Testado em transação descartada:
remover cobrador → cancela; passar para outro interno → agendamento vai junto;
a migration inteira cancela exatamente 20.

**Modo noturno** no "Distribuir Pagamento" (classes `dark:` no padrão do
AcordoModal/Atender).

### Item 36 — "Distribuir Pagamento": juros, vencido × a vencer e acompanhamento por perfil — 2026-11-09

**Caso real.** Cobrador interno recebeu a parcela vencida com juros. O
excedente (juros) abateu a parcela seguinte, a vencer; o modal tratou como
"pagamento parcial" porque o saldo TOTAL (com parcelas a vencer) não zerou e
pediu reagendamento; o reagendamento virou **visita presencial** (invisível na
agenda do cobrador de carteira, que só lê ligação/WhatsApp, e bloqueando novos
agendamentos do cliente pelo índice de um ativo por cliente); nenhuma
interação foi gravada. Limpeza feita com autorização: visita cancelada (status,
sem apagar) e interação registrada.

**Como juros funcionava.** App e `process_payment` não têm juros: tudo que
passa da parcela abate a próxima. O Ciclone registra juros/multa à parte na
baixa (`fntbd_valorjuro`/`fntbd_valormulta`) e o sync traz só o principal
(valor − saldo) e **sobrescreve o recebido de todas as parcelas a cada
execução**. Medido: das 104 mudanças de parcela feitas por pagamento no app,
74 foram alteradas depois pelo sync, 59 para menos — parte é baixa ainda não
lançada no Ciclone (tema da conciliação app × Ciclone, pendente da reunião).

**Mudanças:**
- Migration `20261109000008_pagamento_juros_separado`:
  `sale_payments.juros_amount` (≥ 0) e `process_payment(..., p_juros_amount)`
  (DROP + CREATE, corpo de produção). `payment_amount` continua sendo o
  principal aplicado nas parcelas.
- Modal: quando o valor passa do vencido, pergunta se o excedente é **juros/
  multa** (não abate parcela) ou **adiantamento**. Distribuição parcela a
  parcela, vencimento mais antigo primeiro (antes: venda de menor saldo
  primeiro). Com acordo ativo segue a regra antiga, sem a pergunta.
- Reagendar só se **sobrar vencido**, e **só para o cobrador externo**
  (visita presencial). Decisão do usuário (2026-11-09): o cobrador de
  carteira **não agenda** no "Distribuir Pagamento" — só grava a interação
  ("Pagamento integral/parcial", com resumo automático). Se ficou sem
  vencido, a interação conclui o contato agendado (RPC `registrar_contato`);
  se foi parcial, o contato agendado fica como está. Gestor: só o pagamento.
- Data/horário no passado bloqueados; sem `alert()` nessa janela.
- Pagamento e acompanhamento em passos separados: se o segundo falhar, o
  pagamento vale e o aviso diz o que faltou.
- Histórico de Contatos (Detalhes do Cliente) agrupa as linhas gravadas
  juntas: um contato de carteira grava uma linha por título em aberto e a
  tela mostrava o mesmo contato repetido (4× num cliente com 4 títulos).
- Limpeza do caso: a interação ficou duplicada (o cobrador registrou pelo
  "Atender" minutos antes da limpeza); por decisão do usuário ficou a da
  limpeza e as 4 linhas do cobrador foram apagadas (cópia guardada antes).

### Item 35 — Detalhes do Cliente: velocidade e aba "Histórico" para todos — 2026-11-09

**Travamento.** O saldo de cada venda (`calculateSaleBalance`) varria a lista
inteira de títulos carregada a cada chamada, e o modal chamava isso 3× por
venda ao abrir e 1× por venda visível a cada clique; as funções do contexto
eram recriadas a cada atualização, então os `useMemo` do modal nunca
aproveitavam. Corrigido sem mudar regra: índice "títulos por cliente"
(`rawCollectionsByDocument`/`collectionsByDocument`) no `CollectionContext`,
`calculateSaleBalance`/`getSalePayments` com `useCallback`, e no modal o
saldo de cada venda é calculado uma vez (`saldoPorVenda`). A consulta de
token a cada 3 s só roda com pedido pendente. Fica para depois (se ainda
engasgar com atualização em tempo real): memoizar o `value` do contexto.

**Histórico.** Antes: "Histórico" (carteira + baixas) só para o gestor, e o
Histórico de Contatos/visitas/reagendamentos escondido dentro de "Ver Dados".
Agora "Ver Dados" é só cadastro + Ciclone; "Histórico" existe para todos com
contatos, visitas realizadas, reincidência e baixas. Só o gestor vê a linha do
tempo da carteira e os nomes (quem registrou, carteira de quem). No banco,
`atribuicoes_historico` e `recebimentos_historico` deixam de ser legíveis por
qualquer logado (migration `20261109000007_historico_leitura_por_perfil`):
gestor vê tudo; cobrador vê a atribuição em que está envolvido e as baixas de
parcelas da carteira dele. Antes de aplicar, conferido que só telas de gestor
leem essas tabelas e que os gatilhos que gravam são `SECURITY DEFINER`.
Aplicada em 2026-11-09, `check:db` OK. Simulado no banco (transação
descartada): cobrador interno com 1.122 clientes leu 2.860 atribuições (0 de
outros) e 6.355 baixas de 1.057 clientes; gestor leu tudo (16.797 / 140.958).
Falta teste na tela.

### Item 34 — Carteira: mostrar o que precisa ser cobrado — análise 2026-11-09

Dúvida do usuário: cliente com ~R$ 450 só em parcelas a vencer na carteira
de um cobrador interno — deveria estar lá? Análise (sem mudar código):
- **Seleção correta com os dados do momento**: a parcela vencida em 30/10
  foi paga em 04/11 na loja, mas o pagamento só entrou no sistema em 09/11
  (importação). Em 06/11 a distribuição via 7 dias de atraso → faixa 3–60.
  Hoje atraso 0; continua com o cobrador pela regra "abaixo da 1ª faixa fica
  com ele" (item 25, sem vai-e-vem).
- **Exibição inconsistente**: a carteira lista todo cliente com saldo e
  mostra `pendingValue` (vencido + a vencer) na linha, "Valor Pendente" e
  "Volume em Aberto". Medido: 329 clientes em carteiras sem nada vencido; %
  a vencer do volume exibido vai de 0% (Jurídica) a 82% (Vanessa); Monalisa
  22%, Jonathan 20%, José 26%. E a mensagem do WhatsApp (item 32) já usa só
  o vencido — dois números diferentes para o mesmo cliente.
- **Contradição na regra**: "carteira só com atrasados" × "abaixo da 1ª faixa
  fica com o cobrador": tirar o cliente quando o atraso zera traz o
  vai-e-vem de volta (sai hoje, volta 3 dias após a próxima parcela, talvez
  para outro cobrador pela carga). E "a cobrar" (vencido) ≠ "negociável"
  (total, o acordo inclui parcelas a vencer).

**Recomendações aceitas pelo usuário** ("a lógica interna não estava
errada, só a forma como estávamos vendo"):
1. Valor principal da carteira = só o vencido (`clientOverdueAmount`, regra
   única) na linha, ordenação, volume e meta; "+ R$ X a vencer" secundário;
   total completo só no Detalhes do Cliente.
2. Cliente sem nada vencido continua com o cobrador, mas numa seção/aba
   "Em dia (aguardando vencimento)", fora da fila, das contagens e do volume.
3. Distribuir só com dados atualizados: sync/importação antes de simular;
   avaliar aviso de importação antiga por loja.

**Decisão do gerente (mesmo dia):** "não é para sair da carteira, só deixar
claro quando a dívida é vencida ou a vencer". A aba "Em dia" que tirava
esses clientes da fila foi desfeita antes do commit; a regra "abaixo da 1ª
faixa fica com o cobrador" (item 25) continua.

**Implementado (2026-11-09):**
- `clientBalanceSplit` (`filters/clientStatus`, regra única, ciente de
  acordo ativo): saldo do cliente em `vencido` × `aVencer`;
  `clientOverdueAmount` passa a usá-la.
- Carteira do cobrador de carteira (`CollectorDashboard`,
  `InternalCollectorWallet`): coluna "Em atraso" (era "Valor Pendente")
  mostra só o vencido, com "+ R$ X a vencer" abaixo; selo verde "Em dia — só
  parcelas a vencer" quando nada venceu; ordenação por valor usa o vencido;
  card "Volume em Atraso" (era "Volume em Aberto") só com o vencido + linha
  "+ R$ X a vencer (ainda no prazo)"; "Total de Clientes" mostra quantos estão
  em dia; ticket médio sobre o vencido. Todos os clientes continuam na Agenda
  e na Carteira completa. WhatsApp usa o mesmo `vencido`.
- Migration `20261109000006_lojas_ultima_baixa_externa` (só leitura, só
  gestor): por loja, quando a última baixa vinda de fora do app
  (`recebimentos_historico.origem <> 'app'`) entrou no sistema — não há log
  de importação. Tela Distribuição, passo 3: aviso âmbar com as lojas com
  cliente em aberto sem baixa nova há mais de 2 dias (ou nunca). Sem a
  migration, o aviso só não aparece. Em 09/11: Itapipoca Ext sem baixa
  desde 06/10.
- Fora do escopo: a tela do cobrador externo (rota/visitas) segue com o
  saldo total.
- **Selo do contato agendado (mesmo dia):** dúvida do usuário sobre a data
  "Ligação: 10/11 10:00:00" num card com último contato em 09/11 — conferido
  no banco: não era erro nem fuso (era o retorno agendado para o dia
  seguinte; `scheduled_date` é data pura). Selo passou a dizer "Agendado:
  ligação em dd/mm/aaaa às hh:mm" ("Agendamento atrasado" quando passou).
  Horário sem segundos via `formatHorario` (`utils/formatters`) no card,
  Detalhes do Cliente, Detalhes da Venda, Acompanhamento de Visitas e
  Atender.
- **Limpeza de teste (09/11, pedido do usuário):** removido um registro de
  contato de teste (8 linhas de `collection_attempts`, uma por parcela) de
  um cliente usado em teste; histórico de atribuições e parcelas mantidos.

### Item 33 — Distribuição: regras mestre — 2026-11-09

Usuário: "Jonathan tem 73 clientes, acho que deveria ter mais". Medido: as 4
faixas dele (todas ativas desde depois de 06/11; 3–60 e 61–90 nas 3 lojas,
91–365 em Eusébio/Messejana, 366–948 em Eusébio) cobrem 723 clientes com
saldo; 73 com ele, **650 com cobradores sem regra** (Samila 469, Carlos 79,
Beatriz 70, Francisco 21, Jurídica 11), nenhum sem cobrador. Não era erro: o
plano (item 25) tratava carteira de cobrador sem regra como manual.

Decisão do usuário: "as regras da Distribuição são mestre; o que estiver lá
é o que deve ser". Casos de borda perguntados, respostas: cliente coberto
vai para o dono da regra **venha de qualquer cobrador** (inclusive externo e
Jurídica); cliente que nenhuma regra cobre, com cobrador sem regra, **sai**
(fica sem cobrador). Migration `20261109000003_distribuicao_regra_mestre`:
`plano_distribuicao_carteira` copiada de produção sem o bloco "cobrador sem
regra: não mexe" (diff = só esse bloco). Travas mantidas (acordo/agendamento
ativo, Falecido, "Aguardando <perfil>"). Texto da tela Distribuição
atualizado. **A migration não move ninguém**: só o "Aplicar" da tela move.
Impacto esperado grande (todo cobrador sem regra perde a carteira ao
aplicar) — simular e mostrar por cobrador antes.

**Inativos (migration `20261109000004`, aplicada 2026-11-09)** — pedido do
usuário: "quando o usuário fica inativo, todos os seus clientes devem ficar
sem cobrador e vazio". Gatilho `trg_users_libera_carteira_ao_inativar`
(`active` → false: `user_id` e `situacao` NULL, motivo `cobrador_inativado`
no histórico, usa a exceção `cobranca.liberacao_autorizada` do
`protege_atribuicao`) + liberação única de quem já estava inativo: 17.105
parcelas / 1.828 clientes (Beatriz 811, Samila 766, Luís 251), conferido no
histórico. Tela Usuários recarrega os clientes ao desativar. Usuário
confirmou: "a lógica dos inativos está correta".

**Mudança de rumo (mesmo dia, antes de qualquer aplicação):** o usuário
reviu a regra mestre ("acho que fiz besteira"; "a base do Francisco não é
para sair"; "esse sistema não deveria retirar da outra carteira — o gestor
deve ter a responsabilidade"). Nenhuma distribuição tinha sido aplicada com
a `0003`. Migration `20261109000005_distribuicao_retirar_com_selecao`:
plano/prévia/aplicar ganham `p_retirar_de uuid[] DEFAULT '{}'` (DROP +
CREATE; prévia e aplicar copiadas de produção trocando só assinatura e a
chamada ao plano). Cobrador **ativo sem regra** = carteira manual: cliente
que nenhuma regra cobre fica; cliente coberto volta como ação `retido` e só
vai para o dono da regra se o gestor marcou aquele cobrador. Cobrador com
regra: como antes da `0003`. Inativo não segura nada. Tela: aviso "Existem
clientes atrelados a outro cobrador nesta distribuição" com checkbox por
cobrador (desmarcados), marcar exige simular de novo, confirmação cita de
quem retira. Front publicado chama sem o parâmetro → nada é retirado.

### Item 32 — WhatsApp: valor em atraso e aba única no computador — 2026-11-09

- A mensagem do card citava `pendingValue` (total em aberto, com parcelas a
  vencer). Agora cita só o vencido: regra nova `clientOverdueAmount`
  (`filters/clientStatus`, mesmo recorte de `clientMaxOverdueDays`, ciente de
  acordo ativo). Sem nada vencido: "suas parcelas em aberto", sem valor.
- Pedido: "WhatsApp Web conectado dentro da plataforma". **Impossível
  embutir**: o web.whatsapp.com bloqueia iframe (X-Frame-Options/CSP). Feito:
  `src/utils/whatsapp.ts` (`abrirWhatsApp`) — no computador vai direto ao
  `web.whatsapp.com/send` numa aba de nome fixo (`whatsapp_cobranca`),
  reaproveitada a cada cliente (sem `noopener`, que faria o navegador ignorar
  o nome; o vínculo é cortado com `opener = null`); no celular segue `wa.me`
  (abre o app). Aplicado nos 4 pontos que montavam `wa.me` (card da carteira,
  acordo, CollectionModal, Atribuição). WhatsApp de verdade dentro do app só
  com a API oficial (WhatsApp Business) — projeto à parte, não avaliado.

### Item 31 — Detalhes do Cliente: abas na lista de vendas — 2026-11-09

Abas **Todos | Em aberto | Pagos** com contagem ("Em aberto" mostra quantas
estão em atraso). Decisão do usuário: "Em aberto" (toda venda com saldo,
mais atrasada primeiro) em vez de só "Em atraso", para venda só com parcela
a vencer não sumir. Venda toda fora da cobrança só em "Todos". Abre em
"Em aberto" quando há dívida.

### Item 30 — Número da venda do Ciclone não cabe em `integer` no pagamento — 2026-11-09

Usuário: "Distribuir Pagamento" deu `400` num cliente real. Causa:
`BANCO_DADOS.numero_titulo` é `bigint` (o Ciclone gera números como
2603244482; o maior é 23121321703), mas o pagamento usava `integer` no
parâmetro `p_sale_number` de `process_payment` e de
`registrar_ajuste_recebimento` ("Editar Pagamentos") e na coluna
`sale_payments.sale_number`. Acima de 2.147.483.647 o PostgREST recusa a
chamada antes de executar — nada é gravado. 4.028 títulos acima do limite;
562 clientes com saldo afetados (o cliente do relato tinha só esse título em
aberto). Não tem relação com as mudanças do dia: o número vem do Ciclone desde
a importação; foi a primeira tentativa de pagar uma dessas vendas pelo app.

Migration `20261109000002_numero_venda_bigint_no_pagamento`: os três viram
`bigint`. Corpos das funções **gerados de produção** (`pg_get_functiondef`)
por script, trocando só o tipo — diff contra produção = só a assinatura.
DROP + CREATE (o tipo do parâmetro é parte da assinatura) com EXECUTE para
`authenticated`/`service_role`, como em produção. A view
`daily_payment_report` depende da coluna e é recriada igual (definição,
comentário e grants de produção). Front não muda (número JS cobre até 2^53).
**Aplicada 2026-11-09** (`db push` do usuário): `check:db` OK; conferido no
banco — só as assinaturas `bigint` existem (nenhuma sobrecarga `integer`
sobrando), ACL/SECURITY DEFINER/search_path iguais aos de antes, coluna
`bigint`, view com os mesmos grants respondendo; 1.133 pagamentos intactos.
Pendência anotada: `GeneralPaymentModal` ainda usa `alert()` nativo em
validações.

### Item 29 — Código do cliente do Ciclone — 2026-11-09 (em andamento)

Pedido: o ERP e o financeiro identificam o cliente pelo código do Ciclone; o
app só tinha CPF/CNPJ (o código da SSÓtica existe, mas não é usado — fora).
Medido no Ciclone (só leitura): 1.890 CPF/CNPJ, 1.889 com um código só e 1
com dois; faixa 100001–102423.
- **Migration `20261109000001_clientes_codigo_cliente_erp`**: coluna
  `clientes.codigo_cliente_erp text`, espelho do ERP (o sync sobrescreve).
  Texto porque o documento com dois códigos guarda os dois ("100123, 100456").
- **Sync** (`sync_financeiro.py`, fora do git; backup antes da edição): lê
  `pgcln_codigo`, junta os códigos por documento (`juntar_codigos_cliente`) e
  grava junto dos outros campos do ERP; sem a migration, segue sem a coluna
  (`CAMPOS_ERP_OPCIONAIS`). Dry-run conferido.
- **Front**: `clientesRegistry` tenta a coluna nova e cai para as anteriores;
  "Cód. <código>" no card do cobrador, na Atribuição (+ coluna "Código
  Ciclone" no Excel), na agenda de contato e na ficha (cabeçalho + "Dados do
  Ciclone"); código entra na busca (carteira, Atribuição, agenda de contato e
  de visitas).
- **Ordem**: `db push` → `check:db` → sync → teste → commit → push do front.
- **2026-11-09**: `db push` feito pelo usuário, `check:db` OK; sync manual às
  10:22 gravou o código nos 1.888 clientes do Ciclone (100002–102423), sem
  código repetido entre clientes e nenhum com dois códigos (o documento com
  dois no ERP só tem títulos em um deles nas empresas sincronizadas).

### Item 28 — Busca por CPF/CNPJ só com os números — 2026-11-09 (`f756638`)

O documento é gravado formatado e a busca comparava o texto cru: era preciso
digitar a máscara. Regra única `documentoCombina` (`src/filters/documento.ts`):
o texto cru continua valendo; termo só com números/pontuação e 3+ dígitos
compara só os dígitos dos dois lados; termo com letras ("otica 2") não entra
na comparação por dígitos. Aplicada nas 8 buscas por documento (filtros da
carteira/Atribuição em `predicates.ts` e `CollectionContext`, agenda de
contato, Acompanhamento de Visitas, Gestão de Lojas e 3 buscas do
`VisitScheduler` — duas delas já tinham regra própria por dígitos, agora
unificadas). Fora: histórico de Autorizações (busca feita no servidor).

### Item 27 — Detalhes do Cliente: parcelas pelo saldo — 2026-11-09 (`15e780a`)

Usuário: "algo de errado na lógica das parcelas, no que condiz a atraso".
O modal decidia "paga" por `status.includes("pago")`. Medido em produção:
18.628 parcelas `recebido` (Ciclone, sem "pago") apareciam com bolinha
vermelha e atraso desde o vencimento; 42 `Pago`/`Pago Parcial` com saldo
apareciam quitadas, sem atraso. Correções em `ClientDetailModal.tsx`:
- situação da parcela por `hasInstallmentBalance` (fora da cobrança → cinza,
  sem atraso);
- `formatDaysOverdue`: os dias restantes não descontavam os anos (400 dias
  saíam "1ano 1mês 10d"; certo 5d);
- valor da parcela = `valor_original` (base dos totais Total/Pago/Falta),
  com "reaj." quando o reajustado difere (~460 parcelas); "desc." e "falta"
  em parcela parcial;
- resumo "Maior atraso" na aba Vendas via `clientMaxOverdueDays` (mesma regra
  da carteira, ciente de acordo ativo) e aviso de acordo ativo — atraso dos
  títulos originais em cinza nesse caso;
- parcelas em ordem de vencimento; removido `console.log` a cada recálculo.

### Item 26 — Dados de cadastro do Ciclone (razão social, contato) — 2026-11-06

Pedido do usuário: muitos clientes do Ciclone não usam o nome da empresa e os
cobradores ficam confusos. Diagnóstico: o sync gravava só o **nome fantasia**
(`nomefantasia or nome`) e descartava a razão social — 1.828 dos 1.891
clientes têm os dois diferentes ("OTICAS ELISA" × "LUCIANO DA SILVA MOURA
LTDA"). Contato, vendedor e região também não vinham.

Decisão (usuário, recomendada): `clientes.nome` **continua o fantasia** (busca,
listas e histórico intactos); colunas novas para o resto.

- **Migration `20261106000011_clientes_dados_erp`**: `razao_social`,
  `contato_nome`, `contato_telefone`, `contato_telefone2`,
  `vendedor_responsavel` (nome via `pg_funcionario`), `regiao`
  (`pg_regiao.pgreg_descricao`), `observacao_erp`, `erp_atualizado_em`.
  **Espelho do ERP**: o sync sobrescreve sempre (inclusive apagando);
  diferente de nome/telefones/e-mail, que ele só preenche se vazios. Correção
  desses campos é no Ciclone. Fora do Ciclone ficam `NULL`.
- **Sync** (`Ciclone/Esquema_SQL/sync_cobranca/sync_financeiro.py`, fora do
  git): `CAMPOS_ERP`/`CAMPOS_EDITAVEIS`; só regrava cliente com diferença;
  `'null'` literal da observação vira `NULL`; se a migration não estiver
  aplicada, segue sem os campos novos (warning no log) — os títulos não param.
  Dry-run conferido 2026-11-06 (joins 1:1, 35.767 títulos, mesma contagem).
- **Front**: regra única em `src/utils/clienteNome.ts`
  (`razaoSocialDistinta` — só mostra se diferente do nome;
  `nomeJuridicoCliente` — razão social para documento jurídico). Razão social
  entra na busca (filtros, Atribuição, agenda do externo), na lista do
  cobrador, na Atribuição (+ coluna no Excel), no cabeçalho e em "Ver Dados"
  da ficha (com bloco "Falar com" e "Dados do Ciclone"), e no **Termo de
  Acordo/resumo, que agora saem em nome da razão social** do CPF/CNPJ.
  `clientesRegistry` tenta as colunas novas e cai para as anteriores sem a
  migration.
- **Ficou de fora**: situação do cadastro (`pgview_situacao`: E/P/I/B/S/A/V/C
  — significado não confirmado), limite/obs. de crédito, e-mail financeiro
  (10 clientes), endereços de cobrança/entrega (só 5/12 diferem).
- Observação: a extração do sync leva ~2,5 min (antes ~25 s) — medido igual
  sem os joins novos, vem do `LATERAL` de baixas da etapa 3a.
- **No ar em 2026-11-06**: `db push` da 0011 + `check:db` OK; sync manual às
  17:13 (1.888 clientes com dados do ERP: razão social 1.888, contato 632,
  telefone 184, vendedor 1.879, região 1.644). Front em `9907c12`.
- **Teste 2026-11-09**:
  - *Gestor, na tela* (OK): Lista de Clientes mostra a razão social sob o
    fantasia e a busca por "M DE JESUS PEREIRA" acha a Ótica Modelo; ficha
    "Ver Dados" com razão social, "Falar com" (Manoel de Jesus Pereira +
    botão Ligar) e "Dados do Ciclone" (vendedor, região BA/SE-1).
  - *Cobrador, por código + dados de produção* (servidor de dev caiu por
    memória antes do teste na tela): o nome exibido vem de `clientes.nome`
    (= fantasia; `mapRowToCollection`), e a RLS `select_dono_ou_gestor` deixa
    o cobrador ler o cadastro dos clientes dele. Hoje só **José – Cobrança
    Interna** tem clientes do Ciclone (263; + 3 do Cobrador Externo Teste):
    todos com cadastro, nome e razão social; 255 com razão ≠ fantasia; os 8
    iguais são 4 CPFs (sem fantasia) e 4 CNPJs cujo nome no ERP já é a razão
    (Otica Nacional Ltda, Oticas Universal Ltda, Fc/Vc Comercio).
  - *Termo de Acordo, por código*: os 3 pontos (resumo "Salvar PDF", Termo na
    criação, Termo reaberto no detalhe) usam `nomeJuridicoCliente`, com a
    mesma chave de `clientesRegistry` da ficha. **Falta abrir o PDF**
    (quebra de linha de razão social longa) — login `jose_focco`.
- **Onde a informação aparece / falta (levantado 2026-11-09):**
  - Já tem razão social: lista do cobrador (card), Atribuição (+ Excel),
    ficha (cabeçalho + "Ver Dados"), `AcordoModal`, Termo/resumo, buscas.
  - "Falar com"/vendedor/região: **só** na ficha "Ver Dados".
  - **Onde o cobrador está falando com o cliente**: `LogContactModal`
    ("Atender": razão social + faixa "Falar com" com telefone clicável) e
    `ContactScheduler` (razão social na lista e na busca) — **feito
    2026-11-09, `cf68ed7`**. A decidir com o usuário: o modal de
    telefones do card (`CollectorDashboard`) não oferece o telefone do
    contato do ERP; a mensagem de WhatsApp do card diz "Olá <fantasia>" — o
    `contato_nome` seria o natural.
  - Fantasia basta (não mexer): telas de gestor (Acompanhamento de Visitas,
    pedidos de cancelamento), relatório de caixa, mapa de rota, notificações.

### Item 25 — Distribuição da carteira por regra — 2026-11-06

Pedido do usuário: a faixa no cadastro de Usuários não fazia sentido sozinha
(só alimentava "Clientes urgentes" e o painel do Resumo; nada entregava
cliente a ninguém). Ideia dele: "José: 1 a 60 nas lojas X e Y; outro: 61 a
120 na loja Z", centralizado. Crítica feita e recomendações aceitas ("faça
logo, aplicando as melhores propostas"):
- **Regra = faixa (inclusiva) + lojas** por cobrador, 1 vigente por cobrador
  (`collector_overdue_ranges.lojas`, NULL = todas). Teto passou de exclusivo
  para **inclusivo** ("1 a 60" cobre o dia 60): `faixa_cobre_cliente` no banco
  e `faixaCobreAtraso`/`diasAteSairDaFaixa` em `filters/priority.ts`;
  `clientes_fora_da_faixa` ajustada (corpo copiado de produção).
- **Tela nova "Distribuição"** (`CarteiraDistribuicao.tsx`, menu do gestor):
  regras editáveis por linha; cobertura por loja (barras, buracos "sem
  cobertura", trechos "divididos"); **simular** (`distribuicao_carteira_previa`,
  só leitura) e **aplicar** (`aplicar_distribuicao_carteira`, confirmação em 2
  cliques, recalcula o plano no servidor, motivo `distribuicao_regra` no
  histórico de atribuições).
- Plano (`plano_distribuicao_carteira`, interna): só mexe em cliente sem
  cobrador ou cujo cobrador tem regra que não o cobre mais; cobrador sem regra
  = carteira manual intocada. Sobreposição divide pela carga (quem tem menos
  clientes em aberto recebe). Loja do cliente = loja do título em aberto mais
  atrasado. Fora: Falecido; "Aguardando <perfil>" só vai para aquele perfil.
  Acordo/agendamento ativo travam. Regra de situação vem de
  `config/profiles.distribuicaoPerfisPayload` (não duplicada no SQL).
- `distribuir_clientes_cobradores()` (legada, qualquer logado executava,
  distribuía tudo para `collector` inclusive inativos, sem auditoria) **removida**.
- Usuários refeita: valores visíveis por linha (faixa+lojas → abre
  Distribuição; gestor; meta do mês), busca, filtro por perfil, inativos
  ocultos, ações visíveis, dark mode. "Faixa & Equipe" virou só gestor.
  `encerrar_faixa_atraso_cobrador` (migration 6) permite remover a regra.
- **Testado em transação desfeita (ROLLBACK) em produção** com as regras de
  hoje (Francisco 1–60, José 3–948): ~4 s; 1.769 entram, 323 trocam, 309
  ficam sem cobrador, 71 travados por agendamento, 1.286 sem regra. Nada
  gravado (coluna `lojas` conferida inexistente depois).
- **Revisão (mesmo dia), migration `20261106000008`**: comparando com o Cedrus
  (a mesma cobradora com "3 a 60" e "366 a 948" nas mesmas lojas), o usuário
  pediu **várias regras por cobrador**, **sem dois cobradores na mesma faixa
  e loja**, e lembrou que o cliente sem tratamento migra entre cobradores e
  volta a ficar sem ninguém se sair da faixa de todos; atraso sempre pela
  **parcela vencida mais antiga** (loja = a dessa parcela). Feito: sai o índice
  de 1 regra vigente; `salvar_regra_carteira` (cria/edita uma regra, recusa
  sobreposição com mensagem "Conflito com a regra de X…", `LOCK` contra
  corrida) e `encerrar_regra_carteira` substituem definir/encerrar por
  cobrador; `cliente_loja_referencia` (SQL) e `clientReferenceStore` (TS);
  plano e `clientes_fora_da_faixa` consideram qualquer regra do cobrador;
  `executar_saida_carteira_fora_da_faixa` removida; Clientes urgentes emendam
  regras contíguas do mesmo cobrador (`diasAteSairDasRegras`); tela com
  "+ Adicionar faixa" por cobrador e "Conflito" em vermelho na cobertura.
  Testado em transação desfeita como gestor: 2ª faixa da Monalisa aceita,
  José 30–90 em Crateús recusado, José 61–365 (vizinha) aceito, plano ok.
  Obs.: as 2 regras de teste (Francisco, José) foram encerradas pelo usuário
  na tela; nenhuma distribuição aplicada ainda.
- **Ativa/pausada e saída pelo teto (migrations `0009`/`0010`)**: regra tem
  `ativa` (como a coluna "Ativo" do Cedrus). Decisões do usuário após ver a
  simulação: inativa = **pausada** (não entrega cliente novo, mas o cobrador
  mantém os que já tem nela); cliente **abaixo da primeira faixa** do cobrador
  na loja fica com ele (atraso só cai quando paga — sem vai-e-vem); cliente no
  **buraco entre faixas** do mesmo cobrador sai. Conflito só entre regras
  ativas (rechecado ao ativar, `definir_regra_carteira_ativa`).
- **Aplicado em produção 2026-11-06 19:12 UTC** (gestor Erick, pedido explícito
  do usuário): regras do Cedrus — Monalisa 3–60 ativa (Crateus, Crateus Ext,
  Novo Oriente) e 366–948 pausada (+ Independencia); José 3–60 e 61–90 ativas,
  91–365 e 366–948 pausadas (Focco Brasil). Resultado: 71 entraram na Monalisa
  (situação "Cobrança Interna"), 310 saíram dela para sem cobrador (204 no
  buraco 61–365, 72 acima de 948, 34 de lojas fora das regras dela); José sem
  mudança. Ressimulação depois: 0 movimentos. Monalisa ficou com 845 clientes.
- **Mesma noite, demais cobradores do Cedrus** (aplicado com "pode aplicar" do
  usuário a cada passo): Jonathan (3–60 ativa em Excellence Eusébio — "Excellence"
  do Cedrus assumido como Eusébio —, Messejana e Independência; 61–90, 91–365,
  366–948 pausadas) +56; Aline Freitas (Poranga 3–60 ativa, 366–948 pausada)
  +76; Aline (Itapipoca 3–60, 61–90, 91–365 e 366–948 com Itapipoca Ext, todas
  ativas) +332; Vanessa (Quiterianópolis 3–60, 61–90, 366–948, todas pausadas)
  0. Depois, a pedido ("clientes fora das faixas podem sair"), **retirados 782**
  clientes que estavam fora das faixas ATIVAS (Monalisa 559: 350 em faixa
  pausada + 209 abaixo da 1ª faixa; José 223: 33 + 190), via UPDATE em
  transação com motivo `distribuicao_regra` — operação pontual, a regra do
  plano (0010) continua mantendo pausada/abaixo da 1ª faixa nas próximas
  distribuições. Carteiras finais: Aline 332, Monalisa 286, Aline Freitas 76,
  José 56, Jonathan 56. Ressimulação: 0 movimentos.
- Pendente: teste ao vivo de Usuários e do "Atender" (item 24); automação diária (fase 2) não feita;
  automação diária (fase 2) não feita de propósito; "Clientes urgentes" e
  o painel do Resumo seguem só por dias (sem loja).

### Item 24 — "Registrar contato" unificado (cobrador de carteira) — 2026-11-06

Pedido do usuário: "Registrar Interação" e "Reagendar" eram dois botões de um
fluxo só. Problemas encontrados no desenho antigo:
- "Não atendeu" pelo Registrar marcava o agendamento como **realizada** e não
  criava o próximo; o "Agendar" seguinte nascia **fora da cadeia** de
  reagendamento (Reincidentes não via).
- Reagendar **não gravava tentativa** nem observação: histórico de Tentativas
  vazio e o cliente seguia na seção "Sem contato" mesmo ligando todo dia.

Agora (decisões do usuário, com as recomendações):
- Um modal (`LogContactModal`, título "Registrar Contato"): resultado,
  observação, data da promessa e **próximo contato** (canal/data/hora,
  sugerido pelo resultado: não atendeu/mensagem → amanhã; promessa → dia
  seguinte ao prometido). Mostra antes de salvar o que vai acontecer.
- **Contato efetivo** → agendamento ativo vira `realizada` (conta na meta) e
  o próximo é um agendamento novo de **acompanhamento**. **Não efetivo** com
  próximo → `reagendada` na mesma cadeia, motivo derivado do resultado
  (`rescheduleReasonForAttemptResult`, `attemptReschedulesActiveContact` em
  `config/collectionAttempts.ts`). Sem próximo → `realizada`, como antes.
- Modo **"Só remarcar (sem contato)"** dentro do mesmo modal, com os motivos
  de reagendamento — usa a `reagendar_visita` direto, sem tentativa.
- Tudo numa transação: RPC `registrar_contato` (migration
  `20261106000004`, `SECURITY INVOKER` — RLS de `collection_attempts` e
  `scheduled_visits` faz o papel do guard). Confere que o agendamento ativo
  que a tela viu ainda é o do banco; SPC libera a carteira na mesma transação
  (antes um erro na liberação era só logado).
- `RescheduleContactModal` removido; na linha da carteira o botão de
  calendário só aparece para **agendar** quando não há contato agendado.
- Montador das notas de reagendamento saiu do `CollectionContext` para
  `config/rescheduleReasons.buildRescheduleNotes` (usado pelos dois caminhos).

Migration aplicada em 2026-11-06, `check:db` OK (função INVOKER, sem EXECUTE para anon).
**Testado ao vivo em 2026-11-06** (Cobrador Externo Teste, cliente João Siriano
Soares atribuído para o teste), conferido no banco: (A) não atendeu sem
agendamento → cria acompanhamento; (B) não atendeu com agendamento →
`reagendada`, motivo `nao_atendeu_reagendar`, cadeia from/to ok; (C) promessa →
`realizada` + novo agendamento no dia seguinte à promessa; (D) só remarcar →
`reagendada` sem tentativa; (E) SPC → `realizada` + cliente liberado
("Aguardando Jurídico", sem cobrador). 5 tentativas por registro (5 títulos em
aberto). Registros de teste apagados depois, a pedido do usuário (cliente
voltou a sem cobrador/sem situação).
Observação: registrar ANTES do dia agendado sugere "amanhã", que pode ser a
mesma data do agendamento atual (remarcação para o mesmo dia).

**Revisão, mesmo dia — "Atender" em 2 etapas** (pedido do usuário: "Registrar
contato" e "Agendar contato" faziam a mesma pergunta — quando falo com ele de
novo — em dois botões). Só tela, sem migration; cada caminho chama o mesmo de antes:
- Botão único **"Atender"** na linha da carteira (o de agendar sumiu;
  `ScheduleContactModal` removido). **Cancelar agendamento continua botão
  próprio** (ação diferente, com motivo).
- Etapa 1 "O que aconteceu": **Fiz o contato** (resultado/observação/promessa)
  ou **Não fiz contato** (com agendamento: motivo da remarcação; sem: só
  agenda). Etapa 2 "Próximo contato" **obrigatória**: canal/data/hora
  sugeridos, observação quando nasce agendamento novo, e checkbox "Não agendar
  próximo contato" (antes, data vazia = sem próximo implícito; agora a escolha
  é explícita). Resultado SPC salva direto da etapa 1.
- Caminhos: fiz contato → `registrar_contato`; não fiz com agendamento →
  `rescheduleVisit` (canal fixo, igual ao "só remarcar"); não fiz sem
  agendamento → `scheduleVisit` (igual ao antigo Agendar). A observação do
  agendamento de acompanhamento vai anexada em `p_notas_proximo`.
- Trava de 400 ms no submit ao entrar na etapa 2 (ghost click, mesmo caso do
  `AcordoModal`). Não testado ao vivo ainda.

### Item 23 — validar data de parcela não pode ser anterior a hoje — 2026-11-04

Observação do usuário: nada impede, de fato, criar uma parcela com
vencimento no passado. Hoje o único freio é o atributo `min={todayLocalStr()}`
no `<input type="date">` da etapa 3 (`AcordoModal.tsx`) — isso só restringe o
calendário nativo do navegador; não há checagem equivalente em
`handleAvancarParcelas` (que hoje só confere `valor > 0` e `data` não-vazia).
Entrada ("Data da 1ª parcela"/`aplicarDataBase`) também não é validada.
Falta: checar `p.data >= todayLocalStr()` (comparação de string
`YYYY-MM-DD`, sem `Date`/fuso) nessa validação, com mensagem de erro
específica. Não iniciado — só anotado a pedido do usuário.

### Item 22 — histórico de cancelamento (acordo / agendamento) — 2026-11-04

Observação do usuário ao cancelar manualmente em produção o Acordo e o
agendamento/contato do cliente 924.457.801-87: hoje a única tela de
histórico que ele vê é "Histórico de Contatos" dentro de `ClientDetailModal`
→ "Ver Dados" (lê `collection_attempts`). Verificado no código:
- **Acordo**: `cancelar_acordo` (migration `20261030000005`) grava o
  cancelamento na própria linha (`status='cancelado'`, `motivo_cancelamento`,
  `resolved_at`) — o fato fica no banco, mas não há nenhuma tela que liste
  acordos cancelados/quebrados de um cliente.
- **Agendamento/contato**: `cancelScheduledContact` (item 16, commit
  `98a30e4`) grava `status='cancelada'` reaproveitando
  `cancellation_request_date`/`_reason` na própria linha de
  `scheduled_visits` — mesma situação, dado existe, sem tela.

Não é perda de dado, é lacuna de UI. A avaliar: uma aba "Histórico" no
`ClientDetailModal` que junte visitas/contatos cancelados + acordos
cancelados/quebrados, ou basta listar na aba "Ver Dados" existente. Não
iniciado.

### Item 21 — diagnóstico das modalidades de cobrança (externo/interno/terceirizado/jurídico) — 2026-11-04

Pedido do usuário: avaliação crítica e honesta da lógica operacional das 4
modalidades (redundância, inconsistência, diferenças que deveriam/não
deveriam existir, complexidade desnecessária, lacunas, indicadores,
arquitetura) — feita por leitura de código real (`ClientAssignment.tsx`,
`BulkAssignmentModal.tsx`, `AllowedVisitDatesManager.tsx`, migrations de
acordo/faixa de atraso), não por memória. Diagnóstico completo (com "como
funciona hoje / problema / solução recomendada / prioridade" por item) fica
no histórico da conversa — os achados acionáveis viraram os itens 14-21
acima. Ordem sugerida de execução (confirmar com o usuário a cada um,
etapas pequenas, testar antes de seguir — ver [[trabalho-em-etapas]]):
1. ~~Item 14 (guard de agendamento ativo)~~ — concluído, ver detalhe abaixo.
2. ~~Item 15 (transferência não filtra canal)~~ — concluído, ver detalhe
   abaixo (inclui a correção derivada do bug de órfão por guard do item 14).
3. ~~Item 20 (helper `isWalletCollectorType`)~~ — concluído, ver detalhe
   abaixo.
4. ~~Item 17 (unificar liberação de carteira)~~ — concluído, ver detalhe
   abaixo.
5. ~~Item 16 (cancelamento de contato)~~ — concluído, ver detalhe abaixo.
6. ~~Item 18 (`AllowedVisitDatesManager` restringir a externo)~~ — concluído,
   ver detalhe abaixo.
7. ~~Item 19 (documentar dualidade de `visits_goal`)~~ — concluído, ver
   detalhe abaixo.
8. Item 21 (Jurídico) — próximo e último. Depende de decisão de negócio, não é só código;
   perguntar como a cobrança jurídica funciona de verdade hoje fora do
   sistema antes de desenhar qualquer coisa.

### Item 19 — documenta dualidade de `visits_goal` + corrige divergência no cálculo — concluído 2026-11-04

Pedido original: `monthly_goals.visits_goal` muda de significado por
perfil (visita presencial pro Externo, contato EFETIVO pra carteira) sem
isso aparecer no schema nem na UI de indicador — só no modal de edição da
meta. **Escopo expandido com confirmação do usuário**: ao investigar,
achei que `CollectorPerformanceModal.tsx` (histórico mensal por cobrador)
calculava `visitsInMonth` contando qualquer `status === "realizada"`,
SEM aplicar o filtro de contato efetivo que `CollectorDashboard.tsx` e
`EnhancedPerformanceChart.tsx` já aplicavam — inflava o % de carteira
nesse modal especificamente (3º lugar calculando a mesma regra, divergente
dos outros 2).

Corrigido na raiz: `countsTowardVisitsGoal(visit, isWalletCollector)` nova
em `config/collectionAttempts.ts`, fonte única da decisão "essa
visita/contato bate meta?". `CollectorDashboard`/`EnhancedPerformanceChart`
passaram a chamá-la em vez de reimplementar a mesma condição inline;
`CollectorPerformanceModal` ganhou a chamada que faltava — hoje os 3
lugares usam a mesma função.

Documentação: `COMMENT ON COLUMN monthly_goals.visits_goal` (migration
`20261104000006`, **não aplicada em produção ainda**) explicando a
dualidade e apontando pra `countsTowardVisitsGoal` como fonte única.
Rótulo na UI: `CollectorPerformanceModal` mostra "Contatos" em vez de
"Visitas" pra cobrador de carteira (mesmo padrão já usado em
`CollectorsSummary.tsx`); o card agregado de equipe em
`EnhancedPerformanceChart` ganhou tooltip explicando que soma visita
presencial + contato efetivo quando a seleção mistura perfis. `tsc -b`/lint
sem regressão nos 4 arquivos tocados (ajustei a dependência de um
`useMemo` que o eslint sinalizou).

### Item 18 — restringe `AllowedVisitDatesManager` a Externo — concluído 2026-11-04

`AllowedVisitDatesManager` deixava o gestor escolher qualquer um dos 4
perfis de cobrador no dropdown, mas só `VisitScheduler`
(`getNextAllowedVisitDate`, `utils/visitScheduling.ts`) de fato lê
`allowed_visit_dates` — carteira (interno/terceirizado/jurídico) agenda
contato por `ScheduleContactModal`/`ContactScheduler`, que nunca consulta
essa tabela. Configurar data permitida pra um cobrador de carteira seria
config morta, sem nenhum aviso. **Confirmado em produção antes de
restringir** (Management API, read-only): as 93 linhas existentes em
`allowed_visit_dates` são todas de cobradores `collector` — nenhuma de
carteira seria afetada. Dropdown de `AllowedVisitDatesManager` agora filtra
só `type === "collector"` em vez de `isCollectorType` (os 4 perfis).
`tsc -b`/lint limpos.

### Item 16 — cancelamento direto de contato agendado — concluído 2026-11-04

Cobrador de carteira só tinha concluir/reagendar um contato ativo, nunca
cancelar — diferente da visita presencial, que tem fluxo de cancelamento
com aprovação do gestor (`requestVisitCancellation`/`approveVisitCancellation`,
status `cancelamento_solicitado`). **Decisão confirmada com o usuário**:
cancelamento DIRETO (sem aprovação) pra ligação/WhatsApp, só com motivo —
diferente da visita, não há custo de deslocamento perdido que justifique
exigir aprovação.

Implementado: `cancelScheduledContact(visitId, reason)` em
`CollectionContext` — confere o status real no banco antes (mesma cautela
do `rescheduleVisit`), recusa se o canal for `presencial` (defensivo; essa
função só é chamada pela tela da carteira) e grava `status: "cancelada"`
direto, reaproveitando as colunas `cancellation_request_date`/`_reason`
(sem preencher `cancellation_approved_*`, que são exclusivas do fluxo com
aprovação). `CancelContactModal.tsx` novo (mesmo padrão visual de
`RescheduleContactModal`, textarea de motivo, sem `window.confirm`/`alert`
nativo). Botão "Cancelar contato agendado" no `ClientQueueRow`
(`CollectorDashboard.tsx`), visível só quando há `scheduledContact`, ao
lado do botão agendar/reagendar — thread de prop `onCancelContact` por
`InternalCollectorWallet`→`AgendaSection`→`ClientQueueRow` (reusado nas
duas seções, agenda priorizada e Carteira completa). `tsc -b`/lint sem
regressão. **Testado só até onde o navegador permite sem login** (sem
credencial de cobrador de carteira à mão nesta sessão) — usuário precisa
confirmar o clique end-to-end manualmente.

### Item 17 — unificar "desfecho libera cliente da carteira" — concluído 2026-11-04

`config/visitOutcomes.ts` já era o ponto único pra visita presencial
(`visitReleaseSituacao`, casando o TEXTO exato da nota contra
`VISIT_OUTCOMES`), mas ligação/WhatsApp tinha sua própria regra isolada —
um `if (status === "contestou_divida")` direto em `LogContactModal.tsx`,
com a situação `"Aguardando Jurídico"` duplicada como constante local
(`SITUACAO_SPC`). Unificado: `visitOutcomes.ts` ganha `SITUACAO_SPC`
exportado (usado também pela entrada `spc` do catálogo de visita) e
`releaseSituacaoForAttemptResult(result)` — mesma decisão, mas com o
gatilho sendo o `result` ESTRUTURADO de `collection_attempts` (`disputed`)
em vez de texto de nota de visita (que não existe pra ligação/WhatsApp).
`LogContactModal` chama essa função em vez de comparar a string do
dropdown (`status`), então um resultado "disputed" futuro vindo de outro
fluxo (não só esse dropdown) herdaria a liberação automaticamente. `tsc
-b`/lint limpos.

### Item 20 — helper `isWalletCollectorType` — concluído 2026-11-04

Terceiro item da ordem combinada (aquecimento, zero risco). `WALLET_COLLECTOR_TYPES.includes(x as (typeof WALLET_COLLECTOR_TYPES)[number])`
estava repetido ipsis litteris em 7 lugares (`CollectorDashboard.tsx`,
`MonthlyGoalEditModal.tsx`, `EnhancedPerformanceChart.tsx`,
`CollectorsSummary.tsx` ×4). Extraído `isWalletCollectorType(type)` em
`src/config/profiles.ts`, ao lado de `WALLET_COLLECTOR_TYPES`; os 7 lugares
agora chamam a função em vez de repetir o cast. `tsc -b` limpo, lint sem
regressão em nenhum dos 5 arquivos tocados.

### Itens 14 e 15 — guard de agendamento ativo + filtro de canal na transferência — concluídos 2026-11-04

Primeiros dois itens da ordem combinada após o diagnóstico (item 21 abaixo).

**Item 14.** `cliente_tem_visita_agendada_ativa` (criado na automação de
saída por faixa, `20261103000006`) não estava em `atribuir_clientes_em_lote`/
`remover_cobrador_em_lote` — só `cliente_tem_acordo_ativo` travava. Gestor
podia reatribuir/remover cliente com visita/ligação/WhatsApp agendado pra
hoje sem aviso, deixando o agendamento órfão (continuava apontando pro
cobrador antigo). Migration `20261104000005`: mesmo padrão de bloqueio
silencioso (exclui da `UPDATE` via `WHERE`, sem exceção nem contagem
separada) que o guard de acordo já usa nas duas RPCs. **Não aplicada em
produção ainda** — passar pro usuário: `supabase db push`.

**Item 15.** `BulkAssignmentModal`/`assignCollectorToClients` perguntava
"transferir agendamentos?" e movia TODO agendamento `agendada` pro cobrador
novo, sem checar se o canal existe no perfil de destino (ex.: ligação indo
pra um cobrador Externo, que só usa `VisitScheduler` presencial). Nova fonte
única `channelsForCollectorType`/`CHANNELS_BY_PROFILE`
(`src/config/profiles.ts`) mapeia Externo→`presencial`, carteira
(Interno/Terceirizado/Jurídico)→`ligação`/`whatsapp`; a transferência real
(`scheduled_visits.update`) e o patch otimista (`applyLocalAssignment`) e a
contagem exibida no aviso (`pendingVisitsCount`) passam a filtrar por esse
canal.

**Correção derivada, mesma sessão**: implementando o item 15 ficou claro que
a transferência de agendamento (rede e patch otimista) rodava pra **todos**
os clientes do lote, sem checar se o item 14 bloqueou a reatribuição daquele
cliente específico — ou seja, mesmo bloqueado pelo guard novo, o
agendamento ainda migrava pro cobrador novo sozinho, ficando órfão do lado
oposto (cliente com o cobrador antigo, agendamento apontando pro novo).
Corrigido em `assignCollectorToClients`: depois do `UPDATE` em lote, confere
no `BANCO_DADOS` quais documentos candidatos (que têm agendamento aberto e
canal compatível) *de fato* ficaram com `user_id = collectorId` antes de
mover o agendamento — só esses são migrados. A função passa a devolver
`transferredVisitDocs`, que `BulkAssignmentModal` usa tanto pro log final
quanto pro patch otimista (`applyLocalAssignment` ganhou um 4º parâmetro),
pra UI não divergir do servidor.

**Decisão em aberto, não resolvida nesta sessão**: com o guard do item 14
ativo, um cliente com visita/contato ativo **nunca** é reatribuído por essas
duas RPCs — nem quando o gestor escolhe explicitamente "Sim, transferir
agendamentos" no prompt do `BulkAssignmentModal`. Antes do item 14 esse
fluxo funcionava (o agendamento ia junto); agora ele fica parado com o
cobrador atual, silenciosamente (sem orfão, mas também sem transferir nada,
mesmo quando o gestor pediu). Perguntar ao usuário se isso é aceitável
(manager cancela/conclui o agendamento antes de reatribuir) ou se o guard
precisa de uma exceção quando o chamador confirma que vai mover o
agendamento junto.

### Item 13 — agendamento de contato pro cobrador de carteira — concluído 2026-11-04

Pedido do usuário: cobrador interno/terceirizado/jurídico (ligação/WhatsApp)
ganhar agendamento equivalente ao do cobrador externo (visita presencial),
com os mesmos indicadores no painel do gestor, reagendamento, reincidência,
SPC e meta — "não quero copiar, quero adaptar", depois confirmado "pode
reaproveitar o que já existe". Decisão de arquitetura: generalizar
`scheduled_visits` (campo `channel`) em vez de criar tabela paralela —
reaproveita RPC de reagendamento, índice único e indicadores quase sem
mudança de código. Decisões de negócio fechadas com o usuário: agendamento
com data/hora futura; reagendar = remarcar tentativa; meta conta **contato
efetivo**, não qualquer tentativa; cidade/bairro só agrupam a seleção (não
estende `allowed_visit_dates`, que é sobre logística de rota física,
inaplicável a telefone); agendamento em massa como página própria no menu,
não um modo de seleção dentro da Carteira completa.

9 etapas, todas commitadas, `tsc -b`/lint limpos em cada uma (plano salvo
em `C:\Users\User\.claude\plans\rosy-brewing-pond.md`, não está no repo):
1. **Migration**: coluna `channel` em `scheduled_visits` (default
   `'presencial'`, sem impacto em fluxo existente) + RPC `reagendar_visita`
   propagando o canal (commit `63242d9`). Aplicada em produção.
2. **Config**: `rescheduleReasons.ts` ganha motivos por canal;
   `collectionAttempts.ts` ganha `isEffectiveAttemptResult`/`isEffectiveLabel`
   (commit `5e24c8b`). `visitOutcomes.ts` ficou intocado de propósito —
   desfecho de ligação/WhatsApp reaproveita o vocabulário que já existia em
   `ATTEMPT_RESULT_LABELS`/`LogContactModal`, sem duplicar catálogo.
3-5. **Agendar/concluir/reagendar + fila priorizada** (commit `7046507`):
   `ScheduleContactModal`/`RescheduleContactModal` novos; `LogContactModal`
   fecha o agendamento vinculado via `updateVisitStatus` (já existente, sem
   função nova); nova categoria "Agendados para hoje" (maior precedência) na
   agenda priorizada do cobrador; opção "Contestou a Dívida (SPC)" libera o
   cliente pra "Aguardando Jurídico" (mesma regra da visita, caminho
   próprio — ver item 17 acima); widget de acompanhamento diário.
6. **Meta por contato efetivo** (commit `20b816b`): `getMetricsByPeriod`
   (`CollectorDashboard`) e `visitsPerformance`
   (`EnhancedPerformanceChart`) passam a contar só contato efetivo pro
   cobrador de carteira — a contagem "Realizada" exibida continua igual
   (volume de trabalho) pros dois.
7. **Painéis do gestor** (commit `ecf2523`): `VisitTracking` mostra
   canal em vez de endereço quando não é presencial; `CollectorsSummary`
   generaliza rótulos "visitas"→"agendamentos"/"contatos".
8. **Agendamento em massa** (commit `644bd6f`): `ContactScheduler.tsx`
   novo — filtro por nome/CPF/cidade, seleção múltipla, mesma
   data/hora/canal pra todos, reaproveitando `scheduleVisit` em loop. Nova
   entrada "Agendamentos" no menu (só pros 3 perfis de carteira). Gestor
   acessa via botão "Agendar em massa" no Resumo por Cobrador
   (`CollectorsSummary`), sem precisar logar como o cobrador. **Corrigido
   de caminho**: botão "Nova Visita" do gestor em `VisitTracking` só
   aparece pra cobrador externo agora (antes abriria o `VisitScheduler`
   presencial por engano pra um cobrador de carteira).

**Testado parcialmente ao vivo** (navegador, sessão já logada): login real
de cobrador terceirizado de teste mostrou o widget diário, a categoria
"Agendados para hoje", o badge do canal e os botões agendar/reagendar
funcionando com dado real (cliente João Siriano Soares, 1 ligação ativa).
Manager (`eobx@hotmail.com`) confirmado logando e abrindo o Resumo — não
cheguei a testar o clique no botão "Agendar em massa" nem a submeter nada
novo (interrompido pelo usuário pra pedir o diagnóstico abaixo). **Falta**:
teste de submissão real (agendar/concluir/reagendar de verdade) e do botão
do gestor — usuário vai terminar o teste manualmente.

### Item 12 — atraso ciente de acordo + Termo de Acordo automático — em andamento

Pedido do usuário em 2026-11-04 (conversa original + WhatsApp com o Fábio,
dono do negócio, sobre encargos de acordo). Três frentes:

**A) Atraso ciente de acordo ativo — concluída 2026-11-04 (`9f6cb4c`)**
`clientMaxOverdueDays`/`cliente_max_atraso_dias` (migration
`20261104000001`) passam a usar o cronograma do acordo ATIVO (parcelas
novas) em vez do vencimento do título original quando há acordo em
andamento — o título é fato histórico imutável e ficava com data pré-acordo
pra sempre. `CollectionContext` carrega em lote (`acordoAtivoOverdueMap`,
junto de `fetchAcordos`) as parcelas em aberto dos acordos ativos. Acordo
cancelado/quebrado/cumprido volta sozinho a usar o título (basta não estar
mais `ativo`, sem caminho de reversão à parte). Pílula "Atraso" (Minha
Carteira) também corrigida (quebra de linha em números grandes).
Migration `20261104000001` ainda **não aplicada** em produção (passar pro
usuário: `supabase db push`).

**B) Termo de Acordo automático — em andamento.** Hoje `AcordoModal` não
aplica NENHUM encargo (só divide o saldo selecionado em N parcelas iguais).
Fábio confirmou que pode haver multa/juros, "de forma flexível"; decisão do
usuário: padrão definido pelo gestor, editável pelo cobrador por
negociação. Fórmula confirmada batendo com o modelo de Termo que o usuário
mandou (`Termo_Acordo_Exemplo.pdf`, não commitado): multa 2% flat sobre o
saldo do título + juros simples (não compostos) % a.m. pro-rata pelos dias
de atraso do título (`saldo × taxa_mensal × dias/30`) — "C. Monetária" e
"Honorário" ficam fora do escopo (zerados no exemplo real). Plano em 3
etapas:

- **3a — Configuração padrão (gestor) — concluída 2026-11-04, aguardando
  `db push`.** Nova tabela `acordo_configuracao_padrao` (migration
  `20261104000002`, com vigência histórica, mesmo padrão de
  `collector_overdue_ranges`): multa %, juros % a.m., desconto padrão % (0
  por padrão) e máximo %, dias entre parcelas (hoje fixo em 30 no
  `AcordoModal`, sem limite de número de parcelas), dados da empresa (nome,
  CNPJ, endereço, chave Pix). RPC `definir_configuracao_padrao_acordo`
  (fecha vigente, abre nova, só gestor). Tela nova
  `AcordoConfiguracaoPadrao.tsx`, aba "Config. de Acordos" no painel do
  gestor (`src/config/navigation.ts`). `tsc`/`eslint` ok (contagem igual a
  HEAD). `database.types.ts` tem a tabela/RPC adicionadas à mão (migration
  ainda não aplicada — regenerar com `supabase gen types` depois do
  `db push` pra conferir contra o schema real).
- **3b — `AcordoModal` aplica o padrão (cobrador) — concluída 2026-11-04,
  aguardando `db push`.** Migration `20261104000003`: `acordo_titulos` ganha
  `dias_atraso_no_momento`/`multa_valor`/`juros_valor`/`desconto_valor`
  (congelados, nunca recalculados — o Termo gerado depois tem que mostrar o
  que foi negociado naquele dia); `acordos` ganha `forma_pagamento_parcelas`,
  `testemunha{1,2}_{nome,cpf}` e os 3 percentuais efetivamente aplicados
  (podem divergir do padrão do gestor se o cobrador editou).
  `criar_acordo` (RPC) estendida com `CREATE OR REPLACE` (parâmetros novos
  com default no final — chamada antiga de 3 args continua resolvendo pra
  mesma função, sem quebrar nada em voo). `AcordoModal` virou wizard de 3
  passos: 1) títulos (igual); 2) multa/juros/desconto (editável, com o
  padrão do gestor como valor inicial), parcelas (agora somam o **total
  negociado** = saldo + multa + juros − desconto, não mais o saldo cru),
  forma de pagamento das parcelas 2+ e testemunhas (opcionais); 3)
  confirmação da entrada — a 1ª parcela é sempre a entrada via Pix: QR
  Code/copia-e-cola gerado 100% local (`src/utils/pix.ts`, payload BR Code
  do Bacen com CRC16-CCITT, **sem gateway/serviço externo** — decisão do
  usuário 2026-11-04), cobrador marca manualmente "confirmo que recebi" e
  só então o botão "Criar Acordo" libera. Ao criar, a 1ª parcela já nasce
  paga (`registrarPagamentoAcordo` chamado logo em seguida, com a data de
  hoje) — se esse passo falhar o acordo não é desfeito, só fica sem a
  entrada registrada (cobrador resolve pelo detalhe do acordo). Multa/juros
  por título: `saldo × multa% ` + `saldo × juros%am × dias/30` (simples),
  zerados se o título ainda não venceu (`diasAtraso <= 0`). `AcordoDetailModal`
  também mostra a composição (saldo + multa + juros − desconto) por título
  quando há encargo. Nova dependência `qrcode`/`@types/qrcode` (renderiza o
  QR a partir do payload, sem chamada de rede). `tsc`/`eslint` ok (contagem
  igual a HEAD em todos os arquivos tocados).
- **3c — Geração do Termo de Acordo (PDF) — concluída 2026-11-04.**
  `src/utils/termoAcordo.ts` (`gerarTermoAcordoPdf`), 100% client-side
  (`jspdf` + `jspdf-autotable`, novas dependências), sem backend/gateway —
  mesmo espírito do Pix (Etapa 3b). Layout próprio (não copia o modelo de
  referência do usuário), paleta indigo do app: cabeçalho com a logo
  (`src/assets/focco-brasil-logo.png`, commitada), cartões DEVEDOR/CREDOR,
  tabela "Títulos Negociados" (Dias/Vl.Orig/Multa/Juros/Desconto/Total),
  chips de resumo (saldo original / encargos / total negociado), tabela
  "Parcelas Acordadas", seção "Pagamento" com QR Code Pix da entrada +
  copia-e-cola + forma de pagamento das demais parcelas, cláusulas 2ª–4ª
  como **placeholder** (texto jurídico final: usuário vai mandar depois —
  só trocar o texto), assinaturas (devedor/credor/testemunhas), rodapé com
  paginação. O documento é função determinista dos dados já congelados em
  `acordos`/`acordo_titulos`/`acordo_parcelas` — pode ser regenerado
  idêntico a qualquer momento, por isso **não é persistido** (sem Supabase
  Storage, green field que ficou de fora). Dois pontos de disparo: baixa
  automaticamente ao criar o acordo (`AcordoModal`, não trava o fluxo se
  falhar) e botão "Baixar Termo de Acordo" no header do
  `AcordoDetailModal`. Testado com `esbuild` + PDF de exemplo gerado a
  partir de dados mockados (sem browser disponível na sessão) — layout
  conferido via leitura do PDF resultante; **ainda não testado com um
  acordo real criado pelo usuário no app**.
  `AcordoDetailModal` também ganhou: número do acordo (prefixo do `id`,
  mesmo formato do PDF) no header, indicador explícito "Entrada paga/não
  paga" (com atalho "Registrar" quando pendente) logo abaixo dos cards de
  resumo. `CollectorDashboard` ganhou um campo "Buscar acordo pelo nº" (não
  existia nenhuma tela de listagem de acordos pra pendurar isso — abre o
  `AcordoDetailModal` direto pelo prefixo do id).

**Atualização 2026-11-04 (mesmo dia, sessão separada):** `AcordoModal`
virou wizard de **5** passos (Títulos/Encargos/Parcelas/Pagamento/Entrada,
não mais 3) e a lógica da entrada foi reescrita — ela é sempre uma linha
separada (parcela nº1, paga hoje via Pix), nunca uma das N parcelas
digitadas; o valor da entrada desconta do total negociado **antes** de
dividir em N parcelas iguais (um modo alternativo "descontar só da 1ª" foi
tentado e removido por complexidade/caso de borda sem necessidade de
negócio real). Botões novos na etapa 5: "Salvar PDF" (mini-acordo
informativo, `gerarResumoAcordoPdf` em `termoAcordo.ts`) e "Enviar por
WhatsApp" (`wa.me`, texto com resumo + Pix — não anexa o PDF, limitação da
própria API do WhatsApp Web).

- **3d — bug do espelho de pagamento sem encargo — corrigido 2026-11-04,
  aguardando `db push`.** Achado testando a entrada com um cliente real:
  `registrar_pagamento_acordo` espelha o pagamento em
  `BANCO_DADOS.valor_recebido` usando só `valor_original − valor_recebido −
  desconto` como espaço por título — isso foi escrito em 20261031000001,
  **antes** de existir multa/juros por título (que só chegou na Etapa 3b,
  acima). Como ninguém atualizou o espelho, o espaço disponível ficava
  travado no saldo original, menor que o total negociado sempre que há
  multa/juros (ou seja, quase sempre que há atraso — o caso comum de
  acordo). Pagamentos que ultrapassavam esse espaço não tinham onde ser
  aplicados: o título virava "Pago" bem antes do acordo estar de fato
  pago, e o cliente desaparecia da carteira (`hasOpenBalance` lê só
  `BANCO_DADOS`) com parcelas do acordo ainda em aberto. O ledger do
  próprio acordo (`acordo_pagamentos`) continuava correto — só o espelho
  ficava errado. Corrigido na migration `20261104000007`: o espaço por
  título agora soma `multa_valor + juros_valor − desconto_valor`
  (congelados em `acordo_titulos`) ao saldo original ainda não recebido; o
  status "Pago"/"Pago Parcial" passa a comparar contra esse espaço
  estendido. **Pendências**: `db push` da migration, e limpeza manual do
  cliente de teste 924.457.801-87 (título ficou "Pago" incorretamente
  antes da correção — autorizado pelo usuário, "é só teste, pode limpar
  depois").

- **3e — 3d superada: imputação proporcional — 2026-11-05.** A 007 não
  resolvia o sumiço (o título zerava assim que o pago no acordo cobria o
  original; depois disso o espelho jogava encargo no título e deixava
  `valor_recebido > valor_original`) e ainda perdeu o
  `set_config('cobranca.permitir_pagamento_acordo')` da `20261102000005`
  (corpo copiado de migration antiga) — **todo pagamento de acordo falhava**
  no `trg_protege_titulo_em_acordo` desde que ela foi aplicada. Cliente de
  teste 924.457.801-87 limpo em 2026-11-05. Decisão do negócio (chefe do
  usuário, "abate nos dois"): cada pagamento abate valor original e
  encargos **na proporção** em que compõem o valor negociado. Migration
  `20261105000002_acordo_imputacao_proporcional`:
  - `registrar_pagamento_acordo` espelha nos títulos só a parte de original
    (`original/negociado`, limitado a 1), com alvo sobre o **acumulado**
    pago (sem deriva de centavos); no pagamento que cumpre o acordo, alvo =
    total de original. Título só zera quando o acordo acaba → cliente não
    sai mais da carteira/visitas no meio do acordo. Se sobrar saldo no
    título ao cumprir (negociado < original), é baixado como **desconto**.
  - `acordo_pagamentos.valor_principal` / `valor_encargos` gravam a divisão
    (NULL = pagamento anterior à regra).
  - `recebimentos_historico`: origem nova `'acordo'` + coluna
    `acordo_pagamento_id` (antes caía como `'erp_ou_manual'`).
  - Testado com BEGIN/ROLLBACK em produção: 600 em 3× sobre 500 de original
    (166,67/166,66/166,67 de original; cliente ativo até a última parcela) e
    400 em 2× (R$ 100 baixados como desconto ao cumprir).
  - Cláusula Segunda do termo (`termoAcordo.ts`, 2026-11-06): diz que cada
    pagamento abate original e encargos na proporção do negociado (com os
    % e valores do acordo) e afasta o CC art. 354 (juros primeiro); se o
    negociado for ≤ original, diz que tudo abate o original e que a
    diferença vira desconto só ao quitar. Texto a validar com o jurídico.
    Valor em aberto exibido no front segue
    sendo o original restante dos títulos (o saldo com encargos fica na tela
    do acordo); `scheduled_visits.total_pending_value` não é atualizado por
    pagamento de acordo.

Arquivo de referência na raiz do projeto (não commitado, só consulta):
`Termo_Acordo_Exemplo.pdf`.

### Item 11 — título em acordo ativo pagável por fora — concluída 2026-11-02

Achado ao testar a Fase 2 da Etapa 3 (perguntando "e se o cobrador pagar um
título que já está num acordo?"): nenhum caminho de pagamento sabia da
existência de acordos. `process_payment` (Distribuir Pagamento),
`updateCollection` (pagamento de uma parcela via `CollectionModal`) e o
upload em massa de status atualizavam `BANCO_DADOS` direto, sem checar
`acordo_titulos`. O saldo do acordo é calculado só a partir de
`acordo_parcelas`/`acordo_pagamentos` — nunca olha pra `BANCO_DADOS` — então
os dois "livros" podiam divergir: título virava "Pago" mas o acordo
continuava "ativo" pra sempre, sem saber do pagamento.

- Migration `20261102000005_bloqueia_pagamento_titulo_em_acordo.sql`: gatilho
  `BEFORE UPDATE` em `BANCO_DADOS` (`trg_bancodados_protege_titulo_em_acordo`)
  bloqueia qualquer alteração de `status`/`valor_recebido`/`desconto` num
  título vinculado a um acordo `ativo`, **exceto** quando a própria RPC do
  acordo (`registrar_pagamento_acordo`) avisa via `set_config` que é ela
  escrevendo. Resolve na raiz (cobre `process_payment`, `CollectionModal` e
  upload de uma vez, sem precisar de guarda em cada front) — o upload já
  tinha fallback linha-a-linha pra lote que falha, então nenhuma mudança foi
  necessária em `DatabaseUpload.tsx`. `process_payment` também passou a
  excluir títulos de acordo ativo da sua seleção e recusa explicitamente
  (antes de gravar em `sale_payments`) quando não sobra nada pagável — sem
  isso o cobrador ganharia "mérito" por um pagamento que não abateu nada.
- Front (commit `d6cbc42`): modal de confirmação ("Voltar"/"Continuar") ao
  clicar em "Distribuir Pagamento" quando o cliente tem acordo ativo
  (`ClientDetailModal.tsx`), banner de aviso dentro do `GeneralPaymentModal.tsx`
  e no card de pagamento/status do `CollectionModal.tsx`. Reusa
  `getAcordoAtivoDoCliente`, já existente no `CollectionContext`.
- Confirmado por design (não corrigido aqui, só registrado): um cliente
  nunca tem mais de um acordo `ativo` simultâneo — índice único parcial
  `uniq_acordo_ativo_por_cliente` já garante isso no banco desde a migration
  original. `acordo_origem_id` (encadeamento de renegociação após quebra) já
  existe na tabela mas não está implementado em nenhuma tela ainda.
- Testado em transação com `ROLLBACK` contra produção (update direto
  bloqueado, `process_payment` bloqueado pra cliente 100% coberto por
  acordo, `registrar_pagamento_acordo` funcionando normalmente) e aplicado.

### Etapa 3 — tipar `BANCO_DADOS`, fase 1/3 (FK `documento`) — concluída 2026-11-02

Decisão antiga da reorganização do banco (ver item 10 acima e
`estado-reorganizacao-banco`/memória). Levantamento prévio (consultas no
banco + 3 agentes de exploração no front) confirmou que os dados já estão
limpos (dinheiro 100% numérico, datas só ISO/BR conhecidos, zero órfãos em
`documento`↔`clientes`) — o risco real estava em pontos pontuais do código,
não nos dados. Plano completo em 3 fases (FK → dinheiro → datas), front
sempre antes da migration (invertido do fluxo normal, porque aqui é o
código que precisa já estar pronto pra constraint, não o contrário).

- **Fase 1 (FK `documento → clientes(documento)`), commits `e26f30b`
  (reordena `AddTituloModal.tsx`/`DatabaseUpload.tsx` pra criar o cadastro
  do cliente ANTES do título) e `2925075` (migration
  `20261102000002_fk_banco_dados_documento.sql`, `NOT VALID` +
  `VALIDATE CONSTRAINT` — primeira vez que esse padrão aparece no projeto).
  Aplicada e validada em produção (`convalidated = true`).
- **Fase 2 (dinheiro `text` → `numeric`) — concluída 2026-11-02**, commits
  `c7dd211` (front: `src/utils/money.ts` com `parseMoney`, corrige
  `AddTituloModal.tsx`) e `a4f92e5` (migration
  `20261102000004_banco_dados_dinheiro_numeric.sql`). Investigação da
  migration achou raio de impacto no **banco** que o levantamento inicial
  (só front) não cobriu — duas tentativas em `ROLLBACK` contra produção
  antes de acertar:
  - 2 views (`banco_dados_clientes_ativos`/`_quitados`, item 8) e 1 trigger
    (`trg_banco_dados_atualiza_saldo`, por ter `UPDATE OF valor_original,...`
    na própria definição) bloqueiam `ALTER COLUMN TYPE` por dependerem
    estruturalmente das colunas — dropados e recriados idênticos na mesma
    transação da migration.
  - 6 funções em uso real reescritas para usar as colunas numeric
    diretamente, sem `REPLACE(...)`/`texto_para_valor(...)`/`TO_CHAR(...)`:
    `trg_atualiza_saldo_por_documento`, `process_payment`,
    `registrar_pagamento_acordo`, `cancelar_vendas`,
    `trg_recebimentos_historico_ins`/`_upd`.
  - Achados à parte, decididos com o usuário: apagados `vw_clientes_cobradores`
    (view) e as RPCs `clientes_do_cobrador`/`clientes_sem_cobrador`/
    `listar_cobradores` — nenhuma rastreada em migration, nenhuma chamada
    pelo front (confirmado por busca em `src/`), teriam quebrado de qualquer
    forma (`converter_valor_brasileiro(text)` em coluna agora `numeric`).
    Grant órfão do role `anon` em `banco_dados_clientes_quitados` removido ao
    recriar a view — causa raiz (`pg_default_acl` do schema `public` concede
    tudo, incluindo `anon`, a toda tabela/view nova) registrada mas **não
    corrigida** (afeta qualquer objeto novo futuro; vale sessão de segurança
    dedicada).
  - Testado em `ROLLBACK` (contagem de linhas das 2 views idêntica
    antes/depois) e depois com pagamento real em produção (cliente Ana
    Claudia Almeida Araujo, "Distribuir Pagamento" entre 2 vendas): status,
    valores e `recebimentos_historico` (audit trail) todos corretos.
- **Fase 3 (datas `text` → `date`) — concluída 2026-11-03**, commits
  `6ff4e9e` (front: `DatabaseUpload.tsx` passou a normalizar
  `data_de_recebimento` com `parseDateToISO` no fluxo de upload de status,
  mesmo padrão já usado para `data_vencimento`; `CollectionContext.tsx.updateCollection`
  passou a normalizar com `toYYYYMMDD` antes de montar o update — único
  choke point de escrita desse campo, cobre todas as telas que chamam
  `updateCollection`) e `63eee7e` (migration
  `20261103000001_banco_dados_datas_date.sql` + regeneração de
  `database.types.ts`). Levantamento (mesmo processo da fase 2:
  `information_schema.view_column_usage` + busca em `pg_proc.prosrc` +
  `pg_trigger`/`pg_policy`/`pg_constraint`/`pg_indexes` pelos 3 nomes de
  coluna) achou raio de impacto menor que a fase 2:
  - 2 views (`banco_dados_clientes_ativos`/`_quitados`, mesmo par do item 8)
    dependem das colunas — recriadas idênticas em torno do `ALTER`. Nenhuma
    view órfã esta vez (`vw_clientes_cobradores` já foi apagada na fase 2).
  - Nenhum trigger lista estas colunas em `UPDATE OF` — diferente da fase 2
    (`trg_banco_dados_atualiza_saldo` precisou ser dropado/recriado lá),
    aqui nenhum trigger bloqueou o `ALTER` por esse caminho.
  - Nenhuma policy de RLS, constraint ou índice referencia as 3 colunas.
  - Só **1 função** precisou mudar: `process_payment` declarava `v_hoje
    text := to_char(...)` e gravava em `data_de_recebimento` — confirmado em
    teste direto que Postgres **não** tem cast implícito nem de atribuição de
    `text` para `date` (o inverso, `date` → `text`, tem e funciona sem
    mudança nenhuma — é o caso dos triggers `trg_recebimentos_historico_ins`/`_upd`,
    que gravam `n.data_de_recebimento` em `recebimentos_historico.data_de_recebimento`,
    coluna `text`). Corrigido: `v_hoje date := (now() AT TIME ZONE
    'America/Sao_Paulo')::date`, sem o `to_char`. `registrar_pagamento_acordo`
    já recebia `p_data_pagamento` como `date` (sem mudança). `criar_acordo`/
    `marcar_acordos_quebrados` bateram na busca por texto por usarem
    `data_vencimento` de `acordo_parcelas` — tabela diferente, falso
    positivo. `update_client_address` só usa `data_lancamento` em `ORDER BY`,
    sem comparação de tipo.
  - Testado em transação com `ROLLBACK` contra produção antes do `db push`:
    contagem das 2 views batendo exato (74.209 + 89.400 = 163.609, igual
    antes), as 3 colunas confirmadas `date`, amostra de conversão (incluindo
    lojas "Oticas Luana \*", formato BR) correta. Depois de aplicada,
    `process_payment` testado de ponta a ponta em `ROLLBACK` contra um
    cliente real com saldo aberto: gravou `data_de_recebimento` como `date`
    de verdade, sem erro.
  - `tsc -b` e lint limpos (contagem de `DatabaseUpload.tsx`/
    `CollectionContext.tsx` idêntica ao `HEAD`: 29 problemas nos dois juntos,
    antes e depois).
  - **Efeito colateral confirmado, não é bug**: `UpdateAddressModal.tsx`
    ordena por `data_lancamento DESC` no Postgres — antes ordenava como
    texto (BR/ISO misturados), agora ordena cronologicamente de verdade.
    Achados clientes reais da Oticas Luana com datas de lançamento
    espalhadas de 2022 a 2026 onde a ordenação por string e por data
    discordam — o endereço "mais recente" pode mudar para esses casos.
  - `database.types.ts` **estava desatualizado desde a fase 1/2 desta etapa
    e a carga do Ciclone** (ainda mostrava os 11 campos de dinheiro como
    `string`, tinha `vw_clientes_cobradores`/RPCs órfãs já removidas, não
    tinha `ciclone_titulo_map`/`saldo_por_documento_tbl`/`titulo_em_acordo_ativo`)
    — regenerado contra o schema real de uma vez, pegando o atraso
    acumulado das 3 fases. As 3 colunas de data continuam `string | null`
    no tipo gerado (esperado: `date` sai como string ISO pelo PostgREST).
  - **Validado no `npm run dev` em 2026-11-03** (gestor, dados reais de
    produção, via navegador): filtro de período por lançamento em
    Atribuição de Cobradores (loja Oticas Luana Itapipoca, legada em BR,
    01/01/2024–31/12/2024 → 368 registros corretos); Acompanhamento de
    Visitas (datas/status renderizando certo); Cobranças "Em atraso" (394
    clientes/417 vendas) com uma venda aberta em detalhe — parcelas com
    `data_vencimento` de meses passados corretamente marcadas "Em atraso";
    `GeneralPaymentModal` (Distribuir Pagamento) abrindo e calculando saldo
    certo pra uma cliente da Oticas Luana; "Endereço Atual e Histórico"
    exibindo certo. **Dois pontos do checklist ficaram de fora de propósito**
    por serem escrita real em produção sem necessidade (a correção já
    estava confirmada no banco via `ROLLBACK`): não cheguei a confirmar um
    pagamento de verdade pela tela (só abri o modal), nem a clicar
    "Atualizar Endereço" num cliente sem histórico ainda (só esse caso
    aciona o ramo de arquivamento por `data_lancamento` do
    `update_client_address` — o efeito já está provado a nível de SQL, já
    que a coluna virou `date`; só não foi clicado na tela).

**Etapa 3 — as 3 fases (FK, dinheiro, datas) estão concluídas e em
produção.** Dívida técnica registrada e deixada de propósito fora do
escopo: as 6+ implementações duplicadas de parse de data BR/ISO no front
(`src/filters/dates.ts`, `utils/formatters.ts`, parsers inline em
`CollectionContext.tsx`/`DatabaseUpload.tsx`/`EnhancedPerformanceChart.tsx`/
`VisitScheduler.tsx`) continuam como estavam — todas já toleravam ISO puro
antes desta migration, então nenhuma precisou mudar, mas consolidar em uma
função única fica para uma sessão dedicada de organização, não uma correção
exigida por esta etapa.

### Importação do financeiro Ciclone — concluída em 2026-11-02

Pedido do usuário: trazer o financeiro do ERP Ciclone (contas a receber das
óticas revendedoras, empresas 1+2, filial única "Focco Brasil") para dentro
do Sistema de Cobrança como mais uma loja, com sincronização recorrente.

- Migration `20261101000001_ciclone_titulo_map.sql` (tabela técnica
  `ciclone_titulo_map`: `id_parcela` estável por `fncrt_uuid`, já que o
  Ciclone não tem esse id e ele precisa ser o mesmo entre rodadas).
- Script `Ciclone/Esquema_SQL/sync_cobranca/sync_financeiro.py`: lê
  `fn_crtitulo` (+ `fn_crtitulobaixado`/`fn_crbaixa` para data de
  recebimento), filtra `pgcln_codigo >= 100000` (abaixo disso são contas
  internas — a própria Focco Brasil, um sócio, funcionários, processadoras
  de pagamento como BLU/Cielo/Mercado Pago — **não** clientes revendedores
  reais) e `documento` com CPF/CNPJ válido. `fncrt_situacao` do Ciclone não é
  um status de pagamento confiável (títulos com saldo 0 majoritariamente
  continuam `'A'`; títulos `'F'` não têm nenhuma baixa linkada) — o status
  real vem do saldo (`valor - saldo`), só `'C'` (cancelado) é usado como está
  (zera o saldo via `desconto`, mantendo `valor_original` como fato
  histórico).
- **Carga completa aplicada em produção**: 35.632 títulos (28.606 recebidos,
  3.664 cancelados, 1.992 em atraso, 1.370 pendentes), 1.886 clientes.
  `BANCO_DADOS` foi de 127.977 → 163.609 linhas. Conferido: soma de
  `valor_original`/`valor_recebido` por status bate exatamente; `clientes`
  só preenchido nos campos vazios (nunca sobrescreve cadastro editado à mão).
- Dois bugs reais achados e corrigidos no caminho: (1) PostgREST exige
  chaves uniformes em todo POST em lote (`PGRST102`) — os patches parciais
  de `clientes` e a coluna `descricao` condicional de `BANCO_DADOS`
  quebravam isso; (2) otimização de rede: resolver `id_parcela` fazia um
  POST + GET separado (~800 requisições para 35,6 mil títulos) — trocado
  para `Prefer: return=representation`, o próprio POST já devolve o id
  (~70 requisições).
- **Efeito colateral encontrado e corrigido**: a carga expôs a causa raiz do
  item 8 (ver abaixo) antes do esperado — registrado lá.
- **Agendamento recorrente configurado em 2026-11-02**: tarefa do Windows
  Task Scheduler `Cobranca_Sync_Financeiro_Ciclone`, diária às 5h, roda
  `python sync_financeiro.py` (sincronização completa, sem `--limit`) como o
  usuário local, logon `Interactive` (funciona com a tela bloqueada, não com
  logoff), `StartWhenAvailable` (se o PC estiver hibernando no horário, roda
  ao acordar) e retry automático (2x, 10 min) em caso de falha. Testada
  manualmente no mesmo dia: 35.632 títulos, 0 novos clientes/atualizações
  (nada mudou desde a carga inicial) — confirma upsert idempotente de ponta
  a ponta. Os 32 títulos sem CPF/CNPJ válido (ignorados) são estáveis desde
  a carga original, não é regressão.
- **Correção 2026-11-06 — status `F` do Ciclone = agrupado, não recebido.**
  Pesquisa (só leitura) do agrupamento do Ciclone para a integração de
  acordos: o agrupamento é a **fatura** (`fn_crfatura` + origens em
  `fn_crfaturatitulo` + gerados em `fn_crfaturatitulogerado`), usada no
  parcelamento normal de venda. Os títulos da NF viram origem (`F`, saldo 0,
  sem baixa) e o ERP gera N títulos novos (implantação `M`, número = código
  da fatura). Renegociação no Ciclone = cancelar a fatura (gerados → `C`,
  origens voltam a `A`) e refaturar as mesmas origens. Não há trigger/função
  no banco do ERP — a lógica é do aplicativo dele. O sync classificava `F`
  pelo saldo 0 como **"recebido"**, duplicando o recebido (o pagamento real
  entra depois nos gerados). Agora: `F` com saldo 0 → status `agrupado`,
  `valor_recebido` 0, `desconto` = valor (mesma convenção do cancelado; saldo
  zera sem inventar recebimento). Dry-run: 8.607 títulos saem de "recebido".
  Front: `isAgrupado`/`isForaDaCobranca`/`seloForaDaCobranca` em
  `types/status.ts` (agrupado sai da cobrança ativa como o cancelado, selo
  "Agrupado"); `getStatusLabel`/`getStatusColor` reconhecem. Banco: nada a
  mudar (funções de saldo/atraso já ignoram título com saldo 0). A primeira
  rodada gera em `recebimentos_historico` a correção (recebido valor → 0) de
  cada um, com origem `erp_ou_manual` — registro novo, histórico preservado.
  **Ordem obrigatória:** front publicado antes da próxima rodada do sync (5h).
  O script fica fora do Git (pasta `Ciclone` não é repositório).
- **Etapa 2 (2026-11-06) — o ERP vence a trava de título em acordo.**
  Migration `20261106000001` (commit `f0c134c`, aplicada e conferida):
  `trg_protege_titulo_em_acordo` deixa passar a escrita do sync
  (`service_role` no JWT) em título que veio do Ciclone
  (`ciclone_titulo_map`). Antes, a baixa/cancelamento do ERP num título em
  acordo ativo seria recusada — título original preso no status antigo (o
  bug do Cedrus) e o sync abortando a rodada inteira no primeiro lote
  recusado. A trava segue para pagamento manual, Distribuir Pagamento,
  upload e demais lojas. Consequência aceita: pagamento de acordo registrado
  só no app sobre título Focco é sobrescrito pelo saldo do ERP na rodada
  seguinte (o ledger do acordo fica); por isso o financeiro precisa lançar no
  Ciclone.
- **Etapa 3a (2026-11-06) — renegociação do Ciclone e recebido só em
  dinheiro.** Pesquisa (só leitura) com as respostas da Márcia: no Ciclone a
  renegociação **não** é fatura. É uma **baixa com forma de pagamento 100
  "RENEGOCIAÇÃO"** (`fn_crbaixaformapagamento`, com
  `fnbfp_numeronovodocumento`): os títulos em atraso são baixados (saldo 0,
  situação continua `A`), `fn_crtitulobaixado` guarda por título
  principal/juros/multa/desconto (o mesmo que `acordo_titulos` do app), e a
  baixa gera títulos novos tipo 20 "RENEGOCIAÇÃO A RECEBER" com número = novo
  documento (parcela 1 vence no dia = entrada). Caso conferido: 14.274,66 +
  1.051,25 juros − 325,91 desconto = 15.000 = 1.000 + 28 × 500. Parcelas
  pagas ficam como estão; quebra → nova renegociação sobre os tipo 20 (437
  casos) ou SPC. O sync contava esses títulos baixados como "recebido".
  Agora o principal encerrado (`valor − saldo`) é dividido pela proporção
  das formas de cada baixa **ativa** (soma das formas = principal +
  encargos, conferido nas 7.666): forma RENEGOCIAÇÃO e DESCONTO (14) vão para
  `desconto`; só o resto é `valor_recebido`. Título encerrado só por
  renegociação vira status `renegociado` (`isForaDaCobranca` no front, selo
  "Renegociado"); se a baixa teve dinheiro (2 casos de Pix), segue
  "recebido" pela parte em dinheiro. Baixa cancelada (`fncrb_situacao='C'`)
  deixa de contar, inclusive na data de recebimento. Dry-run: recebido da
  Focco cai de R$ 29,0 mi para R$ 14,16 mi (8.611 agrupados R$ 13,28 mi;
  1.575 renegociados R$ 1,51 mi; R$ 60 mil de forma DESCONTO).
  **Pendente:** (a) outras formas não monetárias seguem contando como
  recebido — DEVOLUÇÃO (9, R$ 80 mil), TAXA DE ANTECIPAÇÃO (13, R$ 42 mil),
  formas 99/101 — decidir com o negócio; (b) baixa paga em CHEQUE/CARTÃO/BLU
  (formas 2/3/12) também gera título novo ("cheque em carteira" etc.), o
  mesmo valor pode aparecer como recebido no original e como dívida no
  título novo — investigar; (c) etapa 3b: ligar os títulos tipo 20 ao acordo
  do app (hoje entram como dívida avulsa ao lado do acordo); (d) etapa 3c:
  pacote por título (principal/juros/multa/desconto) para a Márcia lançar a
  baixa.
- **Etapa 3b, parte 1 (2026-11-06) — espelho das renegociações e
  conferência.** Migration `20261106000002`: `ciclone_renegociacoes`
  (uma linha por baixa de renegociação: novo documento, cliente, data,
  situação ativa/cancelada, valores) e `ciclone_renegociacao_titulos`
  (origens com principal/juros/multa/desconto; gerados com parcela/
  vencimento/valor), ambas só leitura para `authenticated` — só o sync grava.
  Premissas conferidas nas 319 baixas (1 documento e 1 cliente por baixa;
  gerados = empresa+cliente+número; soma = forma 100 em todas). RPC
  `acordo_lancamento_ciclone(acordo_id)` (só leitura): `fora_do_ciclone` /
  `nao_lancado` / `lancado` / `divergente` com a lista do que difere
  (títulos, quantidade/total/valor/vencimento de parcelas) e as parcelas lado
  a lado com o recebido no ERP. Sync grava depois do `BANCO_DADOS` (dry-run:
  314 renegociações, 1.681 origens, 2.265 gerados; 5 puladas por conta
  interna/sem CPF). Nada altera valor de título ou acordo. Tela: quadro
  "Lançamento no Ciclone" no `AcordoDetailModal`
  (`AcordoLancamentoCiclone.tsx`): "Ainda não lançado" (âmbar) / "Lançado —
  confere" (verde) / "Lançado com diferenças" (vermelho, com a lista e a
  comparação parcela a parcela app × Ciclone × pago no Ciclone); some para
  acordo de loja que não vem do Ciclone. `database.types.ts` regenerado do
  schema real (`supabase gen types --schema public,graphql_public` +
  prettier; único ajuste manual mantido: `p_max_dias` nulo em
  `definir_faixa_atraso_cobrador`). Achado no caminho: função nova nascia
  executável por `anon` via `PUBLIC` — corrigido na migration
  `20261106000003`. **Falta:** teste com renegociação real (as tabelas só
  enchem na rodada do sync das 5h; hoje não há acordo ativo) e a parte 2 —
  pagamento do Ciclone refletindo no acordo / quebra ciente do ERP — que
  depende das perguntas 11-13.

### 1b. Desempenho por atribuição atual — ALTA

`getCollectorPerformance`, `CollectorPerformanceModal` e
`EnhancedPerformanceChart` creditam vendas pagas e valor recebido a quem tem
**hoje** o `user_id` do cliente. Toda reatribuição, remoção e liberação move o
histórico de recebimento junto. Medido em 2026-10-05: **368 de 1.062 pagamentos
(R$ 44 mil de R$ 150 mil) foram recebidos por um cobrador diferente do atual.**

**Modelo decidido com o usuário (2026-10-05):**
- Mérito do cobrador = o que ele registrou no app (`sale_payments`): é ele quem
  negocia; o pagamento é processado depois na loja.
- ERP = confirmação oficial, chega com atraso (quase todo dia) e **repete** os
  pagamentos do app. Visão separada; não soma no mérito (contaria duas vezes).
- Passado congelado: foto de hoje com o dono atual da carteira.

**Fase 1 — fundação (migration `20261005000002`, aplicada em 2026-10-06):**
- `atribuicoes_historico` registra toda mudança de carteira por gatilho, com
  `motivo` e usuário; `cobrador_novo_id` NULL = saiu da carteira. Append-only.
- `recebimentos_historico`: cada mudança de `valor_recebido`/`desconto` por
  parcela, com antes/depois, origem (`app` | `erp_ou_manual` | `foto_inicial`),
  `sale_payment_id` e dono da carteira no momento. Append-only.
- RPCs `remover_cobrador_em_lote` e `liberar_cliente_da_carteira` (front e
  fila offline já usam).
- `process_payment`: marca origem `app`, data de Brasília, e só atualiza
  `total_pending_value` de visitas em aberto (era o antigo item 1d).

**Fase 2 — telas (levantamento em 2026-10-27, antes de mexer):**
`getCollectorPerformance` (`CollectionContext.tsx`) é **código morto** — não
é chamado por nenhuma tela (só existe no contexto/tipos). `receivedAmount`
em `CollectorPerformanceModal` e `EnhancedPerformanceChart` **já** vem de
`sale_payments` por `collector_id`/data (fato, não carteira atual) — não
tinha o bug. O progresso de meta do `CollectorDashboard`
(`getMetricsByPeriod`) também já recebe `salePayments` prontos. O bug real
estava só em `EnhancedPerformanceChart.tsx`: `clientsPaid`/
`clientsUnpaidOrPartial`/`salesPaid`/`salesUnpaidOrPartial`/
`salesTotalPeriod`/`totalAmount`/`pendingAmount` eram calculados filtrando
`collections` por `c.user_id === collector.id` (dono **atual**) dentro do
período — um título vencido em março sob o cobrador A, hoje reatribuído pro
B, contava pro B mesmo que B nunca tivesse tido esse título em março.
(`clientsPaid`/`clientsUnpaidOrPartial`/`totalAssignedClients` do card
"Carteira Atual" são deliberadamente um retrato de HOJE, não do período —
ficaram como estavam, de propósito.)

**Corrigido em 2026-10-27** (migration `20261027000002`, versão simples
decidida com o usuário: dono na data de vencimento do título, ou lançamento
se só essa bateu no período — não o momento exato da quitação, que exigiria
`recebimentos_historico`; essa versão mais precisa fica anotada pra depois
se a simples não for suficiente):
- Função `cobrador_na_data_em_lote(p_pares jsonb)`: dado um lote de pares
  `{documento, data}`, devolve quem era o dono da carteira
  (`atribuicoes_historico`) naquela data — testada no banco (leitura): ~280ms
  para 3.000 pares (um mês inteiro de títulos tem tipicamente ~1.800-2.000
  pares únicos).
- `EnhancedPerformanceChart.tsx`: um `useEffect` novo junta os pares únicos
  (documento + data de referência) de todos os títulos do período filtrado,
  chama a função em lote, e o `filteredCollections` por cobrador passa a
  comparar contra esse dono histórico em vez de `c.user_id`. Enquanto a
  resposta não chega (ou falta algum par), cai pro dono atual — nunca pior
  que o comportamento anterior, só corrige assim que a resposta chega.
- `tsc -b` limpo; lint sem aumentar a contagem (`EnhancedPerformanceChart.tsx`:
  1 erro pré-existente, igual antes).
- **Ainda não testado no `npm run dev` nem commitado.**

**Ainda em aberto (não faz parte desta correção):**
- Tela "Baixas do ERP" a partir de `recebimentos_historico`.
- A origem `erp_ou_manual` não distingue a planilha da edição manual na
  parcela. Para separar, a importação precisa passar por uma RPC.
- Versão com o momento exato da quitação (via `recebimentos_historico`), se
  a atribuição por data de vencimento/lançamento não for precisa o
  suficiente na prática.

### 1c. Regras de "pendente/pago" divergentes

- ~~`getCollectorPerformance` e `CollectorDashboard` (`isPending`, `salesMap`)
  calculavam saldo como `original - recebido`, **sem desconto**. Uma venda quitada
  com desconto continuava "parcial/pendente" e derrubava a conversão de quem
  negociou.~~ **Corrigido em 2026-10-27**: `getCollectorPerformance`
  (`CollectionContext.tsx`) e o `salesMap` de conversão do `CollectorDashboard`
  passaram a quitar por `recebido + desconto`, igual a
  `getClientPaymentStatus`/`calculateSaleBalance`. De caminho, os outros 3
  trechos do `CollectorDashboard` que calculavam "parcela pendente" só por
  `valor_original - valor_recebido` (filtro de atraso da lista, contadores
  "Críticos/Alerta" e o atraso máximo exibido na tabela) passaram a usar
  `hasInstallmentBalance` (`filters/clientStatus.ts`) em vez de duplicar a
  conta sem desconto.
- ~~A view `banco_dados_clientes_ativos` decide "em aberto" pela coluna
  `status`. O front e `cliente_tem_saldo_aberto` decidem pelos valores.~~
  **Corrigido em 2026-10-27** (migration `20261029000003`, junto do item 8): a
  view passou a usar `cliente_tem_saldo_aberto` (mesma função já usada para
  cancelar visita de quitado), em vez de uma segunda conta por `status`. Em
  2026-10-05 isso divergia em 13 parcelas `Pago` com saldo e 27 `Pago Parcial`
  sem saldo.

### 1. Segurança — CRÍTICO

Levantado em 2026-10-05 (permissões + leitura do código; nenhum acesso externo
foi testado).

- **RLS desligado em 11 de 12 tabelas do `public`** (`BANCO_DADOS`, `clientes`,
  `users`, `scheduled_visits`, `sale_payments`, …). O papel `anon` tem
  SELECT/UPDATE em todas, e a chave `anon` está no bundle do front. Qualquer
  pessoa com a URL pode ler CPFs/dívidas e alterar parcelas/pagamentos via API.
  Exceção: `apelidos_temporario` (RLS ligado, sem policies).
- **Login próprio** (`src/contexts/AuthContext.tsx`):
  - compara senha com `.eq("password", password)` → senhas aparentemente em
    texto puro (não confirmado na tabela);
  - a cada login faz `select("*")` em **todos** os `users` (as senhas de todos
    vão ao navegador antes de serem limpas para o cache);
  - `console.log` do usuário encontrado, com a senha;
  - o perfil (gestor/cobrador) é só estado no navegador; o banco não impõe nada.
- **Direção proposta:** migrar para Supabase Auth (hash + sessão validada no
  servidor) e criar policies de RLS por perfil, em etapas sem derrubar o app:
  1. inventário de quais tabelas cada perfil lê/escreve;
  2. Supabase Auth em paralelo, vinculando `users.id` ao `auth.users`;
  3. policies tabela a tabela (começar por `users` e `sale_payments`);
  4. remover a coluna `password` e o login antigo.
- Efeito colateral bom: com RLS, cada cobrador baixa só os próprios dados
  (hoje todos baixam o histórico inteiro de visitas de todos).

**Concluído (2026-10-27) — Etapa 1 (Auth), passo 1 de uma reorganização maior
do banco (auditoria completa feita nesta data, decisão: refatorar em etapas
com o sistema no ar, não reconstruir do zero):**
- Migration `20261027000001_users_auth_link.sql` aplicada: `users.auth_user_id`
  (FK para `auth.users`), `users.auth_email`, `password` deixou de ser
  `NOT NULL`.
- `scripts/migrate-users-to-auth.mjs` rodado com `--apply`: os 15 usuários
  criados no Supabase Auth (senha atual copiada, sem forçar reset — decidido
  com o usuário), e-mail sintético gerado (login não é e-mail — só 1 dos 15
  tinha "@"). Idempotente, testado (reexecução deu "0 pendentes").
- `AuthContext.tsx` reescrito: login via `supabase.auth.signInWithPassword`,
  sessão persistida pelo SDK (`persistSession`/`autoRefreshToken` religados em
  `lib/supabase.ts`). `performOfflineLogin`/cache de senha em `localStorage`
  removidos (já não funcionavam pra senha real — não era regressão).
  `users.password` parou de ser lida/escrita em `CollectionContext.tsx` e
  `UserManagement.tsx`; criar usuário na tela agora só cria o perfil, aviso na
  UI de que o acesso de login é provisionado separadamente (decidido: fica
  manual por enquanto — rodar o script pra cada novo usuário — até uma Edge
  Function existir).
- **Testado em produção pelo usuário**: login de usuário ativo e inativo (modal
  de bloqueio ok) em pelo menos um perfil, logout, e um pagamento + agendamento
  de teste (ver limpeza abaixo). Tudo funcionou.
- Dados de teste limpos: o teste de pagamento/agendamento foi feito na cliente
  real Antônia Santana Menezes do Nascimento (824.272.323-00). Usando o
  antes/depois já registrado em `recebimentos_historico`, revertido: pagamento
  de teste (R$990) e seus 9 registros de histórico apagados; as 9 parcelas
  voltaram a `recebido=0`/sem data/status original (5 "Em atraso", 4 "A
  vencer", deduzido do `dias_em_atraso` já calculado pelo import); a visita
  nova de teste (23/11) apagada; a visita original (23/05 00:00) restaurada
  para "agendada", sem o vínculo de reagendamento. Nada do histórico real da
  cliente (desde abril/2026) foi tocado.
- **Achados do teste, registrados para depois (não investigados ainda):**
  - Reagendamento "parece lento" (observação do usuário, sem medição).
  - `scheduled_visits.reschedule_reason` grava a chave crua (ex.
    `pediu_outra_data`); a nota (`notes`) já mostra o rótulo certo ("Cliente
    pediu outra data"), então o problema é alguma tela exibindo o campo
    estruturado direto em vez do rótulo de `config/rescheduleReasons.ts`. O
    horário do reagendamento (14h) foi confirmado salvo certo no banco
    (`scheduled_time`) — o "ficou 00h" relatado era tela desatualizada ou a
    visita antiga (que corretamente continua em 00h).
- Fora do escopo desta etapa (continua pendente): as RPCs
  (`cancelar_vendas`, `process_payment`, etc.) continuam confiando em
  `p_usuario_id`/`p_collector_id` vindo do cliente sem checagem no servidor —
  só fica seguro de verdade na Etapa 2, com `auth.uid()`.
- **Passo 4 (remover `users.password`), 2026-11-06**: tinha ficado pendente.
  Achado ao provisionar 4 usuários novos: 15 dos 19 usuários ainda tinham a
  senha em texto puro na coluna (a mesma do login atual) e a política
  `authenticated_full_access` deixava qualquer logado ler. Migration
  `20261106000005_remove_users_password.sql` (`drop column`, aplicada e conferida 2026-11-06); nenhuma função
  ou view dependia dela (conferido via Management API). Tipos ajustados e
  `scripts/migrate-users-to-auth.mjs` marcado obsoleto (sai com erro).
  Usuário novo: criar conta no Auth à mão e preencher
  `auth_user_id`/`auth_email` (SQL usado em 2026-11-06 para Jonathan,
  Vanessa, Aline Freitas e Aline, senha inicial comum — trocar depois).

**Concluído (2026-10-27/28) — Etapa 2a (RLS/privilégios), passo 2 da
reorganização:**
- Achado novo nesta etapa: além das tabelas, **todas as ~30 funções RPC do
  banco tinham EXECUTE liberado para `anon`** (incluindo `cancelar_vendas`,
  `process_payment`, `atribuir_clientes_em_lote`) — dava pra cancelar venda ou
  atribuir cliente chamando a API REST direto, sem nunca logar.
- Migration `20261028000001_rls_privilegios_etapa2a.sql` aplicada:
  `app_current_user_id()`/`app_current_user_type()` (ponte `auth.uid()` →
  `users.id`, para a Etapa 2b), `resolve_auth_email(p_login)` (única coisa que
  `anon` ainda pode chamar — usada pelo login antes do `signInWithPassword`),
  `REVOKE` de todo o resto de `anon` (tabelas e funções), RLS ligado nas 13
  tabelas que faltavam, política única `authenticated_full_access` (logado
  continua vendo/fazendo tudo que já via/fazia — zero mudança de
  comportamento) e `authenticated_read_only` nas 3 tabelas de histórico
  (escrita só por trigger/RPC, como já era).
- **Verificado direto (curl, só com a chave `anon` pública)**: antes da
  migration, `GET /rest/v1/BANCO_DADOS` devolvia dados reais (CPF, nome) sem
  nenhuma credencial; depois, 401 "permission denied" em `BANCO_DADOS` e
  `users`, e `resolve_auth_email` continua funcionando (inclusive devolvendo
  `null` sem erro pra login inexistente, sem vazar informação).
- `AuthContext.tsx`: a resolução de login→e-mail passou a usar a RPC em vez
  de ler `users` direto (que pararia de funcionar pra `anon`); o perfil
  completo só é lido depois do `signInWithPassword` (já como `authenticated`).
- **Testado em produção pelo usuário**: login ativo/inativo de novo (ok) e
  reagendamento de uma visita atrasada real (cliente Ana Keyvila Barbosa,
  068.996.153-71) — confirma que a escrita autenticada não quebrou com RLS
  ligado. Teste limpo depois (visita nova apagada, visita original restaurada
  a "agendada" em 23/05/2026 19:07, como estava).
- **Segunda confirmação do mesmo bug de exibição** (primeira vez: cliente
  Antônia, Etapa 1): `scheduled_visits.reschedule_reason` grava a chave crua
  (`rota`); o texto de `notes` as vezes mostra o rótulo completo e as vezes a
  chave crua, dependendo de qual trecho do código gerou aquela linha —
  inconsistência real, ainda não investigada a fundo.
- Fora do escopo (fica para a **Etapa 2b**, planejamento próprio): RLS por
  perfil (cobrador só vê a própria carteira; hoje todo autenticado vê tudo,
  igual a antes) e as RPCs validando `auth.uid()` em vez de confiar no
  parâmetro enviado pelo cliente. `apelidos_temporario` (RLS ligado, zero
  policies, já sem uso) continua fora do radar.

**Concluído (2026-10-27/28/29) — Etapa 2b (RLS por carteira), passo 3 da
reorganização:**
- Migration `20261029000001_rls_carteira_etapa2b.sql`: cada cobrador passa a
  ver/editar só a própria carteira (`BANCO_DADOS`, `scheduled_visits`,
  `sale_payments`, `clientes`, `collection_attempts`, `allowed_visit_dates`,
  `monthly_goals`, `authorization_history`); gestor continua vendo tudo.
  Cadastro/config (criar cliente, datas permitidas, metas) passa a ser
  gestor-only. Trigger `trg_protege_atribuicao` impede um cobrador de
  reatribuir o próprio cliente por fora das RPCs. As 6 RPCs sensíveis
  (`atribuir_clientes_em_lote`, `cancelar_vendas`, `cancelar_clientes`,
  `liberar_cliente_da_carteira`, `remover_cobrador_em_lote`,
  `registrar_ajuste_recebimento`) passaram a exigir gestor checado no
  servidor (`app_current_user_type()`), não mais o parâmetro enviado pelo
  cliente. 5 funções legadas sem uso (`atribuir_cobrador` e variantes) sem
  `EXECUTE` para `authenticated`. De brinde: `inserir_cliente_automaticamente`
  (gatilho) virou `SECURITY DEFINER` (não era, ia quebrar a importação pra
  quem não é gestor).
- **Bug de desempenho real encontrado e corrigido em produção**
  (`20261029000002_fix_performance_rls_etapa2b.sql`): as policies chamavam
  `app_current_user_id()`/`app_current_user_type()` "soltas"; o Postgres
  reavaliava essas funções `SECURITY DEFINER` LINHA A LINHA (confirmado com
  `EXPLAIN ANALYZE`: 6,6s numa página de `BANCO_DADOS`, 127 mil linhas
  filtradas uma a uma). Causou "statement timeout" (57014) real pro cobrador
  de teste. Correção padrão do Postgres/Supabase: envolver em `(select ...)`
  — mesma consulta cai para ~0,1-1,6s. Lição para qualquer policy futura:
  **nunca chamar uma função direto numa condição de RLS, sempre `(select fn())`.**
- `src/lib/supabase.ts`: removido o "teste de conectividade" que lia `users`
  como `anon` ao carregar a página — desde a Etapa 2a isso sempre falha (401),
  é esperado, e não travava nada, só sujava o console.
- **Bug de cache encontrado durante o teste** (`CollectionContext.tsx`):
  `getClientGroups`/`getDashboardStats`/`getCollectorPerformance` gravavam no
  cache (`localStorage`/`sessionStorage`) o resultado mesmo quando chamadas
  ANTES dos dados carregarem — uma chamada antecipada (corrida comum logo
  após o login) grava um resultado vazio que fica preso até o cache ser
  limpo na mão. Sintoma: "Minha Carteira" aparecia vazia ("Nenhum cliente com
  vendas encontrado") mesmo com os dados certos já carregados em memória; só
  um logout (que limpa os caches) resolvia, e um F5 sozinho reintroduzia o
  problema. Corrigido nas três funções: nunca ler/gravar cache quando
  `collections` ainda está vazio.
- **Testado em produção pelo usuário** (perfil cobrador, Francisco): login,
  "Minha Carteira" mostrando só a própria carteira (confirmado também direto
  no banco: 800 clientes, 7.836 parcelas ativas, todas dele), sobrevive a F5
  repetido. Um resíduo de HMR do Vite (servidor de dev antigo ainda com o
  bundle pré-correção) mascarou o resultado por uma rodada de teste; resolvido
  reiniciando o servidor.
- **Testado em produção pelo usuário** (perfil gestor, Fábio): login, escopo
  completo carregando (os 40,6s do item 8, não um bloqueio), e a ação de
  gestor real — `remover_cobrador_em_lote` via `ClientAssignment` — funcionou
  ("✅ Remoção concluída: 1 clientes (9 parcelas) removidos do cobrador"),
  confirmando que a RPC gestor-only não travou o próprio gestor.
- Fora do escopo (continua pendente, ver Etapa 2a): `users`,
  `enderecos_historico`, as 3 tabelas de histórico; `process_payment` ainda
  não valida `p_collector_id` contra quem chamou (risco de mérito mal
  atribuído, não de acesso a dado de terceiro).

### 2. Reagendamento atômico

~~`rescheduleVisit` (`CollectionContext.tsx` ~3900–4130) fazia 3+ escritas
separadas do navegador (checa conflito → marca a original como `reagendada`
com UPDATE condicional → insere a nova → grava `rescheduled_to_id`), com
reversão "best-effort" se o INSERT falhasse depois do UPDATE. Se caísse no
meio, a cadeia ficava quebrada. Em 2026-10-02 havia **2.106 visitas
`reagendada` sem `rescheduled_to_id`** — a maioria provavelmente anterior à
migration `20260601000001_add_reschedule_link_ids` (não verificado).~~

**Corrigido em 2026-10-30** (migration `20261030000003`): função
`reagendar_visita(p_visit_id, p_nova_data, p_novo_horario, p_motivo_chave,
p_notas_original, p_notas_nova)` — `SELECT ... FOR UPDATE` trava a linha
(substitui o UPDATE condicional que fazia esse papel no front), checa
conflito de data, autorização (dono da visita ou gestor — repete a regra da
policy `dono_ou_gestor`, já que `SECURITY DEFINER` contorna a RLS) e faz as
3 escritas (UPDATE original + INSERT nova + vínculo) numa transação só.
`rescheduleVisit` no front monta os textos das notas (igual a antes,
`config/rescheduleReasons.ts` continua sendo a única fonte do rótulo do
motivo) e só repassa pra função. Testado no banco em transação com
`ROLLBACK` (nada gravado): reagendamento normal, tentativa de reagendar a
mesma visita duas vezes (já "reagendada") e conflito de data — as 3
situações se comportaram como esperado. `tsc -b` limpo; lint sem aumentar
(`CollectionContext.tsx`: 18→18). Testado no `npm run dev` em 2026-10-30
(usuário): reagendamento normal confirmado no banco (UPDATE da original +
INSERT da nova + vínculo, tudo na mesma transação). O teste de "conflito"
pela tela não é alcançável — `VisitScheduler.tsx` (`baseFilteredClients`)
já esconde do modal de agendamento qualquer cliente com visita
`status = "agendada"`, então nunca existem duas visitas ativas do mesmo
cliente ao mesmo tempo para colidir; o checável na função é rede de
segurança contra o índice único do banco (`uniq_active_visit_per_client_date`)
e corridas diretas na API, só alcançável em transação manual (já validado
antes do push). **Migration aplicada em produção (`db push` do usuário,
2026-10-30, confirmada no banco via Management API).**

**Lacuna encontrada no teste e corrigida na sequência (migration
`20261030000004`):** o índice único que sustentava a checagem de conflito
(`uniq_active_visit_per_client_date`) só cobria mesmo cobrador + mesma data —
mais fraco que a regra real do app ("no máximo 1 visita ativa por cliente,
qualquer data, qualquer cobrador", já aplicada no modal de agendamento por
`VisitScheduler.tsx`/`baseFilteredClients`). A lacuna permitia duplicata
entre cobradores diferentes quando a carteira é reatribuída com
`transferVisits=false` (`BulkAssignmentModal`): o agendamento antigo fica
com o cobrador anterior, e o cliente aparece "livre" no modal do novo
cobrador. **5 clientes já tinham duplicata ativa em produção** (mesmo
cobrador, datas diferentes — padrão compatível com a fila offline).
Corrigido: índice trocado para `UNIQUE (client_document) WHERE status =
'agendada'` (sem data, sem cobrador); duplicatas existentes resolvidas com a
mesma estratégia não destrutiva da migration `20260601000002` (mantém a mais
recente por `created_at`, marca as demais como `cancelada` com nota de
auditoria); checagem de conflito de `reagendar_visita` ampliada para a mesma
granularidade. Testado em transação com `ROLLBACK`: limpeza resolveu
exatamente os 5 clientes esperados, índice novo criou sem erro, tentativa de
duplicata entre cobradores diferentes rejeitada pelo banco, reagendamento
normal continua funcionando. **Aplicado em produção** (`db push` do
usuário, confirmado via Management API: índice `uniq_active_visit_per_client`
existe como definido e as 5 duplicatas esperadas foram marcadas
`cancelada` com a nota de auditoria da migration nova — as outras 22
`cancelada` com nota parecida vêm da migration antiga `20260601000002`,
texto diferente).

Achado mas **fora de escopo por ora** (fica pra quando alguém tocar em
`scheduleVisit`): o caminho de "agendar visita nova" (`CollectionContext.tsx`,
`scheduleVisit`) não traduz o erro do índice único pra uma mensagem amigável
como `reagendar_visita` faz — mostra o texto crú do Postgres
(`duplicate key value violates unique constraint...`) se algum dia essa
colisão acontecer por aí (hoje improvável: o modal já esconde quem tem visita
ativa).

**Piloto do `refreshData()` catch-all (2026-10-30):** usuário reportou que
reagendar pelo modal de "Visitas Atrasadas" mostra a tela cheia
"Atualizando dados..." — o mesmo achado já registrado antes (ver memória,
achado em 2026-10-27, estacionado a pedido do usuário). `handleConfirmReschedule`
(`VisitScheduler.tsx`, handler único usado tanto pelo modal normal quanto
pelo de atrasadas — os dois abrem o mesmo modal de reagendamento) chamava
`await refreshData()` depois do `rescheduleVisit`, que já atualiza
`scheduledVisits` no estado local a partir da linha real devolvida pela RPC
`reagendar_visita` (item 2) e só toca na tabela `scheduled_visits` — nada em
collections/users/payments/metas pode ter mudado. **Corrigido:** removida a
chamada de `refreshData()` nesse ponto (sem substituir por nada — não havia
nada a buscar de novo). De caminho, o `catch` passou a mostrar
`error.message` em vez do texto genérico fixo, pra aproveitar as mensagens
amigáveis que `reagendar_visita` já devolve (conflito, visita já reagendada
por outra operação etc.). `tsc -b` limpo; lint do arquivo sem aumentar
(21→21). Só este ponto foi tocado — os outros ~10 lugares que chamam
`refreshData()` depois de outras mutações (registrar/cancelar visita,
atribuição de cobrador) continuam como estavam; ver memória de estado pra
decidir se valem o mesmo tratamento depois.

**Testado em produção em 2026-10-30** (cobrador Francisco, cliente Zildete
Fernandes Oliveira de Brito, pelo modal "Visitas Atrasadas"): "Visita
reagendada com sucesso!", lista atualizou na hora (8→7 atrasadas) sem a
tela cheia "Atualizando dados...". Commitado.

### 3. Exclusão de visitas

`deleteScheduledVisits` (`CollectionContext.tsx` ~488, usado pelo
`ClearVisitsModal`) e outros `.delete()` em `scheduled_visits` apagam as
linhas de verdade. A visita é evidência do trabalho de cobrança e alimenta o
Desempenho: apagar muda métricas de períodos já fechados.
**Fazer:** marcar como `cancelada` com motivo.

### 4. Modelagem de `scheduled_visits`

- O `status` mistura desfecho (`realizada`, `nao_encontrado`) com transporte
  offline (`pending_sync`) e workflow (`cancelamento_solicitado` substitui
  `agendada`).
- O histórico fica achatado em colunas (`cancellation_*`, `notes`): um 2º
  pedido de cancelamento apaga o 1º. Padrão desejado: tabela de eventos
  append-only, como `enderecos_historico`/`atribuicoes_historico`.
- Cópias do cliente na visita (`client_address`, `total_pending_value`,
  `overdue_count`) envelhecem; a UI usa como fallback silencioso. Definir:
  "retrato do momento do agendamento" (renomear) ou remover.
- `collector_id` é `text` sem FK para `users` (`scheduled_by_manager_id` é uuid
  com FK).
- Índice único `uniq_active_visit_per_client_date` só cobre `status='agendada'`.

### 5. Componentes gigantes

`VisitScheduler.tsx` (~5.4k linhas, ~60 `useState`), `CollectionContext.tsx`
(~4.3k), `VisitTracking.tsx` (~2.9k). É a causa raiz das regras duplicadas.
Extrair aos poucos, aproveitando quando já houver mudança no trecho.

### 6. RouteMap

`RouteMap.tsx` detecta reagendada procurando `"Reagendado"` em `notes`, mas o
reagendamento atual grava `"Visita reagendada de ..."`. Provavelmente nunca
casa. Usar `rescheduledFromId` / `rescheduleCount`. (O "atrasada" do RouteMap
é intencionalmente diferente — "o horário já passou" — e não usa
`isVisitOverdue`.)

### 7. Vulnerabilidades restantes

Produção: **0**. Restam ~28 só de ferramentas de dev: internas do `vercel`
CLI 62 (dependem do pacote) e `vite`/`esbuild` (exige migrar para Vite 8).
O override de `tar` em `package.json` ainda é necessário.

### 8. Escopo completo do gestor baixa a tabela inteira

Levantado em 2026-10-29, durante o teste da Etapa 2b. `CollectionContext`
tem dois escopos: "ativo" (view `banco_dados_clientes_ativos`, ~9-10 mil
linhas, exclui quem já quitou tudo) e "completo" (`BANCO_DADOS` inteiro,
127.977 linhas). A Cobranças exige um clique manual ("Consultar cobranças")
pra carregar o escopo ativo — de propósito, pra não pesar no login. Mas o
filtro "Pago" e as abas Desempenho/Lojas/Clientes/Relatório de Caixa
promovem automaticamente pro escopo COMPLETO (maior que o que o botão
manual carrega), baixando as 128 mil linhas inteiras (38 colunas cada) pro
navegador só para agregar (somar/contar) ou filtrar em JavaScript.

**Medido em 2026-10-29** (teste de gestor da Etapa 2b): carregar o escopo
completo levou **40,6s** (`Collections carregadas: 127977 (all) em 40643ms`).
Confirmado com `EXPLAIN ANALYZE` simulando a sessão do gestor que a RLS NÃO é
a causa — pra gestor a condição `app_current_user_type() = 'manager'` já
resolve a política (a checagem de dono nem chega a rodar, "InitPlan 2: never
executed"); o custo real é da paginação por `OFFSET` sobre 128 mil linhas
(cada página tardia precisa reordenar/re-escanear a tabela), que já existia
antes da Etapa 2b. **Essa causa raiz (paginação por OFFSET) continua sem
solução** — o passo 1 abaixo só evita que o filtro "Pago" precise do escopo
completo; não deixa o escopo completo em si mais rápido.

**Passo 1 — feito em 2026-10-27 (commit `365ae05`):** o filtro "Pago" da
Cobrança promovia pro escopo completo só porque a view
`banco_dados_clientes_ativos` exclui justamente os clientes quitados.
Migration `20261029000003` criou o complemento (`banco_dados_clientes_quitados`)
e `ensureSettledCollections` (`CollectionContext.tsx`) busca só esse recorte
e soma ao que já estava carregado, em vez de promover pra tabela inteira —
de caminho corrigiu o item 1c (a view agora usa `cliente_tem_saldo_aberto`,
por valor, não a coluna `status`).

**Passo 2 — feito em 2026-10-27, mesma sessão:** as duas views particionam
`BANCO_DADOS` **exatamente** (conferido no banco: 58.075 + 69.902 = 127.977
linhas; 5.571 + 9.296 = 14.867 clientes) — então "active" + "quitados" é
*idêntico* ao escopo "all", não uma aproximação. Com isso, Desempenho,
Lojas, Clientes e Relatório de Caixa (as 4 telas que ainda promoviam pra
tabela inteira) passaram a usar `ensureSettledCollections` também —
`ManagerDashboard.tsx` não chama mais `ensureAllCollections` em lugar
nenhum (a função fica no `CollectionContext` sem uso, como contingência).
Isso NÃO é uma aproximação de agregação por tela: `collections` continua
com as linhas de verdade, então nenhuma lógica de filtro (`FilterBar`,
`getFilteredCollections`) precisou ser reimplementada em SQL — o que seria
necessário para um `GROUP BY` por tela e é exatamente o tipo de duplicação
de regra que a skill `arquiteto-cobranca` pede pra evitar. Como o custo do
`OFFSET` cresce ~quadraticamente com o tamanho da tabela, dividir 128 mil
linhas em duas buscas de 58 e 70 mil cada corta esse custo quase pela
metade (58.075² + 69.902² ≈ 8,3 bi contra 127.977² ≈ 16,4 bi) de graça, sem
nenhum código novo de agregação.

**Regressão encontrada e corrigida em 2026-10-30 (migration
`20261030000001`, aplicada em produção via `db push` do usuário e
confirmada: contagem das views voltou a ~2s):** a migration
`20261029000003` (Passo 1/2 acima) trocou o `WHERE` das duas views da
coluna `status` para `cliente_tem_saldo_aberto(b.documento)` — uma função
chamada **uma vez por linha** de `BANCO_DADOS` (127.977 vezes), cada
chamada reagregando do zero as parcelas daquele documento. Confirmado no
banco (leitura, via Management API): a contagem da view sozinha estoura o
`statement_timeout` (2min), com o erro apontando pra essa função. Efeito em
produção, desde 2026-10-27: **todo login de gestor provavelmente cai pro
fallback de `BANCO_DADOS` inteiro** (`CollectionContext.tsx`, "Falha ao
consultar banco_dados_clientes_ativos"), e às vezes nem isso — a paginação
por `OFFSET` profunda no fallback também estourou o mesmo timeout num teste
(ver abaixo), piorando o item 8 em vez de resolver.
Correção: `saldo_por_documento` (view nova, `GROUP BY documento`) calcula o
saldo **uma vez por cliente**; as duas views passaram a dar `JOIN` nela em
vez de chamar a função por linha. Mesma regra de negócio, testado no banco
(leitura + transação com `ROLLBACK`, nada gravado em produção): 1,8s
(ativos) e 1,2s (quitados), batendo exatamente 58.075 + 69.902 = 127.977.
`cliente_tem_saldo_aberto(text)` continua existindo sem mudança (usada em
contextos de poucas linhas — cancelamento de visita, gatilho de importação
— onde o custo por chamada nunca foi o problema).

**Ainda em aberto:**
~~**A causa raiz (paginação por `OFFSET`) não foi eliminada, só reduzida
  pela metade.**~~ **Corrigido em 2026-11-02**, forçado pela carga do
  financeiro Ciclone (+35.632 linhas, `BANCO_DADOS` 127.977 → 163.609):
  reproduziu em produção, sem nenhuma escrita concorrente, exatamente o que
  este item previa — `banco_dados_clientes_ativos` levou **54,3s** para
  74.345 linhas, e `banco_dados_clientes_quitados` deu `57014` (statement
  timeout) em `offset=10000`/`offset=12000`, bem mais superficial que os
  `offset=60000+` de antes.

  **Diagnóstico mais preciso do que "é o `OFFSET`"**: `EXPLAIN ANALYZE` ao
  vivo mostrou que **79% do custo por página era o `HashAggregate`** de
  `saldo_por_documento` (migration `20261030000001`) — essa view recalculava
  `SUM(...) GROUP BY documento` sobre as 163 mil linhas **do zero, em toda
  página pedida**, não só na profundidade. O `OFFSET` era só os ~21%
  restantes.

  **Correção (migration `20261102000001_materializa_saldo_por_documento.sql`)**:
  1. `saldo_por_documento` deixou de ser view e passou a ser tabela
     (`saldo_por_documento_tbl`) mantida por gatilho `AFTER INSERT OR UPDATE
     ON "BANCO_DADOS"`, que recalcula **só o documento afetado** (indexado
     por `idx_banco_dados_documento`) — não é o anti-padrão "saldo
     decrementado" da skill `arquiteto-cobranca`: o gatilho sempre recalcula
     a soma do zero, nunca faz `saldo = saldo - pago`, só move esse
     recálculo de "toda leitura, tabela inteira" para "toda escrita, 1
     documento". `banco_dados_clientes_ativos`/`_quitados` e
     `cliente_tem_saldo_aberto` continuam lendo pelo mesmo nome
     (`CREATE OR REPLACE VIEW` preserva as views dependentes), sem mudar
     uma linha de SQL nelas.
  2. **Agora sim**, paginação por keyset: `fetchAllPagesByIdRange`
     (`src/utils/supabasePagination.ts`) troca `OFFSET` por faixas de
     `id_parcela` (index range scan via `BANCO_DADOS_pkey`, custo
     independente da profundidade) nos 3 pontos de `CollectionContext.tsx`
     que usavam `fetchAllPages`/`fetchPagesInParallel` (escopos
     `active`/`all`/`quitados`). Bônus: elimina a instabilidade do `OFFSET`
     sob escrita concorrente (uma linha pertence a exatamente uma faixa pelo
     próprio id) — os 3 pontos não precisam mais de `dedupeBy`.
  - Testado em transação com `ROLLBACK` contra produção antes do `db push`:
    zero divergência entre a fórmula antiga e a tabela nova nos 16.728
    documentos; gatilho testado em `UPDATE` (pagamento parcial/total),
    `INSERT` (cliente novo) e no caso-limite (todos os títulos do documento
    cancelados → saldo zera, não fica obsoleto).
  - **Medido em produção depois do `db push`**: a página que antes dava
    `57014` responde em **108–172ms** (REST, service role, fora do
    navegador). `tsc -b` limpo; lint de `CollectionContext.tsx` idêntico ao
    `HEAD` (18 problemas antes e depois, nenhum novo); `supabasePagination.ts`
    sem problema, antes e depois.
  - Projeto no plano gratuito do Supabase (compute compartilhado, sem
    `pg_cron`) — por isso a correção foi algorítmica (parar de recalcular),
    não "banco mais forte" nem refresh periódico por job agendado.
- Modais de detalhe (cobrador/loja/cliente): hoje ainda leem tudo via
  `collections` em memória; poderiam virar fetch sob demanda filtrado
  (`WHERE user_id=X` etc.), só quando o gestor clica — ganho pequeno agora
  que o Passo 2 já evita a tabela inteira, fica pra se o keyset não bastar.
- **Ideia anotada pelo usuário em 2026-10-27, não avaliada ainda:** filtrar
  por padrão o mês atual em tudo (não só carregar menos linhas, mudar o
  que cada painel pede), e os totais agregados (dívida total, contagem de
  clientes, etc.) passarem a ser calculados no banco (função/`GROUP BY`)
  em vez de somados em JS sobre `collections` carregado por inteiro. Evita
  a consulta longa na raiz, mas é o tipo de `GROUP BY` por tela que a
  skill `arquiteto-cobranca` pede pra evitar (duplica a lógica do
  `FilterBar` em SQL) — por isso não foi feito junto com o Passo 2.
  Avaliar junto com a decisão de keyset acima antes de implementar.

A mensagem de loading (`ManagerDashboard.tsx`) já diz o motivo da carga
("...para mostrar os clientes que já quitaram tudo", etc.) em vez do
genérico "Carregando histórico completo...".

### 9. Status "A Vencer"

Levantado pelo usuário em 2026-10-27, só para registro — **não analisar
ainda**. Hoje o sistema não tem um status "A Vencer"; falta mapear como ele
se relacionaria com os status/regras existentes (`status` da parcela,
`hasInstallmentBalance`/`hasOpenBalance` em `filters/clientStatus.ts`,
`isVisitOverdue` em `config/visitStatus.ts`) antes de decidir se é uma nova
categoria ou um recorte dos valores atuais.

---

## Nova tela: Resumo por Cobrador

Aba nova do gestor ("Resumo", `src/components/dashboard/CollectorsSummary.tsx`)
— dashboard agregado por cobrador (cards ou tabela), com filtro de período e
de cobrador. Puramente aditiva: não substitui nenhuma tela existente, só lê
`collections`/`scheduledVisits`/`salePayments`/`users` do `CollectionContext`
(nenhuma migration, nenhuma mudança de banco). Fiada em `ManagerDashboard.tsx`
e `config/navigation.ts` (id `collectors-summary`, precisa de escopo
completo — já incluída em `TABS_NEEDING_FULL_SCOPE`).

Atende aos itens 56 ("indicadores de carteira vencida, a receber e prevista,
com filtro de data flexível por cobrador") e 58 ("consolidar o
acompanhamento por cobrador") do cronograma da reunião de 28/10/2026
(`cronograma_acoes.csv`, Agente_CEO_Grupo_FV). O pedido original era alterar
a tela Acompanhamento existente; decisão do Erick foi entregar como aba nova
em vez disso. Marcado `concluido` na planilha em 2026-10-30.

**Estado em 2026-10-30, fim da sessão:** `tsc -b` limpo; lint do arquivo
limpo (arquivo novo, sem baseline pra comparar). **Nada commitado ainda**
(`git status`: `CollectorsSummary.tsx` novo/untracked,
`ManagerDashboard.tsx`/`navigation.ts` modificados). Testada visualmente
pelo usuário ao longo da sessão (várias rodadas de ajuste fino), mas sem uma
passada final de "pronto pra commitar".

**Bug real corrigido no caminho:** a tela comparava `data_vencimento` como
string crua contra `today`/`dateFrom`/`dateTo` pra classificar "vencida"/
"prevista" — mas essa coluna de `BANCO_DADOS` tem ~29% das linhas em
`DD/MM/YYYY` misturado com `YYYY-MM-DD` (ver `filters/dates.ts`). Corrigido
reusando `toYYYYMMDD` (normalização, mesma de `ClientAssignment`) pra
comparar com o período e `calculateOverdueDays` (mesma fonte de
`CollectorDashboard`/`CollectionContext`/`EnhancedStoreManagement`) pra
"vencida".

**Decisões de design fechadas nesta sessão (a pedido do usuário, várias
rodadas de revisão visual):**
- Filtro de cobrador guarda os **excluídos**, não os selecionados — um
  conjunto vazio sempre significa "todos" e um cheio significa "nenhum",
  sem a ambiguidade que "selecionados vazio = todos" teria. Botão
  "Selecionar todos"/"Desmarcar todos" alterna entre os dois extremos.
- **Financeiro** (parcelas de `BANCO_DADOS`) e **Agenda** (`scheduledVisits`)
  são domínios independentes (uma parcela pode vencer sem visita marcada, e
  vice-versa) — a tela marca essa separação com um tom cinza claro/escuro,
  mas **só nas células de título** (cabeçalho da tabela, rótulo da "Visão
  geral"), nunca no conteúdo/corpo — tirado de lá a pedido explícito do
  usuário depois de testar.
- Tabela: colunas ordenáveis (clique no título ordena asc/desc, seta indica
  a coluna ativa); coluna `#` de rank; Cards e Tabela compartilham o mesmo
  estado de ordenação.
- Vista padrão (sem preferência salva) é **Tabela**, não Cards — melhor pra
  comparar/rankear muitos cobradores (a lista já vem ordenada).
- "Visão geral" (soma agregada) é colapsável por um botão no próprio
  cabeçalho (sempre presente, funciona igual com 1 ou vários cobradores) —
  só o padrão muda: começa fechada na transição pra exatamente 1 cobrador no
  filtro (os totais ficariam idênticos ao card/linha única), mas o usuário
  pode abrir/fechar manualmente em qualquer contagem depois.
- Com 1 cobrador só no filtro, o card ocupa a largura total no modo Cards
  (antes ficava espremido num terço da tela, sobrando grid vazio ao lado).
- Texto explicativo (situação atual vs. período; Financeiro vs. Agenda) saiu
  de um banner azul fixo e virou um ícone "ⓘ" com popover ao lado do título.
- Renomeado "Prevista" → "Vence no período" (menos ambíguo em relação às
  métricas de agenda).

**Testado em 2026-10-30** (via browser, dado real): filtro de cobrador por
exclusão, popover, colapso automático da Visão Geral ao cair pra 1
cobrador (reabre manual), card de largura total com 1 cobrador, tabela com
rank/ordenação batendo com os totais — tudo certo, sem erro novo no
console. Commitado.

## Acordo de renegociação (Interno/Terceirizado/Jurídico) — concluído 2026-10-31 (commit `8966889`)

Pedido do usuário em 2026-10-30, fora do cronograma da reunião de 28/10:
melhorar a interface dos perfis "carteira" (Interno/Terceirizado/Jurídico =
SPC — **não** o Cobrador Externo, que trabalha por rota/visita e tem lógica
diferente) pra cobrir o que o Cedrus (sistema antigo) faz hoje: ligar pro
cliente e negociar/parcelar a dívida. Prints do Cedrus (`01.jpeg`/`02.jpeg`
na raiz do projeto, só referência de fluxo — não commitados) mostraram uma
tela "Negociações" (lista/filtro de acordos por devedor/status) e um fluxo
de "Contato Receptivo" com "Realizar Contato / Negociação".

**Achado no caminho:** o registro de ligação atual (`LogContactModal.tsx`,
botão "Registrar Interação") grava o resultado como uma visita falsa em
`scheduled_visits` (`status: "realizada"`) em vez de usar a tabela certa
que já existe pra isso (`collection_attempts`, usada por outro componente,
`CollectionModal.tsx`/`addAttempt`) — dois mecanismos de registrar contato
coexistindo. Recomendei corrigir isso primeiro (escopo pequeno, bug real) e
deixar "acordo" pra quando desse pra modelar com calma; o usuário decidiu
seguir direto para o acordo completo. **`LogContactModal` não foi tocado
nesta sessão — continua gravando a visita falsa.**

**Modelagem (skill `arquiteto-cobranca`), decidida com o usuário:**
- Quebra automática do acordo: **15 dias** de atraso numa parcela sem
  quitar. Sem `pg_cron` configurado neste projeto — checado pelo front uma
  vez por sessão (`marcar_acordos_quebrados()`, chamada não-bloqueante
  depois da carga inicial em `CollectionContext.tsx`). Se a sessão for
  aberta raramente, a quebra demora a refletir; migrar pra `pg_cron` se
  isso incomodar na prática.
- Criar acordo trava `BANCO_DADOS.situacao` do cliente em **"Em acordo"**
  (nova situação, só nos 3 perfis carteira) até o acordo resolver
  (cumprido/cancelado/quebrado). A trava é um trigger `BEFORE UPDATE` em
  `BANCO_DADOS` (`trg_protege_situacao_acordo`) — não só checagem no
  front, porque a importação da planilha do ERP (`DatabaseUpload.tsx`) faz
  `UPDATE` direto do navegador, fora de qualquer RPC.
- Reatribuição de carteira **bloqueada** enquanto o acordo está ativo:
  `atribuir_clientes_em_lote`/`remover_cobrador_em_lote`/
  `liberar_cliente_da_carteira` passam a pular (`WHERE NOT
  cliente_tem_acordo_ativo(...)`) quem tem acordo ativo.
- Datas de parcela livres (sem restrição tipo `allowed_visit_dates`) — bom
  o bastante pro primeiro corte.

**Schema novo** (migration `20261030000005_criar_acordos_renegociacao.sql`,
aplicada em produção):
- `acordos`: termos originais imutáveis (`valor_negociado`,
  `numero_parcelas`); `status` (`ativo`/`cumprido`/`cancelado`/`quebrado`)
  é o único campo de ciclo de vida que muda, nunca reaberto — renegociar é
  sempre um acordo novo (`acordo_origem_id` encadeia, coluna existe mas
  fluxo de renegociação em si não foi implementado nesta fatia). Índice
  único `uniq_acordo_ativo_por_cliente`: no máximo 1 acordo ativo por
  cliente (mesmo princípio de "1 visita ativa por cliente", migration
  20261030000004).
- `acordo_titulos`: N:N com `BANCO_DADOS` (títulos consolidados no
  acordo), com `saldo_no_momento` capturado na criação (fato histórico de
  auditoria).
- `acordo_parcelas`: parcelas futuras combinadas, imutáveis. **Sem coluna
  de status "paga/atrasada"** — é projeção do ledger de pagamentos, mesma
  lição já aplicada em `BANCO_DADOS` (item 1c: não duplicar "situação da
  dívida" numa coluna que alguma tela atualiza por conta própria).
- `acordo_pagamentos`: ledger append-only, espelha exatamente a convenção
  de `sale_payments` (pagamento positivo, estorno é registro novo com
  valor negativo + `estorno_de` apontando pro original — nunca
  `UPDATE`/`DELETE`).
- RPCs: `criar_acordo` (acordo + títulos + parcelas numa transação),
  `registrar_pagamento_acordo` (marca `cumprido` automático quando todas
  as parcelas quitam), `cancelar_acordo` (motivo obrigatório),
  `marcar_acordos_quebrados` (varredura dos 15 dias). Funções auxiliares
  `cliente_tem_acordo_ativo`/`situacao_primaria_do_tipo`/
  `saldo_acordo_parcela`.

**Front:** tipos novos (`Acordo`/`AcordoTitulo`/`AcordoParcela`/
`AcordoPagamento` em `types/index.ts`), funções no `CollectionContext`
(`criarAcordo`/`fetchAcordoDetalhe`/`registrarPagamentoAcordo`/
`cancelarAcordo`/`getAcordoAtivoDoCliente`), dois componentes novos em
`components/dashboard/`: `AcordoModal.tsx` (criação — escolhe títulos em
aberto, gera/edita parcelas) e `AcordoDetailModal.tsx` (acompanhar
parcelas, registrar pagamento, cancelar). Botão "Negociar" novo na tabela
de `InternalCollectorWallet` (dentro de `CollectorDashboard.tsx`), com
badge "Em acordo" quando o cliente já tem um ativo. `config/profiles.ts`
ganhou `SITUACAO_EM_ACORDO`/`WALLET_COLLECTOR_TYPES` e `ALL_SITUACOES`
passou a deduplicar (sem isso "Em acordo", presente nos 3 perfis carteira,
apareceria 3x nos dropdowns de `AddTituloModal`/`BulkAssignmentModal`).

`tsc -b` limpo; lint de cada arquivo tocado sem aumentar a contagem
(`CollectorDashboard.tsx` 19→19, `CollectionContext.tsx` 10→10,
`types/index.ts` 3→3, `profiles.ts` e os 2 arquivos novos limpos).

**Testado em produção em 2026-10-31** com clientes reais (criar acordo →
pagamento parcial → pagamento total → `cumprido` automático; e criar
acordo → pagamento parcial → cancelar com motivo): fluxo completo
funcionando. No caminho, quatro bugs reais foram achados e corrigidos (todos
testados ao vivo depois do fix):

- **Pagamento do acordo não refletia no saldo do título original.**
  `registrar_pagamento_acordo` só gravava no ledger próprio do acordo
  (`acordo_pagamentos`); `BANCO_DADOS.valor_recebido` nunca mudava, então
  tudo que lê saldo direto da tabela (`saldo_por_documento`,
  `cliente_tem_saldo_aberto`, `hasOpenBalance`/`getClientPending` no front)
  continuava mostrando o cliente como devendo o valor cheio depois de ele
  quitar o acordo inteiro. Corrigido distribuindo o pagamento nos títulos
  originais consolidados (mais antigo primeiro), mesma mecânica que
  `process_payment` já usa pro pagamento normal — migration
  `20261031000001_acordo_distribui_pagamento_nos_titulos.sql`. Efeito
  colateral correto: o pagamento via acordo passa a contar pro Desempenho
  do cobrador também, mesmo campo que já credita lá. Gap conhecido: acordos
  pagos **antes** desta migration não são corrigidos retroativamente.
- **Carteira do cobrador não atualizava sozinha** (precisava de F5 depois
  de uma atribuição, pagamento ou criação de acordo). `useMemo`s em
  `CollectorDashboard.tsx` (`myCollections`/`filteredCollections`/
  `clientGroups`/`myVisits`/`periodMetrics`) tinham `[user?.id]` como
  dependência, sem as funções (`getClientGroups` etc.) que o eslint já
  apontava como faltando — ficavam presos no resultado calculado na
  primeira vez até o `user?.id` mudar (ex.: relogin). Corrigido incluindo
  as funções nas dependências.
- **`requestCollections()` com race condition.** Reentrância travada só
  por um `ref` booleano: uma segunda chamada enquanto a primeira ainda
  carregava (comum no login do gestor, via `ensureSettledCollections`)
  recebia uma Promise já resolvida sem esperar a carga real terminar —
  quem fazia `await requestCollections()` seguia adiante com
  `allCollections` parcial. Corrigido guardando e devolvendo a mesma
  Promise em voo pra qualquer chamador concorrente.
- **`AcordoDetailModal` usava `window.prompt()`** pro motivo do
  cancelamento — trava a aba inteira enquanto o dialog nativo está aberto
  (achado na prática: travou a automação do teste). Trocado por campo de
  texto dentro do próprio modal.

Também um ajuste de UX a pedido do usuário: o dropdown "Status das
Parcelas" do `BulkAssignmentModal` agora mostra só as situações do perfil
do cobrador selecionado (`SITUACAO_BY_PROFILE`), em vez de todas —
minimiza erro de atribuir um status fora do domínio do cobrador de
destino.

**Achado e corrigido em 2026-10-31 (ver seção "Pendências do acordo
fechadas" abaixo):** `AcordoModal.tsx` mostrava "venc. Invalid Date" pra
títulos de alguns clientes.

**`LogContactModal` corrigido** (ver seção abaixo) — não grava mais
visita falsa.

**Pendências do acordo fechadas em 2026-10-31 (commits `6dc5b83`/
`d4a94be`/`589da98`, `tsc -b` limpo em cada etapa, lint sem aumentar a
contagem):**

1. **`database.types.ts` regenerado** contra o schema real (nunca tinha
   sido desde que foi escrito à mão). Revelou 2 problemas no arquivo
   manual: `recebimentos_historico.origem` estava com union literal
   inventado (`"app" | "erp_ou_manual" | "foto_inicial"`) quando a coluna
   real é `text` livre — `ClientHistoryViewer.tsx` ganhou fallback pra
   valor fora dos 3 conhecidos; e vários parâmetros opcionais de RPC
   (`reagendar_visita`, `registrar_pagamento_acordo`) são `string |
   undefined`, não `string | null` — `CollectionContext.tsx` ajustado.
   De quebra, `cancelarVendas`/`cancelarClientes` ganharam guarda de
   usuário autenticado antes do RPC (`p_usuario_id` é obrigatório, sem
   default — antes passava `user?.id` possivelmente `undefined`).
2. **"venc. Invalid Date" no `AcordoModal.tsx` corrigido.**
   `data_vencimento` é `text` livre em `BANCO_DADOS` (~29% das linhas em
   `DD/MM/YYYY`, resto `YYYY-MM-DD` — comentário em
   `CollectorsSummary.tsx`); o modal fazia `new Date(vencimento +
   "T00:00:00")`, que só funciona pro formato ISO. Trocado pelo
   `formatDate()` de `utils/formatters`, já usado em todo o resto do app
   pra essa mesma coluna.
3. **`LogContactModal.tsx` ("Registrar Interação") não grava mais visita
   falsa em `scheduled_visits`.** Passa a inserir em
   `collection_attempts` — uma linha por título em aberto do cliente
   (mesma lista que `AcordoModal` usa via `hasInstallmentBalance`),
   bloqueando com aviso se não houver título aberto; é assim que a aba
   "Tentativas" de cada título no `CollectionModal` já funciona (decisão
   confirmada com o usuário: o contato precisa aparecer em todos os
   títulos pendentes, não só no mais antigo). `CollectionAttempt["result"]`
   (`types/index.ts`) ganhou `contact_made`/`message_sent` pros 2 motivos
   do modal que não existiam no vocabulário original (criado pro
   `CollectionModal`, que só cobre ligação/visita de título único) —
   `ATTEMPT_RESULT_LABELS` do `CollectionModal` atualizado junto.

**Ainda pendente:** `database.types.ts` precisa virar passo de rotina
depois de migration nova (não há script/CI que force isso — ficou 1 mês
desalinhado sem ninguém notar porque só gera erro de tipo quando a coluna
realmente diverge do que foi escrito à mão).

**Polimento de UI na carteira do cobrador, feedback do usuário depois do
teste (commits `0150444`/`d7cf137`/`34a53a1`, `tsc -b`/lint sem aumentar
a contagem em cada um):**
- Removidos os dois últimos `alert()` nativos de `CollectorDashboard.tsx`
  (copiar documento e WhatsApp sem telefone) — mesmo motivo do
  `window.prompt` do cancelamento de acordo, ver
  [[feedback-sem-dialogs-nativos]]: copiar ganhou feedback visual (ícone
  fica verde ~1,5s) e o botão de WhatsApp fica desabilitado com `title`
  em vez de alertar.
- Botão de copiar documento saiu da coluna "Ações" (redundante — usuário:
  "acho inútil esse botão") e virou um ícone pequeno ao lado do próprio
  CPF/CNPJ.
- Ícone do botão de WhatsApp trocado do raio (`Zap`, genérico, lucide não
  tem logos de marca) por um SVG inline do glifo do WhatsApp — sem nova
  dependência só por causa de um ícone.

## Redesenho da carteira do cobrador (Interno/Terceirizado/Jurídico) — Fase 1 concluída 2026-10-31 (commits `cfb7778`…`62fef28`)

Pedido do usuário: revisão completa da tela de carteira pensando na
rotina real do cobrador (saber rápido quem ligar, promessas vencendo,
reduzir cliques) + um sistema de metas novo. Decidido com o usuário:
**Fase 1 = só a tela** (este bloco); metas fica pra Fase 2, fora desta
sessão — exige schema novo (`collection_attempts` não tem coluna de quem
fez o contato) e telas de gestor, mais seguro planejar depois de ver a
tela nova em uso. Metas coletivas/comissão de gestor por cobrador com
meta batida: fora de escopo também, mencionado pelo usuário mas adiado
("é simples, mas é bom deixar pra depois").

Levantamento antes de desenhar (dois agentes de exploração) achou: a
barra de progresso de "Recuperação do Mês" já usa `monthly_goals` com
fallback fixo de R$100mil quando não há meta cadastrada (não mexido,
fica pra Fase 2); já existe um modal de criar/editar meta
(`MonthlyGoalEditModal.tsx`, 566 linhas) mas enterrado dentro de
"Desempenho"; `EnhancedPerformanceChart.tsx` já segmenta cobrador
acima/abaixo da meta — embrião do "visão gerencial" da Fase 2.

**Plano formal:** `docs/plans/logical-soaring-sunset.md` (no histórico de
planos do Claude Code, não versionado no repo).

**As 6 etapas, cada uma commitada e testada ao vivo separadamente:**
1. `src/filters/priority.ts` (novo) + `clientMaxOverdueDays` em
   `clientStatus.ts`: os limiares de atraso 90/60/30 dias estavam escritos
   a mão em 3 lugares de `CollectorDashboard.tsx`, e o loop de "maior
   atraso do cliente" duplicado 2x. Refactor puro, badges idênticos antes
   e depois.
2. `attemptsByCollection`/`lastContacts` passaram a carregar
   `next_action_date` (gravado pelo `LogContactModal` numa promessa de
   pagamento, nunca lido em lugar nenhum antes) — mesmo fetch em lote já
   existente, sem query nova.
3. **"Fila de Atendimento" virou agenda priorizada por seções**, cada
   cliente numa só (maior precedência primeiro): Promessas vencendo
   hoje/atrasadas > Acordo quebrado (`getAcordoQuebradoDoCliente`, novo,
   paralelo a `getAcordoAtivoDoCliente`) > Crítico 90+ dias > Sem contato
   há 7+ dias (`SEM_CONTATO_DIAS`, `config/collectionAttempts.ts`) > Resto
   da carteira. Dropdowns "Todos os Atrasos"/"Todos os Status" saíram
   (decidido com o usuário) — Crítico virou seção própria, resto só com
   busca + cidade. Linha extraída em `ClientQueueRow` reusável.
4. Histórico de contatos: `ATTEMPT_TYPE_LABELS`/`ATTEMPT_RESULT_LABELS`
   saíram de dentro do `CollectionModal.tsx` pra
   `config/collectionAttempts.ts`; novo bloco na aba "Dados" do
   `ClientDetailModal` mostra **todos** os `collection_attempts` do
   cliente (todos os títulos, não só em aberto) — nunca existiu essa
   visão agregada antes, só o último contato truncado na linha da agenda.
5. Botão "Ligar" (`tel:`) — não existia em lugar nenhum da tela. Linha da
   agenda (ao lado do WhatsApp) e aba Dados (um botão por número).
6. `AcordoModal.tsx`: parcelas geradas automaticamente a partir do saldo
   selecionado (sem botão manual "Gerar parcelas"); se o usuário editou à
   mão e muda a seleção/número de parcelas depois, mostra aviso inline em
   vez de descartar silenciosamente; "Total combinado" fica vermelho ao
   vivo quando não bate com o saldo, `handleSubmit` bloqueia o envio no
   mesmo caso.

`tsc -b` limpo a cada etapa; lint de cada arquivo tocado sem aumentar a
contagem (`CollectorDashboard.tsx` 22→17 — melhorou, removeu `any`s
junto). Testado ao vivo logado como cobrador Terceirizado (cliente de
teste João Siriano Soares): cliente sem contato caiu em "Crítico";
registrar promessa de pagamento moveu pra "Promessas vencendo" (seção de
maior precedência) e "Crítico" sumiu (seção vazia não renderiza);
histórico de contatos mostrou a venda correta; desmarcar um título no
`AcordoModal` recalculou as parcelas e mostrou o aviso. Dados de teste
removidos do banco depois de cada verificação.

**Ainda pendente (Fase 2, fora desta sessão):** sistema de metas —
schema por perfil/critério, migration adicionando `collector_id` em
`collection_attempts` (hoje não dá pra atribuir "contato feito" a um
cobrador), telas de criar/editar meta acessíveis, painel individual do
cobrador, painel comparativo do gestor. Meta coletiva/comissão por
cobrador com meta batida: mencionado pelo usuário, adiado.

## Metas mensais + vínculo gerente↔cobrador + carteira automática por faixa de atraso — análise 2026-11-03

Pedido do usuário: três features sobre a base do redesenho de carteira
acima — (1) metas mensais cobrador/gerente, (2) vínculo gerente↔cobrador
com histórico (bonificação do gerente pelos resultados da equipe), (3)
saída/redistribuição automática de cliente da carteira quando ultrapassa
a faixa de atraso do cobrador + seção "Clientes urgentes" + consolidação
no painel do gerente. Pedido explícito: analisar antes de implementar.

**Levantamento confirmou que boa parte já existe:**
atribuição cliente↔cobrador (`BANCO_DADOS.user_id`, aplicada por
cliente/`documento` via `atribuir_clientes_em_lote`) já tem auditoria
append-only (`atribuicoes_historico`, trigger, com `motivo`+`gerente_id`);
guard `cliente_tem_acordo_ativo` já trava reatribuição/remoção de cliente
com acordo ativo; atraso financeiro por cliente já tem fonte única
(`clientMaxOverdueDays` em `src/filters/clientStatus.ts`, usado por
`priority.ts` desde a Fase 1); `sale_payments`/`acordo_pagamentos` já
guardam `collector_id` próprio do pagamento (não o dono atual da
carteira) — resolve sozinho "cliente mudou de cobrador no meio do mês"
para fins de meta. `users` não tem `manager_id` nem hierarquia — vínculo
gerente↔cobrador é greenfield total.

**Decisões de negócio fechadas com o usuário:**
- Critério de atraso = maior atraso entre parcelas pendentes do cliente
  (reaproveita `clientMaxOverdueDays`).
- Granularidade da carteira continua por **cliente** (não por venda) — se
  uma venda do cliente sai da faixa, o cliente inteiro migra junto.
- Redistribuição automática cai em **fila do gestor com confirmação
  manual** (não reatribui direto a outro cobrador) — reaproveita
  `user_id = NULL` + motivo novo `fora_da_faixa` em
  `atribuicoes_historico`, sem coluna de status derivado nova.
- Faixas de atraso configuradas **por cobrador individual** (não por
  perfil).
- **Visita agendada ativa trava a saída automática**, igual acordo ativo
  — precisa estender o guard (hoje só checa acordo).

**Ordem de implementação (etapas pequenas) — todas no mesmo dia, 2026-11-03:**
1. migration `collection_attempts.collector_id` — **concluída** (commits
   `092768d`/`765f0f5`): coluna nullable, populada nos 3 pontos de
   inserção (`addAttempt`, `criarAcordo`, `LogContactModal`). Em produção
   (`db push` confirmado pelo usuário).
2. função SQL `cliente_max_atraso_dias` espelhando `clientMaxOverdueDays`
   — **concluída** (commit `7e089de`), validada contra produção antes de
   commitar. Em produção.
3. `collector_overdue_ranges` (faixa por cobrador, com vigência) + RPC
   `definir_faixa_atraso_cobrador` — **concluída** (commit `7e089de`). Em
   produção.
4. `manager_collector_links` (vínculo gerente↔cobrador, com vigência) +
   RPCs `vincular_cobrador_a_gerente`/`desvincular_cobrador` — **concluída**
   (commit `7e089de`). Em produção.
   UI das etapas 3/4: modal "Faixa & Equipe" em `UserManagement.tsx`
   (commit `a7f3e20`), testado ao vivo logado como gestor.
5. Metas: `MonthlyGoalEditModal` reposicionado (acessível direto do menu
   de cada cobrador em Usuários, commit `3a069f8`) + card "Meta da
   equipe (mês atual)" em `CollectorsSummary.tsx`. **Achado testando ao
   vivo:** `MonthlyGoalEditModal` gravava a meta direto via supabase, sem
   nunca chamar `fetchMonthlyGoals` — nada no app via a meta nova até
   recarregar a página inteira. Corrigido trocando para `setMonthlyGoal`
   do contexto, que já faz upsert + refresh (commit `42f223c`). Card
   "Recuperação do Mês" (painel do cobrador) também ajustado: mostrava
   R$100mil fixo quando não havia meta cadastrada, agora mostra "sem
   meta" (commit `b159290`).
6. "Clientes urgentes" — **concluída** (commit `494fb96`): nova aba na
   Agenda priorizada do cobrador, clientes dentro da própria faixa mas a
   ≤15 dias do teto (`URGENTE_SAIDA_CARTEIRA_DIAS` em `filters/priority.ts`),
   com destaque para quem não teve nenhuma ação. Única exceção de
   propósito à regra "um cliente, uma categoria" da agenda. Testada ao
   vivo (faixa temporária 1600-1635 para cliente com 1625 dias de atraso
   → badge "Faltam 10 dias na carteira" correto).
7. automação de saída/redistribuição — **dry-run concluído** (commit
   `c9c2a29`): `clientes_fora_da_faixa()` (só leitura, usa
   `cliente_max_atraso_dias` + guard novo `cliente_tem_visita_agendada_ativa`)
   e `executar_saida_carteira_fora_da_faixa()` (construída, **não ligada a
   cron nem botão** — ativação real pede confirmação explícita separada,
   combinado com o usuário). UI do dry-run ainda não construída (parte da
   etapa 8).
8. consolidação no painel do gerente (`CollectorsSummary.tsx`, commit
   `a7fe147`) — **concluída**: seção "Carteira automática por faixa de
   atraso" (consulta sob demanda, não carrega sozinha) com "Perto de sair
   da carteira agora" (lê `clientes_fora_da_faixa()`) e "Saíram da
   carteira por faixa no período" (lê `atribuicoes_historico` filtrado por
   `motivo = fora_da_faixa`, respeita o filtro de data já existente na
   tela). Testada ao vivo: faixa 1500–1600 para o cliente de 1625 dias
   (João Siriano Soares) → linha correta com "+25 dias" e badge "Travado:
   acordo ativo". Dado de teste removido depois.

**Achado preparando a etapa 7, sem relação com a feature — vulnerabilidade
de segurança corrigida no mesmo dia (commits `c9c2a29`, `c45de08`):**
várias RPCs `SECURITY DEFINER` (`criar_acordo`, `atribuir_clientes_em_lote`,
`remover_cobrador_em_lote`, `reagendar_visita`, as 3 RPCs novas da
etapa 3/4 desta sessão, entre outras) usavam
`IF app_current_user_type() <> 'manager' THEN RAISE EXCEPTION` como trava.
Para uma sessão **sem login** (`anon`), essa função retorna `NULL`, e
`NULL <> 'manager'` avalia `NULL` — um `IF` com condição `NULL` não executa
o `THEN`, a exceção nunca dispara, a função roda como se fosse gestor.
Confirmado por leitura (sem mutação) que essas funções tinham `EXECUTE`
liberado pra `anon` — este projeto Supabase tem `ALTER DEFAULT PRIVILEGES`
concedendo `EXECUTE` em função nova direto pros papéis `anon`/
`authenticated`/`service_role` (não via `PUBLIC` — só descoberto depois de
um primeiro `REVOKE ... FROM PUBLIC` não ter resolvido nada) — e rodam
`SECURITY DEFINER` com dono `postgres` (`BYPASSRLS`), então a RLS das
tabelas não protegia. Corrigido: guard trocado pra `IS DISTINCT FROM`
(NULL-safe) nas funções realmente vulneráveis, `EXECUTE` revogado de
`anon` explicitamente (não só de `PUBLIC`) em ~15 funções, e
`ALTER DEFAULT PRIVILEGES` fechando isso por padrão pra funções futuras.
Verificado com uma chamada real como `anon` (UUID inofensivo, sem
corresponder a nenhum registro real) — `HTTP 401` depois da correção,
antes teria rodado. Detalhe em `CLAUDE.md` (seção Banco/migrations).

Detalhe completo da análise na memória `estado-metas-vinculo-carteira`.

## Concluído

### 2026-10-06

- **Fase 1 do Desempenho por fato** (`59eae18`, migration `20261005000002`
  aplicada): históricos de carteira e de recebimentos, RPCs de remoção e
  liberação. Testado no app: remoção e "não encontrado" registram motivo e quem fez.
- **Aba Histórico no detalhe do cliente** (só gestor): linha do tempo de
  carteira e baixas a partir dos dois históricos.
- **Notificações refeitas** (`config/notificationRules.ts`, regras testadas com
  casos sintéticos). Antes:
  - `status !== "received"` (status inexistente) fazia parcela paga contar como
    pendente: o gestor via 54.757 "pagamentos em atraso" (corretos: 4.669
    clientes) e 24.888 "não atribuídas" (corretos: 1.975 clientes);
  - contava parcelas, não clientes;
  - "Visitas de Hoje" mostrava as de amanhã (`new Date("YYYY-MM-DD")`);
  - "Recebidos 24h" era "data de hoje até as 21h", com estornos;
  - Interno/Terceirizado/Jurídico recebiam aviso de visita;
  - dispensar silenciava aquele título para sempre (localStorage, sem usuário);
  - toda atualização de dados recriava tudo como não lido; contagem zerada não
    sumia.
  Agora: clientes da carteira ativa, regras únicas (`hasInstallmentBalance`,
  `isVisitOverdue`, `todayLocalStr`), visitas só para o Cobrador externo, id
  estável (chave + dia + valor) com lida/dispensada por usuário — volta quando o
  número muda ou vira o dia. "Valores altos" removida (limite de R$ 5 mil por
  parcela nunca disparava).
  - Pendência menor: o aviso de desconto que `GeneralPaymentModal` cria no
    aparelho do cobrador (destinado ao gestor) nunca chega a ninguém; o gestor
    já recebe o aviso gerado a partir de `sale_payments`. Remover ou levar para
    o banco.
- **Clique nas notificações** (`e5290ab`): cada uma leva à tela certa já
  filtrada (atraso, vencimento de hoje, sem cobrador, caixa, agendamento).
  Filtro "só em atraso" passou a considerar o desconto.
- **Modal da loja** (`7dc38de`): clientes paginados (20/página), filtros (busca,
  situação, cidade, só atraso, ordenação), valores compactos legíveis; paginação
  extraída para `components/common/Pagination`.
- **Datas de calendário em UTC** (antigo item 1e): 28 trocas para
  `todayLocalStr()` em 12 arquivos. As que mudavam dado gravado: data da visita
  realizada (online, offline e "registrar contato"), data do ajuste do gerente,
  data de recebimento na edição manual de parcela/pagamento, data sugerida no
  agendamento. As de tela: "hoje" e "mês atual" no painel do cobrador (depois
  das 21h os pagamentos/visitas de hoje deixavam de contar) e na visão geral.
  Nenhum `toISOString()` sobrou como data de calendário.
- **Estorno ligado ao pagamento** (antigo item 1g; migration
  `20261006000001`): ao reduzir o recebido de uma venda, quem edita escolhe o
  pagamento do app estornado; o estorno é registro novo com `estorno_de`,
  crédito do cobrador original, `motivo` obrigatório e `registrado_por_id`.
  Nunca passa do disponível do original (o excesso vira ajuste administrativo).
  Em 2026-10-06 havia 7 estornos antigos (R$ 1.859) sem vínculo — mantidos.
  - Junto: a edição **zerava o desconto** de todas as parcelas da venda e
    regravava a data de recebimento de parcelas sem mudança; agora mantém o
    desconto e só grava parcelas alteradas.
  - Interino até a Fase 2: ajuste administrativo feito por um cobrador (com
    autorização) ainda entra no recebido dele nas telas atuais, que somam todo
    `sale_payments` por `collector_id`. A Fase 2 conta só pagamentos do app e
    estornos ligados (`isAjusteOuEstorno` em `filters/sales`).
- **"Excluir venda/cliente" virou cancelar** (`d91ce40`, antigo item 1f;
  migration `20261006000002`, aplicada em 2026-10-06): o caso real é venda cancelada no ERP. As parcelas
  ficam com status `Cancelado` (já tratado em todo o app por `isCancelado`), o
  cancelamento vai para `vendas_canceladas` (append-only: motivo obrigatório,
  autor, valor em aberto no momento) e nada é apagado — antes saíam parcelas,
  pagamentos (mérito do cobrador), visitas e histórico de autorização. Cliente
  sem nenhuma parcela ativa tem as visitas em aberto canceladas. `deleteClient`
  (sem uso) removido.
  - A observar: se a planilha do ERP trouxer de volta uma parcela cancelada com
    outro status, a importação sobrescreve o `Cancelado` (é o ERP dizendo que a
    venda não foi cancelada). Reativar uma venda cancelada por engano ainda não
    tem tela.
- **Parcela nova herda o cobrador do cliente** (migration `20261006000003`,
  aplicada em 2026-10-06): gatilho `parcela_herda_cobrador` (BEFORE INSERT) — parcela
  sem cobrador de cliente com um único cobrador recebe esse cobrador e a
  situação da parcela mais recente dele. Vale para qualquer caminho de
  inserção, não só a importação (que já herdava no navegador desde 2026-06-15).
  A migration também corrige 10 parcelas antigas sem cobrador (6 clientes: 6 do
  Francisco, 4 do Luís; 9 em atraso, invisíveis para o cobrador), registradas
  em `atribuicoes_historico` com motivo `heranca: parcela sem cobrador`. Era a
  causa do Francisco ter 932 vendas na Atribuição e 931 no app dele.
  - Cliente com mais de um cobrador não herda (sem dono claro); hoje não há
    nenhum.
- **Lista de visitas atrasadas na agenda** (`07343cb`, só front): o aviso que
  abria uma vez e só levava a um dia por vez virou lista de todas as atrasadas
  (busca, cidade, ordenação por atraso/cidade/nome) com Reagendar e "Ver no dia"
  em cada visita; o botão "Atrasadas N" no calendário reabre. Em 2026-10-06 o
  Francisco tinha 248 visitas atrasadas.

### 2026-10-05

- **Cliente quitado sai da carteira de trabalho**
  - Regra única `hasOpenBalance` (`filters/clientStatus.ts`) e o espelho dela no
    banco, `cliente_tem_saldo_aberto`: saldo (original − recebido − desconto) das
    parcelas não canceladas > R$ 0,01.
  - O cliente quitado **continua com `user_id`**, porque o Desempenho credita
    o cobrador por ele (item 1b). Sai da lista do cobrador (`getFilteredCollections`
    sem filtro de status: Cobranças e Rota), da carteira do
    Interno/Terceirizado/Jurídico e dos candidatos do agendamento. Aparece se o
    cobrador filtrar "Pago". O recebido usado para a meta continua contando os
    quitados.
  - Gatilho em `BANCO_DADOS` (baixa no app e planilha) **cancela**, sem apagar,
    as visitas `agendada`/`cancelamento_solicitado` de quem quitou, com motivo
    e `cancellation_approved_by = 'sistema (cliente quitado)'`. Migration
    `20261005000001` aplicada via `db push` em 2026-10-05: gatilhos ativos,
    7 visitas canceladas, 0 restantes. Local/remoto 54/54.
  - Em 2026-10-05, 396 clientes atribuídos estavam quitados pela regra de
    valores (338 pela coluna `status`, ver item 1c).
- **`696956f` Busca de agendados e regra única de visita atrasada**
  - Busca no agendamento do cobrador em todas as datas (nome, apelido,
    documento, endereço); abre o dia/página e destaca o card.
  - Acompanhamento de Visitas: clicar no nome (gestor) abre o agendamento
    focado na visita (`initialVisitId` em `VisitScheduler`; nesse caso o aviso
    de atrasadas não é exibido).
  - `isVisitOverdue`, `visitOverdueDays`, `isVisitOpen`, `todayLocalStr` em
    `config/visitStatus.ts` substituíram 7 versões divergentes.
    Atrasada = sem desfecho (`agendada`, `cancelamento_solicitado`,
    `pending_sync`) + data local passada.
  - Corrigido: visitas de hoje como atrasadas após as 21h (UTC) e notificação
    do cobrador contando as de hoje como atrasadas o dia todo.
  - Mudança de comportamento: cancelamento solicitado vencido conta como
    atrasada também no Acompanhamento e na limpeza ("Apenas atrasadas").
- **`7e216d6` Paginação estável** — desempate pela PK em 8 cargas com
  `.range()` (incl. `sale_payments` e `atribuicoes_historico`), que podiam
  pular/duplicar registros.
- **`eed1ca3` Dependências** — `xlsx` 0.20.3 (CDN), `vercel` 62, removido
  `speed-insights` (github, não usado), override `tar ^7.5.22`.

### 2026-10-02

- `SUPABASE_ACCESS_TOKEN` no `.env` validado (Management API).
- Migrations `20260904000001` e `20260904000002` já estavam aplicadas à mão;
  registradas com `migration repair`. Local/remoto 53/53.

## A validar no app (ainda não testado em uso real)

- Upload de planilha e Importação de Cadastro com o `xlsx` 0.20.3.
- Contagens de atrasadas no Acompanhamento/Desempenho após a regra única.
