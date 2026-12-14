@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Instale Node.js 24 LTS e abra este arquivo novamente.
  pause
  exit /b 1
)
node -e "if(!require('node:module').registerHooks)process.exit(1)"
if errorlevel 1 (
  echo Atualize o Node.js para a versao 24 LTS.
  pause
  exit /b 1
)
if not exist "local\limits\node_modules\@electric-sql\pglite\package.json" (
  call npm install --prefix local/limits --ignore-scripts --no-audit --no-fund
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
set "LOCAL_PORT=3000"
node local/limits/server.mjs
pause
