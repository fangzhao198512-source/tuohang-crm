param([string]$PackageRoot = (Split-Path -Parent $PSScriptRoot), [string]$DataRoot = "", [switch]$NoBrowser)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
Import-Module (Join-Path $PSScriptRoot "GoodJob.Runtime.psm1") -Force
$context = New-GoodJobContext -PackageRoot $PackageRoot -DataRoot $DataRoot
Initialize-GoodJobDirectories -Context $context
if ((Test-Path -LiteralPath $context.DistributionPolicyFile) -and -not (Test-Path -LiteralPath $context.LicenseConfigFile)) {
    Write-Host "首次使用需要激活拓航 CRM。" -ForegroundColor Yellow
    & (Join-Path $PSScriptRoot "Activate-Tuohang.ps1") -PackageRoot $context.PackageRoot -DataRoot $context.DataRoot
}
& (Join-Path $PSScriptRoot "Start-GoodJob.ps1") -PackageRoot $context.PackageRoot -DataRoot $context.DataRoot -NoBrowser
if (Test-Path -LiteralPath $context.RunnerConfigFile) {
    & (Join-Path $PSScriptRoot "Start-GoodJob-Runner.ps1") -PackageRoot $context.PackageRoot -DataRoot $context.DataRoot
} else {
    Write-Host "CRM 已启动；Codex Runner 尚未配对，可稍后使用 PAIR-CODEX-RUNNER.cmd 完成。" -ForegroundColor Yellow
}
if (-not $NoBrowser) { Start-Process "http://127.0.0.1:$($context.ApiPort)" }
