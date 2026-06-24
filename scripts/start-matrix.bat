@echo off
REM ====================================================
REM 启动 Matrix bridge 服务（Synapse + Bridge）
REM 使用方式：在项目根目录执行 scripts\start-matrix.bat
REM ====================================================

REM 切换到项目根目录（脚本所在目录的上一级）
cd /d "%~dp0\.."

echo 正在启动 Matrix bridge 服务...
echo.

REM 优先使用 docker-compose，回退到 docker compose 子命令
where docker-compose >nul 2>nul
if %errorlevel%==0 (
    docker-compose -f docker-compose.matrix.yml up -d
    goto :done
)

docker compose version >nul 2>nul
if %errorlevel%==0 (
    docker compose -f docker-compose.matrix.yml up -d
    goto :done
)

echo 错误：未找到 docker-compose，请先安装 Docker Desktop
exit /b 1

:done
echo.
echo Matrix bridge 服务已启动
echo   - Synapse homeserver: http://localhost:8008
echo   - Bridge 服务:        http://localhost:3004
echo.
echo 检查状态：
echo   curl http://localhost:3004/health
echo.
echo 首次使用需在 Synapse 注册用户，注册成功后把 access_token 填入 .env 的 MATRIX_ACCESS_TOKEN
echo 然后重启 bridge（docker-compose -f docker-compose.matrix.yml restart bridge）
