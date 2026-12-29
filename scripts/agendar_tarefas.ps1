# Agenda no Windows TODAS as atualizacoes do aplicativo e do Power BI.
# Fonte unica: o que estiver aqui e o que roda. Rodar de novo e seguro
# (-Force substitui a tarefa com o mesmo nome).
#
#   powershell -ExecutionPolicy Bypass -File scripts/agendar_tarefas.ps1
#
# Rotinas (detalhes em docs/ATUALIZACOES.md):
#   Cobranca_Sync_Financeiro_Ciclone  5h,10h,12h,17h   Ciclone -> app (Focco)
#   Cobranca_Atualizar_SSOtica        6h          SSOtica -> app + Power BI (contas a receber,
#                                                 cancelados, parcelas sumidas)
#   Cobranca_Clientes_SSOtica         7h30        cadastro de clientes SSOtica -> app
#   Cobranca_Estoque_SSOtica          7h45        estoque das oticas SSOtica -> painel do OPTISTOCK
#   BI_ContasReceber_Focco            19h         planilha da Focco -> Power BI
#   BI_DRE_Diario                     22h         DRE Focco (Ciclone) + DRE oticas (SSOtica) -> Power BI,
#                                                 mes atual ate hoje (dias 1-6 tambem fecha o mes anterior)
#
# Todas: logon interativo (roda com a tela bloqueada; a DRE das oticas abre o
# Chrome), StartWhenAvailable (PC desligado no horario -> roda quando ligar)
# e 2 novas tentativas. Logs em scripts\<pasta>\saida\.
#
# Substitui (2026-11-12): Atualizar_BI, DRE_Atualizacao e "Python Oticas"
# (removidas aqui) e os antigos scripts/ssotica/agendar_*.ps1.
# Cedrus encerrado em 13/11/2026 (decisao do usuario): -RemoverCedrus tira a
# tarefa Rodar_Todos_os_Scripts_e_Upload_Cedrus.

param([switch]$RemoverCedrus)

$ErrorActionPreference = 'Stop'
$scripts = Split-Path -Parent $MyInvocation.MyCommand.Path
$python  = (Get-Command python).Source
$usuario = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive

function Config([int]$horas) {
  New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 10) `
    -ExecutionTimeLimit (New-TimeSpan -Hours $horas)
}

function Registrar($nome, $script, $argumentos, $gatilhos, $horas, $descricao) {
  $arquivo = Join-Path $scripts $script
  $acao = New-ScheduledTaskAction -Execute $python -Argument ("`"$arquivo`" $argumentos").Trim() `
            -WorkingDirectory (Split-Path -Parent $arquivo)
  Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $gatilhos -Settings (Config $horas) `
    -Principal $usuario -Description $descricao -Force | Out-Null
  "Agendada: $nome"
}

Registrar 'Cobranca_Sync_Financeiro_Ciclone' 'ciclone\sync_financeiro.py' '' `
  @((New-ScheduledTaskTrigger -Daily -At 5:00), (New-ScheduledTaskTrigger -Daily -At 10:00),
    (New-ScheduledTaskTrigger -Daily -At 12:00),
    (New-ScheduledTaskTrigger -Daily -At 17:00)) 1 `
  'Ciclone -> Sistema de Cobranca: financeiro da Focco Brasil (PROJETO_COBRANCA/scripts/ciclone).'

Registrar 'Cobranca_Atualizar_SSOtica' 'ssotica\atualizar_ssotica.py' '' `
  (New-ScheduledTaskTrigger -Daily -At 6:00) 2 `
  'SSOtica -> Power BI e Sistema de Cobranca: contas a receber, cancelados, parcelas sumidas (PROJETO_COBRANCA/scripts/ssotica).'

# Diario (08/12/2026, pedido do usuario; antes a cada 14 dias). 7h30: depois
# da Cobranca_Atualizar_SSOtica (6h), sem disputar a sessao da SSOtica. A
# exportacao leva ~30 s; rodada sem mudanca nao grava nada.
Registrar 'Cobranca_Clientes_SSOtica' 'ssotica\clientes_ssotica.py' '--gravar' `
  (New-ScheduledTaskTrigger -Daily -At 7:30) 1 `
  'SSOtica -> Sistema de Cobranca: cadastro de clientes (Cliente ID, telefones, nascimento, apelido, loja de cadastro, observacao) todo dia.'

# Estoque das oticas (11/12/2026): so baixa as planilhas para ssotica\saida\estoque,
# que o gateway do OPTISTOCK (Inventario_App/erp-gateway) le. Leva ~2 min.
Registrar 'Cobranca_Estoque_SSOtica' 'ssotica\estoque_ssotica.py' '' `
  (New-ScheduledTaskTrigger -Daily -At 7:45) 1 `
  'SSOtica -> OPTISTOCK: estoque de cada otica e venda de 30 dias, todo dia (PROJETO_COBRANCA/scripts/ssotica).'

Registrar 'BI_ContasReceber_Focco' 'focco\contas_receber_bi.py' '' `
  (New-ScheduledTaskTrigger -Daily -At 19:00) 1 `
  'Planilha _CONTAS A RECEBER OBEN (Dropbox) -> Power BI da Focco (PROJETO_COBRANCA/scripts/focco).'

# DRE diaria (05/12/2026, pedido do usuario: todo dia, fora do horario
# comercial). Substitui a BI_DRE_Mensal (dia 6, 10h), removida abaixo. Ate 6 h:
# nos dias 1-6 a DRE das oticas roda duas vezes (mes fechado + mes atual).
Registrar 'BI_DRE_Diario' 'atualizar_dre.py' '--diario' `
  (New-ScheduledTaskTrigger -Daily -At 22:00) 6 `
  'DRE Focco (Ciclone) + DRE oticas (SSOtica) -> Power BI, mes atual ate hoje (PROJETO_COBRANCA/scripts/atualizar_dre.py).'

foreach ($velha in 'Atualizar_BI', 'DRE_Atualização', 'Python Óticas', 'BI_DRE_Mensal') {
  if (Get-ScheduledTask -TaskName $velha -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $velha -Confirm:$false
    "Removida: $velha"
  }
}
if ($RemoverCedrus -and (Get-ScheduledTask -TaskName 'Rodar_Todos_os_Scripts_e_Upload_Cedrus' -ErrorAction SilentlyContinue)) {
  Unregister-ScheduledTask -TaskName 'Rodar_Todos_os_Scripts_e_Upload_Cedrus' -Confirm:$false
  'Removida: Rodar_Todos_os_Scripts_e_Upload_Cedrus'
}
