# Plano: rastreio de cheques

> **Status em 23/12/2026: decisões tomadas, nada implementado.**
> O controle é feito no app. O Ciclone serve só para consulta e conferência; o app não grava
> nada lá.

## 1. Objetivo

Saber, a qualquer momento, onde está cada cheque recebido de cliente, para onde ele foi, quem
decidiu e quem entregou, com foto.

## 2. Decisões (23/12/2026)

| # | Assunto | Decisão |
|---|---|---|
| 1 | Quais cheques | Só os recebidos de clientes |
| 2 | Quem define o destino | O Fábio, com um substituto (**falta o nome**) |
| 3 | Destinos por cheque | Um só: um fornecedor ou uma conta |
| 4 | Compensação | Automática, 60 dias depois do vencimento |
| 5 | Cheques já em mãos | Serão cadastrados no início |

## 3. Fluxo

| Passo | Quem | Situação do cheque |
|---|---|---|
| 1. Cadastra com foto | Marcia | Aguardando destino |
| 2. Escolhe fornecedor ou conta | Fábio ou substituto | Destino definido |
| 3. Confirma que entregou ou depositou | Marcia | Entregue ou Depositado |
| 4. Passam 60 dias do vencimento sem devolução | Automático | Compensado |
| Se voltar, a qualquer momento | Marcia ou gestor | Devolvido, volta para o Fábio decidir |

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
| `cheque_destinos_fornecedor`, `cheque_destinos_conta` | Listas para escolher, copiadas do Ciclone (`pg_fornecedor`, `ct_contacaixabanco`) |
| `cheque_permissoes` | Quem define destino (Fábio e substituto) |
| Bucket `cheques` | Fotos, **privado**, abertas por link temporário |

Regras:

1. A situação vem do último movimento. Nada é apagado; engano vira "cancelado", com motivo.
2. Toda escrita passa por função do banco, que confere o perfil e a ordem dos passos.
3. Mesmo banco, agência, conta e número não entra duas vezes.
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

## 7. Etapas

1. **Banco:** revisar as leituras de um perfil novo; criar perfil, tabelas, funções e bucket.
2. **Cadastro e destino:** tela da Marcia, lista do Fábio, linha do tempo e fotos.
3. **Carga inicial:** cadastrar os cheques em mãos.
4. **Ciclone:** sugestão de vínculo e devolução única.
5. **Depois, com o Financeiro:** cheque entregue a fornecedor paga conta e não entra no banco.

**Pronto quando:** cada cheque em mãos aparece uma vez, com foto e situação; a soma da lista bate
com a contagem física; cobrador não lê cheque nem foto, nem pela API.

## 8. Em aberto

1. Quem é o substituto do Fábio?
2. Quem recebe a notícia de devolução, do banco ou do fornecedor, e avisa a Marcia?
