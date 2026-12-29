# Plano: rastreio de cheques

> **Status em 23/12/2026: etapas 1, 2 e 4 prontas e no banco (`20261223000012` aplicada em 28/12);
> tela publicada em 28/12; falta testar com login real. A etapa 3 é uso (cadastrar os cheques em mãos); a 5 depende
> do contas a pagar.**
> O controle é feito no app. O Ciclone serve só para consulta e conferência; o app não grava
> nada lá.

## 1. Objetivo

Saber, a qualquer momento, onde está cada cheque recebido de cliente, para onde ele foi, quem
decidiu e quem entregou, com foto.

## 2. Decisões (23/12/2026)

| # | Assunto | Decisão |
|---|---|---|
| 1 | Quais cheques | Só os recebidos de clientes |
| 2 | Quem define o destino | Qualquer gestor; fica gravado quem decidiu |
| 3 | Destinos por cheque | Um só: um fornecedor ou uma conta |
| 4 | Compensação | Automática, 60 dias depois do vencimento |
| 5 | Cheques já em mãos | Serão cadastrados no início |

## 3. Fluxo

| Passo | Quem | Situação do cheque |
|---|---|---|
| 1. Cadastra com foto | Marcia | Aguardando destino |
| 2. Escolhe fornecedor ou conta | Gestor | Destino definido |
| 3. Confirma que entregou ou depositou | Marcia | Entregue ou Depositado |
| 4. Passam 60 dias do vencimento sem devolução | Automático | Compensado |
| Se voltar, a qualquer momento | Marcia ou gestor | Devolvido, volta para o gestor decidir |

**Campos do cadastro:** foto da frente (obrigatória) e do verso, cliente, emissor (nome e
CPF/CNPJ), banco, agência, conta, número, valor, vencimento, remetente (quem entregou) e
observação. O emissor vem preenchido com o cliente e pode ser trocado.

### Onde fica no app (23/12/2026)

- Item **Financeiro** no menu. O rastreio de cheques é a primeira aba; contas a pagar, caixa e as
  demais entram ali depois.
- Gestor vê tudo, como hoje. Perfil novo **Financeiro** (`financeiro`) vê só este módulo.
  Cobrador não vê o item.
- A Marcia usa o perfil Financeiro e, ao entrar, cai direto no módulo.
- Abrir o Financeiro não pode carregar a carteira de cobrança.
- Correções › Cheques continua onde está: trata do cliente que pagou em cheque, não do papel.

### Regra dos 60 dias

- Cheque que voltou e saiu de novo conta 60 dias da nova saída, se ela for depois do vencimento.
- Vale só para cheque **entregue ou depositado**. Sem destino confirmado, o cheque vencido não
  vira compensado: aparece como atrasado para decidir.
- O sistema não recebe aviso do banco. "Compensado" quer dizer "ninguém avisou que voltou em
  60 dias", e a tela deve dizer isso no ícone de informação.
- Quem souber da devolução precisa marcar. Isso continua possível depois dos 60 dias.
- A situação é calculada na leitura (vencimento + 60), sem rotina agendada.
- **Não muda o recebido:** nos números da cobrança, o cheque continua contando na data dele
  (item 139 do PROGRESSO). Os 60 dias valem só para o rastreio.

## 4. Banco

| Objeto | Papel |
|---|---|
| `cheques` | Dados do cheque. Correção de digitação fica registrada no histórico |
| `cheque_movimentos` | Linha do tempo, só INSERT: cadastrado, destino definido, entregue, depositado, devolvido, corrigido, cancelado; com autor, data e motivo |
| `cheque_destinos` | Fornecedores e contas para escolher. O gestor cadastra na hora de definir o destino |
| Bucket `cheques` | Fotos, **privado**, abertas por link temporário |

Regras:

1. A situação vem do último movimento. Nada é apagado; engano vira "cancelado", com motivo.
2. Toda escrita passa por função do banco, que confere o perfil e a ordem dos passos.
3. O mesmo cheque não entra duas vezes: número igual e mesma conta bancária ou, sem esses dados,
   mesmo cliente, valor e vencimento. Cancelado não conta.
4. Leitura só para os perfis gestor e financeiro. A foto mostra CPF e conta bancária.

## 5. Perfil da Marcia

Ela não tem usuário no app hoje.

- Criar o perfil `financeiro`, que vê só o módulo Financeiro. Gestor daria acesso a tudo; cobrador entraria nas
  listas de carteira, metas e distribuição.
- A tela dela abre direto em Financeiro › Cheques, sem carregar a carteira.
- `clientes` só é lida por gestor ou pelo cobrador do cliente. A busca de cliente precisa de uma
  função própria que devolva só nome, código e documento.
- **Antes de criar o login:** revisar o que um perfil novo consegue ler no banco.
- Um perfil novo mexe em `users_type_check`, `criar_usuario_com_login`, `UserType` e nos mapas
  de `src/config/profiles.ts`. Conferir todo lugar que trata "não é gestor" como cobrador.

## 6. Ligação com o Ciclone

- Baixa do cliente em cheque: forma 2. Em 23/12 havia 32 com data desde 30/11 (contando as
  futuras), e 29 traziam o número na observação.
- O app sugere o par por cliente, número, valor e data; uma pessoa confirma.
- O cadastro do cheque **não soma no recebido**: o Ciclone já conta.
- "Cheque voltou" já existe (`cheque_devolucoes`, por baixa). Com o vínculo feito, a devolução
  usa o mesmo registro, para as duas telas nunca discordarem.
- Sem vínculo, a devolução vale só no rastreio, e a tela avisa que a dívida do cliente não voltou.

Como ficou (migration `20261223000012`):

- Cada baixa liga a um cheque só, do mesmo cliente (`cheques.baixa_erp`). Cancelar o cheque solta
  a baixa.
- Aba **Falta cadastrar**: baixas em cheque do Ciclone sem cheque no app. Tocar abre o cadastro
  preenchido e já ligado; é o caminho da carga inicial. A baixa sai da lista 60 dias depois da data.
- "Cheque voltou" no Financeiro devolve a dívida, inclusive quando é a Marcia que marca. Em
  Correções › Cheques, marcar ou desfazer também move o rastreio.
- Reenviar um cheque que voltou **não** tira a dívida. Só o gestor tira, em "Compensou: tirar a
  dívida" ou "Não voltou".
- A dívida muda na próxima carga do Ciclone, como já era.

## 7. Etapas

1. **Banco:** revisar as leituras de um perfil novo; criar perfil, tabelas, funções e bucket.
2. **Cadastro e destino:** tela da Marcia, lista do Fábio, linha do tempo e fotos.
3. **Carga inicial:** cadastrar os cheques em mãos.
4. **Ciclone:** sugestão de vínculo e devolução única.
5. **Depois, com o Financeiro:** cheque entregue a fornecedor paga conta e não entra no banco.

**Pronto quando:** cada cheque em mãos aparece uma vez, com foto e situação; a soma da lista bate
com a contagem física; cobrador não lê cheque nem foto, nem pela API.

## 8. Em aberto

1. Quem recebe a notícia de devolução, do banco ou do fornecedor, e avisa a Marcia?
