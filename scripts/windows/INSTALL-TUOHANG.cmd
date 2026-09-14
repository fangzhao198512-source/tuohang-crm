@echo off
chcp 65001 >nul
title 安装拓航 CRM
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0runtime\Install-Tuohang.ps1" -PackageRoot "%~dp0."
if errorlevel 1 pause
