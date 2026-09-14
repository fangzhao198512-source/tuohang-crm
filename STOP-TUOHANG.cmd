@echo off
chcp 65001 >nul
title 拓航 CRM 停止
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0runtime\Stop-GoodJob.ps1" -PackageRoot "%~dp0."
if errorlevel 1 pause
