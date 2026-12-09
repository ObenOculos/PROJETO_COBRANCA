#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Parcelas em aberto no app que sumiram do contas a receber da SSÓtica.

O relatório de contas a receber só filtra Em aberto / Pago / Renegociado /
SPC: parcela cancelada SOZINHA na loja (a venda continua ativa) some dele e o
app seguia cobrando. Venda cancelada inteira já é tratada pelo
cancelados_ssotica.py; isto aqui pega o resto.

Sumir do relatório NÃO basta para cancelar (pode ser SPC, título refeito,
falha de download...). Em 2026-11-12, das 223 sumidas, só 122 eram cancelamento
confirmado. Por isso cada sumida é conferida na ficha do cliente na SSÓtica
(Cadastro > Cliente > aba Crediário), que mostra a situação de cada parcela:

  1. lê os IDs que vieram no relatório de hoje (saida/contas_receber_ids.json,
     gravado pelo contas_receber_ssotica.py --app; se não for de hoje, para);
  2. busca no app as parcelas Em atraso / A vencer dessas lojas que não
     vieram -> sumidas (acima de LIMITE_SUMIDAS, para: download quebrado);
  3. para cada cliente (CPF/CNPJ), abre a ficha e casa cada sumida com uma
     parcela da SSÓtica: mesma loja + nº da parcela + vencimento + valor e,
     quando o app tem o nº do título/venda, o mesmo número. Sem número no app,
     não pode haver outra linha do app com o título/parcela casado;
  4. cancela no app (função cancelar_parcelas_ssotica: não mexe em parcela
     paga nem em acordo ativo; registra em vendas_canceladas) só com prova:
     parcela casada "Cancelado"; nada ATIVO na ficha que corresponda a ela
     (renegociação desfeita, título refeito); ou venda APAGADA (ver conferir);
  5. o resto (título ativo com outros dados, cliente não achado...) vai para
     saida/sumidas_ssotica_<data>.csv (conferência do gestor; nada é alterado).

Sem --gravar é só leitura.

Uso:
    python scripts/ssotica/sumidas_ssotica.py            # confere e gera o CSV
    python scripts/ssotica/sumidas_ssotica.py --gravar   # ... e cancela as confirmadas
"""
import argparse
import collections
import csv
import json
import logging
import re
import sys
import time
from datetime import date, datetime

import requests
from bs4 import BeautifulSoup

from cancelados_ssotica import (BASE_URL, LOJAS, SAIDA, SSOtica, _data_br, _texto, _token, _valor_br,
                                config_supabase, credenciais_ssotica)
from contas_receber_ssotica import ARQUIVO_IDS

log = logging.getLogger("sumidas_ssotica")

DIAS_GUARDAR = 30
LIMITE_SUMIDAS = 1500      # mais que isso = relatório incompleto, não confere
STATUS_EM_ABERTO = ("Em atraso", "A vencer")
# A mesma empresa na SSÓtica foi "Itapipoca Ext" e virou "Messejana".
MESMA_EMPRESA = {"Oticas Luana Itapipoca Ext", "Excellence Óticas - Messejana"}


# ---------------------------------------------------------------------------
# SSÓtica: ficha do cliente
# ---------------------------------------------------------------------------

def buscar_clientes(ss: SSOtica, documento: str) -> list[str]:
    """ids (hash) dos clientes cujo cadastro bate com o CPF/CNPJ."""
    url = f"{BASE_URL}/cadastro/cliente"
    pagina = ss._req("GET", url)
    r = ss._req("POST", url, data={
        "_token": _token(pagina.text), "formPosted": "1",
        "search_Cliente": documento,
        "ativoInativo_Cliente": "AMBOS", "tipoPeriodo_Cliente": "",
        "periodo_Cliente[periodo]": "TUDO",
        "periodo_Cliente[inicio]": "01/01/2000", "periodo_Cliente[fim]": "31/12/2099",
        "cidade_Cliente": "", "bairro_Cliente": "",
    })
    return list(dict.fromkeys(re.findall(r"/cadastro/cliente/([A-Za-z0-9]+)/detalhe", r.text)))


def crediario(ss: SSOtica, cliente_id: str) -> list[dict]:
    """Títulos da aba Crediário: número, venda, filial e cada parcela com a situação."""
    r = ss._req("GET", f"{BASE_URL}/cadastro/cliente/{cliente_id}/detalhe/crediario")
    soup = BeautifulSoup(r.text, "lxml")
    titulos = []
    for corpo in soup.select('[id^="titulo_"]'):
        painel = corpo.find_parent(class_="panel")
        if painel is None or painel.select_one(".panel-heading") is None:
            continue
        cab = _texto(painel.select_one(".panel-heading"))
        m_t = re.search(r"T[íi]tulo\s+(\d+)", cab)
        m_v = re.search(r"Venda No\.\s*(\d+)", cab)
        filial = None
        for dt in corpo.find_all("dt"):
            if _texto(dt) == "Filial":
                dd = dt.find_next_sibling("dd")
                filial = _texto(dd) if dd else None
                break
        parcelas = []
        for tr in corpo.select(".table-responsive-vendas tbody > tr"):
            if "collapse" in (tr.get("class") or []):
                continue
            tds = tr.find_all("td", recursive=False)
            if len(tds) < 4 or not _texto(tds[1]).isdigit():
                continue
            rot = tds[0].find(["label", "button"])
            situacao = (_texto(rot) if rot else _texto(tds[0])).split(" Selecione")[0].strip()
            resto = " ".join(_texto(td) for td in tds[4:])
            mc = re.search(r"Cancelada em (\d{2}/\d{2}/\d{4})", resto)
            parcelas.append({
                "n": int(_texto(tds[1])),
                "situacao": situacao,
                "vencimento": _data_br(_texto(tds[2])),
                "valor": _valor_br(_texto(tds[3])),
                "cancelada_em": _data_br(mc.group(1)) if mc else None,
            })
        titulos.append({
            "titulo": int(m_t.group(1)) if m_t else None,
            "venda": int(m_v.group(1)) if m_v else None,
            "filial": filial,
            "parcelas": parcelas,
        })
    return titulos


# ---------------------------------------------------------------------------
# Banco
# ---------------------------------------------------------------------------

def _get(url: str, chave: str, tabela: str, params: dict) -> list[dict]:
    h = {"apikey": chave, "Authorization": f"Bearer {chave}"}
    r = requests.get(f"{url}/rest/v1/{tabela}", headers=h, params=params, timeout=120)
    r.raise_for_status()
    return r.json()


def abertas_no_app(url: str, chave: str, lojas: list[str]) -> list[dict]:
    lista = ",".join('"' + l + '"' for l in lojas)
    status = ",".join('"' + s + '"' for s in STATUS_EM_ABERTO)
    linhas, ultimo = [], 0
    while True:
        lote = _get(url, chave, "BANCO_DADOS", {
            "select": "id_parcela,documento,nome_da_loja,numero_titulo,venda_n,parcela,"
                      "data_vencimento,valor_original,status",
            "nome_da_loja": f"in.({lista})", "status": f"in.({status})",
            "id_parcela": f"gt.{ultimo}", "order": "id_parcela", "limit": "1000",
        })
        linhas += lote
        if len(lote) < 1000:
            return linhas
        ultimo = lote[-1]["id_parcela"]


def codigos_ssotica(url: str, chave: str, docs: list[str]) -> dict[str, str]:
    """documento -> Cliente ID da SSÓtica (clientes.codigo_cliente_ssotica,
    migration 20261112000004). Sem a coluna ainda, devolve vazio."""
    res: dict[str, str] = {}
    for i in range(0, len(docs), 150):
        lista = ",".join('"' + d + '"' for d in docs[i:i + 150])
        try:
            linhas = _get(url, chave, "clientes", {"select": "documento,codigo_cliente_ssotica",
                                                    "documento": f"in.({lista})"})
        except requests.HTTPError:
            return {}
        res.update({l["documento"]: l["codigo_cliente_ssotica"] for l in linhas if l.get("codigo_cliente_ssotica")})
    return res


def outra_linha_no_app(url: str, chave: str, p: dict, numero: int) -> bool:
    """Já existe no app outra linha com esse título/venda e parcela na loja?"""
    return bool(_get(url, chave, "BANCO_DADOS", {
        "select": "id_parcela", "nome_da_loja": f"eq.{p['nome_da_loja']}",
        "parcela": f"eq.{p['parcela']}", "id_parcela": f"neq.{p['id_parcela']}",
        "or": f"(numero_titulo.eq.{numero},venda_n.eq.{numero})", "limit": "1",
    }))


# ---------------------------------------------------------------------------
# Conferência
# ---------------------------------------------------------------------------

def _mesma_loja(filial: str | None, loja: str) -> bool:
    return bool(filial) and (filial == loja or (filial in MESMA_EMPRESA and loja in MESMA_EMPRESA))


def _br(d: str | None) -> str:
    return f"{d[8:10]}/{d[5:7]}/{d[0:4]}" if d else "?"


def venda_apagada(ss: SSOtica, loja: str, numero: int) -> str | None:
    """Data em que a venda foi APAGADA na SSÓtica (tela de vendas, filtro pelo
    número), ou None. Venda apagada some do relatório e da ficha do cliente e
    não é 'cancelada' (o cancelados_ssotica não a vê). Visto em 2026-11-12:
    Quiterionopolis 151 e Crateus 3609."""
    for cod in [cod for cod, nomes in LOJAS.items() if loja in nomes]:
        url = f"{BASE_URL}/movimentacao/vendas/{cod}/listar"
        pagina = ss._req("GET", url)
        r = ss._req("POST", url, data={
            "_token": _token(pagina.text), "clearFilter": "0", "filterForm[filtroAvancado]": "1",
            "filterForm[empresa]": cod, "filterForm[nsa_venda]": str(numero),
            "filterForm[periodo][periodo]": "TUDO", "filterForm[periodo][inicio]": "01/01/2000",
            "filterForm[periodo][fim]": "31/12/2099", "filterForm[searchTerm]": "",
        })
        for card in BeautifulSoup(r.text, "lxml").select("li.card-principal"):
            carrinho = card.select_one("i.fa-shopping-cart")
            if not carrinho or re.sub(r"\D", "", _texto(carrinho.parent)) != str(numero):
                continue
            m = re.search(r"Venda apagada por .*? em (\d{2}/\d{2}/\d{4})", _texto(card))
            if m:
                return m.group(1)
    return None


def _desc(cand: list) -> str:
    return "; ".join(f"título {t['titulo']} p{q['n']} {q['situacao']} venc {q['vencimento']} R$ {q['valor']}"
                     for t, q in cand[:3])


def conferir(p: dict, titulos: list[dict], ss: SSOtica, url: str, chave: str) -> dict:
    """Destino de uma sumida. A_CANCELAR só com prova na SSÓtica:
      1. a parcela casada (loja + nº + vencimento + valor e, se o app tem, o
         nº do título) está "Cancelado";
      2. nada ATIVO na ficha corresponde a ela (nenhuma parcela não cancelada
         com nº/vencimento/valor iguais e, se o app tem o nº, o título não tem
         parcela ativa) -- ex.: renegociação desfeita, título refeito;
      3. a venda (nº do app) está APAGADA.
    Título ativo com outros dados, ficha sem títulos da loja, cliente não
    achado -> conferência. Decisão do usuário (2026-11-12): o que estiver
    errado no app fica igual à SSÓtica, motivo do cancelamento não importa."""
    numero = p["numero_titulo"] or p["venda_n"]
    valor = float(p["valor_original"] or 0)
    loja = p["nome_da_loja"]
    da_loja = [t for t in titulos if _mesma_loja(t["filial"], loja)]
    cand = [(t, q) for t in da_loja if numero is None or numero in (t["titulo"], t["venda"])
            for q in t["parcelas"] if q["n"] == p["parcela"]]

    def igual(q):
        return (q["vencimento"] == p["data_vencimento"] and q["valor"] is not None
                and abs(q["valor"] - valor) < 0.01)

    exato = [(t, q) for t, q in cand if igual(q)]
    if len(exato) > 1:
        return {"categoria": "AMBIGUO", "obs": ", ".join(q["situacao"] for _, q in exato)}
    if exato:
        t, q = exato[0]
        base = {"titulo_ssotica": t["titulo"], "situacao_ssotica": q["situacao"], "cancelada_em": q["cancelada_em"]}
        # Sem nº no app e a parcela casada já é de outra linha do app: não é
        # esta; segue para a regra 2.
        if not (numero is None and outra_linha_no_app(url, chave, p, t["titulo"] or t["venda"])):
            sit = q["situacao"].lower()
            if sit == "cancelado":
                return {**base, "categoria": "A_CANCELAR",
                        "motivo": f"SSÓtica: parcela {p['parcela']} do título {t['titulo']} ({loja}) "
                                  f"cancelada na loja em {_br(q['cancelada_em'])}"}
            return {**base, "categoria": "SPC" if "spc" in sit else "OUTRA_SITUACAO"}

    # Venda apagada vem ANTES da trava abaixo: é prova definitiva, e a loja
    # costuma apagar e refazer a mesma compra com outro nº -- as parcelas da
    # venda nova casam em nº/vencimento/valor e travavam o cancelamento da
    # apagada (visto em 2026-12-09: Crateus 7435 apagada, refeita como 7449).
    if numero is not None and not cand:
        apagada = venda_apagada(ss, loja, numero)
        if apagada:
            return {"categoria": "A_CANCELAR", "situacao_ssotica": "venda apagada",
                    "motivo": f"SSÓtica: venda {numero} ({loja}) apagada na loja em {apagada}"}
    vivas = [q for t in da_loja for q in t["parcelas"]
             if q["situacao"].lower() != "cancelado" and q["n"] == p["parcela"] and igual(q)]
    # Título "vivo" = ainda tem parcela a cobrar. Parcela paga não conta: o
    # título com só a 1ª paga e o resto cancelado travava tudo (2026-12-09:
    # renegociações canceladas em Messejana, títulos 928 e 1148).
    titulo_vivo = [t for t in da_loja if numero is not None and numero in (t["titulo"], t["venda"])
                   and any(q["situacao"].lower() not in ("cancelado", "pago") for q in t["parcelas"])]
    if vivas or titulo_vivo:
        return {"categoria": "DIVERGENTE", "obs": _desc(cand) or "título ativo na SSÓtica com outros dados"}
    if da_loja:
        ref = f"título {numero}" if numero else "parcela sem nº de título"
        return {"categoria": "A_CANCELAR", "situacao_ssotica": "não existe mais", "obs": _desc(cand),
                "motivo": f"SSÓtica: {ref}, parcela {p['parcela']} ({loja}) não existe mais em aberto "
                          f"na loja (nada ativo na ficha do cliente)"}
    return {"categoria": "FICHA_SEM_TITULOS_DA_LOJA", "obs": "cliente achado, sem títulos dessa loja na ficha"}


def gravar(url: str, chave: str, linhas: list[dict]) -> None:
    alvo = [l for l in linhas if l["categoria"] == "A_CANCELAR"]
    if not alvo:
        log.info("Nada a cancelar no app.")
        return
    h = {"apikey": chave, "Authorization": f"Bearer {chave}", "Content-Type": "application/json"}
    hoje = date.today().strftime("%d/%m/%Y")
    total = {"parcelas": 0, "vendas": 0, "visitas": 0}
    for i in range(0, len(alvo), 300):
        itens = [{"id_parcela": int(l["id_parcela"]),
                  "motivo": f"{l['motivo']}; conferido em {hoje}"}
                 for l in alvo[i:i + 300]]
        r = requests.post(f"{url}/rest/v1/rpc/cancelar_parcelas_ssotica", headers=h,
                          json={"p_itens": itens}, timeout=120)
        if r.status_code >= 400:
            raise RuntimeError(f"cancelar_parcelas_ssotica falhou ({r.status_code}): {r.text[:500]}")
        res = r.json()
        for k in total:
            total[k] += res.get(k, 0)
        for ig in res.get("ignoradas") or []:
            log.warning("Parcela %s ignorada: %s", ig.get("id_parcela"), ig.get("motivo"))
    log.info("Gravado no app: %d parcelas canceladas (%d vendas, %d visitas canceladas)",
             total["parcelas"], total["vendas"], total["visitas"])


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--gravar", action="store_true", help="cancela no app as confirmadas (sem isto, só o CSV)")
    args = ap.parse_args()

    SAIDA.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%Y-%m-%d %H:%M:%S",
        handlers=[logging.StreamHandler(sys.stdout),
                  logging.FileHandler(SAIDA / "sumidas_ssotica.log", encoding="utf-8")],
    )
    limite = time.time() - DIAS_GUARDAR * 86400
    for velho in SAIDA.glob("sumidas_ssotica_*.csv"):
        if velho.stat().st_mtime < limite:
            velho.unlink()

    arq_ids = SAIDA / ARQUIVO_IDS
    if not arq_ids.exists():
        log.error("%s não existe: rode antes o contas_receber_ssotica.py --app (todas as lojas).", arq_ids)
        return 1
    ids = json.loads(arq_ids.read_text(encoding="utf-8"))
    if ids["gerado_em"][:10] != date.today().isoformat():
        log.error("%s é de %s, não de hoje: o contas a receber de hoje não terminou. Nada conferido.",
                  arq_ids, ids["gerado_em"])
        return 1
    no_relatorio = {loja: set(v) for loja, v in ids["lojas"].items()}

    url, chave = config_supabase()
    abertas = abertas_no_app(url, chave, sorted(no_relatorio))
    sumidas = [p for p in abertas if p["id_parcela"] not in no_relatorio[p["nome_da_loja"]]]
    log.info("%d parcelas em aberto no app; %d não vieram no relatório de hoje", len(abertas), len(sumidas))
    if len(sumidas) > LIMITE_SUMIDAS:
        log.error("Sumidas demais (%d > %d): relatório provavelmente incompleto. Nada conferido.",
                  len(sumidas), LIMITE_SUMIDAS)
        return 1

    codigos = codigos_ssotica(url, chave, sorted({p["documento"] for p in sumidas if p["documento"]}))
    ss = SSOtica(*credenciais_ssotica())
    ss.login()
    fichas: dict[str, list[dict] | None] = {}
    linhas = []
    for p in sorted(sumidas, key=lambda x: x["documento"] or ""):
        doc = p["documento"]
        if not doc:
            res = {"categoria": "SEM_DOCUMENTO"}
        else:
            if doc not in fichas:
                # Cliente ID guardado (clientes_ssotica.py) abre a ficha direto
                # -- é o único jeito para CPF genérico; senão, busca pelo CPF.
                cids = ([codigos[doc]] if codigos.get(doc) else buscar_clientes(ss, doc))
                fichas[doc] = [t for cid in cids for t in crediario(ss, cid)] if cids else None
            res = ({"categoria": "CLIENTE_NAO_ENCONTRADO"} if fichas[doc] is None
                   else conferir(p, fichas[doc], ss, url, chave))
        linhas.append({
            "categoria": res["categoria"], "id_parcela": p["id_parcela"], "nome_da_loja": p["nome_da_loja"],
            "numero_titulo": p["numero_titulo"], "venda_n": p["venda_n"], "parcela": p["parcela"],
            "vencimento": p["data_vencimento"], "valor_original": p["valor_original"], "status_app": p["status"],
            "titulo_ssotica": res.get("titulo_ssotica"), "situacao_ssotica": res.get("situacao_ssotica"),
            "cancelada_em": res.get("cancelada_em"), "obs": res.get("obs", ""), "motivo": res.get("motivo", ""),
            "documento": doc,
        })
    log.info("%d clientes conferidos na SSÓtica", len(fichas))

    cont = collections.Counter(l["categoria"] for l in linhas)
    log.info("Resultado: %s", dict(cont) or "nada sumido")
    if linhas:
        rel = SAIDA / f"sumidas_ssotica_{datetime.now():%Y%m%d_%H%M}.csv"
        with rel.open("w", newline="", encoding="utf-8-sig") as f:
            w = csv.DictWriter(f, fieldnames=list(linhas[0]), delimiter=";")
            w.writeheader()
            w.writerows(linhas)
        log.info("Relatório: %s", rel)

    if args.gravar:
        gravar(url, chave, linhas)
    else:
        log.info("Modo relatório: nada foi gravado (use --gravar para cancelar no app).")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except BaseException:
        log.exception("Falhou")
        sys.exit(1)
