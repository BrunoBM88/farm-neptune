@echo off
rem Abre o painel numa janela de app em tela cheia (sem barra de endereco).
rem Uso: abrir-painel.cmd [endereco]   (padrao: http://localhost:5173)
rem Para sair da tela cheia: F11.  Para fechar: Alt+F4.
set URL=%1
if "%URL%"=="" set URL=http://localhost:5173
set EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe
if not exist "%EDGE%" set EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe
start "" "%EDGE%" --app=%URL% --start-fullscreen --user-data-dir="%LOCALAPPDATA%\FarmNeptuneApp"
