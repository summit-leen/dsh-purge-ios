@echo off
setlocal
set "SNAP=%~dp0"
set "DSH_SURFACE=desktop"
set "DSH_HOME=C:\Users\19414\.dsh"
set "DSH_BASE=D:\DeepSeekHarness\resources\app\dsh\node_modules\@deepseek-ai"
set "ELECTRON_RUN_AS_NODE=1"
set "APP=D:\DeepSeekHarness\DeepSeek Harness.exe"
set "PURGE=C:\Users\19414\.dsh\profiles\desktop\node_modules\dsh-purge-community\bin\dsh-purge.js"
if not exist "%SNAP%logs" mkdir "%SNAP%logs"
set "LOG=%SNAP%logs\last-revert.txt"
echo === REVERT to vanilla host ===
"%APP%" "%PURGE%" --revert > "%LOG%" 2>&1
type "%LOG%"
echo [cleanup] removing CLI-shim residue...
python "%~dp0cleanup.py"
echo.
echo [saved] %LOG%
echo Restart DeepSeek Harness. prompt-inject.md stays (injection kept).
pause
