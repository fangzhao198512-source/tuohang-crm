param([string]$PackageRoot = (Split-Path -Parent $PSScriptRoot), [string]$DataRoot = "")
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
Import-Module (Join-Path $PSScriptRoot "GoodJob.Runtime.psm1") -Force
$context = New-GoodJobContext -PackageRoot $PackageRoot -DataRoot $DataRoot
Initialize-GoodJobDirectories -Context $context
$appDirectory = Get-ActiveAppDirectory -Context $context
Assert-TuohangLicensedApp -Context $context -AppDirectory $appDirectory
$runnerDirectory = Join-Path $appDirectory "runner"
$runnerEntry = Join-Path $runnerDirectory "dist\cli.js"
$codexBinary = Resolve-TuohangCodexBinary
if (-not (Test-Path -LiteralPath $runnerEntry)) { throw "客户包缺少已构建的拓航 Runner" }
if (-not (Test-Path -LiteralPath $context.LicenseConfigFile)) { throw "拓航尚未激活" }
if (-not (Test-Path -LiteralPath $context.RunnerConfigFile)) { throw "Runner 尚未配对" }
if (-not $codexBinary) { throw "未找到已登录的 Codex Desktop CLI" }
[Environment]::SetEnvironmentVariable("GOODJOB_CODEX_BIN", $codexBinary, "Process")
[Environment]::SetEnvironmentVariable("GOODJOB_RUNNER_CONFIG", $context.RunnerConfigFile, "Process")
[Environment]::SetEnvironmentVariable("TUOHANG_LICENSE_CONFIG", $context.LicenseConfigFile, "Process")
[Environment]::SetEnvironmentVariable("GOODJOB_BROWSER_DATA_DIR", (Join-Path $context.DataRoot "browser-profile"), "Process")
[Environment]::SetEnvironmentVariable("GOODJOB_BROWSER_OUTPUT_DIR", (Join-Path $context.DataRoot "browser-output"), "Process")
[Environment]::SetEnvironmentVariable("GOODJOB_BROWSER_HEADLESS", "false", "Process")
$state = if (Test-Path -LiteralPath $context.RunnerStateFile) { try { Get-Content $context.RunnerStateFile -Raw | ConvertFrom-Json } catch { $null } }
$runnerOwned = $false
if ($state) { $runnerOwned = Test-OwnedProcess -PidValue (Get-StateValue $state "pid") -ExpectedPath $context.NodeExe -ExpectedStartedAt ([string](Get-StateValue $state "startedAt")) }
if ($runnerOwned) { return }
$outLog = Join-Path $context.LogsRoot "runner.out.log"; $errorLog = Join-Path $context.LogsRoot "runner.error.log"
$process = Start-Process -FilePath $context.NodeExe -ArgumentList @("dist\cli.js", "start") -WorkingDirectory $runnerDirectory -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $errorLog -PassThru
Start-Sleep -Milliseconds 1200
if ($process.HasExited) { throw "拓航 Runner 启动失败，请运行 RUNNER-DOCTOR.cmd" }
Write-JsonAtomic -Path $context.RunnerStateFile -Value ([ordered]@{ pid=$process.Id; nodePath=$context.NodeExe; startedAt=$process.StartTime.ToUniversalTime().ToString("o") })
Write-Host "拓航 Runner 已启动。" -ForegroundColor Green
