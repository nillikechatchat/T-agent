#!/usr/bin/env bash
# ====================================================
# T-agent 一键启动脚本（Linux/macOS）
# 启动：主平台（3000）+ Matrix Bridge（3004）
# 用法：./start.sh dev 或 ./start.sh prod
# ====================================================

set -e

MODE="${1:-dev}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

echo "============================================"
echo "  T-agent 一键启动脚本 v6.1.0"
echo "  模式: $MODE"
echo "  目录: $ROOT_DIR"
echo "============================================"
echo

# 检查 bun
if ! command -v bun &> /dev/null; then
    echo "[ERROR] 未检测到 bun，请先安装 bun (curl -fsSL https://bun.sh/install | bash)"
    exit 1
fi
echo "[INFO] bun $(bun --version)"

# 检查主项目依赖
if [ ! -d "node_modules" ]; then
    echo "[INFO] 安装主项目依赖..."
    bun install
fi

# 检查 .env 文件
if [ ! -f ".env" ]; then
    echo "[WARN] 未找到 .env 文件，从 .env.example 复制..."
    cp .env.example .env
    echo "[INFO] 请编辑 .env 配置 API Key 后重新启动"
fi

# 同步数据库
echo "[INFO] 同步数据库 schema..."
bunx prisma db push

# 检查 Matrix Bridge 依赖
SKIP_BRIDGE=false
if [ ! -d "mini-services/matrix-bridge/node_modules" ]; then
    echo "[INFO] 安装 Matrix Bridge 依赖..."
    (cd mini-services/matrix-bridge && bun install) || {
        echo "[WARN] Matrix Bridge 依赖安装失败，将跳过 Bridge"
        SKIP_BRIDGE=true
    }
fi

echo
echo "============================================"
echo "  启动服务..."
echo "============================================"

# 清理函数
cleanup() {
    echo
    echo "[INFO] 正在停止所有服务..."
    if [ ! -z "$BRIDGE_PID" ]; then
        kill $BRIDGE_PID 2>/dev/null || true
        echo "[INFO] Matrix Bridge 已停止"
    fi
    if [ ! -z "$PLATFORM_PID" ]; then
        kill $PLATFORM_PID 2>/dev/null || true
        echo "[INFO] 主平台已停止"
    fi
    exit 0
}
trap cleanup SIGINT SIGTERM

# 启动 Matrix Bridge
if [ "$SKIP_BRIDGE" = "false" ]; then
    echo "[INFO] 启动 Matrix Bridge（端口 3004）..."
    (cd mini-services/matrix-bridge && bun run dev) &
    BRIDGE_PID=$!
    sleep 3
else
    echo "[WARN] 跳过 Matrix Bridge（依赖未安装）"
fi

# 启动主平台
echo "[INFO] 启动主平台（端口 3000）..."
echo "[INFO] 访问地址: http://localhost:3000"
echo "[INFO] 按 Ctrl+C 停止所有服务"
echo

if [ "$MODE" = "prod" ]; then
    bun run start &
  else
    bun run dev &
  fi
PLATFORM_PID=$!

# 等待子进程
wait
