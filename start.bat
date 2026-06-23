@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

# ====================================================
# T-agent 一键启动脚本（Windows PowerShell/CMD）
# 启动：主平台（3000）+ Matrix Bridge（3004）
# 用法：start.bat 或 start.bat dev
# ====================================================

set MODE=%1
if "%MODE%"=="" set MODE=dev

echo ============================================
echo   T-agent 一键启动脚本 v6.1.0
echo   模式: %MODE%
echo ============================================
echo.

# 检查 Node.js
where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] 未检测到 Node.js，请先安装 Node.js 18+
    pause
    exit /b 1
)

# 检查主项目依赖
if not exist "node_modules" (
    echo [INFO] 安装主项目依赖...
    call npm install --legacy-peer-deps
    if errorlevel 1 (
        echo [ERROR] 主项目依赖安装失败
        pause
        exit /b 1
    )
)

# 检查 .env 文件
if not exist ".env" (
    echo [WARN] 未找到 .env 文件，从 .env.example 复制...
    copy .env.example .env >nul
    echo [INFO] 请编辑 .env 配置 API Key 后重新启动
)

# 同步数据库
echo [INFO] 同步数据库 schema...
call npx prisma db push
if errorlevel 1 (
    echo [ERROR] 数据库同步失败
    pause
    exit /b 1
)

# 检查 Matrix Bridge 依赖
if not exist "mini-services\matrix-bridge\node_modules" (
    echo [INFO] 安装 Matrix Bridge 依赖...
    pushd mini-services\matrix-bridge
    call npm install
    if errorlevel 1 (
        echo [WARN] Matrix Bridge 依赖安装失败，将跳过 Bridge
        set SKIP_BRIDGE=1
    )
    popd
) else (
    set SKIP_BRIDGE=0
)

echo.
echo ============================================
echo   启动服务...
echo ============================================

# 启动 Matrix Bridge（新窗口）
if "!SKIP_BRIDGE!"=="0" (
    echo [INFO] 启动 Matrix Bridge（端口 3004）...
    start "T-agent Matrix Bridge" cmd /k "cd mini-services\matrix-bridge && npm run dev"
    timeout /t 3 /nobreak >nul
) else (
    echo [WARN] 跳过 Matrix Bridge（依赖未安装）
)

# 启动主平台（当前窗口）
echo [INFO] 启动主平台（端口 3000）...
echo [INFO] 访问地址: http://localhost:3000
echo [INFO] 按 Ctrl+C 停止
echo.
call npm run dev

pause
