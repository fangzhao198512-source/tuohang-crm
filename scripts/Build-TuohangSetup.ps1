param(
    [string]$Version = "",
    [string]$PackageRoot = "",
    [string]$OutputDirectory = "",
    [string]$Compiler = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
if ([string]::IsNullOrWhiteSpace($Version)) {
    $productConfig = Get-Content -LiteralPath (Join-Path $projectRoot "frontend\public\product-config.json") -Raw | ConvertFrom-Json
    $Version = [string]$productConfig.version
}
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "版本号必须是 x.y.z：$Version" }

if ([string]::IsNullOrWhiteSpace($PackageRoot)) {
    $PackageRoot = Join-Path $projectRoot "dist-packages\.tuohang-windows-build\Tuohang-CRM-Windows-v$Version"
}
if ([string]::IsNullOrWhiteSpace($OutputDirectory)) {
    $OutputDirectory = Join-Path $projectRoot "dist-packages"
}
$PackageRoot = [IO.Path]::GetFullPath($PackageRoot).TrimEnd('\')
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory).TrimEnd('\')

$required = @(
    "START-TUOHANG.cmd",
    "STOP-TUOHANG.cmd",
    "LICENSED-EDITION.json",
    "assets\tuohang-ship.ico",
    "runtime\customer-distribution.json",
    "app\EDITION.json"
)
foreach ($relativePath in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $PackageRoot $relativePath))) {
        throw "密封客户包缺少：$relativePath"
    }
}

$edition = Get-Content -LiteralPath (Join-Path $PackageRoot "app\EDITION.json") -Raw | ConvertFrom-Json
if ([string]$edition.edition -ne "licensed" -or [string]$edition.productId -ne "tuohang") {
    throw "只允许把拓航 licensed 客户包编译为安装程序"
}

if ([string]::IsNullOrWhiteSpace($Compiler)) {
    $candidates = @(
        (Join-Path $env:ProgramFiles "NSIS\makensis.exe"),
        (Join-Path ${env:ProgramFiles(x86)} "NSIS\makensis.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\NSIS\makensis.exe")
    )
    $Compiler = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}
if ([string]::IsNullOrWhiteSpace($Compiler) -or -not (Test-Path -LiteralPath $Compiler)) {
    throw "未找到 NSIS 编译器 makensis.exe"
}

[IO.Directory]::CreateDirectory($OutputDirectory) | Out-Null
$installerPath = Join-Path $OutputDirectory "Tuohang-CRM-Setup-v$Version.exe"
$checksumPath = "$installerPath.sha256"
if (Test-Path -LiteralPath $installerPath) { Remove-Item -LiteralPath $installerPath -Force }
if (Test-Path -LiteralPath $checksumPath) { Remove-Item -LiteralPath $checksumPath -Force }

$definition = Join-Path $projectRoot "scripts\windows\Tuohang-CRM.nsi"
Write-Host "正在生成拓航 CRM 标准 Windows 安装程序……" -ForegroundColor Cyan
& $Compiler "/INPUTCHARSET" "UTF8" "/DAPP_VERSION=$Version" "/DPACKAGE_SOURCE=$PackageRoot" "/DOUTPUT_DIR=$OutputDirectory" $definition
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $installerPath)) {
    throw "NSIS 编译失败，退出码：$LASTEXITCODE"
}

$hash = (Get-FileHash -LiteralPath $installerPath -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText($checksumPath, "$hash  $([IO.Path]::GetFileName($installerPath))`r`n", (New-Object Text.UTF8Encoding -ArgumentList $false))
$file = Get-Item -LiteralPath $installerPath

Write-Host "安装程序已生成：$($file.FullName)" -ForegroundColor Green
Write-Host "大小：$($file.Length) 字节" -ForegroundColor Green
Write-Host "SHA-256：$hash" -ForegroundColor Green

[pscustomobject]@{
    Installer = $file.FullName
    Bytes = $file.Length
    Sha256 = $hash
    ChecksumFile = $checksumPath
    Edition = [string]$edition.edition
    ProductId = [string]$edition.productId
}
