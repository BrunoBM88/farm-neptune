@echo off
chcp 65001 >nul
title Farm Neptune - servidor
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  O Node.js nao esta instalado neste computador.
  echo  Baixe a versao LTS em https://nodejs.org , instale e rode este arquivo de novo.
  echo.
  pause
  exit /b 1
)

set DIST=painel
if "%PORT%"=="" set PORT=8080

echo.
echo  Farm Neptune
echo  -------------------------------------------------------------
echo  Neste computador:   http://localhost:%PORT%
echo  Em outro aparelho da rede, use o IP deste computador:
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do echo                      http://%%a:%PORT%
echo.
echo  Deixe esta janela aberta enquanto usar o painel.
echo  -------------------------------------------------------------
echo.

start "" cmd /c "timeout /t 2 >nul & start http://localhost:%PORT%"
node servidor.cjs
pause
