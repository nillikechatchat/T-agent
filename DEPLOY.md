# T-agent 部署与反向代理指南

## 生产环境（推荐）

生产环境应使用 standalone 输出，不要运行 `next dev`：

```bash
# 1. 构建
npm run build

# 2. 生产启动（standalone server）
npm run start
```

`npm run start` 会启动 `.next/standalone/server.js`（默认读取 `PORT`，未设置时为 `3000`），
**不会**创建 `/_next/webpack-hmr` WebSocket，因此也不会出现 HMR 连接失败的报错。

> 生产环境必须提供至少 32 位随机 `ENCRYPTION_KEY`（见 `.env.example`）。若通过 Docker Compose 部署，未配置或仍为占位值时容器会自动在 `./data/encryption.key` 生成并持久化随机密钥，无需手工填写。

## Docker Compose 一键部署

```bash
# 复制并编辑环境变量
cp .env.example .env
# 编辑 .env，建议配置 ADMIN_PASSWORD；未配置 ENCRYPTION_KEY 或保留占位值时，
# docker-compose 会自动在 ./data/encryption.key 生成并持久化 96 位十六进制随机密钥

# 启动
docker compose up -d
```

- 应用监听宿主机的 `3000` 端口
- 默认 SQLite 数据库为 `/app/data/prod.db`，并持久化到宿主机 `./data`；即使用户从 `.env.example` 复制了本地默认值 `file:./db/custom.db`，compose 启动时也会自动改用 `/app/data/prod.db`，避免数据落到容器内临时目录。如显式覆盖为其它数据库地址（如 PostgreSQL），请同步调整持久化配置。
- 容器日志已启用 `json-file` 轮转（单文件最大 10MB、最多保留 3 份），避免长期运行撑爆磁盘。
- 容器启动时自动执行 `prisma db push --skip-generate` 同步表结构；PostgreSQL 也可通过覆盖 `DATABASE_URL` 使用。
- 容器内置 `/api/health` 健康检查
- 容器内置 `/api/health` 健康检查；默认仅返回聚合状态、版本、运行时间与内存占用，不暴露数据库原始错误。
- 排查故障时，管理员登录后可访问 `GET /api/health?detail=1` 查看数据库诊断详情；未登录或非管理员请求该参数不会返回敏感细节。
- 备份文件保存在宿主机 `./data/backups/`（随 `./data` 一并持久化）。仅管理员可通过「系统 → 备份」创建/下载/恢复；恢复需显式传 `confirm: true`，且会先自动生成恢复前安全备份。

### 带 Nginx 反向代理（80/443）

```nginx
upstream t_agent {
    server 127.0.0.1:3000;
}

server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass http://t_agent;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

生产环境不需要 WebSocket Upgrade，但保留这三行对 dev 和一般长连接都有好处：

```nginx
proxy_http_version 1.1;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
```

## 开发环境通过反向代理访问

如果在开发环境（`bun run dev`）后面挂了 Nginx/Traefik 等反向代理，必须让代理支持 WebSocket Upgrade，否则会出现：

```
WebSocket connection to 'ws://.../_next/webpack-hmr' failed: Error during WebSocket handshake
```

### Nginx 示例

```nginx
server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

关键三行：

```nginx
proxy_http_version 1.1;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
```

## 常见问题

### Chunk 加载失败 / `Failed to load chunk`

1. 确认生产启动使用的是 `npm run start`，而不是 `npm run dev`。
2. 确保 HTML 页面不被 CDN/浏览器长期缓存（项目已配置 `Cache-Control: max-age=0, must-revalidate`）。
3. 如果仍出现，页面会自动带 `?__r=<timestamp>` 刷新一次以穿透缓存。

### 端口占用

默认端口：

- `dev`: 19981
- `start`: 3000（由 standalone server 读取 `PORT` 环境变量）

可通过环境变量修改：

```bash
PORT=4000 npm run start
```
