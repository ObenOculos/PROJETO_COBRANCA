#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Estoque das óticas (SSÓtica > Estoque > Posição atual) -> painel das Óticas no OPTISTOCK.

Para cada loja baixa duas vezes a exportação da tela, que muda só no período
das colunas "Vendas entre ..." e "Compras entre ...":
  - histórico inteiro: diz se o produto já girou na loja;
  - últimos 30 dias: diz o que repor.
O saldo é o de agora nas duas. A tela lista só produto ATIVO que controla estoque.

Os arquivos ficam em saida/estoque/ com o nome que a SSÓtica dá
(exportacao-produtos-<loja>-<data>_<hora>.xlsx). O gateway do OPTISTOCK
(Inventario_App/erp-gateway/oticas.py) lê essa pasta e depende desse nome:
não renomear. De cada loja fica só o par mais novo; se a loja falhar, o par
anterior é mantido e o painel mostra a data dele.

Movimento por mês (21/12/2026, pedido do Fábio para o ChatGPT): a mesma exportação com o
período de UM mês dá, produto a produto, as unidades vendidas e compradas naquele mês. Vai
para saida/estoque/mensal/<loja>/AAAA-MM.xlsx, que o gateway lê (erp-gateway/
oticas_movimento.py). Mês fechado é baixado uma vez e não muda mais; o mês corrente é
baixado de novo toda rodada. A tela respeita as datas enviadas qualquer que seja o nome do
período (testado: "TUDO" com 01/10 a 31/10 devolve "Vendas entre 01-10-2026 e 31-10-2026").
O "Estoque Atual" desses arquivos é o do dia do download, não o do fim do mês: não usar.

Só lê a SSÓtica e não grava nada no app de cobrança.

Uso:
    python scripts/ssotica/estoque_ssotica.py                 # todas as lojas
    python scripts/ssotica/estoque_ssotica.py --loja PKrOJP   # uma loja só
    python scripts/ssotica/estoque_ssotica.py --meses 24      # histórico mensal mais longo
Log: saida/estoque_ssotica.log
"""
import argparse
import io
import logging
import re
import sys
import time
from datetime import date, timedelta

from openpyxl import load_workbook

from cancelados_ssotica import (BASE_URL, SAIDA, LojaBloqueada, SSOtica, _token, checar_bloqueio,
                                credenciais_ssotica)

DESTINO = SAIDA / "estoque"
MENSAL = DESTINO / "mensal"
# Quantos meses para trás o histórico mensal alcança. Os que já estão na pasta não são
# baixados de novo, então só a primeira rodada paga o preço.
MESES_PADRAO = 12
URL = f"{BASE_URL}/estoque/posicao-atual"

# Código da empresa -> como a SSÓtica escreve a loja no nome do arquivo. Serve de
# conferência: a empresa fica na sessão, e gravar o estoque de uma loja com o nome
# de outra passaria despercebido. Exxlab fica de fora: é laboratório, sem estoque.
LOJAS = {
    "PwrbRL": "excellence_oticas_eusebio",
    "PzBXYZ": "excellence_oticas_messejana",
    "PrXvgx": "oticas_luana_amontada",
    "LOpApm": "oticas_luana_poranga",
    "LQobRo": "oticas_luana_quiterionopolis",
    "LDAdyO": "oticas_luana_crateus",
    "PKrOJP": "oticas_luana_crateus_ext",
    "PKKWkj": "oticas_luana_independencia",
    "PbllBO": "oticas_luana_itapipoca",
    "MWbgWv": "oticas_luana_novo_oriente",
}

_RE_NOME = re.compile(r"exportacao-produtos-(.+)-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.xlsx", re.I)

log = logging.getLogger("estoque_ssotica")


def exportar(ss: SSOtica, cod: str, periodo: str, de: date, ate: date) -> tuple[str, bytes]:
    """(nome do arquivo, conteúdo) da posição atual de uma loja no período."""
    pagina = ss._req("GET", URL)
    if 'id="formFilter"' not in pagina.text:
        checar_bloqueio(pagina.text, cod)
        raise RuntimeError("a tela de posição atual não abriu")
    # A exportação segue o último filtro da tela. As datas vão sempre: só com o nome do
    # período a SSÓtica usa o dia de hoje e devolve venda zerada.
    r = ss._req("POST", URL, data={
        "_token": _token(pagina.text), "filter_orderBy": "ESTOQUE_ATUAL", "filter_ascDesc": "desc",
        "filter_numReg": "25", "filter_empresas": cod, "filter_searchTerm": "",
        "filter_periodo[periodo]": periodo, "filter_periodo[inicio]": f"{de:%d/%m/%Y}",
        "filter_periodo[fim]": f"{ate:%d/%m/%Y}", "comando": "screen",
    })
    checar_bloqueio(r.text, cod)
    r = ss._req("GET", f"{URL}/exportar")
    if not r.content.startswith(b"PK"):
        raise RuntimeError("a exportação não veio como planilha")
    m = _RE_NOME.search(r.headers.get("Content-Disposition", ""))
    if not m:
        raise RuntimeError("a exportação veio sem o nome de arquivo esperado")
    if m[1].lower() != LOJAS[cod]:
        raise RuntimeError(f"pedi {LOJAS[cod]} e a SSÓtica devolveu {m[1]}")
    wb = load_workbook(io.BytesIO(r.content), read_only=True)
    cab = [str(c or "").strip() for c in next(wb.worksheets[0].iter_rows(values_only=True))]
    wb.close()
    esperado = f"Vendas entre {de:%d-%m-%Y} e {ate:%d-%m-%Y}"
    if "Estoque Atual" not in cab or esperado not in cab:
        raise RuntimeError(f"faltam as colunas 'Estoque Atual' ou '{esperado}' (formato mudou?)")
    return m[0], r.content


def baixar_loja(ss: SSOtica, cod: str) -> None:
    hoje = date.today()
    periodos = [("TUDO", date(2001, 1, 1), date(2100, 12, 31)),
                ("ULTIMOS_TRINTA_DIAS", hoje - timedelta(days=29), hoje)]
    novos: dict[str, bytes] = {}
    for periodo, de, ate in periodos:
        nome, conteudo = exportar(ss, cod, periodo, de, ate)
        if nome in novos:  # o nome só tem segundos: dois no mesmo segundo se apagariam
            time.sleep(1.1)
            nome, conteudo = exportar(ss, cod, periodo, de, ate)
        novos[nome] = conteudo
    # Só depois das duas prontas, para o painel nunca ler um par pela metade.
    for nome, conteudo in novos.items():
        temp = DESTINO / f"~tmp_{nome}"
        temp.write_bytes(conteudo)
        temp.replace(DESTINO / nome)
    for velho in DESTINO.glob("exportacao-produtos-*.xlsx"):
        m = _RE_NOME.fullmatch(velho.name)
        if m and m[1].lower() == LOJAS[cod] and velho.name not in novos:
            try:
                velho.unlink()
            except OSError as e:  # aberto no Excel: sai na próxima
                log.warning("Não apaguei %s (%s)", velho.name, e)
    log.info("%s: %s", LOJAS[cod], ", ".join(f"{len(c):,} bytes" for c in novos.values()))


def _meses(hoje: date, quantos: int) -> list[tuple[date, date]]:
    """(primeiro dia, último dia) dos `quantos` meses até o corrente, o corrente por último."""
    saida = []
    ano, mes = hoje.year, hoje.month
    for _ in range(quantos):
        inicio = date(ano, mes, 1)
        proximo = date(ano + (mes == 12), mes % 12 + 1, 1)
        saida.append((inicio, min(proximo - timedelta(days=1), hoje)))
        ano, mes = (ano - 1, 12) if mes == 1 else (ano, mes - 1)
    return saida[::-1]


def baixar_mensal(ss: SSOtica, cod: str, quantos: int) -> None:
    hoje = date.today()
    pasta = MENSAL / LOJAS[cod]
    pasta.mkdir(parents=True, exist_ok=True)
    baixados = []
    for inicio, fim in _meses(hoje, quantos):
        arquivo = pasta / f"{inicio:%Y-%m}.xlsx"
        fechado = fim.month != hoje.month or fim.year != hoje.year
        # Mês fechado só é confiável se foi baixado DEPOIS de fechar: um arquivo gravado no
        # meio do mês tem a venda pela metade. Por isso a marca ".parcial" no corrente.
        parcial = pasta / f"{inicio:%Y-%m}.parcial"
        if fechado and arquivo.exists() and not parcial.exists():
            continue
        _, conteudo = exportar(ss, cod, "TUDO", inicio, fim)
        temp = pasta / f"~tmp_{arquivo.name}"
        temp.write_bytes(conteudo)
        temp.replace(arquivo)
        if fechado:
            parcial.unlink(missing_ok=True)
        else:
            parcial.write_text(f"{fim:%Y-%m-%d}", encoding="utf-8")
        baixados.append(f"{inicio:%m/%y}")
    log.info("%s mensal: %s", LOJAS[cod], ", ".join(baixados) or "nada novo")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--loja", action="append", choices=list(LOJAS), help="código da empresa (padrão: todas)")
    ap.add_argument("--meses", type=int, default=MESES_PADRAO,
                    help=f"meses do histórico mensal (padrão: {MESES_PADRAO})")
    ap.add_argument("--sem-mensal", action="store_true", help="só a posição atual")
    args = ap.parse_args()

    DESTINO.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%Y-%m-%d %H:%M:%S",
        handlers=[logging.StreamHandler(sys.stdout),
                  logging.FileHandler(SAIDA / "estoque_ssotica.log", encoding="utf-8")],
    )
    ss = SSOtica(*credenciais_ssotica())
    ss.login()
    falhas = 0
    for cod in args.loja or list(LOJAS):
        try:
            baixar_loja(ss, cod)
            if not args.sem_mensal:
                baixar_mensal(ss, cod, args.meses)
        except LojaBloqueada as e:
            log.warning("%s", e)  # não é defeito do script: a loja está suspensa
        except Exception as e:  # uma loja não derruba as outras
            log.error("%s: %s", LOJAS[cod], e)
            falhas += 1
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
