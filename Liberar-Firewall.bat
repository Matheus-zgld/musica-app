@echo off
title Liberar Porta 3333 no Firewall - musica.
:: Auto-eleva para Administrador se necessario
net session >nul 2>&1
if %errorlevel% neq 0 (
  powershell -Command "Start-Process '%~f0' -Verb RunAs"
  exit /b
)
echo Liberando porta TCP 3333 no Firewall do Windows (Perfis Privado e Publico)...
netsh advfirewall firewall delete rule name="musica. Server" >nul 2>&1
netsh advfirewall firewall add rule name="musica. Server" dir=in action=allow protocol=TCP localport=3333 profile=private,public
echo.
echo Pronto! Agora seu celular tambem consegue acessar diretamente via rede local (Wi-Fi).
pause
