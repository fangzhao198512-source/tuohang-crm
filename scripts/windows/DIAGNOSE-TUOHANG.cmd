@echo off
chcp 65001 >nul
title 拓航 CRM 诊断
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0runtime\Diagnose-GoodJob.ps1" -PackageRoot "%~dp0."
echo.
pause
