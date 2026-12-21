# Plano: conector MCP da Cobrança (o ChatGPT do gestor consulta o app)

**Estado (21/12/2026):** só plano, nada construído. Segue a receita que já funcionou no
OPTISTOCK (`Inventario_App/PLANO_CONECTOR_MCP.md`: no ar desde 18/12, validado no ChatGPT).
Substitui o caminho de "ChatGPT pela API paga" do `PLANO_ASSISTENTE_GESTOR.md` (08/12).

---

## 1. A ideia em uma frase

O gestor conversa no **ChatGPT dele** (site), e o ChatGPT chama um endereço do nosso Supabase
(a Edge Function `mcp-cobranca`). Essa função roda **consultas prontas e só de leitura**, e
devolve os totais já calculados. A IA escolhe qual consulta usar pelas descrições em português.
Não tem custo de API: quem paga a IA é a assinatura do ChatGPT.

```
ChatGPT do gestor ──HTTPS + token OAuth──▶ Edge Function mcp-cobranca (Supabase)
                                             1. valida o token (Supabase Auth)
                                             2. confere users.type = 'manager'
                                             3. chama as RPCs que as telas já usam
                                                (com o token dele: RLS e guardas valem)
                                           ◀── totais + "de onde veio" + data
```

## 2. O que já está igual ao OPTISTOCK e o que muda

| | OPTISTOCK | Cobrança |
|---|---|---|
| Login | Supabase Auth | Supabase Auth também (`users.auth_user_id`) — serve |
| Quem pode | `profiles.role = 'gerente'` | `users.type = 'manager'` (via `app_current_user_type()`) |
| Chave de assinatura | era HS256 → girada para ECC P-256 | **girada em 21/12** (JWKS com ES256/P-256; HS256 como "Previous", não revogar) |
| Dados | gateway do ERP + banco | só o banco (as RPCs dos painéis já existem) |
| Edge Functions | já tinha | **nenhuma ainda** neste projeto: a `mcp-cobranca` é a primeira |
| CLI | 2.122.1 | 2.106.0 (subir para a 2.122.x, como lá, só se o OAuth local pedir) |

## 3. Privacidade (LGPD) — decisão do 08/12 mantida

Os dados vão para a OpenAI. Por isso, **primeira leva só com totais**: por cobrador, por loja,
por mês, por faixa de atraso. Nada de nome, CPF, telefone ou endereço de cliente.
Consulta de **um cliente específico** ("quanto o fulano deve?") fica para uma decisão à parte
do gestor/empresa, se um dia quiserem.

## 4. Primeira leva de consultas (proposta)

Todas reaproveitam RPCs que as telas já usam, para o número do ChatGPT ser o mesmo da tela.

| Consulta | Parâmetros | Fonte (RPC existente) | Tela de referência |
|---|---|---|---|
| `recebido_periodo` | de, até, cobrador? | `recebido_faixas_por_cobrador` / `recebido_loja_por_cobrador` | Recebido por origem e loja |
| `metas_do_mes` | mês, ano | `metas_cobranca_mes` | Metas |
| `inadimplencia` | de, até | `inadimplencia_periodo` / `inadimplencia_historico` | Inadimplência |
| `carteira_por_cobrador` | — | `carteira_por_cobrador` (Vencido × A vencer) | Resumo por Cobrador |
| `acordos_resumo` | de, até | contagem e valores de `acordos` (ativos, cumpridos, quebrados) | Acordos |
| `visitas_resumo` | de, até, cobrador? | `scheduled_visits` (agendadas, realizadas, atrasadas) | Acompanhamento de Visitas |
| `cheques` | — | `painel_cheques` | Cheque a compensar |

Regras de toda consulta: intervalo De:/Até: com limite (até ~1 ano); resposta curta e com totais
prontos (a IA repete, não soma); sempre dizer de onde veio e a data; saldo sempre separado em
**Vencido × A vencer** (regra do projeto, nunca um "em aberto" único).

## 5. Etapas

**Etapa 0 — já aprovada no OPTISTOCK.** Basta o gestor ter acesso a Plugins → + → "Adicionar
servidor MCP personalizado" no ChatGPT, no navegador. Se for a mesma conta do Fábio, já está provado.

**Etapa 1 — conector mínimo, local (~1 dia).** `supabase/functions/mcp-cobranca/` com o SDK
`npm:@modelcontextprotocol/server` (mesma versão do OPTISTOCK), uma consulta (`carteira_por_cobrador`),
`verify_jwt = false` e autorização no corpo (`getUser` + `type = 'manager'`). Teste local com o
MCP Inspector.

**Etapa 2 — login OAuth (~1 dia).** Tela `/oauth/autorizar` no app ("O ChatGPT quer consultar a
Cobrança. Permitir?"; só gestor aprova; sem sessão vai ao login e volta). No conector:
`oauth-protected-resource` e 401 com `WWW-Authenticate`. No painel de produção (o Erick faz):
- Authentication → OAuth Server: ligar, caminho `/oauth/autorizar`, registro dinâmico.
- Conferir Site URL / Redirect = endereço da Vercel.
- **JWT Keys: Migrate + Rotate para ECC P-256.** A HS256 fica como "Previous" e **nunca é
  revogada** (a anon key do app é um JWT HS256). Sem isso o ChatGPT dá 500 no token (`openid`).

**Etapa 3 — demais consultas (~1–2 dias)**, conferindo cada total contra a tela.

**Etapa 4 — ligar no ChatGPT e testar com o gestor.** Deploy da função (só com pedido explícito),
gestor cria o conector (nome "Cobrança", OAuth), faz login e faz perguntas com resposta conhecida.
Consulta nova depois: deploy + "Atualizar ferramentas" no ChatGPT + conversa nova.

## 6. Riscos

- OAuth do Supabase e conectores do ChatGPT são **beta**: mudança de um lado pode pedir ajuste.
- Girar a chave JWT mexe no login de todo o app: fazer fora do horário de uso e testar o login
  logo depois (no OPTISTOCK não deu problema, mantendo a HS256 como "Previous").
- A IA pode chamar várias consultas seguidas: limite de intervalo e respostas pequenas.
- Os números saem das mesmas RPCs das telas; se uma tela mudar a regra, o conector acompanha.

## Fontes
- Supabase, OAuth 2.1 Server: https://supabase.com/docs/guides/auth/oauth-server
- Supabase, MCP Authentication: https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication
- OPTISTOCK: `C:\Users\User\Documents\Inventario_App\PLANO_CONECTOR_MCP.md` e
  `supabase/functions/mcp-optistock/index.ts`

## Decisão 21/12: começar leve (custo do Supabase, plano Micro)

O conector só usa consultas que o banco já entrega prontas e pequenas, como a aba
Inadimplência. Nada que carregue a base inteira (Geral, Por cobrador, Por loja
fazem a conta no navegador sobre ~166 mil parcelas).

Feito (local, sem deploy): `supabase/functions/mcp-cobranca/`, com 2 consultas:

| Consulta | Funções do banco | Medido 21/12 (por chamada) |
|---|---|---|
| `inadimplencia` (período + anterior + foto de 12 meses) | `inadimplencia_periodo` ×2, `inadimplencia_historico` ×1 | ~0,8 s no banco, 3 linhas, 0 bloco do disco |
| `inadimplencia_mes_a_mes` (empresa, loja ou cobrador) | `inadimplencia_historico` ×1 | ~0,4 s, até ~30 linhas, 0 bloco do disco |

Testado: `deno check` OK; sem token, token falso e anon key → 401 com
`WWW-Authenticate`; metadados OAuth OK. Consultas medidas no banco com sessão de
gestor simulada em transação desfeita.

Totais do Resumo Geral (carteira Vencido × A vencer, recebido): **depois**, com
uma função nova no banco que devolve só os totais (como as de inadimplência),
nunca carregando a base na Edge Function.

21/12, mais tarde:
- OAuth Server ligado no painel pelo usuário (path `/oauth/autorizar`, apps
  dinâmicos ligados, site `projeto-cobranca.vercel.app`).
- Tela `src/components/auth/OAuthAutorizar.tsx`: o App a escolhe pelo endereço
  e monta só o login (sem `CollectionProvider`, sem carregar a carteira).
  `vercel.json` ganhou o rewrite desse caminho. Vista no localhost (aviso de
  endereço incompleto sem `authorization_id`).

Falta: push do front (a Vercel publica a tela), deploy da função (só com
pedido), adicionar o conector no ChatGPT e testar uma pergunta de ponta a ponta.

### Deploy (21/12, feito)

```bash
npx supabase functions deploy mcp-cobranca --project-ref rseiuknbwhmfjaiiywkj --use-api
```

- `--use-api`: sem ele o CLI empacota no Docker, que não enxerga `src/`.
- O CLI (2.106) troca as chaves do `deno.json` por **prefixo**: a chave
  `inadimplencia` virou `inadimplencia.tsHistorico`, e a chave `periodo`
  virou `periodo.ts.ts`. Regra: nenhuma chave pode ser começo de outra nem do
  caminho importado. O `index.ts` importa `inadimplenciaHistorico.ts` com
  extensão e `periodo` sem extensão (a chave completa).
- Conferido no ar: metadados OK, 401 com `WWW-Authenticate`, anon key
  recusada, descoberta OAuth do Supabase OK e `/oauth/autorizar` com 200 na
  Vercel.
