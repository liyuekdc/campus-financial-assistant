@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 校园财智通 - 本地服务启动器

where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js 后再运行。
    pause
    exit /b 1
)

echo 正在启动「校园财智通」本地安全代理服务...
echo 启动后将自动在浏览器打开 http://127.0.0.1:3000
echo （使用期间请勿关闭此窗口；关闭此窗口即停止服务）
echo.

start "" /b cmd /c "timeout /t 2 /nobreak >nul & start "" http://127.0.0.1:3000"
node server.example.js

echo.
echo 服务已退出（如果提示端口被占用，请关闭已运行的窗口后重试）。
pause
