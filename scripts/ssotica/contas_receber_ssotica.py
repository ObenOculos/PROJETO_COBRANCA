#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Contas a receber da SSÓtica -> planilhas BD_Contasareceber_*.xlsx (Power BI)
e, na etapa seguinte, -> BANCO_DADOS do Sistema de Cobrança.

Substitui, sem navegador, a cadeia que rodava toda noite em
Empresa_Oben\\Financeiro\\Despesas_e_Receitas\\SSÓTICA (tarefa "Python Óticas"):
  1. 11 scripts Selenium (1_Exxlab.py ... 11_Messejana.py): relatório
     Financeiro > Contas a receber, Situação = Em aberto + Pago, Tipo do
     período = Lançamento, exportado por ano;
  2. Download_Temporário\\Renomear_Aba_*.py: limpa a planilha, junta os anos,
     garante celular/email, tira linhas repetidas, aba "BD";
  3. Banco_Dados\\Organizar_Colunas.py: tira SUPRIMENTO/H-001, põe Apelido e
     CPF faltante (CLIENTES_E_APELIDO.xlsx do Dropbox), ordena as colunas;
  4. Banco_Dados\\Enviar_Para_Ciclone.py: copia para o \\\\ciclone (Power BI).
Os nomes de arquivo, as colunas e a aba continuam os mesmos.

Como a tela faz: GET no relatório (pega o formulário com o _token) -> POST do
filtro em /periodo/escolher-periodo -> GET em /exportar (devolve o .xlsx do
filtro guardado na sessão). Baixa por semestre (o Crateus Ext já precisava
disso por tamanho).

Uso:
    python scripts/ssotica/contas_receber_ssotica.py                    # todas as lojas -> saida/contas_receber/
    python scripts/ssotica/contas_receber_ssotica.py --loja LQobRo      # uma loja
    python scripts/ssotica/contas_receber_ssotica.py --leve             # só o que pode ter mudado (ver "Carga leve")
    python scripts/ssotica/contas_receber_ssotica.py --destino "\\\\ciclone\\Power BI - FoccoBrasil\\Oticas Luana\\Contas a Receber"
"""
import argparse
import io
import json
import re
import logging
import shutil
import sys
import time
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path

import openpyxl
import pandas as pd
import requests
from bs4 import BeautifulSoup

from cancelados_ssotica import (BASE_URL, SAIDA, LojaBloqueada, SSOtica, checar_bloqueio,
                                config_supabase, credenciais_ssotica)

log = logging.getLogger("contas_receber_ssotica")

DESTINO_PADRAO = SAIDA / "contas_receber"
DESTINO_POWER_BI = Path(r"\\ciclone\Power BI - FoccoBrasil\Oticas Luana\Contas a Receber")
ARQUIVO_APELIDOS = Path(
    r"C:\Users\User\Dropbox\5. DNA COBRANÇA GERAL\Cobrança_Focco\Arquivos_Atualizados"
    r"\4 - Relação_Óticas_CPF\CLIENTES_E_APELIDO.xlsx"
)


@dataclass
class Loja:
    cod: str            # empresa na SSÓtica
    arquivo: str        # nome do .xlsx (sem extensão)
    inicio: date        # 1º lançamento baixado
    fim: date | None = None          # último lançamento (None = hoje)
    nome: str | None = None          # sobrescreve "Nome da Loja"
    por_ano: bool = False            # um arquivo por ano (<arquivo>_<ano>.xlsx)
    app: bool = True                 # também vai para o Sistema de Cobrança


# Mesma configuração dos scripts antigos (START_YEAR / START_DATE / END_DATE).
# PzBXYZ é uma empresa só na SSÓtica que foi "Itapipoca Ext" e virou
# "Messejana": até 15/10/2025 vai para o arquivo da Itapipoca Ext (com o nome
# antigo), depois para o da Messejana. Os scripts antigos começavam a Messejana
# em 29/10/2025; aqui começa em 16/10 para não deixar buraco (o log avisa se
# houver lançamento nesse intervalo).
LOJAS_CR: list[Loja] = [
    Loja("PDANkX", "BD_Contasareceber_exxlab", date(2024, 1, 1), app=False),  # laboratório: só Power BI
    Loja("LOpApm", "BD_Contasareceber_LojaPoranga", date(2024, 1, 1)),
    Loja("LDAdyO", "BD_Contasareceber_lojaCrateus", date(2022, 1, 1)),
    Loja("PKrOJP", "BD_Contasareceber_ExternaCrateus", date(2021, 1, 1), por_ano=True),
    Loja("PKKWkj", "BD_Contasareceber_LojaIndependencia", date(2024, 1, 1)),
    Loja("PbllBO", "BD_Contasareceber_lojaItapipoca", date(2021, 1, 1)),
    Loja("PzBXYZ", "BD_Contasareceber_ExternaItapipoca", date(2022, 1, 1), fim=date(2025, 10, 15),
         nome="Oticas Luana Itapipoca Ext"),
    Loja("MWbgWv", "BD_Contasareceber_NovoOriente", date(2021, 1, 1)),
    Loja("PwrbRL", "BD_Contasareceber_LojaEusebio", date(2021, 1, 1)),
    Loja("LQobRo", "BD_Contasareceber_Quiterianopolis", date(2025, 1, 1)),
    Loja("PzBXYZ", "BD_Contasareceber_Messejana", date(2025, 10, 16)),
]

COLUNAS_PADRAO = [
    "Nome da Loja", "Data Lançamento", "Data Vencimento", "Valor Original", "Valor Reajustado",
    "Multa", "Juros por dia", "Multa aplicada", "Juros aplicado", "Valor Recebido",
    "Data de Recebimento", "Dias Em Atraso", "Dias Carência", "Desconto", "Acréscimo",
    "Multa Paga", "Juros Pago", "Tipo de Cobrança", "Número Titulo", "Parcela", "ID Parcela",
    "Status", "Cliente", "Apelido", "Documento", "Endereço", "Número", "Bairro", "Complemento",
    "CEP", "Cidade", "Estado", "Obs", "Código Externo", "Descrição", "Venda Nº", "Convenio",
    "telefone", "celular", "celular1", "celular2", "celular3", "email",
]
COLUNAS_TEXTO = [
    "Tipo de Cobrança", "Status", "Cliente", "Apelido", "Documento", "Endereço", "Número", "Bairro",
    "Complemento", "CEP", "Cidade", "Estado", "Obs", "Descrição", "telefone", "celular", "celular1",
    "celular2", "celular3", "email",
]
TITULOS_FORA = {"SUPRIMENTO", "H-001"}   # "Número Titulo" que não é conta a receber


# ---------------------------------------------------------------------------
# Download
# ---------------------------------------------------------------------------

def _campos_do_form(form) -> list[tuple[str, str]]:
    """O que o navegador enviaria do formulário (inputs + opções selecionadas)."""
    campos = []
    for el in form.find_all(["input", "select", "textarea"]):
        nome = el.get("name")
        if not nome or el.get("type") in ("submit", "button", "file"):
            continue
        if el.name == "select":
            for op in el.find_all("option"):
                if op.has_attr("selected"):
                    campos.append((nome, op.get("value", "")))
        elif el.get("type") in ("checkbox", "radio"):
            if el.has_attr("checked"):
                campos.append((nome, el.get("value", "on")))
        else:
            campos.append((nome, el.get("value", "")))
    return campos


SEM_REGISTROS = ("nenhum registro", "nenhum resultado", "nenhuma conta", "não há", "nao ha",
                 "sem registros", "nada encontrado", "não foram encontrad", "nenhum dado",
                 "number of sheets is 0")  # relatório vazio: "...out of bounds index: 0. The actual number of sheets is 0."


def exportar(ss: SSOtica, cod: str, ini: date, fim: date,
             situacoes: tuple[str, ...] = ("AP", "PG"), tipo_periodo: str = "L") -> bytes | None:
    """tipo_periodo: L = Lançamento, P = Pagamento, R = Renegociação (V e C também existem)."""
    base = f"{BASE_URL}/relatorios/{cod}/financeiro/contas-a-receber"
    pagina = ss._req("GET", base)
    form = BeautifulSoup(pagina.text, "lxml").find("form", id="formFilter")
    if form is None:
        checar_bloqueio(pagina.text, cod)
        raise RuntimeError(f"Relatório de contas a receber da loja {cod} não abriu (sessão caiu?).")
    trocar = {"filterForm[situacao][]", "filterForm[tipoPeriodo]", "filterForm[groupBy]",
              "filterForm[empresa]", "filterForm[inicioPeriodo]", "filterForm[fimPeriodo]", "comando"}
    dados = [(k, v) for k, v in _campos_do_form(form) if k not in trocar]
    dados += [
        ("filterForm[empresa]", cod),
        # AP = Em aberto, PG = Pago (as outras opções do filtro: RE, MjlVAL)
        *[("filterForm[situacao][]", sit) for sit in situacoes],
        ("filterForm[tipoPeriodo]", tipo_periodo),
        ("filterForm[groupBy]", "vendedor"),     # Vendedor >> Formas de Pagamento
        ("filterForm[inicioPeriodo]", ini.strftime("%d/%m/%Y")),
        ("filterForm[fimPeriodo]", fim.strftime("%d/%m/%Y")),
        ("comando", "screen"),
    ]
    ss._req("POST", f"{base}/periodo/escolher-periodo", data=dados)
    r = ss._req("GET", f"{base}/exportar")
    if r.content.startswith(b"PK"):
        return r.content
    # Período sem lançamentos: a SSÓtica devolve a página em vez da planilha.
    SAIDA.mkdir(parents=True, exist_ok=True)
    pagina_erro = SAIDA / f"exportacao_{cod}_{ini:%Y%m%d}_{fim:%Y%m%d}.html"
    pagina_erro.write_bytes(r.content)
    texto = BeautifulSoup(r.text, "lxml").get_text(" ", strip=True).lower()
    if any(m in texto for m in SEM_REGISTROS):
        log.info("   %s %s..%s: sem lançamentos", cod, ini, fim)
        pagina_erro.unlink()
        return None
    raise RuntimeError(f"Exportação da loja {cod} ({ini}..{fim}) não veio como planilha "
                       f"(content-type {r.headers.get('content-type')}). Página salva em {pagina_erro}")


def semestres(ini: date, fim: date) -> list[tuple[date, date]]:
    faixas = []
    for ano in range(ini.year, fim.year + 1):
        for a, b in ((date(ano, 1, 1), date(ano, 6, 30)), (date(ano, 7, 1), date(ano, 12, 31))):
            a, b = max(a, ini), min(b, fim)
            if a <= b:
                faixas.append((a, b))
    return faixas


def ler_planilha(conteudo: bytes) -> pd.DataFrame:
    """Planilha exportada -> DataFrame com o cabeçalho certo (a exportação
    traz linhas de título antes do cabeçalho)."""
    wb = openpyxl.load_workbook(io.BytesIO(conteudo), read_only=True, data_only=True)
    linhas = [list(r) for r in wb.active.iter_rows(values_only=True)]
    wb.close()
    i_cab = next((i for i, r in enumerate(linhas)
                  if any(str(c).strip() == "ID Parcela" for c in r if c is not None)), None)
    if i_cab is None:
        if not any(any(c not in (None, "") for c in r) for r in linhas):
            return pd.DataFrame()
        raise RuntimeError("Planilha da SSÓtica sem a coluna 'ID Parcela' (formato mudou?).")
    cab = [str(c).strip() if c is not None else "" for c in linhas[i_cab]]
    dados = [r for r in linhas[i_cab + 1:] if any(c not in (None, "") for c in r)]
    df = pd.DataFrame(dados, columns=cab)
    df = df.loc[:, [c for c in df.columns if c]]          # sem colunas sem nome
    return df.dropna(axis=1, how="all") if df.empty else df


# ---------------------------------------------------------------------------
# Tratamento (o que Renomear_Aba_* + Organizar_Colunas faziam)
# ---------------------------------------------------------------------------

class Apelidos:
    """Apelido e CPF faltante por (CPF + loja), com (nome + loja) de reserva --
    mesma regra do Organizar_Colunas.py."""

    def __init__(self, caminho: Path):
        self.por_doc: dict[str, tuple] = {}
        self.por_nome: dict[str, tuple] = {}
        if not caminho.exists():
            log.warning("Arquivo de apelidos não encontrado (%s): planilhas sem Apelido.", caminho)
            return
        df = pd.read_excel(caminho, engine="openpyxl")
        for _, r in df.iterrows():
            apelido = r.get("Apelido / Nome Fantasia")
            apelido = None if pd.isna(apelido) else apelido
            cpf = r.get("Documento")
            cpf = None if pd.isna(cpf) else cpf
            loja = self._n(r.get("Cadastrado Em"))
            for indice, chave in ((self.por_doc, self._n(cpf)), (self.por_nome, self._n(r.get("Nome / Razão Social")))):
                if not chave or not loja:
                    continue
                k = f"{chave}|||{loja}"
                if k not in indice:
                    indice[k] = (apelido, cpf)
                elif self._valido(cpf) and not self._valido(indice[k][1]):
                    indice[k] = (apelido or indice[k][0], cpf)

    @staticmethod
    def _n(t) -> str:
        return "" if t is None or (isinstance(t, float) and pd.isna(t)) or t == "" else str(t).strip().upper()

    @staticmethod
    def _valido(cpf) -> bool:
        return cpf not in (None, "") and not str(cpf).strip().startswith("000.000")

    def buscar(self, documento, nome, loja) -> tuple:
        loja = self._n(loja)
        for indice, chave in ((self.por_doc, self._n(documento)), (self.por_nome, self._n(nome))):
            if chave and loja and f"{chave}|||{loja}" in indice:
                return indice[f"{chave}|||{loja}"]
        return None, None

    def aplicar(self, df: pd.DataFrame) -> pd.DataFrame:
        if not self.por_doc and not self.por_nome:
            return df
        apelidos, docs = [], []
        for _, r in df.iterrows():
            ap, cpf = self.buscar(r.get("Documento"), r.get("Cliente"), r.get("Nome da Loja"))
            atual = r.get("Apelido")
            apelidos.append(atual if not _vazio(atual) else (ap or ""))
            doc = r.get("Documento")
            docs.append(doc if not _vazio(doc) else (cpf or ""))
        df["Apelido"] = apelidos
        df["Documento"] = docs
        return df


def _vazio(v) -> bool:
    return v is None or (isinstance(v, float) and pd.isna(v)) or str(v).strip() == ""


def _como_texto(v):
    if v is None or (isinstance(v, float) and pd.isna(v)) or v == "":
        return v
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def tratar(df: pd.DataFrame, loja: Loja, apelidos: Apelidos) -> pd.DataFrame:
    if df.empty:
        return pd.DataFrame(columns=COLUNAS_PADRAO)
    df = df.drop_duplicates()
    if loja.nome:
        df["Nome da Loja"] = loja.nome
    if "Número Titulo" in df.columns:
        df = df[~df["Número Titulo"].astype(str).str.strip().isin(TITULOS_FORA)]
    for col in COLUNAS_PADRAO:
        if col not in df.columns:
            df[col] = None
    df = apelidos.aplicar(df.copy())
    # Colunas de texto saem como texto mesmo quando o conteúdo é só dígitos
    # (Número "95", Bairro/Descrição numéricos), igual ao processo antigo.
    for col in COLUNAS_TEXTO:
        df[col] = df[col].map(_como_texto)
    extras = [c for c in df.columns if c not in COLUNAS_PADRAO]
    if extras:
        log.info("   colunas da SSÓtica fora do padrão (descartadas): %s", ", ".join(extras))
    return df[COLUNAS_PADRAO].reset_index(drop=True)


def _ano_lancamento(s: pd.Series) -> pd.Series:
    return pd.to_datetime(s, dayfirst=True, errors="coerce").dt.year


def salvar(df: pd.DataFrame, caminho: Path) -> None:
    tmp = caminho.with_name(f"~tmp_{caminho.name}")
    with pd.ExcelWriter(tmp, engine="openpyxl") as w:
        df.to_excel(w, sheet_name="BD", index=False)
    tmp.replace(caminho)


def copiar(origem: Path, destino: Path) -> None:
    """Gerar a planilha é o que demora; o 2º destino recebe uma cópia."""
    tmp = destino.with_name(f"~tmp_{destino.name}")
    shutil.copyfile(origem, tmp)
    tmp.replace(destino)


# ---------------------------------------------------------------------------
# App (BANCO_DADOS) — as regras ficam na função importar_parcelas_ssotica
# ---------------------------------------------------------------------------

# 500: com 2000, a 1ª rodada depois da multa/juros (02/12, ~2 mil parcelas
# mudando num lote só, cada uma passando pelos gatilhos de BANCO_DADOS)
# estourou o statement_timeout na Externa Crateús.
LOTE_APP = 500
ARQUIVO_IDS = "contas_receber_ids.json"   # lido pelo sumidas_ssotica.py
CAMPOS_APP = {   # coluna da planilha -> chave da função
    "Nome da Loja": "nome_da_loja", "Data Lançamento": "data_lancamento",
    "Data Vencimento": "data_vencimento", "Valor Original": "valor_original",
    "Valor Recebido": "valor_recebido", "Data de Recebimento": "data_de_recebimento",
    "Tipo de Cobrança": "tipo_de_cobranca", "Número Titulo": "numero_titulo", "Parcela": "parcela",
    "ID Parcela": "id_parcela", "Status": "status", "Cliente": "cliente", "Apelido": "apelido",
    "Documento": "documento", "Endereço": "endereco", "Número": "numero", "Bairro": "bairro",
    "Complemento": "complemento", "CEP": "cep", "Cidade": "cidade", "Estado": "estado",
    "Obs": "obs", "Código Externo": "codigo_externo", "Descrição": "descricao", "Venda Nº": "venda_n",
    "Convenio": "convenio", "telefone": "telefone", "celular": "celular", "celular1": "celular1",
    "celular2": "celular2", "email": "email",
}
_VALORES = {"valor_original", "valor_recebido"}
_DATAS = {"data_lancamento", "data_vencimento", "data_de_recebimento"}
_INTEIROS = {"numero_titulo", "parcela", "id_parcela", "venda_n"}


def _vazio(v) -> bool:
    return v is None or (isinstance(v, float) and pd.isna(v)) or (isinstance(v, str) and not v.strip())


def _valor(v):
    """'1.250,99' / 'R$ 10,00' / 10.5 -> 1250.99 / 10.0 / 10.5"""
    if _vazio(v):
        return None
    if isinstance(v, (int, float)):
        return round(float(v), 2)
    t = re.sub(r"[^\d,.-]", "", str(v)).replace(".", "").replace(",", ".")
    try:
        return round(float(t), 2)
    except ValueError:
        return None


def _data(v):
    if _vazio(v):
        return None
    if isinstance(v, (datetime, date)):
        return v.strftime("%Y-%m-%d")
    try:
        return datetime.strptime(str(v).strip()[:10], "%d/%m/%Y").strftime("%Y-%m-%d")
    except ValueError:
        return None


def _inteiro(v):
    if _vazio(v):
        return None
    try:
        return int(float(str(v).strip()))
    except ValueError:
        return None


def linhas_para_app(df: pd.DataFrame) -> list[dict]:
    linhas = []
    for reg in df.to_dict("records"):
        l = {}
        for col, chave in CAMPOS_APP.items():
            v = reg.get(col)
            if chave in _VALORES:
                l[chave] = _valor(v)
            elif chave in _DATAS:
                l[chave] = _data(v)
            elif chave in _INTEIROS:
                l[chave] = _inteiro(v)
            elif chave == "cep":
                l[chave] = re.sub(r"\D", "", str(v)) or None if not _vazio(v) else None
            else:
                l[chave] = None if _vazio(v) else _como_texto(v).strip()
        l["multa"], l["juros_por_dia"] = _taxas_encargo(reg)
        if l["id_parcela"] is not None:
            linhas.append(l)
    return linhas


def _taxas_encargo(reg: dict) -> tuple:
    """Multa e juros/dia da SSÓtica como PERCENTUAL do valor da parcela, no
    mesmo formato do Ciclone (o app calcula o encargo do dia em
    filters/encargos.ts).

    Conferido em 02/12/2026 nas 23.642 parcelas em atraso de todas as lojas:
    juros aplicado = (centavos por dia) x dias de atraso, sempre exato; a
    coluna "Juros por dia" é esse valor arredondado para exibir (0,27 onde se
    aplica 0,26) -- por isso o valor ao dia sai de juros aplicado / dias.
    Multa aplicada = multa (uma vez). Só vem taxa depois da carência da loja:
    parcela ainda na carência fica sem taxa e o app não mostra encargo."""
    valor = _valor(reg.get("Valor Original")) or 0
    multa = _valor(reg.get("Multa aplicada")) or 0
    juros = _valor(reg.get("Juros aplicado")) or 0
    dias = _inteiro(reg.get("Dias Em Atraso")) or 0
    if valor <= 0:
        return None, None
    pm = round(multa / valor * 100, 8) if multa > 0 else None
    pj = round(round(juros / dias, 2) / valor * 100, 8) if juros > 0 and dias > 0 else None
    return pm, pj


def juros_pagos(df: pd.DataFrame) -> tuple[list[int], list[dict]]:
    """(parcelas da loja, juros que entraram) para a coluna Juros do app (item
    171). Juro pago = o que passou do valor da parcela: quando a loja perdoa,
    a SSÓtica preenche "Juros Pago" e põe o mesmo valor no Desconto."""
    ids, itens = [], []
    for reg in df.to_dict("records"):
        n = _inteiro(reg.get("ID Parcela"))
        if n is None:
            continue
        ids.append(n)
        dia = _data(reg.get("Data de Recebimento"))
        encargo = (_valor(reg.get("Multa Paga")) or 0) + (_valor(reg.get("Juros Pago")) or 0)
        pago = round(min((_valor(reg.get("Valor Recebido")) or 0) - (_valor(reg.get("Valor Original")) or 0), encargo), 2)
        if dia and pago > 0:
            itens.append({"id": n, "d": dia, "v": pago})
    return ids, itens


def gravar_juros(df: pd.DataFrame, url: str, chave: str) -> None:
    """Só informação de tela: falha avisa e segue, não derruba a rodada."""
    ids, itens = juros_pagos(df)
    h = {"apikey": chave, "Authorization": f"Bearer {chave}", "Content-Type": "application/json"}
    try:
        for i in range(0, len(ids), 5000):
            lote = set(ids[i:i + 5000])
            r = requests.post(f"{url}/rest/v1/rpc/gravar_juros_pagos", headers=h, timeout=120, data=json.dumps({
                "p_origem": "ssotica", "p_ids": sorted(lote), "p_itens": [x for x in itens if x["id"] in lote]}))
            if r.status_code >= 400:
                raise RuntimeError(f"{r.status_code}: {r.text[:300]}")
        log.info("   juros pagos: %d parcela(s)", len(itens))
    except (RuntimeError, requests.RequestException) as e:
        log.warning("   juros não gravados (migration 20261223000005 aplicada?): %s", e)


def aplicar_no_app(linhas: list[dict], url: str, chave: str) -> dict:
    """Envia em lotes para importar_parcelas_ssotica; soma os resultados."""
    h = {"apikey": chave, "Authorization": f"Bearer {chave}", "Content-Type": "application/json"}
    total = {"inseridas": 0, "atualizadas": 0, "quitadas": 0, "renegociadas": 0,
             "renegociadas_fora_do_app": 0, "clientes_novos": 0, "enderecos_novos": 0,
             "parcelas_acordo_ssotica": 0, "pagamentos_acordo": 0}
    ignoradas: list[dict] = []
    for i in range(0, len(linhas), LOTE_APP):
        lote = linhas[i:i + LOTE_APP]
        r = requests.post(f"{url}/rest/v1/rpc/importar_parcelas_ssotica",
                          headers=h, data=json.dumps({"p_linhas": lote}), timeout=300)
        if r.status_code >= 400:
            raise RuntimeError(f"importar_parcelas_ssotica falhou ({r.status_code}): {r.text[:500]}")
        res = r.json()
        for k in total:
            total[k] += res.get(k, 0)
        ignoradas += res.get("ignoradas", [])
    total["ignoradas"] = ignoradas
    return total


# ---------------------------------------------------------------------------
# Carga leve (29/12/2026)
#
# A completa baixa o histórico inteiro (~129 mil parcelas, 76% já pagas). A
# leve baixa só o que pode ter mudado: TODAS as parcelas em aberto, as pagas
# e as renegociadas nos últimos DIAS_LEVE dias. O corte é pela data do
# PAGAMENTO, não do lançamento: venda antiga paga ontem tem de entrar. O resto
# (pagas antigas) vem da base guardada pela última carga, para as planilhas do
# Power BI e o arquivo de IDs do sumidas_ssotica.py continuarem inteiros.
# Correção em parcela paga há mais tempo só aparece na próxima completa.
# ---------------------------------------------------------------------------

DIAS_LEVE = 183
PASTA_BASE = SAIDA / "contas_receber_base"
ARQUIVO_COMPLETA = "contas_receber_ultima_completa.txt"   # lido pelo atualizar_ssotica.py
ABERTAS = ("Em atraso", "A vencer")


def ler_base(loja: Loja) -> pd.DataFrame | None:
    """Última carga da loja, já tratada; sem ela, as planilhas locais."""
    arq = PASTA_BASE / f"{loja.arquivo}.pkl"
    if arq.exists():
        return pd.read_pickle(arq)
    if loja.por_ano:
        planilhas = sorted(DESTINO_PADRAO.glob(f"{loja.arquivo}_[0-9][0-9][0-9][0-9].xlsx"))
    else:
        planilhas = [x for x in [DESTINO_PADRAO / f"{loja.arquivo}.xlsx"] if x.exists()]
    partes = [pd.read_excel(x, engine="openpyxl", dtype=object) for x in planilhas]
    partes = [x for x in partes if not x.empty]
    return pd.concat(partes, ignore_index=True)[COLUNAS_PADRAO] if partes else None


def ler_base_reneg(loja: Loja) -> pd.DataFrame | None:
    arq = PASTA_BASE / f"{loja.arquivo}_RE.pkl"
    return pd.read_pickle(arq) if arq.exists() else None


def guardar_base(df: pd.DataFrame, nome: str) -> None:
    PASTA_BASE.mkdir(parents=True, exist_ok=True)
    tmp = PASTA_BASE / f"~tmp_{nome}.pkl"
    df.to_pickle(tmp)
    tmp.replace(PASTA_BASE / f"{nome}.pkl")


def _como_moeda(v) -> str:
    """Só com pagas, a SSÓtica exporta Valor Recebido como número (vazio quando
    a baixa foi toda em desconto); no relatório completo vem '1.250,99'/'0,00'."""
    n = _valor(v) or 0
    return f"{n:,.2f}".replace(",", "#").replace(".", ",").replace("#", ".")


def _no_periodo_da_loja(df: pd.DataFrame, loja: Loja) -> pd.DataFrame:
    """Pelo pagamento vêm também vendas anteriores ao início da loja, que a completa não traz."""
    if df.empty:
        return df
    lanc = df["Data Lançamento"].map(_data)
    fim = (loja.fim or date.today()).isoformat()
    return df[lanc.map(lambda d: d is not None and loja.inicio.isoformat() <= d <= fim)]


def baixar_leve(ss: SSOtica, loja: Loja, corte: date) -> tuple[pd.DataFrame, pd.DataFrame]:
    """(em aberto + pagas desde o corte, renegociadas desde o corte), sem tratar."""
    hoje = date.today()

    def baixar(situacao: str, ini: date, fim: date, tipo: str) -> pd.DataFrame:
        conteudo = exportar(ss, loja.cod, ini, fim, (situacao,), tipo)
        return ler_planilha(conteudo) if conteudo else pd.DataFrame()

    abertas = baixar("AP", loja.inicio, loja.fim or hoje, "L")
    pagas = _no_periodo_da_loja(baixar("PG", corte, hoje, "P"), loja)
    if not pagas.empty:
        pagas = pagas.copy()
        for col in ("Valor Recebido", "Valor Reajustado"):
            pagas[col] = pagas[col].map(_como_moeda) if col in pagas.columns else "0,00"
    partes = [x.astype(object) for x in (abertas, pagas) if not x.empty]
    novas = pd.concat(partes, ignore_index=True) if partes else pd.DataFrame()
    return novas, _no_periodo_da_loja(baixar("RE", corte, hoje, "R"), loja)


def juntar_com_base(base: pd.DataFrame, novas: pd.DataFrame, corte: date, loja: Loja) -> pd.DataFrame:
    """Troca na base tudo o que a leve cobre. O que a leve deveria trazer e não
    trouxe (em aberto, ou paga desde o corte) saiu do relatório: sai daqui também."""
    abertas_antes = int(base["Status"].isin(ABERTAS).sum())
    abertas_agora = int(novas["Status"].isin(ABERTAS).sum()) if not novas.empty else 0
    if abertas_antes >= 20 and abertas_agora < abertas_antes * 0.7:
        raise RuntimeError(f"Carga leve de {loja.arquivo} suspeita: {abertas_agora} parcelas em aberto, "
                           f"eram {abertas_antes}. Nada foi gravado; rode a completa.")
    ids_novos = set(novas["ID Parcela"].map(_inteiro)) if not novas.empty else set()
    receb = base["Data de Recebimento"].map(_data)
    paga_antiga = ~base["Status"].isin(ABERTAS) & receb.map(lambda d: d is None or d < corte.isoformat())
    fica = base[paga_antiga & ~base["ID Parcela"].map(_inteiro).isin(ids_novos)]
    tudo = pd.concat([fica.astype(object), novas.astype(object)], ignore_index=True)
    ordem = tudo["Data Lançamento"].map(_data).fillna("")
    return tudo.loc[ordem.sort_values(kind="stable").index, COLUNAS_PADRAO].reset_index(drop=True)


# ---------------------------------------------------------------------------

def baixar_loja(ss: SSOtica, loja: Loja, bruto: Path | None,
                situacoes: tuple[str, ...] = ("AP", "PG")) -> pd.DataFrame:
    fim = loja.fim or date.today()
    partes = []
    for a, b in semestres(loja.inicio, fim):
        conteudo = exportar(ss, loja.cod, a, b, situacoes)
        if conteudo is None:
            continue
        if bruto:
            (bruto / f"{loja.arquivo}_{'_'.join(situacoes)}_{a:%Y%m%d}_{b:%Y%m%d}.xlsx").write_bytes(conteudo)
        df = ler_planilha(conteudo)
        if not df.empty:
            lanc = pd.to_datetime(df.get("Data Lançamento"), dayfirst=True, errors="coerce")
            fora = ((lanc.dt.date < a) | (lanc.dt.date > b)).sum()
            if fora:
                log.warning("   %s %s..%s: %d linha(s) com lançamento fora do período pedido",
                            loja.cod, a, b, fora)
            partes.append(df.dropna(axis=1, how="all"))
    return pd.concat(partes, ignore_index=True) if partes else pd.DataFrame()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--loja", action="append", help="código da loja na SSÓtica (pode repetir); padrão: todas")
    ap.add_argument("--destino", type=Path, default=DESTINO_PADRAO, help="pasta das planilhas BD_Contasareceber_*.xlsx")
    ap.add_argument("--power-bi", action="store_true", help=f"gravar também em {DESTINO_POWER_BI}")
    ap.add_argument("--guardar-bruto", action="store_true", help="guarda as planilhas como vieram da SSÓtica")
    ap.add_argument("--app", action="store_true", help="aplica no Sistema de Cobrança (importar_parcelas_ssotica)")
    ap.add_argument("--leve", action="store_true",
                    help=f"só em aberto + pagas/renegociadas nos últimos {DIAS_LEVE} dias; o resto vem da última carga")
    args = ap.parse_args()

    SAIDA.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%Y-%m-%d %H:%M:%S",
        handlers=[logging.StreamHandler(sys.stdout),
                  logging.FileHandler(SAIDA / "contas_receber_ssotica.log", encoding="utf-8")],
    )
    lojas = [l for l in LOJAS_CR if not args.loja or l.cod in args.loja]
    if not lojas:
        sys.exit("Nenhuma loja com esse código.")
    destinos = [args.destino] + ([DESTINO_POWER_BI] if args.power_bi else [])
    for d in destinos:
        d.mkdir(parents=True, exist_ok=True)
    bruto = None
    if args.guardar_bruto:
        bruto = SAIDA / "contas_receber_bruto"
        bruto.mkdir(parents=True, exist_ok=True)

    supa = config_supabase() if args.app else None
    apelidos = Apelidos(ARQUIVO_APELIDOS)
    ss = SSOtica(*credenciais_ssotica())
    ss.login()
    t_total = time.time()
    corte = date.today() - timedelta(days=DIAS_LEVE)
    log.info("Carga %s", f"leve (pagas desde {corte:%d/%m/%Y})" if args.leve else "completa")
    # Rodada de teste (--destino em outra pasta) não mexe na base da carga leve.
    atualiza_base = args.destino.resolve() == DESTINO_PADRAO.resolve()
    ignoradas_total: list[dict] = []
    # IDs que vieram no relatório, por loja do app: o sumidas_ssotica.py compara
    # com as parcelas em aberto no app (o que sumiu pode ter sido cancelado na
    # loja -- o relatório não tem a situação Cancelado).
    no_relatorio: dict[str, set[int]] = {}
    # 02/12: loja com acesso suspenso na SSÓtica não derruba a rodada (antes
    # todas as lojas depois dela ficavam sem atualizar). Pula a loja -- e as
    # outras entradas com o mesmo código --, não regrava a planilha dela e
    # deixa fora do arquivo de IDs (o sumidas_ssotica.py só confere as lojas
    # que vieram, então nada dela parece "sumido").
    bloqueadas: dict[str, list[str]] = {}
    for loja in lojas:
        t0 = time.time()
        if loja.cod in bloqueadas:
            bloqueadas[loja.cod].append(loja.arquivo)
            log.warning("%s %-38s pulada: acesso suspenso na SSÓtica", loja.cod, loja.arquivo)
            continue
        base = ler_base(loja) if args.leve else None
        if args.leve and base is None:
            log.warning("%s sem base guardada: esta loja vai completa", loja.arquivo)
        novas = reneg = None   # novas: o que vai para o app; df: o que vai para a planilha
        try:
            if base is not None:
                brutas, reneg_brutas = baixar_leve(ss, loja, corte)
                novas = tratar(brutas, loja, apelidos)
                df = juntar_com_base(base, novas, corte, loja)
                reneg = tratar(reneg_brutas, loja, apelidos)
            else:
                df = novas = tratar(baixar_loja(ss, loja, bruto), loja, apelidos)
        except LojaBloqueada as e:
            bloqueadas[loja.cod] = [loja.arquivo]
            log.warning("%s %-38s pulada: %s", loja.cod, loja.arquivo, e)
            continue
        if loja.arquivo.endswith("_Messejana") and not df.empty:
            lanc = pd.to_datetime(df["Data Lançamento"], dayfirst=True, errors="coerce").dt.date
            buraco = ((lanc >= date(2025, 10, 16)) & (lanc <= date(2025, 10, 28))).sum()
            if buraco:
                log.warning("   %d linha(s) da Messejana lançadas entre 16 e 28/10/2025 "
                            "(os scripts antigos não baixavam esse intervalo)", buraco)
        arquivos = []
        if loja.por_ano:
            anos = _ano_lancamento(df["Data Lançamento"])
            for ano in sorted(anos.dropna().unique()):
                arquivos.append((f"{loja.arquivo}_{int(ano)}.xlsx", df[anos == ano]))
        else:
            arquivos.append((f"{loja.arquivo}.xlsx", df))
        for nome, parte in arquivos:
            salvar(parte, destinos[0] / nome)
            for d in destinos[1:]:
                copiar(destinos[0] / nome, d / nome)
        if atualiza_base:
            guardar_base(df, loja.arquivo)
        status = df["Status"].value_counts().to_dict() if not df.empty else {}
        log.info("%s %-38s %6d linhas %s (%.0fs)", loja.cod, loja.arquivo, len(df), status, time.time() - t0)
        if supa and loja.app and not df.empty:
            # Renegociadas (situação RE): só para o app tirar da cobrança a
            # parcela antiga; não entram nas planilhas do Power BI.
            reneg_antigas = ler_base_reneg(loja) if base is not None else None
            if reneg is None or reneg_antigas is None:
                # Completa, ou leve sem as renegociadas guardadas: baixa todas.
                reneg = tratar(baixar_loja(ss, loja, bruto, situacoes=("RE",)), loja, apelidos)
                reneg_antigas = None
            reneg = reneg[reneg["Status"].astype(str).str.strip() == "Renegociado"]
            linhas = linhas_para_app(novas) + linhas_para_app(reneg)
            reneg_todas = reneg
            if reneg_antigas is not None:
                fora = set(novas["ID Parcela"].map(_inteiro)) | set(reneg["ID Parcela"].map(_inteiro))
                antigas = reneg_antigas[~reneg_antigas["ID Parcela"].map(_inteiro).isin(fora)]
                reneg_todas = pd.concat([antigas.astype(object), reneg.astype(object)], ignore_index=True)
            if atualiza_base:
                guardar_base(reneg_todas, f"{loja.arquivo}_RE")
            # IDs: a loja inteira (planilha + renegociadas), não só o que foi ao app.
            for parte in (df, reneg_todas):
                for nome_loja, idp in zip(parte["Nome da Loja"], parte["ID Parcela"].map(_inteiro)):
                    if not _vazio(nome_loja) and idp is not None:
                        no_relatorio.setdefault(_como_texto(nome_loja).strip(), set()).add(int(idp))
            res = aplicar_no_app(linhas, *supa)
            gravar_juros(novas, *supa)
            ign = res.pop("ignoradas")
            por_motivo: dict[str, int] = {}
            for x in ign:
                por_motivo[x["motivo"]] = por_motivo.get(x["motivo"], 0) + 1
            log.info("   app: %s; não mexeu: %s", res, por_motivo or "nada")
            ignoradas_total += [{**x, "loja": loja.arquivo} for x in ign]
    if ignoradas_total:
        arq = SAIDA / f"contas_receber_nao_aplicadas_{datetime.now():%Y%m%d_%H%M}.csv"
        pd.DataFrame(ignoradas_total).to_csv(arq, index=False, sep=";", encoding="utf-8-sig")
        log.info("Parcelas que o app não atualizou (cancelada/acordo/pago no app): %s", arq)
    if supa and no_relatorio and not args.loja:
        # Só com todas as lojas: rodada parcial faria as outras parecerem sumidas.
        arq = SAIDA / ARQUIVO_IDS
        arq.write_text(json.dumps({"gerado_em": datetime.now().isoformat(timespec="seconds"),
                                   "lojas": {k: sorted(v) for k, v in no_relatorio.items()}}),
                       encoding="utf-8")
        log.info("IDs do relatório gravados em %s (%d lojas)", arq, len(no_relatorio))
    if atualiza_base and args.app and not args.leve and not args.loja:
        (SAIDA / ARQUIVO_COMPLETA).write_text(date.today().isoformat(), encoding="utf-8")
    if bloqueadas:
        log.warning("LOJAS NÃO ATUALIZADAS (acesso suspenso na SSÓtica): %s",
                    "; ".join(f"{cod} ({', '.join(arqs)})" for cod, arqs in bloqueadas.items()))
    log.info("Concluído em %.0fs. Planilhas em: %s", time.time() - t_total, " | ".join(map(str, destinos)))


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except BaseException:
        log.exception("Falhou")
        sys.exit(1)
