@echo off
chcp 65001 >nul
title 停止 GoodJob CRM
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0runtime\Stop-GoodJob.ps1" -PackageRoot "%~dp0."
if errorlevel 1 pause
