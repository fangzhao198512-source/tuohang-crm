@echo off
chcp 65001 >nul
title 拓航 CRM 启动
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0runtime\Start-Tuohang-All.ps1" -PackageRoot "%~dp0."
if errorlevel 1 (
  echo.
  echo 启动失败，请运行 DIAGNOSE-TUOHANG.cmd 查看原因。
  pause
)
