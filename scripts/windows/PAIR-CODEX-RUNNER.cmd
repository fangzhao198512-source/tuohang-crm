@echo off
chcp 65001 >nul
title 配对拓航 Codex Runner
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0runtime\Pair-TuohangRunner.ps1" -PackageRoot "%~dp0."
if errorlevel 1 pause
