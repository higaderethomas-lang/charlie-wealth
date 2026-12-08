@echo off
rem Double-cliquez sur ce fichier pour lancer Charlie Wealth (Windows).
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto sansnode
node -e "process.exit(Number(process.versions.node.split('.')[0]) < 20 ? 1 : 0)"
if errorlevel 1 goto sansnode

node lancer.mjs
pause
exit /b 0

:sansnode
echo.
echo Charlie Wealth a besoin de Node.js (version 20 ou plus recente).
echo La page de telechargement s'ouvre : installez la version LTS, puis relancez ce fichier.
start "" "https://nodejs.org/fr/download"
pause
exit /b 1
