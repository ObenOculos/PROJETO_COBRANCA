#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Sincroniza o financeiro (contas a receber) do ERP Ciclone para a Loja
"FOCCO BRASIL" no Sistema de Cobranca (tabela BANCO_DADOS, Supabase do
projeto Cobradores).

Fonte: fn_crtitulo (uma linha por parcela de titulo), empresas 1 e 2 do
Ciclone (mesma filial "FOCCO BRASIL" nas duas). Cliente: pg_view_relacionaclnforfun.

IMPORTANTE sobre fncrt_situacao: nao e um status de pagamento confiavel.
Verificado em produção (2026-11-01): titulos com saldo=0 majoritariamente
continuam com situacao='A'. Por isso o status de pagamento vem do SALDO
(fncrt_valor - fncrt_saldo), nao da situacao. A situacao decide so dois
casos: 'C' (cancelado) e 'F' (2026-11-06: titulo de ORIGEM de uma fatura =
agrupamento do Ciclone -- fn_crfatura/fn_crfaturatitulo/
fn_crfaturatitulogerado; por isso nao tem baixa) -> status "agrupado".

Recebido = so dinheiro (2026-11-06): o principal encerrado (valor - saldo) e
dividido pela forma de pagamento das baixas ATIVAS do titulo. Forma
RENEGOCIACAO (acordo do financeiro, gera titulos novos) e DESCONTO nao sao
recebimento -- vao para `desconto`; titulo encerrado so por renegociacao vira
status "renegociado". Ver FORMA_RENEGOCIACAO/FORMA_DESCONTO abaixo.
Baixa "dinheiro" na conta CAIXA GERAL (2026-11-30) e conta de acerto, nao
dinheiro: as classificadas como perda/renegociado em
ciclone_baixas_classificadas seguem a mesma regra. Ver CONTA_CAIXA_GERAL.
Acordo refeito na outra empresa (2026-12-04) e reconhecido sozinho -- ver
QUERY_RENEGOCIADO_OUTRA_EMPRESA. Forma PERCAS / PREJUIZO (99, 2026-12-18) e
perda, nao dinheiro -- ver FORMA_PERDA.

Pagamento do app nunca regride (2026-11-18, caso real cliente Ciclone
100116): o cobrador pode registrar um pagamento no app antes do Ciclone ter a
baixa lancada (PIX caiu, ninguem lancou no ERP ainda). Sem cuidado, a rodada
seguinte deste script veria saldo aberto no Ciclone e desfaria o pagamento do
app -- o titulo voltaria a aparecer pro cobrador cobrar de novo, sem aviso.
Ver `proteger_e_filtrar_alteradas`: uma rodada normal (status em_atraso/
pendente/recebido) nunca BAIXA valor_recebido do que ja esta gravado; so
cancelamento/agrupamento/renegociacao (decisao explicita do ERP) tem
prioridade sobre o que o app registrou.

Venda cancelada no app vale ate o ERP confirmar (item 89, 2026-11-24): o
gestor cancela no app; se o Ciclone ainda mostra o titulo aberto, esta rodada
nao desfaz o status (antes a venda voltava a cobranca sem aviso). O que o
ERP mostra para essas parcelas vai para `registrar_conferencia_cancelamento`
-- o painel de divergencias do gestor le dali. Ver `segurar_canceladas_no_app`.

Idempotencia: id_parcela nao existe no Ciclone e BANCO_DADOS.id_parcela e
bigint sem identity, entao cada fncrt_uuid precisa de um id_parcela estavel
entre rodadas. Isso mora na tabela auxiliar `ciclone_titulo_map`
(migration 20261101000001) -- 1a vez que o sync ve o titulo, grava e ganha
um id; da em diante reusa sempre o mesmo id_parcela (upsert, nunca insert
duplicado).

Uso:
    python sync_financeiro.py --dry-run             # so mostra o resumo, nao grava nada
    python sync_financeiro.py --dry-run --limit 50
    python sync_financeiro.py --limit 50             # grava so 50 titulos (teste real)
    python sync_financeiro.py                        # sincronizacao completa
"""
import argparse
import json
import logging
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
import time
from urllib.request import Request, urlopen
from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Optional

import psycopg2
import psycopg2.extras
from dotenv import dotenv_values

AQUI = Path(__file__).resolve().parent
REPO = AQUI.parent.parent

# Tudo no .env do repositório (fora do git): ERP_* (Ciclone) e
# VITE_SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY. Até 2026-11-12 o script morava
# em Projetos_Dev/Ciclone/Esquema_SQL/sync_cobranca e lia o ERP_* do .env do
# app consulta_pedidos.
CICLONE_ENV_PATH = REPO / ".env"
COBRANCA_ENV_PATH = REPO / ".env"

NOME_DA_LOJA = "Focco Brasil"
EMPRESAS = (1, 2)
LOTE = 500
# Lotes de leitura por filtro "in.(...)" na URL (GET) precisam ser menores que
# os de escrita (corpo do POST): 500 UUIDs/documentos no querystring passam
# de 18 mil caracteres, perto do limite de URL de alguns proxies/CDNs.
LOTE_CONSULTA = 100

LOGS_DIR = AQUI / "saida"
LOGS_DIR.mkdir(parents=True, exist_ok=True)

logger = logging.getLogger("sync_financeiro")


def configurar_log() -> None:
    logger.setLevel(logging.INFO)
    fmt = logging.Formatter("%(asctime)s - %(levelname)s - %(message)s", "%Y-%m-%d %H:%M:%S")

    arquivo = logging.FileHandler(
        LOGS_DIR / f"sync_{date.today().isoformat()}.log", encoding="utf-8"
    )
    arquivo.setFormatter(fmt)
    logger.addHandler(arquivo)

    console = logging.StreamHandler()
    console.setFormatter(fmt)
    logger.addHandler(console)


# ---------------------------------------------------------------------------
# Conexoes
# ---------------------------------------------------------------------------

def conectar_ciclone():
    env = dotenv_values(CICLONE_ENV_PATH)
    if not env.get("ERP_HOST") or not env.get("ERP_USER") or not env.get("ERP_PASSWORD"):
        sys.exit(f"ERRO: ERP_HOST/ERP_USER/ERP_PASSWORD nao encontrados em {CICLONE_ENV_PATH}")
    return psycopg2.connect(
        host=env["ERP_HOST"],
        port=int(env.get("ERP_PORT", 5432)),
        dbname=env.get("ERP_DATABASE", "ciclone"),
        user=env["ERP_USER"],
        password=env["ERP_PASSWORD"],
        client_encoding=env.get("ERP_ENCODING", "WIN1252"),
        connect_timeout=int(env.get("ERP_TIMEOUT", 15)),
    )


class SupabaseRestClient:
    def __init__(self, url: str, key: str):
        self.base_url = url.rstrip("/") + "/rest/v1"
        self.key = key

    def request(self, method: str, table: str, params: dict | None = None,
                body: list[dict] | None = None, upsert: bool = False,
                return_representation: bool = False,
                ignorar_duplicados: bool = False) -> list[dict]:
        query = urlencode(params or {}, doseq=True)
        url = f"{self.base_url}/{quote(table, safe='')}"
        if query:
            url += f"?{query}"
        headers = {
            "apikey": self.key,
            "Authorization": f"Bearer {self.key}",
            "Content-Type": "application/json",
            # Historico de recebimentos: marca a alteracao como "ciclone"
            # (migration 20261207000004), nao como edicao manual.
            "X-Cobranca-Origem": "ciclone",
        }
        if upsert:
            retorno = "representation" if return_representation else "minimal"
            # ignore-duplicates: linha que ja existe fica como esta (nao e
            # regravada) e, com return=representation, nao volta na resposta.
            resolucao = "ignore-duplicates" if ignorar_duplicados else "merge-duplicates"
            headers["Prefer"] = f"resolution={resolucao},return={retorno}"
        request = Request(
            url,
            data=json.dumps(body).encode("utf-8") if body is not None else None,
            headers=headers,
            method=method,
        )
        try:
            with urlopen(request, timeout=60) as response:
                payload = response.read()
        except (HTTPError, URLError) as exc:
            detalhe = exc.read().decode("utf-8", errors="replace") if isinstance(exc, HTTPError) else str(exc)
            raise RuntimeError(f"Falha na API do Supabase ({table}): {detalhe}") from exc
        if not payload:
            return []
        return json.loads(payload)

    def rpc(self, funcao: str, args: dict | None = None):
        """POST /rest/v1/rpc/<funcao> (o `request` codifica a barra do nome)."""
        request = Request(
            f"{self.base_url}/rpc/{quote(funcao, safe='')}",
            data=json.dumps(args or {}).encode("utf-8"),
            headers={
                "apikey": self.key,
                "Authorization": f"Bearer {self.key}",
                "Content-Type": "application/json",
                "X-Cobranca-Origem": "ciclone",
            },
            method="POST",
        )
        try:
            with urlopen(request, timeout=120) as response:
                payload = response.read()
        except (HTTPError, URLError) as exc:
            detalhe = exc.read().decode("utf-8", errors="replace") if isinstance(exc, HTTPError) else str(exc)
            raise RuntimeError(f"Falha na API do Supabase (rpc {funcao}): {detalhe}") from exc
        return json.loads(payload) if payload else None


def conectar_cobranca() -> SupabaseRestClient:
    env = dotenv_values(COBRANCA_ENV_PATH)
    url = env.get("VITE_SUPABASE_URL")
    key = env.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        sys.exit(
            f"ERRO: VITE_SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY nao encontrados em {COBRANCA_ENV_PATH}"
        )
    return SupabaseRestClient(url, key)


# ---------------------------------------------------------------------------
# Extracao do Ciclone
# ---------------------------------------------------------------------------

# Formas de pagamento de baixa (fn_formapagamento) que NAO sao dinheiro
# entrando. Verificado em 2026-11-06:
#   100 = RENEGOCIACAO (tipo 'N'): a baixa encerra o titulo e gera titulos
#         novos ("RENEGOCIACAO A RECEBER", numero = fnbfp_numeronovodocumento)
#         -- o acordo feito pelo financeiro. Vira status "renegociado".
#    14 = DESCONTO: abatimento concedido, vai para a coluna `desconto`.
# Devolucao (9), taxa de antecipacao (13) e outras formas nao monetarias
# seguem contando como recebido por enquanto -- pendencia em docs/PROGRESSO.md.
FORMA_RENEGOCIACAO = 100
FORMA_DESCONTO = 14
# Conta CAIXA GERAL (2026-11-30): conta de acerto do Ciclone, o saldo nunca vai
# para banco. Baixa "dinheiro" nela pode ser perda, renegociacao lancada como
# dinheiro ou pagamento real em outra conta -- nao ha regra automatica, a
# decisao e por baixa na tabela ciclone_baixas_classificadas (migration
# 20261130000005): perda -> desconto; renegociado -> como a forma 100.
# Baixa nao classificada segue como recebido.
CONTA_CAIXA_GERAL = "110101000001"
# Codigos de cliente abaixo de 100000 sao contas internas (ver QUERY_TITULOS) e
# ficam fora da carga. Excecoes liberadas pelo gestor (2026-12-23, item 173 do
# PROGRESSO): {codigo: tipos de titulo que entram}. 1 = CONTAS A RECEBER. O 44
# leva tambem 16/121: o PIX dele entrou na outra empresa e a parcela original
# foi baixada no CAIXA GERAL (ver TIPOS_ENTRADA_AVULSA). Nao tirar um codigo
# daqui so porque quitou: o recebido dele sumiria do app.
CODIGOS_LIBERADOS = {7: (1,), 44: (1, 16, 121), 66: (1,), 73: (1,)}
LIBERADOS = [f"{cod}-{tipo}" for cod, tipos in CODIGOS_LIBERADOS.items() for tipo in tipos]
# Decisao do gestor (2026-12-23, item 168 do PROGRESSO): por enquanto NADA do
# CAIXA GERAL conta como recebido, nem a baixa classificada como "dinheiro".
# Vale como perda (saldo zera, sem dinheiro); renegociado segue renegociado.
# SUBSTITUIDA em 2026-12-28 (item 175): valer como perda fazia a inadimplencia
# subir (perda conta como NAO paga) mesmo quando o cliente tinha pago por outro
# caminho. Agora cada baixa tem a sua categoria em ciclone_baixas_classificadas:
#   dinheiro    -> o cliente pagou (outra conta, representante, folha): recebido
#   fora        -> nem pagamento nem calote (devolucao, venda cancelada, acerto
#                  entre empresas do grupo, sem explicacao): sai das contas
#   renegociado -> vale o acordo novo
#   perda       -> a empresa desistiu de cobrar: nao paga na inadimplencia
# Baixa nova sem categoria: "dinheiro" se houver o PIX gemeo na outra empresa,
# senao "fora" (com aviso no log) -- ver classificar_caixa_geral.
# IGNORAR_CAIXA_GERAL so vale enquanto a tabela nao tiver nenhuma baixa "fora"
# (migration 20261228000001 nao aplicada).
IGNORAR_CAIXA_GERAL = True
QUERY_BAIXAS_CAIXA_GERAL = """
SELECT DISTINCT b.pgemp_codigo, b.fncrb_numerobaixa
FROM fn_crbaixa b
JOIN fn_crbaixaformapagamento bfp
  ON bfp.pgemp_codigo = b.pgemp_codigo
 AND bfp.pgfll_codigo = b.pgfll_codigo
 AND bfp.fncrb_numerobaixa = b.fncrb_numerobaixa
WHERE b.fncrb_situacao = 'B'
  AND b.pgemp_codigo = ANY(%(empresas)s)
  AND bfp.ctplc_codigoexpandido = %(conta_caixa_geral)s
  -- Renegociacao, desconto e PERCAS ja nao sao dinheiro pela propria forma.
  AND bfp.fnfpt_codigo <> ALL(%(formas_sem_dinheiro)s)
"""
# Forma PERCAS / PREJUIZO (2026-12-18, item 63 / pergunta 7 ao financeiro):
# baixa de divida que a empresa deu como perdida (contas "PROVISAO PARA
# PERDAS" 330103000014 e "( - ) PERDIDAS" 110205000001; observacoes do tipo
# "autorizado pelo diretor baixa como prejuizo", "Correios perdeu
# mercadoria"). Ate aqui contava como recebido: 14 baixas ativas, R$ 44,7 mil,
# parte na carteira de cobradores. Agora vale como a perda do CAIXA GERAL:
# vai para `desconto` e `valor_perda` (etiqueta "Baixado como perda"; a
# inadimplencia conta como nao paga). Diferente do CAIXA GERAL, nao precisa
# de classificacao: toda baixa 99 e perda por padrao. A classificacao manual
# em ciclone_baixas_classificadas vale tambem aqui e manda mais:
# "renegociado" (perda usada como atalho de acordo refeito na outra empresa,
# como a baixa 1-7501 de 14/12) ou "dinheiro" (se um dia for dinheiro de
# verdade).
FORMA_PERDA = 99
# Acordo refeito na outra empresa (2026-12-04, item 116 do PROGRESSO): a
# Focco 01 nao gera mais titulos, e a StormSystem orientou o financeiro a
# (1) baixar o original na Focco 01 em DINHEIRO no CAIXA GERAL, (2) criar na
# Focco 02 um titulo-ponte com o mesmo valor e (3) renegociar o titulo-ponte
# com a forma 100. O passo 1 caia como recebido. Reconhecido aqui pela
# estrutura, nao pela observacao/nome digitados: baixa em dinheiro no CAIXA
# GERAL + titulo do MESMO cliente na OUTRA empresa, emitido de 3 dias antes a
# 7 dias depois, com o MESMO valor (folga R$ 0,05) e baixado pela forma 100.
# O "baixado pela forma 100" e o que separa do pagamento em conta errada
# (cliente pagou PIX na conta da outra empresa: mesmo desenho, mas o
# titulo-ponte e baixado por PIX -- 27 casos desde mai/2026, dinheiro de
# verdade). No historico ate 04/12 a regra acha so as baixas 7425 e 7429.
# Entre o passo 1 e o 3 a baixa ainda conta como recebida; corrige sozinha
# na rodada seguinte ao passo 3. Classificacao manual na tabela vale mais.
QUERY_RENEGOCIADO_OUTRA_EMPRESA = """
WITH cg AS (
    SELECT b.pgemp_codigo, b.pgfll_codigo, b.fncrb_numerobaixa, b.fncrb_databaixa,
           SUM(bfp.fnbfp_valor) AS valor
    FROM fn_crbaixa b
    JOIN fn_crbaixaformapagamento bfp
      ON bfp.pgemp_codigo = b.pgemp_codigo
     AND bfp.pgfll_codigo = b.pgfll_codigo
     AND bfp.fncrb_numerobaixa = b.fncrb_numerobaixa
    WHERE b.fncrb_situacao = 'B'
      AND b.pgemp_codigo = ANY(%(empresas)s)
      AND bfp.fnfpt_codigo = %(forma_dinheiro)s
      AND bfp.ctplc_codigoexpandido = %(conta_caixa_geral)s
    GROUP BY 1, 2, 3, 4
),
cg_cliente AS (
    -- So baixa de um cliente so (o titulo-ponte e de um cliente).
    SELECT cg.*, MIN(tb.pgcln_codigo) AS pgcln_codigo
    FROM cg
    JOIN fn_crtitulobaixado tb
      ON tb.pgemp_codigo = cg.pgemp_codigo
     AND tb.pgfll_codigo = cg.pgfll_codigo
     AND tb.fncrb_numerobaixa = cg.fncrb_numerobaixa
    GROUP BY cg.pgemp_codigo, cg.pgfll_codigo, cg.fncrb_numerobaixa, cg.fncrb_databaixa, cg.valor
    HAVING COUNT(DISTINCT tb.pgcln_codigo) = 1
),
ponte AS (
    SELECT c.pgemp_codigo, c.fncrb_numerobaixa, c.valor,
           t.pgemp_codigo AS emp_ponte, t.pgcln_codigo, t.fncrt_numerotitulo,
           SUM(t.fncrt_valor) AS valor_ponte,
           ARRAY_AGG(t.fncrt_sequenciatitulo) AS sequencias,
           MIN(t.pgfll_codigo) AS fll_ponte
    FROM cg_cliente c
    JOIN fn_crtitulo t
      ON t.pgcln_codigo = c.pgcln_codigo
     AND t.pgemp_codigo <> c.pgemp_codigo
     AND t.pgemp_codigo = ANY(%(empresas)s)
     AND t.fncrt_situacao <> 'C'
     AND t.fncrt_dataemissao BETWEEN c.fncrb_databaixa - 3 AND c.fncrb_databaixa + 7
    GROUP BY 1, 2, 3, 4, 5, 6
    HAVING ABS(SUM(t.fncrt_valor) - c.valor) <= 0.05
)
SELECT DISTINCT p.pgemp_codigo, p.fncrb_numerobaixa, p.valor,
       p.emp_ponte, p.pgcln_codigo, p.fncrt_numerotitulo
FROM ponte p
WHERE EXISTS (
    SELECT 1
    FROM fn_crtitulobaixado tb
    JOIN fn_crbaixa b
      ON b.pgemp_codigo = tb.pgemp_codigo
     AND b.pgfll_codigo = tb.pgfll_codigo
     AND b.fncrb_numerobaixa = tb.fncrb_numerobaixa
     AND b.fncrb_situacao = 'B'
    JOIN fn_crbaixaformapagamento f
      ON f.pgemp_codigo = b.pgemp_codigo
     AND f.pgfll_codigo = b.pgfll_codigo
     AND f.fncrb_numerobaixa = b.fncrb_numerobaixa
    WHERE tb.pgemp_codigo = p.emp_ponte
      AND tb.pgfll_codigo = p.fll_ponte
      AND tb.pgcln_codigo = p.pgcln_codigo
      AND tb.fncrt_sequenciatitulo = ANY(p.sequencias)
      AND f.fnfpt_codigo = %(forma_renegociacao)s
)
ORDER BY 1, 2
"""
FORMA_DINHEIRO = 1
# Entrada repetida da outra empresa (2026-12-11, item 138 do PROGRESSO): o
# cliente deve numa empresa Focco e paga o PIX na conta da outra. O financeiro
# baixa a parcela original na empresa dela E cria, na empresa que recebeu, um
# titulo avulso (tipo 16 "TRANSFERENCIA ENTRE CONTAS" de mai a out/2026, 121
# "OUTRAS ENTRADAS" nos demais) ja baixado por PIX. E UM pagamento so, e o
# app somava os dois. Fica valendo a parcela original; o avulso vira
# "agrupado" (nem recebido, nem divida).
# So e repetido quando existe a baixa gemea: mesmo cliente, outra empresa,
# mesmo valor (folga R$ 0,05, com ou sem juros), ate 7 dias -- ou ate 45 dias
# se a gemea foi em dinheiro no CAIXA GERAL, que e acerto e nunca entra em
# banco. Cada baixa original casa com UM avulso; sem gemea segue recebido.
# Baixa do avulso classificada a mao em ciclone_baixas_classificadas vale
# mais: "dinheiro" = conta; "renegociado" = repetido (valor digitado diferente).
TIPOS_ENTRADA_AVULSA = (16, 121)
DIAS_GEMEA = 7
DIAS_GEMEA_CAIXA_GERAL = 45
QUERY_ENTRADAS_OUTRA_EMPRESA = """
WITH avulsos AS (
    SELECT DISTINCT pgcln_codigo
    FROM fn_crtitulo
    WHERE fntti_codigo = ANY(%(tipos)s)
      AND pgemp_codigo = ANY(%(empresas)s)
      AND (pgcln_codigo >= 100000 OR pgcln_codigo || '-' || fntti_codigo = ANY(%(liberados)s))
      AND fncrt_situacao <> 'C'
),
formas AS (
    SELECT pgemp_codigo, pgfll_codigo, fncrb_numerobaixa,
           SUM(fnbfp_valor) AS total,
           bool_or(fnfpt_codigo IN (%(forma_renegociacao)s, %(forma_desconto)s, %(forma_perda)s)) AS sem_dinheiro,
           bool_and(fnfpt_codigo = %(forma_dinheiro)s
                    AND ctplc_codigoexpandido = %(conta_caixa_geral)s) AS caixa_geral
    FROM fn_crbaixaformapagamento
    GROUP BY 1, 2, 3
)
SELECT t.fncrt_uuid, t.pgemp_codigo, t.pgcln_codigo, t.fntti_codigo,
       t.fncrt_numerotitulo, b.fncrb_numerobaixa,
       b.fncrb_databaixa::date AS data_baixa,
       tb.fntbd_valorbaixa AS valor,
       tb.fntbd_valorbaixa + COALESCE(tb.fntbd_valorjuro, 0) + COALESCE(tb.fntbd_valormulta, 0)
         - COALESCE(tb.fntbd_valordesconto, 0) AS pago,
       f.total,
       COALESCE(f.caixa_geral, FALSE) AS caixa_geral
FROM avulsos a
JOIN fn_crtitulo t ON t.pgcln_codigo = a.pgcln_codigo
JOIN fn_crtitulobaixado tb
  ON tb.pgemp_codigo = t.pgemp_codigo
 AND tb.pgfll_codigo = t.pgfll_codigo
 AND tb.pgcln_codigo = t.pgcln_codigo
 AND tb.fncrt_sequenciatitulo = t.fncrt_sequenciatitulo
JOIN fn_crbaixa b
  ON b.pgemp_codigo = tb.pgemp_codigo
 AND b.pgfll_codigo = tb.pgfll_codigo
 AND b.fncrb_numerobaixa = tb.fncrb_numerobaixa
 AND b.fncrb_situacao = 'B'
JOIN formas f
  ON f.pgemp_codigo = b.pgemp_codigo
 AND f.pgfll_codigo = b.pgfll_codigo
 AND f.fncrb_numerobaixa = b.fncrb_numerobaixa
WHERE t.pgemp_codigo = ANY(%(empresas)s)
  AND t.fncrt_situacao <> 'C'
  AND NOT f.sem_dinheiro
ORDER BY t.fncrt_uuid, b.fncrb_numerobaixa
"""
# Item 87 (2026-11-23): baixa paga em CHEQUE -- so alimenta as sugestoes do
# painel "Cheques" do gestor (clientes.ultima_baixa_cheque_erp).
FORMA_CHEQUE = 2

# Ultima baixa ATIVA paga em cheque, por cliente do Ciclone.
QUERY_ULTIMA_BAIXA_CHEQUE = """
SELECT tb.pgcln_codigo, MAX(b.fncrb_databaixa) AS data_baixa
FROM fn_crtitulobaixado tb
JOIN fn_crbaixa b
  ON b.pgemp_codigo = tb.pgemp_codigo
 AND b.pgfll_codigo = tb.pgfll_codigo
 AND b.fncrb_numerobaixa = tb.fncrb_numerobaixa
JOIN fn_crbaixaformapagamento bfp
  ON bfp.pgemp_codigo = b.pgemp_codigo
 AND bfp.pgfll_codigo = b.pgfll_codigo
 AND bfp.fncrb_numerobaixa = b.fncrb_numerobaixa
WHERE b.fncrb_situacao = 'B'
  AND bfp.fnfpt_codigo = %(forma_cheque)s
  AND tb.pgemp_codigo = ANY(%(empresas)s)
  AND (tb.pgcln_codigo >= 100000 OR tb.pgcln_codigo = ANY(%(codigos_liberados)s))
GROUP BY tb.pgcln_codigo
"""

# Item 140: entradas de cada titulo, uma por baixa -- so dos titulos em que uma
# data so nao basta (pago em mais de uma data, pago em parte, com cheque baixado
# um a um ou devolvido). Antes o app guardava so a data da ULTIMA baixa e o mes
# dela levava o valor inteiro.
# Desde 30/11/2026 o financeiro baixa um cheque por vez na data dele; antes era
# uma baixa para o lote todo, que nao da para marcar como devolvida sozinha.
CHEQUE_INDIVIDUAL_DESDE = date(2026, 11, 30)

QUERY_PARTES = """
WITH f AS (
    SELECT
        b.pgemp_codigo, b.pgfll_codigo, b.fncrb_numerobaixa,
        b.pgemp_codigo || '-' || b.fncrb_numerobaixa AS baixa,
        b.fncrb_databaixa::date AS dia,
        MAX(b.fncrb_observacao) AS obs,
        SUM(bfp.fnbfp_valor) AS total,
        COALESCE(SUM(bfp.fnbfp_valor) FILTER (
            WHERE bfp.fnfpt_codigo NOT IN (%(forma_renegociacao)s, %(forma_desconto)s)
              AND NOT (bfp.ctplc_codigoexpandido = %(conta_caixa_geral)s
                       AND bfp.pgemp_codigo || '-' || bfp.fncrb_numerobaixa = ANY(%(sem_dinheiro)s::text[]))
              -- PERCAS so e dinheiro se classificada a mao como dinheiro.
              AND NOT (bfp.fnfpt_codigo = %(forma_perda)s
                       AND NOT (bfp.pgemp_codigo || '-' || bfp.fncrb_numerobaixa = ANY(%(baixas_dinheiro)s::text[])))
        ), 0) AS dinheiro,
        COALESCE(SUM(bfp.fnbfp_valor) FILTER (WHERE bfp.fnfpt_codigo = %(forma_cheque)s), 0) AS cheque
    FROM fn_crbaixa b
    JOIN fn_crbaixaformapagamento bfp
      ON bfp.pgemp_codigo = b.pgemp_codigo
     AND bfp.pgfll_codigo = b.pgfll_codigo
     AND bfp.fncrb_numerobaixa = b.fncrb_numerobaixa
    WHERE b.fncrb_situacao = 'B'
    GROUP BY 1, 2, 3, 4, 5
), p AS (
    SELECT
        t.fncrt_uuid, t.fncrt_saldo, f.baixa, f.dia, f.obs,
        SUM(tb.fntbd_valorbaixa * f.dinheiro / NULLIF(f.total, 0)) AS dinheiro,
        SUM(tb.fntbd_valorbaixa * f.cheque / NULLIF(f.total, 0)) AS cheque
    FROM fn_crtitulobaixado tb
    JOIN f
      ON f.pgemp_codigo = tb.pgemp_codigo
     AND f.pgfll_codigo = tb.pgfll_codigo
     AND f.fncrb_numerobaixa = tb.fncrb_numerobaixa
    JOIN fn_crtitulo t
      ON t.pgemp_codigo = tb.pgemp_codigo
     AND t.pgfll_codigo = tb.pgfll_codigo
     AND t.pgcln_codigo = tb.pgcln_codigo
     AND t.fncrt_sequenciatitulo = tb.fncrt_sequenciatitulo
    WHERE t.pgemp_codigo = ANY(%(empresas)s)
      AND (t.pgcln_codigo >= 100000 OR t.pgcln_codigo || '-' || t.fntti_codigo = ANY(%(liberados)s))
    GROUP BY 1, 2, 3, 4, 5
    HAVING SUM(tb.fntbd_valorbaixa * f.dinheiro / NULLIF(f.total, 0)) > 0.005
)
SELECT * FROM p
WHERE fncrt_uuid IN (
    SELECT fncrt_uuid FROM p
    GROUP BY fncrt_uuid
    HAVING COUNT(DISTINCT dia) > 1
        OR MAX(fncrt_saldo) > 0
        OR BOOL_OR(cheque > 0 AND dia >= %(cheque_desde)s)
        OR BOOL_OR(baixa = ANY(%(devolvidos)s::text[]))
)
"""

# Item 171: juros e multa pagos em cada baixa, na mesma proporcao em dinheiro
# do principal (Caixa Geral, renegociacao, desconto e perda ficam fora).
QUERY_JUROS = QUERY_PARTES.split("), p AS (")[0] + """)
SELECT t.fncrt_uuid::text AS uuid, f.baixa, f.dia, f.cheque > 0 AS cheque,
       SUM((COALESCE(tb.fntbd_valorjuro, 0) + COALESCE(tb.fntbd_valormulta, 0))
           * f.dinheiro / NULLIF(f.total, 0)) AS juros
FROM fn_crtitulobaixado tb
JOIN f
  ON f.pgemp_codigo = tb.pgemp_codigo
 AND f.pgfll_codigo = tb.pgfll_codigo
 AND f.fncrb_numerobaixa = tb.fncrb_numerobaixa
JOIN fn_crtitulo t
  ON t.pgemp_codigo = tb.pgemp_codigo
 AND t.pgfll_codigo = tb.pgfll_codigo
 AND t.pgcln_codigo = tb.pgcln_codigo
 AND t.fncrt_sequenciatitulo = tb.fncrt_sequenciatitulo
WHERE t.pgemp_codigo = ANY(%(empresas)s)
  AND (t.pgcln_codigo >= 100000 OR t.pgcln_codigo || '-' || t.fntti_codigo = ANY(%(liberados)s))
  AND COALESCE(tb.fntbd_valorjuro, 0) + COALESCE(tb.fntbd_valormulta, 0) > 0
GROUP BY 1, 2, 3, 4
"""


QUERY_TITULOS = """
WITH formas_por_baixa AS (
    -- Quanto de cada baixa ATIVA foi pago por cada tipo de forma. A soma das
    -- formas = principal + encargos dos titulos baixados (conferido em
    -- 2026-11-06 nas 7.666 baixas ativas), entao a proporcao por forma vale
    -- para o principal de cada titulo da baixa.
    SELECT
        bfp.pgemp_codigo,
        bfp.pgfll_codigo,
        bfp.fncrb_numerobaixa,
        SUM(bfp.fnbfp_valor) AS total,
        -- Baixa classificada no app (ciclone_baixas_classificadas, 2026-11-30):
        -- a parte no CAIXA GERAL vale como a forma equivalente.
        COALESCE(SUM(bfp.fnbfp_valor) FILTER (
            WHERE bfp.fnfpt_codigo = %(forma_renegociacao)s
               OR ((bfp.ctplc_codigoexpandido = %(conta_caixa_geral)s
                    OR bfp.fnfpt_codigo = %(forma_perda)s)
                   AND bfp.pgemp_codigo || '-' || bfp.fncrb_numerobaixa = ANY(%(baixas_renegociado)s::text[]))
        ), 0) AS renegociacao,
        COALESCE(SUM(bfp.fnbfp_valor) FILTER (
            WHERE bfp.fnfpt_codigo = %(forma_desconto)s
               OR (bfp.ctplc_codigoexpandido = %(conta_caixa_geral)s
                   AND bfp.pgemp_codigo || '-' || bfp.fncrb_numerobaixa
                       = ANY(%(baixas_perda)s::text[] || %(baixas_fora)s::text[]))
               OR (bfp.fnfpt_codigo = %(forma_perda)s
                   AND NOT (bfp.pgemp_codigo || '-' || bfp.fncrb_numerobaixa
                            = ANY(%(baixas_renegociado)s::text[] || %(baixas_dinheiro)s::text[])))
        ), 0) AS desconto,
        -- A perda (CAIXA GERAL classificada ou forma PERCAS), ja dentro de
        -- `desconto`: vira BANCO_DADOS.valor_perda, a etiqueta "Baixado como
        -- perda" na tela.
        COALESCE(SUM(bfp.fnbfp_valor) FILTER (
            WHERE (bfp.ctplc_codigoexpandido = %(conta_caixa_geral)s
                   AND bfp.pgemp_codigo || '-' || bfp.fncrb_numerobaixa = ANY(%(baixas_perda)s::text[]))
               OR (bfp.fnfpt_codigo = %(forma_perda)s
                   AND NOT (bfp.pgemp_codigo || '-' || bfp.fncrb_numerobaixa
                            = ANY(%(baixas_renegociado)s::text[] || %(baixas_dinheiro)s::text[]
                                  || %(baixas_fora)s::text[])))
        ), 0) AS perda,
        -- Nem pagamento nem calote (item 175), tambem dentro de `desconto`.
        COALESCE(SUM(bfp.fnbfp_valor) FILTER (
            WHERE (bfp.ctplc_codigoexpandido = %(conta_caixa_geral)s
                   OR bfp.fnfpt_codigo = %(forma_perda)s)
              AND bfp.fnfpt_codigo NOT IN (%(forma_renegociacao)s, %(forma_desconto)s)
              AND bfp.pgemp_codigo || '-' || bfp.fncrb_numerobaixa = ANY(%(baixas_fora)s::text[])
        ), 0) AS fora,
        -- Cheque pre-datado (item 139): o financeiro baixa um a um na data do
        -- cheque. Ate essa data nao e dinheiro: vai para valor_em_cheque.
        COALESCE(SUM(bfp.fnbfp_valor) FILTER (
            WHERE bfp.fnfpt_codigo = %(forma_cheque)s
              AND b.fncrb_databaixa::date > %(cheque_corte)s
        ), 0) AS em_cheque
    FROM fn_crbaixaformapagamento bfp
    JOIN fn_crbaixa b
      ON b.pgemp_codigo = bfp.pgemp_codigo
     AND b.pgfll_codigo = bfp.pgfll_codigo
     AND b.fncrb_numerobaixa = bfp.fncrb_numerobaixa
    WHERE b.fncrb_situacao = 'B'  -- 'C' = baixa cancelada, nao conta
    GROUP BY 1, 2, 3
)
SELECT
    t.fncrt_uuid,
    t.pgemp_codigo,
    t.pgcln_codigo,
    t.fncrt_numerotitulo,
    t.fncrt_parcela,
    t.fncrt_dataemissao,
    t.fncrt_datamovimento,
    t.fncrt_datavencimento,
    t.fncrt_valor,
    t.fncrt_saldo,
    t.fncrt_situacao,
    t.fncrt_percentualmulta,
    t.fncrt_percentualjurodia,
    t.fntti_codigo,
    v.pgview_cpfcnpj,
    v.pgview_nome,
    v.pgview_nomefantasia,
    v.pgview_endereco,
    v.pgview_numero,
    v.pgview_bairro,
    v.pgview_complemento,
    v.pgview_cep,
    v.pgview_estado,
    c.pgcdd_nome AS cidade,
    v.pgview_fonefixo,
    v.pgview_telefonecelular,
    v.pgview_email,
    -- Cadastro espelhado em clientes (migration 20261106000011 do app).
    v.pgview_nomecontato,
    v.pgview_telefonecontato,
    v.pgview_telefonecontato2,
    v.pgview_observacao,
    vend.pgfun_nome AS vendedor_nome,
    reg.pgreg_descricao AS regiao_nome,
    bx.data_baixa,
    bx.principal_renegociado,
    bx.principal_desconto,
    bx.principal_perda,
    bx.principal_fora,
    bx.principal_em_cheque,
    bx.cheque_proximo
FROM fn_crtitulo t
LEFT JOIN pg_view_relacionaclnforfun v ON v.pgview_codigo = t.pgcln_codigo
LEFT JOIN pg_cidade c ON c.pgcdd_codigo = v.pgview_cidade
LEFT JOIN pg_funcionario vend ON vend.pgfun_codigo = v.pgview_vendedorresponsavel
LEFT JOIN pg_regiao reg ON reg.pgreg_codigo = v.pgview_regiao
LEFT JOIN LATERAL (
    -- Baixas ATIVAS do titulo: data da ultima e quanto do principal foi
    -- encerrado por renegociacao / desconto (proporcao da forma na baixa).
    SELECT
        -- Cheque a compensar ainda nao entrou: a data dele nao e recebimento.
        MAX(b.fncrb_databaixa) FILTER (WHERE COALESCE(fp.em_cheque, 0) = 0) AS data_baixa,
        COALESCE(SUM(tb.fntbd_valorbaixa * fp.renegociacao / NULLIF(fp.total, 0)), 0) AS principal_renegociado,
        COALESCE(SUM(tb.fntbd_valorbaixa * fp.desconto / NULLIF(fp.total, 0)), 0) AS principal_desconto,
        COALESCE(SUM(tb.fntbd_valorbaixa * fp.perda / NULLIF(fp.total, 0)), 0) AS principal_perda,
        COALESCE(SUM(tb.fntbd_valorbaixa * fp.fora / NULLIF(fp.total, 0)), 0) AS principal_fora,
        COALESCE(SUM(tb.fntbd_valorbaixa * fp.em_cheque / NULLIF(fp.total, 0)), 0) AS principal_em_cheque,
        MIN(b.fncrb_databaixa) FILTER (WHERE fp.em_cheque > 0) AS cheque_proximo
    FROM fn_crtitulobaixado tb
    JOIN fn_crbaixa b
      ON b.pgemp_codigo = tb.pgemp_codigo
     AND b.pgfll_codigo = tb.pgfll_codigo
     AND b.fncrb_numerobaixa = tb.fncrb_numerobaixa
     AND b.fncrb_situacao = 'B'
    LEFT JOIN formas_por_baixa fp
      ON fp.pgemp_codigo = b.pgemp_codigo
     AND fp.pgfll_codigo = b.pgfll_codigo
     AND fp.fncrb_numerobaixa = b.fncrb_numerobaixa
    WHERE tb.pgemp_codigo = t.pgemp_codigo
      AND tb.pgfll_codigo = t.pgfll_codigo
      AND tb.pgcln_codigo = t.pgcln_codigo
      AND tb.fncrt_sequenciatitulo = t.fncrt_sequenciatitulo
) bx ON TRUE
WHERE t.pgemp_codigo = ANY(%(empresas)s)
  -- pgcln_codigo < 100000 nao e cliente de verdade: sao 35 contas internas
  -- confirmadas (a propria FOCCO BRASIL, um socio, ~27 pessoas fisicas com
  -- lancamentos minusculos tipo adiantamento/reembolso, e processadoras de
  -- pagamento como BLU/CIELO/MERCADO PAGO). Todo cliente revendedor real
  -- (as oticas que compram da FOCCO a prazo) comeca em 100000+,
  -- fora os CODIGOS_LIBERADOS.
  AND (t.pgcln_codigo >= 100000 OR t.pgcln_codigo || '-' || t.fntti_codigo = ANY(%(liberados)s))
ORDER BY t.pgemp_codigo, t.pgcln_codigo, t.fncrt_sequenciatitulo
"""


# Renegociacoes (baixa com forma RENEGOCIACAO): cabecalho + titulos de origem
# (baixados) + gerados (parcelas novas). Conferido em 2026-11-06 nas 319
# baixas: 1 novo documento e 1 cliente por baixa; gerados = (empresa,
# cliente, numero do novo documento), soma = valor da forma 100 em todas.
QUERY_RENEGOCIACOES = """
SELECT
    b.fncrb_uuid AS baixa_uuid,
    b.fncrb_databaixa AS data_baixa,
    b.fncrb_situacao AS situacao,
    MAX(bfp.fnbfp_numeronovodocumento) FILTER (WHERE bfp.fnfpt_codigo = %(forma_renegociacao)s) AS novo_documento,
    COALESCE(SUM(bfp.fnbfp_valor) FILTER (WHERE bfp.fnfpt_codigo = %(forma_renegociacao)s), 0) AS valor_renegociado,
    SUM(bfp.fnbfp_valor) AS valor_total_baixa,
    b.pgemp_codigo,
    b.pgfll_codigo,
    b.fncrb_numerobaixa
FROM fn_crbaixa b
JOIN fn_crbaixaformapagamento bfp
  ON bfp.pgemp_codigo = b.pgemp_codigo
 AND bfp.pgfll_codigo = b.pgfll_codigo
 AND bfp.fncrb_numerobaixa = b.fncrb_numerobaixa
WHERE b.pgemp_codigo = ANY(%(empresas)s)
GROUP BY b.fncrb_uuid, b.fncrb_databaixa, b.fncrb_situacao, b.pgemp_codigo, b.pgfll_codigo, b.fncrb_numerobaixa
HAVING bool_or(bfp.fnfpt_codigo = %(forma_renegociacao)s)
"""

QUERY_RENEGOCIACAO_ORIGENS = """
SELECT
    b.fncrb_uuid AS baixa_uuid,
    t.fncrt_uuid,
    t.pgcln_codigo,
    tb.fntbd_valorbaixa AS principal,
    tb.fntbd_valorjuro AS juros,
    tb.fntbd_valormulta AS multa,
    tb.fntbd_valordesconto AS desconto
FROM fn_crbaixa b
JOIN fn_crtitulobaixado tb
  ON tb.pgemp_codigo = b.pgemp_codigo
 AND tb.pgfll_codigo = b.pgfll_codigo
 AND tb.fncrb_numerobaixa = b.fncrb_numerobaixa
JOIN fn_crtitulo t
  ON t.pgemp_codigo = tb.pgemp_codigo
 AND t.pgfll_codigo = tb.pgfll_codigo
 AND t.pgcln_codigo = tb.pgcln_codigo
 AND t.fncrt_sequenciatitulo = tb.fncrt_sequenciatitulo
WHERE b.fncrb_uuid = ANY(%(baixas)s::uuid[])
"""

QUERY_RENEGOCIACAO_GERADOS = """
SELECT
    r.baixa_uuid,
    t.fncrt_uuid,
    t.fncrt_parcela AS parcela,
    t.fncrt_datavencimento AS data_vencimento,
    t.fncrt_valor AS valor
FROM unnest(%(baixas)s::uuid[], %(empresas_baixa)s::int[], %(clientes)s::int[], %(documentos)s::text[])
     AS r(baixa_uuid, pgemp_codigo, pgcln_codigo, novo_documento)
JOIN fn_crtitulo t
  ON t.pgemp_codigo = r.pgemp_codigo
 AND t.pgcln_codigo = r.pgcln_codigo
 AND t.fncrt_numerotitulo = r.novo_documento
"""


def extrair_renegociacoes(conn) -> list[dict]:
    """Devolve as renegociacoes do Ciclone com origens e gerados (uuids do
    Ciclone; a traducao para id_parcela fica para quem grava)."""
    params = {"empresas": list(EMPRESAS), "forma_renegociacao": FORMA_RENEGOCIACAO}
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(QUERY_RENEGOCIACOES, params)
        cabecalhos = {str(r["baixa_uuid"]): dict(r, origens=[], gerados=[]) for r in cur.fetchall()}
        if not cabecalhos:
            return []
        baixas = list(cabecalhos.keys())

        cur.execute(QUERY_RENEGOCIACAO_ORIGENS, {"baixas": baixas})
        for r in cur.fetchall():
            cabecalhos[str(r["baixa_uuid"])]["origens"].append(r)

        # Cliente da renegociacao = cliente das origens (1 por baixa, conferido).
        com_cliente = [c for c in cabecalhos.values() if c["origens"] and c["novo_documento"]]
        cur.execute(QUERY_RENEGOCIACAO_GERADOS, {
            "baixas": [str(c["baixa_uuid"]) for c in com_cliente],
            "empresas_baixa": [c["pgemp_codigo"] for c in com_cliente],
            "clientes": [c["origens"][0]["pgcln_codigo"] for c in com_cliente],
            "documentos": [str(c["novo_documento"]).strip() for c in com_cliente],
        })
        for r in cur.fetchall():
            cabecalhos[str(r["baixa_uuid"])]["gerados"].append(r)
    return list(cabecalhos.values())


def avisar_codigos_internos_devendo(conn) -> None:
    """Codigo interno fora de CODIGOS_LIBERADOS com conta a receber (tipo 1) em
    aberto: pode ser cliente de verdade. So avisa no log; quem libera e o gestor."""
    with conn.cursor() as cur:
        cur.execute("""
            SELECT pgcln_codigo, COUNT(*), SUM(fncrt_saldo)
            FROM fn_crtitulo
            WHERE pgemp_codigo = ANY(%s) AND pgcln_codigo < 100000
              AND pgcln_codigo <> ALL(%s) AND fntti_codigo = 1
              AND fncrt_situacao NOT IN ('C', 'F') AND fncrt_saldo > 0
            GROUP BY 1 ORDER BY 1
        """, (list(EMPRESAS), list(CODIGOS_LIBERADOS)))
        for codigo, titulos, saldo in cur.fetchall():
            logger.warning(
                "Codigo interno %s fora da carga com %d titulo(s) a receber, saldo %.2f -- "
                "se for cliente, incluir em CODIGOS_LIBERADOS.", codigo, titulos, saldo,
            )


def extrair_ultima_baixa_cheque(conn) -> dict:
    """{pgcln_codigo (str): date} da ultima baixa paga em cheque."""
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(QUERY_ULTIMA_BAIXA_CHEQUE, {
            "codigos_liberados": list(CODIGOS_LIBERADOS),
            "empresas": list(EMPRESAS),
            "forma_cheque": FORMA_CHEQUE,
        })
        return {str(r["pgcln_codigo"]): r["data_baixa"] for r in cur.fetchall()}


def carregar_baixas_classificadas(sb: "SupabaseRestClient") -> dict:
    """Baixas do CAIXA GERAL classificadas no app (migration 20261130000005),
    como {"perda": ["1-7362", ...], "renegociado": [...]} -- chave
    "<empresa>-<numero da baixa>". "dinheiro" nao muda nada (segue recebido).

    Falha ao ler (rede): tenta de novo 3 vezes e, se continuar falhando,
    INTERROMPE a rodada. Seguir sem a lista (como era ate 07/12/2026) gravava
    perda/renegociado como "recebido" e a rodada seguinte desfazia: o
    historico do cliente ficava com "Recebido"/"Estornado + Desconto" falsos
    (cliente 102079, rodada das 12h de 07/12). Melhor perder uma rodada."""
    # "dinheiro" so serve para a regra automatica respeitar a decisao manual
    # (ver adicionar_renegociados_outra_empresa); a query dos titulos nao usa.
    classes: dict = {"perda": [], "renegociado": [], "dinheiro": [], "fora": []}
    tentativas = 3
    for tentativa in range(1, tentativas + 1):
        try:
            resp = sb.request(
                "GET",
                "ciclone_baixas_classificadas",
                params={"select": "pgemp_codigo,numero_baixa,categoria", "categoria": "in.(perda,renegociado,dinheiro,fora)", "order": "pgemp_codigo,numero_baixa", "limit": "1000"},
            )
            break
        except RuntimeError as exc:
            if tentativa == tentativas:
                raise RuntimeError(
                    "Baixas classificadas do Caixa Geral nao lidas apos "
                    f"{tentativas} tentativas; rodada interrompida para nao "
                    f"gravar perda/renegociado como recebido: {exc}"
                ) from exc
            logger.warning("Baixas classificadas nao lidas (tentativa %d de %d): %s",
                           tentativa, tentativas, exc)
            time.sleep(10 * tentativa)
    if len(resp) >= 1000:
        raise RuntimeError("ciclone_baixas_classificadas passou de 1000 linhas: paginar a leitura.")
    for r in resp:
        classes[r["categoria"]].append(f'{r["pgemp_codigo"]}-{r["numero_baixa"]}')
    return classes


def adicionar_renegociados_outra_empresa(conn, baixas_classificadas: dict) -> None:
    """Junta em baixas_classificadas["renegociado"] as baixas do acordo refeito
    na outra empresa (QUERY_RENEGOCIADO_OUTRA_EMPRESA). Baixa ja classificada a
    mao (qualquer categoria) fica como esta. Falha na consulta = segue so com
    a tabela, com aviso -- nunca derruba o sync."""
    manuais = {
        chave for lista in baixas_classificadas.values() for chave in lista
    }
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(QUERY_RENEGOCIADO_OUTRA_EMPRESA, {
                "empresas": list(EMPRESAS),
                "forma_dinheiro": FORMA_DINHEIRO,
                "forma_renegociacao": FORMA_RENEGOCIACAO,
                "conta_caixa_geral": CONTA_CAIXA_GERAL,
            })
            achados = cur.fetchall()
    except psycopg2.Error as exc:
        conn.rollback()
        logger.warning("Acordos refeitos na outra empresa nao verificados (seguem pela tabela): %s", exc)
        return
    novos = 0
    for r in achados:
        chave = f'{r["pgemp_codigo"]}-{int(r["fncrb_numerobaixa"])}'
        if chave in manuais:
            continue
        baixas_classificadas["renegociado"].append(chave)
        manuais.add(chave)
        novos += 1
        logger.info(
            "Acordo refeito na outra empresa: baixa %s (R$ %s, cliente %s) -> renegociado (titulo-ponte %s na empresa %s)",
            chave, r["valor"], r["pgcln_codigo"], r["fncrt_numerotitulo"], r["emp_ponte"],
        )
    logger.info(
        "Acordos refeitos na outra empresa: %d achados, %d novos (os demais ja classificados)",
        len(achados), novos,
    )


def classificar_caixa_geral(conn, baixas_classificadas: dict) -> None:
    """Da categoria as baixas do CAIXA GERAL que ainda nao tem (item 175):
    "dinheiro" quando o PIX do mesmo valor entrou na outra empresa (a parcela
    original vale e o avulso vira repetido), senao "fora" -- nem recebido, nem
    calote -- com aviso, ate alguem classificar na tabela. Rodar DEPOIS de
    adicionar_renegociados_outra_empresa. Erro aqui INTERROMPE a rodada, como em
    ignorar_caixa_geral."""
    if not baixas_classificadas["fora"]:
        logger.warning("Nenhuma baixa 'fora' na tabela (migration 20261228000001 nao aplicada?): vale a regra antiga")
        ignorar_caixa_geral(conn, baixas_classificadas)
        return
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(QUERY_BAIXAS_CAIXA_GERAL, {
            "empresas": list(EMPRESAS),
            "conta_caixa_geral": CONTA_CAIXA_GERAL,
            "formas_sem_dinheiro": [FORMA_RENEGOCIACAO, FORMA_DESCONTO, FORMA_PERDA],
        })
        todas = {f'{r["pgemp_codigo"]}-{int(r["fncrb_numerobaixa"])}' for r in cur.fetchall()}
    novas = todas - {chave for lista in baixas_classificadas.values() for chave in lista}
    if not novas:
        return
    linhas = ler_entradas_outra_empresa(conn)
    gemeas: set = set()
    casar_entradas_outra_empresa(linhas, baixas_classificadas, gemeas)
    # Transferencia/entrada avulsa no proprio CAIXA GERAL nao e parcela paga.
    avulsas = {
        f'{r["pgemp_codigo"]}-{int(r["fncrb_numerobaixa"])}'
        for r in linhas if r["fntti_codigo"] in TIPOS_ENTRADA_AVULSA
    }
    pagas = (novas & gemeas) - avulsas
    fora = novas - pagas
    baixas_classificadas["dinheiro"].extend(sorted(pagas))
    baixas_classificadas["fora"].extend(sorted(fora))
    logger.info("Caixa Geral sem categoria: %d com PIX na outra empresa (recebido), %d fora das contas",
                len(pagas), len(fora))
    if fora:
        logger.warning("Baixas do Caixa Geral a classificar em ciclone_baixas_classificadas: %s", sorted(fora))


def ler_entradas_outra_empresa(conn) -> list[dict]:
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(QUERY_ENTRADAS_OUTRA_EMPRESA, {
            "liberados": LIBERADOS,
            "empresas": list(EMPRESAS),
            "tipos": list(TIPOS_ENTRADA_AVULSA),
            "forma_renegociacao": FORMA_RENEGOCIACAO,
            "forma_desconto": FORMA_DESCONTO,
            "forma_perda": FORMA_PERDA,
            "forma_dinheiro": FORMA_DINHEIRO,
            "conta_caixa_geral": CONTA_CAIXA_GERAL,
        })
        return cur.fetchall()


def ignorar_caixa_geral(conn, baixas_classificadas: dict) -> None:
    """IGNORAR_CAIXA_GERAL: toda baixa da conta que ainda contaria como
    recebido (sem classificacao ou "dinheiro") passa a valer como perda. Rodar
    DEPOIS de adicionar_renegociados_outra_empresa. Erro aqui INTERROMPE a
    rodada: seguir sem a lista voltaria a gravar tudo como recebido e a rodada
    seguinte desfaria (historico falso)."""
    if not IGNORAR_CAIXA_GERAL:
        return
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(QUERY_BAIXAS_CAIXA_GERAL, {
            "empresas": list(EMPRESAS),
            "conta_caixa_geral": CONTA_CAIXA_GERAL,
            "formas_sem_dinheiro": [FORMA_RENEGOCIACAO, FORMA_DESCONTO, FORMA_PERDA],
        })
        todas = {f'{r["pgemp_codigo"]}-{int(r["fncrb_numerobaixa"])}' for r in cur.fetchall()}
    novas = todas - set(baixas_classificadas["perda"]) - set(baixas_classificadas["renegociado"])
    baixas_classificadas["perda"].extend(sorted(novas))
    baixas_classificadas["dinheiro"] = [
        b for b in baixas_classificadas["dinheiro"] if b not in novas
    ]
    logger.info("Caixa Geral ignorado: %d baixas deixam de contar como recebido", len(novas))


def baixas_sem_dinheiro(baixas_classificadas: dict) -> list[str]:
    return [b for c in ("perda", "renegociado", "fora") for b in baixas_classificadas[c]]


def casar_entradas_outra_empresa(
    linhas: list[dict], baixas_classificadas: dict, gemeas_achadas: Optional[set] = None
) -> dict:
    """{fncrt_uuid do avulso: motivo} das entradas que repetem um pagamento ja
    baixado na parcela original (ver TIPOS_ENTRADA_AVULSA). `gemeas_achadas`
    recebe as baixas originais que casaram."""
    sem_dinheiro = set(baixas_sem_dinheiro(baixas_classificadas))
    dinheiro = set(baixas_classificadas["dinheiro"])
    folga = Decimal("0.05")
    avulsos, gemeas, repetidos = [], {}, {}
    for r in linhas:
        chave = f'{r["pgemp_codigo"]}-{int(r["fncrb_numerobaixa"])}'
        if r["fntti_codigo"] in TIPOS_ENTRADA_AVULSA:
            if chave in dinheiro:
                continue
            if chave in sem_dinheiro:
                repetidos[str(r["fncrt_uuid"])] = f"baixa {chave} classificada a mao"
                continue
            avulsos.append(r)
        elif chave not in sem_dinheiro:
            # A baixa pode juntar parcelas e clientes: soma por cliente.
            g = gemeas.setdefault((chave, r["pgcln_codigo"]), {**r, "valor": Decimal("0"), "pago": Decimal("0")})
            g["valor"] += r["valor"]
            g["pago"] += r["pago"]
    pares = []
    for a in avulsos:
        for chave_gemea, g in gemeas.items():
            if g["pgcln_codigo"] != a["pgcln_codigo"] or g["pgemp_codigo"] == a["pgemp_codigo"]:
                continue
            dias = abs((g["data_baixa"] - a["data_baixa"]).days)
            if dias > (DIAS_GEMEA_CAIXA_GERAL if g["caixa_geral"] else DIAS_GEMEA):
                continue
            if min(abs(g[campo] - a["valor"]) for campo in ("valor", "pago", "total")) <= folga:
                # Avulso por PIX casa antes do lancado no caixa geral; depois,
                # o par de datas mais proximas. uuid/chave so desempatam.
                pares.append((a["caixa_geral"], dias, str(a["fncrt_uuid"]), chave_gemea))
    usadas = set()
    for _, dias, uuid, chave_gemea in sorted(pares):
        if uuid in repetidos or chave_gemea in usadas:
            continue
        usadas.add(chave_gemea)
        if gemeas_achadas is not None:
            gemeas_achadas.add(chave_gemea[0])
        repetidos[uuid] = f"mesma entrada da baixa {chave_gemea[0]} ({dias} dia(s))"
    return repetidos


def marcar_entradas_outra_empresa(conn, linhas_erp: list[dict], baixas_classificadas: dict) -> None:
    """Marca em linhas_erp as entradas repetidas. Erro aqui INTERROMPE a
    rodada: seguir sem a marca voltaria a somar o pagamento em dobro e a
    rodada seguinte desfaria (historico falso, como em 07/12/2026)."""
    linhas = ler_entradas_outra_empresa(conn)
    repetidos = casar_entradas_outra_empresa(linhas, baixas_classificadas)
    total = Decimal("0")
    for row in linhas_erp:
        motivo = repetidos.get(str(row["fncrt_uuid"]))
        row["entrada_repetida"] = motivo is not None
        if motivo:
            total += como_decimal(row["fncrt_valor"])
            logger.debug("Entrada repetida: titulo %s, %s", row["fncrt_numerotitulo"], motivo)
    logger.info(
        "Entradas na outra empresa ja contadas na parcela original: %d titulos, %.2f",
        len(repetidos), total,
    )


def extrair_titulos(conn, baixas_classificadas: dict, cheque_corte: date, limit: Optional[int] = None):
    sql = QUERY_TITULOS
    if limit:
        sql += f"\nLIMIT {int(limit)}"
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(sql, {
            "liberados": LIBERADOS,
            "empresas": list(EMPRESAS),
            "forma_renegociacao": FORMA_RENEGOCIACAO,
            "forma_desconto": FORMA_DESCONTO,
            "conta_caixa_geral": CONTA_CAIXA_GERAL,
            "forma_perda": FORMA_PERDA,
            "baixas_perda": baixas_classificadas["perda"],
            "baixas_fora": baixas_classificadas["fora"],
            "baixas_renegociado": baixas_classificadas["renegociado"],
            "baixas_dinheiro": baixas_classificadas["dinheiro"],
            "forma_cheque": FORMA_CHEQUE,
            # Baixa em cheque com data depois desta = cheque a compensar.
            "cheque_corte": cheque_corte,
        })
        return cur.fetchall()


def carregar_cheques_devolvidos(sb: "SupabaseRestClient") -> set:
    """Baixas ("<empresa>-<numero>") que o gestor marcou como "Cheque voltou"
    (item 140). So INSERT na tabela: vale a ultima linha de cada baixa. Falha ao
    ler INTERROMPE a rodada, como em carregar_baixas_classificadas: seguir sem a
    lista devolveria o cheque para recebido."""
    for tentativa in range(1, 4):
        try:
            linhas = sb.request("GET", "cheque_devolucoes", params={
                "select": "baixa,devolvido", "order": "criado_em,id", "limit": "1000",
            })
            break
        except RuntimeError as exc:
            if tentativa == 3:
                raise RuntimeError(f"Cheques devolvidos nao lidos; rodada interrompida: {exc}") from exc
            time.sleep(10 * tentativa)
    if len(linhas) >= 1000:
        raise RuntimeError("cheque_devolucoes passou de 1000 linhas: paginar a leitura.")
    ultimo = {linha["baixa"]: linha["devolvido"] for linha in linhas}
    return {baixa for baixa, devolvido in ultimo.items() if devolvido}


def anexar_partes(conn, linhas_erp: list[dict], baixas_classificadas: dict, devolvidos: set) -> None:
    """row["partes"] = entradas do titulo (QUERY_PARTES), por data."""
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(QUERY_PARTES, {
            "liberados": LIBERADOS,
            "empresas": list(EMPRESAS),
            "forma_renegociacao": FORMA_RENEGOCIACAO,
            "forma_desconto": FORMA_DESCONTO,
            "forma_cheque": FORMA_CHEQUE,
            "conta_caixa_geral": CONTA_CAIXA_GERAL,
            "sem_dinheiro": baixas_sem_dinheiro(baixas_classificadas),
            "forma_perda": FORMA_PERDA,
            "baixas_dinheiro": baixas_classificadas["dinheiro"],
            "cheque_desde": CHEQUE_INDIVIDUAL_DESDE,
            "devolvidos": sorted(devolvidos),
        })
        partes: dict = {}
        for p in cur.fetchall():
            p["devolvido"] = p["baixa"] in devolvidos and p["cheque"] > 0
            partes.setdefault(str(p["fncrt_uuid"]), []).append(p)
    for row in linhas_erp:
        lista = partes.get(str(row["fncrt_uuid"]))
        if lista:
            row["partes"] = sorted(lista, key=lambda p: (p["dia"], p["baixa"]))
    logger.info(
        "Entradas por data: %d titulos; cheques devolvidos marcados no app: %d",
        len(partes), len(devolvidos),
    )


def extrair_juros(conn, baixas_classificadas: dict, devolvidos: set, hoje: date) -> list[dict]:
    """[{"uuid", "d", "v"}] dos juros e multa que ja entraram (item 171)."""
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(QUERY_JUROS, {
            "liberados": LIBERADOS,
            "empresas": list(EMPRESAS),
            "forma_renegociacao": FORMA_RENEGOCIACAO,
            "forma_desconto": FORMA_DESCONTO,
            "forma_cheque": FORMA_CHEQUE,
            "conta_caixa_geral": CONTA_CAIXA_GERAL,
            "sem_dinheiro": baixas_sem_dinheiro(baixas_classificadas),
            "forma_perda": FORMA_PERDA,
            "baixas_dinheiro": baixas_classificadas["dinheiro"],
        })
        return [
            {"uuid": r["uuid"], "d": r["dia"].isoformat(), "v": round(float(r["juros"]), 2)}
            for r in cur.fetchall()
            if r["juros"] and r["juros"] >= Decimal("0.005")
            and not (r["cheque"] and (r["dia"] > hoje or r["baixa"] in devolvidos))
        ]


def gravar_juros(sb: "SupabaseRestClient", juros: list[dict], mapa_ids: dict) -> None:
    """juros_pagos: so informacao de tela. Falha avisa e segue -- nunca derruba
    a rodada. Lista vazia nao grava: seria erro de leitura, nao juro zero."""
    if not juros:
        logger.warning("Nenhum juro lido do Ciclone; juros_pagos fica como esta.")
        return
    por_id: dict = {}
    for j in juros:
        if j["uuid"] in mapa_ids:
            por_id.setdefault(mapa_ids[j["uuid"]], []).append(j)
    # Todos os titulos, para apagar o juro de baixa cancelada.
    ids, mudou = sorted(set(mapa_ids.values())), 0
    try:
        for i in range(0, len(ids), 5000):
            lote = ids[i : i + 5000]
            mudou += sb.rpc("gravar_juros_pagos", {
                "p_origem": "ciclone", "p_ids": lote,
                "p_itens": [{"id": n, "d": j["d"], "v": j["v"]} for n in lote for j in por_id.get(n, [])],
            }) or 0
        logger.info("Juros pagos: %d titulos, %d linha(s) novas ou mudadas", len(por_id), mudou)
    except RuntimeError as exc:
        logger.warning("Juros nao gravados (migration 20261223000005 aplicada?): %s", exc)


def so_juros() -> None:
    """--so-juros: preenche os juros pagos sem rodar a carga."""
    sb = conectar_cobranca()
    baixas = carregar_baixas_classificadas(sb)
    devolvidos = carregar_cheques_devolvidos(sb)
    conn = conectar_ciclone()
    try:
        adicionar_renegociados_outra_empresa(conn, baixas)
        classificar_caixa_geral(conn, baixas)
        juros = extrair_juros(conn, baixas, devolvidos, date.today())
    finally:
        conn.close()
    gravar_juros(sb, juros, resolver_ids_parcela(sb, []))


def montar_recebido_partes(partes: list[dict], hoje: date, valor_recebido: Decimal, aberto: bool):
    """[{"d": dia, "v": valor}] do dinheiro que ja entrou, somando exatamente
    valor_recebido. None quando a data unica do titulo ja basta."""
    por_dia: dict = {}
    for p in partes:
        fora = p["cheque"] if p["devolvido"] or p["dia"] > hoje else Decimal("0")
        entrou = (p["dinheiro"] - fora).quantize(Decimal("0.01"))
        if entrou > 0:
            por_dia[p["dia"]] = por_dia.get(p["dia"], Decimal("0")) + entrou
    if not por_dia or (len(por_dia) == 1 and not aberto):
        return None
    sobra = valor_recebido - sum(por_dia.values())
    if abs(sobra) > Decimal("0.05"):
        return None  # nao fecha com o recebido: fica a data unica, como antes
    ultimo = max(por_dia)
    por_dia[ultimo] += sobra  # centavo do arredondamento proporcional
    return [{"d": d.isoformat(), "v": float(v)} for d, v in sorted(por_dia.items())]


# ---------------------------------------------------------------------------
# Transformacao
# ---------------------------------------------------------------------------

def formatar_documento(bruto: Optional[str]) -> Optional[str]:
    digitos = re.sub(r"\D", "", bruto or "")
    if len(digitos) == 11 and digitos != "0" * 11:
        return f"{digitos[0:3]}.{digitos[3:6]}.{digitos[6:9]}-{digitos[9:11]}"
    if len(digitos) == 14 and digitos != "0" * 14:
        return f"{digitos[0:2]}.{digitos[2:5]}.{digitos[5:8]}/{digitos[8:12]}-{digitos[12:14]}"
    return None


def como_decimal(valor) -> Decimal:
    try:
        return Decimal(valor) if valor is not None else Decimal("0")
    except (InvalidOperation, TypeError):
        return Decimal("0")


def texto_limpo(valor) -> Optional[str]:
    """Texto do cadastro do ERP sem espacos nas pontas; vazio e o literal
    'null' (aparece gravado assim em pgview_observacao) viram None."""
    texto = str(valor).strip() if valor is not None else ""
    return None if not texto or texto.lower() == "null" else texto


def numero_titulo_numerico(valor) -> Optional[int]:
    """Converte somente títulos representáveis pela coluna bigint do app."""
    texto = str(valor or "").strip()
    if texto.isdigit():
        return int(texto)
    grupos = re.findall(r"\d+", texto)
    return int(grupos[0]) if len(grupos) == 1 else None


@dataclass
class LinhaTransformada:
    banco_dados: dict
    cliente: dict
    fora_das_contas: bool = False


def transformar(row: dict, hoje: date) -> Optional[LinhaTransformada]:
    documento = formatar_documento(row["pgview_cpfcnpj"])
    if not documento:
        return None  # cliente generico/sem CPF-CNPJ valido -- nao e identidade confiavel

    valor = como_decimal(row["fncrt_valor"])
    saldo = como_decimal(row["fncrt_saldo"])
    situacao_erp = (row["fncrt_situacao"] or "").strip()
    vencimento = row["fncrt_datavencimento"]
    partes = row.get("partes") or []
    data_baixa = row["data_baixa"]
    principal_em_cheque = como_decimal(row["principal_em_cheque"])
    # Item 140: cheque que o gestor marcou como devolvido -- a baixa segue
    # ativa no Ciclone, mas o valor volta a ser divida. Se o financeiro cancelar
    # a baixa, ela some daqui e o saldo do proprio Ciclone passa a valer.
    devolvidas = [p for p in partes if p["devolvido"]]
    if devolvidas:
        saldo = min(valor, saldo + sum(p["cheque"] for p in devolvidas).quantize(Decimal("0.01")))
        principal_em_cheque -= sum(p["cheque"] for p in devolvidas if p["dia"] > hoje)
        entraram = [p["dia"] for p in partes if not p["devolvido"] and p["dia"] <= hoje]
        data_baixa = max(entraram) if entraram else None

    cancelado = situacao_erp == "C"
    # 'F' = titulo de ORIGEM de uma fatura (agrupamento) do Ciclone: os titulos
    # da nota fiscal sao substituidos por titulos novos (gerados, implantacao
    # 'M'). Verificado em 2026-11-06: os 8.650 titulos 'F' estao todos em
    # fn_crfaturatitulo de fatura ativa, com saldo 0 e sem baixa. Nao e
    # pagamento (o dinheiro entra nos gerados) nem divida (ela mora nos
    # gerados) -- antes caia como "recebido" pelo saldo 0 e duplicava o
    # recebido. Saldo zera via desconto = valor, mesma convencao do cancelado.
    # 'F' com saldo > 0 nao deveria existir; se aparecer, segue como titulo em
    # aberto (nunca some divida em silencio) e e contado no log.
    # Entrada repetida da outra empresa (TIPOS_ENTRADA_AVULSA): mesmo efeito --
    # o dinheiro ja esta contado na parcela original.
    agrupado = saldo <= 0 and not cancelado and (
        situacao_erp == "F" or bool(row.get("entrada_repetida"))
    )
    pago = (not cancelado) and (not agrupado) and saldo <= 0

    # Principal ja encerrado no ERP (valor - saldo), separado pela forma da
    # baixa: renegociacao e desconto NAO sao dinheiro entrando. So o resto e
    # recebido. Limitado ao encerrado para nunca passar do valor do titulo.
    centavo = Decimal("0.01")
    encerrado = max(valor - saldo, Decimal("0"))
    renegociado_parte = min(encerrado, como_decimal(row["principal_renegociado"])).quantize(centavo)
    desconto_parte = min(encerrado - renegociado_parte, como_decimal(row["principal_desconto"])).quantize(centavo)
    # Item 139: cheque pre-datado que ainda nao compensou (data futura). Nao e
    # dinheiro nem divida: entra no `desconto` (saldo zera, ninguem cobra) e
    # aparece na tela como "Em cheque, a compensar" por valor_em_cheque.
    cheque_parte = min(
        encerrado - renegociado_parte - desconto_parte, max(principal_em_cheque, Decimal("0"))
    ).quantize(centavo)
    dinheiro_parte = encerrado - renegociado_parte - desconto_parte - cheque_parte
    # Item 102: quanto do desconto e perda do CAIXA GERAL (etiqueta na tela).
    perda_parte = min(desconto_parte, como_decimal(row["principal_perda"])).quantize(centavo)
    # Renegociado = titulo encerrado por renegociacao SEM dinheiro na baixa.
    # Se teve dinheiro, segue como recebido pela parte em dinheiro -- nunca
    # esconde pagamento real (isForaDaCobranca tira o titulo dos totais).
    renegociado = (
        pago and renegociado_parte > 0 and dinheiro_parte <= centavo and cheque_parte <= 0
    )

    # Item 175: encerrado sem pagamento e sem calote (devolucao, venda cancelada,
    # acerto do grupo). Mesmo efeito do agrupado: fora de todas as contas. Nao
    # usa "cancelado" porque o gatilho liberar_cancelados_da_carteira soltaria
    # o cliente inteiro da carteira. Se teve dinheiro ou perda, segue recebido
    # e a parte "fora" fica so no desconto.
    fora_das_contas = (
        pago and not renegociado and como_decimal(row["principal_fora"]) > 0
        and dinheiro_parte <= centavo and cheque_parte <= 0 and perda_parte <= 0
    )
    agrupado = agrupado or fora_das_contas

    if cancelado:
        status = "cancelado"
        valor_recebido = Decimal("0")
        desconto = valor
        data_recebimento = None
        dias_atraso = 0
    elif agrupado:
        status = "agrupado"
        valor_recebido = Decimal("0")
        desconto = valor
        data_recebimento = None
        dias_atraso = 0
    elif renegociado:
        status = "renegociado"
        valor_recebido = Decimal("0")
        desconto = valor  # parte renegociada (+ desconto da baixa), saldo zera
        data_recebimento = None
        dias_atraso = 0
    elif pago:
        status = "recebido"
        valor_recebido = dinheiro_parte
        desconto = valor - dinheiro_parte  # desconto/renegociado/cheque a compensar; saldo zera
        data_recebimento = data_baixa or row["fncrt_datamovimento"] or row["fncrt_dataemissao"]
        if cheque_parte > 0 and dinheiro_parte <= centavo:
            data_recebimento = None  # so cheque a compensar: nada entrou ainda
        dias_atraso = 0
    else:
        valor_recebido = dinheiro_parte
        desconto = renegociado_parte + desconto_parte + cheque_parte
        data_recebimento = None
        dias_atraso = max((hoje - vencimento).days, 0) if vencimento else 0
        status = "em_atraso" if dias_atraso > 0 else "pendente"

    vale = status in ("recebido", "em_atraso", "pendente")
    recebido_partes = (
        montar_recebido_partes(partes, hoje, valor_recebido, aberto=not pago)
        if vale and partes else None
    )
    cheques = [
        {
            "b": p["baixa"],
            "d": p["dia"].isoformat(),
            "v": float(p["cheque"].quantize(centavo)),
            "o": (texto_limpo(re.sub(r"\s+", " ", p["obs"] or "")) or "")[:120] or None,
            "x": p["devolvido"],
        }
        for p in partes if p["cheque"] > 0 and p["dia"] >= CHEQUE_INDIVIDUAL_DESDE
    ] if vale else []
    cheques_futuros = [
        p["dia"] for p in partes if p["cheque"] > 0 and p["dia"] > hoje and not p["devolvido"]
    ]

    nome = (row["pgview_nomefantasia"] or row["pgview_nome"] or "").strip()
    titulo_origem = str(row["fncrt_numerotitulo"] or "").strip()
    numero_titulo = numero_titulo_numerico(row["fncrt_numerotitulo"])

    banco_dados = {
        "nome_da_loja": NOME_DA_LOJA,
        "codigo_externo": str(row["fncrt_uuid"]),
        "numero_titulo": numero_titulo,
        "parcela": row["fncrt_parcela"],
        # Chave sempre presente (mesmo None) -- PostgREST exige chaves
        # uniformes em todo o lote de um POST em array (erro PGRST102).
        "descricao": f"Ciclone: {titulo_origem}" if titulo_origem and numero_titulo is None else None,
        "data_lancamento": row["fncrt_dataemissao"].isoformat() if row["fncrt_dataemissao"] else None,
        "data_vencimento": vencimento.isoformat() if vencimento else None,
        "valor_original": float(valor),
        "multa": float(row["fncrt_percentualmulta"] or 0),
        "juros_por_dia": float(row["fncrt_percentualjurodia"] or 0),
        "valor_recebido": float(valor_recebido),
        "data_de_recebimento": data_recebimento.isoformat() if data_recebimento else None,
        "dias_em_atraso": dias_atraso,
        "desconto": float(desconto),
        "status": status,
        "cliente": nome,
        "documento": documento,
        # Item 87: 2/3/5 = cheque em maos (carteira/custodia/deposito) -> o
        # cliente fica fora da carteira dos cobradores (regra no banco,
        # clientes_condicao_cheque). Sai do lote se a coluna ainda nao existir.
        "tipo_titulo_erp": row["fntti_codigo"],
        # Item 102: parte do desconto baixada como perda no CAIXA GERAL.
        "valor_perda": (
            float(perda_parte) if perda_parte > 0 and not (cancelado or agrupado) else None
        ),
        # Item 139: parte do desconto que e cheque a compensar, e a data do
        # proximo cheque.
        "valor_em_cheque": (
            float(cheque_parte)
            if cheque_parte > 0 and not (cancelado or agrupado or renegociado) else None
        ),
        "cheque_proximo_em": (
            (min(cheques_futuros) if cheques_futuros else row["cheque_proximo"]).strftime("%Y-%m-%d")
            if cheque_parte > 0 and not (cancelado or agrupado or renegociado) else None
        ),
        # Item 140: cada entrada com a sua data, e os cheques baixados um a um
        # (painel Cheques do gestor; "x" = voltou).
        "recebido_partes": recebido_partes,
        "cheques": cheques or None,
        "endereco": row["pgview_endereco"],
        "numero": row["pgview_numero"],
        "bairro": row["pgview_bairro"],
        "complemento": row["pgview_complemento"],
        "cep": row["pgview_cep"],
        "cidade": row["cidade"],
        "estado": row["pgview_estado"],
    }

    cliente = {
        "documento": documento,
        "nome": nome,
        "telefone": row["pgview_fonefixo"] or None,
        "celular": row["pgview_telefonecelular"] or None,
        "email": row["pgview_email"] or None,
        # Espelho do ERP (CAMPOS_ERP): sobrescritos a cada rodada.
        "razao_social": texto_limpo(row["pgview_nome"]),
        "contato_nome": texto_limpo(row["pgview_nomecontato"]),
        "contato_telefone": texto_limpo(row["pgview_telefonecontato"]),
        "contato_telefone2": texto_limpo(row["pgview_telefonecontato2"]),
        "vendedor_responsavel": texto_limpo(row["vendedor_nome"]),
        "regiao": texto_limpo(row["regiao_nome"]),
        "observacao_erp": texto_limpo(row["pgview_observacao"]),
        # Codigo do cliente no Ciclone (migration 20261109000001 do app). Um
        # CPF/CNPJ pode ter mais de um codigo -- juntados em
        # juntar_codigos_cliente na hora de agrupar por documento.
        "codigo_cliente_erp": str(row["pgcln_codigo"]) if row["pgcln_codigo"] is not None else None,
        # Preenchido no main (junta todos os codigos do documento).
        "ultima_baixa_cheque_erp": None,
    }

    return LinhaTransformada(banco_dados=banco_dados, cliente=cliente, fora_das_contas=fora_das_contas)


# ---------------------------------------------------------------------------
# Resolucao de id_parcela (ciclone_titulo_map)
# ---------------------------------------------------------------------------

def resolver_ids_parcela(sb: SupabaseRestClient, uuids: list[str]) -> dict:
    """Garante uma linha em ciclone_titulo_map para cada fncrt_uuid e devolve
    {fncrt_uuid: id_parcela}.

    Le o mapa que ja existe (so leitura, por faixa de id_parcela) e insere
    apenas os titulos novos. Antes era um upsert merge-duplicates dos ~36 mil
    a cada rodada so para receber o id_parcela de volta: reescrevia a tabela
    inteira (WAL, vacuum e o Disk IO do Supabase -- 02/12/2026)."""
    mapa: dict = {}
    ultimo = 0
    while True:
        pagina = sb.request("GET", "ciclone_titulo_map", params={
            "select": "fncrt_uuid,id_parcela",
            "id_parcela": f"gt.{ultimo}",
            "order": "id_parcela",
            "limit": "1000",
        })
        for linha in pagina:
            mapa[linha["fncrt_uuid"]] = linha["id_parcela"]
        if len(pagina) < 1000:
            break
        ultimo = pagina[-1]["id_parcela"]

    novos = [u for u in uuids if u not in mapa]
    for i in range(0, len(novos), LOTE):
        lote = novos[i : i + LOTE]
        resp = sb.request(
            "POST",
            "ciclone_titulo_map",
            params={"on_conflict": "fncrt_uuid", "select": "fncrt_uuid,id_parcela"},
            body=[{"fncrt_uuid": u} for u in lote],
            upsert=True,
            return_representation=True,
            ignorar_duplicados=True,
        )
        for linha in resp:
            mapa[linha["fncrt_uuid"]] = linha["id_parcela"]
        # Criado por outro processo entre a leitura e o POST: ignore-duplicates
        # nao devolve -- busca esses pelo uuid.
        faltam = [u for u in lote if u not in mapa]
        for j in range(0, len(faltam), LOTE_CONSULTA):
            pedaco = faltam[j : j + LOTE_CONSULTA]
            for linha in sb.request("GET", "ciclone_titulo_map", params={
                "select": "fncrt_uuid,id_parcela",
                "fncrt_uuid": f"in.({','.join(pedaco)})",
            }):
                mapa[linha["fncrt_uuid"]] = linha["id_parcela"]
    logger.info("ciclone_titulo_map: %d ja mapeados, %d novos", len(uuids) - len(novos), len(novos))
    return mapa


def gravar_empresas(sb: SupabaseRestClient, empresa_por_uuid: dict) -> None:
    """ciclone_titulo_map.empresa (1 = Loja 1, 2 = Loja 2, item 169): so grava
    o que falta ou mudou, e so titulo ja mapeado. E informacao de tela: sem a
    coluna ou com falha de rede, avisa e segue -- nunca derruba a rodada."""
    try:
        mudar, ultimo = [], 0
        while True:
            pagina = sb.request("GET", "ciclone_titulo_map", params={
                "select": "fncrt_uuid,id_parcela,empresa",
                "id_parcela": f"gt.{ultimo}",
                "order": "id_parcela",
                "limit": "1000",
            })
            for linha in pagina:
                empresa = empresa_por_uuid.get(linha["fncrt_uuid"])
                if empresa is not None and empresa != linha["empresa"]:
                    mudar.append({**linha, "empresa": empresa})
            if len(pagina) < 1000:
                break
            ultimo = pagina[-1]["id_parcela"]
        for i in range(0, len(mudar), LOTE):
            sb.request("POST", "ciclone_titulo_map", params={"on_conflict": "fncrt_uuid"},
                       body=mudar[i : i + LOTE], upsert=True)
        logger.info("ciclone_titulo_map: empresa gravada em %d titulos", len(mudar))
    except RuntimeError as exc:
        logger.warning("Empresa dos titulos nao gravada (migration 20261223000003 aplicada?): %s", exc)


def so_empresas() -> None:
    """--so-empresas: preenche a empresa dos titulos sem rodar a carga."""
    conn = conectar_ciclone()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT fncrt_uuid::text, pgemp_codigo FROM fn_crtitulo WHERE pgemp_codigo = ANY(%s)",
                        (list(EMPRESAS),))
            empresas = dict(cur.fetchall())
    finally:
        conn.close()
    gravar_empresas(conectar_cobranca(), empresas)


# ---------------------------------------------------------------------------
# Upsert em clientes. Duas regras, por dono do dado:
#   CAMPOS_EDITAVEIS: so preenche o que estiver vazio -- nunca sobrescreve
#     cadastro ja editado na mao pelo cobrador/gestor.
#   CAMPOS_ERP: espelho do Ciclone (migration 20261106000011 do app). Sempre
#     iguala ao ERP, inclusive apagando; corrigir esses campos e no Ciclone.
# Cliente sem nenhuma diferenca nao e regravado (erp_atualizado_em so anda
# quando algum CAMPO_ERP mudou de verdade).
# ---------------------------------------------------------------------------

CAMPOS_EDITAVEIS = ("nome", "telefone", "celular", "email")
CAMPOS_ERP = (
    "razao_social",
    "contato_nome",
    "contato_telefone",
    "contato_telefone2",
    "vendedor_responsavel",
    "regiao",
    "observacao_erp",
    "codigo_cliente_erp",
    "ultima_baixa_cheque_erp",
)

# Colunas de CAMPOS_ERP que vieram em migration posterior a 20261106000011:
# se ainda nao existirem no app, saem do upsert sem derrubar o resto.
CAMPOS_ERP_OPCIONAIS = {
    "codigo_cliente_erp": "20261109000001",
    "ultima_baixa_cheque_erp": "20261123000002",
}


def juntar_codigos_cliente(codigos: set) -> Optional[str]:
    """Codigos do Ciclone de um mesmo CPF/CNPJ, em ordem numerica, separados
    por virgula ("100123, 100456"). 1 de 1.890 documentos tem dois (medido em
    2026-11-09); o app guarda um registro por documento."""
    validos = sorted((c for c in codigos if c), key=lambda c: (len(c), c))
    return ", ".join(validos) or None


def coluna_existe(sb: SupabaseRestClient, coluna: str, tabela: str = "clientes") -> bool:
    try:
        sb.request("GET", tabela, params={"select": coluna, "limit": "1"})
        return True
    except RuntimeError:
        return False


def coluna_existe_ou_para(sb: SupabaseRestClient, coluna: str, tabela: str) -> bool:
    """Como coluna_existe, mas so "nao existe" (42703) vira False. Falha de rede
    INTERROMPE a rodada: tratar como coluna ausente mudaria valores e a rodada
    seguinte desfaria (historico falso)."""
    for tentativa in range(1, 4):
        try:
            sb.request("GET", tabela, params={"select": coluna, "limit": "1"})
            return True
        except RuntimeError as exc:
            if "42703" in str(exc):
                return False
            if tentativa == 3:
                raise
            time.sleep(10 * tentativa)


def colunas_erp_existem(sb: SupabaseRestClient) -> bool:
    """A migration do app pode ainda nao ter sido aplicada quando o script
    novo rodar (tarefa das 5h). Nesse caso o sync segue so com os campos
    antigos -- os titulos nao podem parar por causa do cadastro."""
    try:
        sb.request("GET", "clientes", params={"select": "erp_atualizado_em", "limit": "1"})
        return True
    except RuntimeError as exc:
        logger.warning(
            "clientes sem as colunas do ERP (migration 20261106000011 nao aplicada?) -- "
            "gravando so nome/telefones/email. Detalhe: %s", exc,
        )
        return False


def upsert_clientes(sb: SupabaseRestClient, clientes_por_documento: dict) -> None:
    campos_erp = CAMPOS_ERP if colunas_erp_existem(sb) else ()
    for coluna, migration in CAMPOS_ERP_OPCIONAIS.items():
        if coluna in campos_erp and not coluna_existe(sb, coluna):
            logger.warning(
                "clientes sem a coluna %s (migration %s nao aplicada?) -- seguindo sem ela.",
                coluna, migration,
            )
            campos_erp = tuple(c for c in campos_erp if c != coluna)
    fora = set(CAMPOS_ERP) - set(campos_erp)
    if fora:
        clientes_por_documento = {
            doc: {k: v for k, v in dados.items() if k not in fora}
            for doc, dados in clientes_por_documento.items()
        }
    documentos = list(clientes_por_documento.keys())
    existentes: dict = {}
    extras = (*campos_erp, "erp_atualizado_em") if campos_erp else ()
    colunas = ",".join(("documento", *CAMPOS_EDITAVEIS, *extras))
    for i in range(0, len(documentos), LOTE_CONSULTA):
        lote = documentos[i : i + LOTE_CONSULTA]
        resp = sb.request(
            "GET",
            "clientes",
            params={
                "select": colunas,
                "documento": f"in.({','.join(lote)})",
            },
        )
        for linha in resp:
            existentes[linha["documento"]] = linha

    agora = datetime.now(timezone.utc).isoformat()
    novos = []
    atualizacoes = []
    erp_alterados = 0
    for doc, dados in clientes_por_documento.items():
        atual = existentes.get(doc)
        if atual is None:
            novos.append({**dados, "erp_atualizado_em": agora} if campos_erp else dados)
            continue
        # PostgREST exige chaves uniformes em todo o lote (PGRST102), entao
        # o patch sempre leva todas as colunas -- nos campos editaveis ja
        # preenchidos, reenviamos o valor atual (sem efeito), nunca o do Ciclone.
        houve_mudanca = False
        patch = {"documento": doc}
        for campo in CAMPOS_EDITAVEIS:
            atual_valor = atual.get(campo)
            if not (atual_valor or "").strip() and dados.get(campo):
                patch[campo] = dados[campo]
                houve_mudanca = True
            else:
                patch[campo] = atual_valor
        mudou_erp = False
        for campo in campos_erp:
            patch[campo] = dados.get(campo)
            if patch[campo] != atual.get(campo):
                mudou_erp = True
        if campos_erp:
            patch["erp_atualizado_em"] = agora if mudou_erp else atual.get("erp_atualizado_em")
        if mudou_erp:
            erp_alterados += 1
        if houve_mudanca or mudou_erp:
            atualizacoes.append(patch)
    logger.info("clientes: %d com dados do ERP alterados", erp_alterados)

    for grupo, nome in ((novos, "novos"), (atualizacoes, "atualizacoes")):
        for i in range(0, len(grupo), LOTE):
            lote = grupo[i : i + LOTE]
            if lote:
                sb.request(
                    "POST",
                    "clientes",
                    params={"on_conflict": "documento"},
                    body=lote,
                    upsert=True,
                )
        logger.info("clientes: %d %s", len(grupo), nome)


# ---------------------------------------------------------------------------
# Upsert em BANCO_DADOS
# ---------------------------------------------------------------------------

def _normalizar(valor):
    """Valor comparavel entre o que o sync monta e o que o PostgREST devolve
    (numeric vem como numero, date como 'YYYY-MM-DD')."""
    if valor is None or isinstance(valor, bool):
        return valor
    if isinstance(valor, (int, float, Decimal)):
        return round(float(valor), 2)
    if isinstance(valor, list):  # jsonb: a ordem das chaves nao importa
        return json.dumps(
            [{k: _normalizar(v) for k, v in item.items()} for item in valor], sort_keys=True
        )
    return str(valor)


def carregar_atuais(sb: SupabaseRestClient, colunas: list[str]) -> dict:
    """{id_parcela: linha} das parcelas da Focco hoje no app (so leitura)."""
    atuais: dict = {}
    inicio = 0
    while True:
        resp = sb.request(
            "GET",
            "BANCO_DADOS",
            params={
                "select": ",".join(["id_parcela", *colunas]),
                "nome_da_loja": f"eq.{NOME_DA_LOJA}",
                "order": "id_parcela",
                "offset": inicio,
                "limit": 1000,
            },
        )
        for linha in resp:
            atuais[linha["id_parcela"]] = linha
        if len(resp) < 1000:
            return atuais
        inicio += 1000


# Status do Ciclone que refletem uma decisao EXPLICITA do ERP (cancelamento,
# titulo agrupado numa fatura, encerrado por renegociacao) -- sempre valem
# nesta rodada, mesmo que reduzam valor_recebido: aqui nao e "o Ciclone ainda
# nao viu o pagamento", e "o Ciclone decidiu outra coisa sobre o titulo".
STATUS_SEMPRE_VALE = {"cancelado", "agrupado", "renegociado"}

# Colunas financeiras que uma rodada normal (status em_atraso/pendente/
# recebido) nao pode regredir -- ver proteger_e_filtrar_alteradas.
COLUNAS_PROTEGIDAS = (
    "valor_recebido",
    "status",
    "data_de_recebimento",
    "desconto",
    "dias_em_atraso",
    # Fazem par com valor_recebido/desconto (item 139).
    "valor_em_cheque",
    "cheque_proximo_em",
    # Datas de cada entrada: a lista do app ja soma o pagamento lancado nele
    # (item 170); a do Ciclone nao fecharia com o valor protegido.
    "recebido_partes",
)


def carregar_parcelas_pagas_no_app(sb: SupabaseRestClient) -> set:
    """id_parcela com pagamento lancado PELO APP (recebimentos_historico com
    origem app/acordo) -- as unicas que a protecao abaixo segura."""
    ids: set = set()
    inicio = 0
    while True:
        resp = sb.request(
            "GET",
            "recebimentos_historico",
            params={
                "select": "id,id_parcela",
                "origem": "in.(app,acordo)",
                "order": "id",
                "offset": inicio,
                "limit": 1000,
            },
        )
        ids.update(r["id_parcela"] for r in resp if r.get("id_parcela") is not None)
        if len(resp) < 1000:
            return ids
        inicio += 1000


def carregar_canceladas_no_app(sb: SupabaseRestClient) -> set:
    """id_parcela de vendas canceladas no app (pelo gestor), nao reabertas e
    sem confirmacao do ERP -- RPC `parcelas_canceladas_no_app` (item 89)."""
    resp = sb.rpc("parcelas_canceladas_no_app") or []
    return {r["id_parcela"] for r in resp if r.get("id_parcela") is not None}


def segurar_canceladas_no_app(
    atuais: dict, linhas: list[dict], canceladas_no_app: Optional[set]
) -> list[dict]:
    """Item 89: parcela cancelada no app continua cancelada enquanto o Ciclone
    nao cancelar tambem -- as COLUNAS_PROTEGIDAS (status, recebido...) ficam
    como estao no app; o resto (endereco, vencimento, juros) segue o ERP.
    Quando o Ciclone mostra "cancelado", grava normalmente (confirmou).

    `canceladas_no_app=None` (falha ao ler): segura toda parcela que esta
    "Cancelado" (C maiusculo -- so o app e a SSOtica gravam assim; o Ciclone
    grava "cancelado").

    Devolve o que o ERP mostra para essas parcelas, para o painel de
    divergencias: [{"id_parcela", "status_erp": em_aberto|pago|cancelado}].
    Altera `linhas` no lugar."""
    observacoes = []
    for i, linha in enumerate(linhas):
        idp = linha["id_parcela"]
        atual = atuais.get(idp)
        if canceladas_no_app is None:
            segura = atual is not None and (atual.get("status") or "") == "Cancelado"
        else:
            segura = idp in canceladas_no_app
        if not segura:
            continue
        status_erp = linha["status"]
        observacoes.append({
            "id_parcela": idp,
            "status_erp": (
                "cancelado" if status_erp == "cancelado"
                else "pago" if status_erp == "recebido"
                else "em_aberto"
            ),
        })
        if status_erp != "cancelado" and atual is not None:
            linha_final = dict(linha)
            for col in COLUNAS_PROTEGIDAS:
                if col in linha_final:
                    linha_final[col] = atual.get(col)
            linhas[i] = linha_final
    return observacoes


def proteger_e_filtrar_alteradas(
    atuais: dict, linhas: list[dict], pagas_no_app: Optional[set] = None,
    fora_das_contas: frozenset = frozenset(),
) -> tuple[list[dict], list[dict]]:
    """Decide o que de fato grava em BANCO_DADOS nesta rodada.

    Caso real 2026-11-18 (cliente Ciclone 100116): o cobrador registra o
    pagamento no app (`process_payment` grava valor_recebido/status direto em
    BANCO_DADOS); o Ciclone ainda nao tinha a baixa lancada; a rodada
    seguinte do sync viu saldo aberto no ERP e desfez o pagamento do app sem
    aviso -- o titulo voltou a aparecer pro cobrador cobrar de novo. Esta
    funcao fecha essa lacuna: uma rodada normal (status em_atraso/pendente/
    recebido) nunca pode BAIXAR valor_recebido do que ja esta gravado; so
    aplica a versao do Ciclone quando ela iguala ou supera o valor atual.
    Titulo protegido continua recebendo as colunas NAO financeiras do Ciclone
    (endereco, multa, juros, vencimento etc.) normalmente -- so o grupo
    COLUNAS_PROTEGIDAS fica como estava.

    status em STATUS_SEMPRE_VALE (cancelado/agrupado/renegociado) nunca e
    protegido: e uma decisao explicita do ERP, nao "o Ciclone ainda nao viu".
    Se o Ciclone nunca bater com o que o app registrou (ex.: cobrador errou o
    cliente), o titulo fica protegido indefinidamente -- so um estorno manual
    (tela de correcao, item 62) desfaz; por isso cada protecao e logada pro
    gestor poder conferir, nunca fica silenciosa.

    Tambem resolve o que `linhas_alteradas` (antiga) fazia: so grava o que
    realmente mudou em relacao ao app -- regravar ~36 mil linhas iguais a
    cada rodada disparava um evento realtime por linha para cada tela aberta
    (item 65).

    So protege parcela com pagamento lancado pelo app (`pagas_no_app`, item
    87, 2026-11-23). Caso real: o financeiro baixou um cheque no cliente
    errado e estornou no Ciclone -- o recebido tinha vindo do PROPRIO ERP,
    entao o estorno precisa valer no app (sem isso o titulo ficava com o
    recebido falso para sempre). `pagas_no_app=None` (falha ao carregar) =
    protege tudo, como antes.

    Devolve (linhas_para_gravar, titulos_protegidos_para_log).
    """
    if not linhas:
        return linhas, []
    colunas = [c for c in linhas[0] if c != "id_parcela"]
    alteradas = []
    protegidos = []
    for linha in linhas:
        atual = atuais.get(linha["id_parcela"])
        linha_final = linha
        if (
            atual is not None
            # Item 175: "fora das contas" e so falta de prova de pagamento; o
            # pagamento lancado pelo app e a prova, entao ele vale.
            and (linha["status"] not in STATUS_SEMPRE_VALE or linha["id_parcela"] in fora_das_contas)
            and (pagas_no_app is None or linha["id_parcela"] in pagas_no_app)
        ):
            recebido_atual = como_decimal(atual.get("valor_recebido"))
            recebido_novo = como_decimal(linha["valor_recebido"])
            if recebido_novo + Decimal("0.01") < recebido_atual:
                protegidos.append({
                    "id_parcela": linha["id_parcela"],
                    "documento": linha["documento"],
                    "cliente": linha["cliente"],
                    "valor_recebido_app": float(recebido_atual),
                    "valor_recebido_ciclone_agora": float(recebido_novo),
                    "status_ciclone_agora": linha["status"],
                })
                linha_final = dict(linha)
                for col in COLUNAS_PROTEGIDAS:
                    if col in linha_final:
                        linha_final[col] = atual.get(col)
                # valor_perda e parte do desconto: com o desconto do app
                # mantido, a perda nao pode passar dele (caso 18/12: parcela
                # com entrada de acordo lancada no app e baixa PERCAS no
                # Ciclone ficava com recebido cheio E perda cheia).
                if linha_final.get("valor_perda") is not None:
                    teto = como_decimal(linha_final.get("desconto"))
                    if como_decimal(linha_final["valor_perda"]) > teto:
                        linha_final["valor_perda"] = float(teto) if teto > 0 else None
        if atual is None or any(
            _normalizar(linha_final[c]) != _normalizar(atual.get(c)) for c in colunas
        ):
            alteradas.append(linha_final)
    logger.info(
        "BANCO_DADOS: %d de %d linhas vao ser gravadas (iguais ao app nao sao regravadas)",
        len(alteradas), len(linhas),
    )
    return alteradas, protegidos


def upsert_banco_dados(sb: SupabaseRestClient, linhas: list[dict]) -> None:
    for i in range(0, len(linhas), LOTE):
        lote = linhas[i : i + LOTE]
        sb.request(
            "POST",
            "BANCO_DADOS",
            params={"on_conflict": "id_parcela"},
            body=lote,
            upsert=True,
        )
        logger.info("BANCO_DADOS: %d/%d gravados", min(i + LOTE, len(linhas)), len(linhas))


# ---------------------------------------------------------------------------
# Renegociacoes (ciclone_renegociacoes / ciclone_renegociacao_titulos)
# ---------------------------------------------------------------------------

def _dinheiro(valor) -> Optional[float]:
    return None if valor is None else float(como_decimal(valor).quantize(Decimal("0.01")))


def montar_renegociacoes(renegociacoes: list[dict], mapa_ids: dict, documento_por_uuid: dict):
    """Traduz para o app: uuid do Ciclone -> id_parcela, cliente -> documento.
    Renegociacao sem nenhuma origem conhecida pelo app (conta interna, cliente
    sem CPF/CNPJ, --limit) e pulada inteira -- os itens tem FK para BANCO_DADOS."""
    cabecalhos, itens, puladas = [], [], 0
    for r in renegociacoes:
        origens = [o for o in r["origens"] if str(o["fncrt_uuid"]) in mapa_ids]
        documento = next(
            (documento_por_uuid[str(o["fncrt_uuid"])] for o in origens if str(o["fncrt_uuid"]) in documento_por_uuid),
            None,
        )
        if not origens or not documento or not r["novo_documento"] or not r["data_baixa"]:
            puladas += 1
            continue
        baixa = str(r["baixa_uuid"])
        cabecalhos.append({
            "baixa_uuid": baixa,
            "novo_documento": str(r["novo_documento"]).strip(),
            "documento": documento,
            "data_baixa": r["data_baixa"].isoformat(),
            "situacao": "ativa" if (r["situacao"] or "").strip() == "B" else "cancelada",
            "valor_renegociado": _dinheiro(r["valor_renegociado"]),
            "valor_total_baixa": _dinheiro(r["valor_total_baixa"]),
        })
        # PostgREST exige as mesmas chaves em todo o lote (PGRST102).
        for o in origens:
            itens.append({
                "baixa_uuid": baixa, "id_parcela": mapa_ids[str(o["fncrt_uuid"])], "papel": "origem",
                "principal": _dinheiro(o["principal"]), "juros": _dinheiro(o["juros"]),
                "multa": _dinheiro(o["multa"]), "desconto": _dinheiro(o["desconto"]),
                "parcela": None, "data_vencimento": None, "valor": None,
            })
        for g in r["gerados"]:
            id_parcela = mapa_ids.get(str(g["fncrt_uuid"]))
            if id_parcela is None:
                continue
            itens.append({
                "baixa_uuid": baixa, "id_parcela": id_parcela, "papel": "gerado",
                "principal": None, "juros": None, "multa": None, "desconto": None,
                "parcela": g["parcela"],
                "data_vencimento": g["data_vencimento"].isoformat() if g["data_vencimento"] else None,
                "valor": _dinheiro(g["valor"]),
            })
    return cabecalhos, itens, puladas


def gravar_renegociacoes(sb: SupabaseRestClient, cabecalhos: list[dict], itens: list[dict]) -> None:
    for i in range(0, len(cabecalhos), LOTE):
        sb.request("POST", "ciclone_renegociacoes", params={"on_conflict": "baixa_uuid"},
                   body=cabecalhos[i : i + LOTE], upsert=True)
    for i in range(0, len(itens), LOTE):
        sb.request("POST", "ciclone_renegociacao_titulos",
                   params={"on_conflict": "baixa_uuid,id_parcela,papel"},
                   body=itens[i : i + LOTE], upsert=True)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="so mostra o resumo, nao grava nada")
    parser.add_argument("--limit", type=int, default=None, help="limita a N titulos (teste)")
    parser.add_argument("--so-empresas", action="store_true",
                        help="so preenche a empresa (Loja 1/2) dos titulos, sem rodar a carga")
    parser.add_argument("--so-juros", action="store_true",
                        help="so preenche os juros pagos (coluna Juros), sem rodar a carga")
    args = parser.parse_args()

    configurar_log()
    if args.so_empresas:
        so_empresas()
        return
    if args.so_juros:
        so_juros()
        return
    hoje = date.today()

    # Antes do Ciclone: a classificacao das baixas do CAIXA GERAL entra na
    # query dos titulos. So leitura -- vale tambem no --dry-run.
    logger.info("Conectando ao Supabase do Cobranca...")
    sb = conectar_cobranca()
    baixas_classificadas = carregar_baixas_classificadas(sb)
    logger.info(
        "Baixas do Caixa Geral classificadas: %d perda, %d renegociado, %d dinheiro, %d fora",
        *(len(baixas_classificadas[c]) for c in ("perda", "renegociado", "dinheiro", "fora")),
    )

    # Item 139: sem as colunas do cheque (migration 20261211000003) o corte vai
    # para o fim dos tempos -- cheque futuro segue como recebido, como antes,
    # em vez de virar um "desconto" sem explicacao na tela.
    separa_cheque = coluna_existe_ou_para(sb, "cheque_proximo_em", "BANCO_DADOS")
    if not separa_cheque:
        logger.warning(
            "BANCO_DADOS sem valor_em_cheque (migration 20261211000003 nao aplicada?) "
            "-- cheque a compensar segue contado como recebido."
        )

    # Item 140: entradas por data e cheque devolvido (migration 20261211000004).
    tem_partes = separa_cheque and coluna_existe_ou_para(sb, "recebido_partes", "BANCO_DADOS")
    cheques_devolvidos = carregar_cheques_devolvidos(sb) if tem_partes else set()

    logger.info("Conectando ao Ciclone...")
    conn_erp = conectar_ciclone()
    try:
        adicionar_renegociados_outra_empresa(conn_erp, baixas_classificadas)
        classificar_caixa_geral(conn_erp, baixas_classificadas)
        logger.info("Extraindo titulos (empresas %s)...", EMPRESAS)
        linhas_erp = extrair_titulos(
            conn_erp, baixas_classificadas, hoje if separa_cheque else date.max, limit=args.limit
        )
        marcar_entradas_outra_empresa(conn_erp, linhas_erp, baixas_classificadas)
        if tem_partes:
            anexar_partes(conn_erp, linhas_erp, baixas_classificadas, cheques_devolvidos)
        juros = extrair_juros(conn_erp, baixas_classificadas, cheques_devolvidos, hoje)
        logger.info("Extraindo renegociacoes...")
        renegociacoes = extrair_renegociacoes(conn_erp)
        logger.info("Extraindo ultima baixa em cheque por cliente...")
        ultima_cheque = extrair_ultima_baixa_cheque(conn_erp)
        avisar_codigos_internos_devendo(conn_erp)
    finally:
        conn_erp.close()
    logger.info("%d titulos extraidos do Ciclone", len(linhas_erp))
    logger.info(
        "%d renegociacoes (%d ativas), %d titulos de origem, %d gerados",
        len(renegociacoes),
        sum(1 for r in renegociacoes if (r["situacao"] or "").strip() == "B"),
        sum(len(r["origens"]) for r in renegociacoes),
        sum(len(r["gerados"]) for r in renegociacoes),
    )

    transformadas = []
    sem_documento = 0
    for row in linhas_erp:
        t = transformar(row, hoje)
        if t is None:
            sem_documento += 1
            continue
        transformadas.append(t)

    resumo: dict = {}
    for t in transformadas:
        resumo[t.banco_dados["status"]] = resumo.get(t.banco_dados["status"], 0) + 1

    logger.info("Resumo por status: %s", resumo)
    valores: dict = {}
    for t in transformadas:
        bd = t.banco_dados
        v = valores.setdefault(bd["status"], {"original": 0.0, "recebido": 0.0, "desconto": 0.0})
        v["original"] += bd["valor_original"]
        v["recebido"] += bd["valor_recebido"]
        v["desconto"] += bd["desconto"]
    logger.info(
        "Valores por status: %s",
        {s: {k: round(x, 2) for k, x in v.items()} for s, v in sorted(valores.items())},
    )
    perdas = [t.banco_dados["valor_perda"] for t in transformadas if t.banco_dados.get("valor_perda")]
    logger.info(
        "Baixado como perda (Caixa Geral + PERCAS): %d titulos, %.2f", len(perdas), sum(perdas)
    )
    cheques = [t.banco_dados["valor_em_cheque"] for t in transformadas if t.banco_dados.get("valor_em_cheque")]
    logger.info("Em cheque, a compensar: %d titulos, %.2f", len(cheques), sum(cheques))
    f_com_saldo = sum(
        1 for r in linhas_erp
        if (r["fncrt_situacao"] or "").strip() == "F" and como_decimal(r["fncrt_saldo"]) > 0
    )
    if f_com_saldo:
        logger.warning(
            "%d titulo(s) com situacao 'F' e saldo > 0 -- tratados como em aberto; conferir no Ciclone.",
            f_com_saldo,
        )
    logger.info("Sem CPF/CNPJ valido (ignorados): %d", sem_documento)

    # Mesmo CPF/CNPJ em mais de um codigo de cliente do Ciclone (cadastro
    # duplicado): o app tem um cadastro por documento, entao vale o ULTIMO na
    # ordem da query (maior pgcln_codigo). So registra quantos divergem.
    cadastros_por_doc: dict = {}
    for t in transformadas:
        cadastros_por_doc.setdefault(t.cliente["documento"], set()).add(
            tuple(t.cliente.get(c) for c in ("nome", *CAMPOS_ERP))
        )
    divergentes = sum(1 for v in cadastros_por_doc.values() if len(v) > 1)
    if divergentes:
        logger.info(
            "%d documento(s) com mais de um cadastro diferente no Ciclone -- vale o de maior codigo",
            divergentes,
        )

    if args.dry_run:
        # Simula a traducao das renegociacoes sem id_parcela real (0 = placeholder).
        documento_por_uuid = {t.banco_dados["codigo_externo"]: t.banco_dados["documento"] for t in transformadas}
        cab, itens, puladas = montar_renegociacoes(
            renegociacoes, {u: 0 for u in documento_por_uuid}, documento_por_uuid
        )
        logger.info(
            "DRY RUN renegociacoes: %d gravaveis (%d ativas), %d origens, %d gerados, %d puladas",
            len(cab), sum(1 for c in cab if c["situacao"] == "ativa"),
            sum(1 for i in itens if i["papel"] == "origem"),
            sum(1 for i in itens if i["papel"] == "gerado"), puladas,
        )
        if cab:
            logger.info("Exemplo de renegociacao: %s", cab[0])
        logger.info("--- DRY RUN: amostra das 5 primeiras linhas transformadas ---")
        for t in transformadas[:5]:
            logger.info(t.banco_dados)
        logger.info("--- DRY RUN: amostra de cadastros (razao social diferente do fantasia) ---")
        amostra = [t.cliente for t in transformadas if t.cliente["razao_social"] != t.cliente["nome"]]
        for c in list({c["documento"]: c for c in amostra}.values())[:3]:
            logger.info(c)
        logger.info("Nenhuma escrita feita (dry-run).")
        return

    uuids =[t.banco_dados["codigo_externo"] for t in transformadas]
    logger.info("Resolvendo id_parcela para %d titulos...", len(uuids))
    mapa_ids = resolver_ids_parcela(sb, uuids)
    gravar_empresas(sb, {str(r["fncrt_uuid"]): r["pgemp_codigo"] for r in linhas_erp})
    gravar_juros(sb, juros, mapa_ids)

    clientes_por_documento = {}
    codigos_por_documento: dict = {}
    linhas_banco_dados = []
    fora_ids: set = set()
    for t in transformadas:
        id_parcela = mapa_ids.get(t.banco_dados["codigo_externo"])
        if id_parcela is None:
            logger.warning("id_parcela nao resolvido para %s, pulando", t.banco_dados["codigo_externo"])
            continue
        linha = dict(t.banco_dados)
        linha["id_parcela"] = id_parcela
        if t.fora_das_contas:
            fora_ids.add(id_parcela)
        linhas_banco_dados.append(linha)
        doc = t.cliente["documento"]
        clientes_por_documento[doc] = t.cliente
        codigos_por_documento.setdefault(doc, set()).add(t.cliente.get("codigo_cliente_erp"))
    # O ultimo titulo lido de cada documento define o cadastro; o codigo do
    # Ciclone, porem, junta todos os codigos daquele CPF/CNPJ.
    for doc, cliente in clientes_por_documento.items():
        datas_cheque = [
            ultima_cheque[c] for c in codigos_por_documento.get(doc, set())
            if c and ultima_cheque.get(c)
        ]
        clientes_por_documento[doc] = {
            **cliente,
            "codigo_cliente_erp": juntar_codigos_cliente(codigos_por_documento.get(doc, set())),
            "ultima_baixa_cheque_erp": max(datas_cheque).isoformat() if datas_cheque else None,
        }

    logger.info("Gravando %d clientes...", len(clientes_por_documento))
    upsert_clientes(sb, clientes_por_documento)

    # Item 87: tipo_titulo_erp veio na migration 20261123000002 -- se ainda
    # nao foi aplicada, os titulos seguem sem ele (nada para).
    if linhas_banco_dados and not coluna_existe(sb, "tipo_titulo_erp", "BANCO_DADOS"):
        logger.warning(
            "BANCO_DADOS sem a coluna tipo_titulo_erp (migration 20261123000002 nao "
            "aplicada?) -- seguindo sem ela."
        )
        for linha in linhas_banco_dados:
            linha.pop("tipo_titulo_erp", None)
    # Item 102: valor_perda veio na migration 20261130000006.
    if linhas_banco_dados and not coluna_existe(sb, "valor_perda", "BANCO_DADOS"):
        logger.warning(
            "BANCO_DADOS sem a coluna valor_perda (migration 20261130000006 nao "
            "aplicada?) -- seguindo sem ela."
        )
        for linha in linhas_banco_dados:
            linha.pop("valor_perda", None)
    if not separa_cheque:
        for linha in linhas_banco_dados:
            linha.pop("valor_em_cheque", None)
            linha.pop("cheque_proximo_em", None)
    if not tem_partes:
        for linha in linhas_banco_dados:
            linha.pop("recebido_partes", None)
            linha.pop("cheques", None)

    colunas_banco_dados = (
        [c for c in linhas_banco_dados[0] if c != "id_parcela"] if linhas_banco_dados else []
    )
    try:
        atuais_banco_dados = carregar_atuais(sb, colunas_banco_dados) if colunas_banco_dados else {}
    except Exception as exc:  # noqa: BLE001 -- cai no caminho "gravar tudo, sem protecao" (atuais={})
        logger.error(
            "Nao foi possivel comparar com o app (%s); gravando todas as linhas SEM a "
            "protecao contra regressao de pagamento do app.", exc,
        )
        atuais_banco_dados = {}
    try:
        pagas_no_app = carregar_parcelas_pagas_no_app(sb)
        logger.info("%d parcela(s) com pagamento lancado pelo app (protegidas)", len(pagas_no_app))
    except RuntimeError as exc:
        logger.error(
            "Nao foi possivel ler os pagamentos do app (%s); protegendo TODAS as "
            "parcelas contra reducao de recebido nesta rodada.", exc,
        )
        pagas_no_app = None
    try:
        canceladas_no_app = carregar_canceladas_no_app(sb)
        logger.info("%d parcela(s) canceladas no app aguardando o Ciclone", len(canceladas_no_app))
    except RuntimeError as exc:
        logger.error(
            "Nao foi possivel ler as vendas canceladas no app (%s); segurando toda "
            "parcela com status 'Cancelado' nesta rodada.", exc,
        )
        canceladas_no_app = None
    conferencia_cancelamento = segurar_canceladas_no_app(
        atuais_banco_dados, linhas_banco_dados, canceladas_no_app
    )
    em_aberto_no_erp = sum(1 for o in conferencia_cancelamento if o["status_erp"] != "cancelado")
    if em_aberto_no_erp:
        logger.warning(
            "%d parcela(s) cancelada(s) no app seguem abertas/pagas no Ciclone "
            "(mantidas canceladas; ver painel de divergencias)", em_aberto_no_erp,
        )
    alteradas, protegidos = proteger_e_filtrar_alteradas(
        atuais_banco_dados, linhas_banco_dados, pagas_no_app, frozenset(fora_ids)
    )
    if protegidos:
        logger.warning(
            "%d titulo(s) com pagamento do app protegido contra esta rodada do Ciclone "
            "(Ciclone ainda nao bateu, nao foi sobrescrito): %s",
            len(protegidos), protegidos,
        )
    logger.info("Gravando %d linhas em BANCO_DADOS...", len(alteradas))
    upsert_banco_dados(sb, alteradas)

    # Item 89: o que o Ciclone mostra para as vendas canceladas no app
    # (confirma ou mantem a divergencia). Falha nao derruba o sync.
    if conferencia_cancelamento:
        try:
            n = sb.rpc(
                "registrar_conferencia_cancelamento",
                {"p_erp": "ciclone", "p_itens": conferencia_cancelamento},
            )
            logger.info("Conferencia de cancelamento: %s venda(s) atualizada(s)", n)
        except RuntimeError as exc:
            logger.error("Falha ao registrar a conferencia de cancelamento: %s", exc)

    # Item 87: cheque em carteira que chegou nesta rodada tira o cliente do
    # cobrador agora, sem esperar a rotina das 7h. Falha nao derruba o sync
    # (a rotina das 7h faz o mesmo).
    try:
        retirados = sb.rpc("retirar_clientes_cheque_da_carteira")
        logger.info("Condicao de cheque: %s cliente(s) retirado(s) de cobrador", retirados)
    except RuntimeError as exc:
        logger.error("Falha ao retirar clientes em condicao de cheque: %s", exc)

    # Depois do BANCO_DADOS: os itens tem FK para ele. Falha aqui nao desfaz
    # nem invalida a carga dos titulos -- loga e segue (proxima rodada refaz,
    # o upsert e idempotente).
    documento_por_uuid = {
        t.banco_dados["codigo_externo"]: t.banco_dados["documento"] for t in transformadas
    }
    cabecalhos, itens, puladas = montar_renegociacoes(renegociacoes, mapa_ids, documento_por_uuid)
    logger.info(
        "Gravando %d renegociacoes e %d titulos de renegociacao (%d puladas: sem titulo conhecido pelo app)...",
        len(cabecalhos), len(itens), puladas,
    )
    try:
        gravar_renegociacoes(sb, cabecalhos, itens)
    except RuntimeError as exc:
        logger.error("Falha ao gravar renegociacoes (titulos ja gravados): %s", exc)
        logger.info("Sincronizacao concluida COM ERRO nas renegociacoes.")
        sys.exit(1)

    logger.info("Sincronizacao concluida.")


if __name__ == "__main__":
    main()
