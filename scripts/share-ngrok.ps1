param(
  [int]$Port = 5174,
  [string]$StackEnv = '.local/stack.env'
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
try {
  if (-not (Get-Command ngrok -ErrorAction SilentlyContinue)) {
    throw 'Install ngrok first: https://ngrok.com/download/windows'
  }
  if (-not (Test-Path -LiteralPath $StackEnv)) {
    throw "Missing $StackEnv. Start the full local test stack first."
  }
  $health = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 5
  if ($health.StatusCode -ne 200) { throw "The local app on port $Port is not healthy." }
  # Check authentication configuration without displaying its contents.
  $configValid = $false
  try { & ngrok config check *> $null; $configValid = $LASTEXITCODE -eq 0 } catch { }
  if (-not $configValid) {
    Write-Host 'Connect ngrok to your account first. Get your token from:'
    Write-Host 'https://dashboard.ngrok.com/get-started/your-authtoken'
    Write-Host 'Then run locally: ngrok config add-authtoken YOUR_TOKEN'
    Write-Host 'Do not paste the token into chat. Run this script again afterward.'
    exit 1
  }
  function Read-Tunnels {
    try { return (Invoke-RestMethod -Uri 'http://127.0.0.1:4040/api/tunnels' -TimeoutSec 2).tunnels }
    catch { return @() }
  }
  $tunnels = @(Read-Tunnels)
  if ($tunnels.Count -eq 0) {
    $ngrokCommand = (Get-Command ngrok).Source
    $agent = Start-Process -FilePath $ngrokCommand -ArgumentList @('http', "http://127.0.0.1:$Port") -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $projectRoot '.local/ngrok-output.log') -RedirectStandardError (Join-Path $projectRoot '.local/ngrok-error.log')
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
      Start-Sleep -Milliseconds 500
      $tunnels = @(Read-Tunnels)
      if ($tunnels.Count -gt 0 -or $agent.HasExited) { break }
    }
  }
  $tunnel = $tunnels | Where-Object {
    $_.public_url -like 'https://*' -and $_.config.addr -match "^(https?://)?(localhost|127\.0\.0\.1):$Port/?$"
  } | Select-Object -First 1
  if (-not $tunnel) {
    $agentErrors = ''
    foreach ($logName in @('.local/ngrok-error.log', '.local/ngrok-output.log')) {
      if (Test-Path -LiteralPath $logName) { $agentErrors += [IO.File]::ReadAllText((Join-Path $projectRoot $logName)) }
    }
    if ($agentErrors -match 'ERR_NGROK_121') {
      throw 'The installed ngrok agent is too old for your account (ERR_NGROK_121). Run: ngrok update. Then rerun this helper. Your account configuration is retained.'
    }
    if ($agentErrors -match 'ERR_NGROK_(4018|105)\b') {
      throw 'ngrok rejected its account configuration. Set a valid token locally with: ngrok config add-authtoken YOUR_TOKEN. Do not share the token in chat.'
    }
    throw "No ngrok HTTPS tunnel for port $Port. Check .local/ngrok-error.log or run ngrok http $Port locally. Existing tunnels were left running."
  }
  $publicOrigin = ([Uri]$tunnel.public_url).GetLeftPart([System.UriPartial]::Authority)
  $origins = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,$publicOrigin"
  $override = @{ services = @{ gateway = @{ environment = @{ GATEWAY_CORS_ORIGINS = $origins } } } }
  $overridePath = Join-Path $projectRoot '.local/ngrok-cors.compose.json'
  [IO.File]::WriteAllText($overridePath, ($override | ConvertTo-Json -Depth 6), (New-Object Text.UTF8Encoding($false)))
  & docker compose --env-file $StackEnv -p kokom-shared -f docker-compose.yml -f $overridePath up -d --no-deps --force-recreate gateway
  if ($LASTEXITCODE -ne 0) { throw 'Could not update gateway CORS. The ngrok agent is still running.' }
  # A denied origin returns 403 even for liveness; verify the new allowlist locally.
  $gatewayReady = $false
  for ($attempt = 0; $attempt -lt 10; $attempt++) {
    try {
      $verified = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:28080/health' -Headers @{ Origin = $publicOrigin } -TimeoutSec 2
      if ($verified.StatusCode -eq 200) { $gatewayReady = $true; break }
    } catch { }
    Start-Sleep -Milliseconds 500
  }
  if (-not $gatewayReady) { throw 'Gateway origin check failed.' }
  Write-Host ''
  Write-Host "Share this link with your teammates: $publicOrigin"
  Write-Host 'Keep Docker and this laptop running. Only share the link with your testers.'
  Write-Host 'This uses the local test database, separate from M1/M2 databases.'
  Write-Host 'Live audio/video calls require additional LiveKit connectivity setup.'
  Write-Host 'Stop sharing by stopping ngrok; its agent process is visible in Task Manager.'
} finally {
  Pop-Location
}
