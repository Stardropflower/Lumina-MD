@echo off
chcp 65001 >nul
setlocal
set "APP_DIR=%~dp0"
if "%~1"=="" (
  wscript.exe //nologo "%APP_DIR%Lumina-MD.vbs"
) else (
  wscript.exe //nologo "%APP_DIR%Lumina-MD.vbs" "%~1"
)
endlocal
