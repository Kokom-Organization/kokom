param([string]$Origin = 'http://localhost:5173', [switch]$Release)
$ErrorActionPreference = 'Stop'
$projectPath = Join-Path $PSScriptRoot '../apps/android'
$portableConfig = Join-Path $PSScriptRoot '../.local/android-tools/toolchain.json'
if (Test-Path -LiteralPath $portableConfig) {
    $portable = Get-Content -LiteralPath $portableConfig -Raw | ConvertFrom-Json
    $env:JAVA_HOME = $portable.javaHome
    $env:ANDROID_HOME = $portable.androidHome
    $env:ANDROID_USER_HOME = $portable.androidUserHome
    $env:GRADLE_USER_HOME = $portable.gradleUserHome
    $env:JAVA_TOOL_OPTIONS = '-Djava.net.preferIPv4Stack=true -Duser.home="' + $portable.javaUserHome + '"'
}
if (-not $env:JAVA_HOME -and -not (Get-Command java -ErrorAction SilentlyContinue)) { throw 'Install JDK 17 or set JAVA_HOME to the Android Studio jbr folder.' }
if (-not $env:ANDROID_HOME -and -not (Test-Path (Join-Path $projectPath 'local.properties'))) { throw 'Set ANDROID_HOME to your Android SDK, or configure apps/android/local.properties.' }
Push-Location $projectPath
try {
    $target = if ($Release) { 'assembleRelease' } else { 'assembleDebug' }
    $portableGradle = Join-Path $PSScriptRoot '../.local/android-tools/gradle-8.9/bin/gradle.bat'
    $gradleCommand = if (Test-Path -LiteralPath $portableGradle) { $portableGradle } else { './gradlew.bat' }
    & $gradleCommand $target "-PkokomOrigin=$Origin" --no-daemon
    if ($LASTEXITCODE -ne 0) { throw 'Android build failed.' }
} finally { Pop-Location }
