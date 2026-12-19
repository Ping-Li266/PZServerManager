@echo off
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
call npm run build
call npx electron .
