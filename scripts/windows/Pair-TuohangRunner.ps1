param([string]$PackageRoot = (Split-Path -Parent $PSScriptRoot), [string]$DataRoot = "")
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
Import-Module (Join-Path $PSScriptRoot "GoodJob.Runtime.psm1") -Force
$context = New-GoodJobContext -PackageRoot $PackageRoot -DataRoot $DataRoot
$app = Get-ActiveAppDirectory -Context $context; Assert-TuohangLicensedApp -Context $context -AppDirectory $app
$runnerDir = Join-Path $app "runner"; $runner = Join-Path $runnerDir "dist\cli.js"; $codex = Resolve-TuohangCodexBinary
if (-not (Wait-HttpReady -Url "http://127.0.0.1:$($context.ApiPort)/api/health" -TimeoutSeconds 3)) { throw "请先启动拓航 CRM" }
if (-not $codex) { throw "未找到已登录的 Codex Desktop CLI" }
[Environment]::SetEnvironmentVariable("GOODJOB_CODEX_BIN", $codex, "Process"); [Environment]::SetEnvironmentVariable("GOODJOB_RUNNER_CONFIG", $context.RunnerConfigFile, "Process"); [Environment]::SetEnvironmentVariable("TUOHANG_LICENSE_CONFIG", $context.LicenseConfigFile, "Process")
$workspace = Read-Host "请输入允许 Codex 处理的工作目录绝对路径"; if (-not (Test-Path -LiteralPath $workspace -PathType Container)) { throw "工作目录不存在" }
$code = Read-Host "请输入 CRM 生成的一次性配对码"; if (-not $code) { throw "配对码不能为空" }
Invoke-ExternalProcess -FilePath $context.NodeExe -Arguments @($runner, "pair", "--server", "http://127.0.0.1:$($context.ApiPort)", "--code-stdin", "--workspace", [IO.Path]::GetFullPath($workspace)) -WorkingDirectory $runnerDir -StandardInput $code | Out-Null
$code = ""; Protect-GoodJobFile -Path $context.RunnerConfigFile
& (Join-Path $PSScriptRoot "Start-GoodJob-Runner.ps1") -PackageRoot $context.PackageRoot -DataRoot $context.DataRoot
