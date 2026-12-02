@echo off
chcp 65001 >nul
title 《北城》一鍵啟動器
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0beicheng\scripts\start-beicheng.ps1"
if errorlevel 1 (
  echo.
  echo 啟動過程發生問題，請查看上方訊息。
  pause
)
