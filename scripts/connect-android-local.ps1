param([string]$Serial)
$ErrorActionPreference = 'Stop'
$workspacePath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$portableAdb = Join-Path $workspacePath '.local/android-tools/sdk/platform-tools/adb.exe'
$adbCommand = if (Test-Path -LiteralPath $portableAdb) { $portableAdb } else { 'adb' }
$deviceArgs = if ($Serial) { @('-s',$Serial) } else { @('-d') }
$settings = @{}
Get-Content (Join-Path $workspacePath '.local/stack.env') | ForEach-Object {
    if ($_ -match '^([A-Z_]+)=(.*)$') { $settings[$matches[1]] = $matches[2] }
}
$gatewayPort = if ($settings.GATEWAY_PORT) { $settings.GATEWAY_PORT } else { '8080' }
$webPort = if ($settings.WEB_PORT) { $settings.WEB_PORT } else { '5173' }
$livekitPort = if ($settings.LIVEKIT_HTTP_PORT) { $settings.LIVEKIT_HTTP_PORT } else { '7880' }
foreach ($mapping in @(@('5173',$webPort),@('8080',$gatewayPort),@($livekitPort,$livekitPort))) {
    & $adbCommand @deviceArgs reverse "tcp:$($mapping[0])" "tcp:$($mapping[1])"
    if ($LASTEXITCODE -ne 0) { throw 'USB forwarding failed. Unlock the Android device and authorize USB debugging.' }
}
$apkPath = Join-Path $workspacePath 'apps/android/app/build/outputs/apk/debug/app-debug.apk'
if (-not (Test-Path -LiteralPath $apkPath)) { throw 'Build the debug APK first with scripts/build-android.ps1.' }
& $adbCommand @deviceArgs install -r $apkPath
if ($LASTEXITCODE -ne 0) { throw 'APK installation failed.' }
Write-Output 'Kokom installed. Keep USB connected and the local stack running. Physical call media still needs device verification.'
