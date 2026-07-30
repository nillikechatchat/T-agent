# src/app/api/ - API 路由处理器

108 个 RESTful API 端点，按功能域组织在 Next.js App Router 的 Route Handler 中。

## 结构

```
src/app/api/
├── route.ts                     # 根端点: GET /api
├── health/route.ts              # 健康检查
├── agents/                      # 智能体管理 (13 个端点)
│   ├── route.ts                 # GET (列表) / POST (创建)
│   ├── batch/route.ts           # 批量操作
│   └── [id]/
│       ├── route.ts             # GET/PATCH/DELETE
│       ├── stats/route.ts       # 运行统计
│       ├── versions/route.ts    # 版本历史
│       ├── rollback/route.ts    # 版本回滚
│       ├── skills/route.ts      # 技能关联
│       ├── memories/route.ts    # 记忆 CRUD
│       ├── dreams/route.ts      # 梦境记录和触发
│       └── runtime-stats/route.ts # 运行时统计
├── agent-factory/               # 智能体人格生成：GET 建议 / POST 设计
├── auth/                        # 认证 (11 个端点)
│   ├── login/route.ts
│   ├── logout/route.ts
│   ├── status/route.ts
│   ├── me/route.ts
│   ├── csrf/route.ts
│   ├── change-password/route.ts
│   └── otp/                     # OTP 二次验证
│       ├── route.ts
│       ├── setup/route.ts
│       ├── enable/route.ts
│       ├── disable/route.ts
│       └── recover/route.ts
├── conversations/               # 对话 (5 个端点)
│   ├── route.ts
│   ├── [id]/
│   │   ├── route.ts
│   │   └── messages/
│   │       ├── route.ts
│   │       └── stream/route.ts  # SSE 流式
│   └── mentionable/route.ts
├── group-chat/                  # 群聊 (4 个端点)
│   ├── route.ts
│   └── [id]/
│       ├── route.ts
│       └── messages/
│           ├── route.ts
│           └── stream/route.ts  # SSE 流式
├── chat/                        # 聊天工具 (2 个端点)
│   ├── tools/route.ts
│   └── upload/route.ts
├── workflows/                   # 工作流 (8 个端点)
│   ├── route.ts
│   ├── [id]/route.ts
│   ├── run/route.ts
│   └── runs/
│       ├── route.ts
│       └── [id]/route.ts
├── tasks/                       # 任务 (4 个端点)
│   ├── route.ts
│   ├── [id]/route.ts
│   ├── [id]/run/route.ts
│   └── scheduled/route.ts
├── task-loops/                  # 任务循环 (5 个端点)
├── knowledge/                   # 知识库 (2 个端点)
├── skills/                      # 技能市场 (4 个端点)
├── mcp/                         # MCP 协议 (7 个端点)
├── workspace/                   # 工作空间 (3 个端点)
├── matrix/                      # Matrix 协议 (10 个端点)
├── settings/                    # 系统设置 (4 个端点)
├── providers/                   # 自定义服务商 (3 个端点)
├── tool-guard/                  # 工具安全 (3 个端点)
├── analytics/                   # 分析 (2 个端点)
├── system/                      # 系统更新 (2 个端点)
├── notifications/               # 通知 (3 个端点)
├── subagents/                   # 子智能体 (2 个端点)
├── users/                       # 用户管理 (2 个端点)
├── wizard/                      # 配置向导 (2 个端点)
├── optimization/                # PI 优化 (2 个端点)
├── news/route.ts
├── papers/route.ts
├── search/route.ts
├── metrics/route.ts
├── plugins/route.ts
├── runtimes/route.ts
├── tenant/route.ts
├── tools/circuit-breaker/route.ts
├── api-docs/route.ts
└── openapi.json/route.ts
```

## 关键文件

| 文件 | 目的 |
|------|------|
| `agents/route.ts` | 首次调用时自动初始化 9 个默认智能体模板 |
| `agents/[id]/route.ts` | 配置变更自动保存版本快照 (最近 20 个) |
| `auth/login/route.ts` | IP 限流 15min/5次，OTP 二次验证 |
| `auth/otp/setup/route.ts` | 生成 TOTP Secret + QR Code SVG |
| `conversations/[id]/messages/stream/route.ts` | SSE 流式对话，支持中断恢复 |
| `group-chat/[id]/messages/stream/route.ts` | SSE 流式群聊，链式 @ 触发 |
| `workflows/run/route.ts` | 拓扑排序后链式执行工作流节点 |
| `matrix/incoming/route.ts` | Bridge 回调入口，webhook 鉴权 |
| `system/update/perform/route.ts` | SSE 流式推送更新进度 |

## 规范

### 路由文件
- 每个路由文件 (`route.ts`) 导出 HTTP 方法处理函数
- 所有文件必须 `export const dynamic = 'force-dynamic'`
- 使用 `maxDuration` 设置超时

### 认证
- 公开端点: health, api, api-docs, openapi.json, notifications/stream, analytics
- 其他端点使用 `requireSession()` 进行 session 校验
- 管理端点额外检查 admin role

### 速率限制
- 对话: 20/min per user
- OTP 验证: 5/min per user

### 错误响应
```json
{
  "error": "描述信息",
  "code": "ERROR_CODE"
}
```

### 流式端点
使用 `text/event-stream` Content-Type，配置 `X-Accel-Buffering: no` 禁用 nginx 缓冲。

## 添加新端点

1. 在 `src/app/api/[domain]/` 下创建 `route.ts`
2. 导出对应的 HTTP 方法处理函数
3. 添加 `export const dynamic = 'force-dynamic'`
4. 添加 `maxDuration` 配置
5. 使用 `requireSession()` 进行认证 (非公开端点)
6. 在 `tests/` 中添加测试
