# Hook SessionEnd do Claude Code (2026-11-30).
# No Windows, fechar a sessão não derruba os processos filhos: o `vite` do
# `npm run dev` ficava rodando sozinho por dias, segurando a porta 5173.
# Encerra só o vite iniciado a partir DESTE projeto (e os filhos, ex. esbuild).

$projeto = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path

Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object {
    $_.CommandLine -and
    $_.CommandLine -like "*$projeto*" -and
    $_.CommandLine -match 'vite[\\/]bin[\\/]vite\.js'
  } |
  ForEach-Object {
    & taskkill.exe /PID $_.ProcessId /T /F | Out-Null
  }

exit 0
