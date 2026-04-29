@echo off
echo ══════════════════════════════════════════
echo  Automated Highlight Generator — Backend
echo ══════════════════════════════════════════
echo.

REM Use the project's own conda/virtualenv python
set PYTHON=C:\procoder\Automated_highlight\mini\Scripts\python.exe

echo [1/2] Installing extra backend deps...
%PYTHON% -m pip install fastapi "uvicorn[standard]" yt-dlp imageio-ffmpeg -q

echo [2/2] Starting FastAPI server on http://localhost:8000
echo       Press Ctrl+C to stop.
echo.

%PYTHON% -m uvicorn backend.app:app --host 0.0.0.0 --port 8000 --reload --app-dir "C:\procoder\Automated_highlight"

pause
