@echo off
chcp 65001 >nul
title 激活拓航 CRM
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0runtime\Activate-Tuohang.ps1" -PackageRoot "%~dp0."
if errorlevel 1 pause
