@echo off
rem Starts the viewer shell: one window with the agent tree viewer and the agentics viewer as tabs.
rem Installs and builds it first when needed, then leaves no console behind.
cd /d "%~dp0"
if not exist node_modules (
  call npm install || (pause & exit /b 1)
)
call npm run build || (pause & exit /b 1)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
