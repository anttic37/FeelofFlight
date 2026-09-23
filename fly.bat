@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\open-game.ps1" %*
if errorlevel 1 (
  echo.
  echo The game could not be opened. See the error above.
  pause
  exit /b 1
)
