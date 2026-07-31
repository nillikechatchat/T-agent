# T-agent 接口文档

## HTTP API

T-agent 提供 108 个 RESTful API 端点，按功能域组织。所有需要认证的端点使用 Session Cookie 鉴权。

### 认证与鉴权

公开端点（无需登录）：`/api`、`/api/health`、`/api/api-docs`、`/api/openapi.json`、`/api/analytics` 系列。

其他端点通过 `requireSession()` 校验 Session Cookie。带 Agent ID 的资源路由还校验 Agent `createdBy`；普通用户的无权访问以 HTTP 404 返回。

### 智能体管理

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/agents` | 列出所有智能体（首次自动初始化 9 个模板） |
| POST | `/api/agents` | 创建智能体 |
| GET | `/api/agent-factory` | 返回智能体工厂的领域与场景建议 |
| POST | `/api/agent-factory` | 根据想法、领域和场景生成智能体人格设计与系统提示词 |
| GET | `/api/agents/[id]` | 获取智能体详情 |
| PATCH | `/api/agents/[id]` | 更新智能体配置（自动保存版本快照） |
| DELETE | `/api/agents/[id]` | 删除智能体 |
| POST | `/api/agents/batch` | 批量操作（activate/pause/delete） |
| GET | `/api/agents/[id]/stats` | 运行统计（成功率/Token/耗时/14 天趋势） |
| GET | `/api/agents/[id]/versions` | 配置版本历史 |
| POST | `/api/agents/[id]/rollback` | 回滚到指定版本 |
| GET | `/api/agents/[id]/skills` | 已关联技能列表 |
| POST | `/api/agents/[id]/skills` | 分配技能 |
| DELETE | `/api/agents/[id]/skills` | 取消分配技能 |
| GET | `/api/agents/[id]/memories` | 列出/搜索记忆 |
| POST | `/api/agents/[id]/memories` | 创建记忆 |
| DELETE | `/api/agents/[id]/memories` | 删除记忆（单条或清空） |
| GET | `/api/agents/[id]/dreams` | 梦境记录 |
| POST | `/api/agents/[id]/dreams` | 触发做梦 |
| GET | `/api/agents/[id]/runtime-stats` | 运行时统计（记忆量+梦境数） |
| GET | `/api/agents/[id]/evolution-runs` | 列出进化运行与候选摘要 |
| POST | `/api/agents/[id]/evolution-runs` | 手动创建进化运行 |
| POST | `/api/agents/[id]/evolution-rollbacks` | 回滚指定进化版本 |
| POST | `/api/evolution-releases/[id]/approve` | 批准待发布的进化候选 |

### 认证

| 方法 | 路径 | 描述 |
|------|------|------|
| POST | `/api/auth/login` | 登录（IP 限流 15min/5次） |
| POST | `/api/auth/logout` | 登出 |
| GET | `/api/auth/status` | 登录状态检查 |
| GET | `/api/auth/me` | 当前用户信息（脱敏） |
| GET | `/api/auth/csrf` | 获取 CSRF Token |
| POST | `/api/auth/change-password` | 修改密码 |
| POST | `/api/auth/otp` | OTP 二次验证 |
| POST | `/api/auth/otp/setup` | OTP 设置（生成 Secret + QR 码） |
| POST | `/api/auth/otp/enable` | 验证 Token 后启用 OTP |
| POST | `/api/auth/otp/disable` | 禁用 OTP |
| POST | `/api/auth/otp/recover` | 恢复码登录 |

### 对话

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/conversations?agentId=x` | 列出对话 |
| POST | `/api/conversations` | 创建对话 |
| GET | `/api/conversations/[id]` | 对话详情（含消息） |
| DELETE | `/api/conversations/[id]` | 删除对话 |
| GET | `/api/conversations/mentionable` | 可 @ 提及资源 |
| GET | `/api/conversations/[id]/messages` | 消息列表 |
| POST | `/api/conversations/[id]/messages` | 发送消息（非流式） |
| POST | `/api/conversations/[id]/messages/stream` | 流式 SSE 发送消息 |

### 群聊

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/group-chat` | 群聊列表 |
| POST | `/api/group-chat` | 创建群聊（最少 2 智能体） |
| GET | `/api/group-chat/[id]` | 群聊详情 |
| PATCH | `/api/group-chat/[id]` | 更新群聊 |
| DELETE | `/api/group-chat/[id]` | 删除群聊 |
| POST | `/api/group-chat/[id]/messages` | 发送群聊消息（非流式） |
| POST | `/api/group-chat/[id]/messages/stream` | 流式 SSE 群聊消息 |

### 工具与聊天辅助

| 方法 | 路径 | 描述 |
|------|------|------|
| POST | `/api/chat/tools` | 快捷指令和命令执行 |
| POST | `/api/chat/upload` | 对话文件上传 |
| GET | `/api/chat/tools/circuit-breaker` | 工具熔断状态 |
| POST | `/api/tool-guard/check` | 检查工具调用安全性 |
| GET | `/api/tool-guard/rules` | 列出安全规则 |
| POST | `/api/tool-guard/rules` | 添加规则 |
| PATCH | `/api/tool-guard/rules/[id]` | 更新规则 |
| DELETE | `/api/tool-guard/rules/[id]` | 删除规则 |

### 工作流

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/workflows` | 工作流列表 |
| POST | `/api/workflows` | 创建工作流（含节点和边） |
| GET | `/api/workflows/[id]` | 工作流详情 |
| PATCH | `/api/workflows/[id]` | 更新工作流 |
| DELETE | `/api/workflows/[id]` | 删除工作流 |
| POST | `/api/workflows/run` | 执行工作流 |
| GET | `/api/workflows/runs` | 执行历史 |
| GET | `/api/workflows/runs/[id]` | 执行详情 |
| DELETE | `/api/workflows/runs/[id]` | 删除执行记录 |

### 任务

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/tasks?agentId=x&status=x` | 任务列表（支持分页） |
| POST | `/api/tasks` | 创建任务（支持 cron/interval） |
| PATCH | `/api/tasks/[id]` | 更新任务 |
| DELETE | `/api/tasks/[id]` | 删除任务 |
| POST | `/api/tasks/[id]/run` | 手动启动任务，按任务所有者授权并返回执行结果 |
| GET | `/api/tasks/scheduled` | 定时任务列表 |

### 任务循环

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/task-loops` | 任务循环列表 |
| POST | `/api/task-loops` | 创建任务循环 |
| GET | `/api/task-loops/[id]` | 详情 |
| PATCH | `/api/task-loops/[id]` | 更新状态 |
| POST | `/api/task-loops/[id]/abort` | 中止 |
| POST | `/api/task-loops/[id]/follow-up` | 追加后续消息 |
| POST | `/api/task-loops/[id]/steer` | 中途纠偏 |

### 知识库

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/knowledge?category=x&search=x` | 列表（支持搜索和分类过滤） |
| POST | `/api/knowledge` | 创建条目 |
| GET | `/api/knowledge/[id]` | 详情 |
| PATCH | `/api/knowledge/[id]` | 更新 |
| DELETE | `/api/knowledge/[id]` | 删除 |

### 技能

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/skills` | 技能列表 |
| POST | `/api/skills` | 创建技能 |
| GET | `/api/skills/[id]` | 技能详情 |
| PATCH | `/api/skills/[id]` | 更新技能 |
| DELETE | `/api/skills/[id]` | 删除技能 |
| GET | `/api/skills/catalog` | 技能目录 |
| POST | `/api/skills/initialize` | 初始化内置技能 |

### MCP 协议

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/mcp/servers` | 服务器列表（首次种子化 19 个） |
| POST | `/api/mcp/servers` | 创建服务器 |
| PATCH | `/api/mcp/servers/[id]` | 更新配置 |
| DELETE | `/api/mcp/servers/[id]` | 删除 |
| POST | `/api/mcp/connect` | 连接服务器 |
| POST | `/api/mcp/disconnect` | 断开连接 |
| POST | `/api/mcp/call` | 调用 MCP 工具 |
| GET | `/api/mcp/tools` | 所有已连接服务器工具 |
| GET | `/api/mcp/catalog` | 预置目录 |

### 工作空间

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/workspace` | 所有智能体工作空间概况 |
| GET | `/api/workspace/[agentId]?subdir=x` | 文件列表 |
| POST | `/api/workspace/[agentId]` | 写入/创建文件 |
| GET | `/api/workspace/[agentId]/file?path=x` | 读取文件（文本或图片 base64） |
| DELETE | `/api/workspace/[agentId]/file?path=x` | 删除文件 |

### Matrix 协议

| 方法 | 路径 | 描述 |
|------|------|------|
| POST | `/api/matrix/login` | 登录 bridge |
| POST | `/api/matrix/register` | 注册 Bot 用户 |
| POST | `/api/matrix/auto-login` | 用已保存凭据登录 |
| GET | `/api/matrix/status` | 综合连接状态 |
| POST | `/api/matrix/send` | 发送消息 |
| POST | `/api/matrix/create-room` | 创建房间 |
| POST | `/api/matrix/join-room` | 加入房间 |
| POST | `/api/matrix/invite` | 邀请用户 |
| POST | `/api/matrix/incoming` | Bridge 回调入口 |
| GET | `/api/matrix/rooms` | 已加入房间列表 |

### 系统

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/settings` | 获取所有配置 |
| PUT | `/api/settings` | 批量更新配置 |
| GET | `/api/settings/providers` | 服务商配置状态 |
| GET | `/api/settings/model-pricing` | 模型定价列表 |
| POST | `/api/settings/model-pricing` | 创建定价 |
| PATCH | `/api/settings/model-pricing/[id]` | 更新定价 |
| DELETE | `/api/settings/model-pricing/[id]` | 删除定价 |
| GET | `/api/providers/custom` | 自定义服务商列表 |
| POST | `/api/providers/custom` | 创建服务商 |
| GET | `/api/providers/custom/[id]` | 详情 |
| PATCH | `/api/providers/custom/[id]` | 更新 |
| DELETE | `/api/providers/custom/[id]` | 删除 |
| GET | `/api/providers/custom/models` | 所有服务商模型列表 |
| GET | `/api/system/version` | 版本信息 |
| GET | `/api/system/update/check` | 检查更新 |
| POST | `/api/system/update/perform` | 执行更新（SSE 流式推送进度） |
| GET | `/api/tenant` | 租户信息 |

### 分析

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/analytics` | 概览仪表盘（智能体/运行/模型统计） |
| GET | `/api/analytics/cost` | 成本分析（按模型/14 天趋势/月预估） |
| GET | `/api/analytics/traces` | 按可见范围筛选 Trace、指标与导出队列健康度；`mode=detail` 返回 Span 树并写入读取审计 |
| GET | `/api/analytics/slo` | 返回 5 分钟、1 小时和 24 小时 SLO 指标；管理员请求会评估并持久化告警 |
| POST | `/api/analytics/exports` | 管理员将指定死信导出任务重新加入队列 |
| GET | `/api/analytics/token-optimization` | 返回当前用户可见智能体的 Token 优化运行、聚合指标与策略；可使用 `agentId`、`scope` 过滤 |
| POST | `/api/analytics/token-optimization` | 管理员创建或更新分作用域 Token 预算策略 |

### 其他

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/notifications` | 通知列表 |
| GET | `/api/notifications/stream` | SSE 实时通知流 |
| POST | `/api/notifications/dismiss` | 忽略通知 |
| DELETE | `/api/notifications/dismiss?id=x` | 恢复通知 |
| GET | `/api/news?refresh=1` | AI 新闻资讯 |
| GET | `/api/papers?refresh=1` | AI 论文 |
| GET | `/api/search?q=xxx` | 跨资源统一搜索 |
| GET | `/api/metrics` | Prometheus 兼容指标 |
| GET | `/api/plugins` | 插件列表 |
| POST | `/api/plugins` | 安装/卸载插件 |
| GET | `/api/runtimes?force=1` | 运行时列表和健康检查 |
| POST | `/api/runtimes` | 测试运行时 |
| GET | `/api/subagents?parentAgentId=x` | 子智能体任务列表 |
| POST | `/api/subagents` | 创建并执行子智能体任务 |
| GET | `/api/subagents/[id]` | 详情 |
| POST | `/api/subagents/[id]` | 重新执行 |
| DELETE | `/api/subagents/[id]` | 取消 |
| GET | `/api/users` | 用户列表（仅 admin） |
| POST | `/api/users` | 创建用户（仅 admin） |
| GET | `/api/users/[id]` | 用户详情 |
| PATCH | `/api/users/[id]` | 更新用户 |
| DELETE | `/api/users/[id]` | 删除用户（仅 admin） |
| GET | `/api/wizard` | 向导状态 |
| POST | `/api/wizard` | 提交向导配置 |
| POST | `/api/wizard/config` | 生成配置文件 |
| GET | `/api/optimization/directions` | 优化方向建议 |
| POST | `/api/optimization/apply` | 应用优化 |

## SSE 流式协议

### 对话流式消息 (`/api/conversations/[id]/messages/stream`)

事件格式: `data: {"type":"<event_type>", ...}\n\n`

| 事件类型 | 描述 | 关键字段 |
|---------|------|---------|
| `token` | 文本增量 | `token: string` |
| `thinking` | 思考过程增量 | `token: string` |
| `tool_call` | 工具调用 | `name, arguments, callId` |
| `tool_result` | 工具调用结果 | `callId, success, output` |
| `done` | 流式结束 | `inputTokens, outputTokens, totalTokens, reply, traceId` |
| `error` | 错误 | `message` |

### 群聊流式消息 (`/api/group-chat/[id]/messages/stream`)

| 事件类型 | 描述 | 关键字段 |
|---------|------|---------|
| `agent_start` | 智能体开始回复 | `agentId, agentName` |
| `token` | 文本增量 | `token, agentId` |
| `thinking` | 思考过程 | `token, agentId` |
| `tool_call` | 工具调用 | `name, arguments, callId, agentId` |
| `agent_done` | 智能体回复完成 | `agentId, inputTokens, outputTokens` |
| `done` | 全部智能体完成 | `totalAgents, successAgents, traceId` |
| `error` | 错误 | `message` |

### 通知流 (`/api/notifications/stream`)

每 15 秒推送一次通知摘要，包含任务变动、运行告警、对话更新。普通用户仅接收本人 Agent 关联摘要，管理员接收全局摘要。心跳间隔 30 秒。

## 前端状态管理 (Zustand Store)

```typescript
interface AppStore {
  view: ViewType;                    // 当前视图 (13 种)
  setView: (view: ViewType) => void;
  sidebarCollapsed: boolean;         // 侧边栏折叠状态
  toggleSidebar: () => void;
  commandPaletteOpen: boolean;       // 命令面板
  setCommandPaletteOpen: (open: boolean) => void;
  mobileSidebarOpen: boolean;        // 移动端侧边栏
  setMobileSidebarOpen: (open: boolean) => void;
  detailAgentId: string | null;      // 详情面板智能体 ID
  setDetailAgentId: (id: string | null) => void;
}
```

视图类型: `'dashboard' | 'agents' | 'chat' | 'tasks' | 'workflows' | 'skills' | 'knowledge' | 'workspace' | 'memory' | 'analytics' | 'feed' | 'users' | 'settings'`

## 前端组件通信

- 侧边栏 `sidebar.tsx` 通过 `setView()` 切换视图
- 聊天视图 `chat-view.tsx` 通过 SSE 事件驱动流式渲染
- 命令面板 `command-palette.tsx` 支持全局搜索和导航跳转
- 通知弹窗 `notifications-popover.tsx` 轮询 SSE 通知流
- Agent 详情面板 `agent-detail-panel.tsx` 通过 Sheet 展示智能体运行统计
