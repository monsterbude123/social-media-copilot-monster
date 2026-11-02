@echo off
REM 双击运行即可。把 Chrome 装插件的流程包一层，避免 PowerShell 执行策略拦截 .ps1。
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-to-chrome.ps1" %*
echo.
pause
