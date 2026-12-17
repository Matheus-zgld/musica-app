@echo off
title Desativar inicio automatico - musica.
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\musica-server-autostart.vbs" >nul 2>&1
echo Inicio automatico removido.
pause
