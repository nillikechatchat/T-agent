# T-agent 部署与反向代理指南

## 生产环境（推荐）

生产环境应使用 standalone 输出，不要运行 `next dev`：

```bash
# 1. 构建
bun run build

# 2. 生产启动（standalone server）
bun run start
```

`npm run start` 会设置 `NODE_ENV=production` 并启动 `.next/standalone/server.js`，
**不会**创建 `/_next/webpack-hmr` WebSocket，因此也不会出现 HMR 连接失败的报错。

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

1. 确认生产启动使用的是 `bun run start`，而不是 `bun run dev`。
2. 确保 HTML 页面不被 CDN/浏览器长期缓存（项目已配置 `Cache-Control: max-age=0, must-revalidate`）。
3. 如果仍出现，页面会自动带 `?__r=<timestamp>` 刷新一次以穿透缓存。

### 端口占用

默认端口：

- `dev`: 3000
- `start`: 3000（由 standalone server 读取 `PORT` 环境变量）

可通过环境变量修改：

```bash
PORT=4000 bun run start
```
