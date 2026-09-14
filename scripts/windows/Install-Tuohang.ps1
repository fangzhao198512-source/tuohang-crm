param([string]$PackageRoot = (Split-Path -Parent $PSScriptRoot))
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$source = [IO.Path]::GetFullPath($PackageRoot).TrimEnd('\')
$target = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA "Programs\TuohangCRM")).TrimEnd('\')
if ($source.Equals($target, [StringComparison]::OrdinalIgnoreCase)) { Write-Host "拓航 CRM 已在安装目录。" -ForegroundColor Green; return }
if (Test-Path -LiteralPath $target) { throw "已安装拓航 CRM，请使用 UPDATE-TUOHANG.cmd 升级" }
$parent = Split-Path -Parent $target; [IO.Directory]::CreateDirectory($parent) | Out-Null
$staging = Join-Path $parent ("TuohangCRM.install-" + [Guid]::NewGuid().ToString('N'))
try {
    [IO.Directory]::CreateDirectory($staging) | Out-Null
    $copy = Start-Process robocopy.exe -ArgumentList @($source, $staging, "/E", "/COPY:DAT", "/DCOPY:DAT", "/R:2", "/W:1", "/XJ", "/NFL", "/NDL", "/NJH", "/NJS") -Wait -PassThru -WindowStyle Hidden
    if ($copy.ExitCode -ge 8) { throw "安装文件复制失败，Robocopy 退出码 $($copy.ExitCode)" }
    foreach ($required in @("START-TUOHANG.cmd", "ACTIVATE-TUOHANG.cmd", "runtime\customer-distribution.json", "app\EDITION.json")) { if (-not (Test-Path -LiteralPath (Join-Path $staging $required))) { throw "客户包缺少：$required" } }
    Move-Item -LiteralPath $staging -Destination $target
    $shell = New-Object -ComObject WScript.Shell; $programs = Join-Path ([Environment]::GetFolderPath("Programs")) "拓航 CRM"; [IO.Directory]::CreateDirectory($programs) | Out-Null
    foreach ($shortcutPath in @((Join-Path ([Environment]::GetFolderPath("Desktop")) "拓航 CRM.lnk"), (Join-Path $programs "拓航 CRM.lnk"))) {
        $shortcut = $shell.CreateShortcut($shortcutPath); $shortcut.TargetPath = Join-Path $target "START-TUOHANG.cmd"; $shortcut.WorkingDirectory = $target
        $icon = Join-Path $target "assets\tuohang-ship.ico"; if (Test-Path $icon) { $shortcut.IconLocation = "$icon,0" }; $shortcut.Save()
    }
    Write-Host "拓航 CRM 已安装到：$target" -ForegroundColor Green
    Write-Host "即将进入激活并启动流程；激活成功后会自动打开拓航 CRM。" -ForegroundColor Cyan
    Start-Process -FilePath (Join-Path $target "START-TUOHANG.cmd") -WorkingDirectory $target | Out-Null
} finally { if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue } }
