@echo off
title Configurar Link HTTPS Fixo - musica.
echo.
echo Verificando Tailscale...
"C:\Program Files\Tailscale\tailscale.exe" status
echo.
echo Ativando HTTPS fixo permanente para musica. (porta 3333)...
"C:\Program Files\Tailscale\tailscale.exe" serve --bg 3333
echo.
echo Status atual do seu link HTTPS fixo:
"C:\Program Files\Tailscale\tailscale.exe" serve status
echo.
pause
