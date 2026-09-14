param([string]$PackageRoot = (Split-Path -Parent $PSScriptRoot), [string]$DataRoot = "")
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
Import-Module (Join-Path $PSScriptRoot "GoodJob.Runtime.psm1") -Force
$context = New-GoodJobContext -PackageRoot $PackageRoot -DataRoot $DataRoot
Initialize-GoodJobDirectories -Context $context
$policy = Get-TuohangDistributionPolicy -Context $context
if (-not $policy) { throw "当前不是拓航商业客户包" }
$app = Get-ActiveAppDirectory -Context $context; Assert-TuohangLicensedApp -Context $context -AppDirectory $app
$cli = Join-Path $app "node_modules\@goodjob\integration-connector-sdk\dist\license-client-cli.js"
$key = Join-Path $context.RuntimeRoot "license-authority-public-key.pem"
if (Test-Path -LiteralPath $context.LicenseConfigFile) {
    $existing = try { Get-Content -LiteralPath $context.LicenseConfigFile -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $null }
    if ($existing -and $existing.licenseId) {
        Invoke-ExternalProcess -FilePath $context.NodeExe -Arguments @($cli, "check", $context.LicenseConfigFile) | Out-Null
        Write-Host "授权有效；默认包含 1 条产品线。" -ForegroundColor Green
        return
    }
}
$secure = Read-Host "请输入拓航 CRM 激活码（不显示）" -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try { $code = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
if ([string]::IsNullOrWhiteSpace($code)) { throw "激活码不能为空" }
try {
    Invoke-ExternalProcess -FilePath $context.NodeExe -Arguments @($cli, "activate", $context.LicenseConfigFile, [string]$policy.authorityOrigin, $key) -StandardInput $code | Out-Null
    Protect-GoodJobFile -Path $context.LicenseConfigFile
    Write-Host "激活成功；默认授权 1 条产品线，增加额度请联系管理员。" -ForegroundColor Green
} catch { throw } finally { $code = "" }
