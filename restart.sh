#!/usr/bin/env bash
# ====================================================
# T-agent 远程平台重启脚本
# 用途：拉取最新代码 → 安装依赖 → 编译构建 → 重启服务
# 适用：Docker Compose 部署 或 直接部署
# 用法：./restart.sh [docker|direct]
# ====================================================

set -e

MODE="${1:-docker}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

echo "============================================"
echo "  T-agent 远程平台重启脚本"
echo "  模式: $MODE"
echo "  目录: $ROOT_DIR"
echo "============================================"
echo

# 1. 检查 bun 是否可用
if ! command -v bun &> /dev/null; then
    echo "[ERROR] 未检测到 bun，请先安装 bun (curl -fsSL https://bun.sh/install | bash)"
    exit 1
fi
echo "[INFO] bun $(bun --version)"

# 2. 检查 git 是否可用
if ! command -v git &> /dev/null; then
    echo "[ERROR] 未检测到 git"
    exit 1
fi

# 3. 拉取最新代码
echo "[STEP 1/4] 拉取最新代码..."
git fetch origin main
git reset --hard origin/main
echo "[INFO] 当前 commit: $(git rev-parse --short HEAD)"

# 4. 安装依赖
echo "[STEP 2/4] 安装依赖..."
bun install

# 5. 生成 Prisma Client + 数据库同步
echo "[STEP 2.5/4] 同步数据库..."
bunx prisma generate
bunx prisma db push || echo "[WARN] 数据库同步跳过（非阻塞）"

# 6. 编译构建
echo "[STEP 3/4] 编译构建（可能需要几分钟）..."
bun run build

# 7. 重启服务
echo "[STEP 4/4] 重启服务..."
case "$MODE" in
    docker)
        if command -v docker &> /dev/null && docker compose version &> /dev/null 2>&1; then
            echo "[INFO] Docker Compose 模式：重新构建并启动容器"
            docker compose down
            docker compose up -d --build
            echo "[INFO] 容器已重启，查看日志: docker compose logs -f"
        elif command -v docker-compose &> /dev/null; then
            echo "[INFO] docker-compose 模式：重新构建并启动容器"
            docker-compose down
            docker-compose up -d --build
            echo "[INFO] 容器已重启，查看日志: docker-compose logs -f"
        else
            echo "[ERROR] 未检测到 docker compose"
            exit 1
        fi
        ;;
    direct)
        # 直接部署模式：查找并重启现有进程
        local pid_file="${ROOT_DIR}/.server.pid"
        if [ -f "$pid_file" ]; then
            old_pid=$(cat "$pid_file")
            if kill -0 "$old_pid" 2>/dev/null; then
                echo "[INFO] 停止旧进程 (PID: $old_pid)..."
                kill "$old_pid" 2>/dev/null || true
                sleep 2
            fi
        fi
        # 查找并停止所有 t-agent 相关进程
        pids=$(pgrep -f "next-server.*${ROOT_DIR}" 2>/dev/null || true)
        if [ -n "$pids" ]; then
            echo "[INFO] 停止旧进程: $pids"
            kill $pids 2>/dev/null || true
            sleep 2
        fi

        echo "[INFO] 启动新进程..."
        nohup bun run start > server.log 2>&1 &
        new_pid=$!
        echo "$new_pid" > "$pid_file"
        echo "[INFO] 新进程已启动 (PID: $new_pid)"
        echo "[INFO] 查看日志: tail -f server.log"
        ;;
    *)
        echo "[ERROR] 未知模式: $MODE (支持: docker|direct)"
        exit 1
        ;;
esac

echo ""
echo "============================================"
echo "  T-agent 重启完成！"
echo "============================================"