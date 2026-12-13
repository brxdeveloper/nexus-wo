@echo off
setlocal
cd /d "%~dp0"

rem --- pede permissao de Administrador (necessario para o electron-builder gravar o icone no .exe)
net session >nul 2>&1
if errorlevel 1 (
  echo Pedindo permissao de Administrador...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

where node >nul 2>nul
if errorlevel 1 (
  echo Instale o Node.js LTS primeiro: https://nodejs.org
  pause
  exit /b 1
)

set CSC_IDENTITY_AUTO_DISCOVERY=false
if exist dist rmdir /s /q dist
if exist SAIDA rmdir /s /q SAIDA

call npm install
if errorlevel 1 goto erro
call npm run dist
if errorlevel 1 goto erro

mkdir SAIDA
copy /y "dist\Nexus Optimizer Setup.exe" "SAIDA\" >nul
copy /y "dist\Nexus Optimizer Portable.exe" "SAIDA\" >nul
ie4uinit.exe -show >nul 2>&1

echo.
echo Pronto! Os arquivos soltos (sem pasta) estao em: SAIDA
echo   Nexus Optimizer Setup.exe     = instalador
echo   Nexus Optimizer Portable.exe  = um unico .exe, roda de qualquer lugar
start "" "SAIDA"
pause
exit /b 0

:erro
echo.
echo Ocorreu um erro. Copie a mensagem acima e me envie.
pause
exit /b 1
