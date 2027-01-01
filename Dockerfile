# syntax=docker/dockerfile:1

# ====================================================
# T-agent 生产镜像（standalone 输出）
# 用法：docker build -t t-agent .
#       docker run -p 3000:3000 --env-file .env t-agent
# ====================================================

FROM oven/bun:1 AS base
WORKDIR /app

# 依赖阶段
FROM base AS deps
COPY package.json bun.lock package-lock.json ./
RUN bun install --frozen-lockfile

# 构建阶段
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# 生成 Prisma Client 并构建 standalone 输出
RUN bunx prisma generate
RUN bun run build

# 运行阶段
FROM oven/bun:1-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV DATABASE_URL=file:/app/data/prod.db

# standalone 输出已包含运行所需依赖
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/standalone/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma/schema.prisma ./prisma/schema.prisma
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma

# SQLite 数据目录（若使用文件数据库）
RUN mkdir -p /app/data

EXPOSE 3000

CMD ["sh", "-c", "bunx prisma db push --skip-generate && bun server.js"]
