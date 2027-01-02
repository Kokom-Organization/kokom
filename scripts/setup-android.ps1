param([switch]$AcceptAndroidLicense)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if (-not $AcceptAndroidLicense) { throw 'Read https://developer.android.com/studio/terms and rerun with -AcceptAndroidLicense after accepting the Android SDK license.' }
$workspacePath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$toolsPath = Join-Path $workspacePath '.local/android-tools'
New-Item -ItemType Directory -Force -Path $toolsPath | Out-Null
function Get-VerifiedArchive([string]$Url, [string]$Destination, [string]$Algorithm, [string]$Expected) {
    if (-not (Test-Path -LiteralPath $Destination)) { Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $Destination }
    $actual = (Get-FileHash -LiteralPath $Destination -Algorithm $Algorithm).Hash
    if ($actual -ne $Expected) { throw "Download checksum mismatch: $Destination" }
}
$jdkPath = Join-Path $toolsPath 'jdk'
if (-not (Get-ChildItem -LiteralPath $jdkPath -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path (Join-Path $_.FullName 'bin/java.exe') })) {
    $metadata = Invoke-RestMethod -Uri 'https://api.adoptium.net/v3/assets/latest/17/hotspot?architecture=x64&image_type=jdk&os=windows&vendor=eclipse'
    $package = $metadata[0].binary.package
    Write-Output 'Downloading verified Temurin JDK 17...'
    Get-VerifiedArchive $package.link (Join-Path $toolsPath 'jdk.zip') 'SHA256' $package.checksum
    Expand-Archive -LiteralPath (Join-Path $toolsPath 'jdk.zip') -DestinationPath $jdkPath -Force
}
$javaDirectory = Get-ChildItem -LiteralPath $jdkPath -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'bin/java.exe') } | Select-Object -First 1
if (-not $javaDirectory) { throw 'The portable JDK was not found after extraction.' }
$commandPath = Join-Path $toolsPath 'commandline/cmdline-tools/bin/sdkmanager.bat'
if (-not (Test-Path -LiteralPath $commandPath)) {
    [xml]$repository = (Invoke-WebRequest -UseBasicParsing -Uri 'https://dl.google.com/android/repository/repository2-1.xml').Content
    $sdkPackage = $repository.SelectNodes("//*[local-name()='remotePackage']") | Where-Object { $_.GetAttribute('path') -eq 'cmdline-tools;13.0' } | Select-Object -First 1
    $archive = $sdkPackage.SelectNodes(".//*[local-name()='archive']") | Where-Object { $_.SelectSingleNode("*[local-name()='host-os']").InnerText -eq 'windows' } | Select-Object -First 1
    $complete = $archive.SelectSingleNode("*[local-name()='complete']")
    $url = 'https://dl.google.com/android/repository/' + $complete.SelectSingleNode("*[local-name()='url']").InnerText
    $checksum = $complete.SelectSingleNode("*[local-name()='checksum']").InnerText
    if (-not $checksum) { throw 'The SDK archive checksum is missing.' }
    Write-Output 'Downloading verified Android command-line tools 13.0...'
    Get-VerifiedArchive $url (Join-Path $toolsPath 'commandline.zip') 'SHA1' $checksum
    Expand-Archive -LiteralPath (Join-Path $toolsPath 'commandline.zip') -DestinationPath (Join-Path $toolsPath 'commandline') -Force
}
$env:JAVA_HOME = $javaDirectory.FullName
$env:ANDROID_HOME = Join-Path $toolsPath 'sdk'
$env:ANDROID_USER_HOME = Join-Path $toolsPath 'android-user'
$env:GRADLE_USER_HOME = Join-Path $toolsPath 'gradle'
$env:JAVA_TOOL_OPTIONS = '-Djava.net.preferIPv4Stack=true -Duser.home="' + (Join-Path $toolsPath 'user') + '"'
New-Item -ItemType Directory -Force -Path $env:ANDROID_HOME,$env:ANDROID_USER_HOME,$env:GRADLE_USER_HOME,(Join-Path $toolsPath 'user') | Out-Null
Write-Output 'Installing Android SDK platform 35, build tools 35.0.0 and platform tools...'
$sdkLog = Join-Path $toolsPath 'sdk-install.log'
$ErrorActionPreference = 'Continue'
try {
    @('y','y','y','y','y','y','y','y','y','y') | & $commandPath "--sdk_root=$env:ANDROID_HOME" 'platform-tools' 'platforms;android-35' 'build-tools;35.0.0' *> $sdkLog
    $sdkExitCode = $LASTEXITCODE
} finally { $ErrorActionPreference = 'Stop' }
if ($sdkExitCode -ne 0) { throw "Android SDK installation failed. See $sdkLog" }
if (-not (Test-Path (Join-Path $env:ANDROID_HOME 'platforms/android-35/android.jar'))) { throw 'Android platform 35 was not installed.' }
$gradlePath = Join-Path $toolsPath 'gradle-8.9'
if (-not (Test-Path (Join-Path $gradlePath 'bin/gradle.bat'))) {
    Write-Output 'Downloading verified Gradle 8.9...'
    $gradleArchive = Join-Path $toolsPath 'gradle-8.9-bin.zip'
    Get-VerifiedArchive 'https://downloads.gradle.org/distributions/gradle-8.9-bin.zip' $gradleArchive 'SHA256' 'd725d707bfabd4dfdc958c624003b3c80accc03f7037b5122c4b1d0ef15cecab'
    Expand-Archive -LiteralPath $gradleArchive -DestinationPath $toolsPath -Force
}
@{ javaHome=$env:JAVA_HOME; androidHome=$env:ANDROID_HOME; androidUserHome=$env:ANDROID_USER_HOME; gradleUserHome=$env:GRADLE_USER_HOME; javaUserHome=(Join-Path $toolsPath 'user') } | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $toolsPath 'toolchain.json')
Write-Output 'Portable Android toolchain is ready. Run scripts/build-android.ps1 to build the APK.'
