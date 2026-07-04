@echo off
setlocal EnableExtensions
chcp 65001 >nul 2>&1
title White Box AI DAW

pushd "%~dp0" || (
  echo [LOI] Khong mo duoc thu muc du an.
  pause
  exit /b 1
)

echo.
echo  ========================================
echo   White Box AI DAW - dang khoi dong...
echo  ========================================
echo.

rem Them Node.js vao PATH neu da cai nhung CMD chua nhan
if exist "%ProgramFiles%\nodejs\node.exe" (
  set "PATH=%ProgramFiles%\nodejs;%PATH%"
)
if exist "%LocalAppData%\Programs\nodejs\node.exe" (
  set "PATH=%LocalAppData%\Programs\nodejs;%PATH%"
)

node -v >nul 2>&1
if errorlevel 1 (
  echo [LOI] Chua cai Node.js hoac chua co trong PATH.
  echo       Tai tai: https://nodejs.org
  echo       Khi cai, bat buoc chon "Add to PATH".
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo Lan dau chay - dang cai thu vien...
  call npm install
  if errorlevel 1 (
    echo [LOI] npm install that bai.
    pause
    exit /b 1
  )
  echo.
)

echo Mo trinh duyet sau vai giay...
start "" cmd /c "timeout /t 4 /nobreak >nul && start http://localhost:3000"

echo Server: http://localhost:3000
echo Dung server: Ctrl+C trong cua so nay
echo.

call npm run dev

pause
endlocal
