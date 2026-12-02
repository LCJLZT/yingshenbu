@echo off
chcp 65001 >nul
cd /d "%~dp0"
title YingShenBu - Retrieval only

where node >nul 2>nul
if errorlevel 1 goto NONODE

node tools\ask.mjs
echo.
pause
exit /b 0

:NONODE
echo.
echo   Node.js not found. Install Node 18+ from https://nodejs.org and run this file again.
echo.
pause
exit /b 1
