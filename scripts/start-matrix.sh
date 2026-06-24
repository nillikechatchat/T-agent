#!/bin/bash
# ====================================================
# 启动 Matrix bridge 服务（Synapse + Bridge）
# 使用方式：在项目根目录执行 ./scripts/start-matrix.sh
# ====================================================

set -e

# 切换到项目根目录（脚本所在目录的上一级）
cd "$(dirname "$0")/.."

echo "正在启动 Matrix bridge 服务..."
echo ""

# 检查 docker-compose 是否可用
if ! command -v docker-compose &> /dev/null; then
  if docker compose version &> /dev/null; then
    # 较新版本使用 docker compose 子命令
    docker compose -f docker-compose.matrix.yml up -d
  else
    echo "错误：未找到 docker-compose，请先安装 Docker Desktop 或 Docker Compose"
    exit 1
  fi
else
  docker-compose -f docker-compose.matrix.yml up -d
fi

echo ""
echo "Matrix bridge 服务已启动"
echo "  - Synapse homeserver: http://localhost:8008"
echo "  - Bridge 服务:        http://localhost:3004"
echo ""
echo "检查状态："
echo "  curl http://localhost:3004/health"
echo ""
echo "首次使用需在 Synapse 注册用户："
echo "  curl -XPOST -H 'Content-Type: application/json' \\"
echo "    -d '{\"username\":\"t-agent-bot\",\"password\":\"your-password\",\"auth\":{\"type\":\"m.login.dummy\"}}' \\"
echo "    http://localhost:8008/_matrix/client/r0/register"
echo ""
echo "注册成功后把 access_token 填入 .env 的 MATRIX_ACCESS_TOKEN，然后重启 bridge"
