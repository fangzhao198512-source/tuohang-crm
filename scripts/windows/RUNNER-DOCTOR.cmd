@echo off
chcp 65001 >nul
title 拓航 Codex Runner 诊断
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0runtime\Doctor-TuohangRunner.ps1" -PackageRoot "%~dp0."
echo.
pause
