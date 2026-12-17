@echo off
rem Einmalige Einrichtung fuer /tiktok (tt2prompt). Per Doppelklick starten.
cd /d "%~dp0"

echo === 1/4 ffmpeg installieren ===
where ffmpeg >nul 2>nul || winget install -e --id Gyan.FFmpeg

echo === 2/4 Python pruefen ===
set "PY=py -3"
%PY% --version >nul 2>nul && goto pip
winget install -e --id Python.Python.3.12
set "PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if not exist "%PY%" (
  echo Python wurde installiert, ist in diesem Fenster aber noch nicht verfuegbar.
  echo Bitte dieses Fenster schliessen und einrichten.bat noch einmal starten.
  pause
  exit /b 1
)
set PY="%PY%"

:pip
echo === 3/4 yt-dlp und Whisper installieren ===
%PY% -m pip install -U "yt-dlp[default,curl-cffi]" faster-whisper

echo === 4/4 /tiktok-Befehl fuer Claude Code ablegen ===
if not exist ".claude\commands" mkdir ".claude\commands"
copy /y "tools\tiktok.md" ".claude\commands\tiktok.md"

echo.
echo Fertig. Claude Code in diesem Ordner neu starten und  /tiktok LINK  eingeben.
pause
