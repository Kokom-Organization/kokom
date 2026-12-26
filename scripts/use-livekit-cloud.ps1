param([string]$StackEnv = '.local/stack.env', [string]$CloudEnv = '.local/livekit-cloud.env')
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
try {
  if (-not (Test-Path -LiteralPath $CloudEnv)) {
    New-Item -ItemType Directory -Path '.local' -Force | Out-Null
    Copy-Item -LiteralPath 'services/call/livekit-cloud.env.template' -Destination $CloudEnv
    Write-Host "Fill in $CloudEnv with your LiveKit Cloud URL, API key and secret, then rerun this command."
    exit 1
  }
  $settings = @{}
  foreach ($line in [IO.File]::ReadAllLines((Join-Path $projectRoot $CloudEnv))) {
    if ($line -match '^\s*(CALL_LIVEKIT_[A-Z_]+)\s*=(.*)$') { $settings[$matches[1]] = $matches[2].Trim().Trim('"').Trim("'") }
  }
  foreach ($key in @('CALL_LIVEKIT_URL','CALL_LIVEKIT_PUBLIC_URL','CALL_LIVEKIT_API_KEY','CALL_LIVEKIT_API_SECRET')) {
    if (-not $settings[$key] -or $settings[$key] -match 'YOUR_') { throw "Set $key in $CloudEnv. Keep secrets out of chat." }
  }
  $server = [Uri]$settings.CALL_LIVEKIT_URL; $public = [Uri]$settings.CALL_LIVEKIT_PUBLIC_URL
  if ($server.Scheme -ne 'https' -or $public.Scheme -ne 'wss' -or $server.Host -ne $public.Host -or -not $server.Host.EndsWith('.livekit.cloud') -or $server.AbsolutePath -ne '/' -or $public.AbsolutePath -ne '/') {
    throw 'Use matching https://PROJECT.livekit.cloud and wss://PROJECT.livekit.cloud URLs.'
  }
  if ($settings.CALL_LIVEKIT_API_SECRET.Length -lt 32) { throw 'The LiveKit API secret appears incomplete.' }
  & docker compose --env-file $StackEnv --env-file $CloudEnv -p kokom-shared -f docker-compose.yml -f docker-compose.livekit-cloud.yml up -d --no-deps --force-recreate --wait --wait-timeout 60 call
  if ($LASTEXITCODE -ne 0) { throw 'Call service did not become ready. Check the project URL and API credentials locally.' }
  Write-Host 'LiveKit Cloud is active for the local shared test app. Start a NEW call for testing.'
  $webhookOrigin = 'YOUR_NGROK_HTTPS_URL'
  try {
    $tunnels = (Invoke-RestMethod -Uri 'http://127.0.0.1:4040/api/tunnels' -TimeoutSec 2).tunnels
    $activeTunnel = $tunnels | Where-Object { $_.public_url -like 'https://*' -and $_.config.addr -match ':5174/?$' } | Select-Object -First 1
    if ($activeTunnel) { $webhookOrigin = $activeTunnel.public_url.TrimEnd('/') }
  } catch { }
  Write-Host "For prompt attendance updates, set the project webhook URL to: $webhookOrigin/api/calls/livekit/webhook"
  Write-Host 'Use the same project API key to sign webhooks. Do not share the API secret.'
  Write-Host 'Only the Call service changed; account/group/expense databases were retained.'
} finally { Pop-Location }
