param([string]$PackageRoot = (Split-Path -Parent $PSScriptRoot), [string]$DataRoot = "")
Import-Module (Join-Path $PSScriptRoot "GoodJob.Runtime.psm1") -Force
$context = New-GoodJobContext -PackageRoot $PackageRoot -DataRoot $DataRoot; $app = Get-ActiveAppDirectory -Context $context; $codex = Resolve-TuohangCodexBinary
$checks = [ordered]@{ licensedDistribution=$false; activated=(Test-Path $context.LicenseConfigFile); runnerPackaged=(Test-Path (Join-Path $app "runner\dist\cli.js")); runnerPaired=(Test-Path $context.RunnerConfigFile); codexDesktopCli=[bool]$codex; codexCodeModeHost=($codex -and (Test-Path (Join-Path (Split-Path $codex) "codex-code-mode-host.exe"))) }
try { Assert-TuohangLicensedApp -Context $context -AppDirectory $app; $checks.licensedDistribution=$true } catch { }
Write-Host "拓航 Codex Runner 诊断" -ForegroundColor Cyan; $checks.GetEnumerator() | ForEach-Object { Write-Host "$($_.Key)：$($_.Value)" }
if ($codex) { Write-Host "Codex：$codex" }; Write-Host "授权默认 1 条产品线；Runner 日志：$($context.LogsRoot)"
