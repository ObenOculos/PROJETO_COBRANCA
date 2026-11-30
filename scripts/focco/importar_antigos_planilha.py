"""Carga ÚNICA dos clientes antigos da Focco que estão na planilha do BI
(OBEN) e não existem no Ciclone (2026-11-30, item 101).

Pedido do usuário: "só para os valores ficarem corretos". A planilha NÃO é
fonte de atualização -- o Ciclone continua sendo. Este script roda uma vez:
se já houver títulos com origem = 'planilha_antiga' no app, ele para.

Quem entra: títulos de clientes cujo CPF/CNPJ (com os zeros à esquerda que o
Excel perde) NÃO existe no app E cujo nome também não existe (se o nome bate
com um cliente do app, é provável que seja o mesmo cliente com outro
documento: fica de fora e vai para o log, para conferir à mão). Documento
inválido vira um genérico "PLANILHA-<COD_CLIENTE>" (agrupa pelo cliente).

Gravação: uma transação só (Management API), com
`cobranca.origem = foto_inicial` -- o histórico de recebimentos registra a
carga como foto inicial, não como pagamento novo. Os títulos ganham
id_parcela a partir de 900.000.000 (o Ciclone usa 100 milhões; a SSÓtica,
abaixo de 73 milhões).

Uso:
    python scripts/focco/importar_antigos_planilha.py            # só simula
    python scripts/focco/importar_antigos_planilha.py --gravar   # grava

Nada de dado de cliente vai para o terminal além de contagens; a lista de
quem entrou/ficou de fora vai para scripts/focco/saida (fora do git).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
import urllib.request
from datetime import date, datetime
from pathlib import Path

import pandas as pd

REPO = Path(__file__).resolve().parents[2]
SAIDA = Path(__file__).resolve().parent / "saida"
ARQUIVO_PADRAO = Path(
    r"\\ciclone\Power BI - FoccoBrasil\Focco Brasil\Contas a Receber\BD_Contasareceber_OBEN.xlsx"
)
PROJETO = "rseiuknbwhmfjaiiywkj"
NOME_DA_LOJA = "Focco Brasil"
ORIGEM = "planilha_antiga"
ID_INICIAL = 900_000_000


def token() -> str:
    for linha in (REPO / ".env").read_text(encoding="utf-8").splitlines():
        if linha.startswith("SUPABASE_ACCESS_TOKEN="):
            return linha.split("=", 1)[1].strip().strip('"')
    sys.exit("SUPABASE_ACCESS_TOKEN ausente no .env")


def sql(consulta: str) -> list[dict]:
    req = urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{PROJETO}/database/query",
        data=json.dumps({"query": consulta}).encode("utf-8"),
        headers={"Authorization": f"Bearer {token()}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=300) as r:
        return json.loads(r.read().decode("utf-8"))


def norm_nome(s) -> str:
    if s is None or (isinstance(s, float) and pd.isna(s)):
        return ""
    t = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", t.upper().strip())


def digitos_doc(bruto) -> str:
    """CPF/CNPJ só com dígitos, devolvendo os zeros que o Excel tira."""
    d = re.sub(r"\D", "", "" if bruto is None else str(bruto))
    if len(d) in (12, 13):
        d = d.zfill(14)
    elif len(d) in (9, 10):
        d = d.zfill(11)
    return d


def formatar_doc(d: str) -> str | None:
    """Mesmo formato do sync do Ciclone (formatar_documento)."""
    if len(d) == 11 and d != "0" * 11:
        return f"{d[0:3]}.{d[3:6]}.{d[6:9]}-{d[9:11]}"
    if len(d) == 14 and d != "0" * 14:
        return f"{d[0:2]}.{d[2:5]}.{d[5:8]}/{d[8:12]}-{d[12:14]}"
    return None


def data(v) -> date | None:
    if v is None or (isinstance(v, float) and pd.isna(v)) or str(v).strip() in ("", "nan", "NaT"):
        return None
    t = pd.to_datetime(v, dayfirst=True, errors="coerce")
    return None if pd.isna(t) else t.date()


def texto(v) -> str | None:
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return None
    t = str(v).strip()
    return t or None


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--arquivo", type=Path, default=ARQUIVO_PADRAO)
    ap.add_argument("--gravar", action="store_true", help="grava no app (sem isto, só simula)")
    args = ap.parse_args()
    SAIDA.mkdir(exist_ok=True)
    hoje = date.today()

    try:
        ja = sql(f"select count(*) as n from \"BANCO_DADOS\" where origem = '{ORIGEM}'")[0]["n"]
    except Exception:  # noqa: BLE001 -- coluna ainda não existe
        if args.gravar:
            sys.exit("Coluna BANCO_DADOS.origem não existe: aplique a migration 20261130000004 antes.")
        print("(coluna origem ainda não existe -- simulação segue mesmo assim)")
        ja = 0
    if ja:
        sys.exit(f"Já existem {ja} títulos com origem {ORIGEM}: a carga é única, nada feito.")

    df = pd.read_excel(args.arquivo, dtype={"CNPJ/CPF": str})
    df.columns = [str(c).strip() for c in df.columns]
    col_valor = next(c for c in df.columns if c.startswith("VALOR_T"))
    print(f"Planilha: {len(df)} títulos")

    docs_app = {
        r["d"]
        for r in sql(
            "select distinct regexp_replace(documento,'[^0-9]','','g') d from \"BANCO_DADOS\" "
            "union select distinct regexp_replace(documento,'[^0-9]','','g') from clientes"
        )
    }
    nomes_app = {
        norm_nome(r["n"])
        for r in sql(
            "select distinct cliente n from \"BANCO_DADOS\" where cliente is not null "
            "union select distinct nome from clientes where nome is not null "
            "union select distinct razao_social from clientes where razao_social is not null"
        )
    }

    df["_doc"] = df["CNPJ/CPF"].map(digitos_doc)
    df["_doc_fmt"] = df["_doc"].map(formatar_doc)
    df["_cod"] = df["COD_CLIENTE"].map(lambda v: texto(v) or "")
    df["_doc_final"] = [
        f if f else f"PLANILHA-{c or 'SEM-CODIGO'}" for f, c in zip(df["_doc_fmt"], df["_cod"])
    ]
    df["_nome_no_app"] = df["RAZÃO"].map(lambda n: norm_nome(n) in nomes_app) | df["FANTASIA"].map(
        lambda n: norm_nome(n) in nomes_app
    )
    df["_doc_no_app"] = df["_doc"].isin(docs_app)

    fora = df[~df["_doc_no_app"]]
    conferir = fora[fora["_nome_no_app"]]
    entra = fora[~fora["_nome_no_app"]].copy()
    entra["_venc"] = entra["VENCIMENTO"].map(data)
    entra["_valor"] = pd.to_numeric(entra[col_valor], errors="coerce")
    invalidos = entra[entra["_venc"].isna() | entra["_valor"].isna() | (entra["_valor"] <= 0)]
    entra = entra.drop(invalidos.index)
    entra = entra.sort_values(["_doc_final", "_venc", "PARCELA"]).reset_index(drop=True)

    linhas = []
    for i, r in entra.iterrows():
        pago_em = data(r["DATA_PAGAMENTO"])
        venc = r["_venc"]
        valor = round(float(r["_valor"]), 2)
        if pago_em:
            status, recebido, atraso = "recebido", valor, 0
        else:
            atraso = max((hoje - venc).days, 0)
            status, recebido = ("em_atraso" if atraso > 0 else "pendente"), 0.0
        pedido = re.sub(r"\D", "", texto(r.get("PEDIDO")) or texto(r.get("ID_PLANILHA")) or "")
        linhas.append(
            {
                "id_parcela": ID_INICIAL + i + 1,
                "nome_da_loja": NOME_DA_LOJA,
                "origem": ORIGEM,
                "documento": r["_doc_final"],
                "cliente": texto(r.get("FANTASIA")) or texto(r.get("RAZÃO")) or "Cliente sem nome",
                "venda_n": int(pedido) if pedido else None,
                "parcela": int(r["PARCELA"]) if pd.notna(r["PARCELA"]) else None,
                "descricao": f"Planilha OBEN {texto(r.get('PEDIDO')) or ''}".strip(),
                "data_lancamento": (data(r.get("DATA_VENDA")) or venc).isoformat(),
                "data_vencimento": venc.isoformat(),
                "valor_original": valor,
                "valor_recebido": recebido,
                "desconto": 0,
                "data_de_recebimento": pago_em.isoformat() if pago_em else None,
                "dias_em_atraso": atraso,
                "status": status,
                "cidade": texto(r.get("CIDADE")),
                "estado": texto(r.get("ESTADO")),
            }
        )

    cadastro = {}
    for _, r in entra.drop_duplicates("_doc_final").iterrows():
        cadastro[r["_doc_final"]] = {
            "documento": r["_doc_final"],
            "razao_social": texto(r.get("RAZÃO")),
            "email": texto(r.get("EMAIL")),
            "celular": texto(r.get("CONTATO")),
            "celular1": texto(r.get("CONTATO_02")),
            "codigo_cliente_erp": r["_cod"] or None,
        }

    abertos = [l for l in linhas if l["status"] != "recebido"]
    print(f"Entram: {len(linhas)} títulos de {len(cadastro)} clientes, R$ {sum(l['valor_original'] for l in linhas):,.2f}")
    print(f"  pagos: {len(linhas) - len(abertos)} | em aberto: {len(abertos)} (R$ {sum(l['valor_original'] for l in abertos):,.2f}, {len({l['documento'] for l in abertos})} clientes)")
    print(f"  com documento genérico: {sum(1 for d in cadastro if d.startswith('PLANILHA-'))} clientes")
    print(f"Ficam de fora para conferir (nome igual a cliente do app, documento diferente): {len(conferir)} títulos, {conferir['_doc'].nunique()} clientes")
    print(f"Ficam de fora sem vencimento/valor válido: {len(invalidos)} títulos")

    carimbo = datetime.now().strftime("%Y%m%d_%H%M%S")
    rel = SAIDA / f"antigos_planilha_{carimbo}.xlsx"
    with pd.ExcelWriter(rel) as w:
        pd.DataFrame(linhas).to_excel(w, sheet_name="entram", index=False)
        conferir.drop(columns=[c for c in conferir.columns if c.startswith("_")]).to_excel(w, sheet_name="conferir_nome_igual", index=False)
        invalidos.drop(columns=[c for c in invalidos.columns if c.startswith("_")]).to_excel(w, sheet_name="sem_venc_ou_valor", index=False)
    print(f"Relatório: {rel}")

    if not args.gravar:
        print("\nSimulação: nada gravado. Rode com --gravar para gravar.")
        return

    corpo = json.dumps(linhas, ensure_ascii=False)
    cad = json.dumps(list(cadastro.values()), ensure_ascii=False)
    if "$carga$" in corpo or "$carga$" in cad:
        sys.exit("Texto da planilha contém o delimitador $carga$: abortado.")
    transacao = f"""
BEGIN;
SET LOCAL cobranca.origem = 'foto_inicial';
INSERT INTO "BANCO_DADOS" (
  id_parcela, nome_da_loja, origem, documento, cliente, venda_n, parcela, descricao,
  data_lancamento, data_vencimento, valor_original, valor_recebido, desconto,
  data_de_recebimento, dias_em_atraso, status, cidade, estado)
SELECT id_parcela, nome_da_loja, origem, documento, cliente, venda_n, parcela, descricao,
  data_lancamento, data_vencimento, valor_original, valor_recebido, desconto,
  data_de_recebimento, dias_em_atraso, status, cidade, estado
FROM jsonb_to_recordset($carga${corpo}$carga$::jsonb) AS x(
  id_parcela bigint, nome_da_loja text, origem text, documento text, cliente text,
  venda_n bigint, parcela bigint, descricao text, data_lancamento date,
  data_vencimento date, valor_original numeric, valor_recebido numeric,
  desconto numeric, data_de_recebimento date, dias_em_atraso bigint, status text,
  cidade text, estado text);
-- Cadastro: o gatilho já criou o cliente (nome + documento); completa o resto
-- só onde está vazio.
UPDATE clientes c SET
  razao_social = COALESCE(c.razao_social, x.razao_social),
  email = COALESCE(c.email, x.email),
  celular = COALESCE(c.celular, x.celular),
  celular1 = COALESCE(c.celular1, x.celular1),
  codigo_cliente_erp = COALESCE(c.codigo_cliente_erp, x.codigo_cliente_erp)
FROM jsonb_to_recordset($carga${cad}$carga$::jsonb) AS x(
  documento text, razao_social text, email text, celular text, celular1 text,
  codigo_cliente_erp text)
WHERE c.documento = x.documento;
COMMIT;
SELECT count(*) AS n, round(sum(valor_original), 2) AS total
FROM "BANCO_DADOS" WHERE origem = '{ORIGEM}';
"""
    resultado = sql(transacao)
    print(f"\nGravado: {resultado}")


if __name__ == "__main__":
    main()
