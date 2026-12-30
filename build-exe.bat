@echo off
setlocal
cd /d "%~dp0"
title DedsiAiCodingDesktop build
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-exe.ps1"
set "code=%ERRORLEVEL%"
echo.
if not "%code%"=="0" echo Build failed, exit code %code%.
pause
exit /b %code%
