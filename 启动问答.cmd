@echo off
chcp 65001 >nul
cd /d "%~dp0"
title YingShenBu - Chat

where node >nul 2>nul
if errorlevel 1 goto NONODE
if not exist ".env" goto NOENV

node tools\chat.mjs --interactive
echo.
pause
exit /b 0

:NONODE
echo.
echo   Node.js not found. Install Node 18+ from https://nodejs.org and run this file again.
echo.
pause
exit /b 1

:NOENV
echo.
echo   Missing .env. Create a file named .env in this folder containing:
echo   ZHIPU_API_KEY=your_key
echo.
pause
exit /b 1
