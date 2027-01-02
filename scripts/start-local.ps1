param([switch]$Build)
$ErrorActionPreference = 'Stop'
$workspacePath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Push-Location $workspacePath
try {
    if (-not (Test-Path '.local/stack.env')) { throw 'Initialize the local stack first with pnpm stack:up.' }
    $composeArgs = @('compose','--env-file','.local/stack.env','-p','kokom-shared','-f','docker-compose.yml','-f','docker-compose.web.yml','up','-d','--wait','--wait-timeout','240')
    if ($Build) { $composeArgs += '--build' }
    & docker @composeArgs
    if ($LASTEXITCODE -ne 0) { throw 'Local stack startup failed.' }
    Write-Output 'Kokom is running at http://localhost:5173 (default web port).'
} finally { Pop-Location }
