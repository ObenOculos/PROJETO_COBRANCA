# Plano — Assistente do Gestor

> Status: **plano aprovado e guardado para depois, nada implementado** (revisão 2, 2026-12-08).
> Para começar: criar a chave da API da OpenAI (11.1) e seguir a Etapa 1.
> Revisão 2: depois da conversa com o gestor, o assistente passa a **conversar
> sobre os números** (indicadores resumidos), com memória, tudo online no app,
> sem exportar planilha. Decisões em aberto na seção 11.
> Ao fechar uma etapa, registrar em `docs/PROGRESSO.md`.

---

## 1. Objetivo

Dar ao gestor um **botão flutuante "Assistente"**, disponível em qualquer tela e
que pode ser escondido na borda (seção 3.0), para:

1. **Conversar sobre a gestão da cobrança**: resumos, comparações entre meses,
   tendências, ideias. A IA recebe **indicadores prontos e resumidos** (totais
   por loja, cobrador e mês), calculados pelas mesmas funções das telas.
2. **Puxar listas prontas** (ex.: 20 maiores devedores), pelo catálogo. O app
   mostra a tabela, e esses dados **não passam pela IA**.
3. **Anotar o que ainda não existe**: a IA transforma o pedido num ponto de
   melhoria claro, salvo numa lista para o desenvolvedor.

Tudo **online, dentro do app**, sem exportar planilha.

O assistente **lembra**: as conversas ficam salvas e o gestor escreve um
contexto fixo ("O que o assistente deve saber": metas, orçamento, prioridades),
usado em toda conversa.

**Só o gestor usa** (perfil `manager`), e o desenvolvedor (decisão 11.2).

---

## 2. Princípios (não negociáveis)

| # | Regra | Por quê |
|---|---|---|
| P1 | **Os números vêm do app, não da IA.** Os indicadores são calculados pelas funções que as telas já usam (`src/filters/`, RPCs). A IA lê, compara e comenta. Ela não recalcula a partir de dados crus. | Número diferente do da tela destrói a confiança no app. As regras (vencido × a vencer, acordo ativo, pago na loja, perda no Caixa Geral, juros) só existem no código. |
| P2 | **A IA não recebe dados de cliente.** Recebe só totais (por loja, cobrador e mês), o texto do gestor, o contexto dele, o nome da tela e o catálogo. Nome, CPF, telefone e dívida individual nunca vão. | LGPD: a empresa de IA é um terceiro. Totais não são dado pessoal. |
| P3 | **A IA não executa ação.** Nada de atribuir, dar desconto, cancelar ou pagar. | Ações com dinheiro ficam nas telas, com as travas e o registro de quem fez. |
| P4 | **O app valida tudo, nos dois sentidos.** O que vai para a IA passa por uma lista fechada de campos permitidos. O que volta (consulta, filtro) é conferido contra o catálogo. | Um bug no front não pode vazar dado de cliente, e um erro da IA não pode virar tabela errada. |
| P5 | **Transparência.** Toda resposta com número mostra **"Números usados"**: quais indicadores, de que período, de que tela. | O gestor confere. Se a IA errar numa conta derivada (ex.: "subiu 12%"), o número base está ali. |
| P6 | **O histórico não se apaga.** Mudança de situação ou de contexto é um registro novo. | Padrão do projeto (skill `arquiteto-cobranca`). |

---

## 3. Fluxo

### 3.0 Botão flutuante (acesso em qualquer tela)

```
 Visível                    Escondido                Aberto
                                                ┌──────────────────┐
        ┌────┐                                  │ Assistente   – × │
        │ 💬 │<                            │<   │ ...chat...       │
        └────┘                       (aba fina │ [Meus pedidos]   │
 (canto inferior direito)            na borda)  │ [escreva aqui ]  │
                                                └──────────────────┘
```

- **💬** abre o painel do chat na lateral direita. No celular, ocupa a tela inteira.
- **`>`** desliza o botão para fora da tela. Fica só uma aba fina na borda com **`<`**,
  e clicar nela traz o botão de volta.
- A escolha (visível ou escondido) **fica salva por usuário**: continua igual ao
  trocar de tela, apertar F5 ou entrar no dia seguinte.
- **Sabe em que tela o gestor está**: o pedido "melhorar esta tela" já sai com o
  nome da tela e os filtros ativos.
- **Um modal por vez** (padrão do projeto): ao abrir a Ficha, um modal ou o "Ver
  na tela", o painel minimiza sozinho e a conversa continua onde parou ao reabrir.
- Não pode cobrir botões fixos (barra de ações, paginação). Posição com margem
  segura no desktop e no celular.
- Badge no botão quando um pedido do gestor muda de situação ("Feito").
- Abas dentro do painel: **Conversa · Meus pedidos · O que o assistente deve saber**.

### 3.1 Caminho A — conversa sobre os números

```
Gestor: "Como foi novembro? O que você sugere para dezembro?"
   ↓ app monta o pacote de indicadores (seção 4.2) — só totais
   ↓ Edge Function: texto + contexto do gestor + histórico + indicadores → IA
IA: "Novembro recebeu R$ X, 8% acima de outubro. A loja Centro
     concentrou metade do vencido novo... Sugestões: ..."
   [Números usados ▾]  (lista dos indicadores e de onde vieram)
```

- Resumos, comparações, tendências, ideias e perguntas de volta para entender melhor.
- Se a pergunta precisa de um número que **não está no pacote**, a IA diz que não
  tem e oferece anotar como melhoria (Caminho C). Ela não estima nem inventa.

### 3.2 Caminho B — lista pronta do catálogo

```
Gestor: "masiorrs devedores da loja centro"
   ↓ IA interpreta → { consulta: "maiores_devedores", filtros: { loja: "Centro", limite: 20 } }
   ↓ app valida contra o catálogo
   ↓ app roda a MESMA função da tela (dados já carregados)
"Mostrando: Maiores devedores · loja Centro · 20"
[Tabela]   [Ver na tela]
```

- A tabela é montada pelo app. Nomes e valores de clientes **não vão para a IA**.
- **Ver na tela** abre a tela de origem com os mesmos filtros.
- Se faltar um filtro essencial, a IA pergunta com opções para clicar.

### 3.3 Caminho C — não existe → modal "Anotar melhoria"

```
┌─ Ainda não tenho essa resposta pronta ─────────────┐
│ Você perguntou:                                    │
│ "quem pagou na loja e não foi conferido"           │
│                                                    │
│ Entendi assim:                                     │
│ Lista de pagamentos feitos na loja que ainda não   │
│ passaram pela Conferência, separados por loja.     │
│                                       [Corrigir]   │
│                                                    │
│ Para ficar completo:                               │
│ Separar por:  (•) loja onde pagou  ( ) loja do     │
│               cliente                              │
│ Período:      (•) mês atual  ( ) escolher          │
│                                                    │
│ Enquanto isso, o mais parecido que já existe:      │
│ → Conferência de recebimentos  [Abrir]             │
│                                                    │
│              [Cancelar]  [Salvar como melhoria]    │
└────────────────────────────────────────────────────┘
```

1. A IA reescreve o pedido ("Entendi assim") e o gestor confirma ou corrige.
2. No máximo 2 perguntas, **com opções para clicar** (gestor leigo).
3. Se houver algo parecido, a IA oferece como solução provisória.
4. **Salvar** cria o *Ponto de melhoria nº N*, avisa o desenvolvedor no sino e
   aparece em "Meus pedidos".

Categorias: indicador novo · lista nova · melhoria de tela · dado que o app não
tem (ex.: contas a pagar) · dúvida de uso · outro.

### 3.4 Caminho D — fora do escopo

Pedido de ação ("dá 10% de desconto pro cliente X"): o assistente explica em uma
frase e aponta a tela certa. Não vira melhoria, a menos que o gestor peça.

### 3.5 Ciclo de vida do ponto de melhoria

```
Recebido → Em análise → Feito  (vira indicador, lista do catálogo ou mudança de tela)
                      ↘ Não será feito (com motivo, visível ao gestor)
```

---

## 4. Arquitetura

```
┌─────────────── Front (React) ───────────────┐
│ Botão flutuante "Assistente" (só manager)   │
│  ├─ Conversa (abre/minimiza/esconde)        │
│  ├─ Meus pedidos                            │
│  ├─ O que o assistente deve saber           │
│  └─ Modal "Anotar melhoria"                 │
│ Aba "Melhorias" (só desenvolvedor)          │
│                                             │
│ src/filters/indicadoresAssistente.ts ← monta o pacote (só totais)
│ src/config/assistenteCatalogo.ts     ← listas prontas (fonte única)
└──────────────┬──────────────────────────────┘
               │ texto + tela + pacote de indicadores + catálogo
               │ (nenhum dado de cliente)
┌──────────────▼──────────────────────────────┐
│ Edge Function `assistente-gestor` (Supabase)│
│  - confere o JWT e o perfil (só manager)    │
│  - valida o pacote contra o esquema fechado │
│  - mascara CPF/telefone no texto            │
│  - junta contexto do gestor + histórico     │
│  - chama a IA com saída JSON estruturada    │
│  - grava a troca em assistente_mensagens    │
│  - limite diário de chamadas                │
│  - chave da IA em Supabase Secrets          │
└──────────────┬──────────────────────────────┘
               ▼
            API da IA (decisão 11.1)
```

### 4.1 Por que o pacote é montado no front

Os cálculos do gestor já rodam no navegador sobre os dados carregados no
`CollectionContext` (`resumoEmpresa`, `resumoPorLoja`, `inadimplenciaDe`...) ou
em RPCs que as telas já chamam. Montar o pacote ali **reusa a mesma conta** (P1)
e não gera carga extra no Supabase.

A Edge Function **não confia** no front: valida o pacote contra um esquema
fechado (só números, datas e nomes de loja e cobrador, nos campos previstos).
Campo desconhecido é descartado. Isso impede que um bug mande dado de cliente (P4).

### 4.2 Pacote de indicadores (`src/filters/indicadoresAssistente.ts`)

Só totais. Primeira versão:

| Bloco | Recorte | Vem de |
|---|---|---|
| Recebido (com juros, por forma) | mês × loja, últimos 12 meses | Relatório do Caixa / `resumoEmpresa` |
| Saldo: vencido × a vencer | hoje × loja e × cobrador | `collectionsBalanceSplit` |
| Contas a receber | mês × loja | `contas_receber_periodo` |
| Inadimplência oficial (12 meses) | hoje e mês a mês × loja | `inadimplenciaDe`, `inadimplencia_historico` |
| Atraso por idade | hoje × faixa | `atrasoPorIdade` |
| Atrasou × Recuperou | mês × cobrador | `metas_cobranca_mes` |
| Metas e ritmo | mês × cobrador | `ritmoMeta`, metas |
| Atendimentos e acionados | mês × cobrador | `atendimentos_periodo`, `clientes_acionados_periodo` |
| Acordos feitos/quebrados, descontos | mês × cobrador | Resumo, Descontos |
| Clientes sem cobrador, a conferir, pendências do gestor | contagens de hoje | Distribuição, Conferência, sino |

Regras:
- Cada bloco tem **rótulo, período e tela de origem** (alimenta "Números usados", P5).
- Montar **só os blocos que a pergunta precisa** quando der (menos custo). Na
  primeira versão pode ir o pacote inteiro, desde que caiba no limite de tamanho.
- Nomes de cobradores são de funcionários, não de clientes. Entram para permitir
  "como está a equipe". Se a empresa preferir, troca por "Cobrador 1, 2..."
  (decisão 11.5).

### 4.3 Memória

| O quê | Como |
|---|---|
| Conversa atual | As últimas ~20 mensagens vão junto a cada pergunta. |
| Conversas anteriores | Ao encerrar uma conversa, a IA grava um resumo de 3 a 5 linhas. As próximas recebem os últimos ~10 resumos. |
| "O que o assistente deve saber" | Texto livre do gestor (metas, orçamento, prioridades). Vai em toda conversa. Cada alteração é uma versão nova (P6). |

A memória do ChatGPT pessoal do gestor **não** é importada automaticamente. Ele
pode colar o que for útil no campo de contexto.

### 4.4 Catálogo de listas (`src/config/assistenteCatalogo.ts`)

Fonte única, seguindo a convenção de `src/config/`:

```ts
interface ConsultaCatalogo {
  id: string;                 // "maiores_devedores"
  nome: string;               // "Maiores devedores"
  descricao: string;          // enviada à IA: o que responde
  exemplos: string[];         // frases típicas do gestor
  filtros: FiltroPermitido[]; // loja, cobrador, periodo, limite, faixaAtraso...
  telaOrigem: string;         // para o botão "Ver na tela"
  executar: (filtros, dados) => ResultadoTabela; // a MESMA função da tela
}
```

`executar` **chama** a função da tela e não reescreve a conta. Se a tela calcula
dentro do componente, primeiro mover a conta para `src/filters/`.

### 4.5 Contrato da IA (saída JSON)

```jsonc
// Caminho A
{ "tipo": "conversa", "mensagem": "Novembro recebeu...",
  "indicadores_usados": ["recebido_mes_loja", "inadimplencia_oficial"] }

// Caminho B
{ "tipo": "consulta", "consulta": "maiores_devedores",
  "filtros": { "loja": "Centro", "limite": 20 }, "mensagem": "Os 20 maiores devedores da loja Centro:" }

// Falta filtro essencial
{ "tipo": "esclarecer", "pergunta": "De qual período?",
  "opcoes": ["Este mês", "Mês passado", "Escolher datas"] }

// Caminho C
{ "tipo": "melhoria",
  "categoria": "indicador_novo | lista_nova | melhoria_tela | dado_inexistente | duvida_uso | outro",
  "titulo": "Pagos na loja sem conferência, por loja",
  "interpretacao": "Lista de pagamentos feitos na loja que...",
  "perguntas": [{ "texto": "Separar por", "opcoes": ["loja onde pagou", "loja do cliente"] }],
  "parecida": "conferencia_recebimentos" }

// Caminho D
{ "tipo": "fora_escopo", "mensagem": "Desconto se dá na Ficha do cliente...", "tela": "ficha" }
```

O app confere: `consulta` existe, filtros e valores são válidos, e
`indicadores_usados` existem no pacote. Se algo falhar, a resposta vira `melhoria`.

### 4.6 Banco (migration nova)

| Tabela | Conteúdo | Observação |
|---|---|---|
| `assistente_conversas` | id, user_id, iniciada_em, encerrada_em, resumo | O resumo é gravado ao encerrar (memória). |
| `assistente_mensagens` | id, conversa_id, papel (gestor/assistente), tela, texto (mascarado), resposta_json, indicadores_usados, tokens, created_at | Só insert. Auditoria e medição de custo. Não grava o pacote inteiro, só a lista do que foi usado. |
| `assistente_contexto` | id, user_id, texto, created_at | Uma versão por alteração. A atual é a mais recente. |
| `melhorias_app` | id, numero, criado_por, conversa_id, tela, texto_original, interpretacao, categoria, titulo, respostas_json, parecida, created_at | Imutável depois de criada. |
| `melhorias_app_eventos` | id, melhoria_id, situacao (recebido/em_analise/feito/nao_sera_feito), comentario, autor_id, created_at | A situação atual é o último evento. |

- RLS explícita `TO authenticated`: o gestor lê o que é dele, o desenvolvedor lê as melhorias.
- RPCs `SECURITY DEFINER` com guard `IS DISTINCT FROM 'manager'` e `search_path`.
  `npm run check:db` depois do `db push`.
- Aviso no sino via `src/config/notificationRules.ts` (melhoria nova → desenvolvedor;
  mudança de situação → gestor).

---

## 5. Etapas

### Etapa 1 — Assistente que conversa e anota

**Entrega**
- Migration: 5 tabelas + RPCs + RLS.
- Edge Function `assistente-gestor` (primeira do projeto: `supabase/functions/`).
- `indicadoresAssistente.ts` com o pacote da seção 4.2 + esquema de validação.
- Botão flutuante com `>`/`<` (3.0), Conversa com "Números usados", Meus pedidos,
  "O que o assistente deve saber", modal "Anotar melhoria".
- Memória (4.3).
- Aba "Melhorias" do desenvolvedor: lista, filtro por situação, mudar situação
  com comentário, **Copiar como tarefa**.
- Catálogo de listas ainda vazio: pedido de lista cai no Caminho C.

**Pronto quando**
- [ ] O botão aparece em todas as telas do gestor, esconde com `>` e volta com `<`,
      e a escolha continua depois de F5 e de um novo login.
- [ ] O painel minimiza ao abrir a Ficha ou um modal, e a conversa continua ao reabrir.
- [ ] No celular, o botão não cobre nenhum botão fixo da tela.
- [ ] "Quanto recebemos em novembro na loja X?" dá o **mesmo valor** da tela de
      origem, e "Números usados" aponta para ela. Conferir cada bloco do pacote.
- [ ] Pergunta sobre um número fora do pacote → a IA diz que não tem e oferece anotar.
- [ ] Contexto salvo ("meta do ano é X") é usado numa conversa nova no dia seguinte.
- [ ] O gestor anota uma melhoria e o desenvolvedor recebe no sino, copia como
      tarefa e marca "Feito". O gestor vê a mudança.
- [ ] Pacote com um campo estranho (teste com nome de cliente) é barrado pela Edge Function.
- [ ] CPF digitado no chat chega mascarado na tabela e na IA.
- [ ] Um cobrador logado não vê o botão e a Edge Function recusa a chamada.
- [ ] `check:db` ok.

### Etapa 2 — Listas prontas (catálogo)

**Entrega**
- `assistenteCatalogo.ts` com as **8 a 10 listas escolhidas pelo gestor** (seção 6).
- Executor + tabela + "Ver na tela".
- Validação do retorno da IA (P4).

**Pronto quando**
- [ ] Para cada lista, o total do assistente é **igual** ao da tela de origem com
      os mesmos filtros.
- [ ] Lista ou filtro inventado pela IA cai no Caminho C, sem erro na tela.
- [ ] Nenhum dado da tabela aparece em `assistente_mensagens` nem na chamada à IA.

### Etapa 3 — Módulo financeiro (contas a pagar, DRE, orçamento)

Pré-requisito: confirmar no Ciclone onde ficam os títulos a pagar (decisão 11.3).

**Onde (recomendação, decisão 11.8): neste app e neste Supabase, como módulo isolado.**
- Schema próprio `financeiro` no mesmo banco, com RLS e grants só para o gestor.
  Cobrador não lê nem por engano.
- Tela "Financeiro" carregada só quando o gestor abre. **Fora do `CollectionContext`**,
  para não pesar na carga dos cobradores.
- Gravar **por mês e por categoria** (centro de custo, tipo de despesa), não nota
  a nota, enquanto não houver necessidade de detalhe. É pouco volume no plano Micro.
- Fonte: os scripts de `scripts/focco/dre/` ganham a opção de gravar também no
  Supabase. O Excel do Power BI continua igual.
- Projeto separado só se outras pessoas (equipe do financeiro) precisarem usar
  sem ver a cobrança, ou se o módulo virar um sistema próprio.

- Puxar os dados para o Supabase, como já se faz com o Ciclone e a SSÓtica
  (`scripts/`, Task Scheduler).
- Novos blocos no pacote de indicadores: contas a pagar por mês e categoria,
  fluxo de caixa (a receber × a pagar) e DRE resumida.
- A IA passa a cruzar cobrança × financeiro na conversa.
- É **um módulo novo**, com plano próprio quando a fonte estiver definida.

### Etapa 4 (opcional) — Conector para o ChatGPT do gestor

Se ele quiser usar o próprio ChatGPT (com a memória que já tem): um conector
online que expõe **os mesmos indicadores resumidos**, só leitura, com chave de
acesso. Exige conta empresarial do ChatGPT (dados não usados para treino) e
decisão própria. Só depois da Etapa 1 estar em uso.

### Contínuo — o catálogo e o pacote crescem pelos pedidos

Ao marcar uma melhoria como "Feito", o desenvolvedor indica o indicador ou a
lista nova que a atende. Na próxima vez, a mesma pergunta é respondida sozinha.

---

## 6. Catálogo de listas candidato (o gestor escolhe 8 a 10 para a Etapa 2)

✅ conta já existe numa tela · 🟡 conta existe, falta montar a lista

| # | Lista | Exemplo | Filtros | Vem de |
|---|---|---|---|---|
| 1 | Maiores devedores | "20 maiores devedores da loja X" | loja, cobrador, atraso, limite | ✅ `MaioresDevedores` |
| 2 | Quem deve na loja | "Quem deve na loja X?" | loja | ✅ `QuemDeveLoja` |
| 3 | Clientes sem cobrador | "Quem está sem cobrador?" | loja, situação | ✅ Distribuição |
| 4 | Carteira do cobrador | "Carteira de Fulano" | cobrador | ✅ `carteira_por_cobrador` |
| 5 | Mais chance de pagar | "Quem tem mais chance de pagar?" | loja, cobrador | 🟡 `chanceRecuperacao` |
| 6 | Cheques vencidos | "Cheques vencidos" | loja | ✅ `painel_cheques` |
| 7 | Recebimentos do período | "Recebimentos de ontem" | período, cobrador, loja, forma | ✅ Relatório do Caixa |
| 8 | A conferir | "O que falta conferir?" | período | ✅ `conferencia_recebimentos` |
| 9 | Descontos dados | "Descontos do mês" | período, cobrador | ✅ Correções › Descontos |
| 10 | Visitas atrasadas | "Visitas atrasadas da equipe" | cobrador | ✅ `isVisitOverdue` |
| 11 | Clientes acionados | "Clientes acionados na semana" | período, cobrador | ✅ `clientes_acionados_periodo` |
| 12 | Acordos quebrados | "Acordos quebrados no mês" | período, cobrador | 🟡 acordos quebrados |
| 13 | Minhas pendências | "O que está esperando por mim?" | — | ✅ pedidos, correções, reincidentes, vendas canceladas |
| 14 | App × Sistema da loja | "Diferenças com o sistema da loja" | loja | ✅ `divergencias_pagamento` |

Os totais (inadimplência, recebido no mês, atrasou × recuperou, metas) já não
estão nesta lista: passam a ser respondidos na **conversa** (pacote de
indicadores, seção 4.2).

---

## 7. Riscos e mitigação

| Risco | Mitigação |
|---|---|
| A IA erra numa conta derivada ("subiu 12%") | "Números usados" com os valores base (P5). Variações e percentuais principais já vão calculados no pacote. |
| A IA "completa" com número que não tem | Instrução fixa: sem o número no pacote, dizer que não tem e oferecer anotar. Teste no "Pronto quando". |
| Vazamento de dado de cliente por bug no front | Esquema fechado validado na Edge Function (4.1). |
| O gestor digita dado de cliente | Máscara de CPF e telefone + aviso discreto no campo. Nome não dá para mascarar com segurança, por isso o aviso. |
| A IA escolhe a lista errada | "Mostrando: ..." acima da tabela + "Ver na tela". |
| Custo descontrolado | Limite diário + tokens gravados + só os blocos necessários do pacote. |
| Lista de melhorias vira lixo | Perguntas de esclarecimento + "Não será feito" com motivo. |
| A IA fora do ar | "Assistente indisponível". As telas funcionam normalmente; nada depende dela. |
| Expectativa de "IA que sabe tudo" | O assistente diz claramente o que não tem e anota. A resposta ao gestor sempre deixa isso explícito. |

---

## 8. Custo estimado

A conversa com indicadores envia mais texto que a versão "só anota" (o pacote
tem alguns milhares de números). Com um modelo de custo médio e um gestor usando,
a ordem de grandeza continua baixa (**centavos a poucos reais por dia**). O valor
real sai dos tokens gravados em `assistente_mensagens` no primeiro mês. O limite
diário (11.4) impede surpresa.

---

## 9. Fora do escopo

- Executar ações (pagamento, desconto, atribuição, cancelamento).
- SQL livre gerado pela IA ou acesso direto da IA ao banco.
- Enviar dados de cliente à IA.
- Exportar planilha para levar a outro chat (decisão do usuário: tudo pelo app).
- Acesso de cobradores.
- Sugestão automática de melhoria de tela pela IA (ela não vê o código nem as
  decisões; a melhoria vem do gestor e é analisada pelo desenvolvedor).

---

## 10. Contexto da decisão (conversa de 08/12)

- O gestor quer que a IA "visualize, traga ideias, converse e puxe algo de forma
  resumida", com memória de gestão. A ideia inicial dele era usar o próprio
  ChatGPT com acesso às bases.
- Escolha: **tudo online no app**, sem exportar planilha. A IA recebe indicadores
  resumidos, nunca dados de cliente. Ela não acessa o banco diretamente.
- Contas a pagar e DRE não estão no app → Etapa 3, depois de saber a fonte.
- O ChatGPT do gestor fica como opção futura (Etapa 4).

---

## 11. Decisões em aberto

| # | Decisão | Recomendação |
|---|---|---|
| 11.1 | ~~Qual IA?~~ **Decidido 08/12: ChatGPT (API da OpenAI).** | Chave da API (não é a assinatura do ChatGPT; é cobrada à parte em platform.openai.com) guardada em Supabase Secrets. Para conversar sobre números, usar um modelo de nível médio, não o mais barato. |
| 11.2 | Como identificar o desenvolvedor? | Uma configuração em `configuracao_sistema` com o id do usuário desenvolvedor (sem perfil novo nem mudança em `UserType`). |
| 11.3 | Onde estão contas a pagar e DRE? **Resposta 08/12:** hoje em Excel. A DRE da Focco já sai do Ciclone (PostgreSQL) por `scripts/focco/dre/` (tarefa `BI_DRE_Diario`, 22h), que grava Excel para o Power BI. A SQL lê despesas por nota fiscal (`fn_cpnotafiscaldespesa`: fornecedor, centro de custo, tipo de despesa). **Falta confirmar** onde ficam os títulos a pagar com vencimento no Ciclone. | Mesmo script passa a gravar também no Supabase (o Excel do Power BI continua). Ver Etapa 3. |
| 11.8 | ~~Módulo financeiro: projeto novo ou este app?~~ **Decidido 08/12: este app e este Supabase, como módulo isolado** (Etapa 3). | — |
| 11.4 | Limite diário de mensagens | 100 por dia para o gestor (ajustável). |
| 11.5 | Nome dos cobradores vai para a IA? | Sim (são funcionários, e é o que permite falar da equipe). Alternativa: apelidos "Cobrador 1, 2...". |
| 11.6 | Item "Assistente" no menu além do botão? | Não. Só o botão. |
| 11.7 | Quais listas entram na Etapa 2? **08/12: o gestor ainda não sabe.** | Começar com 1, 3, 7, 8, 10, 12, 13 e 14 da seção 6. Os pedidos anotados na Etapa 1 mostram o que falta. |

---

## 12. Checklist de implantação (cada etapa)

1. Migration → o usuário roda `db push` → `npm run check:db`.
2. Edge Function: `npx supabase functions deploy assistente-gestor` + secret da chave.
3. Front: `npx tsc -b`, lint sem aumentar a contagem, teste na tela.
4. Commit na `master`; push só com liberação (a Vercel publica).
5. Atualizar `docs/PROGRESSO.md`.
