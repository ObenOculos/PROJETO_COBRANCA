#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
DRE -> Power BI (tarefa BI_DRE_Diario, todo dia 22h, com --diario).

  1. Focco Brasil (Ciclone/PostgreSQL): scripts/focco/dre/Rodar_Scripts_DRE.py
     -> \\\\ciclone\\Power BI - FoccoBrasil\\Focco Brasil\\DRE e \\Vendas\\fVendas
  2. Óticas (SSÓtica, navegador): scripts/ssotica/dre_ssotica.py
     -> \\\\ciclone\\Power BI - FoccoBrasil\\Oticas Luana\\DRE\\<ano>

Sem opção: gera até o mês anterior (mês fechado), como antes.
--diario (05/12, pedido do usuário: atualizar todo dia, fora do horário
comercial): também o MÊS ATUAL até hoje --
  - Focco: DRE/multas/bônus já são do ano inteiro; as vendas ganham o
    arquivo do mês atual (MM_AAAA_107053.csv);
  - óticas: roda com DRE_ATE_HOJE=1 (Produtos do mês atual, Vendas e
    Resultados do ano até hoje);
  - nos dias 1 a 6 roda também o modo mês fechado, para fechar o mês que
    acabou (e, em janeiro, o ano que acabou).
Cada etapa roda mesmo se outra falhar; o código de saída é de erro se
qualquer uma falhar.
Logs: scripts/focco/saida/dre_focco.log e scripts/ssotica/saida/dre_ssotica.log
"""
import argparse
import os
import subprocess
import sys
from datetime import date
from pathlib import Path

AQUI = Path(__file__).resolve().parent
FOCCO = AQUI / "focco" / "dre" / "Rodar_Scripts_DRE.py"
FOCCO_VENDAS = AQUI / "focco" / "dre" / "Relatório - Vendas_DRE_FoccoBrasil.py"
OTICAS = AQUI / "ssotica" / "dre_ssotica.py"

# Ate este dia do mes a rodada diaria tambem fecha o mes anterior.
DIAS_FECHAMENTO = 6


def rodar(script: Path, args: list[str] | None = None, ate_hoje: bool = False) -> bool:
    rotulo = f"{script.relative_to(AQUI)}{' ' + ' '.join(args) if args else ''}"
    print(f"==> {rotulo}{' (mês atual)' if ate_hoje else ''}", flush=True)
    env = dict(os.environ)
    if ate_hoje:
        env["DRE_ATE_HOJE"] = "1"
    else:
        env.pop("DRE_ATE_HOJE", None)
    r = subprocess.run([sys.executable, str(script), *(args or [])], cwd=script.parent, env=env)
    return r.returncode == 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--diario", action="store_true", help="inclui o mês atual até hoje")
    args = ap.parse_args()

    hoje = date.today()
    falhas: list[str] = []

    if not rodar(FOCCO):
        falhas.append("DRE Focco")

    if args.diario:
        inicio = hoje.replace(day=1).isoformat()
        if not rodar(FOCCO_VENDAS, ["--inicio", inicio, "--fim", hoje.isoformat()]):
            falhas.append("Vendas Focco (mês atual)")
        if hoje.day <= DIAS_FECHAMENTO and not rodar(OTICAS):
            falhas.append("DRE óticas (mês fechado)")
        if not rodar(OTICAS, ate_hoje=True):
            falhas.append("DRE óticas (mês atual)")
    elif not rodar(OTICAS):
        falhas.append("DRE óticas")

    if falhas:
        print(f"Falhou: {', '.join(falhas)}", flush=True)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
