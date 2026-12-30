@echo off
rem Windows entry point for the production deployment script.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0update-prod.ps1" %*
exit /b %ERRORLEVEL%
