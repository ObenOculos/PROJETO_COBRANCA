# Plano: módulo Financeiro do Grupo FV

> **Status em 22/12/2026: análise e plano. Nada foi implementado.**
> Origem: mensagem do Fábio (gestor) de 22/12/2026 e o protótipo que ele enviou.
> A análise foi feita numa conversa aberta no projeto OPTISTOCK (`Inventario_App`);
> este documento traz o contexto completo para continuar aqui.
> Não começar a implementar sem o Erick pedir.

**Para retomar:** leia as seções 1, 2 e 8. A seção 9 traz as perguntas que travam o início
e o anexo A traz a mensagem do Fábio na íntegra.

---

## 1. Resumo

- **Pedido:** abrir o Financeiro e ver quanto há em caixa hoje, quanto entra, quanto sai e
  quanto sobra, no geral, por empresa e por unidade.
- **Validação principal, nas palavras dele:** sair de qualquer total e chegar aos
  lançamentos que explicam aquele valor.
- **Onde fazer:** recomendado aqui, no projeto de cobrança, como módulo isolado (seção 2).
- **O que já existe:** o quadro de contas a receber está quase pronto (seção 4).
- **O que trava:** não há saldo de caixa confiável, e o contas a pagar tem duas fontes que
  não podem ser somadas (seção 5).

## 2. Onde fazer

### Recomendação: projeto de cobrança, módulo isolado

Coincide com a decisão 11.8 de `docs/PLANO_ASSISTENTE_GESTOR.md` (08/12/2026): "este app e
este Supabase, como módulo isolado". O Erick ainda não confirmou a recomendação depois
desta análise.

| Critério | Cobrança | OPTISTOCK |
|---|---|---|
| Contas a receber | Já tem os títulos e o quadro por período | Não tem |
| Cargas financeiras | Ciclone, SSÓtica e DRE já agendadas em `scripts/` | Só estoque, vendas e movimento |
| Tema claro/escuro | Já existe | Não existe; seria criado do zero |
| Acesso ao Ciclone | Carga agendada para o Supabase | Consulta ao vivo por um gateway |
| Assunto do app | Dinheiro a receber | Estoque e contagem |

O OPTISTOCK continua com estoque. Um terceiro app exigiria outro login e uma cópia do contas
a receber. Só vale reconsiderar se a equipe do financeiro precisar usar o módulo sem ver a
cobrança.

### Cuidados obrigatórios

1. **Fora do `CollectionContext`.** A carteira do gestor pesa cerca de 59 MB. A tela
   `/oauth/autorizar`, em `src/App.tsx`, já mostra como montar uma rota só com o login.
2. **Totais calculados no banco (RPC).** O Supabase está no plano Micro e já teve avisos de
   egress e de Disk IO. Detalhe sempre paginado e só ao abrir.
3. **Permissão própria.** Hoje existe apenas `manager`. Ver a cobrança não pode dar acesso ao
   financeiro, e ver o financeiro não pode dar acesso ao caixa pessoal.
4. **Schema `financeiro`** com RLS. Seguir as regras de segurança do `CLAUDE.md`
   (`IS DISTINCT FROM`, `npm run check:db`).
5. **Muda um ponto do plano de 08/12:** ele sugeria gravar por mês e categoria. O pedido atual
   exige chegar ao lançamento, então é preciso gravar **lançamento a lançamento**.

## 3. O protótipo

Arquivo: `C:\Users\User\Documents\Inventario_App\Apenas_Para_Consulta\Observações_Fábio_22.12\Financeiro_Grupo_FV.html`

Os valores são fictícios e nada é salvo. Serve de referência de telas e regras.

**Navegação:** três áreas.
- **Caixa e fluxo:** Resumo (com Caixa, Patrimônio e Meu caixa), Pagar e receber (com
  Títulos e Conciliação) e Fluxo e simulação.
- **Resultados:** DRE e caixa; Faturamento e prazos.
- **Acompanhamentos:** Energia solar; Óculos a entregar.

**Regras que ele demonstra:**

| Assunto | Regra no protótipo |
|---|---|
| Diferença | Realizado menos previsto |
| Resumo | Três leituras: até o fim do mês, realizado hoje, realizado no mês |
| Previsão | 13 semanas (91 dias), com visão semanal e diária |
| Cenários do crediário a vencer | Conservador 70%, Base 85%, Integral 100% |
| Vencidos a pagar | Entram no primeiro dia da previsão |
| Saldo livre | Caixa menos a reserva existente |
| Parcelas | Total dividido em centavos; a sobra vai na última |
| Parcela além da previsão | Aparece na lista, e a simulação é marcada como parcial |
| CSV do extrato | `id;data;valor;descricao`; crédito positivo e débito negativo; até 2 MB |
| Reimportação | Mesmo `id` não duplica; mesmo `id` com dados diferentes gera erro |
| Sugestão de vínculo | Conta, data, valor e sentido iguais, com um único par possível |
| TIR | Fluxos datados, dias corridos/365, apresentada como taxa mensal; separa a comercial da operação |

**O que ele não resolve:**
- Pagamento parcial e estorno não estão modelados; cada título é pago por inteiro.
- O vínculo das duas pontas de uma transferência só aparece como texto.
- O filtro de empresa tem apenas Óticas e Focco. A conciliação e o patrimônio citam também
  Power Lens, F2 Construção e F Produção.
- O CSV exige um `id` por movimento. Falta ver se os bancos do grupo fornecem isso; sem ele,
  será preciso uma chave calculada, com cuidado para dois lançamentos iguais no mesmo dia.
- TIR, orçamento, custos e metas são premissas inventadas para o exemplo.

## 4. O que já existe neste projeto

| Peça | Onde | Uso |
|---|---|---|
| Quadro de receber por período | `src/components/dashboard/ContasReceberPeriodo.tsx`, RPC `contas_receber_periodo` | Base do ponto 4 |
| Recebido por faixa de atraso | `ContasReceberFaixas.tsx`, RPC `contas_receber_faixas` | Base do ponto 4 |
| Sync financeiro do Ciclone | `scripts/ciclone/sync_financeiro.py`, 4 vezes ao dia | Modelo para a carga de pagar |
| Contas a receber da SSÓtica | `scripts/ssotica/`, 6h | Receber das óticas |
| Resultado das óticas | `scripts/ssotica/dre_resultados.py` | Receita e despesa com categoria, conta e data |
| DRE da Focco | `scripts/focco/dre/`, 22h | Despesas por nota, centro de custo e tipo |
| Tema claro/escuro | `src/components/common/DarkModeToggle.tsx`, `Header.tsx` | Base do ponto 1 |

**Diferenças entre o quadro atual e o pedido:**
- Vencimento de sábado ou domingo conta na segunda-feira, como no Power BI.
- O percentual atual inclui o que ainda vai vencer. O Fábio pede percentual em aberto até a
  data de corte.
- O banco guarda **uma data de pagamento por parcela** (a última). Parciais em datas diferentes
  caem todos na última, o que afeta "pago no dia" e "atrasado".
- As faixas atuais começam em 1–30 dias. O protótipo separa 1–2 e 3–30.
- Falta filtro de unidade compartilhado com o contas a pagar.
- Falta identificar baixas manuais aguardando conferência nesse quadro.

## 5. Fontes: o que foi verificado em 22/12/2026

Levantamento só de leitura, no Ciclone e nas bases do Dropbox. Os números são retratos do dia.

### 5.1 Contas a pagar: planilha do grupo

`C:\Users\User\Dropbox\3. DNA - FINANCEIRO GERAL\CONTAS A PAGAR GERAL.xlsx`,
aba `CONTAS_A_PAGAR`, cabeçalho na linha 4.

- **Colunas:** VENCIMENTO, ORIGEM, EMPRESA, DESPESA, DOC, DESCRIÇÃO, VALOR, PG, OBS, STATUS,
  RESPONSAVEL. PG é a data do pagamento.
- **Uso:** última alteração em 21/12 às 19h47.
- **Tamanho:** 26.994 títulos; 24.591 pagos, 1.417 em atraso e 986 em aberto.
- **Em atraso:** cerca de R$ 1,39 milhão, quase tudo com vencimento em 2026.
- **Futuro:** há compromissos lançados até 2032. Filtrar por data antes de somar.
- **Cobertura:** Focco, Power, F2, Felipão, Fábio, Vanessa, Excellence e as lojas das óticas.

**Limitações:**
- Não tem valor pago separado do valor previsto, então não mostra parcial nem diferença.
- Não tem conta bancária nem centro de custo. DESPESA serve como natureza.
- Tem grafias diferentes para a mesma unidade, datas impossíveis (pagamentos em 1901 e 2055),
  95 linhas sem valor numérico e 3 títulos de 2027 marcados como em atraso.
- As faturas de cartão ficam em abas próprias, com rateio manual entre empresas. Sem regra de
  rateio, a despesa por empresa não fecha.

### 5.2 Contas a pagar: Ciclone (só Focco)

Os títulos a pagar **existem** no banco. Isso responde à decisão 11.3 do plano do assistente.

| Tabela | Conteúdo |
|---|---|
| `fn_cptitulo` | Título: fornecedor, emissão, vencimento, valor, saldo, situação |
| `fn_cptitulobaixado` | Valor baixado, juros, multa e desconto por título e baixa |
| `fn_cpbaixa` | Baixa: data e situação (há 314 com situação `C`, a confirmar como canceladas) |
| `fn_cpbaixaformapagamento` | Forma, conta contábil e identificador do Pix |
| `fn_cpnotafiscaldespesa` e `...detalhe` | Nota, centro de custo e tipo de despesa |

Títulos ativos em aberto:

| Empresa no Ciclone | Títulos | Saldo aberto | Vencido há mais de 30 dias |
|---|---|---|---|
| 1 | 438 | R$ 6,08 milhões | R$ 6,08 milhões |
| 2 | 120 | R$ 983 mil | R$ 677 mil |

- Vencido há mais de 30 dias: R$ 6,76 milhões dos R$ 7,07 milhões. **Hipótese:** baixas não
  lançadas. O financeiro precisa confirmar antes de qualquer uso.
- O sistema continua em uso: há baixas em todos os meses e em dezembro.
- 1.282 títulos têm mais de uma baixa, então o pagamento parcial existe de fato.
- No OPTISTOCK, a empresa 1 é tratada como sistema antigo, só para consulta de estoque. No
  financeiro ela **ainda recebe títulos e baixas**, então não pode ser descartada sem confirmar.

### 5.3 Não somar as duas fontes

A planilha também traz lançamentos da Focco (906 com vencimento desde 2026). Somar com o
Ciclone contaria a mesma despesa duas vezes.

**Recomendação:** a planilha é a fonte oficial até o lançamento passar para o app. O Ciclone
serve para conferir a Focco e completar o detalhe.

### 5.4 Caixa e bancos

| Fonte | Situação |
|---|---|
| Ciclone (`ct_movimento`, `ct_saldoplanoconta`, `ct_contacaixabanco`) | Caixa da empresa 1 em -R$ 16,5 mil. Em 2026, nenhum movimento marcado como conciliado, transferência ou estorno |
| F2 | Duas contas Bradesco em planilha, com lançamentos futuros misturados |
| F Produção | Bradesco, Banco do Brasil e Fundo Caixa em planilha, até 18/12 |
| Power (Microbit) | Relatório bancário exportado à mão; na base, até 23/11 |
| Óticas (SSÓtica) | O Resultado traz a conta de cada lançamento. Não verifiquei se há saldo por conta |
| Caixa pessoal | Planilha até 03/12, 7.385 lançamentos |

**Conclusão:** hoje não dá para mostrar "quanto temos em caixa" com segurança. É preciso um
saldo inicial conferido por conta, com data, e os extratos a partir dali.

### 5.5 Outras fontes

- **Base do Agente CEO:** `C:\Users\User\Dropbox\1. DNA GERAL - ESTRATEGICO\Agente_CEO_Grupo_FV`.
  Reúne vendas, pagar, receber, caixa e DRE do grupo em `10_BASES`. Ler primeiro
  `00_GOVERNANCA/01_catalogo_de_bases.csv` (confiança de cada base) e `03_regras_de_negocio.md`.
  Serve como referência e para conferir totais.
- **DRE das óticas:** o catálogo a marca como vermelha, porque o regime (caixa ou competência)
  não foi confirmado. Não usar para margem até confirmar.
- **DRE da Focco:** só despesas; a receita vem das vendas.
- **Faturamento da Power:** nos pedidos exportados do Microbit, até 24/11.
- **Energia:** `3. DNA - FINANCEIRO GERAL\ENERGIA_EneL.xlsx` e a pasta `ENEL CONSUMO PDF`.
  Não encontrei a geração da usina.
- **Óculos a entregar:** o Fábio ainda vai definir a fonte.
- **Líquido do cartão e data de crédito:** fonte não encontrada nesta análise. Provavelmente
  depende do relatório da operadora.

### 5.6 Empresas do grupo

O catálogo do Agente CEO registra o perímetro decidido pelo Fábio em 15/09/2026: Focco Brasil,
Óticas Luana, Excellence Ótica, Power Lens, F2 Construtora e F Produções. A Exxlab fica fora.
O caixa pessoal fica fora do consolidado das empresas.

## 6. Situação de cada ponto do pedido

| Ponto | Situação | O que falta |
|---|---|---|
| 1. Visual e navegação | Tema existe | Paleta grafite, botão em todas as telas, tabelas no celular |
| 2. Resumo do caixa | **Travado** | Saldo inicial, extratos, vínculo de transferências |
| 3. Período e filtros | Parcial | Filtro único de período, empresa e unidade, mantido entre telas |
| 4. Contas a receber | Quase pronto | Ajustes da seção 4 |
| 5. Contas a pagar | Há fonte, com problemas | Importar, limpar, tratar parciais e estornos |
| 6. Faturamento, DRE, fluxo, TIR | Dados parciais | Regime das óticas, custos, cartão, premissas da TIR |
| 7. Previsão e simulador | Depende de 2, 4 e 5 | Caixa e compromissos confiáveis |
| 8. Conciliação e Caixa Fábio | A construir | CSV, vínculos, acesso restrito |
| 9. Patrimônio, solar, óculos | A construir | Cadastro de bens; fontes de solar e óculos |

## 7. Desenho proposto

### 7.1 Tabelas (schema `financeiro`)

| Tabela | Papel |
|---|---|
| `empresas`, `unidades` | Cadastro único, com de-para das grafias de cada fonte |
| `contas` | Banco, caixa ou cartão, com titular e se é pessoal |
| `centros_custo`, `naturezas` | Natureza indica operação, investimento ou financiamento |
| `titulos` | A pagar: favorecido, competência, vencimento, valor previsto, origem |
| `liquidacoes` | Cada pagamento ou estorno, com data, valor e conta. Saldo = previsto menos liquidações |
| `movimentos` | Livro único do dinheiro que entrou ou saiu de cada conta |
| `transferencias` | Liga as duas pontas para o consolidado não contar em dobro |
| `saldos_conferidos` | Saldo por conta e data, com quem conferiu |
| `extratos`, `extrato_linhas`, `conciliacoes` | Arquivo importado, linhas e vínculos |
| `previsoes`, `previsao_linhas` | Previsão versionada; a original nunca é alterada |
| `simulacoes` | Rascunho, separado do lançamento confirmado |
| `bens` | Patrimônio: compra, valor atual, dívida, titular |
| `acessos` | Quem vê o financeiro e quem vê o caixa pessoal |

O contas a receber **não é copiado**. Continua em `BANCO_DADOS`, lido por RPC.

### 7.2 Regras

1. Todo total abre a lista que o compõe, e a soma da lista é igual ao total.
2. Fato histórico não se sobrescreve: correção e estorno são registros novos.
3. Todo lançamento guarda a origem e o identificador nela, para reimportar sem duplicar.
4. Saldo final de um mês é o saldo inicial do seguinte.
5. DRE usa competência; fluxo de caixa usa liquidação. Nunca misturar.
6. Recebido em atraso já faz parte do recebido. Não somar de novo.
7. Dado errado na origem aparece marcado e fora do total; não some.
8. Sem dado, mostrar "sem posição", nunca zero.
9. Simular não grava no contas a pagar; confirmar é outra ação.
10. Saldo em aberto sempre separado em vencido e a vencer (regra já existente aqui).

### 7.3 Preferências do Fábio

- Prefere tabela a gráfico, com uma informação por coluna.
- Pouco texto na tela; ressalvas no ícone de informação.
- Filtros de período como De / Até.
- Detalhe na mesma tela ou em janela, sem mandar para outra página.
- Lê muito pelo celular.

## 8. Etapas

Cada etapa só começa depois da anterior conferida. Migration antes do front; push só com
liberação do Erick.

### Etapa 1: base
- Permissões, cadastros, de-para de empresas e unidades, livro de lançamentos.
- Rota do Financeiro sem carregar a carteira, com tema e filtros.
- **Pronto quando:** cobrador e gestor sem permissão são recusados no banco, não só na tela.

### Etapa 2: receber e pagar
- Adaptar o quadro atual de receber.
- Importar a planilha de pagar, com relatório das linhas rejeitadas ou suspeitas.
- Tela de pagar com uma linha por título e os vencidos primeiro.
- **Pronto quando:** os totais batem com a planilha e com o quadro atual no mesmo filtro.

### Etapa 3: caixa e conciliação
- Saldo inicial por conta, importação de CSV, sugestão de vínculo, transferências internas.
- Resumo do caixa, com Entra e Sai abrindo o detalhe.
- **Pronto quando:** saldo inicial + entradas - saídas = saldo do extrato em cada conta, e
  reimportar o arquivo não cria movimento.

### Etapa 4: previsão e simulador
- 13 semanas, cenários, piso, reservas e previsão original guardada.
- **Pronto quando:** a soma das parcelas é igual ao total e a tela diz até onde a análise vale.

### Etapa 5: Meu caixa e Patrimônio
- Demonstrativo mensal, botão Conciliar meu extrato, cadastro de bens.
- **Pronto quando:** outro gestor não consegue ler esses dados nem pela API.

### Etapa 6: resultados
- Faturamento, DRE por competência, fluxo de caixa por atividade e TIR.
- **Pronto quando:** a DRE informa o regime e os custos usados, e a TIR mostra capital, datas
  e o que é projeção.

### Etapa 7: energia solar e óculos
- Depende das fontes. A tela de óculos pode ser preparada antes, sem dados fictícios.

**Sobre a ordem:** o Fábio quer ver o caixa primeiro. A etapa 2 vem antes porque pode entregar
números conferíveis mais cedo. Se os saldos e extratos chegarem logo, a etapa 3 pode ser
adiantada.

## 9. Perguntas em aberto

### Para o Fábio

| # | Pergunta | Recomendação | Trava |
|---|---|---|---|
| 1 | Quais empresas entram na primeira versão? | Começar por Focco e Óticas, com o cadastro pronto para todas | Etapa 1 |
| 2 | A planilha é a fonte oficial do contas a pagar até o lançamento passar para o app? | Sim | Etapa 2 |
| 3 | Quem lança e baixa contas depois? A equipe do financeiro terá acesso? | Definir uma pessoa; não manter planilha e app ao mesmo tempo | Etapa 2 |
| 4 | Quem informa o saldo de cada conta e em que data começamos? | Primeiro dia de um mês, com extrato na mão | Etapa 3 |
| 5 | Como dividir as faturas de cartão entre as empresas? | Classificar cada compra; ver `08_cartoes_proposta_de_organizacao.md` no Agente CEO | Etapas 2 e 6 |
| 6 | Quem vê o caixa pessoal? | Fábio e Vanessa. O acesso técnico do Erick precisa ser combinado | Etapa 5 |
| 7 | Qual o piso de caixa de cada empresa? | Ele define | Etapa 4 |
| 8 | Vencimento no fim de semana conta na segunda, como hoje? | Manter, para bater com o Power BI | Etapa 2 |
| 9 | Quais bancos e em que formato sai o extrato? | Pedir um arquivo de exemplo de cada | Etapa 3 |

### Para o financeiro
1. Os R$ 6,76 milhões vencidos há mais de 30 dias no Ciclone já foram pagos e não baixados?
2. Por que a empresa 1 ainda recebe lançamentos?
3. O Resultado da SSÓtica usa a data do pagamento ou a da despesa?
4. De onde sai a data em que o líquido do cartão cai na conta?

### Para o Erick
1. Confirmar este projeto como destino.
2. Confirmar a ordem das etapas.

## 10. Riscos

| Risco | Como tratar |
|---|---|
| Fábio decidir com um saldo errado | Só mostrar caixa de conta com saldo conferido e exibir a data |
| Despesa contada em dobro | Uma fonte oficial por empresa |
| Planilha e app divergirem | Data de corte; depois dela, lançar só no app |
| Exposição do caixa pessoal | Permissão própria no banco, testada com outro gestor |
| Supabase sobrecarregado | Totais por RPC, carga só do que mudou, fora dos horários do sync |
| Escopo grande demais | Entregar por etapa, cada uma útil sozinha |

## 11. O que não foi verificado

- Se os títulos vencidos do Ciclone foram pagos.
- Se a SSÓtica tem contas a pagar ou saldo por conta em outra tela.
- Os formatos de extrato dos bancos do grupo.
- O conteúdo da planilha de energia e dos PDFs da Enel.
- As referências visuais citadas (o grafite e o quadro de cobrança), além do protótipo.
- Quantos usuários têm hoje o perfil `manager`.

---

## Anexo A: mensagem do Fábio, na íntegra (22/12/2026)

> Erik, quero abrir o Financeiro e enxergar de cara quanto temos em caixa hoje, quanto entra, quanto sai e quanto sobra. Preciso dessa leitura tanto no geral quanto por empresa e unidade. Estas são as premissas para finalizar o painel.
>
> 1\. Visual e navegação. Usar o grafite da referência que enviei, com cartões um pouco mais claros e azul nos destaques. O botão Clarear / Escurecer fica no topo de todas as telas e lembra a última escolha. Manter poucas áreas, tabelas legíveis no celular e uma informação por coluna.
>
> 2\. Resumo do caixa. Ao tocar em Entra ou Sai, abrir o detalhe na mesma tela, com origem ou favorecido, empresa, unidade, conta e centro de custo. Mostrar previsto, realizado e diferença lado a lado. O saldo final de um mês abre o mês seguinte. No consolidado, vincular as duas pontas das transferências internas para evitar dupla contagem.
>
> 3\. Período e filtros. Todas as áreas precisam de filtro de mês. Em Contas a receber e Contas a pagar, incluir também De / Até, aceitando um único dia ou um intervalo entre meses. Ao alternar entre as duas telas, manter o período, a empresa e a unidade. Os totais e os detalhes devem acompanhar a seleção.
>
> 4\. Contas a receber. Seguir o quadro de cobrança que enviei. O período abre dia a dia, com total no final e duas leituras na mesma tabela:
>
> * Pelo vencimento: valor dos títulos que venceram no período, quanto desses títulos já foi pago até a data de corte, saldo a receber e percentual em aberto.
> * Pelo pagamento: total que entrou, pago no dia, antecipado no próprio mês, antecipado de mês futuro, atrasado do próprio mês e atrasado de meses anteriores. Mostrar o total recebido em atraso e o indicador entrou ÷ venceu.
> * Abaixo, mostrar quanto foi recebido por faixa de atraso, quantos títulos compõem cada faixa e o que ainda vai vencer por data. O recebido em atraso já faz parte do total recebido. As baixas manuais aguardando conferência ficam identificadas.
>
> 5\. Contas a pagar. Usar tabela com uma linha por título. Empresa e unidade ficam nos filtros para a planilha ficar menor. No alto, mostrar vencido, a vencer, pago e falta pagar. Na tabela, trazer vencimento, favorecido, situação, previsto, pago, saldo, diferença, data do pagamento, centro de custo e natureza. Os vencidos aparecem primeiro. No filtro de datas, os títulos abertos entram pelo vencimento e os pagos pela liquidação. Tratar pagamentos parciais e estornos para o saldo continuar correto.
>
> 6\. Faturamento, DRE e fluxo de caixa. Quero ver o faturamento por negócio, unidade e vendedor, com margem, clientes novos, clientes financiados e faixa de prazo da venda. Separar Pix, cartão, boleto e demais formas. No cartão, mostrar quando o líquido entra na conta. A DRE gerencial mostra o resultado pela competência. O demonstrativo de fluxo de caixa mostra entradas e saídas pela liquidação, separadas em operação, investimento e financiamento. Incluir a TIR da operação, informando o capital considerado, as datas dos fluxos e o que ainda é projeção.
>
> 7\. Previsão, simulador e reservas. No celular, quero informar valor total, quantidade de pagamentos e primeiro vencimento. Posso escolher diário, semanal, quinzenal, mensal ou datas livres. Mostrar quanto sobra em cada vencimento, o menor saldo entre as parcelas e quando o caixa rompe o piso. Usar isso para avaliar a melhor data de pagamento, a necessidade de capital de giro e quanto dá para reservar. O prazo do compromisso é livre. Se ultrapassar a previsão disponível, mostrar todas as parcelas e indicar até onde a análise de caixa é confiável. Simular e confirmar o lançamento no contas a pagar são ações distintas. Guardar a previsão original para medir depois o quanto acertamos.
>
> 8\. Conciliação e Caixa Fábio. Permitir importar extrato por arquivo para todas as contas das empresas e para minhas contas pessoais, escolhendo titular, conta e mês. Começar com CSV. Sugerir vínculo por conta, data, valor e sentido da movimentação. Reimportar o arquivo não pode duplicar movimentos. Casos ambíguos ficam para conferência. No Meu caixa, deixar o botão Conciliar meu extrato e o demonstrativo mensal de entradas, gastos e sobra para eu avaliar com a Vanessa.
>
> 9\. Patrimônio e acompanhamentos. Patrimônio fica acessível pelo resumo, com filtro por titular e tipo de bem. Mostrar descrição, valor de compra, valor atual, dívida restante e líquido, com total pessoal, das empresas e geral. Em energia solar, acompanhar a geração da usina e o crédito que apareceu na fatura de cada unidade. Em óculos a entregar, deixar a tela preparada por loja e etapa, até a entrega ao cliente. Ainda vou definir a fonte dessa informação.
>
> Para colocar em operação: o protótipo usa valores demonstrativos. Falta ligar as fontes, salvar lançamentos e conciliações de forma permanente e definir os acessos ao caixa pessoal. A validação principal é conseguir sair de qualquer total e chegar aos lançamentos que explicam aquele valor.
>
> Referência visual do Financeiro

## Anexo B: mensagem para abrir a conversa neste projeto

> Leia `docs/PLANO_FINANCEIRO.md` inteiro. É o plano do módulo Financeiro pedido pelo Fábio em
> 22/12/2026, com as fontes já verificadas. Ainda não implemente nada: confira o plano contra o
> código atual, diga se algo mudou e proponha como começar a Etapa 1.
