@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==================================
echo   Clack Clack 灭霸版 桌宠
echo ==================================

if not exist "node_modules\electron\dist\electron.exe" (
  echo [1/2] 首次运行，正在安装依赖...
  call npm install --registry=https://registry.npmmirror.com
  if errorlevel 1 (
    echo.
    echo 依赖安装失败，请检查网络后重试，或手动执行：
    echo   npm install
    pause
    exit /b 1
  )
) else (
  echo [1/2] 依赖已就绪
)

echo [2/2] 启动桌宠...
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0"
exit /b 0
