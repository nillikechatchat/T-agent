# ====================================================
# Matrix Bridge Dockerfile
# 基于 Node 20，使用 tsx 运行 TypeScript
# ====================================================
FROM node:20-slim

WORKDIR /app

# 先复制 package.json 安装依赖（利用 Docker 层缓存）
COPY package.json ./
RUN npm install --omit=dev=false

# 复制源码
COPY tsconfig.json ./
COPY src ./src

# 创建数据目录（SimpleFsStorageProvider 用）
RUN mkdir -p /app/data

ENV MATRIX_BRIDGE_PORT=3004
ENV MATRIX_STORAGE_PATH=/app/data/matrix-bridge.db

EXPOSE 3004

# 使用 tsx 直接运行（开发友好；生产可改 tsc + node dist）
CMD ["npx", "tsx", "src/index.ts"]
